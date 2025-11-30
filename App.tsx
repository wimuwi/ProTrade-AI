
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import StockChart from './components/StockChart';
import AnalysisPanel from './components/AnalysisPanel';
import { StockInfo, StockDataPoint, ChatMessage, NewsItem, TradingSignal, Timeframe, ThemeMode, ChartType, StockGroup, UpdateInterval } from './types';
import { searchStockNews, analyzeStockTechnical, chatWithAgent, getRealTimeQuote, analyzeMarketSignals } from './services/geminiService';

// Initial Mock Data
const INITIAL_STOCKS: StockInfo[] = [
  { code: '005930', name: '삼성전자', currentPrice: 0, change: 0, changeRate: 0, sector: '반도체', currency: 'KRW' },
  { code: '000660', name: 'SK하이닉스', currentPrice: 0, change: 0, changeRate: 0, sector: '반도체', currency: 'KRW' },
  { code: '035420', name: 'NAVER', currentPrice: 0, change: 0, changeRate: 0, sector: 'IT서비스', currency: 'KRW' },
  { code: 'TSLA', name: 'Tesla', currentPrice: 0, change: 0, changeRate: 0, sector: '자동차', currency: 'USD' },
  { code: 'AAPL', name: 'Apple', currentPrice: 0, change: 0, changeRate: 0, sector: '기술', currency: 'USD' },
];

const INITIAL_GROUPS: StockGroup[] = [
    { id: 'default', name: '기본 관심종목', stocks: INITIAL_STOCKS }
];

const generateHistoricalData = (endPrice: number, count: number, timeframe: Timeframe): StockDataPoint[] => {
  const data: StockDataPoint[] = [];
  const now = new Date();
  
  const basePrice = endPrice > 0 ? endPrice : 50000; // Default base if 0
  const prices: number[] = [basePrice];
  let currentPrice = basePrice;
  
  const volatilityFactor = timeframe === 'day' ? 0.02 : timeframe === 'week' ? 0.05 : 0.10;
  const dateStep = timeframe === 'day' ? 1 : timeframe === 'week' ? 7 : 30;

  for (let i = 0; i < count - 1; i++) {
    const volatility = currentPrice * volatilityFactor;
    const change = (Math.random() - 0.5) * volatility;
    const prevPrice = currentPrice - change;
    prices.push(prevPrice);
    currentPrice = prevPrice;
  }

  prices.reverse();

  prices.forEach((price, index) => {
    const date = new Date(now);
    date.setDate(date.getDate() - ((prices.length - 1 - index) * dateStep));
    const dateStr = date.toISOString().split('T')[0];
    const volatility = price * (volatilityFactor * 0.8);
    const open = price + (Math.random() - 0.5) * volatility;
    const close = price; 
    const high = Math.max(open, close) + Math.random() * volatility * 0.6;
    const low = Math.min(open, close) - Math.random() * volatility * 0.6;
    const volume = Math.floor(Math.random() * 5000000) + 300000;
    data.push({
      date: dateStr,
      open: Math.floor(open),
      high: Math.floor(high),
      low: Math.floor(low),
      close: Math.floor(close),
      volume,
    });
  });

  data.forEach((point, idx) => {
    if (idx >= 4) point.ma5 = data.slice(idx - 4, idx + 1).reduce((acc, cur) => acc + cur.close, 0) / 5;
    if (idx >= 19) point.ma20 = data.slice(idx - 19, idx + 1).reduce((acc, cur) => acc + cur.close, 0) / 20;
    if (idx >= 59) point.ma60 = data.slice(idx - 59, idx + 1).reduce((acc, cur) => acc + cur.close, 0) / 60;
  });

  return data;
};

const App: React.FC = () => {
  const [stockGroups, setStockGroups] = useState<StockGroup[]>(INITIAL_GROUPS);
  const [activeGroupId, setActiveGroupId] = useState<string>('default');
  
  const activeStockList = useMemo(() => 
    stockGroups.find(g => g.id === activeGroupId)?.stocks || [], 
  [stockGroups, activeGroupId]);

  const [selectedCode, setSelectedCode] = useState<string>(INITIAL_STOCKS[0].code);
  
  const [stockData, setStockData] = useState<StockDataPoint[]>([]);
  const [news, setNews] = useState<NewsItem[]>([]);
  const [chatHistory, setChatHistory] = useState<ChatMessage[]>([]);
  const [tradingSignal, setTradingSignal] = useState<TradingSignal | null>(null);
  
  const [timeframe, setTimeframe] = useState<Timeframe>('day');
  const [chartType, setChartType] = useState<ChartType>('candle');
  
  const [isAiLoading, setIsAiLoading] = useState(false);
  const [isPriceLoading, setIsPriceLoading] = useState(false);
  const [isListRefreshing, setIsListRefreshing] = useState(false);
  const [isSignalLoading, setIsSignalLoading] = useState(false);
  
  const [newStockName, setNewStockName] = useState('');
  const [isAddingStock, setIsAddingStock] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [isCreatingGroup, setIsCreatingGroup] = useState(false);

  const [updateInterval, setUpdateInterval] = useState<UpdateInterval>(null); 
  const isListRefreshingRef = useRef(false);

  const [themeMode, setThemeMode] = useState<ThemeMode>('auto');
  const [isDarkMode, setIsDarkMode] = useState(true);

  const [indicators, setIndicators] = useState({
    ma5: true, ma20: true, ma60: false, vol: true, vp: true
  });

  const selectedStock = useMemo(() => 
    activeStockList.find(s => s.code === selectedCode) || activeStockList[0] || INITIAL_STOCKS[0], 
  [activeStockList, selectedCode]);

  useEffect(() => {
    const handleThemeChange = () => {
      if (themeMode === 'auto') {
        const hour = new Date().getHours();
        setIsDarkMode(hour < 6 || hour >= 18);
      } else {
        setIsDarkMode(themeMode === 'dark');
      }
    };
    handleThemeChange();
    const interval = setInterval(handleThemeChange, 60000);
    return () => clearInterval(interval);
  }, [themeMode]);

  useEffect(() => {
    if (isDarkMode) document.documentElement.classList.add('dark');
    else document.documentElement.classList.remove('dark');
  }, [isDarkMode]);

  // --- Auto Refresh Logic ---
  const refreshAllPrices = useCallback(async () => {
    if (activeStockList.length === 0 || isListRefreshingRef.current) return;
    
    isListRefreshingRef.current = true;
    setIsListRefreshing(true);
    
    const targets = [...activeStockList];
    
    for (const stock of targets) {
        try {
            const quote = await getRealTimeQuote(stock.name);
            if (quote) {
                setStockGroups(prevGroups => prevGroups.map(g => {
                    if (g.id === activeGroupId) {
                        return {
                            ...g,
                            stocks: g.stocks.map(s => s.code === stock.code ? { ...s, ...quote } : s)
                        };
                    }
                    return g;
                }));
            }
        } catch (error) {
            console.error(`Failed to refresh ${stock.name}`);
        }
        // INCREASED DELAY TO 12s to match Service limits (5-6 RPM)
        await new Promise(resolve => setTimeout(resolve, 12000));
    }
    
    isListRefreshingRef.current = false;
    setIsListRefreshing(false);
  }, [activeGroupId, activeStockList]);

  useEffect(() => {
    if (!updateInterval) return; 
    const intervalId = setInterval(() => { refreshAllPrices(); }, updateInterval);
    return () => clearInterval(intervalId);
  }, [updateInterval, refreshAllPrices]);

  // Fetch details for selected stock
  useEffect(() => {
    const initStock = async () => {
        if (!selectedCode || !selectedStock) return;
        
        setIsPriceLoading(true);
        setTradingSignal(null);
        setNews([]);
        
        let currentStock = selectedStock;
        let currentPrice = currentStock.currentPrice;

        try {
          const realQuote = await getRealTimeQuote(currentStock.name);
          if (realQuote && realQuote.currentPrice) {
              setStockGroups(prevGroups => prevGroups.map(g => {
                  if (g.id === activeGroupId) {
                      return {
                          ...g,
                          stocks: g.stocks.map(s => s.code === selectedCode ? { ...s, ...realQuote } : s)
                      };
                  }
                  return g;
              }));
              currentPrice = realQuote.currentPrice;
              currentStock = { ...currentStock, ...realQuote };
          }
        } catch(e) { /* ignore silently, UI will show cached or 0 */ }

        const chartData = generateHistoricalData(currentPrice, 150, timeframe);
        setStockData(chartData);
        setIsPriceLoading(false);

        try {
          const items = await searchStockNews(currentStock.name);
          setNews(items);

          setIsSignalLoading(true);
          const signal = await analyzeMarketSignals(currentStock.name, items, chartData);
          setTradingSignal(signal);
        } catch(e) { /* ignore */ } finally {
          setIsSignalLoading(false);
        }

        setChatHistory(prev => [
            ...prev, 
            { id: Date.now().toString(), role: 'system', text: `'${currentStock.name}' (${timeframe}) 데이터 로드됨.`, timestamp: new Date() }
        ]);
    };
    initStock();
  }, [selectedCode, timeframe, activeGroupId]);

  // --- Handlers ---
  const handleAddStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStockName.trim()) return;
    setIsAddingStock(true);
    try {
      const quote = await getRealTimeQuote(newStockName);
      if (quote && quote.currentPrice) {
          const newStock: StockInfo = {
              code: quote.code || `NEW-${Date.now()}`,
              name: newStockName,
              currentPrice: quote.currentPrice,
              change: quote.change || 0,
              changeRate: quote.changeRate || 0,
              sector: quote.sector || '기타',
              currency: quote.currency || 'KRW',
              lastUpdated: new Date()
          };
          setStockGroups(prev => prev.map(g => {
              if (g.id === activeGroupId) {
                  if (g.stocks.some(s => s.name === newStock.name || s.code === newStock.code)) return g;
                  return { ...g, stocks: [newStock, ...g.stocks] };
              }
              return g;
          }));
          setSelectedCode(newStock.code);
          setNewStockName('');
      } else {
          alert("종목 정보를 가져오는데 실패했습니다 (API 한도 초과 가능성).");
      }
    } catch (e) {
      alert("요청이 너무 많습니다. 잠시 후 다시 시도해주세요.");
    } finally {
      setIsAddingStock(false);
    }
  };

  const handleCreateGroup = (e: React.FormEvent) => {
      e.preventDefault();
      if (!newGroupName.trim()) return;
      const newGroup: StockGroup = { id: `group-${Date.now()}`, name: newGroupName, stocks: [] };
      setStockGroups(prev => [...prev, newGroup]);
      setActiveGroupId(newGroup.id);
      setIsCreatingGroup(false);
      setNewGroupName('');
  };
  
  const handleSaveAsGroup = () => {
      const name = prompt("새 그룹 이름을 입력하세요:");
      if (name) {
          const newGroup: StockGroup = { id: `group-${Date.now()}`, name: name, stocks: [...activeStockList] };
          setStockGroups(prev => [...prev, newGroup]);
          setActiveGroupId(newGroup.id);
      }
  };
  
  const handleDeleteGroup = (groupId: string) => {
      if (stockGroups.length === 1) { alert("최소 하나의 그룹은 유지해야 합니다."); return; }
      if (confirm("정말 이 그룹을 삭제하시겠습니까?")) {
          setStockGroups(prev => prev.filter(g => g.id !== groupId));
          if (activeGroupId === groupId) setActiveGroupId(stockGroups.find(g => g.id !== groupId)?.id || 'default');
      }
  };

  const handleRunAnalysis = async () => {
    setIsAiLoading(true);
    const userMsg: ChatMessage = { id: Date.now().toString(), role: 'user', text: `${selectedStock.name} 기술적 분석 요청`, timestamp: new Date() };
    setChatHistory(prev => [...prev, userMsg]);

    try {
      const activeIndicators = Object.entries(indicators).filter(([k, v]) => v).map(([k]) => k.toUpperCase());
      const analysisText = await analyzeStockTechnical(selectedStock.name, stockData, activeIndicators, timeframe);
      const botMsg: ChatMessage = { id: (Date.now() + 1).toString(), role: 'model', text: analysisText, timestamp: new Date() };
      setChatHistory(prev => [...prev, botMsg]);
    } catch(e) { /* ignore */ } finally { setIsAiLoading(false); }
  };

  const handleSendMessage = async (msg: string) => {
    setIsAiLoading(true);
    const userMsg: ChatMessage = { id: Date.now().toString(), role: 'user', text: msg, timestamp: new Date() };
    setChatHistory(prev => [...prev, userMsg]);
    const context = `종목:${selectedStock.name} 가격:${selectedStock.currentPrice} 등락:${selectedStock.changeRate}%`;
    try {
      const response = await chatWithAgent(msg, context);
      const botMsg: ChatMessage = { id: (Date.now() + 1).toString(), role: 'model', text: response.text, timestamp: new Date(), relatedLinks: response.links };
      setChatHistory(prev => [...prev, botMsg]);
    } catch (e) { /* ignore */ } finally { setIsAiLoading(false); }
  };

  const formatPrice = (price: number, currency?: string) => {
    if (price === 0) return '-';
    if (currency === 'USD') return `$${price.toFixed(2)}`;
    return `₩${price.toLocaleString()}`;
  };

  return (
    <div className={`flex h-screen w-full font-sans overflow-hidden transition-colors duration-300 ${isDarkMode ? 'bg-slate-900 text-slate-200' : 'bg-gray-100 text-gray-800'}`}>
      
      {/* Sidebar */}
      <div className={`w-80 border-r flex flex-col hidden md:flex flex-shrink-0 transition-colors ${isDarkMode ? 'bg-slate-900 border-slate-700' : 'bg-white border-gray-200'}`}>
        <div className={`p-4 border-b ${isDarkMode ? 'border-slate-700' : 'border-gray-200'}`}>
          <h1 className="text-xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-violet-500 to-fuchsia-500 mb-2">ProTrade AI</h1>
          
          <div className="space-y-2">
            <div className="flex items-center justify-between">
                <div className="relative flex-1 mr-2">
                    <select 
                        value={activeGroupId}
                        onChange={(e) => {
                            if (e.target.value === 'CREATE_NEW') setIsCreatingGroup(true);
                            else {
                                setActiveGroupId(e.target.value);
                                const grp = stockGroups.find(g => g.id === e.target.value);
                                if(grp && grp.stocks.length > 0) setSelectedCode(grp.stocks[0].code);
                            }
                        }}
                        className={`w-full text-xs p-1 rounded border cursor-pointer font-bold ${isDarkMode ? 'bg-slate-800 border-slate-600 text-slate-300' : 'bg-gray-50 border-gray-300 text-gray-700'}`}
                    >
                        {stockGroups.map(g => (<option key={g.id} value={g.id}>{g.name}</option>))}
                        <option value="CREATE_NEW">+ 새 그룹 만들기...</option>
                    </select>
                </div>
                <button onClick={handleSaveAsGroup} className={`p-1.5 rounded hover:bg-violet-500 hover:text-white transition-colors ${isDarkMode ? 'text-slate-500' : 'text-gray-400'}`}><i className="fa-regular fa-floppy-disk"></i></button>
                <button onClick={() => handleDeleteGroup(activeGroupId)} className={`p-1.5 rounded hover:bg-red-500 hover:text-white transition-colors ${isDarkMode ? 'text-slate-500' : 'text-gray-400'}`}><i className="fa-regular fa-trash-can"></i></button>
            </div>
            
            <div className="flex items-center justify-between gap-2">
                <div className="relative flex-1">
                     <select
                        value={updateInterval === null ? 'manual' : updateInterval.toString()}
                        onChange={(e) => {
                            const val = e.target.value;
                            setUpdateInterval(val === 'manual' ? null : parseInt(val) as UpdateInterval);
                        }}
                        className={`w-full text-[11px] p-1 rounded border cursor-pointer ${isDarkMode ? 'bg-slate-800 border-slate-600 text-slate-400' : 'bg-gray-50 border-gray-300 text-gray-600'}`}
                     >
                         <option value="manual">수동 갱신 (권장)</option>
                         <option value="30000">30초 자동 갱신</option>
                         <option value="60000">1분 자동 갱신</option>
                         <option value="300000">5분 자동 갱신</option>
                     </select>
                </div>
                <button 
                    onClick={() => refreshAllPrices()} disabled={isListRefreshing}
                    className={`p-1 px-2 rounded hover:bg-violet-500 hover:text-white transition-colors disabled:opacity-50 text-xs ${isDarkMode ? 'bg-slate-800 text-slate-500' : 'bg-gray-200 text-gray-500'}`}
                >
                    <i className={`fa-solid fa-sync ${isListRefreshing ? 'fa-spin' : ''}`}></i>
                </button>
            </div>
          </div>
          
          {isCreatingGroup && (
              <form onSubmit={handleCreateGroup} className="flex gap-2 mt-2">
                  <input autoFocus type="text" value={newGroupName} onChange={e => setNewGroupName(e.target.value)} placeholder="새 그룹명" className="flex-1 text-xs p-1 rounded border bg-transparent"/>
                  <button type="submit" className="text-xs bg-violet-600 text-white px-2 rounded">확인</button>
                  <button type="button" onClick={() => setIsCreatingGroup(false)} className="text-xs bg-gray-500 text-white px-2 rounded">취소</button>
              </form>
          )}
        </div>
        
        <div className={`p-3 border-b ${isDarkMode ? 'border-slate-800' : 'border-gray-100'}`}>
            <form onSubmit={handleAddStock} className="flex gap-2">
                <input 
                    type="text" value={newStockName} onChange={(e) => setNewStockName(e.target.value)}
                    placeholder="종목명/티커 추가"
                    className={`flex-1 border rounded px-3 py-2 text-sm focus:outline-none focus:border-violet-500 transition-colors ${isDarkMode ? 'bg-slate-800 border-slate-700 text-white' : 'bg-gray-50 border-gray-300 text-gray-900'}`}
                    disabled={isAddingStock}
                />
                <button type="submit" disabled={isAddingStock || !newStockName.trim()} className="bg-violet-600 hover:bg-violet-700 text-white px-3 py-2 rounded text-xs transition-colors disabled:opacity-50">
                    {isAddingStock ? <i className="fa-solid fa-spinner fa-spin"></i> : <i className="fa-solid fa-plus"></i>}
                </button>
            </form>
        </div>

        <div className="overflow-y-auto flex-1 custom-scrollbar relative">
            {isListRefreshing && (
                 <div className="absolute top-0 left-0 w-full p-1 bg-violet-500/10 text-violet-500 text-[10px] flex items-center justify-center gap-2 z-10 backdrop-blur-sm border-b border-violet-500/20">
                    <i className="fa-solid fa-sync fa-spin"></i> <span>시세 업데이트 중 (천천히)...</span>
                 </div>
            )}
            
            {activeStockList.map(stock => (
                <button
                key={stock.code}
                onClick={() => setSelectedCode(stock.code)}
                className={`w-full p-3 border-b transition-colors flex justify-between items-center group ${isDarkMode ? 'border-slate-800 hover:bg-slate-800' : 'border-gray-100 hover:bg-gray-50'} ${selectedCode === stock.code ? isDarkMode ? 'bg-slate-800 border-l-4 border-l-violet-500' : 'bg-blue-50 border-l-4 border-l-violet-500' : 'border-l-4 border-l-transparent'}`}
                >
                <div className="text-left">
                    <div className={`font-bold text-sm flex items-center gap-2 ${isDarkMode ? 'text-slate-200' : 'text-gray-800'}`}>
                        {stock.name}
                        {stock.currency === 'USD' && <span className="text-[10px] bg-blue-100 text-blue-800 px-1 rounded">US</span>}
                    </div>
                    <div className="text-xs opacity-60 mt-0.5">{stock.code}</div>
                </div>
                <div className="text-right flex flex-col items-end">
                    <div className={`text-sm font-bold ${stock.changeRate > 0 ? 'text-red-500' : stock.changeRate < 0 ? 'text-blue-500' : isDarkMode ? 'text-slate-200' : 'text-gray-800'}`}>
                        {formatPrice(stock.currentPrice, stock.currency)}
                    </div>
                    <div className={`text-xs ${stock.changeRate > 0 ? 'text-red-500' : stock.changeRate < 0 ? 'text-blue-500' : 'opacity-60'}`}>
                        {stock.currentPrice > 0 ? <>{stock.changeRate > 0 ? '▲' : stock.changeRate < 0 ? '▼' : ''} {Math.abs(stock.changeRate)}%</> : '-'}
                    </div>
                </div>
                </button>
            ))}
        </div>
      </div>

      <div className="flex-1 flex flex-col h-full overflow-hidden">
        <header className={`h-14 border-b flex items-center justify-between px-6 backdrop-blur-sm shrink-0 transition-colors ${isDarkMode ? 'bg-slate-800/50 border-slate-700' : 'bg-white/80 border-gray-200'}`}>
          <div className="flex items-center gap-4">
             <div><span className={`text-xl font-bold mr-2 ${isDarkMode ? 'text-white' : 'text-gray-900'}`}>{selectedStock.name}</span><span className="text-xs opacity-50">({selectedStock.code})</span></div>
             {isPriceLoading ? <i className="fa-solid fa-spinner fa-spin opacity-50"></i> : (
                 <>
                    <span className={`text-lg font-bold ${selectedStock.changeRate > 0 ? 'text-red-500' : selectedStock.changeRate < 0 ? 'text-blue-500' : ''}`}>{formatPrice(selectedStock.currentPrice, selectedStock.currency)}</span>
                 </>
             )}
          </div>
          
          <div className="flex items-center gap-4">
             <div className={`flex rounded-lg p-1 border ${isDarkMode ? 'bg-slate-900 border-slate-700' : 'bg-gray-100 border-gray-300'}`}>
                <button onClick={() => setThemeMode('light')} className={`px-2 py-1 rounded text-xs ${themeMode === 'light' ? 'bg-white shadow text-gray-800' : 'text-gray-500'}`}><i className="fa-solid fa-sun"></i></button>
                <button onClick={() => setThemeMode('auto')} className={`px-2 py-1 rounded text-xs ${themeMode === 'auto' ? 'bg-violet-500 text-white' : 'text-gray-500'}`}>Auto</button>
                <button onClick={() => setThemeMode('dark')} className={`px-2 py-1 rounded text-xs ${themeMode === 'dark' ? 'bg-slate-700 text-white' : 'text-gray-500'}`}><i className="fa-solid fa-moon"></i></button>
             </div>
             <button onClick={handleRunAnalysis} className="bg-violet-600 hover:bg-violet-700 text-white px-4 py-1.5 rounded-md text-sm font-medium transition-all shadow-lg shadow-violet-500/20 flex items-center gap-2">
               <i className="fa-solid fa-wand-magic-sparkles"></i> AI 분석
             </button>
          </div>
        </header>

        <div className="flex-1 p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 overflow-hidden">
          <div className="lg:col-span-8 flex flex-col gap-4 h-full overflow-hidden">
            <div className={`rounded-xl p-4 border flex-1 flex flex-col min-h-0 shadow-sm transition-colors ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-200'}`}>
              <div className="flex justify-between items-center mb-2 flex-wrap gap-2 shrink-0">
                 <div className="flex items-center gap-3">
                    <h2 className="opacity-60 text-sm font-semibold flex items-center gap-2"><i className="fa-solid fa-chart-line"></i> 종합 차트</h2>
                    <div className={`flex rounded-md border overflow-hidden ${isDarkMode ? 'border-slate-600' : 'border-gray-300'}`}>
                        {(['day', 'week', 'month'] as Timeframe[]).map(tf => (
                            <button key={tf} onClick={() => setTimeframe(tf)} className={`px-2 py-0.5 text-xs font-medium border-r last:border-0 ${isDarkMode ? 'border-slate-600' : 'border-gray-300'} transition-colors ${timeframe === tf ? 'bg-violet-600 text-white' : isDarkMode ? 'bg-slate-700 text-slate-400' : 'bg-gray-100 text-gray-500'}`}>{tf === 'day' ? '일봉' : tf === 'week' ? '주봉' : '월봉'}</button>
                        ))}
                    </div>
                    <div className={`flex rounded-md border overflow-hidden ml-2 ${isDarkMode ? 'border-slate-600' : 'border-gray-300'}`}>
                        <button onClick={() => setChartType('candle')} className={`px-2 py-0.5 text-xs font-medium border-r ${isDarkMode ? 'border-slate-600' : 'border-gray-300'} ${chartType === 'candle' ? 'bg-violet-600 text-white' : 'text-gray-500'}`}>캔들</button>
                        <button onClick={() => setChartType('line')} className={`px-2 py-0.5 text-xs font-medium ${chartType === 'line' ? 'bg-violet-600 text-white' : 'text-gray-500'}`}>라인</button>
                    </div>
                 </div>
                 <div className="flex gap-2 text-xs flex-wrap">
                    {['MA5', 'MA20', 'MA60'].map(ind => (
                      <button key={ind} onClick={() => setIndicators(prev => ({...prev, [ind.toLowerCase()]: !prev[ind.toLowerCase() as keyof typeof prev]}))} className={`px-3 py-1 rounded border transition-colors ${indicators[ind.toLowerCase() as keyof typeof indicators] ? 'bg-slate-700 border-slate-500 text-white' : isDarkMode ? 'bg-transparent border-slate-700 text-slate-500' : 'bg-white border-gray-300 text-gray-500'}`}>{ind}</button>
                    ))}
                    <button onClick={() => setIndicators(prev => ({...prev, vp: !prev.vp}))} className={`px-3 py-1 rounded border transition-colors flex items-center gap-1 ${indicators.vp ? 'bg-teal-500/20 border-teal-500/50 text-teal-500' : isDarkMode ? 'bg-transparent border-slate-700 text-slate-500' : 'bg-white border-gray-300 text-gray-500'}`}><i className="fa-solid fa-layer-group"></i> 매물대</button>
                 </div>
              </div>
              <div className="flex-1 w-full min-h-0 relative">
                 <StockChart data={stockData} indicators={indicators} chartType={chartType} isDarkMode={isDarkMode} />
              </div>
            </div>

            <div className="h-64 grid grid-cols-1 md:grid-cols-2 gap-4 shrink-0">
                <div className={`rounded-xl p-4 border overflow-hidden flex flex-col shadow-sm transition-colors ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-200'}`}>
                    <h2 className="opacity-60 text-sm font-semibold mb-3 flex items-center gap-2"><i className="fa-solid fa-crosshairs text-red-400"></i> 매수/매도 시그널</h2>
                    {isSignalLoading ? <div className="flex-1 flex items-center justify-center opacity-50 text-xs"><i className="fa-solid fa-circle-notch fa-spin mr-2"></i> 분석 중...</div> : tradingSignal ? (
                        <div className="flex flex-col gap-3 h-full">
                            <div className="flex items-center gap-4">
                                <div className={`px-4 py-2 rounded-lg font-bold text-lg border ${tradingSignal.type === 'BUY' ? 'bg-red-500/10 border-red-500 text-red-500' : tradingSignal.type === 'SELL' ? 'bg-blue-500/10 border-blue-500 text-blue-500' : isDarkMode ? 'bg-slate-700 border-slate-500 text-slate-300' : 'bg-gray-100 border-gray-300 text-gray-600'}`}>{tradingSignal.type === 'BUY' ? '매수' : tradingSignal.type === 'SELL' ? '매도' : '관망'}</div>
                                <div className="flex flex-col"><span className="text-xs opacity-60">신뢰도</span><div className="flex items-center gap-2"><div className={`w-24 h-2 rounded-full overflow-hidden ${isDarkMode ? 'bg-slate-700' : 'bg-gray-200'}`}><div className={`h-full ${tradingSignal.score > 70 ? 'bg-violet-500' : 'bg-gray-500'}`} style={{ width: `${tradingSignal.score}%` }}></div></div><span className="text-xs font-bold text-violet-500">{tradingSignal.score}%</span></div></div>
                            </div>
                            <ul className="space-y-1 overflow-y-auto">{tradingSignal.reason.map((r, i) => (<li key={i} className={`text-xs flex items-start gap-2 ${isDarkMode ? 'text-slate-300' : 'text-gray-600'}`}><i className="fa-solid fa-check text-[10px] mt-0.5 opacity-50"></i>{r}</li>))}</ul>
                        </div>
                    ) : <div className="flex-1 flex items-center justify-center opacity-50 text-xs">데이터 없음</div>}
                </div>

                <div className={`rounded-xl p-4 border overflow-hidden flex flex-col shadow-sm transition-colors ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-200'}`}>
                    <h2 className="opacity-60 text-sm font-semibold mb-3 flex items-center gap-2"><i className="fa-regular fa-newspaper"></i> 관련 뉴스</h2>
                    <div className="flex-1 overflow-y-auto space-y-2 pr-2 custom-scrollbar">
                        {news.length === 0 ? <div className="flex items-center justify-center h-full opacity-50 text-xs"><i className="fa-solid fa-circle-notch fa-spin mr-2"></i> 뉴스 로딩...</div> : news.map((item, idx) => (
                            <a key={idx} href={item.url} target="_blank" rel="noopener noreferrer" className={`flex justify-between items-center p-2 rounded border transition-all group ${isDarkMode ? 'bg-slate-700/50 hover:bg-slate-700 border-slate-700' : 'bg-gray-50 hover:bg-gray-100 border-gray-100'}`}>
                                <span className={`text-sm font-medium truncate flex-1 group-hover:text-violet-500 ${isDarkMode ? 'text-slate-300' : 'text-gray-700'}`}>{item.title}</span>
                                <div className="flex items-center gap-2 ml-4"><span className="text-[10px] opacity-50 whitespace-nowrap">{item.source || 'Web'}</span></div>
                            </a>
                        ))}
                    </div>
                </div>
            </div>
          </div>

          <div className="lg:col-span-4 h-full flex flex-col overflow-hidden">
            <AnalysisPanel chatHistory={chatHistory} onSendMessage={handleSendMessage} isLoading={isAiLoading} isDarkMode={isDarkMode} />
          </div>
        </div>
      </div>
    </div>
  );
};

export default App;
