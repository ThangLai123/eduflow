import React from 'react';
import { Edit3, BarChart2, FileCheck2, LogIn } from 'lucide-react';
import type { NavTab } from '../types';
import { useAuth } from '../context/AuthContext';

interface HeaderProps {
  currentTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onOpenAuth: () => void;
  onOpenProfile: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  currentTab,
  onSelectTab,
  onOpenAuth,
  onOpenProfile,
}) => {
  const { user, profile } = useAuth();

  return (
    <header className="sticky top-0 z-30 h-14 sm:h-15 md:h-16 w-full border-b border-border bg-surface/95 px-2.5 sm:px-4 md:px-6 backdrop-blur-md">
      <div className="mx-auto flex h-full max-w-7xl items-center justify-between gap-2">
        {/* Logo EduFlow: Bấm để trở về trang chủ */}
        <div 
          onClick={() => onSelectTab('home')}
          className="flex cursor-pointer items-center select-none shrink-0 py-1"
          title="Trang chủ EduFlow"
        >
          {/* Màn hình cực nhỏ (< 360px): Biểu tượng EduFlow */}
          <img
            src="/branding/eduflow-icon.png"
            alt="EduFlow"
            className="h-7 w-7 max-h-7 max-w-7 object-contain block min-[360px]:hidden shrink-0"
          />
          {/* Màn hình từ 360px trở lên (Mobile chuẩn, Tablet & Desktop): Logo ngang đầy đủ EduFlow */}
          <img
            src="/branding/eduflow-logo.png"
            alt="EduFlow – Phần mềm hỗ trợ giáo viên"
            className="hidden min-[360px]:block h-7 sm:h-8 md:h-10 w-auto max-h-7 sm:max-h-8 md:max-h-10 max-w-[120px] min-[400px]:max-w-[145px] sm:max-w-[185px] md:max-w-[210px] object-contain shrink-0"
          />
        </div>

        {/* 3 Main Navigation Tabs */}
        <nav className="flex items-center gap-1 sm:gap-1.5 shrink-0 overflow-x-auto no-scrollbar py-1">
          {/* 1. Nhập điểm nhanh */}
          <button
            type="button"
            onClick={() => onSelectTab('grading')}
            className={`flex h-8 sm:h-9 items-center gap-1 sm:gap-1.5 rounded-lg px-2 sm:px-3 text-xs sm:text-sm font-semibold transition active:scale-95 shrink-0 ${
              currentTab === 'grading'
                ? 'bg-primary-light text-primary shadow-2xs font-bold'
                : 'text-textSecondary hover:bg-slate-100 hover:text-textPrimary'
            }`}
          >
            <Edit3 className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
            <span className="hidden sm:inline">Nhập điểm nhanh</span>
            <span className="sm:hidden">Nhập điểm</span>
          </button>

          {/* 2. Ra đề & Chấm bài (Mới) */}
          <button
            type="button"
            onClick={() => onSelectTab('exam_grading')}
            className={`flex h-8 sm:h-9 items-center gap-1 sm:gap-1.5 rounded-lg px-2 sm:px-3 text-xs sm:text-sm font-semibold transition active:scale-95 shrink-0 ${
              currentTab === 'exam_grading'
                ? 'bg-primary-light text-primary shadow-2xs font-bold'
                : 'text-textSecondary hover:bg-slate-100 hover:text-textPrimary'
            }`}
          >
            <FileCheck2 className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
            <span className="hidden sm:inline">Ra đề & Chấm bài</span>
            <span className="sm:hidden">Ra đề</span>
          </button>

          {/* 3. Tổng hợp & Phân tích */}
          <button
            type="button"
            onClick={() => onSelectTab('analytics')}
            className={`flex h-8 sm:h-9 items-center gap-1 sm:gap-1.5 rounded-lg px-2 sm:px-3 text-xs sm:text-sm font-semibold transition active:scale-95 shrink-0 ${
              currentTab === 'analytics'
                ? 'bg-primary-light text-primary shadow-2xs font-bold'
                : 'text-textSecondary hover:bg-slate-100 hover:text-textPrimary'
            }`}
          >
            <BarChart2 className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
            <span className="hidden sm:inline">Tổng hợp & Phân tích</span>
            <span className="sm:hidden">Tổng hợp</span>
          </button>
        </nav>

        {/* Khu vực Tài khoản Giáo viên */}
        <div className="flex items-center gap-1.5 shrink-0">
          {user ? (
            <button
              type="button"
              onClick={onOpenProfile}
              className="flex items-center gap-2 h-8 sm:h-9 pl-2 pr-2.5 rounded-full border border-border bg-surface hover:bg-slate-50 transition active:scale-95"
              title="Xem hồ sơ giáo viên"
            >
              <div className="h-6 w-6 rounded-full bg-primary text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                {profile?.full_name?.charAt(0)?.toUpperCase() || user.email?.charAt(0)?.toUpperCase() || 'G'}
              </div>
              <span className="text-xs font-semibold text-textPrimary hidden md:inline max-w-[120px] truncate">
                {profile?.full_name || user.email?.split('@')[0]}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="flex items-center gap-1.5 h-8 sm:h-9 px-2.5 sm:px-3 rounded-lg border border-primary/30 bg-primary-light text-primary hover:bg-primary hover:text-white transition font-semibold text-xs active:scale-95"
            >
              <LogIn className="h-3.5 w-3.5 shrink-0" />
              <span>Đăng nhập</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
