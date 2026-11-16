import React from 'react';
import { Edit3, BarChart2, FileCheck2, ArrowRight, Sparkles, UserCheck, LogIn } from 'lucide-react';
import type { NavTab } from '../types';
import { useAuth } from '../context/AuthContext';

interface HomeViewProps {
  onSelectTab: (tab: NavTab) => void;
  onOpenAuth?: () => void;
}

export const HomeView: React.FC<HomeViewProps> = ({ onSelectTab, onOpenAuth }) => {
  const { user, profile } = useAuth();

  return (
    <div className="mx-auto max-w-5xl py-6 sm:py-10 md:py-12 space-y-6 sm:space-y-8 px-1 sm:px-4">
      {/* Logo & Tool Title */}
      <div className="text-center flex flex-col items-center space-y-2 px-2">
        <img
          src="/branding/eduflow-logo.png"
          alt="EduFlow – Phần mềm hỗ trợ giáo viên"
          className="h-11 sm:h-13 md:h-15 w-auto max-w-[80vw] sm:max-w-xs object-contain max-h-[60px] mx-auto"
        />
        <h1 className="text-xs sm:text-sm font-medium text-textSecondary tracking-tight max-w-md mx-auto">
          Nền tảng hỗ trợ giáo viên: Nhập điểm, Ra đề chuẩn GDPT và Phân tích kết quả học tập
        </h1>

        {user ? (
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary-light border border-primary/20 text-primary text-xs font-semibold mt-2 animate-in fade-in">
            <UserCheck className="h-3.5 w-3.5" />
            <span>Xin chào Thầy/Cô {profile?.full_name || user.email}</span>
          </div>
        ) : (
          onOpenAuth && (
            <button
              type="button"
              onClick={onOpenAuth}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-100 hover:bg-slate-200 border border-slate-200 text-textSecondary hover:text-textPrimary text-xs font-medium mt-2 transition active:scale-95"
            >
              <LogIn className="h-3 w-3 text-primary" />
              <span>Đăng nhập giáo viên để quản lý hồ sơ & lưu trữ</span>
            </button>
          )
        )}
      </div>

      {/* Three Main Action Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5 max-w-4xl mx-auto w-full">
        {/* Card 1: Nhập điểm nhanh */}
        <div className="flex flex-col items-center justify-between rounded-2xl border border-border bg-surface p-4 sm:p-5 shadow-xs hover:border-primary/40 hover:shadow-sm transition text-center space-y-4">
          <div className="flex flex-col items-center gap-2.5">
            <div className="flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-xl bg-primary-light text-primary border border-primary/10">
              <Edit3 className="h-5 w-5 sm:h-6 sm:w-6" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-textPrimary">Nhập điểm nhanh</h2>
              <p className="text-[11px] text-textSecondary mt-1">
                Bàn phím, giọng nói thông minh và quét ảnh bài kiểm tra
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onSelectTab('grading')}
            className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-semibold text-white shadow-xs hover:bg-primary-hover active:scale-95 transition"
          >
            <span>Bắt đầu nhập điểm</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Card 2: Ra đề & Chấm bài (Mới) */}
        <div className="flex flex-col items-center justify-between rounded-2xl border border-primary/30 bg-surface p-4 sm:p-5 shadow-xs hover:border-primary hover:shadow-sm transition text-center space-y-4 relative overflow-hidden">
          <div className="absolute top-2.5 right-2.5">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-primary text-white">
              <Sparkles className="h-2.5 w-2.5" /> Mới
            </span>
          </div>

          <div className="flex flex-col items-center gap-2.5">
            <div className="flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-100">
              <FileCheck2 className="h-5 w-5 sm:h-6 sm:w-6" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-textPrimary">Ra đề & Chấm bài</h2>
              <p className="text-[11px] text-textSecondary mt-1">
                Tạo đề bám sát giáo án GDPT, duyệt đề, quét ảnh chấm bài và ghép điểm
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onSelectTab('exam_grading')}
            className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-semibold text-white shadow-xs hover:bg-primary-hover active:scale-95 transition"
          >
            <span>Vào phân hệ ra đề & chấm</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Card 3: Tổng hợp & Phân tích */}
        <div className="flex flex-col items-center justify-between rounded-2xl border border-border bg-surface p-4 sm:p-5 shadow-xs hover:border-primary/40 hover:shadow-sm transition text-center space-y-4">
          <div className="flex flex-col items-center gap-2.5">
            <div className="flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-100">
              <BarChart2 className="h-5 w-5 sm:h-6 sm:w-6" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-textPrimary">Tổng hợp & Phân tích</h2>
              <p className="text-[11px] text-textSecondary mt-1">
                Xử lý nhiều bảng điểm Excel/PDF, thống kê phổ điểm và xếp loại học tập
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onSelectTab('analytics')}
            className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-semibold text-white shadow-xs hover:bg-primary-hover active:scale-95 transition"
          >
            <span>Bắt đầu phân tích</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
