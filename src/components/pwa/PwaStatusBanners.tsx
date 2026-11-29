import React, { useEffect, useState } from 'react';
import { RefreshCw, WifiOff, X } from 'lucide-react';
import {
  applyPwaUpdate,
  dismissPwaUpdateBanner,
  getPwaState,
  subscribePwaState,
  type PwaState,
} from '../../utils/pwaManager';

export const PwaStatusBanners: React.FC = () => {
  const [pwa, setPwa] = useState<PwaState>(getPwaState);

  useEffect(() => subscribePwaState(setPwa), []);

  if (pwa.isOnline && !pwa.hasUpdateWaiting) return null;

  return (
    <div className="shrink-0">
      {/* Honest Offline Banner */}
      {!pwa.isOnline && (
        <div
          role="status"
          className="bg-amber-50 border-b border-amber-200 px-3 py-1.5 text-[11px] sm:text-xs text-amber-950 flex items-center justify-center gap-2 text-center"
        >
          <WifiOff className="h-3.5 w-3.5 text-amber-700 shrink-0" />
          <span>
            <strong>Đang ngoại tuyến:</strong> AI, đồng bộ đám mây và thanh toán tạm thời không khả dụng cho đến khi có mạng.
          </span>
        </div>
      )}

      {/* Non-intrusive Safe Update Banner (user chooses when to reload) */}
      {pwa.hasUpdateWaiting && (
        <div
          role="status"
          className="bg-primary text-white px-3 py-2 text-xs flex items-center justify-between gap-2 shadow-xs"
        >
          <div className="flex items-center gap-2 min-w-0">
            <RefreshCw className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate font-medium">
              Có phiên bản EduFlow mới. Lưu công việc đang soạn trước khi cập nhật.
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={applyPwaUpdate}
              className="min-h-[32px] px-2.5 py-1 rounded-md bg-white text-primary font-bold text-[11px] hover:bg-blue-50 transition cursor-pointer"
            >
              Cập nhật
            </button>
            <button
              type="button"
              onClick={dismissPwaUpdateBanner}
              className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-md hover:bg-white/15 transition cursor-pointer"
              aria-label="Để sau"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
