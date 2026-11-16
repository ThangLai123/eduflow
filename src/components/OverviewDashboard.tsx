import React, { useState, useEffect } from 'react';
import { 
  Edit3, 
  FileCheck2, 
  BarChart2, 
  ArrowRight, 
  ChevronRight,
  Users,
  GraduationCap,
  BookOpen
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type { NavTab, ClassItem, PracticeExamItem, GeneratedExam } from '../types';
import { getStoredClasses, fetchTeacherClasses } from '../services/classStorageService';
import { getPracticeExams } from '../services/examPracticeService';
import { getSavedExamsFromStorage } from '../services/examStorageService';
import { getEducationLevelLabel } from '../utils/educationLevelHelper';

interface OverviewDashboardProps {
  onSelectTab: (tab: NavTab) => void;
  onOpenAuth?: () => void;
}

export const OverviewDashboard: React.FC<OverviewDashboardProps> = ({ 
  onSelectTab,
  onOpenAuth 
}) => {
  const { user, profile } = useAuth();

  // Dữ liệu thống kê thực tế từ kho lưu trữ
  const [classesList, setClassesList] = useState<ClassItem[]>([]);
  const [practiceExamsList, setPracticeExamsList] = useState<PracticeExamItem[]>([]);
  const [savedExamsList, setSavedExamsList] = useState<GeneratedExam[]>([]);

  useEffect(() => {
    try {
      const cls = getStoredClasses(profile?.education_level);
      setClassesList(cls);
      const prExams = getPracticeExams(profile?.education_level);
      setPracticeExamsList(prExams);

      if (user) {
        fetchTeacherClasses(user, profile?.education_level).then((fetched) => {
          if (fetched && fetched.length > 0) {
            setClassesList(fetched);
          }
        }).catch(() => {});
      }

      getSavedExamsFromStorage(user).then((saved) => {
        setSavedExamsList(saved);
      }).catch(() => {});
    } catch (_err) {}
  }, [user, profile?.education_level]);

  const totalStudents = classesList.reduce((sum, c) => sum + (c.students?.length || 0), 0);

  return (
    <div className="mx-auto max-w-6xl pb-12 space-y-6 animate-in fade-in duration-150">
      {/* 1. Lời chào giáo viên ngắn gọn */}
      <div className="rounded-2xl border border-border bg-surface p-5 sm:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-base sm:text-xl font-bold text-textPrimary tracking-tight">
            Xin chào {profile?.full_name ? `Thầy/Cô ${profile.full_name}` : 'Thầy/Cô'}
          </h1>
          <div className="flex items-center gap-2.5 text-xs text-textSecondary flex-wrap">
            {profile?.school_name && (
              <span>Trường: <strong className="text-textPrimary">{profile.school_name}</strong></span>
            )}
            {profile?.school_name && <span>•</span>}
            <span>Cấp học: <strong className="text-textPrimary">{profile?.education_level ? getEducationLevelLabel(profile.education_level) : 'Chưa chọn'}</strong></span>
          </div>
        </div>

        {!user && onOpenAuth && (
          <button
            type="button"
            onClick={onOpenAuth}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-semibold shadow-xs transition active:scale-95"
          >
            <span>Đăng nhập giáo viên</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* 2. Thống kê số liệu thực tế */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div 
          onClick={() => onSelectTab('classes_students')}
          className="rounded-2xl border border-teal-200/80 bg-surface p-4 shadow-xs hover:border-teal-400 hover:shadow-sm transition cursor-pointer flex items-center justify-between group"
        >
          <div className="space-y-1">
            <span className="text-[11px] font-semibold text-textSecondary uppercase tracking-wider block">
              Lớp học đang quản lý
            </span>
            <div className="flex items-baseline gap-2">
              <span className="text-xl sm:text-2xl font-extrabold text-teal-800">
                {classesList.length}
              </span>
              <span className="text-xs text-textSecondary font-medium">
                lớp ({totalStudents} học sinh)
              </span>
            </div>
            <span className="text-[10px] text-teal-600 font-semibold group-hover:underline flex items-center gap-1">
              <span>Xem danh sách lớp & sổ điểm</span>
              <ChevronRight className="h-3 w-3" />
            </span>
          </div>
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-teal-50 text-teal-700 border border-teal-200 shrink-0">
            <Users className="h-5 w-5" />
          </span>
        </div>

        <div 
          onClick={() => onSelectTab('exam_practice')}
          className="rounded-2xl border border-blue-200/80 bg-surface p-4 shadow-xs hover:border-primary hover:shadow-sm transition cursor-pointer flex items-center justify-between group"
        >
          <div className="space-y-1">
            <span className="text-[11px] font-semibold text-textSecondary uppercase tracking-wider block">
              Kho đề thi có sẵn
            </span>
            <div className="flex items-baseline gap-2">
              <span className="text-xl sm:text-2xl font-extrabold text-blue-900">
                {practiceExamsList.length}
              </span>
              <span className="text-xs text-textSecondary font-medium">
                đề thi
              </span>
            </div>
            <span className="text-[10px] text-primary font-semibold group-hover:underline flex items-center gap-1">
              <span>Tìm đề & tải đề</span>
              <ChevronRight className="h-3 w-3" />
            </span>
          </div>
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-blue-50 text-primary border border-blue-200 shrink-0">
            <BookOpen className="h-5 w-5" />
          </span>
        </div>

        <div 
          onClick={() => onSelectTab('saved_exams')}
          className="rounded-2xl border border-purple-200/80 bg-surface p-4 shadow-xs hover:border-purple-400 hover:shadow-sm transition cursor-pointer flex items-center justify-between group"
        >
          <div className="space-y-1">
            <span className="text-[11px] font-semibold text-textSecondary uppercase tracking-wider block">
              Bộ đề cá nhân đã lưu
            </span>
            <div className="flex items-baseline gap-2">
              <span className="text-xl sm:text-2xl font-extrabold text-purple-900">
                {savedExamsList.length}
              </span>
              <span className="text-xs text-textSecondary font-medium">
                bộ đề
              </span>
            </div>
            <span className="text-[10px] text-purple-700 font-semibold group-hover:underline flex items-center gap-1">
              <span>Mở thư viện đề đã lưu</span>
              <ChevronRight className="h-3 w-3" />
            </span>
          </div>
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-purple-50 text-purple-700 border border-purple-200 shrink-0">
            <GraduationCap className="h-5 w-5" />
          </span>
        </div>
      </div>

      {/* 3. Thẻ các phân hệ chính */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Phân hệ 1 */}
        <div className="rounded-2xl border border-teal-200/90 bg-surface p-5 shadow-xs hover:border-teal-500 hover:shadow-sm transition flex flex-col justify-between space-y-4">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-50 text-teal-700 border border-teal-200 shrink-0">
              <Edit3 className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-sm font-bold text-textPrimary">
                Nhập điểm & Quản lý lớp
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onSelectTab('grading')}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold shadow-xs transition active:scale-98"
          >
            <span>Mở phân hệ</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Phân hệ 2 */}
        <div className="rounded-2xl border border-blue-200/90 bg-surface p-5 shadow-xs hover:border-blue-500 hover:shadow-sm transition flex flex-col justify-between space-y-4">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-primary border border-blue-200 shrink-0">
              <BarChart2 className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-sm font-bold text-textPrimary">
                Tổng hợp & Phân tích
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onSelectTab('analytics')}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-semibold shadow-xs transition active:scale-98"
          >
            <span>Mở phân hệ</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Phân hệ 3 */}
        <div className="rounded-2xl border border-purple-200/90 bg-surface p-5 shadow-xs hover:border-purple-500 hover:shadow-sm transition flex flex-col justify-between space-y-4">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-purple-50 text-purple-700 border border-purple-200 shrink-0">
              <FileCheck2 className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-sm font-bold text-textPrimary">
                Ra đề & Ngân hàng
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onSelectTab('exam_grading')}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-purple-700 hover:bg-purple-800 text-white text-xs font-semibold shadow-xs transition active:scale-98"
          >
            <span>Mở phân hệ</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
