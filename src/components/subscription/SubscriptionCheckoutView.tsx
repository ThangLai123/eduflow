import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  CreditCard,
  FileText,
  Info,
  Loader2,
  Lock,
  ShieldCheck,
  Sparkles,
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
  checkoutEligibility?: CheckoutEligibility | null;
  requestType: SubscriptionRequestType;
  teacherName: string;
  teacherEmail: string;
  currentPlanCode: SubscriptionPlanCode;
  currentPlanName: string;
  currentExpiresAt: string | null;
  hasTemporaryOverride?: boolean;
  onChangeBillingCycle: (cycle: BillingCycle) => void;
  onBack: () => void;
  onOrderCreated?: (order: PaymentOrderRecord) => void;
  onNavigate?: (tab: NavTab) => void;
}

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

export const SubscriptionCheckoutView: React.FC<SubscriptionCheckoutViewProps> = ({
  plan,
  billingCycle,
  isPurchasable,
  checkoutEligibility,
  requestType,
  teacherName,
  teacherEmail,
  currentPlanCode,
  currentPlanName,
  currentExpiresAt,
  hasTemporaryOverride = false,
  onChangeBillingCycle,
  onBack,
  onOrderCreated,
  onNavigate,
}) => {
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

  const resolvedAmountVnd = useMemo(() => {
    if (billingCycle === 'monthly') return plan.priceMonthlyVnd ?? 0;
    if (billingCycle === 'quarterly') return plan.priceQuarterlyVnd ?? 0;
    return plan.priceYearlyVnd ?? 0;
  }, [plan, billingCycle]);

  const durationMonths = BILLING_CYCLE_MONTHS[billingCycle];
  const cycleLabel =
    billingCycle === 'monthly' ? '1 tháng' : billingCycle === 'quarterly' ? '3 tháng' : '1 năm (12 tháng)';

  // Lấy báo giá chính thức phía server (bao gồm khấu trừ BASIC còn lại + ưu đãi hợp lệ)
  const loadServerQuote = useCallback(
    async (cycle: BillingCycle, promoCode: string | null) => {
      if (plan.code !== 'basic' && plan.code !== 'plus') return;
      setQuoteLoading(true);
      const res = await getMyUpgradeQuote({
        targetPlanCode: plan.code,
        billingCycle: cycle,
        promotionCode: promoCode,
      });
      setQuoteLoading(false);
      if (res.ok && res.data.ok) {
        setServerQuote(res.data);
        if (promoCode && !res.data.promoApplied && res.data.promoErrorMessage) {
          setPromoFeedback(res.data.promoErrorMessage);
        } else if (res.data.promoApplied && res.data.promoDiscountVnd > 0) {
          setPromoFeedback(
            `Đã áp dụng ưu đãi "${res.data.promotionName || res.data.promotionCode}" (-${formatVndAmount(res.data.promoDiscountVnd)}).`
          );
        }
      } else {
        setServerQuote(null);
      }
    },
    [plan.code]
  );

  useEffect(() => {
    void loadServerQuote(billingCycle, appliedPromoCode);
  }, [billingCycle, appliedPromoCode, loadServerQuote]);

  const isUpgradeFromActiveBasic =
    (serverQuote?.actionType === 'upgrade') ||
    (currentPlanCode === 'basic' && plan.code === 'plus' && Boolean(currentExpiresAt));

  const isDowngradeFromActivePlus =
    (serverQuote?.blockCode === 'DOWNGRADE_NOT_SUPPORTED') ||
    (!hasTemporaryOverride && currentPlanCode === 'plus' && plan.code === 'basic' && Boolean(currentExpiresAt));

  const effectiveBasePriceVnd = serverQuote?.basePriceVnd ?? resolvedAmountVnd;
  const effectivePromoDiscountVnd = serverQuote
    ? serverQuote.promoDiscountVnd
    : promoPreview?.applied
      ? promoPreview.discountAmountVnd
      : 0;
  const effectiveProrationCreditVnd = serverQuote?.prorationCreditVnd ?? 0;
  const effectiveFinalAmountVnd = serverQuote
    ? serverQuote.finalAmountVnd
    : promoPreview && promoPreview.ok && promoPreview.applied
      ? promoPreview.finalAmountVnd
      : resolvedAmountVnd;

  const isQuoteBlocked = Boolean(
    isDowngradeFromActivePlus ||
    (serverQuote && !serverQuote.eligible) ||
    serverQuote?.hasPendingConflict
  );

  const checkoutAccess = useMemo(
    () =>
      evaluateCheckoutAccess({
        isPurchasable,
        eligibility: checkoutEligibility,
        planCode: plan.code,
        billingCycle,
        amountVnd: effectiveFinalAmountVnd > 0 ? effectiveFinalAmountVnd : resolvedAmountVnd,
      }),
    [isPurchasable, checkoutEligibility, plan.code, billingCycle, effectiveFinalAmountVnd, resolvedAmountVnd]
  );

  const handleCycleChange = (nextCycle: BillingCycle) => {
    onChangeBillingCycle(nextCycle);
    setIdempotencyKey(createClientRequestId());
    setErrorMessage(null);
    setCreatedOrder(null);
    setPromoPreview(null);
    setPromoFeedback(null);
  };

  const handleApplyPromoCode = async () => {
    if (plan.code !== 'basic' && plan.code !== 'plus') return;
    const normalized = promoCodeInput.trim().toUpperCase() || null;
    setPromoChecking(true);
    setPromoFeedback(null);

    // Ưu tiên tính trực tiếp qua get_my_upgrade_quote (đồng bộ cả ưu đãi + khấu trừ BASIC)
    const quoteRes = await getMyUpgradeQuote({
      targetPlanCode: plan.code,
      billingCycle,
      promotionCode: normalized,
    });
    if (quoteRes.ok && quoteRes.data.ok) {
      setPromoChecking(false);
      setServerQuote(quoteRes.data);
      setAppliedPromoCode(normalized);
      setIdempotencyKey(createClientRequestId());
      if (quoteRes.data.promoApplied && quoteRes.data.promoDiscountVnd > 0) {
        setPromoFeedback(
          `Đã áp dụng ưu đãi "${quoteRes.data.promotionName}" (-${formatVndAmount(quoteRes.data.promoDiscountVnd)}).`
        );
      } else if (quoteRes.data.promoErrorMessage) {
        setPromoFeedback(quoteRes.data.promoErrorMessage);
      } else {
        setPromoFeedback('Chưa có chương trình ưu đãi phù hợp cho chu kỳ này.');
      }
      return;
    }

    // Fallback cho môi trường chưa áp dụng Migration 14
    const res = await previewPromotionServer({
      planCode: plan.code,
      billingCycle,
      promotionCode: normalized,
      fallbackOriginalAmountVnd: resolvedAmountVnd,
    });
    setPromoChecking(false);
    if (!res.ok) {
      setPromoPreview(null);
      setPromoFeedback(res.message || 'Mã ưu đãi không hợp lệ.');
      return;
    }
    if (!res.applied) {
      setPromoPreview(null);
      setPromoFeedback('Chưa có chương trình ưu đãi phù hợp cho chu kỳ này.');
      return;
    }
    setPromoPreview(res);
    setAppliedPromoCode(normalized);
    setIdempotencyKey(createClientRequestId());
    setPromoFeedback(`Đã áp dụng ưu đãi "${res.promotionName}" (-${formatVndAmount(res.discountAmountVnd)}).`);
  };

  const handleConfirmOrder = async () => {
    setErrorMessage(null);
    if (isDowngradeFromActivePlus) {
      setErrorMessage('Bạn có thể đăng ký BASIC sau khi gói PLUS hết hạn.');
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
    if (!checkoutAccess.allowed) {
      setErrorMessage(
        'Hệ thống chưa mở thanh toán thương mại cho gói/chu kỳ này. Chỉ tài khoản được cấp quyền kiểm thử hợp lệ mới có thể tạo đơn thanh toán.'
      );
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
    });
    setSubmitting(false);

    if (!res.ok) {
      setErrorMessage(res.message);
      return;
    }

    setCreatedOrder(res.data);
    onOrderCreated?.(res.data);
  };

  // Khi đơn hàng đã đạt trạng thái kết thúc hoặc chờ đối soát -> hiển thị màn hình kết quả xác thực từ máy chủ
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

  // Khi đơn pending đã có phiên thanh toán payOS thật -> hiển thị màn hình VietQR
  if (createdOrder && (createdOrder.checkoutUrl || createdOrder.qrCode)) {
    return (
      <div className="max-w-4xl mx-auto space-y-4">
        <PayosQrCheckoutPanel
          order={createdOrder}
          onOrderUpdated={setCreatedOrder}
          onBackToSummary={() => setCreatedOrder(null)}
        />
      </div>
    );
  }

  const effectiveActionLabel = isUpgradeFromActiveBasic
    ? 'Nâng cấp lên PLUS'
    : serverQuote?.actionType === 'renewal' || requestType === 'renew'
      ? 'Gia hạn'
      : 'Đăng ký mới';

  const projectedExpiryLabel = formatDateViShort(serverQuote?.projectedExpiresAt);
  const currentExpiryLabel = formatDateViShort(serverQuote?.currentExpiresAt || currentExpiresAt);

  return (
    <div className="max-w-4xl mx-auto space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] sm:min-h-0 sm:h-9 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs sm:text-sm font-bold text-slate-700 inline-flex items-center gap-2 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Quay lại bảng giá</span>
        </button>

        <span
          className={`px-3 py-1 rounded-full border text-xs font-bold inline-flex items-center gap-1.5 ${
            checkoutAccess.allowed
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-amber-50 border-amber-200 text-amber-800'
          }`}
        >
          {checkoutAccess.allowed ? <ShieldCheck className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
          <span>
            {checkoutAccess.mode === 'allowlist'
              ? 'Kiểm thử payOS giới hạn (Allowlist)'
              : checkoutAccess.mode === 'public'
                ? 'Sẵn sàng thanh toán payOS'
                : 'Chưa mở thanh toán thương mại'}
          </span>
        </span>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4">
        <div>
          <h2 className="text-lg sm:text-xl font-extrabold text-slate-900">
            {isUpgradeFromActiveBasic ? 'Nâng cấp gói lên EduFlow PLUS' : `Xác nhận ${effectiveActionLabel.toLowerCase()} EduFlow`}
          </h2>
          {isUpgradeFromActiveBasic && (
            <p className="text-xs text-primary font-medium mt-1">
              Giá trị còn lại của gói BASIC được khấu trừ vào chi phí nâng cấp PLUS.
            </p>
          )}
        </div>

        {/* 1. Thông tin tài khoản */}
        <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
          <div>
            <p className="text-slate-500">Giáo viên</p>
            <p className="font-bold text-slate-900 break-words">{teacherName || 'Giáo viên EduFlow'}</p>
          </div>
          <div>
            <p className="text-slate-500">Email tài khoản</p>
            <p className="font-semibold text-slate-800 break-all">{teacherEmail || '—'}</p>
          </div>
          <div>
            <p className="text-slate-500">Gói hiện tại</p>
            <p className="font-bold text-indigo-700">
              {serverQuote?.currentPlanName || currentPlanName}
              {currentExpiryLabel && currentPlanCode !== 'free' ? ` (đến ${currentExpiryLabel})` : ''}
            </p>
          </div>
        </div>

        {/* 2. Chọn chu kỳ & Tóm tắt thanh toán */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-6 p-4 rounded-xl border border-slate-200 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">Gói: {plan.name}</h3>
              <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-bold">
                {effectiveActionLabel}
              </span>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-slate-600">Chọn chu kỳ mới:</p>
              <div className="grid grid-cols-3 gap-2">
                {BILLING_CYCLE_OPTIONS.map((opt) => {
                  const active = billingCycle === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => handleCycleChange(opt.value)}
                      className={`min-h-[44px] px-2 py-2 rounded-xl border text-xs font-bold transition cursor-pointer ${
                        active
                          ? 'border-indigo-600 bg-indigo-50 text-indigo-700'
                          : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5 pt-1">
              <p className="text-xs font-semibold text-slate-600">Quyền lợi chính:</p>
              <ul className="space-y-1 text-xs text-slate-700">
                {plan.highlights.map((h, i) => (
                  <li key={i} className="flex items-start gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                    <span>{h}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="md:col-span-6 p-4 rounded-xl bg-indigo-50/50 border border-indigo-200 flex flex-col justify-between gap-3">
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">Tóm tắt thanh toán</h3>
                {quoteLoading && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-primary font-medium">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    Đang tính...
                  </span>
                )}
              </div>

              {isUpgradeFromActiveBasic && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-600">Gói hiện tại</span>
                  <span className="font-semibold text-slate-800">{serverQuote?.currentPlanName || 'BASIC'}</span>
                </div>
              )}

              <div className="flex justify-between gap-2">
                <span className="text-slate-600">{isUpgradeFromActiveBasic ? 'Gói nâng cấp' : 'Gói dịch vụ'}</span>
                <span className="font-bold text-slate-900">{plan.name}</span>
              </div>

              <div className="flex justify-between gap-2">
                <span className="text-slate-600">Chu kỳ mới</span>
                <span className="font-bold text-slate-900">{cycleLabel}</span>
              </div>

              <div className="flex justify-between gap-2">
                <span className="text-slate-600">Thời hạn dự kiến</span>
                <span className="font-semibold text-slate-800 text-right">
                  {projectedExpiryLabel
                    ? `Đến ${projectedExpiryLabel} (${durationMonths} tháng)`
                    : `${durationMonths} tháng kể từ khi kích hoạt`}
                </span>
              </div>

              {/* Ô nhập mã ưu đãi (kiểm tra & tính giá từ máy chủ) */}
              <div className="pt-1.5 space-y-1.5">
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={promoCodeInput}
                    onChange={(e) => setPromoCodeInput(e.target.value.toUpperCase())}
                    placeholder="Nhập mã ưu đãi (nếu có)"
                    className="flex-1 min-h-[40px] sm:min-h-0 sm:h-8 rounded-lg border border-indigo-200 bg-white px-2.5 text-xs font-mono uppercase focus:border-indigo-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={promoChecking}
                    onClick={() => void handleApplyPromoCode()}
                    className="min-h-[40px] sm:min-h-0 sm:h-8 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    {promoChecking ? 'Kiểm tra...' : 'Áp dụng'}
                  </button>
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

              {/* Chi tiết giá: Giá gói mới -> Ưu đãi -> Khấu trừ BASIC -> Tổng thanh toán */}
              <div className="space-y-1.5 border-t border-indigo-200/70 pt-2">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-600">Giá gói {plan.code.toUpperCase()}</span>
                  <span className="font-semibold text-slate-900">{formatVndAmount(effectiveBasePriceVnd)}</span>
                </div>

                {effectivePromoDiscountVnd > 0 && (
                  <div className="flex justify-between gap-2 text-emerald-700 font-semibold">
                    <span>Ưu đãi{serverQuote?.promotionCode ? ` (${serverQuote.promotionCode})` : ''}</span>
                    <span>-{formatVndAmount(effectivePromoDiscountVnd)}</span>
                  </div>
                )}

                {effectiveProrationCreditVnd > 0 && (
                  <div className="flex justify-between gap-2 text-primary font-semibold">
                    <span>Khấu trừ BASIC còn lại</span>
                    <span>-{formatVndAmount(effectiveProrationCreditVnd)}</span>
                  </div>
                )}
              </div>

              <div className="border-t border-indigo-200 pt-2.5 flex items-baseline justify-between gap-2">
                <span className="text-xs font-bold text-slate-800">Tổng thanh toán</span>
                <span className="text-lg font-extrabold text-indigo-700 tabular-nums">
                  {formatVndAmount(effectiveFinalAmountVnd)}
                </span>
              </div>
            </div>

            <div className="text-[11px] text-slate-600 flex items-start gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-indigo-600 shrink-0 mt-0.5" />
              <span>Số tiền chính thức và giá trị khấu trừ được xác thực hoàn toàn phía máy chủ.</span>
            </div>
          </div>
        </div>

        {/* Cảnh báo hạ gói PLUS -> BASIC */}
        {isDowngradeFromActivePlus && (
          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
            <Info className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Bạn có thể đăng ký BASIC sau khi gói PLUS hết hạn
              {currentExpiryLabel ? ` (${currentExpiryLabel})` : ''}.
            </span>
          </div>
        )}

        {/* Trường hợp giá trị BASIC còn lại >= giá PLUS hoặc thấp hơn ngưỡng payOS 2.000đ */}
        {serverQuote &&
          !serverQuote.eligible &&
          (serverQuote.blockCode === 'CREDIT_EXCEEDS_TARGET' ||
            serverQuote.blockCode === 'ZERO_AMOUNT_UPGRADE' ||
            serverQuote.blockCode === 'BELOW_PAYOS_MIN') && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-2.5">
              <div className="flex items-start gap-2">
                <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-bold">{serverQuote.message}</p>
                  {serverQuote.unusedExcessCreditVnd > 0 && (
                    <p className="text-amber-800">
                      Giá trị BASIC còn dư ước tính: <strong>{formatVndAmount(serverQuote.unusedExcessCreditVnd)}</strong> (hệ thống không xóa phần chênh lệch này).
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
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-bold hover:bg-primary-hover cursor-pointer"
                    >
                      Chọn chu kỳ {cyc === 'quarterly' ? '3 tháng' : cyc === 'yearly' ? '1 năm' : '1 tháng'}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

        {/* Cảnh báo lịch sử cũ cần đối soát hoặc có đơn pending xung đột */}
        {serverQuote &&
          (serverQuote.blockCode === 'UNRECONCILED_PAYMENT_HISTORY' || serverQuote.hasPendingConflict) && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <span>
                {serverQuote.hasPendingConflict
                  ? 'Bạn đang có một đơn nâng cấp hoặc gia hạn chờ thanh toán. Vui lòng hoàn tất hoặc hủy đơn cũ trước khi tạo đơn mới.'
                  : serverQuote.message}
              </span>
            </div>
          )}

        {/* Khu vực điều khoản & chính sách (dự thảo) */}
        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
            <FileText className="w-3.5 h-3.5 text-slate-500" />
            Thanh toán theo từng chu kỳ, không tự động gia hạn hoặc trừ tiền.
          </span>
          <span className="text-slate-500">Điều khoản &amp; Chính sách thanh toán (Dự thảo)</span>
        </div>

        {errorMessage && (
          <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex items-center gap-1.5 text-xs text-slate-500">
            <Clock className="w-4 h-4 shrink-0" />
            <span>
              {isUpgradeFromActiveBasic
                ? 'Báo giá nâng cấp được cố định trong 30 phút sau khi tạo đơn.'
                : checkoutAccess.mode === 'allowlist'
                  ? `Phiên kiểm thử payOS được cấp quyền (còn ${checkoutEligibility?.remainingOrders ?? 1} đơn thử).`
                  : checkoutAccess.mode === 'public'
                    ? 'Đơn hàng có hiệu lực thanh toán trong 24 giờ sau khi tạo.'
                    : 'Thanh toán thương mại chưa mở cho gói hoặc chu kỳ này.'}
            </span>
          </div>

          <button
            type="button"
            disabled={!checkoutAccess.allowed || isQuoteBlocked || submitting || quoteLoading}
            onClick={() => void handleConfirmOrder()}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-primary hover:bg-primary-hover disabled:bg-slate-300 disabled:text-slate-600 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 cursor-pointer disabled:cursor-not-allowed"
          >
            {isUpgradeFromActiveBasic ? <Sparkles className="w-4 h-4" /> : <CreditCard className="w-4 h-4" />}
            <span>
              {isDowngradeFromActivePlus
                ? 'Chờ hết hạn PLUS để đăng ký BASIC'
                : serverQuote && !serverQuote.eligible
                  ? 'Chọn chu kỳ phù hợp để nâng cấp'
                  : !checkoutAccess.allowed
                    ? 'Chưa mở thanh toán'
                    : submitting
                      ? 'Đang khởi tạo mã VietQR payOS...'
                      : isUpgradeFromActiveBasic
                        ? `Nâng cấp lên PLUS • ${formatVndCompact(effectiveFinalAmountVnd)}`
                        : `Thanh toán ${formatVndCompact(effectiveFinalAmountVnd)}`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
