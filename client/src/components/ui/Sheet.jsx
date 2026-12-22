import { useEffect } from 'react';
import { X } from 'lucide-react';

export function Sheet({ open, onClose, title, children }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-[#121B26]/40 backdrop-blur-[3px] p-0 md:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title || 'Dialog'}
    >
      <div
        className="w-full max-w-[430px] bg-white rounded-t-[22px] md:rounded-[18px] p-5 pb-7 md:pb-5 shadow-[0_18px_60px_rgba(0,0,0,0.16)] max-h-[85vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3 mb-4 border-b border-[#EAEBEC]">
          <h2 className="text-[20px] font-bold tracking-[-0.6px] text-ink">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-2 rounded-xl text-ink hover:bg-[#F3F4F5] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#244F42]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
