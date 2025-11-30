
export interface StockDataPoint {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  ma5?: number;
  ma20?: number;
  ma60?: number;
  rsi?: number;
}

export interface StockInfo {
  code: string;
  name: string;
  currentPrice: number;
  change: number;
  changeRate: number;
  sector: string;
  lastUpdated?: Date;
  currency?: 'KRW' | 'USD';
}

export interface NewsItem {
  title: string;
  url: string;
  source?: string;
  snippet?: string;
  publishedTime?: string;
}

export interface TradingSignal {
  type: 'BUY' | 'SELL' | 'HOLD';
  score: number; // 0-100
  reason: string[];
  timestamp: Date;
}

export enum AnalysisType {
  MARKET = 'MARKET',
  STOCK = 'STOCK',
  PREDICTION = 'PREDICTION'
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'model' | 'system';
  text: string;
  timestamp: Date;
  isLoading?: boolean;
  relatedLinks?: NewsItem[];
}

export type TimeRange = '1D' | '1W' | '1M' | '3M' | '1Y';

export type Timeframe = 'day' | 'week' | 'month';

export type ThemeMode = 'dark' | 'light' | 'auto';

export type ChartType = 'candle' | 'line';

export type UpdateInterval = 30000 | 60000 | 300000 | null; // ms or null for manual

export interface StockGroup {
  id: string;
  name: string;
  stocks: StockInfo[];
}