import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

export interface EduFlowModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: React.ReactNode;
  children: React.ReactNode;
  maxWidth?: string; // Mặc định 'max-w-md', hỗ trợ 'max-w-sm', 'max-w-lg', 'max-w-xl', 'max-w-2xl'
  showCloseButton?: boolean;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  disabled?: boolean;
}

/**
 * EduFlowModal: Component Modal chuẩn dùng chung toàn hệ thống EduFlow
 * - Kết xuất qua React Portal trực tiếp vào document.body
 * - Phủ toàn bộ viewport 100vw x 100vh, bao trùm đồng đều cả Topbar và Sidebar
 * - Tông nền nhẹ bg-slate-900/30 backdrop-blur-[2px], không gây tối xám đen cục bộ
 * - Nền thẻ modal trắng sáng bg-white, bo góc rounded-2xl, đổ bóng shadow-2xl
 * - Căn giữa màn hình, chiều cao tối đa max-h-[90vh], thân cuộn độc lập khi tràn
 * - Khóa cuộn trang nền và bù trừ thanh cuộn chống giật layout
 * - Hỗ trợ phím Escape, click backdrop và nút đóng X (chống thao tác khi submitting)
 */
export const EduFlowModal: React.FC<EduFlowModalProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  icon,
  children,
  maxWidth = 'max-w-md',
  showCloseButton = true,
  closeOnBackdrop = true,
  closeOnEscape = true,
  disabled = false
}) => {
  const modalBoxRef = useRef<HTMLDivElement>(null);

  // 1. Khóa cuộn trang nền & lắng nghe phím Escape khi mở modal
  useEffect(() => {
    if (!isOpen) return;

    const originalOverflow = document.body.style.overflow;
    const originalPaddingRight = document.body.style.paddingRight;

    // Tính toán độ rộng thanh cuộn để tránh giật giao diện
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
    if (scrollbarWidth > 0) {
      document.body.style.paddingRight = `${scrollbarWidth}px`;
    }
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && closeOnEscape && !disabled) {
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
  }, [isOpen, closeOnEscape, disabled, onClose]);

  if (!isOpen) return null;

  const handleBackdropClick = (e: React.MouseEvent<HTMLDivElement>) => {
    // Chỉ đóng khi click trực tiếp vào lớp phủ backdrop ngoài cùng
    if (e.target === e.currentTarget && closeOnBackdrop && !disabled) {
      onClose();
    }
  };

  const modalContent = (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-4 md:p-6 bg-slate-900/30 backdrop-blur-[2px] animate-in fade-in duration-150"
      onClick={handleBackdropClick}
      role="dialog"
      aria-modal="true"
      aria-labelledby="eduflow-modal-title"
    >
      <div
        ref={modalBoxRef}
        onClick={(e) => e.stopPropagation()}
        className={`w-full ${maxWidth} max-h-[90dvh] flex flex-col rounded-2xl border border-slate-200/80 bg-white shadow-2xl overflow-hidden animate-in zoom-in-95 duration-150`}
      >
        {/* Header cố định */}
        <div className="flex items-start justify-between border-b border-slate-100 px-4 sm:px-5 py-3.5 sm:py-4 shrink-0 bg-white">
          <div className="flex items-center gap-2.5 min-w-0 pr-2">
            {icon && <div className="shrink-0">{icon}</div>}
            <div className="min-w-0">
              <h3 id="eduflow-modal-title" className="text-sm sm:text-base font-bold text-textPrimary leading-snug truncate">
                {title}
              </h3>
              {subtitle && (
                <div className="text-xs text-textSecondary mt-0.5 leading-relaxed truncate">
                  {subtitle}
                </div>
              )}
            </div>
          </div>
          {showCloseButton && (
            <button
              type="button"
              disabled={disabled}
              onClick={onClose}
              className="p-1.5 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-textSecondary hover:text-textPrimary hover:bg-slate-100 transition shrink-0 active:scale-95 disabled:opacity-50 cursor-pointer"
              aria-label="Đóng"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Nội dung bên trong (Form / Content) */}
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
          {children}
        </div>
      </div>
    </div>
  );

  // Render trực tiếp qua Portal tới document.body
  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalContent, document.body);
  }

  return modalContent;
};

export default EduFlowModal;
