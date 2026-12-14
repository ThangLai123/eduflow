import React, { useState, useRef, useEffect, useMemo } from 'react';
import { ArrowLeft, Bell, Sparkles, User as UserIcon } from 'lucide-react';
import type { NavTab } from '../../../types';
import { useAuth } from '../../../context/AuthContext';
import { useEntitlements } from '../../../hooks/useEntitlements';
import { buildInAppAlerts, getDismissedAlertIds } from '../../../utils/inAppNotifications';
import { countUnread, listMyNotifications, markNotificationsRead, notificationTarget, type AppNotification } from '../../../services/notificationService';
import { syncMyGroupNotifications } from '../../../services/groupSubscriptionService';

interface MobileHeaderProps {
  currentTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onOpenProfile: () => void;
  onBack?: () => void;
  canGoBack?: boolean;
}

const MOBILE_TAB_TITLES: Record<NavTab, string> = {
  home: 'Trang chủ',
  overview: 'Trang chủ',
  grading: 'Nhập điểm',
  classes_students: 'Quản lý lớp',
  analytics: 'Phân tích điểm',
  exam_grading: 'Kho đề & Ra đề',
  exam_practice: 'Kho đề mẫu',
  question_bank: 'Ngân hàng đề',
  ai_exam_creator: 'Bài kiểm tra AI',
  saved_exams: 'Đề đã lưu',
  paper_grading: 'Chấm phiếu',
  lesson_plans: 'Giáo án AI',
  lecture_assistant: 'Thuyết giảng AI',
  quick_questions: 'Hỏi đáp nhanh',
  pricing: 'Gói dịch vụ',
  my_group: 'Nhóm của tôi',
  offers: 'Ưu đãi & Giới thiệu',
  help: 'Hướng dẫn',
  feedback: 'Hỗ trợ & Góp ý',
  settings: 'Cá nhân',
};

export const MobileHeader: React.FC<MobileHeaderProps> = ({
  currentTab,
  onSelectTab,
  onOpenProfile,
  onBack,
  canGoBack = false,
}) => {
  const { user, profile } = useAuth();
  const {
    basePlanCode,
    planCode,
    planName,
    expiresAt,
    isExpired,
    aiDailyLimit,
    aiDailyUsed,
    aiMonthlyLimit,
    aiMonthlyUsed,
  } = useEntitlements();
  const [notifOpen, setNotifOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);
  const [serverItems, setServerItems] = useState<AppNotification[]>([]);

  // Thông báo thật từ máy chủ (lời mời nhóm, thành viên, hạn mức, dùng thử)
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void syncMyGroupNotifications().finally(() => {
      void listMyNotifications(15).then((rows) => { if (!cancelled) setServerItems(rows); });
    });
    return () => { cancelled = true; };
  }, [user, notifOpen]);
  const serverUnread = countUnread(serverItems);

  const activeAlerts = useMemo(() => {
    const dismissed = getDismissedAlertIds(user?.id);
    return buildInAppAlerts({
      planCode,
      purchasedPlanCode: basePlanCode ?? planCode,
      expiresAt,
      isExpired,
      aiDailyLimit,
      aiDailyUsed,
      aiMonthlyLimit,
      aiMonthlyUsed,
    }).filter((a) => !dismissed.includes(a.id));
  }, [
    user?.id,
    planCode,
    basePlanCode,
    expiresAt,
    isExpired,
    aiDailyLimit,
    aiDailyUsed,
    aiMonthlyLimit,
    aiMonthlyUsed,
  ]);

  useEffect(() => {
    if (!notifOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [notifOpen]);

  const title = MOBILE_TAB_TITLES[currentTab] || 'EduFlow';
  const initials = (profile?.full_name || user?.email || 'GV')
    .trim()
    .split(/\s+/)
    .slice(-1)[0]
    ?.slice(0, 1)
    .toUpperCase();

  return (
    <header className="ef-app-chrome md:hidden sticky top-0 z-30 w-full bg-surface/95 backdrop-blur-md border-b border-border pt-[env(safe-area-inset-top,0px)] pl-[env(safe-area-inset-left,0px)] pr-[env(safe-area-inset-right,0px)] shrink-0">
      <div className="h-[52px] px-2.5 flex items-center justify-between gap-2">
        {/* Left: Back button or EduFlow icon + compact screen title */}
        <div className="flex items-center gap-2 min-w-0">
          {canGoBack && onBack ? (
            <button
              type="button"
              onClick={onBack}
              className="min-h-[44px] min-w-[44px] -ml-1 flex items-center justify-center rounded-xl text-textPrimary hover:bg-slate-100 active:scale-95 transition cursor-pointer shrink-0"
              aria-label="Quay lại"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onSelectTab('overview')}
              className="flex items-center gap-1.5 min-h-[44px] pl-0.5 pr-1 rounded-xl active:scale-95 transition cursor-pointer shrink-0"
              aria-label="Trang chủ EduFlow"
            >
              <img
                src="/branding/eduflow-icon.png"
                alt="EduFlow"
                className="h-7 w-7 rounded-lg object-contain shrink-0"
              />
            </button>
          )}
          <span className="text-[15px] font-bold text-textPrimary tracking-tight truncate">
            {title}
          </span>
        </div>

        {/* Right: Compact plan badge + Bell + Avatar */}
        <div className="flex items-center gap-1 shrink-0">
          {planCode && (
            <button
              type="button"
              onClick={() => onSelectTab('pricing')}
              className={`hidden min-[360px]:inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-bold border transition active:scale-95 cursor-pointer ${
                planCode === 'plus'
                  ? 'bg-primary text-white border-primary'
                  : planCode === 'basic'
                  ? 'bg-blue-50 text-primary border-blue-200'
                  : 'bg-slate-100 text-slate-700 border-slate-200'
              }`}
              title={`Gói ${planName || planCode.toUpperCase()}`}
            >
              {planCode === 'plus' && <Sparkles className="h-2.5 w-2.5" />}
              <span>{planCode.toUpperCase()}</span>
            </button>
          )}

          {/* Bell */}
          <div className="relative" ref={notifRef}>
            <button
              type="button"
              onClick={() => setNotifOpen((v) => !v)}
              className="relative min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-textSecondary hover:text-textPrimary hover:bg-slate-100 active:scale-95 transition cursor-pointer"
              aria-label="Thông báo"
            >
              <Bell className="h-[18px] w-[18px]" />
              {(activeAlerts.length > 0 || serverUnread > 0) && (
                <span className="absolute top-2.5 right-2.5 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-surface" />
              )}
            </button>

            {notifOpen && (
              <div className="fixed right-3 top-[calc(env(safe-area-inset-top,0px)+56px)] z-50 w-[calc(100vw-24px)] max-w-xs rounded-xl border border-border bg-surface shadow-xl p-3 space-y-2">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <span className="text-xs font-bold text-textPrimary">Thông báo</span>
                  <button
                    type="button"
                    onClick={() => {
                      setNotifOpen(false);
                      onSelectTab('overview');
                    }}
                    className="text-[11px] font-semibold text-primary cursor-pointer"
                  >
                    Trang chủ
                  </button>
                </div>
                {serverItems.length > 0 && (
                  <div className="space-y-1 max-h-60 overflow-y-auto">
                    {serverItems.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => {
                          if (!n.isRead) {
                            setServerItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, isRead: true } : x)));
                            void markNotificationsRead([n.id]);
                          }
                          const tab = notificationTarget(n.type);
                          if (tab) {
                            setNotifOpen(false);
                            onSelectTab(tab);
                          }
                        }}
                        className={`w-full text-left rounded-lg border p-2 text-[11px] cursor-pointer ${n.isRead ? 'border-slate-200 bg-white' : 'border-blue-200 bg-blue-50/70'}`}
                      >
                        <div className="font-bold text-textPrimary">{n.title}</div>
                        <div className="text-textSecondary leading-snug">{n.body}</div>
                      </button>
                    ))}
                  </div>
                )}
                {activeAlerts.length === 0 ? (
                  serverItems.length > 0 ? null : <p className="text-xs text-textSecondary leading-relaxed">
                    Không có thông báo mới. Hệ thống đang hoạt động ổn định.
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-60 overflow-y-auto">
                    {activeAlerts.slice(0, 3).map((alert) => (
                      <div
                        key={alert.id}
                        className="rounded-lg bg-slate-50 border border-slate-200 p-2 text-[11px] space-y-1"
                      >
                        <div className="font-bold text-textPrimary">{alert.title}</div>
                        <div className="text-textSecondary leading-snug">{alert.message}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Avatar */}
          <button
            type="button"
            onClick={onOpenProfile}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl active:scale-95 transition cursor-pointer"
            aria-label="Tài khoản giáo viên"
          >
            <span className="h-8 w-8 rounded-full bg-primary/10 border border-primary/25 text-primary text-xs font-extrabold flex items-center justify-center">
              {initials || <UserIcon className="h-4 w-4" />}
            </span>
          </button>
        </div>
      </div>
    </header>
  );
};
