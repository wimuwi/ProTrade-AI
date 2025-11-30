
import { GoogleGenAI, GenerateContentResponse } from "@google/genai";
import { StockDataPoint, NewsItem, StockInfo, TradingSignal } from '../types';

const getAiClient = () => {
  const apiKey = process.env.API_KEY;
  if (!apiKey) {
    throw new Error("API Key not found in environment variables");
  }
  return new GoogleGenAI({ apiKey });
};

const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// --- CACHING SYSTEM ---
const CACHE_TTL = 300 * 1000; // 5 Minutes
const quoteCache: { [key: string]: { data: Partial<StockInfo>, timestamp: number } } = {};
const newsCache: { [key: string]: { data: NewsItem[], timestamp: number } } = {};
const signalCache: { [key: string]: { data: TradingSignal, timestamp: number } } = {};

// --- RATE LIMITING & CIRCUIT BREAKER ---
// Gemini Free Tier: ~15 RPM. We limit to ~6 RPM (10s interval) to be ultra safe.
const MIN_REQUEST_INTERVAL = 10000; 
let lastRequestTime = 0;
let queuePromise: Promise<void> = Promise.resolve();

// Circuit Breaker: If we hit a 429, we stop all outgoing requests for a minute.
let circuitOpenUntil = 0;

const enqueueRequest = async <T>(operation: () => Promise<T>, fallbackValue?: T): Promise<T> => {
  // 1. Check Circuit Breaker
  if (Date.now() < circuitOpenUntil) {
      console.warn("Circuit Breaker Active: Skipping API call.");
      if (fallbackValue !== undefined) return fallbackValue;
      throw new Error("API Quota Exceeded. Please wait a minute.");
  }

  const taskCreationTime = Date.now();

  // 2. Queue the task
  const currentTask = queuePromise.then(async () => {
    // 3. Check if request is stale (queued for > 30s) -> Skip it to catch up
    if (Date.now() - taskCreationTime > 30000) {
        console.warn("Request timed out in queue. Skipping.");
        if (fallbackValue !== undefined) return fallbackValue;
        throw new Error("Request timed out.");
    }

    const now = Date.now();
    const timeSinceLast = now - lastRequestTime;
    const waitTime = Math.max(0, MIN_REQUEST_INTERVAL - timeSinceLast);
    
    if (waitTime > 0) {
      await delay(waitTime);
    }

    try {
      // 4. Double check circuit breaker before firing
      if (Date.now() < circuitOpenUntil) {
         if (fallbackValue !== undefined) return fallbackValue;
         throw new Error("API Quota Exceeded.");
      }

      const result = await operation();
      return result;
    } finally {
      lastRequestTime = Date.now();
    }
  });

  // Advance queue
  queuePromise = currentTask.then(() => {}).catch(() => {});
  
  return currentTask;
};

// Wrapper with Backoff + Circuit Breaker Trigger
const retryWithBackoff = async <T>(
  operation: () => Promise<T>,
  retries: number = 3,
  initialDelay: number = 5000
): Promise<T> => {
  try {
    return await operation();
  } catch (error: any) {
    const isRateLimit = 
      error?.status === 429 || 
      error?.code === 429 || 
      error?.message?.includes('429') ||
      error?.message?.includes('quota') ||
      error?.message?.includes('RESOURCE_EXHAUSTED');
      
    if (isRateLimit) {
        if (retries > 0) {
            console.warn(`429 Rate Limit. Retrying in ${initialDelay}ms... (${retries} left)`);
            await delay(initialDelay);
            return retryWithBackoff(operation, retries - 1, initialDelay * 2);
        } else {
            // Retries exhausted -> Open Circuit Breaker
            console.error("429 Persists. Opening Circuit Breaker for 60s.");
            circuitOpenUntil = Date.now() + 60000;
        }
    }
    throw error;
  }
};

// --- API FUNCTIONS ---

export const searchStockNews = async (query: string): Promise<NewsItem[]> => {
  const now = Date.now();
  if (newsCache[query] && (now - newsCache[query].timestamp < CACHE_TTL)) {
    return newsCache[query].data;
  }

  return enqueueRequest(async () => {
    try {
      const ai = getAiClient();
      const response = await retryWithBackoff<GenerateContentResponse>(() => ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: `Find the latest news and influential investment blog posts regarding '${query}' (stock).
        CRITICAL: Even for US stocks, find **Korean language** sources (Naver Blog, Tistory, Korean News).`,
        config: { tools: [{ googleSearch: {} }] },
      }));

      const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
      const newsItems: NewsItem[] = chunks
        .filter((chunk: any) => chunk.web?.uri && chunk.web?.title)
        .map((chunk: any) => ({
          title: chunk.web.title,
          url: chunk.web.uri,
          source: chunk.web.title.includes('blog') || chunk.web.uri.includes('blog') ? "Blog" : "News",
        }));

      const uniqueNews = Array.from(new Map(newsItems.map(item => [item.url, item])).values()).slice(0, 5);
      newsCache[query] = { data: uniqueNews, timestamp: Date.now() };
      return uniqueNews;
    } catch (error) {
      console.error("Error searching news:", error);
      return []; // Return empty on error
    }
  }, []); // Fallback
};

export const getRealTimeQuote = async (stockName: string): Promise<Partial<StockInfo> | null> => {
  const now = Date.now();
  if (quoteCache[stockName] && (now - quoteCache[stockName].timestamp < CACHE_TTL)) {
      return quoteCache[stockName].data;
  }

  return enqueueRequest(async () => {
    try {
      const ai = getAiClient();
      const prompt = `
        Search real-time stock info for '${stockName}'.
        Markets: Korea (KOSPI/KOSDAQ) or US (NYSE/NASDAQ).
        Output ONLY: PRICE, CHANGE, RATE, CODE, SECTOR, CURRENCY.
        Example:
        PRICE: 75000
        CHANGE: -500
        RATE: -0.66
        CODE: 005930
        SECTOR: 전기전자
        CURRENCY: KRW
      `;

      const response = await retryWithBackoff<GenerateContentResponse>(() => ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: prompt,
        config: { tools: [{ googleSearch: {} }], temperature: 0.1 },
      }));

      const text = response.text || "";
      const priceMatch = text.match(/PRICE:\s*([-\d,.]+)/);
      const changeMatch = text.match(/CHANGE:\s*([-\d,.]+)/);
      const rateMatch = text.match(/RATE:\s*([-\d,.]+)/);
      const codeMatch = text.match(/CODE:\s*([\w\d.-]+)/);
      const sectorMatch = text.match(/SECTOR:\s*(.+)/);
      const currencyMatch = text.match(/CURRENCY:\s*(.+)/);

      if (priceMatch) {
        const parseVal = (s: string) => parseFloat(s.replace(/,/g, ''));
        const currencyValue = currencyMatch && currencyMatch[1].trim().toUpperCase() === 'USD' ? 'USD' : 'KRW';
        
        const data: Partial<StockInfo> = {
          currentPrice: parseVal(priceMatch[1]),
          change: changeMatch ? parseVal(changeMatch[1]) : 0,
          changeRate: rateMatch ? parseVal(rateMatch[1]) : 0,
          code: codeMatch ? codeMatch[1].trim() : undefined,
          sector: sectorMatch ? sectorMatch[1].trim() : undefined,
          currency: currencyValue as 'KRW' | 'USD',
          lastUpdated: new Date()
        };
        quoteCache[stockName] = { data, timestamp: Date.now() };
        return data;
      }
      return null;
    } catch (error) {
      console.error("Quote fetch error:", error);
      return null;
    }
  }, null);
};

export const analyzeStockTechnical = async (stockName: string, data: StockDataPoint[], indicators: string[], timeframe: string): Promise<string> => {
  return enqueueRequest(async () => {
    try {
      const ai = getAiClient();
      const recentData = data.slice(-20).map(d => `${d.date}: C=${d.close} V=${d.volume}`).join('\n');
      const prompt = `
      '${stockName}' (${timeframe}) 기술적 분석 (한국어 필수).
      지표: ${indicators.join(', ')}
      데이터:
      ${recentData}
      
      결과: 추세, 지지/저항, 거래량 특이점, RSI상태, 매매의견을 마크다운으로 작성.
      `;
      const response = await retryWithBackoff<GenerateContentResponse>(() => ai.models.generateContent({
        model: "gemini-2.5-flash", 
        contents: prompt,
        config: { thinkingConfig: { thinkingBudget: 1024 } } 
      }));
      return response.text || "분석 불가";
    } catch (error) {
      return "분석 서비스를 일시적으로 사용할 수 없습니다 (API 한도 초과).";
    }
  }, "분석 대기 중...");
};

export const analyzeMarketSignals = async (stockName: string, news: NewsItem[], data: StockDataPoint[]): Promise<TradingSignal> => {
  const now = Date.now();
  if (signalCache[stockName] && (now - signalCache[stockName].timestamp < CACHE_TTL)) {
    return signalCache[stockName].data;
  }

  return enqueueRequest(async () => {
    try {
      const ai = getAiClient();
      const prompt = `Analyze '${stockName}' signal (BUY/SELL/HOLD) based on last 5 days data & news. Output JSON {type, score, reason[]}. Reason in Korean.`;
      const response = await retryWithBackoff<GenerateContentResponse>(() => ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: prompt,
        config: { responseMimeType: "application/json", temperature: 0.2 }
      }));
      const result = JSON.parse(response.text || "{}");
      const signal: TradingSignal = {
        type: result.type || 'HOLD',
        score: result.score || 50,
        reason: result.reason || ['판단 보류'],
        timestamp: new Date()
      };
      signalCache[stockName] = { data: signal, timestamp: Date.now() };
      return signal;
    } catch (error) {
      return { type: 'HOLD', score: 50, reason: ['분석 실패'], timestamp: new Date() };
    }
  }, { type: 'HOLD', score: 50, reason: ['대기 중'], timestamp: new Date() });
};

export const chatWithAgent = async (message: string, context?: string): Promise<{text: string, links?: NewsItem[]}> => {
  return enqueueRequest(async () => {
    try {
      const ai = getAiClient();
      const response = await retryWithBackoff<GenerateContentResponse>(() => ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: message + (context ? `\n\n[Context]\n${context}` : ""),
        config: { tools: [{ googleSearch: {} }], systemInstruction: "You are ProTrade AI. Answer in Korean." },
      }));
      const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
      const links = chunks.map((c: any) => ({ title: c.web?.title, url: c.web?.uri })).filter((l: any) => l.url);
      return { text: response.text || "응답 없음", links };
    } catch (error) {
      return { text: "현재 AI 응답이 지연되고 있습니다." };
    }
  }, { text: "요청 처리 중..." });
};
