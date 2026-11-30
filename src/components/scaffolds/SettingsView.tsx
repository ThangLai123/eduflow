import React, { useState, useEffect } from 'react';
import {
  Settings as SettingsIcon,
  User,
  Sliders,
  ShieldCheck,
  Save,
  CheckCircle2,
  GraduationCap,
  ChevronRight,
  CreditCard,
  MessageSquareHeart,
  Smartphone,
  LogOut,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useEntitlements } from '../../hooks/useEntitlements';
import type { EducationLevel, NavTab } from '../../types';
import { EDUCATION_LEVEL_OPTIONS, getEducationLevelShortLabel } from '../../utils/educationLevelHelper';
import { getSubjectsForEducationLevel, isValidSubjectForLevel } from '../../utils/subjectHelper';
import { getPwaState, subscribePwaState, type PwaState } from '../../utils/pwaManager';
import {
  getAllowPinchZoomPreference,
  setAllowPinchZoomPreference,
  subscribeAllowPinchZoomPreference,
} from '../../utils/mobileAccessibility';
import { MySubscriptionPanel } from '../MySubscriptionPanel';

interface SettingsViewProps {
  onNavigate?: (tab: NavTab) => void;
  onOpenProfile?: () => void;
  onOpenPwaInstallGuide?: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  onNavigate,
  onOpenProfile,
  onOpenPwaInstallGuide,
}) => {
  const { user, profile, updateProfile, signOut } = useAuth();
  const { planCode, planName, aiDailyUsed, aiDailyLimit } = useEntitlements();
  const [pwaState, setPwaState] = useState<PwaState>(getPwaState);
  const [allowPinchZoom, setAllowPinchZoom] = useState<boolean>(getAllowPinchZoomPreference);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [mobileSection, setMobileSection] = useState<'menu' | 'subscription' | 'preferences'>('menu');

  const [defaultSubject, setDefaultSubject] = useState<string>(profile?.subject || '');
  const [educationLevel, setEducationLevel] = useState<EducationLevel | ''>(profile?.education_level || '');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [voiceSpeed, setVoiceSpeed] = useState<string>('1.0');
  const [roundingStep, setRoundingStep] = useState<string>('0.1');

  useEffect(() => subscribePwaState(setPwaState), []);
  useEffect(() => subscribeAllowPinchZoomPreference(setAllowPinchZoom), []);

  const handleTogglePinchZoom = (next: boolean) => {
    setAllowPinchZoomPreference(next);
    setAllowPinchZoom(next);
  };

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

  const initials = (profile?.full_name || user?.email || 'GV')
    .trim()
    .split(/\s+/)
    .slice(-1)[0]
    ?.slice(0, 1)
    .toUpperCase();

  return (
    <div className="mx-auto max-w-4xl pb-8 space-y-3.5 animate-in fade-in duration-150">
      {/* ================================================================
          MOBILE APP ACCOUNT & SETTINGS LIST (< 768px)
         ================================================================ */}
      <div className="md:hidden space-y-3">
        {/* Compact Profile Strip */}
        <div className="rounded-xl border border-border bg-surface p-3.5 shadow-2xs flex items-center gap-3">
          <div className="h-11 w-11 rounded-full bg-primary/10 border border-primary/20 text-primary font-extrabold text-base flex items-center justify-center shrink-0">
            {initials || 'GV'}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-sm font-bold text-textPrimary truncate">
                {profile?.full_name || user?.email || 'Giáo viên EduFlow'}
              </span>
              {planCode && (
                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-blue-50 text-primary border border-blue-200 text-[10px] font-bold uppercase shrink-0">
                  {planCode === 'plus' && <Sparkles className="h-2.5 w-2.5" />}
                  {planName || planCode}
                </span>
              )}
            </div>
            <p className="text-[11px] text-textSecondary truncate">
              {profile?.school_name || user?.email || 'Tài khoản giáo viên'}
            </p>
          </div>
        </div>

        {/* Grouped App Menu List */}
        <div className="rounded-xl border border-border bg-surface divide-y divide-slate-100 overflow-hidden shadow-2xs">
          {onOpenProfile && (
            <button
              type="button"
              onClick={onOpenProfile}
              className="w-full min-h-[48px] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 active:bg-slate-100 transition cursor-pointer"
            >
              <span className="flex items-center gap-2.5 text-xs font-semibold text-textPrimary">
                <User className="h-4 w-4 text-primary shrink-0" />
                <span>Hồ sơ giáo viên & Đổi mật khẩu</span>
              </span>
              <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />
            </button>
          )}

          <button
            type="button"
            onClick={() =>
              setMobileSection((prev) => (prev === 'subscription' ? 'menu' : 'subscription'))
            }
            className="w-full min-h-[48px] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 active:bg-slate-100 transition cursor-pointer"
          >
            <span className="flex items-center gap-2.5 text-xs font-semibold text-textPrimary">
              <Sparkles className="h-4 w-4 text-primary shrink-0" />
              <span>Gói của tôi, Hạn mức AI & Thanh toán</span>
            </span>
            <span className="flex items-center gap-1.5 text-[11px] text-textSecondary shrink-0">
              {aiDailyLimit > 0 && <span>{aiDailyUsed}/{aiDailyLimit}</span>}
              <ChevronRight className="h-4 w-4 text-slate-400" />
            </span>
          </button>

          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('pricing')}
              className="w-full min-h-[48px] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 active:bg-slate-100 transition cursor-pointer"
            >
              <span className="flex items-center gap-2.5 text-xs font-semibold text-textPrimary">
                <CreditCard className="h-4 w-4 text-primary shrink-0" />
                <span>Bảng giá & Nâng cấp gói</span>
              </span>
              <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />
            </button>
          )}

          <button
            type="button"
            onClick={() =>
              setMobileSection((prev) => (prev === 'preferences' ? 'menu' : 'preferences'))
            }
            className="w-full min-h-[48px] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 active:bg-slate-100 transition cursor-pointer"
          >
            <span className="flex items-center gap-2.5 text-xs font-semibold text-textPrimary">
              <Sliders className="h-4 w-4 text-primary shrink-0" />
              <span>Cấp học, Môn dạy & Quy chuẩn điểm</span>
            </span>
            <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />
          </button>

          {!pwaState.isStandalone && onOpenPwaInstallGuide && (
            <button
              type="button"
              onClick={onOpenPwaInstallGuide}
              className="w-full min-h-[48px] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 active:bg-slate-100 transition cursor-pointer"
            >
              <span className="flex items-center gap-2.5 text-xs font-semibold text-textPrimary">
                <Smartphone className="h-4 w-4 text-primary shrink-0" />
                <span>Cài đặt ứng dụng EduFlow (PWA)</span>
              </span>
              <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />
            </button>
          )}

          <label className="w-full min-h-[48px] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left cursor-pointer">
            <span className="flex items-center gap-2.5 min-w-0">
              <ShieldCheck className="h-4 w-4 text-primary shrink-0" />
              <span className="min-w-0">
                <span className="block text-xs font-semibold text-textPrimary">
                  Cho phép phóng to giao diện (Trợ năng)
                </span>
                <span className="block text-[11px] text-textSecondary">
                  Bật nếu cần phóng to bằng hai ngón tay trong chế độ ứng dụng
                </span>
              </span>
            </span>
            <input
              type="checkbox"
              checked={allowPinchZoom}
              onChange={(e) => handleTogglePinchZoom(e.target.checked)}
              className="h-4 w-4 accent-primary shrink-0 cursor-pointer"
            />
          </label>

          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('feedback')}
              className="w-full min-h-[48px] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 active:bg-slate-100 transition cursor-pointer"
            >
              <span className="flex items-center gap-2.5 text-xs font-semibold text-textPrimary">
                <MessageSquareHeart className="h-4 w-4 text-primary shrink-0" />
                <span>Hỗ trợ & Góp ý</span>
              </span>
              <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />
            </button>
          )}
        </div>

        {/* Sign Out Row */}
        <button
          type="button"
          onClick={() => void signOut()}
          className="w-full min-h-[48px] px-3.5 py-2.5 rounded-xl border border-rose-200 bg-white hover:bg-rose-50 text-rose-600 text-xs font-bold flex items-center justify-center gap-2 active:scale-[0.99] transition cursor-pointer"
        >
          <LogOut className="h-4 w-4" />
          <span>Đăng xuất</span>
        </button>
      </div>

      {/* ================================================================
          HEADER DESKTOP & TABLET (>= 768px) HOẶC KHI MỞ MỤC CÀI ĐẶT MOBILE
         ================================================================ */}
      <div className="hidden md:flex items-center justify-between border-b border-border pb-2.5 gap-3">
        <div className="flex items-center gap-2">
          <SettingsIcon className="h-4 w-4 text-primary" />
          <h1 className="text-[17px] font-bold text-textPrimary tracking-tight">
            Cài đặt
          </h1>
        </div>

        <div className="flex items-center gap-2">
          {!pwaState.isStandalone && onOpenPwaInstallGuide && (
            <button
              type="button"
              onClick={onOpenPwaInstallGuide}
              className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg border border-border bg-surface hover:bg-slate-50 text-textPrimary text-xs font-semibold transition cursor-pointer"
            >
              <Smartphone className="h-3.5 w-3.5 text-primary" />
              <span>Cài đặt ứng dụng</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleSave}
            className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-semibold shadow-2xs transition active:scale-95 shrink-0 cursor-pointer"
          >
            <Save className="h-3.5 w-3.5" />
            <span>Lưu thay đổi</span>
          </button>
        </div>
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

      {/* Khu vực Gói của tôi (Desktop luôn hiện; Mobile hiện khi mở mục Gói của tôi) */}
      <div className={mobileSection === 'subscription' ? 'block' : 'hidden md:block'}>
        <MySubscriptionPanel
          onViewPricing={onNavigate ? () => onNavigate('pricing') : undefined}
          onOpenSupport={onNavigate ? () => onNavigate('feedback') : undefined}
        />
      </div>

      {/* Grid cài đặt (Desktop luôn hiện; Mobile hiện khi mở mục Cấp học & Quy chuẩn) */}
      <div className={mobileSection === 'preferences' ? 'space-y-3' : 'hidden md:block'}>
        <div className="md:hidden flex items-center justify-between">
          <span className="text-xs font-bold text-textPrimary">Cấu hình giảng dạy & chấm điểm</span>
          <button
            type="button"
            onClick={handleSave}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 rounded-lg bg-primary text-white text-xs font-bold cursor-pointer"
          >
            <Save className="h-3.5 w-3.5" />
            <span>Lưu</span>
          </button>
        </div>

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

              <div className="pt-2 space-y-2">
                <label className="flex items-center justify-between gap-3 p-3 rounded-xl border border-border bg-slate-50/60 cursor-pointer">
                  <div className="flex items-center gap-2 min-w-0">
                    <Smartphone className="h-4 w-4 text-primary shrink-0" />
                    <div className="min-w-0">
                      <div className="font-semibold text-textPrimary text-xs">
                        Cho phép phóng to hai ngón tay (Trợ năng PWA)
                      </div>
                      <div className="text-[10px] text-textSecondary">
                        Mặc định tối ưu ổn định giao diện khi chạy ở chế độ ứng dụng độc lập
                      </div>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={allowPinchZoom}
                    onChange={(e) => handleTogglePinchZoom(e.target.checked)}
                    className="h-4 w-4 accent-primary shrink-0 cursor-pointer"
                  />
                </label>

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
    </div>
  );
};
