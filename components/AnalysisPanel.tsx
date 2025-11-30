
import React, { useState, useRef, useEffect } from 'react';
import ReactMarkdown from 'react-markdown';
import { ChatMessage, NewsItem } from '../types';

interface AnalysisPanelProps {
  chatHistory: ChatMessage[];
  onSendMessage: (msg: string) => void;
  isLoading: boolean;
  isDarkMode: boolean;
}

const AnalysisPanel: React.FC<AnalysisPanelProps> = ({ chatHistory, onSendMessage, isLoading, isDarkMode }) => {
  const [input, setInput] = useState('');
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [chatHistory, isLoading]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || isLoading) return;
    onSendMessage(input);
    setInput('');
  };

  return (
    <div className={`flex flex-col h-full rounded-xl overflow-hidden border shadow-sm transition-colors ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-white border-gray-200'}`}>
      {/* Header */}
      <div className={`p-4 border-b flex justify-between items-center ${isDarkMode ? 'bg-slate-800/50 border-slate-700' : 'bg-white border-gray-100'}`}>
        <h2 className={`text-sm font-bold flex items-center gap-2 ${isDarkMode ? 'text-slate-100' : 'text-gray-900'}`}>
          <i className="fa-solid fa-robot text-violet-500"></i>
          AI 애널리스트
        </h2>
        <span className={`text-xs px-2 py-1 rounded ${isDarkMode ? 'text-slate-500 bg-slate-800' : 'text-gray-500 bg-gray-100'}`}>Gemini 2.5 Flash</span>
      </div>

      {/* Messages Area */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 custom-scrollbar">
        {chatHistory.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center opacity-50 text-sm gap-2">
            <i className="fa-regular fa-comments text-2xl"></i>
            <p>종목 분석을 요청하거나 시장 상황을 물어보세요.</p>
          </div>
        ) : (
          chatHistory.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[90%] rounded-2xl px-4 py-3 text-sm leading-relaxed shadow-sm ${
                  msg.role === 'user'
                    ? 'bg-violet-600 text-white rounded-br-none'
                    : isDarkMode 
                      ? 'bg-slate-700 text-slate-200 rounded-bl-none'
                      : 'bg-gray-100 text-gray-800 rounded-bl-none'
                }`}
              >
                 {msg.role === 'model' ? (
                   <ReactMarkdown 
                    components={{
                      ul: ({node, ...props}) => <ul className="list-disc pl-4 my-2" {...props} />,
                      li: ({node, ...props}) => <li className="mb-1" {...props} />,
                      h3: ({node, ...props}) => <h3 className={`font-bold text-base mt-2 mb-1 ${isDarkMode ? 'text-white' : 'text-gray-900'}`} {...props} />,
                      strong: ({node, ...props}) => <strong className={`font-bold ${isDarkMode ? 'text-indigo-300' : 'text-indigo-600'}`} {...props} />
                    }}
                   >
                     {msg.text}
                   </ReactMarkdown>
                 ) : (
                   msg.text
                 )}
              </div>
              
              {/* Related Links */}
              {msg.relatedLinks && msg.relatedLinks.length > 0 && (
                <div className="mt-2 ml-1 flex flex-wrap gap-2 max-w-[90%]">
                    {msg.relatedLinks.map((link, idx) => (
                        <a 
                            key={idx} 
                            href={link.url} 
                            target="_blank" 
                            rel="noopener noreferrer"
                            className={`text-xs border px-2 py-1 rounded-md transition-colors truncate max-w-[200px] flex items-center ${
                                isDarkMode 
                                ? 'bg-slate-800 border-slate-600 hover:border-violet-500 text-slate-400 hover:text-violet-500' 
                                : 'bg-white border-gray-300 hover:border-violet-500 text-gray-500 hover:text-violet-500'
                            }`}
                        >
                            <i className="fa-solid fa-link mr-1"></i>
                            {link.title}
                        </a>
                    ))}
                </div>
              )}
              
              <span className="text-[10px] opacity-50 mt-1 px-1">
                {msg.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
            </div>
          ))
        )}
        
        {isLoading && (
          <div className="flex items-start">
            <div className={`rounded-2xl rounded-bl-none px-4 py-3 ${isDarkMode ? 'bg-slate-700' : 'bg-gray-100'}`}>
              <div className="flex gap-1">
                <div className="w-2 h-2 opacity-50 bg-current rounded-full animate-bounce"></div>
                <div className="w-2 h-2 opacity-50 bg-current rounded-full animate-bounce delay-75"></div>
                <div className="w-2 h-2 opacity-50 bg-current rounded-full animate-bounce delay-150"></div>
              </div>
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Input Area */}
      <div className={`p-3 border-t ${isDarkMode ? 'bg-slate-800 border-slate-700' : 'bg-gray-50 border-gray-200'}`}>
        <form onSubmit={handleSubmit} className="relative">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="AI에게 종목 분석 요청..."
            className={`w-full border rounded-full pl-4 pr-12 py-3 text-sm focus:outline-none focus:border-violet-500 focus:ring-1 focus:ring-violet-500 transition-colors ${
                isDarkMode 
                ? 'bg-slate-900 border-slate-600 text-white placeholder-slate-500' 
                : 'bg-white border-gray-300 text-gray-900 placeholder-gray-400'
            }`}
            disabled={isLoading}
          />
          <button
            type="submit"
            disabled={isLoading || !input.trim()}
            className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center bg-violet-600 text-white rounded-full hover:bg-violet-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            <i className="fa-solid fa-paper-plane text-xs"></i>
          </button>
        </form>
      </div>
    </div>
  );
};

export default AnalysisPanel;
