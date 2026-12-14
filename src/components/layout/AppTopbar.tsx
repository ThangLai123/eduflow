import React, { useState } from 'react';
import { 
  Menu, 
  Search, 
  Bell, 
  LogIn, 
  Sparkles, 
  ExternalLink,
  X,
  LogOut
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import type { NavTab } from '../../types';

import { getEducationLevelShortLabel } from '../../utils/educationLevelHelper';

interface AppTopbarProps {
  currentTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onOpenMobileMenu: () => void;
  onOpenAuth: () => void;
  onOpenProfile: () => void;
}

export const AppTopbar: React.FC<AppTopbarProps> = ({
  currentTab,
  onSelectTab,
  onOpenMobileMenu,
  onOpenAuth,
  onOpenProfile,
}) => {
  const { user, profile, signOut } = useAuth();
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [isSearchFocused, setIsSearchFocused] = useState<boolean>(false);
  const [showNotifications, setShowNotifications] = useState<boolean>(false);

  // Ánh xạ tên trang ngắn gọn theo chuẩn hệ thống
  const tabTitles: Record<NavTab, string> = {
    overview: 'Tổng quan',
    home: 'Tổng quan',
    grading: 'Nhập điểm & Quản lý lớp',
    classes_students: 'Nhập điểm & Quản lý lớp',
    analytics: 'Tổng hợp & Phân tích',
    exam_grading: 'Ra đề & Ngân hàng',
    exam_practice: 'Ra đề & Ngân hàng',
    ai_exam_creator: 'Ra đề & Ngân hàng',
    question_bank: 'Ra đề & Ngân hàng',
    saved_exams: 'Ra đề & Ngân hàng',
    paper_grading: 'Ra đề & Ngân hàng',
    lesson_plans: 'Soạn giáo án AI',
    lecture_assistant: 'Trợ lý thuyết giảng AI',
    quick_questions: 'Trợ lý hỏi đáp nhanh',
    pricing: 'Gói dịch vụ & Bảng giá',
    my_group: 'Nhóm của tôi',
    offers: 'Ưu đãi & Giới thiệu',
    help: 'Hướng dẫn sử dụng',
    settings: 'Cài đặt',
    feedback: 'Góp ý & Phản hồi',
  };

  const currentTitle = tabTitles[currentTab] || tabTitles.overview;

  // Danh sách gợi ý tìm kiếm nhanh
  const searchableModules: Array<{ tab: NavTab; label: string; keywords: string }> = [
    { tab: 'overview', label: 'Tổng quan', keywords: 'dashboard trang chu tong quan' },
    { tab: 'grading', label: 'Nhập điểm & Quản lý lớp', keywords: 'nhap diem nhanh lop hoc quan ly lop hoc sinh so diem ban phim giong noi ocr' },
    { tab: 'analytics', label: 'Tổng hợp & Phân tích', keywords: 'tong hop phan tich pho diem hoc luc xuat excel bao cao thong tu 22 lop hoc' },
    { tab: 'exam_grading', label: 'Ra đề & Ngân hàng', keywords: 'ra de ngan hang kho de luyen de tuyen sinh 10 thpt ma tran' },
    { tab: 'lesson_plans', label: 'Soạn giáo án AI', keywords: 'soan giao an ke hoach bai day 5512 2345 ai theo tiet basic' },
    { tab: 'lecture_assistant', label: 'Trợ lý thuyết giảng AI', keywords: 'thuyet giang bai giang loi giang plus kich ban giang day' },
    { tab: 'quick_questions', label: 'Trợ lý hỏi đáp nhanh', keywords: 'hoi dap nhanh cau hoi khoi dong kiem tra bai cu cung co trinh chieu plus' },
    { tab: 'pricing', label: 'Gói dịch vụ & Bảng giá', keywords: 'goi dich vu bang gia free basic plus nang cap thanh toan' },
    { tab: 'settings', label: 'Cài đặt', keywords: 'cai dat cau hinh tai khoan mon hoc' },
    { tab: 'feedback', label: 'Góp ý & Phản hồi', keywords: 'gop y phan hoi bao loi de xuat tinh nang' },
  ];

  const searchResults = searchQuery.trim()
    ? searchableModules.filter(m => 
        m.label.toLowerCase().includes(searchQuery.toLowerCase()) || 
        m.keywords.toLowerCase().includes(searchQuery.toLowerCase())
      )
    : [];

  return (
    <header className="ef-app-chrome hidden md:flex sticky top-0 z-30 min-h-[52px] sm:min-h-[54px] w-full border-b border-border bg-surface/95 px-3 sm:px-4 pt-[env(safe-area-inset-top,0px)] pr-[calc(env(safe-area-inset-right,0px)+0.75rem)] backdrop-blur-md items-center justify-between gap-2.5 shrink-0">
      {/* Khối bên trái: Nút Hamburger trên mobile & Breadcrumbs */}
      <div className="flex items-center gap-2 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg border border-border text-textSecondary hover:text-textPrimary hover:bg-slate-100 transition active:scale-95"
          title="Mở menu điều hướng"
          aria-label="Mở menu điều hướng"
        >
          <Menu className="h-4 w-4" />
        </button>

        <div className="flex items-center gap-1.5 min-w-0">
          <span 
            onClick={() => onSelectTab('overview')}
            className="text-xs font-semibold text-textSecondary hover:text-primary cursor-pointer transition hidden md:inline"
          >
            EduFlow
          </span>
          <span className="text-slate-300 hidden md:inline">/</span>
          <h1 className="text-[13px] sm:text-sm font-bold text-textPrimary tracking-tight truncate">
            {currentTitle}
          </h1>
        </div>
      </div>

      {/* Khối trung tâm / bên phải: Tìm kiếm & Tài khoản */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        {/* Ô tìm kiếm nhanh với dropdown gợi ý */}
        <div className="relative hidden md:block w-44 lg:w-56">
          <div className="relative flex items-center">
            <Search className="absolute left-2.5 h-3.5 w-3.5 text-textSecondary pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onFocus={() => setIsSearchFocused(true)}
              onBlur={() => setTimeout(() => setIsSearchFocused(false), 200)}
              placeholder="Tìm nhanh phân hệ..."
              className="w-full h-8 rounded-lg border border-border bg-slate-50/70 pl-8 pr-3 text-xs text-textPrimary placeholder:text-textSecondary/70 focus:border-primary focus:bg-white focus:outline-none transition"
            />
            {searchQuery && (
              <button 
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 text-textSecondary hover:text-textPrimary"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          {/* Dropdown kết quả tìm kiếm */}
          {isSearchFocused && searchResults.length > 0 && (
            <div className="absolute top-full left-0 right-0 mt-1 rounded-lg border border-border bg-surface p-1 shadow-lg z-50 animate-in fade-in space-y-0.5">
              {searchResults.map((res) => (
                <button
                  key={res.tab}
                  type="button"
                  onMouseDown={() => {
                    onSelectTab(res.tab);
                    setSearchQuery('');
                  }}
                  className="w-full px-2.5 py-1.5 text-left rounded-md text-xs font-medium text-textPrimary hover:bg-primary-light hover:text-primary transition flex items-center justify-between"
                >
                  <span className="truncate">{res.label}</span>
                  <ExternalLink className="h-3 w-3 shrink-0 opacity-60" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Chuông thông báo */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setShowNotifications(!showNotifications)}
            className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-8 sm:w-8 p-1.5 rounded-lg border border-border text-textSecondary hover:text-textPrimary hover:bg-slate-50 transition relative active:scale-95 flex items-center justify-center"
            title="Thông báo hệ thống"
            aria-label="Thông báo hệ thống"
          >
            <Bell className="h-4 w-4" />
            <span className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-primary" />
          </button>

          {showNotifications && (
            <div className="absolute right-0 mt-1.5 w-[calc(100vw-24px)] max-w-xs sm:w-72 rounded-xl border border-border bg-surface p-3 shadow-lg z-50 animate-in fade-in space-y-2">
              <div className="flex items-center justify-between border-b border-border pb-1.5">
                <span className="text-xs font-bold text-textPrimary">Thông báo EduFlow</span>
                <span className="text-[10px] text-primary font-semibold">Mới nhất</span>
              </div>
              <div className="space-y-1.5 text-xs">
                <div className="p-2 rounded-lg bg-slate-50 border border-slate-100 space-y-0.5">
                  <div className="font-semibold text-textPrimary text-[11px] flex items-center gap-1">
                    <Sparkles className="h-3 w-3 text-primary" />
                    <span>Nâng cấp Ngân hàng câu hỏi riêng</span>
                  </div>
                  <p className="text-[11px] text-textSecondary">
                    Hỗ trợ import câu hỏi trực tiếp từ Word, Excel và PDF, đối soát chống trùng lặp.
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Khối Tài khoản giáo viên */}
        {user ? (
          <div className="flex items-center gap-1.5">
            {profile?.education_level && (
              <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-primary/10 text-primary border border-primary/20">
                {getEducationLevelShortLabel(profile.education_level)}
              </span>
            )}

            <button
              type="button"
              onClick={onOpenProfile}
              className="flex items-center gap-1.5 min-h-[44px] sm:min-h-0 sm:h-8 pl-1.5 pr-2.5 rounded-full border border-border bg-surface hover:bg-slate-50 transition active:scale-95"
              title="Xem hồ sơ giáo viên"
              aria-label="Xem hồ sơ giáo viên"
            >
              <div className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-white text-[11px] font-bold">
                {profile?.full_name ? profile.full_name.charAt(0).toUpperCase() : user.email?.charAt(0).toUpperCase() || 'G'}
              </div>
              <span className="text-xs font-semibold text-textPrimary max-w-[80px] xs:max-w-[100px] sm:max-w-[120px] truncate">
                {profile?.full_name || user.email?.split('@')[0]}
              </span>
            </button>

            <button
              type="button"
              onClick={() => signOut()}
              className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-8 sm:w-8 p-1.5 rounded-lg border border-border text-textSecondary hover:text-rose-600 hover:bg-rose-50 transition active:scale-95 flex items-center justify-center"
              title="Đăng xuất khỏi hệ thống"
              aria-label="Đăng xuất khỏi hệ thống"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onOpenAuth}
            className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-0 sm:h-8 px-3 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-semibold shadow-2xs transition active:scale-95"
          >
            <LogIn className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Đăng nhập</span>
          </button>
        )}
      </div>
    </header>
  );
};
