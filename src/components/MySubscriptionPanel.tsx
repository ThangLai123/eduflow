import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  History,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useEntitlements } from '../hooks/useEntitlements';
import type { FeatureCode } from '../config/subscriptionPlans';
import {
  computeExpiryWarning,
  getMySubscriptionHistory,
  type SubscriptionBillingCycle,
  type SubscriptionHistoryRow,
} from '../services/subscriptionService';
import { PaymentOrderHistory } from './subscription/PaymentOrderHistory';
import {
  fetchPublicActivePromotions,
  type PublicPromotionItem,
} from '../services/promotionAndCmsService';

interface MySubscriptionPanelProps {
  onViewPricing?: () => void;
  onOpenSupport?: () => void;
}

function formatDateVi(isoDate: string | null): string {
  if (!isoDate) return '';
  try {
    const dt = new Date(isoDate);
    if (Number.isNaN(dt.getTime())) return '';
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(dt);
  } catch {
    return '';
  }
}

function formatDateTimeVi(isoDate: string | null): string {
  if (!isoDate) return '';
  try {
    const dt = new Date(isoDate);
    if (Number.isNaN(dt.getTime())) return '';
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(dt);
  } catch {
    return '';
  }
}

function formatBillingCycleVi(cycle: SubscriptionBillingCycle): string {
  switch (cycle) {
    case 'monthly':
      return '1 tháng';
    case 'quarterly':
      return '3 tháng';
    case 'yearly':
      return '1 năm (12 tháng)';
    case 'custom':
      return 'Tùy chỉnh / Dùng thử';
    default:
      return 'Không giới hạn (FREE)';
  }
}

function getStatusMeta(status: string | null, inGracePeriod: boolean, isExpired: boolean) {
  if (inGracePeriod || status === 'grace_period') {
    return {
      label: 'Đang trong thời gian ân hạn',
      badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    };
  }
  if (isExpired || status === 'expired') {
    return {
      label: 'Đã hết hạn (đang dùng quyền FREE)',
      badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
    };
  }
  if (status === 'cancelled') {
    return {
      label: 'Đã hủy gia hạn',
      badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
    };
  }
  if (status === 'active') {
    return {
      label: 'Đang hoạt động',
      badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    };
  }
  return {
    label: 'Gói mặc định miễn phí',
    badgeClass: 'bg-blue-50 text-primary border-blue-200',
  };
}

interface FeatureDisplayItem {
  code: FeatureCode;
  label: string;
}

const FREE_ITEMS: FeatureDisplayItem[] = [
  { code: 'grading.quick_entry', label: 'Nhập điểm nhanh & xuất Excel' },
  { code: 'classes.manage', label: 'Quản lý lớp học & danh sách học sinh' },
  { code: 'analytics.view', label: 'Tổng hợp & Phân tích dữ liệu Excel/PDF' },
];

const BASIC_ITEMS: FeatureDisplayItem[] = [
  { code: 'lesson_plan.create_period', label: 'Tạo giáo án theo tiết (AI hỗ trợ)' },
  { code: 'lesson_plan.create_weekly', label: 'Lập kế hoạch dạy học theo tuần' },
  { code: 'lesson_plan.export', label: 'Kho giáo án cá nhân & xuất Word/PDF' },
];

const PLUS_ITEMS: FeatureDisplayItem[] = [
  { code: 'lecture.generate', label: 'Trợ lý thuyết giảng AI & kịch bản lời giảng' },
  { code: 'quick_questions.generate', label: 'Trợ lý hỏi đáp nhanh trên lớp' },
  { code: 'assessment.generate', label: 'Tạo bài kiểm tra thông minh Hybrid' },
  { code: 'question_bank.compose', label: 'Ngân hàng câu hỏi & đề thi cá nhân' },
];

export const MySubscriptionPanel: React.FC<MySubscriptionPanelProps> = ({
  onViewPricing,
  onOpenSupport,
}) => {
  const {
    basePlanCode,
    activeOverride,
    planCode,
    planName,
    subscriptionStatus,
    billingCycle,
    startedAt,
    expiresAt,
    graceUntil,
    isExpired,
    inGracePeriod,
    aiDailyLimit,
    aiMonthlyLimit,
    aiDailyUsed,
    aiDailyRemaining,
    aiMonthlyUsed,
    aiMonthlyRemaining,
    loading,
    isReady,
    error,
    hasFeature,
    refresh,
  } = useEntitlements();

  const [historyRows, setHistoryRows] = useState<SubscriptionHistoryRow[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [eligiblePromos, setEligiblePromos] = useState<PublicPromotionItem[]>([]);

  useEffect(() => {
    let cancelled = false;
    void fetchPublicActivePromotions().then((rows) => {
      if (!cancelled) setEligiblePromos(rows);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    const res = await getMySubscriptionHistory(15);
    setHistoryLoading(false);
    if (res.ok) {
      setHistoryRows(res.data);
    }
  }, []);

  useEffect(() => {
    if (isReady) {
      void loadHistory();
    }
  }, [isReady, loadHistory]);

  const statusMeta = getStatusMeta(subscriptionStatus, inGracePeriod, isExpired);
  const formattedStart = formatDateVi(startedAt);
  const formattedExpiry = formatDateVi(expiresAt);
  const formattedGrace = formatDateVi(graceUntil);
  const hasTemporaryOverride = Boolean(activeOverride?.isActive);
  const purchasedPlanCode = activeOverride?.basePlanCode ?? basePlanCode ?? planCode;
  const formattedOverrideExpiry = formatDateTimeVi(activeOverride?.expiresAt ?? null);
  const showDates = Boolean(
    ((purchasedPlanCode && purchasedPlanCode !== 'free') || (planCode && planCode !== 'free')) &&
      (formattedStart || formattedExpiry)
  );

  const expiryWarning = computeExpiryWarning({
    planCode: purchasedPlanCode,
    expiresAt,
    isExpired,
  });

  const dailyPercent =
    aiDailyLimit > 0 ? Math.min(100, Math.round((aiDailyUsed / aiDailyLimit) * 100)) : 0;
  const monthlyPercent =
    aiMonthlyLimit > 0 ? Math.min(100, Math.round((aiMonthlyUsed / aiMonthlyLimit) * 100)) : 0;

  return (
    <section className="rounded-[10px] border border-border bg-surface p-3.5 sm:p-4 shadow-2xs space-y-3.5">
      {/* Header Gói của tôi (Compact UI) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b border-slate-100 pb-2.5">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-primary border border-blue-100 shrink-0">
            <CreditCard className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-sm font-bold text-textPrimary">Gói của tôi</h2>
            <p className="text-[11px] text-textSecondary">
              Gói dịch vụ, thời hạn, quyền sử dụng, hạn mức AI và lịch sử đăng ký
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              void refresh();
              void loadHistory();
            }}
            disabled={loading}
            className="min-h-[44px] sm:min-h-0 sm:h-8 px-2.5 rounded-lg border border-slate-200 bg-surface hover:bg-slate-50 text-xs font-semibold text-textPrimary inline-flex items-center gap-1.5 transition disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Làm mới</span>
          </button>

          {onOpenSupport && (
            <button
              type="button"
              onClick={onOpenSupport}
              className="min-h-[44px] sm:min-h-0 sm:h-8 px-2.5 rounded-lg border border-slate-200 bg-surface hover:bg-slate-50 text-xs font-semibold text-textPrimary inline-flex items-center gap-1.5 transition cursor-pointer"
            >
              <span>Hỗ trợ</span>
            </button>
          )}

          {onViewPricing && (
            <button
              type="button"
              onClick={onViewPricing}
              className="min-h-[44px] sm:min-h-0 sm:h-8 px-3 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-2xs transition active:scale-95 cursor-pointer"
            >
              <span>{planCode && planCode !== 'free' ? 'Gia hạn / Bảng giá' : 'Xem bảng giá'}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Cảnh báo sắp hết hạn / đã hết hạn trong ứng dụng (7 ngày / 3 ngày / 1 ngày / hết hạn) */}
      {isReady && expiryWarning.level && expiryWarning.message && (
        <div
          className={`rounded-xl border p-3.5 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            expiryWarning.level === 'expired' || expiryWarning.level === '1_day'
              ? 'border-rose-200 bg-rose-50 text-rose-900'
              : 'border-amber-200 bg-amber-50 text-amber-950'
          }`}
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{expiryWarning.message}</span>
          </div>
          {onViewPricing && (
            <button
              type="button"
              onClick={onViewPricing}
              className="min-h-[40px] px-3.5 py-1.5 rounded-lg bg-white border border-current/25 font-bold text-xs shrink-0 hover:opacity-90 cursor-pointer"
            >
              Gia hạn ngay
            </button>
          )}
        </div>
      )}

      {/* Thông báo ưu đãi hợp lệ nếu có chương trình đang mở */}
      {isReady && eligiblePromos.length > 0 && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/75 px-3.5 py-2.5 text-xs text-emerald-900 flex flex-wrap items-center justify-between gap-2">
          <span>
            <strong>Ưu đãi đang mở:</strong> {eligiblePromos[0].name}
            {eligiblePromos[0].code ? ` (Mã: ${eligiblePromos[0].code})` : ''} · Đến{' '}
            {new Date(eligiblePromos[0].endsAt).toLocaleDateString('vi-VN')}
          </span>
          {onViewPricing && (
            <button
              type="button"
              onClick={onViewPricing}
              className="px-2.5 py-1 rounded-lg bg-white border border-emerald-300 text-emerald-800 font-bold text-xs hover:bg-emerald-50 cursor-pointer"
            >
              Xem ưu đãi
            </button>
          )}
        </div>
      )}

      {/* Trạng thái đang tải */}
      {loading && !isReady && (
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 flex items-center gap-3 text-xs text-textSecondary">
          <div className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent shrink-0" />
          <span>Đang tải thông tin gói dịch vụ của tài khoản...</span>
        </div>
      )}

      {/* Trạng thái lỗi tải dữ liệu (không giả lập thành FREE) */}
      {!loading && error && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3.5 text-xs text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2">
            <AlertCircle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="font-bold text-amber-950">Chưa tải được đầy đủ thông tin gói sử dụng</p>
              <p className="text-amber-800">{error}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void refresh()}
            className="min-h-[44px] px-3 py-1.5 rounded-lg border border-amber-300 bg-white hover:bg-amber-50 text-amber-900 font-bold text-xs shrink-0 cursor-pointer"
          >
            Thử tải lại
          </button>
        </div>
      )}

      {/* Nội dung gói khi đã xác minh thành công từ máy chủ */}
      {isReady && planCode && (
        <>
          {/* Thông báo tách bạch Quyền kiểm thử tạm thời (Temporary Override) với gói đã mua */}
          {hasTemporaryOverride && activeOverride && (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/80 p-4 space-y-2 text-xs text-indigo-950">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-extrabold text-indigo-900">
                  <Sparkles className="h-4 w-4 text-indigo-600 shrink-0" />
                  <span>Đang mở quyền kiểm thử tạm thời: {activeOverride.overridePlanName || activeOverride.overridePlanCode.toUpperCase()}</span>
                </div>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white border border-indigo-200 text-indigo-800 text-[11px] font-bold">
                  {activeOverride.sourceLabel || 'Quyền kiểm thử do Admin cấp'}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-xs">
                <div>
                  Gói đã mua:{' '}
                  <strong className="uppercase">{(purchasedPlanCode || 'free').toUpperCase()}</strong>
                  {formattedExpiry ? ` (hết hạn ${formattedExpiry})` : ''}
                </div>
                <div>
                  Quyền đang sử dụng:{' '}
                  <strong className="uppercase text-indigo-700">
                    {activeOverride.overridePlanCode.toUpperCase()}
                  </strong>
                </div>
                <div>
                  Nguồn quyền:{' '}
                  <strong>{activeOverride.sourceLabel || 'Quyền kiểm thử do Admin cấp'}</strong>
                </div>
                <div>
                  Hết hạn quyền kiểm thử:{' '}
                  <strong className="text-indigo-900">{formattedOverrideExpiry || '—'}</strong>
                </div>
              </div>
              <p className="text-[11px] text-indigo-800/90 pt-0.5">
                Quyền kiểm thử này không làm thay đổi gói {(purchasedPlanCode || 'BASIC').toUpperCase()} đã thanh toán và không phát sinh giao dịch mua mới. Khi hết thời hạn kiểm thử, tài khoản tự động quay lại đúng quyền gói {(purchasedPlanCode || 'BASIC').toUpperCase()} còn hạn.
              </p>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* 1. Tóm tắt gói & thời hạn */}
            <div className="rounded-xl border border-slate-200/90 bg-slate-50/60 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-semibold text-textSecondary">
                    {hasTemporaryOverride ? 'Gói đã mua:' : 'Gói hiện tại:'}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-xs font-extrabold ${
                      (hasTemporaryOverride ? purchasedPlanCode : planCode) === 'plus'
                        ? 'bg-primary text-white'
                        : (hasTemporaryOverride ? purchasedPlanCode : planCode) === 'basic'
                          ? 'bg-blue-100 text-primary border border-blue-200'
                          : 'bg-slate-200 text-slate-900'
                    }`}
                  >
                    {(hasTemporaryOverride ? purchasedPlanCode : planCode) === 'plus' && (
                      <Sparkles className="h-3 w-3" />
                    )}
                    <span>
                      {hasTemporaryOverride
                        ? (purchasedPlanCode || 'free').toUpperCase()
                        : planName || planCode.toUpperCase()}
                    </span>
                  </span>
                  {hasTemporaryOverride && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-bold bg-indigo-100 text-indigo-800 border border-indigo-200">
                      <Sparkles className="h-3 w-3" />
                      <span>Đang dùng quyền {planCode.toUpperCase()} (tạm thời)</span>
                    </span>
                  )}
                </div>

                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${statusMeta.badgeClass}`}
                >
                  <ShieldCheck className="h-3 w-3 shrink-0" />
                  <span>{statusMeta.label}</span>
                </span>
              </div>

              <div className="space-y-1.5 text-xs text-textSecondary">
                <div className="flex items-center gap-2">
                  <CreditCard className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                  <span>
                    Chu kỳ: <strong className="text-textPrimary">{formatBillingCycleVi(billingCycle)}</strong>
                  </span>
                </div>

                {showDates ? (
                  <>
                    {formattedStart && (
                      <div className="flex items-center gap-2">
                        <Calendar className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                        <span>
                          Ngày kích hoạt: <strong className="text-textPrimary">{formattedStart}</strong>
                        </span>
                      </div>
                    )}
                    {formattedExpiry && (
                      <div className="flex items-center gap-2">
                        <Clock className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                        <span>
                          Ngày hết hạn: <strong className="text-textPrimary">{formattedExpiry}</strong>
                          {expiryWarning.daysRemaining !== null && expiryWarning.daysRemaining > 0 && (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 font-bold text-[11px]">
                              Còn {expiryWarning.daysRemaining} ngày
                            </span>
                          )}
                        </span>
                      </div>
                    )}
                    {inGracePeriod && formattedGrace && (
                      <div className="flex items-center gap-2 text-amber-800">
                        <AlertCircle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                        <span>
                          Ân hạn đến: <strong>{formattedGrace}</strong>
                        </span>
                      </div>
                    )}
                    <p className="text-[11px] text-slate-500 pt-1">
                      {purchasedPlanCode === 'basic' && !isExpired
                        ? 'EduFlow không tự động trừ tiền gia hạn. Có thể nâng cấp từ BASIC lên PLUS bất kỳ lúc nào (khấu trừ giá trị BASIC chưa sử dụng).'
                        : 'EduFlow không tự động trừ tiền gia hạn. Khi gia hạn trước khi hết hạn, thời hạn mới được cộng nối tiếp vào ngày hết hạn hiện tại.'}
                    </p>
                  </>
                ) : isExpired && formattedExpiry ? (
                  <div className="flex items-center gap-2 text-rose-700">
                    <Clock className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      Gói trước đã hết hạn vào ngày <strong>{formattedExpiry}</strong>. Toàn bộ dữ liệu lớp học, giáo án và đề thi cũ vẫn được bảo toàn nguyên vẹn.
                    </span>
                  </div>
                ) : (
                  <p className="text-xs text-slate-600">
                    Gói FREE không giới hạn thời gian sử dụng cho các công cụ cơ bản.
                  </p>
                )}
              </div>
            </div>

            {/* 2. Khối hạn mức AI */}
            <div className="rounded-xl border border-slate-200/90 bg-slate-50/60 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-textPrimary flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-primary" />
                  <span>Hạn mức trợ lý AI</span>
                </span>
                <span className="text-[11px] text-textSecondary">
                  {aiMonthlyLimit > 0 ? 'Theo ngày & tháng (VN)' : 'Chưa kích hoạt ở gói FREE'}
                </span>
              </div>

              {aiDailyLimit === 0 && aiMonthlyLimit === 0 ? (
                <p className="text-xs text-slate-600 leading-relaxed">
                  Gói FREE hiện tại có <strong>0 lượt AI trả phí</strong>. Các công cụ nhập điểm, quản lý lớp và phân tích dữ liệu vẫn sử dụng bình thường không giới hạn lượt AI.
                </p>
              ) : (
                <div className="space-y-2.5 text-xs">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-textSecondary">Hôm nay</span>
                      <span className="font-semibold text-textPrimary">
                        Đã dùng {aiDailyUsed} / {aiDailyLimit} • Còn {aiDailyRemaining}
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-slate-200 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-primary transition-all"
                        style={{ width: `${dailyPercent}%` }}
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-textSecondary">Trong tháng</span>
                      <span className="font-semibold text-textPrimary">
                        Đã dùng {aiMonthlyUsed} / {aiMonthlyLimit} • Còn {aiMonthlyRemaining}
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-slate-200 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-emerald-600 transition-all"
                        style={{ width: `${monthlyPercent}%` }}
                      />
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-500 pt-0.5 leading-snug">
                    Mỗi tác vụ AI tính 1 đơn vị. Lượt ngày làm mới lúc <strong>00:00 (giờ VN)</strong>; lượt tháng làm mới ngày <strong>01 hàng tháng</strong>; không tự reset khi mua thêm thời hạn.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* 3. Phân nhóm chức năng theo quyền thực tế từ RPC */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 text-xs">
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5">
              <div className="font-bold text-textPrimary flex items-center justify-between">
                <span>Công cụ cơ bản</span>
                <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                  FREE
                </span>
              </div>
              <ul className="space-y-2">
                {FREE_ITEMS.map((item) => {
                  const allowed = hasFeature(item.code);
                  return (
                    <li key={item.code} className="flex items-start gap-2 text-slate-700">
                      <CheckCircle2
                        className={`h-3.5 w-3.5 shrink-0 mt-0.5 ${
                          allowed ? 'text-emerald-600' : 'text-slate-300'
                        }`}
                      />
                      <span>{item.label}</span>
                    </li>
                  );
                })}
              </ul>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5">
              <div className="font-bold text-textPrimary flex items-center justify-between">
                <span>Chuẩn bị bài dạy</span>
                <span className="text-[10px] px-2 py-0.5 rounded bg-blue-50 text-primary border border-blue-200">
                  BASIC
                </span>
              </div>
              <ul className="space-y-2">
                {BASIC_ITEMS.map((item) => {
                  const allowed = hasFeature(item.code);
                  return (
                    <li key={item.code} className="flex items-start gap-2 text-slate-700">
                      <CheckCircle2
                        className={`h-3.5 w-3.5 shrink-0 mt-0.5 ${
                          allowed ? 'text-primary' : 'text-slate-300'
                        }`}
                      />
                      <span>{item.label}</span>
                    </li>
                  );
                })}
              </ul>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5">
              <div className="font-bold text-textPrimary flex items-center justify-between">
                <span>Trợ lý giảng dạy nâng cao</span>
                <span className="text-[10px] px-2 py-0.5 rounded bg-primary text-white">
                  PLUS
                </span>
              </div>
              <ul className="space-y-2">
                {PLUS_ITEMS.map((item) => {
                  const allowed = hasFeature(item.code);
                  return (
                    <li key={item.code} className="flex items-start gap-2 text-slate-700">
                      <CheckCircle2
                        className={`h-3.5 w-3.5 shrink-0 mt-0.5 ${
                          allowed ? 'text-primary' : 'text-slate-300'
                        }`}
                      />
                      <span>{item.label}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>

          {/* 4. Lịch sử đăng ký & gia hạn gói */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <History className="h-4 w-4 text-primary" />
                <h3 className="text-sm font-bold text-textPrimary">Lịch sử đăng ký &amp; thay đổi gói</h3>
              </div>
              <span className="text-[11px] text-textSecondary">Tự động ghi nhận từ máy chủ</span>
            </div>

            {historyLoading ? (
              <p className="text-xs text-textSecondary">Đang tải lịch sử gói...</p>
            ) : historyRows.length === 0 ? (
              <p className="text-xs text-textSecondary bg-slate-50 rounded-xl p-3 border border-dashed border-slate-200">
                Chưa có bản ghi kích hoạt hoặc thay đổi gói nào cho tài khoản này.
              </p>
            ) : (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold">
                    <tr>
                      <th className="p-2.5">Thời gian</th>
                      <th className="p-2.5">Gói</th>
                      <th className="p-2.5">Thao tác</th>
                      <th className="p-2.5">Ghi chú</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {historyRows.map((row) => (
                      <tr key={row.id}>
                        <td className="p-2.5 whitespace-nowrap text-slate-600">
                          {formatDateVi(row.createdAt)}
                        </td>
                        <td className="p-2.5 font-bold uppercase text-primary">{row.planCode}</td>
                        <td className="p-2.5 font-semibold">{row.action}</td>
                        <td className="p-2.5 text-slate-700">{row.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* 5. Lịch sử đơn hàng thanh toán */}
      <div className="pt-2">
        <PaymentOrderHistory />
      </div>
    </section>
  );
};

export default MySubscriptionPanel;
