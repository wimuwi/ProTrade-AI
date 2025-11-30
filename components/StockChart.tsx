
import React, { useMemo, useState, useEffect, useRef } from 'react';
import {
  ComposedChart,
  Line,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Area,
  BarChart,
  Cell
} from 'recharts';
import { StockDataPoint, ChartType } from '../types';

interface StockChartProps {
  data: StockDataPoint[];
  indicators: {
    ma5: boolean;
    ma20: boolean;
    ma60: boolean;
    vol: boolean;
    vp: boolean; // Volume Profile (Maemuldae)
  };
  chartType: ChartType;
  isDarkMode: boolean;
}

// Custom Tooltip component
const CustomTooltip = ({ active, payload, label, isDarkMode }: any) => {
  if (active && payload && payload.length) {
    // Find the main data payload
    const data = payload[0]?.payload; 
    if (!data) return null;

    const isUp = data.close >= data.open;
    const diff = data.close - data.open;
    const rate = ((diff / data.open) * 100).toFixed(2);

    return (
      <div className={`border p-3 rounded shadow-lg text-xs z-50 min-w-[120px] ${isDarkMode ? 'bg-slate-800 border-slate-700 text-slate-200' : 'bg-white border-gray-200 text-gray-800'}`}>
        <p className={`font-bold mb-2 border-b pb-1 ${isDarkMode ? 'border-slate-700 text-slate-200' : 'border-gray-100 text-gray-900'}`}>{label}</p>
        <div className="space-y-1">
          <div className="flex justify-between gap-4"><span className="opacity-60">시가</span> <span>{data.open.toLocaleString()}</span></div>
          <div className="flex justify-between gap-4"><span className="opacity-60">고가</span> <span className="text-red-500">{data.high.toLocaleString()}</span></div>
          <div className="flex justify-between gap-4"><span className="opacity-60">저가</span> <span className="text-blue-500">{data.low.toLocaleString()}</span></div>
          <div className="flex justify-between gap-4"><span className="opacity-60">종가</span> <span className={`font-bold ${isUp ? "text-red-500" : "text-blue-500"}`}>{data.close.toLocaleString()}</span></div>
          <div className="flex justify-between gap-4 pt-1 border-t border-dashed border-gray-500/20">
             <span className="opacity-60">등락</span> 
             <span className={isUp ? "text-red-500" : "text-blue-500"}>{isUp ? '+' : ''}{rate}%</span>
          </div>
          <div className="flex justify-between gap-4 pt-1"><span className="opacity-60">거래량</span> <span>{data.volume.toLocaleString()}</span></div>
        </div>
      </div>
    );
  }
  return null;
};

const StockChart: React.FC<StockChartProps> = ({ data, indicators, chartType, isDarkMode }) => {
  // State for View Window
  // Instead of start/end indices, we track 'viewCount' (how many bars to show).
  // The End Index is ALWAYS locked to the latest data (right side).
  const [viewCount, setViewCount] = useState(60); 
  
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ x: number, initialViewCount: number } | null>(null);

  useEffect(() => {
    // Reset view count when data completely changes (e.g. symbol switch), 
    // but keep it if just appending. For simplicity, reset to 60.
    if (data && data.length > 0) {
      setViewCount(60);
    }
  }, [data?.length === 0]); // Only reset if data goes from empty to populated

  // Drag Handlers for Zoom/Compression
  const handleMouseDown = (e: React.MouseEvent) => {
    setIsDragging(true);
    dragStartRef.current = {
      x: e.clientX,
      initialViewCount: viewCount
    };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging || !dragStartRef.current || !data) return;

    const diffX = e.clientX - dragStartRef.current.x;
    
    // Sensitivity: Dragging 5 pixels changes view by 1 bar
    const barsToChange = Math.round(diffX / 5);
    
    // Dragging Right (Positive) -> Decrease View Count (Zoom In)
    // Dragging Left (Negative) -> Increase View Count (Zoom Out)
    let newViewCount = dragStartRef.current.initialViewCount - barsToChange;
    
    // Bounds check
    // Min 10 bars, Max all bars
    newViewCount = Math.max(10, Math.min(data.length, newViewCount));

    setViewCount(newViewCount);
  };

  const handleMouseUp = () => {
    setIsDragging(false);
    dragStartRef.current = null;
  };

  const visibleData = useMemo(() => {
    if (!data || data.length === 0) return [];
    
    const endIndex = data.length - 1;
    const startIndex = Math.max(0, data.length - viewCount);

    // Transform data for Candlestick rendering
    return data.slice(startIndex, endIndex + 1).map(d => ({
      ...d,
      candleWick: [d.low, d.high],
      candleBody: [Math.min(d.open, d.close), Math.max(d.open, d.close)],
      isRising: d.close >= d.open
    }));
  }, [data, viewCount]);

  const yDomain = useMemo(() => {
    if (visibleData.length === 0) return [0, 0];
    const minPrice = Math.min(...visibleData.map(d => d.low));
    const maxPrice = Math.max(...visibleData.map(d => d.high));
    const buffer = (maxPrice - minPrice) * 0.1; 
    return [minPrice - buffer, maxPrice + buffer];
  }, [visibleData]);

  // Volume Profile Logic
  const volumeProfileData = useMemo(() => {
    if (!indicators.vp || visibleData.length === 0) return [];
    const min = yDomain[0];
    const max = yDomain[1];
    const domainRange = max - min;
    const buckets = 12; 
    const bucketSize = domainRange / buckets;
    const profile = new Array(buckets).fill(0);

    visibleData.forEach(point => {
        const price = (point.high + point.low + point.close) / 3;
        const bucketIndex = Math.floor((price - min) / bucketSize);
        if (bucketIndex >= 0 && bucketIndex < buckets) profile[bucketIndex] += point.volume;
    });
    const maxVolume = Math.max(...profile);
    return profile.map((vol, idx) => ({
        bottom: ((idx * bucketSize) / domainRange) * 100,
        height: (bucketSize / domainRange) * 100,
        width: maxVolume > 0 ? (vol / maxVolume) * 40 : 0,
        volume: vol
    }));
  }, [visibleData, indicators.vp, yDomain]);

  if (!data || data.length === 0) {
    return <div className="flex items-center justify-center h-full opacity-50">데이터 로딩 중...</div>;
  }

  // Define colors
  const gridColor = isDarkMode ? "#334155" : "#e2e8f0";
  const axisColor = isDarkMode ? "#94a3b8" : "#64748b";
  const upColor = "#ef4444";   // Red
  const downColor = "#3b82f6"; // Blue
  const volumeUpColor = "#ef4444"; 
  const volumeDownColor = "#3b82f6";

  // Volume Profile Colors (High Visibility)
  // Dark Mode: Bright Cyan/Aqua
  // Light Mode: Deep Teal
  const vpBarColor = isDarkMode ? "bg-cyan-400/20" : "bg-teal-600/20";
  const vpBorderColor = isDarkMode ? "border-cyan-400/50" : "border-teal-600/50";
  const vpTextColor = isDarkMode ? "text-cyan-300" : "text-teal-700";

  return (
    <div 
        className={`w-full h-full flex flex-col gap-1 select-none ${isDragging ? 'cursor-col-resize' : 'cursor-ew-resize'}`}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        title="좌우로 드래그하여 차트 기간을 조절하세요"
    >
      
      {/* 1. Main Price Chart (Top 75%) */}
      <div className={`relative flex-1 min-h-0 w-full rounded-t-lg ${isDarkMode ? 'bg-slate-800' : 'bg-white'}`}>
        
        {/* Volume Profile Overlay */}
        {indicators.vp && (
            <div className="absolute top-2 bottom-2 left-0 right-[60px] pointer-events-none z-0 overflow-hidden">
                {volumeProfileData.map((bar, idx) => (
                    <div 
                        key={idx}
                        className="absolute right-0 flex items-center justify-start transition-all duration-200 ease-out"
                        style={{
                            bottom: `${bar.bottom}%`,
                            height: `${bar.height}%`,
                            width: `${bar.width}%`,
                        }}
                    >
                        <div className={`h-[90%] w-full border-l-2 rounded-l-sm flex items-center ${vpBarColor} ${vpBorderColor}`}>
                           {bar.volume > 0 && (
                             <span className={`text-[9px] ml-1 font-bold font-mono ${vpTextColor}`}>
                               {(bar.volume / 1000).toFixed(0)}K
                             </span>
                           )}
                        </div>
                    </div>
                ))}
            </div>
        )}

        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart 
            data={visibleData} 
            syncId="stockChart"
            margin={{ top: 10, right: 10, left: 0, bottom: 0 }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={true} />
            <XAxis dataKey="date" tick={false} axisLine={false} height={1} />
            <YAxis 
              domain={yDomain} 
              stroke={axisColor} 
              tick={{ fontSize: 11 }}
              tickFormatter={(val) => Math.floor(val).toLocaleString()}
              orientation="right"
              width={60}
            />
            <Tooltip content={<CustomTooltip isDarkMode={isDarkMode} />} />

            {/* Render Candles or Line */}
            {chartType === 'line' ? (
                <Area 
                  type="monotone" 
                  dataKey="close" 
                  stroke="#8b5cf6" 
                  fill="url(#colorClose)" 
                  strokeWidth={2}
                  fillOpacity={0.1}
                  isAnimationActive={false} // Disable animation for performance during drag
                />
            ) : (
                <>
                   {/* Candle Wick */}
                   <Bar dataKey="candleWick" barSize={1} isAnimationActive={false}>
                      {visibleData.map((entry, index) => (
                        <Cell key={`wick-${index}`} fill={entry.isRising ? upColor : downColor} />
                      ))}
                   </Bar>
                   {/* Candle Body */}
                   <Bar dataKey="candleBody" barSize={8} isAnimationActive={false}>
                      {visibleData.map((entry, index) => (
                        <Cell key={`body-${index}`} fill={entry.isRising ? upColor : downColor} />
                      ))}
                   </Bar>
                </>
            )}

            {/* Moving Averages */}
            {indicators.ma5 && <Line type="monotone" dataKey="ma5" stroke="#ef4444" dot={false} strokeWidth={1} isAnimationActive={false} />}
            {indicators.ma20 && <Line type="monotone" dataKey="ma20" stroke="#f59e0b" dot={false} strokeWidth={1} isAnimationActive={false} />}
            {indicators.ma60 && <Line type="monotone" dataKey="ma60" stroke="#10b981" dot={false} strokeWidth={1} isAnimationActive={false} />}

            <defs>
              <linearGradient id="colorClose" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#8b5cf6" stopOpacity={0.2}/>
                <stop offset="95%" stopColor="#8b5cf6" stopOpacity={0}/>
              </linearGradient>
            </defs>
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {/* 2. Volume Chart (Bottom 25%) */}
      {indicators.vol && (
          <div className={`h-[25%] w-full rounded-b-lg p-1 ${isDarkMode ? 'bg-slate-800' : 'bg-white'}`}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart 
                data={visibleData}
                syncId="stockChart"
                margin={{ top: 0, right: 10, left: 0, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={true} />
                <XAxis 
                  dataKey="date" 
                  stroke={axisColor} 
                  tick={{ fontSize: 10 }} 
                  minTickGap={30}
                  tickFormatter={(str) => str.substring(5)}
                />
                <YAxis 
                    orientation="right" 
                    stroke={axisColor} 
                    tick={{ fontSize: 10 }}
                    tickFormatter={(val) => `${(val/1000).toFixed(0)}K`}
                    width={60}
                />
                <Tooltip 
                    cursor={{ fill: isDarkMode ? '#ffffff10' : '#00000005' }}
                    content={<CustomTooltip isDarkMode={isDarkMode} />}
                />
                <Bar dataKey="volume" barSize={visibleData.length > 50 ? 4 : 8} isAnimationActive={false}>
                  {visibleData.map((entry, index) => {
                      const prevVol = index > 0 ? visibleData[index-1].volume : entry.volume;
                      const isMore = entry.volume >= prevVol;
                      return <Cell key={`vol-${index}`} fill={isMore ? volumeUpColor : volumeDownColor} />;
                  })}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
      )}
    </div>
  );
};

export default StockChart;
