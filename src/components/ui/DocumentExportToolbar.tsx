import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Copy,
  Download,
  FileText,
  Loader2,
  Lock,
  Printer,
} from 'lucide-react';

export interface ExportActionItem {
  id: string;
  label: string;
  description?: string;
  onClick: () => void | Promise<unknown>;
  disabled?: boolean;
}

export interface DocumentExportToolbarProps {
  copyActions?: ExportActionItem[];
  wordActions?: ExportActionItem[];
  pdfActions?: ExportActionItem[];
  printActions?: ExportActionItem[];
  locked?: boolean;
  loadingGroup?: 'copy' | 'word' | 'pdf' | 'print' | null;
  className?: string;
}

type GroupKey = 'copy' | 'word' | 'pdf' | 'print';

interface GroupConfig {
  key: GroupKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  items: ExportActionItem[];
}

/**
 * DocumentExportToolbar – Thanh công cụ xuất tài liệu dùng chung theo phong cách Compact UI.
 * - Tự động hiển thị nút bấm gọn khi nhóm chỉ có 1 thao tác, hoặc dropdown khi có nhiều lựa chọn
 *   (VD: Bản học sinh / Bản giáo viên, hoặc Đề HS / Đáp án / Hướng dẫn chấm / Ma trận).
 * - Màu sắc trung tính đồng bộ, không gây rối mắt bởi quá nhiều màu trên cùng một hàng công cụ.
 */
export const DocumentExportToolbar: React.FC<DocumentExportToolbarProps> = ({
  copyActions = [],
  wordActions = [],
  pdfActions = [],
  printActions = [],
  locked = false,
  loadingGroup = null,
  className = '',
}) => {
  const [openGroup, setOpenGroup] = useState<GroupKey | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openGroup) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpenGroup(null);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenGroup(null);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [openGroup]);

  const allGroups: GroupConfig[] = [
    { key: 'copy', label: 'Sao chép', icon: Copy, items: copyActions },
    { key: 'word', label: 'Word', icon: FileText, items: wordActions },
    { key: 'pdf', label: 'PDF', icon: Download, items: pdfActions },
    { key: 'print', label: 'In', icon: Printer, items: printActions },
  ];
  const groups = allGroups.filter((g) => g.items.length > 0);

  if (groups.length === 0) return null;

  return (
    <div ref={containerRef} className={`flex flex-wrap items-center gap-1.5 ${className}`}>
      {groups.map((group) => {
        const Icon = group.icon;
        const isLoading = loadingGroup === group.key;
        const isSingle = group.items.length === 1;
        const isOpen = openGroup === group.key;
        const singleItem = isSingle ? group.items[0] : null;
        const showLock = locked && (group.key === 'word' || group.key === 'pdf');

        if (isSingle && singleItem) {
          return (
            <button
              key={group.key}
              type="button"
              disabled={singleItem.disabled || isLoading}
              onClick={() => void singleItem.onClick()}
              title={singleItem.description || singleItem.label}
              className="min-h-[44px] sm:min-h-0 sm:h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 disabled:opacity-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"
            >
              {isLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
              ) : showLock ? (
                <Lock className="h-3.5 w-3.5 text-slate-400" />
              ) : (
                <Icon className="h-3.5 w-3.5 text-slate-500" />
              )}
              <span>{singleItem.label}</span>
            </button>
          );
        }

        return (
          <div key={group.key} className="relative">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={isOpen}
              disabled={isLoading}
              onClick={() => setOpenGroup(isOpen ? null : group.key)}
              className={`min-h-[44px] sm:min-h-0 sm:h-8 px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer ${
                isOpen
                  ? 'border-primary/40 bg-primary-light/60 text-primary'
                  : 'border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 text-slate-700'
              }`}
            >
              {isLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
              ) : showLock ? (
                <Lock className="h-3.5 w-3.5 text-slate-400" />
              ) : (
                <Icon className="h-3.5 w-3.5 text-slate-500" />
              )}
              <span>{group.label}</span>
              <ChevronDown
                className={`h-3 w-3 text-slate-400 transition-transform ${isOpen ? 'rotate-180 text-primary' : ''}`}
              />
            </button>

            {isOpen && (
              <div
                role="menu"
                className="absolute left-0 sm:left-auto sm:right-0 mt-1 w-48 rounded-lg border border-slate-200 bg-white py-1 shadow-lg z-40 animate-in fade-in duration-100"
              >
                {group.items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitem"
                    disabled={item.disabled}
                    onClick={() => {
                      setOpenGroup(null);
                      void item.onClick();
                    }}
                    className="w-full px-3 py-1.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-primary disabled:opacity-45 transition flex flex-col gap-0.5 cursor-pointer"
                  >
                    <span className="font-semibold">{item.label}</span>
                    {item.description && (
                      <span className="text-[11px] text-slate-500 leading-tight">{item.description}</span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
