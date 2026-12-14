import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bell } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import type { NavTab } from '../../types';
import {
  countUnread,
  listMyNotifications,
  markNotificationsRead,
  notificationTarget,
  type AppNotification,
} from '../../services/notificationService';
import { syncMyGroupNotifications } from '../../services/groupSubscriptionService';

function timeAgo(iso: string): string {
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return '';
  const m = Math.max(0, Math.round((Date.now() - t) / 60000));
  if (m < 1) return 'vừa xong';
  if (m < 60) return `${m} phút trước`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} giờ trước`;
  return new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit' }).format(new Date(t));
}

/** Chuông thông báo thật (dùng thử, lời mời nhóm, thành viên, hạn mức). Không hiển thị nội dung mẫu. */
export const NotificationBell: React.FC<{ onSelectTab: (tab: NavTab) => void; compact?: boolean }> = ({ onSelectTab, compact }) => {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AppNotification[]>([]);
  const ref = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    if (!user) return;
    setItems(await listMyNotifications(20));
  }, [user]);

  useEffect(() => {
    if (!user) return;
    void syncMyGroupNotifications().finally(() => void load());
    const timer = window.setInterval(() => void load(), 120000);
    return () => window.clearInterval(timer);
  }, [user, load]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  if (!user) return null;
  const unread = countUnread(items);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next) void load();
  };

  const openItem = async (n: AppNotification) => {
    if (!n.isRead) {
      setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, isRead: true } : x)));
      void markNotificationsRead([n.id]);
    }
    const tab = notificationTarget(n.type);
    if (tab) {
      setOpen(false);
      onSelectTab(tab);
    }
  };

  const markAll = async () => {
    const ids = items.filter((i) => !i.isRead).map((i) => i.id);
    if (ids.length === 0) return;
    setItems((prev) => prev.map((x) => ({ ...x, isRead: true })));
    await markNotificationsRead(ids);
  };

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={toggle}
        className={`${compact ? 'h-9 w-9' : 'min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-8 sm:w-8'} p-1.5 rounded-lg border border-border text-textSecondary hover:text-textPrimary hover:bg-slate-50 transition relative active:scale-95 flex items-center justify-center`}
        title="Thông báo"
        aria-label={unread ? `Thông báo, ${unread} chưa đọc` : 'Thông báo'}
        aria-expanded={open}
      >
        <Bell className="h-4 w-4" />
        {unread > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold leading-4 text-center">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-1.5 w-[calc(100vw-24px)] max-w-xs sm:w-80 rounded-xl border border-border bg-surface shadow-lg z-50 animate-in fade-in">
          <div className="flex items-center justify-between border-b border-border px-3 py-2">
            <span className="text-xs font-bold text-textPrimary">Thông báo</span>
            {unread > 0 && (
              <button type="button" onClick={() => void markAll()} className="text-[11px] font-semibold text-primary hover:underline cursor-pointer">
                Đánh dấu đã đọc
              </button>
            )}
          </div>
          <div className="max-h-80 overflow-y-auto p-1.5 space-y-1">
            {items.length === 0 ? (
              <p className="px-2 py-6 text-center text-xs text-textSecondary">Chưa có thông báo.</p>
            ) : (
              items.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => void openItem(n)}
                  className={`w-full text-left rounded-lg px-2.5 py-2 transition cursor-pointer ${n.isRead ? 'hover:bg-slate-50' : 'bg-blue-50/70 hover:bg-blue-50'}`}
                >
                  <p className="text-[12px] font-semibold text-textPrimary flex items-center gap-1.5">
                    {!n.isRead && <span className="h-1.5 w-1.5 rounded-full bg-primary shrink-0" />}
                    <span className="truncate">{n.title}</span>
                  </p>
                  <p className="text-[11px] text-textSecondary mt-0.5 line-clamp-2">{n.body}</p>
                  <p className="text-[10px] text-slate-400 mt-0.5">{timeAgo(n.createdAt)}</p>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default NotificationBell;
