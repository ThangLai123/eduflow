import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

export interface ModalPortalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
  maxWidth?: string; // Ví dụ: 'max-w-md', 'max-w-lg', 'max-w-xl'
  showCloseButton?: boolean;
}

/**
 * ModalPortal: Hiển thị Modal độc lập toàn màn hình sử dụng React Portal (document.body)
 * - Tông màu: Nền mờ dịu mắt bg-slate-900/40 backdrop-blur-[2px], không gây tối quá mức
 * - Phủ kín viewport: fixed inset-0 z-[9999], không bị header hay sidebar che khuất
 * - Luôn căn giữa, nền trắng rõ ràng bg-surface, bo góc rounded-2xl, đổ bóng shadow-2xl
 * - Thân modal cuộn riêng biệt, nút bên dưới không bị che khuất trên màn hình nhỏ
 * - Khóa cuộn trang nền khi mở và khôi phục khi đóng
 * - Phím Escape và nhấp ra ngoài để đóng
 */
export const ModalPortal: React.FC<ModalPortalProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  icon,
  children,
  maxWidth = 'max-w-md',
  showCloseButton = true
}) => {
  const modalBoxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;

    // 1. Khóa cuộn trang nền khi modal mở
    const originalOverflow = document.body.style.overflow;
    const originalPaddingRight = document.body.style.paddingRight;
    
    // Ngăn giật màn hình khi thanh cuộn ẩn đi
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
    if (scrollbarWidth > 0) {
      document.body.style.paddingRight = `${scrollbarWidth}px`;
    }
    document.body.style.overflow = 'hidden';

    // 2. Lắng nghe phím Escape
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = originalOverflow;
      document.body.style.paddingRight = originalPaddingRight;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const modalContent = (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-4 bg-slate-900/40 backdrop-blur-[2px] animate-in fade-in duration-150"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-portal-title"
    >
      <div
        ref={modalBoxRef}
        onClick={(e) => e.stopPropagation()}
        className={`w-full ${maxWidth} max-h-[90vh] flex flex-col rounded-xl border border-border bg-surface shadow-xl overflow-hidden animate-in zoom-in-95 duration-150`}
      >
        {/* Header cố định */}
        <div className="flex items-start justify-between border-b border-border px-4 py-3 shrink-0 bg-surface">
          <div className="flex items-center gap-2 min-w-0 pr-2">
            {icon && <div className="shrink-0">{icon}</div>}
            <div className="min-w-0">
              <h3 id="modal-portal-title" className="text-[15px] font-bold text-textPrimary leading-snug truncate">
                {title}
              </h3>
              {subtitle && (
                <p className="text-xs text-textSecondary mt-0.5 leading-snug">
                  {subtitle}
                </p>
              )}
            </div>
          </div>
          {showCloseButton && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-8 sm:w-8 flex items-center justify-center rounded-lg text-textSecondary hover:text-textPrimary hover:bg-slate-100 transition shrink-0 active:scale-95"
              aria-label="Đóng"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Nội dung modal có thanh cuộn riêng */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 no-scrollbar">
          {children}
        </div>
      </div>
    </div>
  );

  // Render qua React Portal vào document.body
  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalContent, document.body);
  }

  return modalContent;
};
