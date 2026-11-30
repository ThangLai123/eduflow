import React, { useState, useEffect, useCallback } from 'react';
import { X, Lock, Mail, User, BookOpen, Building, AlertCircle, CheckCircle2, KeyRound, GraduationCap, Eye, EyeOff, Sparkles } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type { EducationLevel } from '../types';
import { EDUCATION_LEVEL_OPTIONS, getEducationLevelShortLabel } from '../utils/educationLevelHelper';
import { getSubjectsForEducationLevel, isValidSubjectForLevel } from '../utils/subjectHelper';
import { ensureServerSignedDeviceToken, getPublicTrialOffer, type PublicTrialOffer } from '../services/trialService';
import { TurnstileWidget, getTurnstileSiteKey } from './subscription/TurnstileWidget';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialMode?: 'login' | 'register';
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  initialMode = 'login',
}) => {
  const { signIn, signUp, resetPassword, isConfigured } = useAuth();
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>(initialMode);

  // Form states
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [schoolName, setSchoolName] = useState('');
  const [subject, setSubject] = useState('');
  const [educationLevel, setEducationLevel] = useState<EducationLevel | ''>('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // UI status
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaResetSignal, setCaptchaResetSignal] = useState(0);
  const [trialOffer, setTrialOffer] = useState<PublicTrialOffer>({
    enabled: true,
    durationHours: 24,
    aiQuotaLimit: 10,
    requireTurnstile: false,
  });

  const handleCaptchaVerify = useCallback((token: string | null) => {
    setCaptchaToken(token);
  }, []);

  // Cập nhật mode khi modal mở hoặc initialMode thay đổi & chuẩn bị device token ký server
  useEffect(() => {
    if (isOpen) {
      setMode(initialMode);
      setErrorMessage(null);
      setSuccessMessage(null);
      setCaptchaToken(null);
      void ensureServerSignedDeviceToken();
      void getPublicTrialOffer().then((offer) => setTrialOffer(offer));
    }
  }, [isOpen, initialMode]);

  // Đóng modal khi nhấn phím Escape
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isLoading) {
        handleClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isLoading]);

  if (!isOpen) return null;

  const resetForm = () => {
    setEmail('');
    setPassword('');
    setConfirmPassword('');
    setFullName('');
    setSchoolName('');
    setSubject('');
    setEducationLevel('');
    setErrorMessage(null);
    setSuccessMessage(null);
  };

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!isConfigured) {
      setErrorMessage(
        'Hệ thống chưa kết nối Supabase thật. Vui lòng thêm VITE_SUPABASE_URL và VITE_SUPABASE_ANON_KEY vào file .env.local hoặc .env theo hướng dẫn trong .env.example.'
      );
      return;
    }

    if (mode === 'forgot') {
      if (!email.trim()) {
        setErrorMessage('Vui lòng nhập địa chỉ email của bạn.');
        return;
      }
      setIsLoading(true);
      const res = await resetPassword(email.trim(), captchaToken);
      setIsLoading(false);
      setCaptchaResetSignal((v) => v + 1);
      if (res.success) {
        setSuccessMessage('Đã gửi liên kết khôi phục mật khẩu vào email của bạn. Vui lòng kiểm tra hòm thư!');
      } else {
        setErrorMessage(res.error || 'Không thể gửi email khôi phục.');
      }
      return;
    }

    if (mode === 'register') {
      if (!fullName.trim()) {
        setErrorMessage('Vui lòng nhập họ và tên của bạn.');
        return;
      }
      if (!educationLevel) {
        setErrorMessage('Vui lòng chọn cấp học đang giảng dạy.');
        return;
      }
      // Giáo viên THCS/THPT bắt buộc phải chọn môn giảng dạy
      if (educationLevel === 'lower_secondary' || educationLevel === 'upper_secondary') {
        if (!subject.trim()) {
          setErrorMessage('Vui lòng chọn môn giảng dạy chính của Thầy/Cô.');
          return;
        }
      }
      if (!email.trim()) {
        setErrorMessage('Vui lòng nhập địa chỉ email.');
        return;
      }
      if (password.length < 6) {
        setErrorMessage('Mật khẩu phải có tối thiểu 6 ký tự.');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMessage('Xác nhận mật khẩu không trùng khớp.');
        return;
      }
      if (getTurnstileSiteKey() && !captchaToken) {
        setErrorMessage('Vui lòng hoàn tất bước xác minh bảo mật trước khi đăng ký.');
        return;
      }

      setIsLoading(true);
      // Tiểu học không lưu môn giảng dạy (subject rỗng)
      const finalSubject = educationLevel === 'primary' ? '' : subject.trim();
      const res = await signUp(
        email.trim(),
        password,
        fullName.trim(),
        schoolName.trim(),
        finalSubject,
        educationLevel,
        captchaToken
      );
      setIsLoading(false);
      setCaptchaResetSignal((v) => v + 1);

      if (res.success) {
        setSuccessMessage('Đăng ký thành công! Vui lòng kiểm tra email để xác nhận tài khoản và kích hoạt trải nghiệm PLUS miễn phí 24 giờ (nếu đủ điều kiện).');
        setTimeout(() => {
          handleClose();
        }, 2000);
      } else {
        setErrorMessage(res.error || 'Đăng ký không thành công.');
      }
      return;
    }

    // Login mode
    if (!email.trim() || !password) {
      setErrorMessage('Vui lòng nhập đầy đủ email và mật khẩu.');
      return;
    }

    setIsLoading(true);
    const res = await signIn(email.trim(), password, captchaToken);
    setIsLoading(false);
    setCaptchaResetSignal((v) => v + 1);

    if (res.success) {
      handleClose();
    } else {
      setErrorMessage(res.error || 'Email hoặc mật khẩu không chính xác.');
    }
  };

  return (
    <div 
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/50 backdrop-blur-xs transition-opacity animate-in fade-in duration-200"
      onClick={() => { if (!isLoading) handleClose(); }}
    >
      <div 
        className="ef-modal-card relative w-full max-w-md max-h-[90vh] max-h-[90dvh] rounded-2xl bg-surface border border-border shadow-xl p-4 sm:p-6 text-textPrimary overflow-y-auto ef-scroll-y"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Nút đóng */}
        <button
          type="button"
          onClick={handleClose}
          className="absolute right-3 top-3 rounded-xl p-2 min-h-[44px] min-w-[44px] flex items-center justify-center text-textSecondary hover:bg-slate-100 hover:text-textPrimary transition"
          aria-label="Đóng"
        >
          <X className="h-5 w-5" />
        </button>

        {/* Tiêu đề & Logo mini */}
        <div className="flex flex-col items-center text-center mb-5">
          <img
            src="/branding/eduflow-icon.png"
            alt="EduFlow"
            className="h-10 w-10 mb-2 object-contain"
          />
          <h2 className="text-lg font-bold text-textPrimary">
            {mode === 'login' && 'Đăng nhập EduFlow'}
            {mode === 'register' && 'Đăng ký tài khoản Giáo viên'}
            {mode === 'forgot' && 'Khôi phục mật khẩu'}
          </h2>
          <p className="text-xs text-textSecondary mt-0.5">
            {mode === 'login' && 'Đăng nhập để lưu và đồng bộ hồ sơ giáo viên'}
            {mode === 'register' && 'Tạo tài khoản giáo viên độc lập, an toàn và bảo mật'}
            {mode === 'forgot' && 'Nhập email để nhận liên kết đặt lại mật khẩu'}
          </p>
        </div>

        {/* Cảnh báo chưa kết nối Supabase */}
        {!isConfigured && (
          <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 flex items-start gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
            <div>
              <p className="font-semibold">Chưa kết nối Supabase Backend</p>
              <p className="text-amber-700 mt-0.5 leading-relaxed text-[11px]">
                Ứng dụng đang chạy ở chế độ trải nghiệm giao diện. Để bật xác thực tài khoản thật, vui lòng thêm <code className="bg-amber-100 px-1 py-0.5 rounded font-mono">VITE_SUPABASE_URL</code> và <code className="bg-amber-100 px-1 py-0.5 rounded font-mono">VITE_SUPABASE_ANON_KEY</code> vào file <code className="bg-amber-100 px-1 py-0.5 rounded font-mono">.env.local</code> hoặc <code className="bg-amber-100 px-1 py-0.5 rounded font-mono">.env</code>.
              </p>
            </div>
          </div>
        )}

        {/* Tabs chuyển đổi Đăng nhập / Đăng ký */}
        {mode !== 'forgot' && (
          <div className="flex rounded-xl bg-slate-100 p-1 mb-4">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setErrorMessage(null);
                setSuccessMessage(null);
              }}
              className={`flex-1 py-1.5 text-xs font-semibold rounded-lg transition ${
                mode === 'login'
                  ? 'bg-surface text-primary shadow-2xs font-bold'
                  : 'text-textSecondary hover:text-textPrimary'
              }`}
            >
              Đăng nhập
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setErrorMessage(null);
                setSuccessMessage(null);
              }}
              className={`flex-1 py-1.5 text-xs font-semibold rounded-lg transition ${
                mode === 'register'
                  ? 'bg-surface text-primary shadow-2xs font-bold'
                  : 'text-textSecondary hover:text-textPrimary'
              }`}
            >
              Đăng ký mới
            </button>
          </div>
        )}

        {/* Thông báo ngắn gọn về trải nghiệm PLUS miễn phí 24 giờ trên tab Đăng ký */}
        {mode === 'register' && (
          <div className="mb-3 rounded-xl border border-indigo-200/80 bg-indigo-50/70 p-2.5 text-[11px] text-indigo-950 flex items-start gap-2">
            <Sparkles className="h-4 w-4 text-primary shrink-0 mt-0.5" />
            <div className="space-y-0.5 leading-snug">
              <p className="font-semibold text-indigo-950">
                Trải nghiệm PLUS miễn phí {trialOffer.durationHours} giờ dành cho tài khoản mới đủ điều kiện.
              </p>
              <p className="text-indigo-800/90">
                Không cần thanh toán trước. Không tự động gia hạn. Hạn mức {trialOffer.aiQuotaLimit} lượt AI sau khi xác minh email.
              </p>
            </div>
          </div>
        )}

        {/* Thông báo lỗi / thành công */}
        {errorMessage && (
          <div className="mb-3 rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-700 flex items-center gap-2 animate-in fade-in">
            <AlertCircle className="h-4 w-4 shrink-0 text-red-500" />
            <span className="flex-1">{errorMessage}</span>
          </div>
        )}
        {successMessage && (
          <div className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-xs text-emerald-700 flex items-center gap-2 animate-in fade-in">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
            <span className="flex-1">{successMessage}</span>
          </div>
        )}

        {/* Biểu mẫu */}
        <form onSubmit={handleSubmit} className="space-y-3">
          {mode === 'register' && (
            <div>
              <label className="block text-xs font-semibold text-textSecondary mb-1">
                Họ và tên giáo viên <span className="text-red-500">*</span>
              </label>
              <div className="relative">
                <User className="absolute left-3 top-2.5 h-4 w-4 text-textSecondary" />
                <input
                  type="text"
                  required
                  placeholder="Ví dụ: Nguyễn Văn A"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full h-9 rounded-lg border border-border bg-surface pl-9 pr-3 text-xs text-textPrimary placeholder:text-textSecondary/50 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-textSecondary mb-1">
              Email <span className="text-red-500">*</span>
            </label>
            <div className="relative">
              <Mail className="absolute left-3 top-2.5 h-4 w-4 text-textSecondary" />
              <input
                type="email"
                required
                placeholder="giaovien@truong.edu.vn"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full h-9 rounded-lg border border-border bg-surface pl-9 pr-3 text-xs text-textPrimary placeholder:text-textSecondary/50 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>
          </div>

          {mode !== 'forgot' && (
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-semibold text-textSecondary">
                  Mật khẩu <span className="text-red-500">*</span>
                </label>
                {mode === 'login' && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode('forgot');
                      setErrorMessage(null);
                      setSuccessMessage(null);
                    }}
                    className="text-[11px] text-primary hover:underline"
                  >
                    Quên mật khẩu?
                  </button>
                )}
              </div>
              <div className="relative">
                <Lock className="absolute left-3 top-2.5 h-4 w-4 text-textSecondary pointer-events-none" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  placeholder="Tối thiểu 6 ký tự"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full h-9 rounded-lg border border-border bg-surface pl-9 pr-9 text-xs text-textPrimary placeholder:text-textSecondary/50 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-2.5 top-2 text-textSecondary hover:text-textPrimary p-0.5 rounded transition cursor-pointer"
                  title={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  tabIndex={-1}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
          )}

          {mode === 'register' && (
            <>
              <div>
                <label className="block text-xs font-semibold text-textSecondary mb-1">
                  Xác nhận mật khẩu <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <KeyRound className="absolute left-3 top-2.5 h-4 w-4 text-textSecondary pointer-events-none" />
                  <input
                    type={showConfirmPassword ? 'text' : 'password'}
                    required
                    placeholder="Nhập lại mật khẩu"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full h-9 rounded-lg border border-border bg-surface pl-9 pr-9 text-xs text-textPrimary placeholder:text-textSecondary/50 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    className="absolute right-2.5 top-2 text-textSecondary hover:text-textPrimary p-0.5 rounded transition cursor-pointer"
                    title={showConfirmPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                    tabIndex={-1}
                  >
                    {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {/* Cấp học đang giảng dạy */}
              <div className="pt-1">
                <label className="block text-xs font-semibold text-textSecondary mb-1.5">
                  Cấp học đang giảng dạy <span className="text-red-500">*</span>
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {EDUCATION_LEVEL_OPTIONS.map((opt) => {
                    const isSelected = educationLevel === opt.code;
                    return (
                      <button
                        key={opt.code}
                        type="button"
                        onClick={() => {
                          setEducationLevel(opt.code);
                          if (opt.code === 'primary') {
                            setSubject('');
                          } else if (!isValidSubjectForLevel(subject, opt.code)) {
                            setSubject('');
                          }
                        }}
                        className={`p-2.5 rounded-xl border text-left transition select-none flex sm:flex-col items-center sm:items-start justify-between min-h-[44px] ${
                          isSelected
                            ? 'border-primary bg-primary/5 ring-1 ring-primary/30 text-primary'
                            : 'border-border bg-surface hover:bg-slate-50 text-textSecondary'
                        }`}
                      >
                        <div className="flex items-center gap-2 sm:justify-between sm:w-full mb-0 sm:mb-1">
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                              isSelected ? 'bg-primary text-white' : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {opt.shortLabel}
                          </span>
                          <span className="text-xs font-bold text-textPrimary leading-tight sm:hidden">
                            {opt.label}
                          </span>
                          <GraduationCap className={`h-3.5 w-3.5 hidden sm:block ${isSelected ? 'text-primary' : 'text-slate-400'}`} />
                        </div>
                        <div className="hidden sm:block text-[11px] font-bold text-textPrimary leading-tight">
                          {opt.label}
                        </div>
                        <span className="text-[10px] text-textSecondary/80 mt-0 sm:mt-0.5">
                          {opt.gradeRangeText}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Trường học & Môn giảng dạy thích ứng theo cấp học */}
              <div className={educationLevel === 'lower_secondary' || educationLevel === 'upper_secondary' ? 'grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1' : 'space-y-2 pt-1'}>
                <div>
                  <label className="block text-xs font-semibold text-textSecondary mb-1">
                    Trường / Đơn vị
                  </label>
                  <div className="relative">
                    <Building className="absolute left-3 top-2.5 h-4 w-4 text-textSecondary" />
                    <input
                      type="text"
                      placeholder="Trường đang công tác..."
                      value={schoolName}
                      onChange={(e) => setSchoolName(e.target.value)}
                      className="w-full h-9 rounded-lg border border-border bg-surface pl-9 pr-3 text-xs text-textPrimary placeholder:text-textSecondary/50 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                  </div>
                </div>

                {/* THCS & THPT: Bắt buộc chọn môn từ Dropdown */}
                {(educationLevel === 'lower_secondary' || educationLevel === 'upper_secondary') && (
                  <div>
                    <label className="block text-xs font-semibold text-textSecondary mb-1">
                      Môn giảng dạy chính <span className="text-red-500">*</span>
                    </label>
                    <div className="relative">
                      <BookOpen className="absolute left-3 top-2.5 h-4 w-4 text-textSecondary pointer-events-none" />
                      <select
                        value={subject}
                        onChange={(e) => setSubject(e.target.value)}
                        required
                        className="w-full h-9 rounded-lg border border-border bg-surface pl-9 pr-3 text-xs text-textPrimary focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                      >
                        <option value="">-- Chọn môn học ({getEducationLevelShortLabel(educationLevel)}) --</option>
                        {getSubjectsForEducationLevel(educationLevel).map((s) => (
                          <option key={s.id} value={s.name}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
              </div>

              {/* Ghi chú Tiểu học */}
              {educationLevel === 'primary' && (
                <div className="p-2.5 rounded-lg border border-emerald-200 bg-emerald-50/70 text-[11px] text-emerald-800 flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                  <span>Giáo viên Tiểu học được cấp quyền xem toàn bộ các môn học từ Lớp 1 đến Lớp 5.</span>
                </div>
              )}
            </>
          )}

          <TurnstileWidget onVerify={handleCaptchaVerify} resetSignal={captchaResetSignal} />

          <div className="pt-2">
            <button
              type="submit"
              disabled={isLoading}
              className="w-full h-9 sm:h-10 rounded-lg bg-primary hover:bg-primary-hover active:scale-98 text-white font-semibold text-xs sm:text-sm shadow-xs transition flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isLoading ? (
                <div className="h-4 w-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              ) : mode === 'login' ? (
                'Đăng nhập'
              ) : mode === 'register' ? (
                'Đăng ký tài khoản'
              ) : (
                'Gửi liên kết khôi phục'
              )}
            </button>
          </div>
        </form>

        {mode === 'forgot' && (
          <div className="mt-4 text-center">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setErrorMessage(null);
                setSuccessMessage(null);
              }}
              className="text-xs text-primary font-medium hover:underline"
            >
              Quay lại đăng nhập
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
