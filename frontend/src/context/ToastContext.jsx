import React, { createContext, useContext, useState, useCallback } from 'react';

const ToastContext = createContext(null);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const showToast = useCallback((message, type = 'info', duration = 3500) => {
    const id = Date.now() + Math.random().toString(36).substring(2, 5);
    setToasts((prev) => [...prev, { id, message, type }]);

    if (duration > 0) {
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, duration);
    }
  }, []);

  const removeToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  return (
    <ToastContext.Provider value={{ showToast, removeToast }}>
      {children}
      {/* Toast container */}
      <div className="fixed bottom-20 md:bottom-5 right-5 z-[20000] flex flex-col gap-2 max-w-sm pointer-events-none">
        {toasts.map((toast) => {
          const bgColors = {
            success: 'bg-white text-nobunaga-dark border-emerald-600',
            error: 'bg-nobunaga-red text-white border-nobunaga-crimson',
            warning: 'bg-amber-50 text-nobunaga-dark border-amber-500',
            info: 'bg-nobunaga-dark text-white border-nobunaga-red'
          };
          return (
            <div
              key={toast.id}
              className={`pointer-events-auto px-4 py-3 shadow-xl border-l-4 border text-sm font-medium flex items-center justify-between gap-3 animate-fade-in ${
                bgColors[toast.type] || bgColors.info
              }`}
            >
              <span>{toast.message}</span>
              <button
                onClick={() => removeToast(toast.id)}
                className="opacity-70 hover:opacity-100 transition-opacity ml-2 text-lg leading-none"
              >
                &times;
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) {
    return { showToast: (msg) => console.log('Toast:', msg), removeToast: () => {} };
  }
  return context;
}
