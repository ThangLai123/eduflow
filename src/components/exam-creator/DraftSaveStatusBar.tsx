import React from 'react';
import {
  CheckCircle2,
  CloudOff,
  Loader2,
  AlertTriangle,
  CloudUpload,
  GitMerge,
  RotateCcw,
  X,
  History
} from 'lucide-react';
import type { DraftSaveState, DraftConflictInfo } from '../../hooks/useExamDraftAutosave';
import { formatSavedTime } from '../../utils/examDraftUtils';
import type { GeneratedExam } from '../../types';

interface DraftSaveStatusBarProps {
  state: DraftSaveState;
  lastSavedAt: string | null;
  errorMessage?: string | null;
  conflict: DraftConflictInfo | null;
  localBackup: GeneratedExam | null;
  onSaveNow: () => void;
  onResolveRemote: () => void;
  onResolveMine: () => void;
  onSaveAsCopy?: () => void;
  onApplyLocalBackup: () => void;
  onDismissLocalBackup: () => void;
  isSavingDisabled?: boolean;
}

/**
 * Thanh trạng thái lưu bản nháp.
 * Chỉ hiển thị "Đã lưu" sau khi máy chủ xác nhận. Không bao giờ báo thành công
 * dựa trên localStorage.
 */
export const DraftSaveStatusBar: React.FC<DraftSaveStatusBarProps> = ({
  state,
  lastSavedAt,
  errorMessage,
  conflict,
  localBackup,
  onSaveNow,
  onResolveRemote,
  onResolveMine,
  onSaveAsCopy,
  onApplyLocalBackup,
  onDismissLocalBackup,
  isSavingDisabled = false,
}) => {
  const renderStatus = () => {
    switch (state) {
      case 'saving':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>Đang lưu...</span>
          </span>
        );
      case 'saved':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>Đã lưu lúc {formatSavedTime(lastSavedAt || undefined)}</span>
          </span>
        );
      case 'dirty':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
            <CloudUpload className="h-3.5 w-3.5" />
            <span>Có thay đổi chưa lưu</span>
          </span>
        );
      case 'unsynced':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700">
            <CloudOff className="h-3.5 w-3.5" />
            <span>Chưa đồng bộ</span>
          </span>
        );
      case 'conflict':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-orange-700">
            <GitMerge className="h-3.5 w-3.5" />
            <span>Xung đột phiên bản</span>
          </span>
        );
      case 'error':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700">
            <AlertTriangle className="h-3.5 w-3.5" />
            <span>Lưu thất bại</span>
          </span>
        );
      case 'idle':
      default:
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500">
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>{lastSavedAt ? `Đã lưu lúc ${formatSavedTime(lastSavedAt)}` : 'Sẵn sàng'}</span>
          </span>
        );
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2">
        <div className="flex items-center gap-2 min-w-0">
          {renderStatus()}
          {errorMessage && state !== 'saved' && (
            <span className="text-[11px] text-textSecondary truncate max-w-[28rem]" title={errorMessage}>
              — {errorMessage}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={onSaveNow}
          disabled={isSavingDisabled || state === 'saving' || conflict !== null}
          className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition shrink-0"
          title="Lưu ngay lên CSDL, không chờ tự động lưu"
        >
          {state === 'saving' ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <CloudUpload className="h-3 w-3 text-primary" />
          )}
          <span>Lưu ngay</span>
        </button>
      </div>

      {/* Cảnh báo bản sao lưu cục bộ (đóng trình duyệt đột ngột / mất mạng) */}
      {localBackup && !conflict && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-900 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <History className="h-3.5 w-3.5 text-amber-600 shrink-0" />
            <span>
              Có bản sao lưu trên thiết bị này lúc{' '}
              <strong>{formatSavedTime(localBackup.updatedAt)}</strong> chưa được đồng bộ lên máy chủ.
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onApplyLocalBackup}
              className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1 font-bold text-white hover:bg-amber-700 transition"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Khôi phục bản này</span>
            </button>
            <button
              type="button"
              onClick={onDismissLocalBackup}
              className="p-1 rounded-md text-amber-700 hover:bg-amber-100"
              title="Bỏ qua cảnh báo"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Hộp thoại xử lý xung đột (2 tab / 2 thiết bị) */}
      {conflict && (
        <div className="rounded-xl border border-orange-300 bg-orange-50 p-3 text-[11px] text-orange-900 space-y-2">
          <div className="flex items-start gap-2">
            <GitMerge className="h-4 w-4 text-orange-600 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <span className="font-bold block">Phát hiện xung đột phiên bản</span>
              <p>
                Đề này đã được chỉnh sửa và lưu ở một tab/thiết bị khác lúc{' '}
                <strong>{formatSavedTime(conflict.remoteExam.serverUpdatedAt)}</strong>. Hệ thống
                không tự ghi đè để tránh mất dữ liệu.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={onResolveRemote}
              className="inline-flex items-center gap-1 rounded-lg border border-orange-300 bg-white px-2.5 py-1 font-bold text-orange-900 hover:bg-orange-100 transition"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Dùng bản trên máy chủ</span>
            </button>
            <button
              type="button"
              onClick={onResolveMine}
              className="inline-flex items-center gap-1 rounded-lg bg-orange-600 px-2.5 py-1 font-bold text-white hover:bg-orange-700 transition"
            >
              <CloudUpload className="h-3 w-3" />
              <span>Giữ bản của tôi và ghi đè</span>
            </button>
            {onSaveAsCopy && (
              <button
                type="button"
                onClick={onSaveAsCopy}
                className="inline-flex items-center gap-1 rounded-lg border border-primary/30 bg-primary/10 px-2.5 py-1 font-bold text-primary hover:bg-primary/20 transition"
              >
                <span>Lưu thành đề mới (Bản sao)</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
