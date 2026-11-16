import { useState, useEffect } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AppSidebar } from './components/layout/AppSidebar';
import { AppTopbar } from './components/layout/AppTopbar';
import { OverviewDashboard } from './components/OverviewDashboard';
import { ExamGradingView } from './components/ExamGradingView';
import { AnalyticsView } from './components/AnalyticsView';
import { SettingsView } from './components/scaffolds/SettingsView';
import { PublicLandingView } from './components/PublicLandingView';
import { AuthModal } from './components/AuthModal';
import { ProfileModal } from './components/ProfileModal';
import { CompleteProfileModal } from './components/CompleteProfileModal';
import { TeacherFeedbackView } from './components/TeacherFeedbackView';
import { ClassAndGradingUnifiedView } from './components/ClassAndGradingUnifiedView';
import type { NavTab, StudentGradeRow, MetaInfo, ExamModuleSection, ClassItem } from './types';

function MainLayout() {
  const { user, profile, loading } = useAuth();
  const [currentTab, setCurrentTab] = useState<NavTab>('overview');
  const [examSection, setExamSection] = useState<ExamModuleSection>('create_exam');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [isProfileOpen, setIsProfileOpen] = useState(false);

  // Trạng thái truyền dữ liệu lớp và bài thi khi giáo viên muốn chấm bài
  const [selectedGradingClassId, setSelectedGradingClassId] = useState<string | undefined>();
  const [selectedGradingExamTitle, setSelectedGradingExamTitle] = useState<string | undefined>();

  const handleSelectTab = (tab: NavTab) => {
    if (tab === 'question_bank') {
      setExamSection('question_bank');
      setCurrentTab('exam_grading');
    } else if (tab === 'saved_exams') {
      setExamSection('saved_exams');
      setCurrentTab('exam_grading');
    } else {
      setCurrentTab(tab);
    }
  };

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
        <AuthModal
          isOpen={isAuthOpen}
          initialMode={authMode}
          onClose={() => setIsAuthOpen(false)}
        />
      </>
    );
  }

  // Khi đã đăng nhập thành công: Mở không gian làm việc Dashboard & các phân hệ giáo viên
  return (
    <div className="flex h-[100dvh] w-full min-h-[100dvh] overflow-hidden bg-background text-textPrimary font-sans">
      {/* 1. Sidebar bên trái: Danh mục phân hệ & Trạng thái phần mềm */}
      <AppSidebar
        currentTab={currentTab}
        onSelectTab={(tab) => {
          handleSelectTab(tab);
          setIsMobileMenuOpen(false);
        }}
        isOpenMobile={isMobileMenuOpen}
        onCloseMobile={() => setIsMobileMenuOpen(false)}
      />

      {/* 2. Cột nội dung chính bên phải */}
      <div className="flex-1 flex flex-col h-full overflow-hidden min-w-0">
        {/* Topbar phía trên: Tiêu đề, Breadcrumbs, Tìm kiếm & Tài khoản */}
        <AppTopbar
          currentTab={currentTab}
          onSelectTab={handleSelectTab}
          onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
          onOpenAuth={() => setIsAuthOpen(true)}
          onOpenProfile={() => setIsProfileOpen(true)}
        />

        {/* Viewport nội dung trung tâm: Giữ nguyên state khi chuyển đổi module */}
        <main className="flex-1 overflow-y-auto p-2 sm:p-4 md:p-6 no-scrollbar pb-[calc(env(safe-area-inset-bottom,0px)+1rem)]">
          {/* Phân hệ 0: Tổng quan Hệ thống (Dashboard) */}
          <div className={currentTab === 'overview' || currentTab === 'home' ? 'block' : 'hidden'}>
            <OverviewDashboard
              onSelectTab={handleSelectTab}
              onOpenAuth={() => setIsAuthOpen(true)}
            />
          </div>

          {/* ========================================================= */}
          {/* PHÂN HỆ 1: NHẬP ĐIỂM NHANH & QUẢN LÝ LỚP HỌC             */}
          {/* ========================================================= */}
          <div className={currentTab === 'grading' || currentTab === 'classes_students' ? 'block' : 'hidden'}>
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
          </div>

          {/* ========================================================= */}
          {/* PHÂN HỆ 2: TỔNG HỢP & PHÂN TÍCH                          */}
          {/* ========================================================= */}
          <div className={currentTab === 'analytics' ? 'block' : 'hidden'}>
            <AnalyticsView />
          </div>

          {/* ========================================================= */}
          {/* PHÂN HỆ 3: RA ĐỀ & NGÂN HÀNG ĐỀ THI                      */}
          {/* ========================================================= */}
          <div className={currentTab === 'exam_grading' || currentTab === 'exam_practice' || currentTab === 'ai_exam_creator' ? 'block' : 'hidden'}>
            <ExamGradingView
              initialArea={
                currentTab === 'exam_practice' ? 'practice_bank' :
                currentTab === 'ai_exam_creator' ? 'ai_lesson_plan' :
                examSection
              }
              onNavigate={handleSelectTab}
              onSelectExamForGrading={handleSelectExamForGrading}
            />
          </div>

          {/* Góp ý từ tài khoản giáo viên – ngoài 3 phân hệ nghiệp vụ */}
          <div className={currentTab === 'feedback' ? 'block' : 'hidden'}>
            {currentTab === 'feedback' && <TeacherFeedbackView />}
          </div>

          {/* ========================================================= */}
          {/* HỆ THỐNG: CÀI ĐẶT                                        */}
          {/* ========================================================= */}
          <div className={currentTab === 'settings' ? 'block' : 'hidden'}>
            <SettingsView />
          </div>
        </main>
      </div>

      {/* Modals Xác thực & Hồ sơ */}
      <AuthModal
        isOpen={isAuthOpen}
        initialMode={authMode}
        onClose={() => setIsAuthOpen(false)}
      />

      <ProfileModal
        isOpen={isProfileOpen}
        onClose={() => setIsProfileOpen(false)}
      />

      {/* Modal hoàn thiện cấp học và môn giảng dạy cho tài khoản chưa hoàn tất hồ sơ */}
      <CompleteProfileModal
        isOpen={Boolean(
          user &&
          profile &&
          (
            !profile.education_level ||
            (
              (profile.education_level === 'lower_secondary' || profile.education_level === 'upper_secondary') &&
              !profile.subject?.trim()
            )
          )
        )}
      />
    </div>
  );
}

export function App() {
  return (
    <AuthProvider>
      <MainLayout />
    </AuthProvider>
  );
}

export default App;
