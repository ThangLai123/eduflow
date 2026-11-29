import React, { useState, useEffect } from 'react';
import { X, User, Building, BookOpen, Mail, LogOut, CheckCircle2, AlertCircle, Shield, GraduationCap, KeyRound } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type { EducationLevel } from '../types';
import { EDUCATION_LEVEL_OPTIONS, getEducationLevelShortLabel } from '../utils/educationLevelHelper';
import { getSubjectsForEducationLevel, isValidSubjectForLevel } from '../utils/subjectHelper';

interface ProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const ProfileModal: React.FC<ProfileModalProps> = ({ isOpen, onClose }) => {
  const { user, profile, updateProfile, changePassword, signOut } = useAuth();

  const [fullName, setFullName] = useState(profile?.full_name || '');
  const [schoolName, setSchoolName] = useState(profile?.school_name || '');
  const [subject, setSubject] = useState(profile?.subject || '');
  const [educationLevel, setEducationLevel] = useState<EducationLevel | ''>(profile?.education_level || '');
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [changingPwd, setChangingPwd] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (profile) {
      setFullName(profile.full_name || '');
      setSchoolName(profile.school_name || '');
      setSubject(profile.subject || '');
      setEducationLevel(profile.education_level || '');
    }
  }, [profile]);

  if (!isOpen || !user) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSuccessMessage(null);
    setErrorMessage(null);

    if (!fullName.trim()) {
      setErrorMessage('Họ và tên không được để trống.');
      return;
    }

    if (educationLevel === 'lower_secondary' || educationLevel === 'upper_secondary') {
      if (!subject.trim()) {
        setErrorMessage('Vui lòng chọn môn giảng dạy chính của Thầy/Cô.');
        return;
      }
    }

    setIsLoading(true);
    const finalSubject = educationLevel === 'primary' ? '' : subject.trim();
    const res = await updateProfile({
      full_name: fullName.trim(),
      school_name: schoolName.trim(),
      subject: finalSubject,
      education_level: (educationLevel as EducationLevel) || null,
    });
    setIsLoading(false);

    if (res.success) {
      setSuccessMessage('Đã cập nhật thông tin hồ sơ thành công!');
      setTimeout(() => setSuccessMessage(null), 2500);
    } else {
      setErrorMessage(res.error || 'Cập nhật thất bại.');
    }
  };

  const handleChangePassword = async () => {
    setErrorMessage(null);
    setSuccessMessage(null);
    if (newPassword.length < 6) {
      setErrorMessage('Mật khẩu mới cần có tối thiểu 6 ký tự.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setErrorMessage('Xác nhận mật khẩu mới không trùng khớp.');
      return;
    }
    setChangingPwd(true);
    const res = await changePassword(newPassword);
    setChangingPwd(false);
    if (res.success) {
      setNewPassword('');
      setConfirmNewPassword('');
      setShowChangePassword(false);
      setSuccessMessage('Đã đổi mật khẩu tài khoản thành công.');
    } else {
      setErrorMessage(res.error || 'Không thể đổi mật khẩu lúc này.');
    }
  };

  const handleLogout = async () => {
    await signOut();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/50 backdrop-blur-xs transition-opacity animate-in fade-in duration-200">
      <div 
        className="relative w-full max-w-md rounded-2xl bg-surface border border-border shadow-xl p-5 sm:p-6 text-textPrimary overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Nút đóng */}
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 rounded-lg p-1.5 text-textSecondary hover:bg-slate-100 hover:text-textPrimary transition"
          aria-label="Đóng"
        >
          <X className="h-5 w-5" />
        </button>

        {/* Tiêu đề & Avatar đại diện */}
        <div className="flex items-center gap-3.5 mb-5 pb-4 border-b border-border">
          <div className="h-12 w-12 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center text-primary font-bold text-lg shrink-0">
            {profile?.full_name?.charAt(0)?.toUpperCase() || user.email?.charAt(0)?.toUpperCase() || 'G'}
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-bold text-textPrimary truncate">
              {profile?.full_name || 'Giáo viên EduFlow'}
            </h2>
            <p className="text-xs text-textSecondary truncate">{user.email}</p>
          </div>
        </div>

        {/* Thông báo */}
        {errorMessage && (
          <div className="mb-3 rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-700 flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-red-500" />
            <span className="flex-1">{errorMessage}</span>
          </div>
        )}
        {successMessage && (
          <div className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-xs text-emerald-700 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
            <span className="flex-1">{successMessage}</span>
          </div>
        )}

        <form onSubmit={handleSave} className="space-y-3">
          {/* Email readonly */}
          <div>
            <label className="block text-xs font-semibold text-textSecondary mb-1">
              Email tài khoản
            </label>
            <div className="relative">
              <Mail className="absolute left-3 top-2.5 h-4 w-4 text-textSecondary/70" />
              <input
                type="text"
                disabled
                value={user.email || ''}
                className="w-full h-9 rounded-lg border border-border bg-slate-50 pl-9 pr-3 text-xs text-textSecondary cursor-not-allowed"
              />
            </div>
          </div>

          {/* Họ tên */}
          <div>
            <label className="block text-xs font-semibold text-textSecondary mb-1">
              Họ và tên giáo viên <span className="text-red-500">*</span>
            </label>
            <div className="relative">
              <User className="absolute left-3 top-2.5 h-4 w-4 text-textSecondary" />
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Nhập họ và tên"
                className="w-full h-9 rounded-lg border border-border bg-surface pl-9 pr-3 text-xs text-textPrimary placeholder:text-textSecondary/50 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
          </div>

          {/* Trường công tác */}
          <div>
            <label className="block text-xs font-semibold text-textSecondary mb-1">
              Trường / Đơn vị công tác
            </label>
            <div className="relative">
              <Building className="absolute left-3 top-2.5 h-4 w-4 text-textSecondary" />
              <input
                type="text"
                value={schoolName}
                onChange={(e) => setSchoolName(e.target.value)}
                placeholder="Ví dụ: THCS Nguyễn Trãi"
                className="w-full h-9 rounded-lg border border-border bg-surface pl-9 pr-3 text-xs text-textPrimary placeholder:text-textSecondary/50 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
          </div>

          {/* Cấp học đang giảng dạy */}
          <div>
            <label className="block text-xs font-semibold text-textSecondary mb-1.5 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <GraduationCap className="h-3.5 w-3.5 text-primary" />
                <span>Cấp học đang giảng dạy</span>
              </span>
              <span className="text-[10px] text-textSecondary">
                (Tiểu học, THCS hoặc THPT)
              </span>
            </label>
            <div className="grid grid-cols-3 gap-2">
              {EDUCATION_LEVEL_OPTIONS.map((opt) => {
                const isSelected = educationLevel === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      setEducationLevel(opt.value);
                      if (opt.value === 'primary') {
                        setSubject('');
                      } else if (!isValidSubjectForLevel(subject, opt.value)) {
                        setSubject('');
                      }
                    }}
                    className={`p-2 rounded-lg border text-left transition flex flex-col justify-between ${
                      isSelected
                        ? 'border-primary bg-primary/5 ring-1 ring-primary'
                        : 'border-border bg-slate-50 hover:bg-slate-100'
                    }`}
                  >
                    <div className="flex items-center justify-between w-full mb-0.5">
                      <span className={`text-[11px] font-bold ${isSelected ? 'text-primary' : 'text-textPrimary'}`}>
                        {opt.label.split(':')[0]}
                      </span>
                      <span
                        className={`h-2.5 w-2.5 rounded-full border flex items-center justify-center ${
                          isSelected ? 'border-primary bg-primary' : 'border-slate-300'
                        }`}
                      >
                        {isSelected && <span className="h-1 w-1 rounded-full bg-white" />}
                      </span>
                    </div>
                    <span className="text-[10px] text-textSecondary leading-tight">
                      {opt.gradeRangeBadge}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="mt-1 text-[10px] text-textSecondary">
              * Thay đổi cấp học không làm mất lớp học, điểm số hay đề thi đã tạo.
            </p>
          </div>

          {/* Môn giảng dạy thích ứng theo cấp học */}
          {(educationLevel === 'lower_secondary' || educationLevel === 'upper_secondary') && (
            <div>
              <label className="block text-xs font-semibold text-textSecondary mb-1">
                Môn học giảng dạy chính <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <BookOpen className="absolute left-3 top-2.5 h-4 w-4 text-textSecondary pointer-events-none" />
                <select
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="w-full h-9 rounded-lg border border-border bg-surface pl-9 pr-3 text-xs text-textPrimary focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                >
                  <option value="">-- Chọn môn giảng dạy ({getEducationLevelShortLabel(educationLevel)}) --</option>
                  {getSubjectsForEducationLevel(educationLevel).map((s) => (
                    <option key={s.id} value={s.name}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {educationLevel === 'primary' && (
            <div className="p-2.5 rounded-lg border border-emerald-200 bg-emerald-50/70 text-[11px] text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              <span>Giáo viên Tiểu học có quyền xem toàn bộ các môn học Lớp 1–5 (không giới hạn môn).</span>
            </div>
          )}

          {/* Đổi mật khẩu gọn trong hồ sơ */}
          {user.id !== 'demo-teacher-001' && (
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 space-y-2">
              <button
                type="button"
                onClick={() => setShowChangePassword((prev) => !prev)}
                className="w-full flex items-center justify-between text-xs font-semibold text-textPrimary cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5">
                  <KeyRound className="h-3.5 w-3.5 text-primary" />
                  <span>Đổi mật khẩu đăng nhập</span>
                </span>
                <span className="text-[11px] text-primary">
                  {showChangePassword ? 'Thu gọn' : 'Mở'}
                </span>
              </button>
              {showChangePassword && (
                <div className="space-y-2 pt-1">
                  <input
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Mật khẩu mới (tối thiểu 6 ký tự)"
                    className="w-full h-8 rounded-lg border border-border bg-white px-2.5 text-xs"
                  />
                  <input
                    type="password"
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    placeholder="Nhập lại mật khẩu mới"
                    className="w-full h-8 rounded-lg border border-border bg-white px-2.5 text-xs"
                  />
                  <button
                    type="button"
                    disabled={changingPwd}
                    onClick={() => void handleChangePassword()}
                    className="h-8 px-3 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    {changingPwd ? 'Đang cập nhật...' : 'Xác nhận đổi mật khẩu'}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Mã định danh giáo viên (ID RLS) */}
          <div className="rounded-lg bg-slate-50 border border-slate-200/80 p-2.5 text-[11px] text-textSecondary flex items-center justify-between">
            <span className="flex items-center gap-1.5 font-medium">
              <Shield className="h-3.5 w-3.5 text-primary" /> Mã định danh (ID RLS):
            </span>
            <span className="font-mono text-[10px] text-slate-600 truncate max-w-[170px]" title={user.id}>
              {user.id}
            </span>
          </div>

          <div className="pt-2 flex items-center gap-2">
            <button
              type="submit"
              disabled={isLoading}
              className="flex-1 h-9 rounded-lg bg-primary hover:bg-primary-hover active:scale-98 text-white font-semibold text-xs shadow-xs transition flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {isLoading ? 'Đang lưu...' : 'Lưu thay đổi'}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="h-9 px-3.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-600 font-semibold text-xs transition flex items-center gap-1.5 active:scale-98"
              title="Đăng xuất khỏi tài khoản"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Đăng xuất</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
