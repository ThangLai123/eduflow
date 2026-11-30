import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

interface MobileBottomSheetProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  children: React.ReactNode;
  maxHeightClass?: string;
}

export const MobileBottomSheet: React.FC<MobileBottomSheetProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  children,
  maxHeightClass = 'max-h-[calc(var(--ef-vvh,100dvh)-3rem)]',
}) => {
  const dragStartYRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleTouchStartDrag = (e: React.TouchEvent) => {
    dragStartYRef.current = e.touches[0]?.clientY ?? null;
  };

  const handleTouchEndDrag = (e: React.TouchEvent) => {
    if (dragStartYRef.current === null) return;
    const endY = e.changedTouches[0]?.clientY ?? dragStartYRef.current;
    if (endY - dragStartYRef.current > 60) {
      onClose();
    }
    dragStartYRef.current = null;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/45 backdrop-blur-[2px] animate-in fade-in duration-150"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title || 'Tùy chọn'}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-lg rounded-t-2xl bg-surface border-t border-x border-border shadow-2xl flex flex-col overflow-hidden ${maxHeightClass} animate-in slide-in-from-bottom-4 duration-200`}
      >
        {/* Drag handle (vuốt xuống để đóng kiểu native app) */}
        <div
          className="ef-app-chrome flex justify-center pt-2.5 pb-1.5 shrink-0 cursor-grab"
          onTouchStart={handleTouchStartDrag}
          onTouchEnd={handleTouchEndDrag}
        >
          <div className="h-1 w-10 rounded-full bg-slate-300" />
        </div>

        {/* Header */}
        {(title || subtitle) && (
          <div className="flex items-center justify-between gap-2 px-4 pb-2.5 border-b border-border shrink-0">
            <div className="min-w-0">
              {title && (
                <h3 className="text-sm font-bold text-textPrimary truncate">
                  {title}
                </h3>
              )}
              {subtitle && (
                <p className="text-[11px] text-textSecondary truncate">
                  {subtitle}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-xl text-textSecondary hover:text-textPrimary hover:bg-slate-100 active:scale-95 transition cursor-pointer shrink-0"
              aria-label="Đóng"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Scrollable body with iOS safe-area bottom */}
        <div className="overflow-y-auto px-4 py-3 pb-[calc(env(safe-area-inset-bottom,0px)+1rem)]">
          {children}
        </div>
      </div>
    </div>
  );
};
