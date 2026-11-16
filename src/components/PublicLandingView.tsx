import React, { useState } from 'react';
import { 
  Edit3, 
  BarChart2, 
  FileCheck2, 
  ArrowRight,
  Sparkles
} from 'lucide-react';
import { AuthModal } from './AuthModal';

interface PublicLandingViewProps {
  onOpenLogin?: () => void;
  onOpenRegister?: () => void;
  initialAuthMode?: 'login' | 'register';
}

export const PublicLandingView: React.FC<PublicLandingViewProps> = ({ 
  onOpenLogin,
  onOpenRegister,
  initialAuthMode = 'login' 
}) => {
  // Dự phòng mở Modal nội bộ khi không truyền props từ cha
  const [internalAuthOpen, setInternalAuthOpen] = useState(false);
  const [internalAuthMode, setInternalAuthMode] = useState<'login' | 'register'>(initialAuthMode);

  const handleOpenLogin = () => {
    if (onOpenLogin) {
      onOpenLogin();
    } else {
      setInternalAuthMode('login');
      setInternalAuthOpen(true);
    }
  };

  const handleOpenRegister = () => {
    if (onOpenRegister) {
      onOpenRegister();
    } else {
      setInternalAuthMode('register');
      setInternalAuthOpen(true);
    }
  };

  return (
    <div className="min-h-screen w-full bg-[#F8FAFC] text-textPrimary flex flex-col font-sans selection:bg-primary-light selection:text-primary">
      {/* ========================================================================= */}
      {/* 1. HEADER CÔNG KHAI (CHỈ GIỮ LOGO, NÚT ĐĂNG NHẬP VÀ ĐĂNG KÝ)              */}
      {/* ========================================================================= */}
      <header className="sticky top-0 z-40 w-full border-b border-border bg-surface/95 backdrop-blur-md">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 h-16 sm:h-[72px] flex items-center justify-between gap-4">
          {/* Logo EduFlow bên trái (chiều cao 36-44px, bấm quay về đầu trang chủ) */}
          <div 
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="flex items-center cursor-pointer select-none py-1"
            title="EduFlow – Phần mềm hỗ trợ giáo viên"
          >
            <img 
              src="/branding/eduflow-logo.png" 
              alt="EduFlow – Phần mềm hỗ trợ giáo viên" 
              className="h-9 sm:h-10 md:h-[42px] w-auto max-w-[190px] sm:max-w-[220px] object-contain hover:opacity-95 transition-opacity"
            />
          </div>

          {/* Nút hành động Đăng nhập & Đăng ký bên phải */}
          <div className="flex items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={handleOpenLogin}
              className="px-3.5 sm:px-4 py-2 rounded-xl border border-border text-xs sm:text-sm font-semibold text-textPrimary hover:bg-slate-100 hover:border-slate-300 transition active:scale-95 cursor-pointer"
            >
              Đăng nhập
            </button>
            <button
              type="button"
              onClick={handleOpenRegister}
              className="px-3.5 sm:px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs sm:text-sm font-bold shadow-xs transition active:scale-95 cursor-pointer"
            >
              Đăng ký
            </button>
          </div>
        </div>
      </header>

      {/* ========================================================================= */}
      {/* 2. HERO SECTION CĂN GIỮA (TIÊU ĐỀ NỔI BẬT & MÔ TẢ NGẮN GỌN)              */}
      {/* ========================================================================= */}
      <main className="flex-1 flex flex-col">
        <section className="relative overflow-hidden pt-12 pb-10 sm:pt-16 sm:pb-14 lg:pt-20 lg:pb-16 bg-gradient-to-b from-blue-50/50 via-surface to-[#F8FAFC]">
          <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 text-center space-y-5">
            {/* Huy hiệu nhận diện gọn gàng */}
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-50 border border-blue-200/60 text-primary text-xs font-semibold shadow-2xs">
              <Sparkles className="h-3.5 w-3.5" />
              <span>Nền tảng hỗ trợ công tác giảng dạy</span>
            </div>

            {/* Tiêu đề chính */}
            <h1 className="text-2xl sm:text-3xl md:text-4xl lg:text-5xl font-extrabold text-slate-900 tracking-tight leading-tight">
              EduFlow – Phần mềm hỗ trợ giáo viên
            </h1>

            {/* Mô tả ngắn */}
            <p className="text-sm sm:text-base md:text-lg text-slate-600 max-w-2xl mx-auto leading-relaxed font-normal">
              Nhập điểm nhanh, tổng hợp dữ liệu và tạo đề kiểm tra trên cùng một nền tảng.
            </p>

            {/* Nút thao tác mở Modal xác thực */}
            <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={handleOpenRegister}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs sm:text-sm font-bold shadow-xs transition active:scale-95 cursor-pointer"
              >
                <span>Bắt đầu ngay</span>
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={handleOpenLogin}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-border bg-surface hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold shadow-2xs transition active:scale-95 cursor-pointer"
              >
                <span>Đăng nhập tài khoản</span>
              </button>
            </div>
          </div>
        </section>

        {/* ========================================================================= */}
        {/* 3. BA THẺ CHỨC NĂNG CỐT LÕI (CÙNG CHIỀU CAO, ĐƠN GIẢN, RÕ RÀNG)           */}
        {/* ========================================================================= */}
        <section className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8 sm:py-12 lg:py-14 w-full">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5 sm:gap-6">
            
            {/* THẺ 1: Nhập điểm & Quản lý lớp */}
            <div className="flex flex-col justify-between h-full p-6 sm:p-7 rounded-2xl border border-slate-200/90 bg-white shadow-[0_2px_12px_rgb(0,0,0,0.03)] hover:shadow-md hover:border-blue-300 transition-all duration-200">
              <div className="space-y-4">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50 text-primary border border-blue-100">
                  <Edit3 className="h-6 w-6" />
                </div>
                <div>
                  <h2 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                    Nhập điểm & Quản lý lớp
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600 mt-2 leading-relaxed">
                    Nhập điểm bằng bàn phím, giọng nói hoặc OCR. Quản lý lớp và xuất Excel nhanh chóng.
                  </p>
                </div>
              </div>

              <div className="pt-6 border-t border-slate-100 mt-6">
                <button
                  type="button"
                  onClick={handleOpenLogin}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:text-blue-700 transition"
                >
                  <span>Mở phân hệ Nhập điểm</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* THẺ 2: Tổng hợp & Phân tích */}
            <div className="flex flex-col justify-between h-full p-6 sm:p-7 rounded-2xl border border-slate-200/90 bg-white shadow-[0_2px_12px_rgb(0,0,0,0.03)] hover:shadow-md hover:border-purple-300 transition-all duration-200">
              <div className="space-y-4">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-purple-50 text-purple-600 border border-purple-100">
                  <BarChart2 className="h-6 w-6" />
                </div>
                <div>
                  <h2 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                    Tổng hợp & Phân tích
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600 mt-2 leading-relaxed">
                    Tổng hợp và phân tích dữ liệu từ lớp học hoặc tệp Excel/PDF.
                  </p>
                </div>
              </div>

              <div className="pt-6 border-t border-slate-100 mt-6">
                <button
                  type="button"
                  onClick={handleOpenLogin}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-purple-600 hover:text-purple-800 transition"
                >
                  <span>Mở phân hệ Phân tích</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* THẺ 3: Ra đề & Ngân hàng */}
            <div className="flex flex-col justify-between h-full p-6 sm:p-7 rounded-2xl border border-slate-200/90 bg-white shadow-[0_2px_12px_rgb(0,0,0,0.03)] hover:shadow-md hover:border-emerald-300 transition-all duration-200">
              <div className="space-y-4">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-100">
                  <FileCheck2 className="h-6 w-6" />
                </div>
                <div>
                  <h2 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                    Ra đề & Ngân hàng
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600 mt-2 leading-relaxed">
                    Tìm kiếm, tải đề thi, tạo đề từ ngân hàng câu hỏi hoặc AI theo giáo án.
                  </p>
                </div>
              </div>

              <div className="pt-6 border-t border-slate-100 mt-6">
                <button
                  type="button"
                  onClick={handleOpenLogin}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-600 hover:text-emerald-800 transition"
                >
                  <span>Mở phân hệ Ra đề</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

          </div>
        </section>
      </main>

      {/* ========================================================================= */}
      {/* 4. FOOTER CÔNG KHAI TINH GỌN                                              */}
      {/* ========================================================================= */}
      <footer className="mt-auto border-t border-border bg-surface py-6 sm:py-8">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <img 
              src="/branding/eduflow-logo.png" 
              alt="EduFlow" 
              className="h-7 w-auto object-contain"
            />
            <span className="text-xs text-textSecondary border-l border-border pl-3">
              Phần mềm hỗ trợ giáo viên
            </span>
          </div>

          <div className="text-[11px] sm:text-xs text-textSecondary">
            © 2026 EduFlow. Bản quyền thuộc về Hệ sinh thái công nghệ giáo dục Việt Nam.
          </div>
        </div>
      </footer>

      {/* ========================================================================= */}
      {/* 5. MODAL ĐĂNG NHẬP / ĐĂNG KÝ (DỰ PHÒNG KHI DÙNG STANDALONE)               */}
      {/* ========================================================================= */}
      {!onOpenLogin && (
        <AuthModal
          isOpen={internalAuthOpen}
          initialMode={internalAuthMode}
          onClose={() => setInternalAuthOpen(false)}
        />
      )}
    </div>
  );
};
