import { Suspense, lazy, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  BookOpen,
  FileCheck2,
  FolderOpen,
  HelpCircle,
  Lock,
  Presentation,
  Sparkles,
} from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { SubscriptionProvider } from './context/SubscriptionContext';
import { useEntitlements } from './hooks/useEntitlements';
import { useMobileViewport } from './hooks/useMobileViewport';
import { AppSidebar } from './components/layout/AppSidebar';
import { AppTopbar } from './components/layout/AppTopbar';
import { MobileHeader } from './components/layout/mobile/MobileHeader';
import { MobileBottomNavigation } from './components/layout/mobile/MobileBottomNavigation';
import { MobileBottomSheet } from './components/layout/mobile/MobileBottomSheet';
import { PwaStatusBanners } from './components/pwa/PwaStatusBanners';
import { PwaInstallGuideModal } from './components/pwa/PwaInstallGuideModal';
import { PublicLandingView } from './components/PublicLandingView';
import { AuthModal } from './components/AuthModal';
import { PricingView } from './components/PricingView';
import type { IncomingLectureSourceSelection } from './components/lecture/LectureAssistantView';
import type { PendingQuickQuestionSource } from './components/quick-questions/QuickQuestionsView';
import type { IncomingAssessmentSourceSelection } from './components/exam-creator/SmartAssessmentView';
import {
  readPaymentOrderIdFromUrl,
  readPendingCheckoutSelection,
  readPendingReturnOrderId,
  savePendingReturnOrderId,
} from './services/paymentOrderService';
import {
  readInviteTokenFromUrl,
  readPendingInviteToken,
  savePendingInviteToken,
  stripInviteFromAddressBar,
} from './services/groupSubscriptionService';
import {
  captureReferralFromUrl,
  claimReferralCode,
  clearStoredReferralCode,
  isFinalReferralOutcome,
  readStoredReferralCode,
} from './services/growthService';
import type { NavTab, StudentGradeRow, MetaInfo, ExamModuleSection, ClassItem } from './types';
import type { QuickQuestionSourceReference } from './types/quickQuestions';
import type { TeacherLessonMaterial } from './types/weeklyLessonPlan';

// Phase 06B: Lazy loading các phân hệ & modal lớn để tối ưu initial bundle.
// Các tab đã mở vẫn được giữ mounted (mountedTabs) nhằm bảo toàn 100% bản nháp chưa lưu khi chuyển tab.
const OverviewDashboard = lazy(() =>
  import('./components/OverviewDashboard').then((m) => ({ default: m.OverviewDashboard }))
);
const ClassAndGradingUnifiedView = lazy(() =>
  import('./components/ClassAndGradingUnifiedView').then((m) => ({
    default: m.ClassAndGradingUnifiedView,
  }))
);
const AnalyticsView = lazy(() =>
  import('./components/AnalyticsView').then((m) => ({ default: m.AnalyticsView }))
);
const ExamGradingView = lazy(() =>
  import('./components/ExamGradingView').then((m) => ({ default: m.ExamGradingView }))
);
const LessonPlanCreatorView = lazy(() =>
  import('./components/lesson-plan/LessonPlanCreatorView').then((m) => ({
    default: m.LessonPlanCreatorView,
  }))
);
const LectureAssistantView = lazy(() =>
  import('./components/lecture/LectureAssistantView').then((m) => ({
    default: m.LectureAssistantView,
  }))
);
const QuickQuestionsView = lazy(() =>
  import('./components/quick-questions/QuickQuestionsView').then((m) => ({
    default: m.QuickQuestionsView,
  }))
);
const TeacherFeedbackView = lazy(() =>
  import('./components/TeacherFeedbackView').then((m) => ({ default: m.TeacherFeedbackView }))
);
const OffersCenterView = lazy(() =>
  import('./components/growth/OffersCenterView').then((m) => ({ default: m.OffersCenterView }))
);
const HelpCenterView = lazy(() =>
  import('./components/growth/HelpCenterView').then((m) => ({ default: m.HelpCenterView }))
);
const MyGroupView = lazy(() =>
  import('./components/subscription/MyGroupView').then((m) => ({ default: m.MyGroupView }))
);
const SettingsView = lazy(() =>
  import('./components/scaffolds/SettingsView').then((m) => ({ default: m.SettingsView }))
);
const ProfileModal = lazy(() =>
  import('./components/ProfileModal').then((m) => ({ default: m.ProfileModal }))
);
const CompleteProfileModal = lazy(() =>
  import('./components/CompleteProfileModal').then((m) => ({ default: m.CompleteProfileModal }))
);

function ModuleLoadingFallback() {
  return (
    <div className="flex items-center justify-center py-12">
      <div className="flex items-center gap-2.5 px-3.5 py-2 rounded-lg bg-surface border border-slate-200 text-xs font-medium text-textSecondary shadow-2xs">
        <div className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        <span>Đang tải phân hệ...</span>
      </div>
    </div>
  );
}

type MountedTabGroup =
  | 'overview'
  | 'grading'
  | 'analytics'
  | 'exam'
  | 'lesson_plans'
  | 'lecture_assistant'
  | 'quick_questions'
  | 'settings';

function resolveTabGroup(tab: NavTab): MountedTabGroup | null {
  if (tab === 'overview' || tab === 'home') return 'overview';
  if (tab === 'grading' || tab === 'classes_students') return 'grading';
  if (tab === 'analytics') return 'analytics';
  if (
    tab === 'exam_grading' ||
    tab === 'exam_practice' ||
    tab === 'ai_exam_creator' ||
    tab === 'question_bank' ||
    tab === 'saved_exams'
  ) {
    return 'exam';
  }
  if (tab === 'lesson_plans') return 'lesson_plans';
  if (tab === 'lecture_assistant') return 'lecture_assistant';
  if (tab === 'quick_questions') return 'quick_questions';
  if (tab === 'settings') return 'settings';
  return null;
}

function MainLayout() {
  const { user, profile, loading } = useAuth();
  const { isReady: entitlementsReady, hasFeature } = useEntitlements();
  const [currentTab, setCurrentTab] = useState<NavTab>('overview');
  const [mountedGroups, setMountedGroups] = useState<Record<MountedTabGroup, boolean>>({
    overview: true,
    grading: false,
    analytics: false,
    exam: false,
    lesson_plans: false,
    lecture_assistant: false,
    quick_questions: false,
    settings: false,
  });
  const [examSection, setExamSection] = useState<ExamModuleSection>('create_exam');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [mobileHubSheet, setMobileHubSheet] = useState<'teaching' | 'documents' | null>(null);
  const [isFullscreenPresenter, setIsFullscreenPresenter] = useState(false);
  const [isPwaInstallOpen, setIsPwaInstallOpen] = useState(false);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [hasPendingInvite, setHasPendingInvite] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const { isVirtualKeyboardOpen } = useMobileViewport();
  const [tabHistory, setTabHistory] = useState<NavTab[]>([]);
  const mainScrollRef = useRef<HTMLElement | null>(null);

  // Tự động đánh dấu nhóm tab đã truy cập để lazy-load lần đầu rồi giữ nguyên state khi chuyển qua lại
  useEffect(() => {
    const group = resolveTabGroup(currentTab);
    if (!group) return;
    setMountedGroups((prev) => (prev[group] ? prev : { ...prev, [group]: true }));
  }, [currentTab]);

  // Reset các tab nặng đã mount khi đăng xuất hoặc đổi tài khoản để tránh rò rỉ bộ nhớ / state cũ
  useEffect(() => {
    setMountedGroups({
      overview: true,
      grading: false,
      analytics: false,
      exam: false,
      lesson_plans: false,
      lecture_assistant: false,
      quick_questions: false,
      settings: false,
    });
  }, [user?.id]);

  // Trạng thái truyền dữ liệu lớp và bài thi khi giáo viên muốn chấm bài
  const [selectedGradingClassId, setSelectedGradingClassId] = useState<string | undefined>();
  const [selectedGradingExamTitle, setSelectedGradingExamTitle] = useState<string | undefined>();

  // Kết nối hai chiều Giáo án (BASIC) <-> Trợ lý thuyết giảng AI (PLUS) không tự gọi AI
  const [incomingLectureSource, setIncomingLectureSource] =
    useState<IncomingLectureSourceSelection | null>(null);
  const [externalLessonPlanOpen, setExternalLessonPlanOpen] = useState<{
    materialId: string;
    nonce: number;
  } | null>(null);
  const [pendingQuickQuestionSource, setPendingQuickQuestionSource] =
    useState<PendingQuickQuestionSource | null>(null);
  const [incomingAssessmentSource, setIncomingAssessmentSource] =
    useState<IncomingAssessmentSourceSelection | null>(null);

  // Bảo toàn UUID `payment_order` khi quay về từ payOS kể cả khi cần đăng nhập lại hoặc reload
  useEffect(() => {
    const urlOrderId = readPaymentOrderIdFromUrl();
    if (urlOrderId) {
      savePendingReturnOrderId(urlOrderId);
    }
    if (!user) return;
    const saved = readPendingCheckoutSelection();
    const pendingReturnId = urlOrderId || readPendingReturnOrderId();
    if (saved || pendingReturnId) {
      setCurrentTab('pricing');
    }
  }, [user]);

  // Liên kết giới thiệu (?ref=EDU-XXXXXX): giữ qua đăng ký/xác minh email, ghi nhận 1 lần sau khi đăng nhập.
  // Máy chủ tự kiểm tra tự giới thiệu, vòng lặp, khách đã mua, thời hạn ghi nhận.
  useEffect(() => {
    captureReferralFromUrl();
    if (!user) return;
    const stored = readStoredReferralCode();
    if (!stored) return;
    void claimReferralCode(stored).then((res) => {
      const outcome = res.ok ? (res.data.ok ? null : res.data.code) : res.code;
      if (res.ok && isFinalReferralOutcome(outcome)) clearStoredReferralCode();
    });
  }, [user]);

  // Liên kết mời nhóm (?group_invite=...): lưu tạm qua đăng nhập, sau đó mở mục Nhóm của tôi.
  // Token chỉ dùng để gọi RPC xác minh phía máy chủ, không quyết định quyền lợi.
  useEffect(() => {
    const urlInvite = readInviteTokenFromUrl();
    if (urlInvite) {
      savePendingInviteToken(urlInvite);
      stripInviteFromAddressBar();
    }
    setHasPendingInvite(Boolean(urlInvite || readPendingInviteToken()));
    if (!user) return;
    if (urlInvite || readPendingInviteToken()) {
      setCurrentTab('my_group');
    }
  }, [user]);

  const handlePrepareLectureFromSource = (
    material: TeacherLessonMaterial,
    periodId?: string | null
  ) => {
    setIncomingLectureSource({
      material,
      periodId: periodId ?? null,
      nonce: Date.now(),
    });
    setCurrentTab('lecture_assistant');
  };

  const handlePrepareQuickQuestionsFromSource = (
    source: Omit<PendingQuickQuestionSource, 'nonce'>
  ) => {
    setPendingQuickQuestionSource({
      ...source,
      nonce: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    });
    setCurrentTab('quick_questions');
  };

  const handlePrepareAssessmentFromSource = (
    source: Omit<IncomingAssessmentSourceSelection, 'nonce'>
  ) => {
    setIncomingAssessmentSource({
      ...source,
      nonce: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    });
    setCurrentTab('ai_exam_creator');
  };

  const handleOpenSourceFromQuickQuestions = (ref: QuickQuestionSourceReference) => {
    if (ref.sourceMode === 'from_lesson_plan' && ref.lessonPlanId) {
      handleOpenSourceLessonPlan(ref.lessonPlanId);
      return;
    }
    if (ref.sourceMode === 'from_weekly_plan' && ref.weeklyPlanId) {
      handleOpenSourceLessonPlan(ref.weeklyPlanId);
      return;
    }
    if (ref.sourceMode === 'from_lecture' && ref.lectureId) {
      setCurrentTab('lecture_assistant');
    }
  };

  const handleOpenSourceLessonPlan = (materialId: string) => {
    setExternalLessonPlanOpen({ materialId, nonce: Date.now() });
    setCurrentTab('lesson_plans');
  };

  const handleSelectTab = useCallback((tab: NavTab, options?: { fromHistoryBack?: boolean }) => {
    const resolvedTab: NavTab =
      tab === 'question_bank' || tab === 'saved_exams' ? 'exam_grading' : tab;

    if (tab === 'question_bank') {
      setExamSection('question_bank');
    } else if (tab === 'saved_exams') {
      setExamSection('saved_exams');
    }

    setCurrentTab((prev) => {
      if (prev === resolvedTab) return prev;
      if (!options?.fromHistoryBack) {
        setTabHistory((hist) => [...hist.slice(-19), prev]);
        try {
          window.history.pushState({ eduflowTab: resolvedTab }, '');
        } catch {
          // Ignore restricted history API in embedded preview contexts
        }
      }
      return resolvedTab;
    });

    // Cuộn nhẹ về đầu khung nội dung khi đổi tab (giữ nguyên toàn bộ state & bản nháp đã mount)
    mainScrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const handleGoBackMobile = useCallback(() => {
    if (mobileHubSheet) {
      setMobileHubSheet(null);
      return;
    }
    if (isPwaInstallOpen) {
      setIsPwaInstallOpen(false);
      return;
    }
    if (isProfileOpen) {
      setIsProfileOpen(false);
      return;
    }
    if (tabHistory.length > 0) {
      const prevTab = tabHistory[tabHistory.length - 1];
      setTabHistory((hist) => hist.slice(0, -1));
      handleSelectTab(prevTab, { fromHistoryBack: true });
      return;
    }
    handleSelectTab('overview', { fromHistoryBack: true });
  }, [mobileHubSheet, isPwaInstallOpen, isProfileOpen, tabHistory, handleSelectTab]);

  // Hỗ trợ nút Back vật lý / cử chỉ vuốt Back trên Android & trình duyệt mà không thoát ứng dụng bất ngờ
  useEffect(() => {
    if (!user) return;
    const onPopState = () => {
      if (mobileHubSheet) {
        setMobileHubSheet(null);
        return;
      }
      if (isPwaInstallOpen) {
        setIsPwaInstallOpen(false);
        return;
      }
      if (isProfileOpen) {
        setIsProfileOpen(false);
        return;
      }
      if (isMobileMenuOpen) {
        setIsMobileMenuOpen(false);
        return;
      }
      setTabHistory((hist) => {
        if (hist.length === 0) return hist;
        const prev = hist[hist.length - 1];
        setCurrentTab(prev);
        return hist.slice(0, -1);
      });
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [user, mobileHubSheet, isPwaInstallOpen, isProfileOpen, isMobileMenuOpen]);

  // Xử lý khi chọn lớp để chuyển sang chấm bài
  const handleSelectClassForGrading = (cls: ClassItem) => {
    setSelectedGradingClassId(cls.id);
    setGradingMeta(prev => ({
      ...prev,
      className: cls.name,
      subjectName: prev.subjectName || cls.subject
    }));
    if (cls.students.length > 0) {
      setGradingRows(cls.students.map(s => ({
        id: `st-row-${s.id}`,
        studentName: s.name,
        scoreRaw: '',
        scoreNumeric: null,
        status: 'empty',
        statusMessage: 'Dòng trống'
      })));
    }
    setCurrentTab('grading');
  };

  // Xử lý khi chọn đề thi để chuyển sang chấm bài
  const handleSelectExamForGrading = (exam: { title: string; subject: string }) => {
    setSelectedGradingExamTitle(exam.title);
    setGradingMeta(prev => ({
      ...prev,
      subjectName: exam.subject
    }));
    setCurrentTab('grading');
  };

  // Quản lý dữ liệu bảng điểm trong React State (Bộ nhớ tạm của phiên làm việc - Nhập điểm nhanh)
  const [gradingRows, setGradingRows] = useState<StudentGradeRow[]>([
    { id: '1', studentName: 'Nguyễn Văn An', scoreRaw: '8.5', scoreNumeric: 8.5, status: 'valid', statusMessage: 'Hợp lệ' },
    { id: '2', studentName: 'Trần Minh Anh', scoreRaw: '10', scoreNumeric: 10, status: 'valid', statusMessage: 'Hợp lệ' },
    { id: '3', studentName: 'Lê Văn Bình', scoreRaw: '0', scoreNumeric: 0, status: 'valid', statusMessage: 'Hợp lệ' },
    { id: '4', studentName: 'Phạm Minh Khoa', scoreRaw: '7.5', scoreNumeric: 7.5, status: 'valid', statusMessage: 'Hợp lệ' },
    { id: '5', studentName: 'Hoàng Thu Thảo', scoreRaw: '9.0', scoreNumeric: 9.0, status: 'valid', statusMessage: 'Hợp lệ' },
  ]);

  // Thông tin phụ: Tên lớp và Môn học (dùng cho tiêu đề Excel)
  const [gradingMeta, setGradingMeta] = useState<MetaInfo>({
    className: '',
    subjectName: ''
  });

  // Cảnh báo người dùng khi tải lại hoặc rời trang nếu đang có dữ liệu trong phiên
  useEffect(() => {
    const hasData = gradingRows.some(
      (r) => r.studentName.trim() !== '' || r.scoreRaw.trim() !== ''
    );

    if (!hasData) return;

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = ''; // Kích hoạt hộp thoại cảnh báo rời trang chuẩn của trình duyệt
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [gradingRows]);

  const sidebarLockedTabs: Partial<Record<NavTab, string>> = useMemo(
    () =>
      entitlementsReady
        ? {
            ...(!hasFeature('lesson_plan.create_period') && !hasFeature('lesson_plan.create_weekly')
              ? { lesson_plans: 'BASIC' }
              : {}),
            ...(!hasFeature('lecture.generate') ? { lecture_assistant: 'PLUS' } : {}),
            ...(!hasFeature('quick_questions.generate') ? { quick_questions: 'PLUS' } : {}),
          }
        : {},
    [entitlementsReady, hasFeature]
  );

  // Khi đang kiểm tra phiên làm việc ban đầu
  if (loading) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3">
          <div className="h-9 w-9 animate-spin rounded-full border-3 border-primary border-t-transparent" />
          <span className="text-xs font-semibold text-textSecondary">Đang tải EduFlow...</span>
        </div>
      </div>
    );
  }

  // Khi chưa đăng nhập: Hiển thị cổng công khai tổng quan về hệ thống & Đăng ký / Đăng nhập
  if (!user) {
    return (
      <>
        <PwaStatusBanners />
        {hasPendingInvite && (
          <div className="sticky top-0 z-40 border-b border-primary/20 bg-blue-50 px-3 py-2.5" role="status">
            <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs sm:text-sm font-semibold text-slate-800">Bạn được mời tham gia một nhóm EduFlow. Đăng nhập hoặc tạo tài khoản để xem lời mời.</p>
              <div className="flex gap-2">
                <button type="button" onClick={() => { setAuthMode('login'); setIsAuthOpen(true); }} className="h-9 px-3 rounded-lg bg-primary text-white text-xs font-bold cursor-pointer">Đăng nhập</button>
                <button type="button" onClick={() => { setAuthMode('register'); setIsAuthOpen(true); }} className="h-9 px-3 rounded-lg border border-primary/40 bg-white text-primary text-xs font-bold cursor-pointer">Tạo tài khoản</button>
              </div>
            </div>
          </div>
        )}
        <PublicLandingView 
          onOpenLogin={() => {
            setAuthMode('login');
            setIsAuthOpen(true);
          }}
          onOpenRegister={() => {
            setAuthMode('register');
            setIsAuthOpen(true);
          }}
        />
        {isAuthOpen && (
          <Suspense fallback={null}>
            <AuthModal
              isOpen={isAuthOpen}
              initialMode={authMode}
              onClose={() => setIsAuthOpen(false)}
            />
          </Suspense>
        )}
      </>
    );
  }

  const isSecondaryMobileTab =
    currentTab === 'analytics' ||
    currentTab === 'pricing' ||
    currentTab === 'my_group' ||
    currentTab === 'offers' ||
    currentTab === 'help' ||
    currentTab === 'feedback' ||
    currentTab === 'classes_students' ||
    currentTab === 'exam_practice' ||
    currentTab === 'ai_exam_creator';

  const hideMobileBottomNav = isFullscreenPresenter || isVirtualKeyboardOpen;

  // Khi đã đăng nhập thành công: Mở không gian làm việc Dashboard & các phân hệ giáo viên
  return (
    <div className="ef-app-shell flex h-[100dvh] bg-background text-textPrimary font-sans">
      {/* 1. Sidebar bên trái (Mobile drawer / Tablet Navigation Rail 68px / Desktop Sidebar 228px) */}
      <AppSidebar
        currentTab={currentTab}
        onSelectTab={(tab) => {
          handleSelectTab(tab);
          setIsMobileMenuOpen(false);
        }}
        isOpenMobile={isMobileMenuOpen}
        onCloseMobile={() => setIsMobileMenuOpen(false)}
        lockedTabs={sidebarLockedTabs}
        isCollapsedDesktop={isSidebarCollapsed}
        onToggleCollapseDesktop={() => setIsSidebarCollapsed((v) => !v)}
      />

      {/* 2. Cột nội dung chính bên phải */}
      <div className="flex-1 flex flex-col h-full overflow-hidden min-w-0">
        {/* PWA Offline & Safe Update Banners */}
        <PwaStatusBanners />

        {/* Mobile App Header (< 768px) */}
        {!isFullscreenPresenter && (
          <MobileHeader
            currentTab={currentTab}
            onSelectTab={handleSelectTab}
            onOpenProfile={() => setIsProfileOpen(true)}
            canGoBack={isSecondaryMobileTab || tabHistory.length > 0}
            onBack={handleGoBackMobile}
          />
        )}

        {/* Topbar Desktop & Tablet (>= 768px) */}
        <AppTopbar
          currentTab={currentTab}
          onSelectTab={handleSelectTab}
          onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
          onOpenAuth={() => setIsAuthOpen(true)}
          onOpenProfile={() => setIsProfileOpen(true)}
        />

        {/* Viewport nội dung trung tâm: Lazy-load lần đầu & giữ nguyên state khi chuyển đổi module */}
        <main
          ref={mainScrollRef}
          className={`ef-scroll-y flex-1 overflow-y-auto overflow-x-clip p-2.5 sm:p-3.5 md:p-4 pr-[calc(env(safe-area-inset-right,0px)+0.625rem)] md:pr-[calc(env(safe-area-inset-right,0px)+1rem)] no-scrollbar ${
            hideMobileBottomNav
              ? 'pb-[calc(env(safe-area-inset-bottom,0px)+1rem)]'
              : 'pb-[calc(env(safe-area-inset-bottom,0px)+4.75rem)] md:pb-[calc(env(safe-area-inset-bottom,0px)+1rem)]'
          }`}
        >
          {/* Phân hệ 0: Tổng quan Hệ thống (Dashboard) */}
          <div className={currentTab === 'overview' || currentTab === 'home' ? 'block' : 'hidden'}>
            {mountedGroups.overview && (
              <Suspense fallback={<ModuleLoadingFallback />}>
                <OverviewDashboard
                  onSelectTab={handleSelectTab}
                  onOpenAuth={() => setIsAuthOpen(true)}
                />
              </Suspense>
            )}
          </div>

          {/* ========================================================= */}
          {/* PHÂN HỆ 1: NHẬP ĐIỂM NHANH & QUẢN LÝ LỚP HỌC             */}
          {/* ========================================================= */}
          <div className={currentTab === 'grading' || currentTab === 'classes_students' ? 'block' : 'hidden'}>
            {mountedGroups.grading && (
              <Suspense fallback={<ModuleLoadingFallback />}>
                <ClassAndGradingUnifiedView
                  rows={gradingRows}
                  setRows={setGradingRows}
                  meta={gradingMeta}
                  setMeta={setGradingMeta}
                  selectedClassId={selectedGradingClassId}
                  selectedExamTitle={selectedGradingExamTitle}
                  onNavigate={handleSelectTab}
                  onSelectClassForGrading={handleSelectClassForGrading}
                  initialActiveSubTab={currentTab === 'classes_students' ? 'classes' : 'grading'}
                />
              </Suspense>
            )}
          </div>

          {/* ========================================================= */}
          {/* PHÂN HỆ 2: TỔNG HỢP & PHÂN TÍCH                          */}
          {/* ========================================================= */}
          <div className={currentTab === 'analytics' ? 'block' : 'hidden'}>
            {mountedGroups.analytics && (
              <Suspense fallback={<ModuleLoadingFallback />}>
                <AnalyticsView />
              </Suspense>
            )}
          </div>

          {/* ========================================================= */}
          {/* PHÂN HỆ 3: RA ĐỀ & NGÂN HÀNG ĐỀ THI                      */}
          {/* ========================================================= */}
          <div className={currentTab === 'exam_grading' || currentTab === 'exam_practice' || currentTab === 'ai_exam_creator' ? 'block' : 'hidden'}>
            {mountedGroups.exam && (
              <Suspense fallback={<ModuleLoadingFallback />}>
                <ExamGradingView
                  initialArea={
                    currentTab === 'exam_practice' ? 'practice_bank' :
                    currentTab === 'ai_exam_creator' ? 'ai_lesson_plan' :
                    examSection
                  }
                  onNavigate={handleSelectTab}
                  onSelectExamForGrading={handleSelectExamForGrading}
                  incomingAssessmentSource={incomingAssessmentSource}
                  onConsumeIncomingAssessmentSource={() => setIncomingAssessmentSource(null)}
                />
              </Suspense>
            )}
          </div>

          {/* ========================================================= */}
          {/* PHÂN HỆ 4: TRỢ LÝ SOẠN GIÁO ÁN AI THEO TIẾT (BASIC/PLUS)  */}
          {/* Giữ nguyên state khi giáo viên chuyển tab                 */}
          {/* ========================================================= */}
          <div className={currentTab === 'lesson_plans' ? 'block' : 'hidden'}>
            {mountedGroups.lesson_plans && (
              <Suspense fallback={<ModuleLoadingFallback />}>
                <LessonPlanCreatorView
                  onNavigate={handleSelectTab}
                  onPrepareLectureFromSource={handlePrepareLectureFromSource}
                  onPrepareQuickQuestionsFromSource={handlePrepareQuickQuestionsFromSource}
                  externalOpenRequest={externalLessonPlanOpen}
                />
              </Suspense>
            )}
          </div>

          {/* ========================================================= */}
          {/* PHÂN HỆ 5: TRỢ LÝ THUYẾT GIẢNG AI CHUYÊN NGHIỆP (PLUS)    */}
          {/* Giữ nguyên state khi giáo viên chuyển tab                 */}
          {/* ========================================================= */}
          <div className={currentTab === 'lecture_assistant' ? 'block' : 'hidden'}>
            {mountedGroups.lecture_assistant && (
              <Suspense fallback={<ModuleLoadingFallback />}>
                <LectureAssistantView
                  onNavigate={handleSelectTab}
                  incomingSource={incomingLectureSource}
                  onOpenLessonPlanMaterial={handleOpenSourceLessonPlan}
                  onPrepareQuickQuestionsFromLecture={(lecture, sectionIds) =>
                    handlePrepareQuickQuestionsFromSource({
                      mode: 'from_lecture',
                      lecture,
                      lectureScope: sectionIds?.length ? 'sections' : 'full',
                      sectionIds,
                    })
                  }
                  onPresenterModeChange={setIsFullscreenPresenter}
                />
              </Suspense>
            )}
          </div>

          {/* ========================================================= */}
          {/* PHÂN HỆ 6: TRỢ LÝ HỎI ĐÁP NHANH TRÊN LỚP (PLUS)           */}
          {/* Giữ nguyên state khi giáo viên chuyển tab                 */}
          {/* ========================================================= */}
          <div className={currentTab === 'quick_questions' ? 'block' : 'hidden'}>
            {mountedGroups.quick_questions && (
              <Suspense fallback={<ModuleLoadingFallback />}>
                <QuickQuestionsView
                  userId={user?.id}
                  teacherProfile={profile || undefined}
                  pendingSource={pendingQuickQuestionSource}
                  onConsumePendingSource={() => setPendingQuickQuestionSource(null)}
                  onUpgradeClick={() => handleSelectTab('pricing')}
                  onOpenSourceMaterial={handleOpenSourceFromQuickQuestions}
                  onCreateAssessmentFromQuestions={(qq) =>
                    handlePrepareAssessmentFromSource({
                      mode: 'from_quick_questions',
                      quickQuestions: qq,
                    })
                  }
                  onPresenterModeChange={setIsFullscreenPresenter}
                />
              </Suspense>
            )}
          </div>

          {/* Gói dịch vụ & Bảng giá EduFlow V2 (kết nối Supabase Subscription & Pricing) */}
          <div className={currentTab === 'pricing' ? 'block' : 'hidden'}>
            {currentTab === 'pricing' && (
              <Suspense fallback={<ModuleLoadingFallback />}>
                <PricingView isPublicMode={false} onNavigate={handleSelectTab} />
              </Suspense>
            )}
          </div>

          {/* Nhóm của tôi: gói nhóm 1–3 tài khoản, lời mời, hạn mức AI chung */}
          <div className={currentTab === 'my_group' ? 'block' : 'hidden'}>
            {currentTab === 'my_group' && (
              <Suspense fallback={<ModuleLoadingFallback />}>
                <MyGroupView onNavigate={handleSelectTab} />
              </Suspense>
            )}
          </div>

          {/* Ưu đãi & Giới thiệu, Trung tâm hướng dẫn */}
          <div className={currentTab === 'offers' ? 'block' : 'hidden'}>
            {currentTab === 'offers' && (
              <Suspense fallback={<ModuleLoadingFallback />}>
                <OffersCenterView onNavigate={handleSelectTab} />
              </Suspense>
            )}
          </div>
          <div className={currentTab === 'help' ? 'block' : 'hidden'}>
            {currentTab === 'help' && (
              <Suspense fallback={<ModuleLoadingFallback />}>
                <HelpCenterView onNavigate={handleSelectTab} />
              </Suspense>
            )}
          </div>

          {/* Góp ý từ tài khoản giáo viên – ngoài 3 phân hệ nghiệp vụ */}
          <div className={currentTab === 'feedback' ? 'block' : 'hidden'}>
            {currentTab === 'feedback' && (
              <Suspense fallback={<ModuleLoadingFallback />}>
                <TeacherFeedbackView />
              </Suspense>
            )}
          </div>

          {/* ========================================================= */}
          {/* HỆ THỐNG: CÀI ĐẶT                                        */}
          {/* ========================================================= */}
          <div className={currentTab === 'settings' ? 'block' : 'hidden'}>
            {mountedGroups.settings && (
              <Suspense fallback={<ModuleLoadingFallback />}>
                <SettingsView
                  onNavigate={handleSelectTab}
                  onOpenProfile={() => setIsProfileOpen(true)}
                  onOpenPwaInstallGuide={() => setIsPwaInstallOpen(true)}
                />
              </Suspense>
            )}
          </div>
        </main>
      </div>

      {/* Thanh điều hướng dưới cùng cho Mobile App Shell (< 768px) */}
      <MobileBottomNavigation
        currentTab={currentTab}
        hidden={hideMobileBottomNav}
        onSelectHome={() => handleSelectTab('overview')}
        onSelectGrading={() => handleSelectTab('grading')}
        onOpenTeachingHub={() => setMobileHubSheet('teaching')}
        onOpenDocumentsHub={() => setMobileHubSheet('documents')}
        onSelectAccount={() => handleSelectTab('settings')}
      />

      {/* Bottom Sheet: Chọn nhanh công cụ Giảng dạy trên Mobile */}
      <MobileBottomSheet
        isOpen={mobileHubSheet === 'teaching'}
        onClose={() => setMobileHubSheet(null)}
        title="Công cụ giảng dạy"
        subtitle="Chọn phân hệ soạn giảng & kiểm tra"
      >
        <div className="space-y-2">
          {[
            {
              tab: 'lesson_plans' as NavTab,
              label: 'Giáo án AI & Kế hoạch tuần',
              icon: BookOpen,
              lock: sidebarLockedTabs.lesson_plans,
            },
            {
              tab: 'lecture_assistant' as NavTab,
              label: 'Trợ lý thuyết giảng AI',
              icon: Presentation,
              lock: sidebarLockedTabs.lecture_assistant,
            },
            {
              tab: 'quick_questions' as NavTab,
              label: 'Hỏi đáp nhanh trên lớp',
              icon: HelpCircle,
              lock: sidebarLockedTabs.quick_questions,
            },
            {
              tab: 'ai_exam_creator' as NavTab,
              label: 'Tạo bài kiểm tra Hybrid',
              icon: Sparkles,
              lock: undefined,
            },
          ].map((item) => {
            const Icon = item.icon;
            const active = currentTab === item.tab;
            return (
              <button
                key={item.tab}
                type="button"
                onClick={() => {
                  handleSelectTab(item.tab);
                  setMobileHubSheet(null);
                }}
                className={`w-full min-h-[48px] px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-3 text-left transition active:scale-[0.99] cursor-pointer ${
                  active
                    ? 'border-primary bg-blue-50/70 text-primary font-bold'
                    : 'border-border bg-white text-textPrimary hover:bg-slate-50 font-semibold'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="h-9 w-9 rounded-lg bg-blue-50 text-primary flex items-center justify-center shrink-0">
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="text-[13px] truncate">{item.label}</span>
                </div>
                {item.lock && (
                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-extrabold shrink-0">
                    <Lock className="h-2.5 w-2.5" />
                    {item.lock}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </MobileBottomSheet>

      {/* Bottom Sheet: Truy cập nhanh Kho tài liệu trên Mobile */}
      <MobileBottomSheet
        isOpen={mobileHubSheet === 'documents'}
        onClose={() => setMobileHubSheet(null)}
        title="Kho tài liệu của tôi"
        subtitle="Mở nhanh học liệu & đề kiểm tra đã lưu"
      >
        <div className="space-y-2">
          {[
            {
              tab: 'lesson_plans' as NavTab,
              label: 'Kho giáo án & Kế hoạch tuần',
              icon: BookOpen,
            },
            {
              tab: 'lecture_assistant' as NavTab,
              label: 'Kho bài thuyết giảng',
              icon: Presentation,
            },
            {
              tab: 'quick_questions' as NavTab,
              label: 'Kho câu hỏi hỏi đáp nhanh',
              icon: HelpCircle,
            },
            {
              tab: 'saved_exams' as NavTab,
              label: 'Kho đề kiểm tra đã lưu',
              icon: FileCheck2,
            },
            {
              tab: 'exam_practice' as NavTab,
              label: 'Kho đề mẫu tham khảo',
              icon: FolderOpen,
            },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.tab}
                type="button"
                onClick={() => {
                  handleSelectTab(item.tab);
                  setMobileHubSheet(null);
                }}
                className="w-full min-h-[48px] px-3.5 py-2.5 rounded-xl border border-border bg-white hover:bg-slate-50 text-textPrimary font-semibold flex items-center gap-3 text-left transition active:scale-[0.99] cursor-pointer"
              >
                <span className="h-9 w-9 rounded-lg bg-slate-100 text-primary flex items-center justify-center shrink-0">
                  <Icon className="h-4 w-4" />
                </span>
                <span className="text-[13px] truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      </MobileBottomSheet>

      {/* Modal hướng dẫn cài đặt PWA (chỉ mở khi người dùng bấm) */}
      <PwaInstallGuideModal
        isOpen={isPwaInstallOpen}
        onClose={() => setIsPwaInstallOpen(false)}
      />

      {/* Modals Xác thực & Hồ sơ (chỉ tải khi cần hiển thị) */}
      {isAuthOpen && (
        <Suspense fallback={null}>
          <AuthModal
            isOpen={isAuthOpen}
            initialMode={authMode}
            onClose={() => setIsAuthOpen(false)}
          />
        </Suspense>
      )}

      {isProfileOpen && (
        <Suspense fallback={null}>
          <ProfileModal
            isOpen={isProfileOpen}
            onClose={() => setIsProfileOpen(false)}
          />
        </Suspense>
      )}

      {/* Modal hoàn thiện cấp học và môn giảng dạy cho tài khoản chưa hoàn tất hồ sơ */}
      {Boolean(
        user &&
        profile &&
        (
          !profile.education_level ||
          (
            (profile.education_level === 'lower_secondary' || profile.education_level === 'upper_secondary') &&
            !profile.subject?.trim()
          )
        )
      ) && (
        <Suspense fallback={null}>
          <CompleteProfileModal isOpen={true} />
        </Suspense>
      )}
    </div>
  );
}

export function App() {
  return (
    <AuthProvider>
      <SubscriptionProvider>
        <MainLayout />
      </SubscriptionProvider>
    </AuthProvider>
  );
}

export default App;
