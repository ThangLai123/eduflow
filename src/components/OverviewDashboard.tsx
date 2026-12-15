import React, { useState, useEffect, useMemo } from 'react';
import { 
  Edit3, 
  FileCheck2, 
  BarChart2, 
  ArrowRight, 
  ChevronRight,
  Users,
  GraduationCap,
  BookOpen,
  Calendar,
  FolderOpen,
  HelpCircle,
  Presentation,
  Sparkles,
  Clock,
  CreditCard,
  Bell,
  CheckSquare,
  X
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useEntitlements } from '../hooks/useEntitlements';
import type { NavTab, ClassItem, GeneratedExam } from '../types';
import { fetchTeacherClasses } from '../services/classStorageService';
import { getPracticeExams, fetchPublishedExamsFromSupabase } from '../services/examPracticeService';
import { getSavedExamsFromStorage } from '../services/examStorageService';
import { listMyFeedback } from '../services/teacherFeedbackService';
import { getEducationLevelLabel } from '../utils/educationLevelHelper';
import {
  buildInAppAlerts,
  dismissAlertId,
  getDismissedAlertIds,
} from '../utils/inAppNotifications';
import {
  fetchMyActiveAnnouncements,
  type ActiveSystemAnnouncement,
} from '../services/promotionAndCmsService';

const ONBOARDING_SKIP_PREFIX = 'eduflow_v2_onboarding_skip_';

interface OnboardingStepItem {
  id: string;
  label: string;
  tab: NavTab;
}

const ONBOARDING_BY_TIER: Record<'free' | 'basic' | 'plus', OnboardingStepItem[]> = {
  free: [
    { id: 'free-1', label: 'Tạo lớp học đầu tiên & thêm danh sách học sinh', tab: 'classes_students' },
    { id: 'free-2', label: 'Nhập điểm nhanh bằng bàn phím, giọng nói hoặc OCR', tab: 'grading' },
    { id: 'free-3', label: 'Xuất bảng điểm Excel & xem thống kê phân tích', tab: 'analytics' },
  ],
  basic: [
    { id: 'basic-1', label: 'Soạn giáo án AI theo tiết chuẩn CV 5512 / 2345', tab: 'lesson_plans' },
    { id: 'basic-2', label: 'Lập kế hoạch dạy học theo tuần & chỉnh sửa tự động lưu', tab: 'lesson_plans' },
    { id: 'basic-3', label: 'Xuất giáo án Word (.docx) và PDF tiếng Việt chuẩn A4', tab: 'lesson_plans' },
  ],
  plus: [
    { id: 'plus-1', label: 'Tạo bài thuyết giảng AI & mở Chế độ trình chiếu trên lớp', tab: 'lecture_assistant' },
    { id: 'plus-2', label: 'Tạo bộ câu hỏi hỏi đáp nhanh cho từng tiết dạy', tab: 'quick_questions' },
    { id: 'plus-3', label: 'Tạo bài kiểm tra thông minh Hybrid & xuất Đề / Đáp án', tab: 'ai_exam_creator' },
  ],
};

interface OverviewDashboardProps {
  onSelectTab: (tab: NavTab) => void;
  onOpenAuth?: () => void;
}

export const OverviewDashboard: React.FC<OverviewDashboardProps> = ({ 
  onSelectTab,
  onOpenAuth 
}) => {
  const { user, profile } = useAuth();
  const {
    basePlanCode,
    planCode,
    planName,
    expiresAt,
    aiDailyLimit,
    aiDailyUsed,
    aiMonthlyLimit,
    aiMonthlyUsed,
    loading: planLoading,
    error: planError,
    isExpired,
    inGracePeriod,
  } = useEntitlements();

  // Dữ liệu thống kê thực tế từ kho lưu trữ
  const [classesList, setClassesList] = useState<ClassItem[]>([]);
  // Số đề: đề phát hành trên Supabase + đề giáo viên đã lưu. null = chưa tải được.
  const [practiceExamCount, setPracticeExamCount] = useState<number | null>(null);
  const [savedExamsList, setSavedExamsList] = useState<GeneratedExam[]>([]);
  const [repliedFeedbackMeta, setRepliedFeedbackMeta] = useState<{ count: number; latestAt: string | null }>({
    count: 0,
    latestAt: null,
  });
  const [dismissedAlerts, setDismissedAlerts] = useState<string[]>([]);
  const [onboardingSkipped, setOnboardingSkipped] = useState<boolean>(false);
  const [systemAnnouncements, setSystemAnnouncements] = useState<ActiveSystemAnnouncement[]>([]);

  useEffect(() => {
    let cancelled = false;
    void fetchMyActiveAnnouncements().then((rows) => {
      if (!cancelled) setSystemAnnouncements(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [user?.id, planCode]);

  useEffect(() => {
    setDismissedAlerts(getDismissedAlertIds(user?.id));
    if (user?.id && typeof localStorage !== 'undefined') {
      try {
        setOnboardingSkipped(localStorage.getItem(`${ONBOARDING_SKIP_PREFIX}${user.id}`) === '1');
      } catch {
        setOnboardingSkipped(false);
      }
    }
  }, [user?.id]);

  useEffect(() => {
    try {
      const ownExams = getPracticeExams(profile?.education_level);
      const teacherSubject = profile?.education_level === 'primary' ? undefined : (profile?.subject ?? '');
      setPracticeExamCount(null);
      fetchPublishedExamsFromSupabase(profile?.education_level, teacherSubject)
        .then((r) => setPracticeExamCount(r.error ? null : r.exams.length + ownExams.length))
        .catch(() => setPracticeExamCount(null));

      if (user) {
        // Chỉ lớp thật của tài khoản; lỗi tải thì để trống (thẻ chi tiết ở mục Lớp học có nút Thử lại).
        fetchTeacherClasses(user, profile?.education_level)
          .then((fetched) => setClassesList(fetched))
          .catch(() => setClassesList([]));

        listMyFeedback()
          .then((fbList) => {
            const replied = fbList.filter((f) => Boolean(f.admin_reply));
            setRepliedFeedbackMeta({
              count: replied.length,
              latestAt: replied[0]?.admin_replied_at || replied[0]?.updated_at || null,
            });
          })
          .catch(() => {});
      }

      getSavedExamsFromStorage(user).then((saved) => {
        setSavedExamsList(saved);
      }).catch(() => {});
    } catch (_err) {}
  }, [user, profile?.education_level, profile?.subject]);

  const activeAlerts = useMemo(() => {
    const raw = buildInAppAlerts({
      planCode,
      purchasedPlanCode: basePlanCode ?? planCode,
      expiresAt,
      isExpired,
      aiDailyLimit,
      aiDailyUsed,
      aiMonthlyLimit,
      aiMonthlyUsed,
      repliedFeedbackCount: repliedFeedbackMeta.count,
      latestReplyTimestamp: repliedFeedbackMeta.latestAt,
    });
    const fromAdmin = systemAnnouncements.map((ann) => ({
      id: `sys-ann-${ann.id}`,
      severity: (ann.announcementType === 'maintenance' || ann.announcementType === 'important'
        ? 'warning'
        : 'info') as 'warning' | 'info' | 'danger',
      title: ann.title,
      message: ann.content,
      actionLabel: ann.ctaLabel || undefined,
      actionTab: (ann.ctaTab as NavTab) || undefined,
    }));
    return [...fromAdmin, ...raw].filter((a) => !dismissedAlerts.includes(a.id));
  }, [
    systemAnnouncements,
    planCode,
    basePlanCode,
    expiresAt,
    isExpired,
    aiDailyLimit,
    aiDailyUsed,
    aiMonthlyLimit,
    aiMonthlyUsed,
    repliedFeedbackMeta,
    dismissedAlerts,
  ]);

  const handleDismissAlert = (id: string) => {
    if (user?.id) {
      setDismissedAlerts(dismissAlertId(user.id, id));
    } else {
      setDismissedAlerts((prev) => [...prev, id]);
    }
  };

  const handleSkipOnboarding = () => {
    setOnboardingSkipped(true);
    if (user?.id && typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(`${ONBOARDING_SKIP_PREFIX}${user.id}`, '1');
      } catch {
        // ignore
      }
    }
  };

  const onboardingTier: 'free' | 'basic' | 'plus' =
    planCode === 'plus' ? 'plus' : planCode === 'basic' ? 'basic' : 'free';
  const onboardingSteps = ONBOARDING_BY_TIER[onboardingTier];

  const totalStudents = classesList.reduce((sum, c) => sum + (c.students?.length || 0), 0);

  const mobileQuickTools: Array<{
    id: string;
    label: string;
    tab: NavTab;
    icon: React.ComponentType<{ className?: string }>;
    tone: string;
  }> = [
    { id: 'grading', label: 'Nhập điểm', tab: 'grading', icon: Edit3, tone: 'bg-teal-50 text-teal-700 border-teal-200/80' },
    { id: 'classes', label: 'Quản lý lớp', tab: 'classes_students', icon: Users, tone: 'bg-emerald-50 text-emerald-700 border-emerald-200/80' },
    { id: 'analytics', label: 'Phân tích', tab: 'analytics', icon: BarChart2, tone: 'bg-sky-50 text-sky-700 border-sky-200/80' },
    { id: 'lesson', label: 'Giáo án AI', tab: 'lesson_plans', icon: BookOpen, tone: 'bg-blue-50 text-primary border-blue-200/80' },
    { id: 'weekly', label: 'Kế hoạch tuần', tab: 'lesson_plans', icon: Calendar, tone: 'bg-indigo-50 text-indigo-700 border-indigo-200/80' },
    { id: 'lecture', label: 'Thuyết giảng', tab: 'lecture_assistant', icon: Presentation, tone: 'bg-violet-50 text-violet-700 border-violet-200/80' },
    { id: 'quick_q', label: 'Hỏi đáp nhanh', tab: 'quick_questions', icon: HelpCircle, tone: 'bg-amber-50 text-amber-700 border-amber-200/80' },
    { id: 'exam', label: 'Tạo đề', tab: 'ai_exam_creator', icon: FileCheck2, tone: 'bg-rose-50 text-rose-700 border-rose-200/80' },
    { id: 'library', label: 'Kho tài liệu', tab: 'saved_exams', icon: FolderOpen, tone: 'bg-slate-100 text-slate-700 border-slate-200' },
  ];

  return (
    <div className="mx-auto max-w-6xl pb-4 md:pb-8 space-y-3.5 animate-in fade-in duration-150">
      {/* ================================================================
          MOBILE APP HOME (< 768px): Compact App Grid, Minimal Copy
         ================================================================ */}
      <div className="md:hidden space-y-3">
        {/* Compact Account & Stats Strip */}
        <div className="rounded-xl border border-border bg-surface p-3 shadow-2xs space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] text-textSecondary font-medium">Xin chào</p>
              <h1 className="text-[15px] font-bold text-textPrimary truncate">
                {profile?.full_name ? `Thầy/Cô ${profile.full_name}` : 'Thầy/Cô EduFlow'}
              </h1>
            </div>
            {planCode && (
              <button
                type="button"
                onClick={() => onSelectTab('settings')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border shrink-0 cursor-pointer ${
                  planCode === 'plus'
                    ? 'bg-primary text-white border-primary'
                    : planCode === 'basic'
                    ? 'bg-blue-50 text-primary border-blue-200'
                    : 'bg-slate-100 text-slate-800 border-slate-200'
                }`}
              >
                {planCode === 'plus' && <Sparkles className="h-3 w-3" />}
                <span>{planName || planCode.toUpperCase()}</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 text-center">
            <button
              type="button"
              onClick={() => onSelectTab('classes_students')}
              className="rounded-lg bg-slate-50 py-1.5 px-1 active:scale-95 transition cursor-pointer"
            >
              <div className="text-sm font-extrabold text-teal-800">{classesList.length}</div>
              <div className="text-[10px] font-medium text-textSecondary">Lớp học</div>
            </button>
            <button
              type="button"
              onClick={() => onSelectTab('classes_students')}
              className="rounded-lg bg-slate-50 py-1.5 px-1 active:scale-95 transition cursor-pointer"
            >
              <div className="text-sm font-extrabold text-textPrimary">{totalStudents}</div>
              <div className="text-[10px] font-medium text-textSecondary">Học sinh</div>
            </button>
            <button
              type="button"
              onClick={() => onSelectTab('saved_exams')}
              className="rounded-lg bg-slate-50 py-1.5 px-1 active:scale-95 transition cursor-pointer"
            >
              <div className="text-sm font-extrabold text-primary">{savedExamsList.length}</div>
              <div className="text-[10px] font-medium text-textSecondary">Đề đã lưu</div>
            </button>
          </div>
        </div>

        {/* Essential Compact Alerts (max 1 on mobile home to stay clean) */}
        {activeAlerts.length > 0 && (
          <div className="rounded-xl border border-blue-200 bg-blue-50/80 px-3 py-2 text-xs text-blue-950 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Bell className="h-3.5 w-3.5 text-primary shrink-0" />
              <span className="font-semibold truncate">{activeAlerts[0].title}</span>
            </div>
            <button
              type="button"
              onClick={() => handleDismissAlert(activeAlerts[0].id)}
              className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg text-blue-700 cursor-pointer shrink-0"
              aria-label="Ẩn thông báo"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* 3-Column Mobile App Tool Grid (Icon + Short Label ONLY) */}
        <div className="rounded-xl border border-border bg-surface p-3 shadow-2xs space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold text-textPrimary uppercase tracking-wider">
              Công cụ giảng dạy
            </h2>
            <button
              type="button"
              onClick={() => onSelectTab('pricing')}
              className="text-[11px] font-semibold text-primary cursor-pointer"
            >
              Bảng giá
            </button>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {mobileQuickTools.map((tool) => {
              const Icon = tool.icon;
              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => onSelectTab(tool.tab)}
                  className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-slate-100 bg-slate-50/50 hover:bg-slate-50 active:scale-95 py-3 px-1.5 min-h-[82px] transition cursor-pointer"
                >
                  <span className={`h-10 w-10 rounded-xl border flex items-center justify-center ${tool.tone}`}>
                    <Icon className="h-[18px] w-[18px]" />
                  </span>
                  <span className="text-[10.5px] min-[360px]:text-[11px] font-semibold text-textPrimary text-center leading-tight line-clamp-2">
                    {tool.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* ================================================================
          DESKTOP & TABLET DASHBOARD (>= 768px)
         ================================================================ */}
      <div className="hidden md:block space-y-3.5">
      {/* 1. Thông tin tài khoản & Gói sử dụng hiện tại */}
      <div className="rounded-[10px] border border-border bg-surface p-3.5 sm:p-4 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-[17px] sm:text-[19px] font-bold text-textPrimary tracking-tight">
              Xin chào {profile?.full_name ? `Thầy/Cô ${profile.full_name}` : 'Thầy/Cô'}
            </h1>

            {planLoading ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-500 border border-slate-200">
                Đang tải gói...
              </span>
            ) : planCode ? (
              <button
                type="button"
                onClick={() => onSelectTab('settings')}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border transition cursor-pointer ${
                  planCode === 'plus'
                    ? 'bg-primary text-white border-primary'
                    : planCode === 'basic'
                    ? 'bg-blue-50 text-primary border-blue-200'
                    : 'bg-slate-100 text-slate-800 border-slate-200 hover:bg-slate-200/70'
                }`}
                title="Xem chi tiết Gói của tôi"
              >
                {planCode === 'plus' && <Sparkles className="h-3 w-3" />}
                <span>Gói {planName || planCode.toUpperCase()}</span>
                {inGracePeriod && <span>• Ân hạn</span>}
                {isExpired && <span>• Hết hạn</span>}
              </button>
            ) : planError ? (
              <button
                type="button"
                onClick={() => onSelectTab('settings')}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 cursor-pointer"
                title={planError}
              >
                Chưa xác minh gói
              </button>
            ) : null}
          </div>

          <div className="flex items-center gap-2 text-xs text-textSecondary flex-wrap">
            {profile?.school_name && (
              <span>Trường: <strong className="text-textPrimary">{profile.school_name}</strong></span>
            )}
            {profile?.school_name && <span>•</span>}
            <span>Cấp học: <strong className="text-textPrimary">{profile?.education_level ? getEducationLevelLabel(profile.education_level) : 'Chưa chọn'}</strong></span>
            {profile?.subject && (
              <>
                <span>•</span>
                <span>Môn: <strong className="text-textPrimary">{profile.subject}</strong></span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {user && (
            <button
              type="button"
              onClick={() => onSelectTab('pricing')}
              className="min-h-[44px] sm:min-h-0 sm:h-8 inline-flex items-center gap-1.5 px-3 rounded-lg border border-border bg-surface hover:bg-slate-50 text-textPrimary text-xs font-semibold transition active:scale-95 cursor-pointer"
            >
              <CreditCard className="h-3.5 w-3.5 text-primary" />
              <span>Bảng giá</span>
            </button>
          )}

          {!user && onOpenAuth && (
            <button
              type="button"
              onClick={onOpenAuth}
              className="min-h-[44px] sm:min-h-0 sm:h-8 inline-flex items-center gap-1.5 px-3.5 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-semibold shadow-2xs transition active:scale-95"
            >
              <span>Đăng nhập giáo viên</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* 1B. Thông báo trong ứng dụng gọn nhẹ (Hết hạn / Hạn mức AI / Phản hồi hỗ trợ – chống trùng lặp) */}
      {activeAlerts.length > 0 && (
        <div className="space-y-2">
          {activeAlerts.slice(0, 2).map((alert) => (
            <div
              key={alert.id}
              className={`rounded-[10px] border px-3.5 py-2.5 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                alert.severity === 'danger'
                  ? 'bg-rose-50 border-rose-200 text-rose-900'
                  : alert.severity === 'warning'
                    ? 'bg-amber-50 border-amber-200 text-amber-950'
                    : alert.severity === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-blue-50 border-blue-200 text-blue-950'
              }`}
            >
              <div className="flex items-start gap-2 min-w-0">
                <Bell className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <span className="font-bold">{alert.title}: </span>
                  <span>{alert.message}</span>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {alert.actionLabel && alert.actionTab && (
                  <button
                    type="button"
                    onClick={() => onSelectTab(alert.actionTab!)}
                    className="h-7 px-2.5 rounded-lg bg-white/90 border border-current/20 text-[11px] font-bold hover:bg-white cursor-pointer"
                  >
                    {alert.actionLabel}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleDismissAlert(alert.id)}
                  className="h-7 w-7 inline-flex items-center justify-center rounded-lg hover:bg-black/5 cursor-pointer"
                  aria-label="Ẩn thông báo"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 1C. Hướng dẫn nhanh cho giáo viên mới (tự ẩn khi bấm Bỏ qua, không tạo dữ liệu giả) */}
      {user && !onboardingSkipped && (
        <div className="rounded-[10px] border border-blue-200/80 bg-blue-50/40 p-3 shadow-2xs space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-textPrimary">
              <CheckSquare className="h-3.5 w-3.5 text-primary shrink-0" />
              <span>Bắt đầu nhanh với gói {onboardingTier.toUpperCase()}</span>
            </div>
            <button
              type="button"
              onClick={handleSkipOnboarding}
              className="text-[11px] font-semibold text-textSecondary hover:text-textPrimary cursor-pointer"
            >
              Bỏ qua hướng dẫn
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            {onboardingSteps.map((step, idx) => (
              <button
                key={step.id}
                type="button"
                onClick={() => onSelectTab(step.tab)}
                className="text-left rounded-lg border border-slate-200 bg-white hover:border-primary px-2.5 py-2 text-xs flex items-center justify-between gap-2 transition cursor-pointer"
              >
                <span className="text-textPrimary font-medium leading-snug">
                  <strong className="text-primary mr-1">{idx + 1}.</strong>
                  {step.label}
                </span>
                <ChevronRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 2. Thống kê số liệu thực tế */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div 
          onClick={() => onSelectTab('classes_students')}
          className="rounded-[10px] border border-slate-200/90 bg-surface p-3.5 shadow-2xs hover:border-teal-400 transition cursor-pointer flex items-center justify-between group"
        >
          <div className="space-y-0.5">
            <span className="text-[11px] font-semibold text-textSecondary uppercase tracking-wider block">
              Lớp học đang quản lý
            </span>
            <div className="flex items-baseline gap-1.5">
              <span className="text-lg sm:text-xl font-extrabold text-teal-800">
                {classesList.length}
              </span>
              <span className="text-xs text-textSecondary font-medium">
                lớp ({totalStudents} học sinh)
              </span>
            </div>
            <span className="text-[11px] text-teal-700 font-semibold group-hover:underline flex items-center gap-0.5">
              <span>Danh sách lớp & sổ điểm</span>
              <ChevronRight className="h-3 w-3" />
            </span>
          </div>
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-50 text-teal-700 border border-teal-200/80 shrink-0">
            <Users className="h-4 w-4" />
          </span>
        </div>

        <div 
          onClick={() => onSelectTab('exam_practice')}
          className="rounded-[10px] border border-slate-200/90 bg-surface p-3.5 shadow-2xs hover:border-primary transition cursor-pointer flex items-center justify-between group"
        >
          <div className="space-y-0.5">
            <span className="text-[11px] font-semibold text-textSecondary uppercase tracking-wider block">
              Kho đề thi có sẵn
            </span>
            <div className="flex items-baseline gap-1.5">
              <span className="text-lg sm:text-xl font-extrabold text-textPrimary">
                {practiceExamCount ?? '—'}
              </span>
              <span className="text-xs text-textSecondary font-medium">
                đề thi
              </span>
            </div>
            <span className="text-[11px] text-primary font-semibold group-hover:underline flex items-center gap-0.5">
              <span>Tìm đề & tải đề</span>
              <ChevronRight className="h-3 w-3" />
            </span>
          </div>
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-primary border border-blue-200/80 shrink-0">
            <BookOpen className="h-4 w-4" />
          </span>
        </div>

        <div 
          onClick={() => onSelectTab('saved_exams')}
          className="rounded-[10px] border border-slate-200/90 bg-surface p-3.5 shadow-2xs hover:border-primary transition cursor-pointer flex items-center justify-between group"
        >
          <div className="space-y-0.5">
            <span className="text-[11px] font-semibold text-textSecondary uppercase tracking-wider block">
              Bộ đề cá nhân đã lưu
            </span>
            <div className="flex items-baseline gap-1.5">
              <span className="text-lg sm:text-xl font-extrabold text-textPrimary">
                {savedExamsList.length}
              </span>
              <span className="text-xs text-textSecondary font-medium">
                bộ đề
              </span>
            </div>
            <span className="text-[11px] text-primary font-semibold group-hover:underline flex items-center gap-0.5">
              <span>Mở thư viện đề</span>
              <ChevronRight className="h-3 w-3" />
            </span>
          </div>
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-700 border border-slate-200 shrink-0">
            <GraduationCap className="h-4 w-4" />
          </span>
        </div>
      </div>

      {/* 3. Thẻ các phân hệ chính */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="rounded-[10px] border border-slate-200/90 bg-surface p-3.5 shadow-2xs hover:border-teal-400 transition flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-50 text-teal-700 border border-teal-200/80 shrink-0">
              <Edit3 className="h-4 w-4" />
            </span>
            <h3 className="text-[13px] font-bold text-textPrimary truncate">
              Nhập điểm & Quản lý lớp
            </h3>
          </div>
          <button
            type="button"
            onClick={() => onSelectTab('grading')}
            className="min-h-[44px] sm:min-h-0 sm:h-8 px-3 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1 shrink-0 transition cursor-pointer"
          >
            <span>Mở</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="rounded-[10px] border border-slate-200/90 bg-surface p-3.5 shadow-2xs hover:border-primary transition flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-primary border border-blue-200/80 shrink-0">
              <BarChart2 className="h-4 w-4" />
            </span>
            <h3 className="text-[13px] font-bold text-textPrimary truncate">
              Tổng hợp & Phân tích
            </h3>
          </div>
          <button
            type="button"
            onClick={() => onSelectTab('analytics')}
            className="min-h-[44px] sm:min-h-0 sm:h-8 px-3 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-semibold inline-flex items-center gap-1 shrink-0 transition cursor-pointer"
          >
            <span>Mở</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="rounded-[10px] border border-slate-200/90 bg-surface p-3.5 shadow-2xs hover:border-primary transition flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-primary border border-blue-200/80 shrink-0">
              <FileCheck2 className="h-4 w-4" />
            </span>
            <h3 className="text-[13px] font-bold text-textPrimary truncate">
              Ra đề & Ngân hàng
            </h3>
          </div>
          <button
            type="button"
            onClick={() => onSelectTab('exam_grading')}
            className="min-h-[44px] sm:min-h-0 sm:h-8 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 shrink-0 transition cursor-pointer"
          >
            <span>Mở</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* 4. Công cụ trợ lý giảng dạy (BASIC & PLUS) */}
      <div className="rounded-[10px] border border-border bg-surface p-3.5 sm:p-4 shadow-2xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
          <div className="flex items-center gap-2 flex-wrap">
            <Sparkles className="h-4 w-4 text-primary shrink-0" />
            <h2 className="text-sm font-bold text-textPrimary">
              Khám phá công cụ trợ lý giảng dạy (BASIC &amp; PLUS)
            </h2>
          </div>

          <button
            type="button"
            onClick={() => onSelectTab('pricing')}
            className="min-h-[44px] sm:min-h-0 sm:h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-textPrimary text-xs font-semibold inline-flex items-center gap-1 shrink-0 self-start sm:self-center transition cursor-pointer"
          >
            <span>Xem bảng giá</span>
            <ArrowRight className="h-3.5 w-3.5 text-primary" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div className="rounded-lg border border-slate-200/90 bg-slate-50/50 p-3 space-y-2 flex flex-col justify-between">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="font-bold text-textPrimary">Gói BASIC – Soạn giáo án &amp; Kế hoạch tuần</span>
                <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-blue-50 text-primary border border-blue-200 text-[10px] font-bold">
                  BASIC
                </span>
              </div>
              <p className="text-textSecondary leading-snug">
                Soạn giáo án theo tiết, kế hoạch tuần, lưu tự động và xuất Word / PDF.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onSelectTab('lesson_plans')}
              className="min-h-[44px] sm:min-h-0 sm:h-8 inline-flex items-center justify-center gap-1.5 px-3 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-semibold transition self-start cursor-pointer"
            >
              <span>Soạn giáo án AI</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="rounded-lg border border-slate-200/90 bg-slate-50/50 p-3 space-y-2 flex flex-col justify-between">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="font-bold text-textPrimary">Gói PLUS – Trợ lý giảng dạy nâng cao</span>
                <span
                  title="Một số tiện ích nâng cao Đang phát triển bổ sung"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-50 text-primary border border-blue-200 text-[10px] font-bold"
                >
                  <Clock className="h-2.5 w-2.5" />
                  <span>PLUS</span>
                </span>
              </div>
              <p className="text-textSecondary leading-snug">
                Thuyết giảng AI, hỏi đáp nhanh trên lớp và tạo bài kiểm tra Hybrid.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => onSelectTab('lecture_assistant')}
                className="min-h-[44px] sm:min-h-0 sm:h-8 inline-flex items-center justify-center gap-1 px-2.5 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-semibold transition cursor-pointer"
              >
                <span>Thuyết giảng AI</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onSelectTab('quick_questions')}
                className="min-h-[44px] sm:min-h-0 sm:h-8 inline-flex items-center justify-center gap-1 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition cursor-pointer"
              >
                <span>Hỏi đáp nhanh</span>
              </button>
              <button
                type="button"
                onClick={() => onSelectTab('ai_exam_creator')}
                className="min-h-[44px] sm:min-h-0 sm:h-8 inline-flex items-center justify-center gap-1 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition cursor-pointer"
              >
                <span>Bài kiểm tra Hybrid</span>
              </button>
            </div>
          </div>
        </div>
      </div>
      </div>
    </div>
  );
};
