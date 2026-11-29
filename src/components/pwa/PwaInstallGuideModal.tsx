import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  MoreVertical,
  PlusSquare,
  Share,
  Smartphone,
  X,
} from 'lucide-react';
import {
  getPwaState,
  subscribePwaState,
  triggerPwaInstallPrompt,
  type PwaState,
} from '../../utils/pwaManager';

interface PwaInstallGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const PwaInstallGuideModal: React.FC<PwaInstallGuideModalProps> = ({
  isOpen,
  onClose,
}) => {
  const [pwa, setPwa] = useState<PwaState>(getPwaState);
  const [installing, setInstalling] = useState(false);

  useEffect(() => subscribePwaState(setPwa), []);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleInstallClick = async () => {
    setInstalling(true);
    try {
      await triggerPwaInstallPrompt();
    } finally {
      setInstalling(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-0 sm:p-4 animate-in fade-in duration-150"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Cài đặt ứng dụng EduFlow"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-t-2xl sm:rounded-2xl border border-border bg-surface shadow-2xl overflow-hidden max-h-[88dvh] flex flex-col"
      >
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-border">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/branding/eduflow-icon.png"
              alt="EduFlow"
              className="h-8 w-8 rounded-lg object-contain shrink-0"
            />
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-textPrimary truncate">
                Cài đặt ứng dụng EduFlow
              </h3>
              <p className="text-[11px] text-textSecondary truncate">
                Mở nhanh từ màn hình chính như ứng dụng di động
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-xl text-textSecondary hover:text-textPrimary hover:bg-slate-100 cursor-pointer"
            aria-label="Đóng"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4 space-y-3.5 overflow-y-auto pb-[calc(env(safe-area-inset-bottom,0px)+1rem)] text-xs">
          {pwa.isStandalone ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-emerald-900 flex items-start gap-2.5">
              <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold">EduFlow đã được cài đặt trên thiết bị này</p>
                <p className="text-emerald-800/90 leading-relaxed">
                  Thầy/Cô đang sử dụng EduFlow ở chế độ ứng dụng độc lập toàn màn hình.
                </p>
              </div>
            </div>
          ) : (
            <>
              {/* Direct install prompt when supported (Android Chrome / Edge / Desktop Chrome) */}
              {pwa.canPromptInstall && (
                <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3.5 space-y-2.5">
                  <div className="flex items-center gap-2 font-bold text-primary">
                    <Smartphone className="h-4 w-4 shrink-0" />
                    <span>Cài đặt nhanh 1 chạm</span>
                  </div>
                  <p className="text-textSecondary leading-relaxed">
                    Thiết bị hỗ trợ cài đặt trực tiếp EduFlow lên màn hình chính mà không cần tải qua kho ứng dụng.
                  </p>
                  <button
                    type="button"
                    disabled={installing}
                    onClick={() => void handleInstallClick()}
                    className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-primary hover:bg-primary-hover text-white font-bold text-xs shadow-xs transition active:scale-95 cursor-pointer disabled:opacity-60"
                  >
                    <Download className="h-4 w-4" />
                    <span>{installing ? 'Đang mở hộp thoại cài đặt...' : 'Cài đặt EduFlow ngay'}</span>
                  </button>
                </div>
              )}

              {/* iPhone / iPad Safari Guide */}
              <div className="rounded-xl border border-border bg-slate-50/70 p-3.5 space-y-2">
                <div className="font-bold text-textPrimary flex items-center gap-1.5">
                  <Share className="h-3.5 w-3.5 text-primary" />
                  <span>Trên iPhone / iPad (Safari)</span>
                </div>
                <ol className="space-y-1.5 text-textSecondary list-decimal pl-4 leading-relaxed">
                  <li>Mở website EduFlow bằng trình duyệt <strong className="text-textPrimary">Safari</strong>.</li>
                  <li>
                    Nhấn biểu tượng <strong className="text-textPrimary">Chia sẻ</strong> (ô vuông có mũi tên hướng lên) ở thanh dưới màn hình.
                  </li>
                  <li>
                    Cuộn xuống và chọn <strong className="text-textPrimary inline-flex items-center gap-1"><PlusSquare className="h-3 w-3 inline" /> Thêm vào Màn hình chính</strong> → nhấn <strong className="text-textPrimary">Thêm</strong>.
                  </li>
                </ol>
              </div>

              {/* Android Chrome / Edge Manual Fallback */}
              <div className="rounded-xl border border-border bg-slate-50/70 p-3.5 space-y-2">
                <div className="font-bold text-textPrimary flex items-center gap-1.5">
                  <MoreVertical className="h-3.5 w-3.5 text-primary" />
                  <span>Trên điện thoại Android (Chrome / Edge)</span>
                </div>
                <ol className="space-y-1.5 text-textSecondary list-decimal pl-4 leading-relaxed">
                  <li>Mở EduFlow bằng trình duyệt <strong className="text-textPrimary">Google Chrome</strong>.</li>
                  <li>Nhấn nút menu <strong className="text-textPrimary">⋮</strong> ở góc trên bên phải trình duyệt.</li>
                  <li>Chọn <strong className="text-textPrimary">Cài đặt ứng dụng</strong> hoặc <strong className="text-textPrimary">Thêm vào màn hình chính</strong> → xác nhận <strong className="text-textPrimary">Cài đặt</strong>.</li>
                </ol>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
