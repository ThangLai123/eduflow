import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  CreditCard,
  Info,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import {
  BILLING_CYCLE_OPTIONS,
  type BillingCycle,
  type PlanDefinition,
  type SubscriptionPlanCode,
} from '../../config/subscriptionPlans';
import { BILLING_CYCLE_MONTHS } from '../../utils/subscriptionDuration';
import {
  evaluateCheckoutAccess,
  formatVndAmount,
  formatVndCompact,
  getMyUpgradeQuote,
  initiatePayosCheckout,
  type CheckoutEligibility,
} from '../../services/paymentOrderService';
import {
  isTerminalPaymentStatus,
  type PaymentOrderRecord,
  type SubscriptionRequestType,
  type SubscriptionScope,
  type UpgradeQuoteResult,
} from '../../types/paymentOrder';
import { createClientRequestId } from '../../services/lessonPlanService';
import { PayosQrCheckoutPanel } from './PayosQrCheckoutPanel';
import { PaymentResultView } from './PaymentResultView';
import {
  previewPromotionServer,
  type ServerPromoPreviewResult,
} from '../../services/promotionAndCmsService';
import type { NavTab } from '../../types';

interface SubscriptionCheckoutViewProps {
  plan: PlanDefinition;
  billingCycle: BillingCycle;
  isPurchasable: boolean;
  cyclePurchasable?: boolean;
  orderCreationEnabled?: boolean;
  checkoutEligibility?: CheckoutEligibility | null;
  requestType: SubscriptionRequestType;
  teacherName?: string;
  teacherEmail?: string;
  currentPlanCode: SubscriptionPlanCode;
  currentPlanName: string;
  currentExpiresAt: string | null;
  hasTemporaryOverride?: boolean;
  onChangeBillingCycle: (cycle: BillingCycle) => void;
  onBack: () => void;
  onOrderCreated?: (order: PaymentOrderRecord) => void;
  onNavigate?: (tab: NavTab) => void;
  /** Hình thức: cá nhân (mặc định) hoặc nhóm tối đa 3 tài khoản */
  scope?: SubscriptionScope;
}

const PLUS_UPGRADE_BENEFITS = [
  'Toàn bộ quyền lợi BASIC',
  'Trợ lý thuyết giảng AI',
  'Hỏi đáp nhanh trên lớp',
  'Tạo đề kiểm tra thông minh',
  'Ma trận, đáp án và hướng dẫn chấm',
] as const;

function formatDateViShort(iso: string | null | undefined): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(d);
  } catch {
    return '';
  }
}

function formatRemainingDurationVi(
  remainingSeconds: number | null | undefined,
  expiryIso?: string | null
): string {
  let secs = typeof remainingSeconds === 'number' && Number.isFinite(remainingSeconds) ? remainingSeconds : null;
  if (secs === null && expiryIso) {
    const ms = new Date(expiryIso).getTime() - Date.now();
    secs = Number.isFinite(ms) ? Math.max(0, ms / 1000) : null;
  }
  if (secs === null) return '—';
  if (secs <= 0) return 'Đã hết hạn';

  const totalMinutes = Math.floor(secs / 60);
  const totalHours = Math.floor(totalMinutes / 60);
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;

  if (days >= 1) {
    return remHours > 0 ? `${days} ngày ${remHours} giờ` : `${days} ngày`;
  }
  if (totalHours >= 1) {
    return `${totalHours} giờ`;
  }
  return 'Dưới 1 giờ';
}

export const SubscriptionCheckoutView: React.FC<SubscriptionCheckoutViewProps> = ({
  plan,
  billingCycle,
  isPurchasable,
  cyclePurchasable = true,
  orderCreationEnabled = true,
  checkoutEligibility,
  requestType,
  currentPlanCode,
  currentPlanName,
  currentExpiresAt,
  hasTemporaryOverride = false,
  onChangeBillingCycle,
  onBack,
  onOrderCreated,
  onNavigate,
  scope = 'personal',
}) => {
  const isGroup = scope === 'group';
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [createdOrder, setCreatedOrder] = useState<PaymentOrderRecord | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => createClientRequestId());
  const [promoCodeInput, setPromoCodeInput] = useState('');
  const [appliedPromoCode, setAppliedPromoCode] = useState<string | null>(null);
  const [promoChecking, setPromoChecking] = useState(false);
  const [promoPreview, setPromoPreview] = useState<ServerPromoPreviewResult | null>(null);
  const [promoFeedback, setPromoFeedback] = useState<string | null>(null);

  const [serverQuote, setServerQuote] = useState<UpgradeQuoteResult | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState(false);
  const [quoteRetrySeed, setQuoteRetrySeed] = useState(0);
  const quoteSeqRef = useRef(0);

  const resolvedAmountVnd = useMemo(() => {
    if (billingCycle === 'monthly') return plan.priceMonthlyVnd ?? 0;
    if (billingCycle === 'quarterly') return plan.priceQuarterlyVnd ?? 0;
    return plan.priceYearlyVnd ?? 0;
  }, [plan, billingCycle]);

  const durationMonths = BILLING_CYCLE_MONTHS[billingCycle];
  const cycleLabel =
    billingCycle === 'monthly' ? '1 tháng' : billingCycle === 'quarterly' ? '3 tháng' : '1 năm';

  // Gói nhóm: hành động (mới / gia hạn / nâng cấp) do máy chủ quyết định qua báo giá
  const isUpgradeIntent =
    !isGroup &&
    (requestType === 'upgrade' ||
      (currentPlanCode === 'basic' && plan.code === 'plus' && Boolean(currentExpiresAt)));

  // Lấy báo giá xác thực từ Backend; chống response cũ ghi đè response mới bằng quoteSeqRef
  const loadServerQuote = useCallback(
    async (cycle: BillingCycle, promoCode: string | null) => {
      if (plan.code !== 'basic' && plan.code !== 'plus') return;
      const seq = ++quoteSeqRef.current;
      setQuoteLoading(true);
      setQuoteError(false);

      const res = await getMyUpgradeQuote({
        targetPlanCode: plan.code,
        billingCycle: cycle,
        promotionCode: promoCode,
        scope,
      });

      if (seq !== quoteSeqRef.current) return;
      setQuoteLoading(false);

      if (res.ok && res.data.ok) {
        setServerQuote(res.data);
        setQuoteError(false);
        if (promoCode && !res.data.promoApplied && res.data.promoErrorMessage) {
          setPromoFeedback(res.data.promoErrorMessage);
        } else if (res.data.promoApplied && res.data.promoDiscountVnd > 0) {
          setPromoFeedback(
            `Đã áp dụng ưu đãi "${res.data.promotionName || res.data.promotionCode}" (-${formatVndAmount(res.data.promoDiscountVnd)}).`
          );
        }
        return;
      }

      setServerQuote(null);
      if (!res.ok && res.errorCode === 'RPC_NOT_DEPLOYED' && !isUpgradeIntent && !isGroup) {
        // Fallback chỉ cho đăng ký mới/gia hạn ở môi trường chưa triển khai báo giá nâng cấp;
        // tuyệt đối KHÔNG fallback sang nguyên giá PLUS cho luồng nâng cấp BASIC -> PLUS.
        setQuoteError(false);
        return;
      }
      setQuoteError(true);
    },
    [plan.code, isUpgradeIntent, isGroup, scope]
  );

  useEffect(() => {
    void loadServerQuote(billingCycle, appliedPromoCode);
  }, [billingCycle, appliedPromoCode, quoteRetrySeed, loadServerQuote]);

  const isUpgradeFromActiveBasic =
    serverQuote?.actionType === 'upgrade' || isUpgradeIntent;
  const hasMissingGroupQuote = isGroup && !quoteLoading && !serverQuote;

  const isDowngradeFromActivePlus = serverQuote
    ? serverQuote.blockCode === 'DOWNGRADE_NOT_SUPPORTED'
    : !hasTemporaryOverride && currentPlanCode === 'plus' && plan.code === 'basic' && Boolean(currentExpiresAt);

  const hasValidQuote = Boolean(serverQuote && serverQuote.ok && !quoteError);
  const hasMissingRequiredUpgradeQuote = Boolean(
    isUpgradeFromActiveBasic && (quoteError || (!quoteLoading && !hasValidQuote))
  );

  const effectiveBasePriceVnd = serverQuote?.basePriceVnd ?? resolvedAmountVnd;
  const effectivePromoDiscountVnd = serverQuote
    ? serverQuote.promoDiscountVnd
    : !isUpgradeFromActiveBasic && promoPreview?.applied
      ? promoPreview.discountAmountVnd
      : 0;
  const effectiveProrationCreditVnd = serverQuote?.prorationCreditVnd ?? 0;
  const effectiveFinalAmountVnd = serverQuote
    ? serverQuote.finalAmountVnd
    : !isUpgradeFromActiveBasic && promoPreview && promoPreview.ok && promoPreview.applied
      ? promoPreview.finalAmountVnd
      : resolvedAmountVnd;

  const isQuoteBlocked = Boolean(
    isDowngradeFromActivePlus ||
    quoteError ||
    hasMissingRequiredUpgradeQuote ||
    hasMissingGroupQuote ||
    (serverQuote && !serverQuote.eligible) ||
    serverQuote?.hasPendingConflict
  );

  const checkoutAccess = useMemo(
    () =>
      evaluateCheckoutAccess({
        isPurchasable,
        cyclePurchasable,
        orderCreationEnabled,
        eligibility: checkoutEligibility,
        planCode: plan.code,
        billingCycle,
        amountVnd: effectiveFinalAmountVnd > 0 ? effectiveFinalAmountVnd : resolvedAmountVnd,
        scope,
      }),
    [
      isPurchasable,
      cyclePurchasable,
      orderCreationEnabled,
      checkoutEligibility,
      plan.code,
      billingCycle,
      effectiveFinalAmountVnd,
      resolvedAmountVnd,
      scope,
    ]
  );

  const effectiveCheckoutAllowed = serverQuote
    ? Boolean(serverQuote.ok && serverQuote.eligible && serverQuote.checkoutAllowed)
    : checkoutAccess.allowed;
  const effectiveCheckoutMode: 'public' | 'allowlist' | 'locked' = !effectiveCheckoutAllowed
    ? 'locked'
    : checkoutAccess.mode === 'allowlist' || !isPurchasable
      ? 'allowlist'
      : 'public';

  const handleCycleChange = (nextCycle: BillingCycle) => {
    if (nextCycle === billingCycle) return;
    onChangeBillingCycle(nextCycle);
    setIdempotencyKey(createClientRequestId());
    setErrorMessage(null);
    setCreatedOrder(null);
    setPromoPreview(null);
    if (!appliedPromoCode) {
      setPromoFeedback(null);
    }
  };

  const handleApplyPromoCode = async () => {
    if (plan.code !== 'basic' && plan.code !== 'plus') return;
    const normalized = promoCodeInput.trim().toUpperCase() || null;
    if (!normalized) {
      handleRemovePromoCode();
      return;
    }

    const seq = ++quoteSeqRef.current;
    setPromoChecking(true);
    setPromoFeedback(null);
    setErrorMessage(null);

    const quoteRes = await getMyUpgradeQuote({
      targetPlanCode: plan.code,
      billingCycle,
      promotionCode: normalized,
      scope,
    });

    if (seq !== quoteSeqRef.current) return;

    if (quoteRes.ok && quoteRes.data.ok) {
      setPromoChecking(false);
      setQuoteError(false);
      setServerQuote(quoteRes.data);
      setIdempotencyKey(createClientRequestId());
      // Mã nhập hợp lệ nhưng kém hơn ưu đãi tự động -> máy chủ đã chọn ưu đãi có lợi hơn (không cộng dồn)
      if (quoteRes.data.promoNote === 'BETTER_PROMO_APPLIED') {
        setAppliedPromoCode(null);
        setPromoFeedback(
          `${quoteRes.data.promoNoteMessage || 'Hệ thống đã áp dụng ưu đãi có lợi hơn.'} (${quoteRes.data.promotionName || ''} -${formatVndAmount(quoteRes.data.promoDiscountVnd)})`
        );
        return;
      }
      if (quoteRes.data.promoApplied && quoteRes.data.promoDiscountVnd > 0) {
        setAppliedPromoCode(normalized);
        setPromoFeedback(
          `Đã áp dụng ưu đãi "${quoteRes.data.promotionName || normalized}" (-${formatVndAmount(quoteRes.data.promoDiscountVnd)}).`
        );
      } else {
        setAppliedPromoCode(null);
        setPromoFeedback(
          quoteRes.data.promoErrorMessage || 'Mã ưu đãi chưa phù hợp cho chu kỳ này.'
        );
      }
      return;
    }

    if (!quoteRes.ok && quoteRes.errorCode === 'RPC_NOT_DEPLOYED' && !isUpgradeFromActiveBasic && !isGroup) {
      const res = await previewPromotionServer({
        planCode: plan.code,
        billingCycle,
        promotionCode: normalized,
        fallbackOriginalAmountVnd: resolvedAmountVnd,
      });
      if (seq !== quoteSeqRef.current) return;
      setPromoChecking(false);
      if (!res.ok || !res.applied) {
        setPromoPreview(null);
        setAppliedPromoCode(null);
        setPromoFeedback(res.message || 'Mã ưu đãi không hợp lệ.');
        return;
      }
      setPromoPreview(res);
      setAppliedPromoCode(normalized);
      setIdempotencyKey(createClientRequestId());
      setPromoFeedback(`Đã áp dụng ưu đãi "${res.promotionName}" (-${formatVndAmount(res.discountAmountVnd)}).`);
      return;
    }

    setPromoChecking(false);
    setServerQuote(null);
    setQuoteError(true);
    setPromoFeedback(null);
  };

  const handleRemovePromoCode = () => {
    setPromoCodeInput('');
    setAppliedPromoCode(null);
    setPromoPreview(null);
    setPromoFeedback(null);
    setIdempotencyKey(createClientRequestId());
    setQuoteRetrySeed((v) => v + 1);
  };

  const handleConfirmOrder = async () => {
    setErrorMessage(null);
    if (isDowngradeFromActivePlus) {
      setErrorMessage('Bạn có thể đăng ký BASIC sau khi gói PLUS hết hạn.');
      return;
    }
    if (quoteError || ((isUpgradeFromActiveBasic || isGroup) && !hasValidQuote)) {
      setErrorMessage('Chưa thể tính chi phí nâng cấp. Vui lòng thử lại.');
      return;
    }
    if (serverQuote && !serverQuote.eligible) {
      setErrorMessage(serverQuote.message || 'Không đủ điều kiện tạo đơn thanh toán cho chu kỳ này.');
      return;
    }
    if (serverQuote?.hasPendingConflict) {
      setErrorMessage(
        'Bạn đang có một đơn nâng cấp hoặc gia hạn chờ thanh toán. Vui lòng hoàn tất hoặc hủy đơn cũ trước.'
      );
      return;
    }
    if (!effectiveCheckoutAllowed) {
      setErrorMessage('Hệ thống chưa mở thanh toán thương mại cho gói/chu kỳ này.');
      return;
    }
    if (plan.code !== 'basic' && plan.code !== 'plus') return;

    setSubmitting(true);
    const effectiveReqType: SubscriptionRequestType = isUpgradeFromActiveBasic
      ? 'upgrade'
      : serverQuote?.actionType === 'renewal'
        ? 'renew'
        : requestType;

    const res = await initiatePayosCheckout({
      planCode: plan.code,
      billingCycle,
      requestType: effectiveReqType,
      idempotencyKey,
      promotionCode: serverQuote?.promoApplied
        ? serverQuote.promotionCode
        : promoPreview?.applied
          ? promoPreview.promotionCode
          : appliedPromoCode,
      promotionId: serverQuote?.promoApplied
        ? serverQuote.promotionId
        : promoPreview?.applied
          ? promoPreview.promotionId
          : null,
      scope,
      // Chỉ để máy chủ phát hiện báo giá đã thay đổi; số tiền thu luôn do máy chủ tính lại
      expectedAmountVnd: serverQuote?.ok && serverQuote.eligible ? serverQuote.finalAmountVnd : null,
    });
    setSubmitting(false);

    if (!res.ok) {
      setErrorMessage(res.message);
      if (res.errorCode === 'QUOTE_CHANGED') {
        setIdempotencyKey(createClientRequestId());
        setQuoteRetrySeed((v) => v + 1);
      }
      return;
    }

    setCreatedOrder(res.data);
    onOrderCreated?.(res.data);
  };

  if (createdOrder && isTerminalPaymentStatus(createdOrder.status)) {
    return (
      <PaymentResultView
        order={createdOrder}
        onOrderUpdated={setCreatedOrder}
        onBackToPricing={onBack}
        onNavigate={onNavigate}
      />
    );
  }

  if (createdOrder && (createdOrder.checkoutUrl || createdOrder.qrCode)) {
    return (
      <div className="max-w-4xl mx-auto space-y-4">
        <PayosQrCheckoutPanel
          order={createdOrder}
          onOrderUpdated={setCreatedOrder}
          onBackToSummary={() => {
            setCreatedOrder(null);
            setQuoteRetrySeed((v) => v + 1);
          }}
        />
      </div>
    );
  }

  const effectiveActionLabel = isUpgradeFromActiveBasic
    ? isGroup
      ? 'Nâng cấp'
      : 'Nâng cấp lên PLUS'
    : serverQuote?.actionType === 'renewal' || requestType === 'renew'
      ? 'Gia hạn'
      : 'Đăng ký mới';

  const projectedExpiryLabel = formatDateViShort(serverQuote?.projectedExpiresAt);
  const currentExpiryLabel = formatDateViShort(serverQuote?.currentExpiresAt || currentExpiresAt);
  const remainingDurationLabel = formatRemainingDurationVi(
    serverQuote?.remainingSeconds,
    serverQuote?.currentExpiresAt || currentExpiresAt
  );
  const benefitItems = isUpgradeFromActiveBasic ? [...PLUS_UPGRADE_BENEFITS] : plan.highlights;

  return (
    <div className="max-w-4xl mx-auto space-y-3 pb-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] sm:min-h-0 sm:h-9 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs sm:text-sm font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Quay lại bảng giá</span>
        </button>

        <span
          className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold inline-flex items-center gap-1.5 ${
            effectiveCheckoutAllowed
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-amber-50 border-amber-200 text-amber-800'
          }`}
        >
          {effectiveCheckoutAllowed ? <ShieldCheck className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
          <span>
            {effectiveCheckoutAllowed
              ? effectiveCheckoutMode === 'allowlist'
                ? 'Sẵn sàng thanh toán (Allowlist)'
                : 'Sẵn sàng thanh toán payOS'
              : 'Chưa mở thanh toán'}
          </span>
        </span>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-xs space-y-4">
        {/* 1. Tiêu đề & mô tả ngắn */}
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
              {isGroup
                ? `${effectiveActionLabel} ${plan.name}`
                : isUpgradeFromActiveBasic
                  ? 'Nâng cấp lên EduFlow PLUS'
                  : `Xác nhận ${effectiveActionLabel.toLowerCase()} EduFlow`}
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              {isGroup
                ? `Nhóm tối đa ${serverQuote?.seatLimit ?? 3} tài khoản · giá cố định cho cả nhóm · chu kỳ ${cycleLabel}.`
                : isUpgradeFromActiveBasic
                  ? 'Khấu trừ giá trị BASIC chưa sử dụng.'
                  : `Đăng ký chu kỳ ${cycleLabel} cho gói ${plan.name}.`}
            </p>
          </div>
          <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-bold">
            {effectiveActionLabel}
          </span>
        </div>

        {/* 2. Thông tin gói hiện tại (không lặp lại họ tên & email) */}
        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
          <div className="min-w-0">
            <p className="text-[11px] text-slate-500">Gói hiện tại</p>
            <p className="font-bold text-indigo-700 mt-0.5">
              {serverQuote?.currentPlanCode ? serverQuote.currentPlanCode.toUpperCase() : currentPlanCode.toUpperCase() || currentPlanName}
              {serverQuote?.currentSubscriptionScope === 'group' ? ' NHÓM' : ''}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-[11px] text-slate-500">Ngày hết hạn</p>
            <p className="font-semibold text-slate-900 mt-0.5">
              {currentExpiryLabel && currentPlanCode !== 'free' ? currentExpiryLabel : 'Không giới hạn'}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-[11px] text-slate-500">Thời gian còn lại</p>
            <p className="font-semibold text-slate-900 mt-0.5">
              {currentPlanCode !== 'free' && currentExpiryLabel ? remainingDurationLabel : '—'}
            </p>
          </div>
          <div className="min-w-0">
            <p className="text-[11px] text-slate-500">Giá trị được khấu trừ</p>
            <p className="font-bold text-primary mt-0.5 tabular-nums">
              {!isUpgradeFromActiveBasic
                ? '0 VND'
                : quoteLoading
                  ? 'Đang tính...'
                  : hasValidQuote
                    ? formatVndAmount(effectiveProrationCreditVnd)
                    : '—'}
            </p>
          </div>
        </div>

        {/* 3 & 4 & 5. Bố cục hai cột Desktop / một cột Mobile: Chu kỳ + Quyền lợi vs Tóm tắt thanh toán */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5">
          {/* Cột trái: Chu kỳ nâng cấp & Quyền lợi */}
          <div className="md:col-span-6 p-3.5 sm:p-4 rounded-xl border border-slate-200 space-y-3.5 min-w-0">
            <div className="space-y-1.5">
              <p className="text-xs font-bold text-slate-800">
                {isUpgradeFromActiveBasic ? 'Chu kỳ nâng cấp' : 'Chu kỳ sử dụng'}
              </p>
              <div className="grid grid-cols-3 gap-2">
                {BILLING_CYCLE_OPTIONS.map((opt) => {
                  const active = billingCycle === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => handleCycleChange(opt.value)}
                      className={`min-h-[44px] sm:min-h-0 sm:h-9 px-2 rounded-xl border text-xs font-bold transition cursor-pointer ${
                        active
                          ? 'border-primary bg-blue-50 text-primary shadow-2xs'
                          : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5 pt-1 border-t border-slate-100">
              <p className="text-xs font-bold text-slate-800">
                {plan.code === 'plus' ? 'Quyền lợi PLUS' : 'Quyền lợi gói'}
              </p>
              <ul className="space-y-1.5 text-xs text-slate-700">
                {benefitItems.map((h, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                    <span>{h}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Cột phải: Tóm tắt thanh toán */}
          <div className="md:col-span-6 p-3.5 sm:p-4 rounded-xl bg-slate-50/90 border border-slate-200 flex flex-col justify-between gap-3 min-w-0">
            <div className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900">Tóm tắt thanh toán</h3>
                {(quoteLoading || promoChecking) && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-primary font-semibold">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    Đang tính...
                  </span>
                )}
              </div>

              {/* Mã ưu đãi */}
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={promoCodeInput}
                    onChange={(e) => setPromoCodeInput(e.target.value.toUpperCase())}
                    placeholder="Mã ưu đãi (nếu có)"
                    aria-label="Mã ưu đãi"
                    className="flex-1 min-w-0 min-h-[40px] sm:min-h-0 sm:h-8 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-mono uppercase focus:border-primary focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={promoChecking || quoteLoading}
                    onClick={() => void handleApplyPromoCode()}
                    className="min-h-[40px] sm:min-h-0 sm:h-8 px-3 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-semibold disabled:opacity-50 shrink-0 cursor-pointer"
                  >
                    Áp dụng
                  </button>
                  {(appliedPromoCode || promoCodeInput.trim()) && (
                    <button
                      type="button"
                      disabled={promoChecking || quoteLoading}
                      onClick={handleRemovePromoCode}
                      aria-label="Xóa mã ưu đãi"
                      title="Xóa mã ưu đãi"
                      className="min-h-[40px] min-w-[40px] sm:min-h-0 sm:h-8 sm:w-8 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-600 inline-flex items-center justify-center shrink-0 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                {promoFeedback && (
                  <p
                    className={`text-[11px] font-medium ${
                      (serverQuote?.promoApplied || promoPreview?.applied) ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {promoFeedback}
                  </p>
                )}
              </div>

              {/* Chi tiết chi phí */}
              <div className="space-y-1.5 border-t border-slate-200 pt-2">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-600">Giá gói {plan.code.toUpperCase()}</span>
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {formatVndAmount(effectiveBasePriceVnd)}
                  </span>
                </div>

                {(isUpgradeFromActiveBasic || effectiveProrationCreditVnd > 0) && (
                  <div className="flex justify-between gap-2 text-primary font-semibold">
                    <span>Khấu trừ BASIC</span>
                    <span className="tabular-nums">
                      {quoteLoading
                        ? 'Đang tính...'
                        : hasValidQuote
                          ? `-${formatVndAmount(effectiveProrationCreditVnd)}`
                          : '—'}
                    </span>
                  </div>
                )}

                <div className="flex justify-between gap-2">
                  <span className="text-slate-600">
                    Mã ưu đãi{serverQuote?.promoApplied && serverQuote.promotionCode ? ` (${serverQuote.promotionCode})` : ''}
                  </span>
                  <span
                    className={`font-semibold tabular-nums ${
                      effectivePromoDiscountVnd > 0 ? 'text-emerald-700' : 'text-slate-500'
                    }`}
                  >
                    {effectivePromoDiscountVnd > 0
                      ? `-${formatVndAmount(effectivePromoDiscountVnd)}`
                      : 'Không áp dụng'}
                  </span>
                </div>

                <div className="flex justify-between gap-2">
                  <span className="text-slate-600">Thời hạn gói mới</span>
                  <span className="font-semibold text-slate-900">{cycleLabel}</span>
                </div>

                <div className="flex justify-between gap-2">
                  <span className="text-slate-600">Ngày hết hạn dự kiến</span>
                  <span className="font-semibold text-slate-900 text-right">
                    {quoteLoading
                      ? 'Đang tính...'
                      : hasValidQuote && projectedExpiryLabel
                        ? projectedExpiryLabel
                        : !isUpgradeFromActiveBasic
                          ? `${durationMonths} tháng từ khi kích hoạt`
                          : '—'}
                  </span>
                </div>
              </div>

              {/* Tổng thanh toán */}
              <div className="border-t border-slate-200 pt-2.5 flex items-baseline justify-between gap-2">
                <span className="text-xs font-bold text-slate-900">Tổng thanh toán</span>
                <span className="text-lg font-extrabold text-primary tabular-nums">
                  {quoteLoading
                    ? 'Đang tính...'
                    : hasMissingRequiredUpgradeQuote
                      ? '—'
                      : formatVndAmount(effectiveFinalAmountVnd)}
                </span>
              </div>

              {/* Cảnh báo khi báo giá nâng cấp lỗi / chưa tải được (tuyệt đối không hiện nguyên giá PLUS) */}
              {hasMissingRequiredUpgradeQuote && !quoteLoading && (
                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-[11px] flex items-center justify-between gap-2">
                  <div className="flex items-start gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span className="font-semibold">
                      Chưa thể tính chi phí nâng cấp. Vui lòng thử lại.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setQuoteRetrySeed((v) => v + 1)}
                    className="px-2 py-1 rounded border border-rose-300 bg-white hover:bg-rose-100 text-rose-800 font-bold shrink-0 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Thử lại</span>
                  </button>
                </div>
              )}
            </div>

            <div className="text-[11px] text-slate-500 flex items-start gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
              <span>Số tiền và thời hạn được xác thực trực tiếp phía máy chủ.</span>
            </div>
          </div>
        </div>

        {/* Cảnh báo hạ gói PLUS -> BASIC */}
        {isDowngradeFromActivePlus && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
            <Info className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Bạn có thể đăng ký BASIC sau khi gói PLUS hết hạn
              {currentExpiryLabel ? ` (${currentExpiryLabel})` : ''}.
            </span>
          </div>
        )}

        {/* Khấu trừ >= giá PLUS hoặc < 2.000đ */}
        {serverQuote &&
          !serverQuote.eligible &&
          (serverQuote.blockCode === 'CREDIT_EXCEEDS_TARGET' ||
            serverQuote.blockCode === 'ZERO_AMOUNT_UPGRADE' ||
            serverQuote.blockCode === 'BELOW_PAYOS_MIN') && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-2">
              <div className="flex items-start gap-2">
                <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <p className="font-bold">{serverQuote.message}</p>
                  {serverQuote.unusedExcessCreditVnd > 0 && (
                    <p className="text-amber-800">
                      Giá trị BASIC còn dư ước tính:{' '}
                      <strong>{formatVndAmount(serverQuote.unusedExcessCreditVnd)}</strong> (giá trị này không bị xóa).
                    </p>
                  )}
                </div>
              </div>
              {serverQuote.suggestedBillingCycles.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 pl-6">
                  {serverQuote.suggestedBillingCycles.map((cyc) => (
                    <button
                      key={cyc}
                      type="button"
                      onClick={() => handleCycleChange(cyc)}
                      className="min-h-[36px] px-3 py-1 rounded-lg bg-primary text-white text-xs font-bold hover:bg-primary-hover cursor-pointer"
                    >
                      Chọn chu kỳ {cyc === 'quarterly' ? '3 tháng' : cyc === 'yearly' ? '1 năm' : '1 tháng'}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

        {/* Đơn xung đột hoặc cần đối soát */}
        {serverQuote &&
          (serverQuote.blockCode === 'UNRECONCILED_PAYMENT_HISTORY' || serverQuote.hasPendingConflict) && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <span>
                {serverQuote.hasPendingConflict
                  ? 'Bạn đang có một đơn nâng cấp hoặc gia hạn chờ thanh toán. Vui lòng hoàn tất hoặc hủy đơn cũ trước khi tạo đơn mới.'
                  : serverQuote.message}
              </span>
            </div>
          )}

        {errorMessage && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* 6. Chân trang & Nút thanh toán */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-2 border-t border-slate-100">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
            <Clock className="w-3.5 h-3.5 shrink-0" />
            <span>
              {isUpgradeFromActiveBasic
                ? 'Giá nâng cấp được giữ cố định trong 30 phút sau khi tạo đơn.'
                : effectiveCheckoutAllowed
                  ? 'Thanh toán theo từng chu kỳ, không tự động gia hạn.'
                  : 'Thanh toán trực tuyến chưa mở cho lựa chọn này.'}
            </span>
          </div>

          <button
            type="button"
            disabled={!effectiveCheckoutAllowed || isQuoteBlocked || submitting || quoteLoading}
            onClick={() => void handleConfirmOrder()}
            className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl bg-primary hover:bg-primary-hover disabled:bg-slate-200 disabled:text-slate-500 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed transition"
          >
            {isUpgradeFromActiveBasic ? <Sparkles className="w-4 h-4 shrink-0" /> : <CreditCard className="w-4 h-4 shrink-0" />}
            <span>
              {isDowngradeFromActivePlus
                ? 'Chờ hết hạn PLUS để đăng ký BASIC'
                : quoteLoading
                  ? 'Đang tính...'
                  : hasMissingRequiredUpgradeQuote
                    ? 'Chưa thể tính chi phí nâng cấp'
                    : serverQuote && !serverQuote.eligible
                      ? 'Chọn chu kỳ phù hợp để nâng cấp'
                      : serverQuote?.hasPendingConflict
                        ? 'Cần xử lý đơn chờ thanh toán'
                        : !effectiveCheckoutAllowed
                          ? 'Chưa mở thanh toán'
                          : submitting
                            ? 'Đang tạo thanh toán...'
                            : isUpgradeFromActiveBasic
                              ? 'Thanh toán nâng cấp'
                              : `Thanh toán ${formatVndCompact(effectiveFinalAmountVnd)}`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
