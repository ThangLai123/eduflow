import type { BillingCycle, SubscriptionPlanCode } from '../config/subscriptionPlans';

export type PaymentOrderStatus =
  | 'pending'
  | 'paid'
  | 'failed'
  | 'expired'
  | 'cancelled'
  | 'mismatch_review'
  | 'refunded';

export type PaymentActivationStatus =
  | 'not_activated'
  | 'pending_activation'
  | 'activated'
  | 'activation_failed'
  | 'review_required';

export type PaymentRefundStatus =
  | 'none'
  | 'requested'
  | 'under_review'
  | 'refunded'
  | 'failed';

export type PaymentReconciliationStatus =
  | 'none'
  | 'matched'
  | 'needs_review'
  | 'amount_mismatch'
  | 'late_payment'
  | 'cancelled_order_paid'
  | 'resolved';

export interface PaymentBankInfo {
  bin: string | null;
  accountNumber: string | null;
  accountName: string | null;
  transferDescription: string | null;
}

export type PaymentProviderCode =
  | 'pending_selection'
  | 'payos'
  | 'sepay'
  | 'vnpay'
  | 'momo'
  | 'manual_transfer';

export type SubscriptionRequestType = 'new' | 'renew' | 'upgrade';
export type PaymentTransactionType = 'new' | 'renewal' | 'upgrade';

export interface UpgradeProrationSegment {
  segment_id: string;
  payment_order_id: string;
  billing_cycle: BillingCycle;
  paid_amount_vnd: number;
  segment_starts_at: string;
  segment_ends_at: string;
  total_seconds: number;
  remaining_seconds: number;
  unused_value_numeric: number;
}

export interface UpgradeQuoteResult {
  ok: boolean;
  eligible: boolean;
  actionType: 'new' | 'renewal' | 'upgrade' | 'blocked';
  blockCode: string | null;
  message: string | null;
  suggestedBillingCycles: BillingCycle[];
  hasPendingConflict: boolean;
  currentPlanCode: SubscriptionPlanCode;
  currentPlanName: string;
  currentSubscriptionId: string | null;
  currentSubscriptionSource: string;
  currentSubscriptionVersion: number | null;
  currentExpiresAt: string | null;
  remainingSeconds: number;
  hasActiveOverride: boolean;
  overridePlanCode: SubscriptionPlanCode | null;
  overrideExpiresAt: string | null;
  targetPlanCode: SubscriptionPlanCode;
  targetPlanName: string;
  billingCycle: BillingCycle;
  durationMonths: number;
  basePriceVnd: number;
  promoApplied: boolean;
  promotionId: string | null;
  promotionName: string | null;
  promotionCode: string | null;
  promoDiscountVnd: number;
  promoErrorCode: string | null;
  promoErrorMessage: string | null;
  priceAfterPromoVnd: number;
  prorationCreditVnd: number;
  unusedExcessCreditVnd: number;
  rawNetVnd: number;
  finalAmountVnd: number;
  projectedStartedAt: string | null;
  projectedExpiresAt: string | null;
  quotedAt: string | null;
  quoteValidUntil: string | null;
  sourceOrderIds: string[];
  segmentsBreakdown: UpgradeProrationSegment[];
  isPurchasable: boolean;
  checkoutAllowed: boolean;
  /** Migration 17: phạm vi cá nhân / nhóm và thông tin báo giá phía máy chủ */
  subscriptionScope: SubscriptionScope;
  seatLimit: number;
  currentSubscriptionScope: SubscriptionScope | null;
  groupId: string | null;
  quoteId: string | null;
  pricingVersion: string | null;
  checkoutBlockCode: string | null;
  checkoutBlockMessage: string | null;
  /** Migration 18: 'BETTER_PROMO_APPLIED' khi mã nhập kém hơn ưu đãi tự động được chọn */
  promoNote: string | null;
  promoNoteMessage: string | null;
}

/** Hình thức sử dụng gói: cá nhân hoặc nhóm (tối đa 3 tài khoản). */
export type SubscriptionScope = 'personal' | 'group';

export interface PaymentOrderSnapshot {
  plan_code: SubscriptionPlanCode;
  plan_name: string;
  billing_cycle: BillingCycle;
  duration_months: number;
  amount_vnd: number;
  currency: 'VND';
  ai_daily_limit?: number;
  ai_monthly_limit?: number;
  captured_at?: string;
}

export interface PaymentOrderRecord {
  id: string;
  orderCode: string;
  planCode: SubscriptionPlanCode;
  planName: string;
  billingCycle: BillingCycle;
  durationMonths: number;
  transactionType?: PaymentTransactionType;
  sourcePlanCode?: SubscriptionPlanCode | null;
  sourceExpiresAt?: string | null;
  originalAmountVnd?: number | null;
  discountAmountVnd?: number;
  prorationCreditVnd?: number;
  promotionId?: string | null;
  promotionCode?: string | null;
  prorationSnapshot?: Record<string, unknown> | null;
  amountVnd: number;
  paidAmountVnd?: number | null;
  currency: 'VND';
  provider: PaymentProviderCode;
  providerOrderCode?: number | null;
  paymentLinkId?: string | null;
  checkoutUrl?: string | null;
  qrCode?: string | null;
  bankInfo?: PaymentBankInfo | null;
  status: PaymentOrderStatus;
  activationStatus?: PaymentActivationStatus;
  activatedSubscriptionId?: string | null;
  activatedAt?: string | null;
  activationAttempts?: number;
  activationErrorCode?: string | null;
  reconciliationStatus?: PaymentReconciliationStatus;
  refundStatus?: PaymentRefundStatus;
  failureCode?: string | null;
  reconciliationNote?: string | null;
  verifiedAt?: string | null;
  paidAt: string | null;
  cancelledAt: string | null;
  expiresAt: string;
  createdAt: string;
  planSnapshot: PaymentOrderSnapshot;
  subscriptionScope?: SubscriptionScope;
  seatLimit?: number;
  groupId?: string | null;
}

export function isTerminalPaymentStatus(status: PaymentOrderStatus): boolean {
  return status !== 'pending';
}

export const PAYMENT_ACTIVATION_STATUS_META: Record<
  PaymentActivationStatus,
  { label: string; badgeClass: string }
> = {
  not_activated: {
    label: 'Chưa kích hoạt',
    badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
  },
  pending_activation: {
    label: 'Đang chờ kích hoạt gói',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  activated: {
    label: 'Đã kích hoạt gói',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  activation_failed: {
    label: 'Lỗi kích hoạt – cần thử lại',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  review_required: {
    label: 'Cần đối soát chính sách gói',
    badgeClass: 'bg-orange-50 text-orange-800 border-orange-200',
  },
};

export const PAYMENT_RECONCILIATION_STATUS_META: Record<
  PaymentReconciliationStatus,
  { label: string; badgeClass: string }
> = {
  none: {
    label: 'Chưa đối soát',
    badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
  },
  matched: {
    label: 'Khớp giao dịch',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  needs_review: {
    label: 'Cần đối soát',
    badgeClass: 'bg-orange-50 text-orange-800 border-orange-200',
  },
  amount_mismatch: {
    label: 'Lệch số tiền',
    badgeClass: 'bg-orange-50 text-orange-800 border-orange-200',
  },
  late_payment: {
    label: 'Thanh toán trễ hạn',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  cancelled_order_paid: {
    label: 'Đơn đã hủy có tiền vào',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  resolved: {
    label: 'Đã xử lý đối soát',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
};

export interface PendingCheckoutSelection {
  planCode: Exclude<SubscriptionPlanCode, 'free'>;
  billingCycle: BillingCycle;
  requestType: SubscriptionRequestType;
  savedAt: string;
  scope?: SubscriptionScope;
}

export const PAYMENT_ORDER_STATUS_META: Record<
  PaymentOrderStatus,
  { label: string; badgeClass: string }
> = {
  pending: {
    label: 'Chờ thanh toán',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  paid: {
    label: 'Đã thanh toán',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  failed: {
    label: 'Thanh toán thất bại',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  expired: {
    label: 'Đã hết hạn',
    badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
  },
  cancelled: {
    label: 'Đã hủy',
    badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
  },
  mismatch_review: {
    label: 'Chờ đối soát',
    badgeClass: 'bg-orange-50 text-orange-800 border-orange-200',
  },
  refunded: {
    label: 'Đã hoàn tiền',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
};

// ==============================================================================
// PAYMENT PROVIDER ADAPTER CONTRACT (CHUẨN BỊ PHASE 05B – CHƯA BẬT PRODUCTION)
// ==============================================================================

export interface PaymentSessionRequest {
  orderId: string;
  orderCode: string;
  amountVnd: number;
  description: string;
  returnUrl: string;
  cancelUrl: string;
}

export interface PaymentSessionResponse {
  provider: PaymentProviderCode;
  providerReferenceId: string;
  checkoutUrl: string | null;
  qrCodePayload: string | null;
  expiresAt: string;
  isMock: boolean;
}

export interface PaymentVerificationResult {
  orderCode: string;
  providerTransactionId: string | null;
  status: PaymentOrderStatus;
  paidAmountVnd: number | null;
  verifiedAt: string;
}

export interface PaymentProviderAdapter {
  readonly providerCode: PaymentProviderCode;
  createPaymentRequest(req: PaymentSessionRequest): Promise<PaymentSessionResponse>;
  getTransactionStatus(orderCode: string): Promise<PaymentVerificationResult>;
  cancelPaymentRequest(orderCode: string): Promise<{ cancelled: boolean }>;
}

/**
 * Adapter giả lập CHỈ dùng cho kiểm thử cục bộ Phase 05A.
 * - KHÔNG được phép cấp gói thật hay ghi dữ liệu vào Supabase Production.
 * - Trả về trạng thái pending (không tự tạo QR ngân hàng hay giao dịch thật).
 */
export class DisabledPreviewPaymentAdapter implements PaymentProviderAdapter {
  readonly providerCode: PaymentProviderCode = 'pending_selection';

  async createPaymentRequest(req: PaymentSessionRequest): Promise<PaymentSessionResponse> {
    return {
      provider: 'pending_selection',
      providerReferenceId: `PREVIEW_${req.orderCode}`,
      checkoutUrl: null,
      qrCodePayload: null,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      isMock: true,
    };
  }

  async getTransactionStatus(orderCode: string): Promise<PaymentVerificationResult> {
    return {
      orderCode,
      providerTransactionId: null,
      status: 'pending',
      paidAmountVnd: null,
      verifiedAt: new Date().toISOString(),
    };
  }

  async cancelPaymentRequest(): Promise<{ cancelled: boolean }> {
    return { cancelled: true };
  }
}
