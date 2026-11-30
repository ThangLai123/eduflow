import React, { useEffect, useState } from 'react';
import { 
  Edit3, 
  BarChart2, 
  FileCheck2, 
  ArrowRight,
  Sparkles,
  BookOpen,
  Presentation,
  MessageSquareText,
  HelpCircle,
  ChevronDown,
  ShieldCheck
} from 'lucide-react';
import { AuthModal } from './AuthModal';
import { PricingView } from './PricingView';
import { PolicyCenterModal, type PolicyDocumentId } from './legal/PolicyCenterModal';
import { fetchDynamicFaqItems } from '../services/promotionAndCmsService';

const LANDING_FAQ_ITEMS = [
  {
    q: 'EduFlow dành cho ai?',
    a: 'EduFlow được thiết kế riêng cho giáo viên phổ thông Việt Nam (Tiểu học, THCS và THPT) cần nhập điểm nhanh, quản lý lớp học, soạn giáo án AI chuẩn CV 5512 / 2345 và chuẩn bị bài giảng trên cùng một nền tảng.',
  },
  {
    q: 'Gói FREE sử dụng được những gì?',
    a: 'Gói FREE hoàn toàn miễn phí và không giới hạn thời gian cho các công cụ cốt lõi: Nhập điểm nhanh (bàn phím, giọng nói, OCR), Quản lý lớp học – danh sách học sinh, xuất Excel và Tổng hợp – Phân tích điểm số.',
  },
  {
    q: 'Gói BASIC và gói PLUS khác nhau như thế nào?',
    a: 'Gói BASIC mở khóa Soạn giáo án AI theo tiết, Lập kế hoạch dạy học theo tuần, Kho giáo án cá nhân và Xuất Word/PDF chuẩn tiếng Việt. Gói PLUS bổ sung thêm Trợ lý thuyết giảng AI (kèm chế độ trình chiếu trên lớp), Trợ lý hỏi đáp nhanh và Tạo bài kiểm tra thông minh Hybrid cùng hạn mức AI cao hơn.',
  },
  {
    q: 'Thanh toán qua ngân hàng ra sao? Có tự động trừ tiền không?',
    a: 'Khi mở bán, giáo viên thanh toán chủ động bằng chuyển khoản VietQR qua cổng payOS và được tự động kích hoạt sau khi giao dịch được xác minh. EduFlow không lưu thông tin thẻ và không tự động trừ tiền gia hạn.',
  },
  {
    q: 'Trợ lý AI có giới hạn lượt sử dụng không?',
    a: 'Có. Gói BASIC có 8 lượt/ngày (40 lượt/tháng); gói PLUS có 25 lượt/ngày (180 lượt/tháng). Nếu máy chủ AI gặp lỗi kỹ thuật không tạo được kết quả hợp lệ, hệ thống sẽ tự hoàn lại lượt sử dụng. Giáo viên cần rà soát nội dung AI gợi ý trước khi đứng lớp.',
  },
  {
    q: 'Khi gói hết hạn có bị mất giáo án và tài liệu đã tạo không?',
    a: 'Không. Toàn bộ lớp học, bảng điểm, giáo án, kế hoạch tuần, bài thuyết giảng và đề thi đã tạo vẫn được lưu giữ an toàn để giáo viên xem và xuất file theo chính sách bảo toàn dữ liệu.',
  },
  {
    q: 'EduFlow có hỗ trợ xuất file Word và PDF không?',
    a: 'Có. Giáo án theo tiết, kế hoạch tuần, bài thuyết giảng, bộ câu hỏi hỏi đáp nhanh và đề kiểm tra đều hỗ trợ xuất trực tiếp ra tệp Microsoft Word (.docx) thật và PDF tiếng Việt chuẩn khổ A4.',
  },
];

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
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [dynamicLandingFaq, setDynamicLandingFaq] = useState<Array<{ q: string; a: string }>>([]);
  const [policyModal, setPolicyModal] = useState<{ open: boolean; id: PolicyDocumentId }>({
    open: false,
    id: 'terms',
  });

  useEffect(() => {
    let cancelled = false;
    void fetchDynamicFaqItems({ landingOnly: true }).then((rows) => {
      if (!cancelled && rows.length > 0) {
        setDynamicLandingFaq(rows.map((r) => ({ q: r.question, a: r.answer })));
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const displayedLandingFaq = dynamicLandingFaq.length > 0 ? dynamicLandingFaq : LANDING_FAQ_ITEMS;

  const scrollToPricing = () => {
    const el = document.getElementById('pricing');
    if (el) el.scrollIntoView({ behavior: 'smooth' });
  };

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
    <div className="min-h-[100dvh] w-full overflow-x-clip bg-[#F8FAFC] text-textPrimary flex flex-col font-sans selection:bg-primary-light selection:text-primary">
      {/* ========================================================================= */}
      {/* 1. HEADER CÔNG KHAI (CHỈ GIỮ LOGO, NÚT ĐĂNG NHẬP VÀ ĐĂNG KÝ)              */}
      {/* ========================================================================= */}
      <header className="ef-app-chrome sticky top-0 z-40 w-full border-b border-border bg-surface/95 backdrop-blur-md pt-[env(safe-area-inset-top,0px)] pl-[env(safe-area-inset-left,0px)] pr-[env(safe-area-inset-right,0px)]">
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
          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={handleOpenLogin}
              className="px-2.5 sm:px-4 py-2 rounded-xl border border-border text-xs sm:text-sm font-semibold text-textPrimary hover:bg-slate-100 hover:border-slate-300 transition active:scale-95 whitespace-nowrap cursor-pointer"
            >
              Đăng nhập
            </button>
            <button
              type="button"
              onClick={handleOpenRegister}
              className="px-2.5 sm:px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs sm:text-sm font-bold shadow-xs transition active:scale-95 whitespace-nowrap cursor-pointer"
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
              <span>EduFlow – Trợ lý số dành cho giáo viên</span>
            </div>

            {/* Tiêu đề chính */}
            <h1 className="text-2xl sm:text-3xl md:text-4xl lg:text-5xl font-extrabold text-slate-900 tracking-tight leading-tight">
              EduFlow – Phần mềm hỗ trợ giáo viên
            </h1>

            {/* Mô tả ngắn */}
            <p className="text-sm sm:text-base md:text-lg text-slate-600 max-w-2xl mx-auto leading-relaxed font-normal">
              Nhập điểm nhanh, tổng hợp dữ liệu và tạo đề kiểm tra trên cùng một nền tảng. Tích hợp soạn giáo án AI, thuyết giảng và hỏi đáp nhanh trên lớp.
            </p>

            {/* Nút thao tác mở Modal xác thực & xem bảng giá */}
            <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={handleOpenRegister}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs sm:text-sm font-bold shadow-xs transition active:scale-95 cursor-pointer"
              >
                <span>Bắt đầu miễn phí</span>
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={scrollToPricing}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-border bg-surface hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold shadow-2xs transition active:scale-95 cursor-pointer"
              >
                <span>Xem các gói dịch vụ</span>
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

          {/* HÀNG 2: BỘ CÔNG CỤ TRỢ LÝ GIẢNG DẠY AI (BASIC & PLUS) */}
          <div className="mt-5 sm:mt-6 grid grid-cols-1 md:grid-cols-3 gap-5 sm:gap-6">
            <div className="flex flex-col justify-between h-full p-5 sm:p-6 rounded-2xl border border-slate-200/90 bg-white shadow-[0_2px_10px_rgb(0,0,0,0.02)] hover:border-blue-300 transition">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-primary border border-blue-100">
                    <BookOpen className="h-5 w-5" />
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-blue-50 text-primary border border-blue-200 text-[10px] font-bold">
                    BASIC
                  </span>
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-slate-900">
                    Soạn giáo án AI &amp; Kế hoạch tuần
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 mt-1.5 leading-relaxed">
                    Gợi ý bản nháp giáo án theo tiết, kế hoạch tuần, tự động lưu và xuất Word/PDF chuẩn A4 để giáo viên rà soát.
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-col justify-between h-full p-5 sm:p-6 rounded-2xl border border-slate-200/90 bg-white shadow-[0_2px_10px_rgb(0,0,0,0.02)] hover:border-indigo-300 transition">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-100">
                    <Presentation className="h-5 w-5" />
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-primary text-white text-[10px] font-bold">
                    PLUS
                  </span>
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-slate-900">
                    Trợ lý thuyết giảng AI
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 mt-1.5 leading-relaxed">
                    Chuẩn bị kịch bản lời giảng, ví dụ minh họa và chế độ trình chiếu hỗ trợ đứng lớp trực quan.
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-col justify-between h-full p-5 sm:p-6 rounded-2xl border border-slate-200/90 bg-white shadow-[0_2px_10px_rgb(0,0,0,0.02)] hover:border-teal-300 transition">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-700 border border-teal-100">
                    <MessageSquareText className="h-5 w-5" />
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-primary text-white text-[10px] font-bold">
                    PLUS
                  </span>
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-slate-900">
                    Hỏi đáp nhanh &amp; Tạo đề Hybrid
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 mt-1.5 leading-relaxed">
                    Tạo câu hỏi tương tác ngay trên lớp và kết hợp ngân hàng câu hỏi với AI để dựng đề kiểm tra kèm đáp án.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ========================================================================= */}
        {/* 4. BẢNG GIÁ & MA TRẬN GÓI EDUFLOW V2 (FREE – BASIC – PLUS, CẤU HÌNH TĨNH) */}
        {/* ========================================================================= */}
        <section
          id="pricing"
          className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8 sm:py-12 border-t border-slate-200/80 w-full"
        >
          <PricingView
            isPublicMode
            onSelectFreePlan={handleOpenRegister}
          />
        </section>

        {/* ========================================================================= */}
        {/* 5. CÂU HỎI THƯỜNG GẶP (FAQ)                                               */}
        {/* ========================================================================= */}
        <section
          id="faq"
          className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 py-8 sm:py-12 border-t border-slate-200/80 w-full space-y-5"
        >
          <div className="text-center space-y-1.5">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-blue-50 text-primary border border-blue-200 text-[11px] font-bold">
              <HelpCircle className="h-3.5 w-3.5" />
              <span>Giải đáp nhanh</span>
            </span>
            <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
              Câu hỏi thường gặp
            </h2>
          </div>

          <div className="space-y-2">
            {displayedLandingFaq.map((item, idx) => {
              const isOpen = openFaqIdx === idx;
              return (
                <div
                  key={item.q}
                  className="rounded-xl border border-slate-200 bg-white overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                    className="w-full px-4 py-3 text-left flex items-center justify-between gap-3 text-xs sm:text-sm font-bold text-slate-900 hover:bg-slate-50/70 transition cursor-pointer"
                  >
                    <span>{item.q}</span>
                    <ChevronDown
                      className={`h-4 w-4 text-slate-500 shrink-0 transition-transform ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <div className="px-4 pb-3.5 text-xs sm:text-sm text-slate-600 leading-relaxed border-t border-slate-100 pt-2.5">
                      {item.a}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </main>

      {/* ========================================================================= */}
      {/* 6. FOOTER CÔNG KHAI TINH GỌN (ĐIỀU KHOẢN, CHÍNH SÁCH DỰ THẢO)             */}
      {/* ========================================================================= */}
      <footer className="mt-auto border-t border-border bg-surface py-6 sm:py-8">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 space-y-4">
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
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

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-semibold text-textSecondary">
              <button
                type="button"
                onClick={() => setPolicyModal({ open: true, id: 'terms' })}
                className="hover:text-primary transition cursor-pointer"
              >
                Điều khoản sử dụng
              </button>
              <button
                type="button"
                onClick={() => setPolicyModal({ open: true, id: 'privacy' })}
                className="hover:text-primary transition cursor-pointer"
              >
                Chính sách quyền riêng tư
              </button>
              <button
                type="button"
                onClick={() => setPolicyModal({ open: true, id: 'payment' })}
                className="hover:text-primary transition cursor-pointer"
              >
                Chính sách thanh toán
              </button>
              <button
                type="button"
                onClick={() => setPolicyModal({ open: true, id: 'refund' })}
                className="hover:text-primary transition cursor-pointer"
              >
                Hủy &amp; Hoàn tiền
              </button>
              <button
                type="button"
                onClick={() => setPolicyModal({ open: true, id: 'ai_policy' })}
                className="hover:text-primary transition cursor-pointer"
              >
                Chính sách AI
              </button>
              <button
                type="button"
                onClick={() => setPolicyModal({ open: true, id: 'data_protection' })}
                className="hover:text-primary transition cursor-pointer inline-flex items-center gap-1"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-primary" />
                <span>Bảo vệ dữ liệu học sinh</span>
              </button>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-[11px] text-textSecondary">
            <span>
              © 2026 EduFlow. Bản quyền thuộc về Hệ sinh thái công nghệ giáo dục Việt Nam.
            </span>
            <span>
              Chính sách trên là bản dự thảo; thông tin chủ thể kinh doanh &amp; kênh hỗ trợ chính thức sẽ được cập nhật khi mở bán.
            </span>
          </div>
        </div>
      </footer>

      <PolicyCenterModal
        isOpen={policyModal.open}
        initialPolicyId={policyModal.id}
        onClose={() => setPolicyModal((prev) => ({ ...prev, open: false }))}
      />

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
