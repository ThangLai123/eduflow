import React, { useState, useEffect } from 'react';
import { 
  Settings as SettingsIcon, 
  User, 
  Sliders, 
  ShieldCheck, 
  Save, 
  CheckCircle2,
  GraduationCap
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import type { EducationLevel, NavTab } from '../../types';
import { EDUCATION_LEVEL_OPTIONS, getEducationLevelShortLabel } from '../../utils/educationLevelHelper';
import { getSubjectsForEducationLevel, isValidSubjectForLevel } from '../../utils/subjectHelper';
import { MySubscriptionPanel } from '../MySubscriptionPanel';

interface SettingsViewProps {
  onNavigate?: (tab: NavTab) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({ onNavigate }) => {
  const { user, profile, updateProfile } = useAuth();
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const [defaultSubject, setDefaultSubject] = useState<string>(profile?.subject || '');
  const [educationLevel, setEducationLevel] = useState<EducationLevel | ''>(profile?.education_level || '');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [voiceSpeed, setVoiceSpeed] = useState<string>('1.0');
  const [roundingStep, setRoundingStep] = useState<string>('0.1');

  useEffect(() => {
    if (profile?.education_level) {
      setEducationLevel(profile.education_level);
    }
    if (profile?.subject !== undefined) {
      setDefaultSubject(profile.subject || '');
    }
  }, [profile?.education_level, profile?.subject]);

  const handleLevelChange = (lvl: EducationLevel | '') => {
    setEducationLevel(lvl);
    if (lvl === 'primary') {
      setDefaultSubject('');
    } else if (lvl && !isValidSubjectForLevel(defaultSubject, lvl)) {
      setDefaultSubject('');
    }
  };

  const handleSave = async () => {
    setErrorMessage(null);

    if (educationLevel === 'lower_secondary' || educationLevel === 'upper_secondary') {
      if (!defaultSubject.trim()) {
        setErrorMessage('Vui lòng chọn môn giảng dạy chính của Thầy/Cô.');
        return;
      }
    }

    const finalSubject = educationLevel === 'primary' ? '' : defaultSubject.trim();
    await updateProfile({
      education_level: (educationLevel as EducationLevel) || null,
      subject: finalSubject,
    });

    setSavedNotice('Đã lưu cấu hình làm việc, cấp học và môn giảng dạy thành công!');
    setTimeout(() => setSavedNotice(null), 3000);
  };

  return (
    <div className="mx-auto max-w-4xl pb-8 space-y-3.5 animate-in fade-in duration-150">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-border pb-2.5 gap-3">
        <div className="flex items-center gap-2">
          <SettingsIcon className="h-4 w-4 text-primary" />
          <h1 className="text-[17px] font-bold text-textPrimary tracking-tight">
            Cài đặt
          </h1>
        </div>

        <button
          type="button"
          onClick={handleSave}
          className="min-h-[44px] sm:min-h-0 sm:h-8 inline-flex items-center gap-1.5 px-3 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-semibold shadow-2xs transition active:scale-95 shrink-0 cursor-pointer"
        >
          <Save className="h-3.5 w-3.5" />
          <span>Lưu thay đổi</span>
        </button>
      </div>

      {errorMessage && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 flex items-center gap-2 animate-in fade-in">
          <span className="font-semibold">{errorMessage}</span>
        </div>
      )}

      {savedNotice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 flex items-center gap-2 animate-in fade-in">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
          <span>{savedNotice}</span>
        </div>
      )}

      {/* Khu vực Gói của tôi (kết nối trực tiếp Supabase RPC) */}
      <MySubscriptionPanel
        onViewPricing={onNavigate ? () => onNavigate('pricing') : undefined}
        onOpenSupport={onNavigate ? () => onNavigate('feedback') : undefined}
      />

      {/* Grid cài đặt */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        {/* Khối 1: Thông tin tài khoản & Trường học */}
        <div className="rounded-[10px] border border-border bg-surface p-3.5 sm:p-4 shadow-2xs space-y-3">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
            <User className="h-4 w-4 text-primary" />
            <h2 className="text-xs font-bold text-textPrimary">Hồ sơ giáo viên</h2>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <label className="block text-[11px] font-semibold text-textSecondary mb-1">
                Họ và tên giáo viên
              </label>
              <input
                type="text"
                readOnly
                value={profile?.full_name || user?.email || 'Thầy/Cô EduFlow'}
                className="w-full h-9 rounded-lg border border-border bg-slate-50 px-3 text-xs text-textPrimary cursor-not-allowed"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-textSecondary mb-1">
                Trường học / Đơn vị công tác
              </label>
              <input
                type="text"
                readOnly
                value={profile?.school_name || 'Trường THCS & THPT Chuẩn Quốc Gia'}
                className="w-full h-9 rounded-lg border border-border bg-slate-50 px-3 text-xs text-textPrimary cursor-not-allowed"
              />
            </div>

            {/* Cấp học đang giảng dạy */}
            <div>
              <label className="block text-[11px] font-semibold text-textSecondary mb-1 flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <GraduationCap className="h-3.5 w-3.5 text-primary" />
                  <span>Cấp học đang giảng dạy</span>
                </span>
                <span className="text-[10px] text-textSecondary">
                  (Chuẩn hóa dải khối lớp)
                </span>
              </label>
              <select
                value={educationLevel}
                onChange={(e) => handleLevelChange(e.target.value as EducationLevel | '')}
                className="w-full h-9 rounded-lg border border-border bg-surface px-2.5 text-xs text-textPrimary focus:border-primary focus:outline-none"
              >
                <option value="">-- Chưa chọn cấp học --</option>
                {EDUCATION_LEVEL_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label} ({opt.gradeRangeBadge})
                  </option>
                ))}
              </select>
              <p className="mt-1 text-[10px] text-textSecondary leading-normal">
                * Đổi cấp học sẽ cập nhật hồ sơ và không làm mất lớp học, điểm số hay đề thi hiện có.
              </p>
            </div>

            {/* Môn giảng dạy thích ứng theo cấp học */}
            {(educationLevel === 'lower_secondary' || educationLevel === 'upper_secondary') && (
              <div>
                <label className="block text-[11px] font-semibold text-textSecondary mb-1">
                  Môn giảng dạy chính <span className="text-red-500">*</span>
                </label>
                <select
                  value={defaultSubject}
                  onChange={(e) => setDefaultSubject(e.target.value)}
                  className="w-full h-9 rounded-lg border border-border bg-surface px-2.5 text-xs text-textPrimary focus:border-primary focus:outline-none"
                >
                  <option value="">-- Chọn môn giảng dạy ({getEducationLevelShortLabel(educationLevel)}) --</option>
                  {getSubjectsForEducationLevel(educationLevel).map((s) => (
                    <option key={s.id} value={s.name}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {educationLevel === 'primary' && (
              <div className="p-2.5 rounded-lg border border-emerald-200 bg-emerald-50/70 text-[11px] text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                <span>Giáo viên Tiểu học có toàn quyền truy cập tất cả các môn học Lớp 1–5.</span>
              </div>
            )}
          </div>
        </div>

        {/* Khối 2: Cấu hình quy chuẩn chấm điểm & Giọng nói */}
        <div className="rounded-[10px] border border-border bg-surface p-3.5 sm:p-4 shadow-2xs space-y-3">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
            <Sliders className="h-4 w-4 text-primary" />
            <h2 className="text-xs font-bold text-textPrimary">Quy chuẩn Điểm số & Giọng nói</h2>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <label className="block text-[11px] font-semibold text-textSecondary mb-1">
                Làm tròn điểm số (TT 22 & TT 58/BGDĐT)
              </label>
              <select
                value={roundingStep}
                onChange={(e) => setRoundingStep(e.target.value)}
                className="w-full h-9 rounded-lg border border-border bg-surface px-2.5 text-xs text-textPrimary focus:border-primary focus:outline-none"
              >
                <option value="0.1">Làm tròn 1 chữ số thập phân (VD: 8.4, 8.5) – Chuẩn Bộ</option>
                <option value="0.25">Làm tròn 0.25 (VD: 8.25, 8.5, 8.75)</option>
                <option value="0.5">Làm tròn 0.5 (VD: 8.0, 8.5, 9.0)</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-textSecondary mb-1">
                Tốc độ đọc phản hồi giọng nói AI
              </label>
              <select
                value={voiceSpeed}
                onChange={(e) => setVoiceSpeed(e.target.value)}
                className="w-full h-9 rounded-lg border border-border bg-surface px-2.5 text-xs text-textPrimary focus:border-primary focus:outline-none"
              >
                <option value="0.8">Chậm rãi (0.8x) – Phù hợp phòng học ồn</option>
                <option value="1.0">Bình thường (1.0x) – Tự nhiên</option>
                <option value="1.2">Nhanh (1.2x) – Tối ưu nhập điểm liên tục</option>
              </select>
            </div>

            <div className="pt-2">
              <div className="flex items-center justify-between p-3 rounded-xl border border-border bg-slate-50/60">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-emerald-600" />
                  <div>
                    <div className="font-semibold text-textPrimary text-xs">Bảo vệ cơ sở dữ liệu</div>
                    <div className="text-[10px] text-textSecondary">Đồng bộ tự động đám mây an toàn</div>
                  </div>
                </div>
                <span className="text-[10px] font-bold text-emerald-700 bg-emerald-100/80 px-2 py-0.5 rounded-full">
                  Đã kích hoạt
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
