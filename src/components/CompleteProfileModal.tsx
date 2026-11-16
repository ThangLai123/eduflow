import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { GraduationCap, CheckCircle2, AlertCircle, LogOut, ArrowRight, BookOpen } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { EDUCATION_LEVEL_OPTIONS, getEducationLevelShortLabel } from '../utils/educationLevelHelper';
import { getSubjectsForEducationLevel, isValidSubjectForLevel } from '../utils/subjectHelper';
import type { EducationLevel } from '../types';

interface CompleteProfileModalProps {
  isOpen: boolean;
}

export const CompleteProfileModal: React.FC<CompleteProfileModalProps> = ({ isOpen }) => {
  const { user, profile, updateProfile, signOut } = useAuth();
  const [selectedLevel, setSelectedLevel] = useState<EducationLevel>(profile?.education_level || 'lower_secondary');
  const [selectedSubject, setSelectedSubject] = useState<string>(profile?.subject || '');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isComplete = Boolean(
    profile?.education_level === 'primary' ||
    ((profile?.education_level === 'lower_secondary' || profile?.education_level === 'upper_secondary') && profile?.subject?.trim())
  );

  if (!isOpen || !user || !profile || isComplete) {
    return null;
  }

  const handleLevelChange = (lvl: EducationLevel) => {
    setSelectedLevel(lvl);
    if (lvl === 'primary') {
      setSelectedSubject('');
    } else if (!isValidSubjectForLevel(selectedSubject, lvl)) {
      setSelectedSubject('');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (selectedLevel === 'lower_secondary' || selectedLevel === 'upper_secondary') {
      if (!selectedSubject.trim()) {
        setErrorMessage('Vui lòng chọn môn giảng dạy chính của Thầy/Cô.');
        return;
      }
    }

    setIsLoading(true);
    const finalSubject = selectedLevel === 'primary' ? '' : selectedSubject.trim();
    const res = await updateProfile({
      education_level: selectedLevel,
      subject: finalSubject,
    });
    setIsLoading(false);

    if (!res.success) {
      setErrorMessage(res.error || 'Không thể lưu hồ sơ. Vui lòng thử lại.');
    }
  };

  const handleSignOut = async () => {
    await signOut();
  };

  const modalContent = (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-4 md:p-6 bg-slate-900/30 backdrop-blur-[2px] animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
    >
      <div
        className="w-full max-w-md sm:max-w-lg rounded-2xl bg-surface border border-border shadow-2xl p-5 sm:p-6 text-textPrimary overflow-hidden animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start gap-3.5 mb-5 pb-4 border-b border-border">
          <div className="h-11 w-11 rounded-2xl bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-700 shrink-0">
            <GraduationCap className="h-6 w-6" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold bg-teal-50 text-teal-700 border border-teal-200 mb-1">
              <span>Nâng cấp tính năng B1.2</span>
            </div>
            <h2 className="text-base sm:text-lg font-bold text-textPrimary leading-snug">
              Hoàn thiện hồ sơ giáo viên
            </h2>
            <p className="text-xs text-textSecondary mt-0.5">
              Chào mừng <strong>{profile.full_name || user.email}</strong>! Vui lòng chọn cấp học Thầy/Cô đang giảng dạy để EduFlow tối ưu hóa đề thi và sổ điểm.
            </p>
          </div>
        </div>

        {/* Error notification */}
        {errorMessage && (
          <div className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700 flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-red-500" />
            <span className="flex-1">{errorMessage}</span>
          </div>
        )}

        <form onSubmit={handleSave} className="space-y-4">
          <div className="space-y-2">
            <label className="block text-xs font-bold text-textPrimary">
              Cấp học đang giảng dạy chính <span className="text-red-500">*</span>
            </label>

            <div className="grid grid-cols-1 gap-2.5">
              {EDUCATION_LEVEL_OPTIONS.map((opt) => {
                const isSelected = selectedLevel === opt.code;
                return (
                  <label
                    key={opt.code}
                    className={`relative flex items-center justify-between p-3.5 rounded-xl border cursor-pointer transition select-none ${
                      isSelected
                        ? 'border-teal-500 bg-teal-50/70 shadow-xs ring-1 ring-teal-500/30'
                        : 'border-border bg-surface hover:bg-slate-50/80 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <input
                        type="radio"
                        name="education_level"
                        value={opt.code}
                        checked={isSelected}
                        onChange={() => handleLevelChange(opt.code)}
                        className="sr-only"
                      />
                      <div
                        className={`h-4 w-4 rounded-full border flex items-center justify-center transition shrink-0 ${
                          isSelected
                            ? 'border-teal-600 bg-teal-600'
                            : 'border-slate-300 bg-white'
                        }`}
                      >
                        {isSelected && <div className="h-1.5 w-1.5 rounded-full bg-white" />}
                      </div>

                      <div>
                        <div className="text-xs font-bold text-textPrimary flex items-center gap-2">
                          <span>{opt.label}</span>
                        </div>
                        <p className="text-[11px] text-textSecondary mt-0.5">
                          Khối lớp phụ trách: <span className="font-semibold text-teal-700">{opt.gradeRangeText}</span>
                        </p>
                      </div>
                    </div>

                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded-md border ${
                        isSelected
                          ? 'bg-teal-100 text-teal-800 border-teal-300'
                          : 'bg-slate-100 text-slate-600 border-slate-200'
                      }`}
                    >
                      {opt.shortLabel}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Chọn Môn giảng dạy cho THCS/THPT */}
          {(selectedLevel === 'lower_secondary' || selectedLevel === 'upper_secondary') && (
            <div className="space-y-1.5 animate-in fade-in">
              <label className="block text-xs font-bold text-textPrimary">
                Môn học giảng dạy chính <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <BookOpen className="absolute left-3 top-2.5 h-4 w-4 text-textSecondary pointer-events-none" />
                <select
                  value={selectedSubject}
                  onChange={(e) => setSelectedSubject(e.target.value)}
                  className="w-full h-10 rounded-xl border border-border bg-surface pl-9 pr-3 text-xs text-textPrimary focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500"
                >
                  <option value="">-- Chọn môn giảng dạy ({getEducationLevelShortLabel(selectedLevel)}) --</option>
                  {getSubjectsForEducationLevel(selectedLevel).map((s) => (
                    <option key={s.id} value={s.name}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <p className="text-[10px] text-textSecondary">
                * Giáo viên THCS/THPT phụ trách theo môn. Hệ thống sẽ tối ưu hóa ngân hàng đề và câu hỏi đúng môn của Thầy/Cô.
              </p>
            </div>
          )}

          {selectedLevel === 'primary' && (
            <div className="p-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 text-[11px] text-emerald-800 flex items-center gap-2 animate-in fade-in">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              <span>Giáo viên Tiểu học có toàn quyền truy cập tất cả các môn học Lớp 1–5.</span>
            </div>
          )}

          <div className="p-3 rounded-xl border border-teal-200 bg-teal-50/50 text-[11px] text-teal-900 flex items-start gap-2">
            <CheckCircle2 className="h-4 w-4 text-teal-600 shrink-0 mt-0.5" />
            <div>
              <strong>Bảo toàn dữ liệu:</strong> Lớp học, danh sách học sinh và điểm số đã tạo của Thầy/Cô được giữ nguyên vẹn. Thầy/Cô có thể đổi lại cấp học bất cứ lúc nào trong phần Cài đặt.
            </div>
          </div>

          <div className="pt-2 flex items-center justify-between gap-2 border-t border-border">
            <button
              type="button"
              onClick={handleSignOut}
              className="px-3 py-2 rounded-xl border border-border hover:bg-slate-100 text-textSecondary text-xs font-semibold transition flex items-center gap-1.5"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Đăng xuất</span>
            </button>

            <button
              type="submit"
              disabled={isLoading}
              className="px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 active:scale-98 text-white text-xs font-bold shadow-xs transition flex items-center gap-2 disabled:opacity-50"
            >
              {isLoading ? (
                <>
                  <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                  <span>Đang lưu...</span>
                </>
              ) : (
                <>
                  <span>Lưu cấp học & Vào EduFlow</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(modalContent, document.body)
    : null;
};
