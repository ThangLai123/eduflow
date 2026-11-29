import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  CreditCard,
  FileText,
  Info,
  Lock,
  ShieldCheck,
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
  initiatePayosCheckout,
  type CheckoutEligibility,
} from '../../services/paymentOrderService';
import {
  isTerminalPaymentStatus,
  type PaymentOrderRecord,
  type SubscriptionRequestType,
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
  onChangeBillingCycle: (cycle: BillingCycle) => void;
  onBack: () => void;
  onOrderCreated?: (order: PaymentOrderRecord) => void;
  onNavigate?: (tab: NavTab) => void;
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
  const [promoChecking, setPromoChecking] = useState(false);
  const [promoPreview, setPromoPreview] = useState<ServerPromoPreviewResult | null>(null);
  const [promoFeedback, setPromoFeedback] = useState<string | null>(null);

  const resolvedAmountVnd = useMemo(() => {
    if (billingCycle === 'monthly') return plan.priceMonthlyVnd ?? 0;
    if (billingCycle === 'quarterly') return plan.priceQuarterlyVnd ?? 0;
    return plan.priceYearlyVnd ?? 0;
  }, [plan, billingCycle]);

  const durationMonths = BILLING_CYCLE_MONTHS[billingCycle];
  const cycleLabel =
    billingCycle === 'monthly' ? '1 tháng' : billingCycle === 'quarterly' ? '3 tháng' : '1 năm (12 tháng)';

  const isUpgradeFromActiveBasic =
    currentPlanCode === 'basic' && plan.code === 'plus' && Boolean(currentExpiresAt);
  const isDowngradeFromActivePlus =
    currentPlanCode === 'plus' && plan.code === 'basic' && Boolean(currentExpiresAt);
  const isPolicyBlocked = isUpgradeFromActiveBasic || isDowngradeFromActivePlus;

  const checkoutAccess = useMemo(
    () =>
      evaluateCheckoutAccess({
        isPurchasable,
        eligibility: checkoutEligibility,
        planCode: plan.code,
        billingCycle,
        amountVnd: resolvedAmountVnd,
      }),
    [isPurchasable, checkoutEligibility, plan.code, billingCycle, resolvedAmountVnd]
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
    setPromoChecking(true);
    setPromoFeedback(null);
    const res = await previewPromotionServer({
      planCode: plan.code,
      billingCycle,
      promotionCode: promoCodeInput.trim() || null,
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
    setIdempotencyKey(createClientRequestId());
    setPromoFeedback(`Đã áp dụng ưu đãi "${res.promotionName}" (-${formatVndAmount(res.discountAmountVnd)}).`);
  };

  const effectiveFinalAmountVnd =
    promoPreview && promoPreview.ok && promoPreview.applied
      ? promoPreview.finalAmountVnd
      : resolvedAmountVnd;

  const handleConfirmOrder = async () => {
    setErrorMessage(null);
    if (isUpgradeFromActiveBasic) {
      setErrorMessage(
        'Chính sách nâng cấp giữa kỳ từ BASIC lên PLUS đang chờ phê duyệt, chưa mở thu tiền tự động.'
      );
      return;
    }
    if (isDowngradeFromActivePlus) {
      setErrorMessage(
        'Tài khoản đang dùng PLUS còn hiệu lực. Vui lòng chờ hết hạn PLUS trước khi đăng ký BASIC để không mất thời gian đã mua.'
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
    const res = await initiatePayosCheckout({
      planCode: plan.code,
      billingCycle,
      requestType,
      idempotencyKey,
      promotionCode: promoPreview?.applied ? promoPreview.promotionCode : promoCodeInput.trim() || null,
      promotionId: promoPreview?.applied ? promoPreview.promotionId : null,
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

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-sm font-bold text-slate-700 inline-flex items-center gap-2"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Quay lại bảng giá</span>
        </button>

        <span
          className={`px-3 py-1.5 rounded-full border text-xs font-bold inline-flex items-center gap-1.5 ${
            checkoutAccess.allowed
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-amber-50 border-amber-200 text-amber-800'
          }`}
        >
          {checkoutAccess.allowed ? (
            <ShieldCheck className="w-3.5 h-3.5" />
          ) : (
            <Lock className="w-3.5 h-3.5" />
          )}
          <span>
            {checkoutAccess.mode === 'allowlist'
              ? 'Kiểm thử payOS giới hạn (Allowlist)'
              : checkoutAccess.mode === 'public'
                ? 'Sẵn sàng thanh toán payOS'
                : 'Chưa mở thanh toán thương mại'}
          </span>
        </span>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
        <div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900">
            Xác nhận đăng ký gói EduFlow
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            Kiểm tra kỹ thông tin tài khoản, chu kỳ và quyền lợi trước khi xác nhận đơn hàng. Gói chỉ được kích hoạt sau khi giao dịch được xác thực phía máy chủ.
          </p>
        </div>

        {/* 1. Thông tin tài khoản */}
        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Thông tin tài khoản giáo viên (cố định theo phiên đăng nhập)
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
            <div>
              <p className="text-xs text-slate-500">Họ và tên</p>
              <p className="font-bold text-slate-900 break-words">{teacherName || 'Giáo viên EduFlow'}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Email tài khoản</p>
              <p className="font-semibold text-slate-800 break-all">{teacherEmail || '—'}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Gói hiệu lực hiện tại</p>
              <p className="font-bold text-indigo-700">{currentPlanName}</p>
            </div>
          </div>
        </div>

        {/* 2. Thông tin gói đăng ký & Chọn chu kỳ */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-7 p-4 rounded-xl border border-slate-200 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-slate-900">Gói đăng ký: {plan.name}</h3>
              <span className="px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-bold">
                {requestType === 'renew' ? 'Gia hạn' : requestType === 'upgrade' ? 'Nâng cấp' : 'Đăng ký mới'}
              </span>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-slate-600">Chọn chu kỳ sử dụng:</p>
              <div className="grid grid-cols-3 gap-2">
                {BILLING_CYCLE_OPTIONS.map((opt) => {
                  const active = billingCycle === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => handleCycleChange(opt.value)}
                      className={`min-h-[44px] px-2.5 py-2 rounded-xl border text-xs font-bold transition ${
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
              <p className="text-xs font-semibold text-slate-600">Quyền lợi chính được mở khóa:</p>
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

          <div className="md:col-span-5 p-4 rounded-xl bg-indigo-50/50 border border-indigo-200 flex flex-col justify-between gap-3">
            <div className="space-y-2.5 text-sm">
              <h3 className="text-sm font-bold text-slate-900">Tóm tắt thanh toán</h3>
              <div className="flex justify-between gap-2 text-xs">
                <span className="text-slate-600">Gói dịch vụ</span>
                <span className="font-bold text-slate-900">{plan.name}</span>
              </div>
              <div className="flex justify-between gap-2 text-xs">
                <span className="text-slate-600">Chu kỳ</span>
                <span className="font-bold text-slate-900">{cycleLabel}</span>
              </div>
              <div className="flex justify-between gap-2 text-xs">
                <span className="text-slate-600">Thời hạn dự kiến</span>
                <span className="font-semibold text-slate-800 text-right">
                  {durationMonths} tháng kể từ khi kích hoạt thành công
                </span>
              </div>
              <div className="flex justify-between gap-2 text-xs">
                <span className="text-slate-600">Chính sách gia hạn</span>
                <span className="font-semibold text-slate-800 text-right">
                  Thanh toán theo từng chu kỳ (không tự trừ tiền)
                </span>
              </div>
              {/* Ô nhập mã ưu đãi (kiểm tra & tính giá từ máy chủ) */}
              <div className="pt-1 space-y-1.5">
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={promoCodeInput}
                    onChange={(e) => setPromoCodeInput(e.target.value.toUpperCase())}
                    placeholder="Nhập mã ưu đãi (nếu có)"
                    className="flex-1 h-8 rounded-lg border border-indigo-200 bg-white px-2.5 text-xs font-mono uppercase focus:border-indigo-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={promoChecking}
                    onClick={() => void handleApplyPromoCode()}
                    className="h-8 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    {promoChecking ? 'Kiểm tra...' : 'Áp dụng'}
                  </button>
                </div>
                {promoFeedback && (
                  <p
                    className={`text-[11px] font-medium ${
                      promoPreview?.applied ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {promoFeedback}
                  </p>
                )}
              </div>

              {promoPreview?.applied && promoPreview.discountAmountVnd > 0 && (
                <div className="space-y-1 text-xs border-t border-indigo-200/70 pt-2">
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-600">Giá gốc</span>
                    <span className="text-slate-500 line-through">{formatVndAmount(promoPreview.originalAmountVnd)}</span>
                  </div>
                  <div className="flex justify-between gap-2 text-emerald-700 font-semibold">
                    <span>Giảm ưu đãi</span>
                    <span>-{formatVndAmount(promoPreview.discountAmountVnd)}</span>
                  </div>
                </div>
              )}

              <div className="border-t border-indigo-200 pt-2.5 flex items-baseline justify-between gap-2">
                <span className="text-xs font-bold text-slate-700">Tổng thanh toán</span>
                <span className="text-lg font-extrabold text-indigo-700">
                  {formatVndAmount(effectiveFinalAmountVnd)}
                </span>
              </div>
            </div>

            <div className="text-[11px] text-slate-600 flex items-start gap-1.5">
              <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
              <span>Số tiền chính thức luôn được đọc lại từ máy chủ cơ sở dữ liệu khi tạo đơn.</span>
            </div>
          </div>
        </div>

        {isUpgradeFromActiveBasic && (
          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
            <Info className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Tài khoản đang có gói BASIC còn hiệu lực. Chính sách tính chênh lệch phần thời gian còn lại khi nâng cấp lên PLUS sẽ được chốt ở Phase 05C để bảo đảm không làm mất quyền lợi đã mua.
            </span>
          </div>
        )}

        {isDowngradeFromActivePlus && (
          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
            <Info className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Tài khoản đang có gói PLUS còn hiệu lực. Hệ thống không tự hạ gói ngay để tránh làm mất thời gian Thầy/Cô đã thanh toán; vui lòng đăng ký BASIC sau khi PLUS hết hạn.
            </span>
          </div>
        )}

        {/* 3. Khu vực điều khoản & chính sách (chờ phê duyệt trước khi mở bán) */}
        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs text-slate-600">
          <div className="flex items-center gap-1.5 font-bold text-slate-800">
            <FileText className="w-4 h-4 text-slate-500" />
            <span>Điều khoản & Chính sách thương mại (Hạng mục cần duyệt trước khi mở bán)</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200">
              Điều khoản sử dụng (Dự thảo)
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200">
              Chính sách quyền riêng tư (Dự thảo)
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200">
              Chính sách thanh toán (Dự thảo)
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200">
              Chính sách hủy & hoàn tiền (Dự thảo)
            </span>
          </div>
        </div>

        {errorMessage && (
          <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs sm:text-sm font-semibold flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
        )}

        {createdOrder && (
          <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2 text-xs sm:text-sm text-emerald-900">
            <div className="flex items-center gap-2 font-bold">
              <CheckCircle2 className="w-5 h-5 text-emerald-600" />
              <span>Đã tạo đơn hàng chờ thanh toán: {createdOrder.orderCode}</span>
            </div>
            <p>
              Số tiền: <strong>{formatVndAmount(createdOrder.amountVnd)}</strong> • Trạng thái:{' '}
              <strong>Chờ thanh toán</strong>. Cổng thanh toán trực tuyến sẽ được kích hoạt ở Phase 05B.
            </p>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex items-center gap-1.5 text-xs text-slate-500">
            <Clock className="w-4 h-4 shrink-0" />
            <span>
              {checkoutAccess.mode === 'allowlist'
                ? `Phiên kiểm thử payOS được cấp quyền cho tài khoản này (còn ${checkoutEligibility?.remainingOrders ?? 1} đơn thử).`
                : checkoutAccess.mode === 'public'
                  ? 'Đơn hàng có hiệu lực thanh toán trong 24 giờ sau khi tạo.'
                  : 'Thanh toán thương mại chưa mở cho gói hoặc chu kỳ này.'}
            </span>
          </div>

          <button
            type="button"
            disabled={!checkoutAccess.allowed || isPolicyBlocked || submitting}
            onClick={() => void handleConfirmOrder()}
            className="min-h-[44px] px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 disabled:text-slate-600 text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer disabled:cursor-not-allowed"
          >
            <CreditCard className="w-4 h-4" />
            <span>
              {isPolicyBlocked
                ? 'Chưa hỗ trợ đổi gói giữa kỳ'
                : !checkoutAccess.allowed
                  ? 'Chưa mở thanh toán'
                  : submitting
                    ? 'Đang khởi tạo mã VietQR payOS...'
                    : `Thanh toán ${formatVndCompact(resolvedAmountVnd)}`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
