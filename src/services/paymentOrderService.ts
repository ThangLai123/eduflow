import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import type { BillingCycle, SubscriptionPlanCode } from '../config/subscriptionPlans';
import { isValidUuid } from './subscriptionService';
import { createClientRequestId } from './lessonPlanService';
import type {
  PaymentActivationStatus,
  PaymentBankInfo,
  PaymentOrderRecord,
  PaymentOrderStatus,
  PaymentProviderCode,
  PaymentReconciliationStatus,
  PaymentRefundStatus,
  PaymentTransactionType,
  PendingCheckoutSelection,
  SubscriptionRequestType,
  SubscriptionScope,
  UpgradeProrationSegment,
  UpgradeQuoteResult,
} from '../types/paymentOrder';

// ==============================================================================
// EDUFLOW V2 – PHASE 05A / 05B – PAYMENT ORDER & PAYOS SERVICE (WEBSITE GIÁO VIÊN)
// ==============================================================================
// - Frontend CHỈ gửi `planCode`, `billingCycle`, `idempotencyKey`, `requestType` hoặc `orderId`.
// - Tuyệt đối KHÔNG gửi `user_id`, `amount_vnd`, `status` hay `expires_at` để tự quyết định giá/quyền.
// - Khi gói đang có `is_purchasable = false` hoặc `PAYMENTS_ENABLED=false`, backend sẽ từ chối.
// ==============================================================================

const PENDING_SELECTION_STORAGE_KEY = 'eduflow_v2_pending_checkout_selection';
const PENDING_RETURN_ORDER_STORAGE_KEY = 'eduflow_v2_pending_return_order_id';
const memoryFallback: Record<string, string> = {};

export type PaymentOrderErrorCode =
  | 'UNAUTHENTICATED'
  | 'DEMO_ACCOUNT'
  | 'SUPABASE_NOT_CONFIGURED'
  | 'INVALID_INPUT'
  | 'PLAN_NOT_PURCHASABLE'
  | 'ORDER_CREATION_DISABLED'
  | 'CYCLE_NOT_PURCHASABLE'
  | 'UPGRADE_POLICY_PENDING'
  | 'DOWNGRADE_NOT_SUPPORTED'
  | 'FREE_DOWNGRADE_NOT_SUPPORTED'
  | 'CREDIT_EXCEEDS_TARGET'
  | 'ZERO_AMOUNT_UPGRADE'
  | 'BELOW_PAYOS_MIN'
  | 'PENDING_CONFLICTING_ORDER'
  | 'UNRECONCILED_PAYMENT_HISTORY'
  | 'PAYMENTS_DISABLED'
  | 'PAYMENT_CONFIG_MISSING'
  | 'ORDER_EXPIRED'
  | 'ORDER_NOT_PENDING'
  | 'PAYOS_CREATE_FAILED'
  | 'PAYOS_TIMEOUT'
  | 'IDEMPOTENCY_CONFLICT'
  | 'RATE_LIMIT_EXCEEDED'
  | 'ORDER_NOT_CANCELLABLE'
  | 'RPC_NOT_DEPLOYED'
  | 'NETWORK_ERROR'
  | 'ALREADY_IN_OTHER_GROUP'
  | 'GROUP_TO_PERSONAL_NOT_SUPPORTED'
  | 'GROUP_SUSPENDED'
  | 'QUOTE_CHANGED'
  | 'RECONCILIATION_PENDING'
  | 'TEST_ALLOWLIST_LIMIT_REACHED'
  | 'PROMO_SCOPE_MISMATCH'
  | 'UNKNOWN_ERROR';

export type PaymentOrderServiceResult<T> =
  | {
      ok: true;
      data: T;
      idempotentReplay?: boolean;
      reusedExistingLink?: boolean;
      syncedFromProvider?: boolean;
      providerStatus?: string | null;
    }
  | { ok: false; errorCode: PaymentOrderErrorCode; message: string };

/**
 * Chỉ đọc UUID `payment_order` từ query string khi quay lại từ payOS.
 * TUYỆT ĐỐI KHÔNG đọc hay tin các tham số trạng thái như `status=PAID` hoặc `code=00` trên URL.
 */
export function readPaymentOrderIdFromUrl(search?: string): string | null {
  const rawSearch =
    search !== undefined
      ? search
      : typeof window !== 'undefined'
        ? window.location.search
        : '';
  if (!rawSearch) return null;
  try {
    const params = new URLSearchParams(rawSearch);
    const candidate = (params.get('payment_order') || '').trim();
    return isValidUuid(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

/**
 * Lưu tạm UUID `payment_order` (KHÔNG lưu trạng thái thanh toán) để khôi phục đúng đơn hàng
 * nếu phiên đăng nhập hết hạn khi quay lại từ payOS hoặc khi người dùng tải lại trang.
 */
export function savePendingReturnOrderId(orderId: string): void {
  if (!isValidUuid(orderId)) return;
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(PENDING_RETURN_ORDER_STORAGE_KEY, orderId);
      return;
    }
  } catch {
    // ignore
  }
  memoryFallback[PENDING_RETURN_ORDER_STORAGE_KEY] = orderId;
}

export function readPendingReturnOrderId(): string | null {
  let raw: string | null = null;
  try {
    if (typeof sessionStorage !== 'undefined') {
      raw = sessionStorage.getItem(PENDING_RETURN_ORDER_STORAGE_KEY);
    }
  } catch {
    raw = memoryFallback[PENDING_RETURN_ORDER_STORAGE_KEY] || null;
  }
  if (!raw) raw = memoryFallback[PENDING_RETURN_ORDER_STORAGE_KEY] || null;
  return raw && isValidUuid(raw) ? raw : null;
}

export function clearPendingReturnOrderId(): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(PENDING_RETURN_ORDER_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
  delete memoryFallback[PENDING_RETURN_ORDER_STORAGE_KEY];
}

export function savePendingCheckoutSelection(selection: PendingCheckoutSelection): void {
  const raw = JSON.stringify(selection);
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(PENDING_SELECTION_STORAGE_KEY, raw);
      return;
    }
  } catch {
    // ignore
  }
  memoryFallback[PENDING_SELECTION_STORAGE_KEY] = raw;
}

export function readPendingCheckoutSelection(): PendingCheckoutSelection | null {
  let raw: string | null = null;
  try {
    if (typeof sessionStorage !== 'undefined') {
      raw = sessionStorage.getItem(PENDING_SELECTION_STORAGE_KEY);
    }
  } catch {
    raw = memoryFallback[PENDING_SELECTION_STORAGE_KEY] || null;
  }
  if (!raw) raw = memoryFallback[PENDING_SELECTION_STORAGE_KEY] || null;
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as PendingCheckoutSelection;
    if (
      (parsed.planCode === 'basic' || parsed.planCode === 'plus') &&
      (parsed.billingCycle === 'monthly' ||
        parsed.billingCycle === 'quarterly' ||
        parsed.billingCycle === 'yearly')
    ) {
      return parsed;
    }
  } catch {
    // ignore
  }
  return null;
}

export function clearPendingCheckoutSelection(): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(PENDING_SELECTION_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
  delete memoryFallback[PENDING_SELECTION_STORAGE_KEY];
}

export function formatVndAmount(amountVnd: number): string {
  const safeInt = Math.round(Number(amountVnd) || 0);
  return `${new Intl.NumberFormat('vi-VN').format(safeInt)} VND`;
}

export function formatVndCompact(amountVnd: number): string {
  const safeInt = Math.round(Number(amountVnd) || 0);
  return `${new Intl.NumberFormat('vi-VN').format(safeInt)}đ`;
}

export interface CheckoutEligibility {
  authenticated: boolean;
  isAllowlisted: boolean;
  orderCreationEnabled?: boolean;
  allowedPlanCodes: string[];
  allowedBillingCycles: BillingCycle[];
  /** Migration 17: phạm vi allowlist (mặc định chỉ cá nhân) */
  allowedScopes?: SubscriptionScope[];
  maxAmountVnd: number;
  maxOrders: number;
  usedOrders: number;
  remainingOrders: number;
  validUntil: string | null;
}

export const EMPTY_CHECKOUT_ELIGIBILITY: CheckoutEligibility = {
  authenticated: false,
  isAllowlisted: false,
  orderCreationEnabled: false,
  allowedPlanCodes: [],
  allowedBillingCycles: [],
  allowedScopes: [],
  maxAmountVnd: 0,
  maxOrders: 0,
  usedOrders: 0,
  remainingOrders: 0,
  validUntil: null,
};

/**
 * Kiểm tra tài khoản hiện tại có được mở thanh toán cho gói/chu kỳ chọn hay không
 * dựa trên cờ mở bán công khai (`isPurchasable` + `orderCreationEnabled` + chu kỳ)
 * HOẶC allowlist xác thực từ backend.
 */
export function evaluateCheckoutAccess(params: {
  isPurchasable: boolean;
  cyclePurchasable?: boolean;
  orderCreationEnabled?: boolean;
  eligibility?: CheckoutEligibility | null;
  planCode: SubscriptionPlanCode;
  billingCycle: BillingCycle;
  amountVnd: number;
  scope?: SubscriptionScope;
}): { allowed: boolean; mode: 'public' | 'allowlist' | 'locked' } {
  if (params.planCode !== 'basic' && params.planCode !== 'plus') {
    return { allowed: false, mode: 'locked' };
  }
  const canOpenPublic =
    params.isPurchasable &&
    params.cyclePurchasable !== false &&
    params.orderCreationEnabled !== false &&
    params.amountVnd > 0;
  if (canOpenPublic) {
    return { allowed: true, mode: 'public' };
  }
  const el = params.eligibility;
  if (
    el &&
    el.isAllowlisted &&
    el.remainingOrders > 0 &&
    el.allowedPlanCodes.includes(params.planCode) &&
    el.allowedBillingCycles.includes(params.billingCycle) &&
    (el.allowedScopes && el.allowedScopes.length > 0 ? el.allowedScopes : ['personal']).includes(params.scope || 'personal') &&
    params.amountVnd > 0 &&
    params.amountVnd <= el.maxAmountVnd
  ) {
    return { allowed: true, mode: 'allowlist' };
  }
  return { allowed: false, mode: 'locked' };
}

/**
 * Hỏi trực tiếp backend RPC `public.get_my_checkout_eligibility()` (dùng `auth.uid()`).
 * KHÔNG hardcode email/UUID ở frontend; luôn fail-closed (`isAllowlisted: false`) khi chưa bật.
 */
export async function getMyCheckoutEligibility(
  customClient?: SupabaseClient | null
): Promise<PaymentOrderServiceResult<CheckoutEligibility>> {
  const auth = await getVerifiedClient(customClient);
  if (!auth.ok) {
    return { ok: true, data: EMPTY_CHECKOUT_ELIGIBILITY };
  }

  try {
    const { data, error } = await auth.client.rpc('get_my_checkout_eligibility');
    if (error || !data || typeof data !== 'object') {
      return { ok: true, data: { ...EMPTY_CHECKOUT_ELIGIBILITY, authenticated: true } };
    }
    const row = data as Record<string, unknown>;
    const rawPlans = Array.isArray(row.allowed_plan_codes) ? row.allowed_plan_codes : [];
    const rawCycles = Array.isArray(row.allowed_billing_cycles) ? row.allowed_billing_cycles : [];
    return {
      ok: true,
      data: {
        authenticated: Boolean(row.authenticated),
        isAllowlisted: Boolean(row.is_allowlisted),
        orderCreationEnabled:
          row.order_creation_enabled === undefined ? true : Boolean(row.order_creation_enabled),
        allowedPlanCodes: rawPlans.map((v) => String(v)),
        allowedBillingCycles: rawCycles.filter(
          (v): v is BillingCycle => v === 'monthly' || v === 'quarterly' || v === 'yearly'
        ),
        maxAmountVnd: Math.max(0, Number(row.max_amount_vnd ?? 0)),
        maxOrders: Math.max(0, Number(row.max_orders ?? 0)),
        usedOrders: Math.max(0, Number(row.used_orders ?? 0)),
        remainingOrders: Math.max(0, Number(row.remaining_orders ?? 0)),
        validUntil: typeof row.valid_until === 'string' ? row.valid_until : null,
        allowedScopes: (Array.isArray(row.allowed_scopes) ? row.allowed_scopes : ['personal']).filter(
          (s): s is SubscriptionScope => s === 'personal' || s === 'group'
        ),
      },
    };
  } catch {
    return { ok: true, data: { ...EMPTY_CHECKOUT_ELIGIBILITY, authenticated: true } };
  }
}

export function formatVietnamDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(dt);
}

export function mapRpcOrderRow(row: Record<string, unknown>): PaymentOrderRecord {
  const snap =
    typeof row.plan_snapshot === 'object' && row.plan_snapshot !== null
      ? (row.plan_snapshot as Record<string, unknown>)
      : {};
  const billingCycle = (
    row.billing_cycle === 'monthly' ||
    row.billing_cycle === 'quarterly' ||
    row.billing_cycle === 'yearly'
      ? row.billing_cycle
      : 'monthly'
  ) as BillingCycle;
  const planCode = (
    row.plan_code === 'basic' || row.plan_code === 'plus' || row.plan_code === 'free'
      ? row.plan_code
      : snap.plan_code === 'basic' || snap.plan_code === 'plus'
        ? snap.plan_code
        : 'basic'
  ) as SubscriptionPlanCode;
  const durationMonths =
    typeof row.duration_months === 'number'
      ? row.duration_months
      : billingCycle === 'yearly'
        ? 12
        : billingCycle === 'quarterly'
          ? 3
          : 1;
  const amountVnd = Math.round(Number(row.amount_vnd ?? snap.amount_vnd ?? 0));
  const rawBank =
    typeof row.bank_info === 'object' && row.bank_info !== null
      ? (row.bank_info as Record<string, unknown>)
      : null;
  const bankInfo: PaymentBankInfo | null = rawBank
    ? {
        bin: typeof rawBank.bin === 'string' ? rawBank.bin : null,
        accountNumber:
          typeof rawBank.accountNumber === 'string'
            ? rawBank.accountNumber
            : typeof rawBank.account_number === 'string'
              ? rawBank.account_number
              : null,
        accountName:
          typeof rawBank.accountName === 'string'
            ? rawBank.accountName
            : typeof rawBank.account_name === 'string'
              ? rawBank.account_name
              : null,
        transferDescription:
          typeof rawBank.transferDescription === 'string'
            ? rawBank.transferDescription
            : typeof rawBank.transfer_description === 'string'
              ? rawBank.transfer_description
              : null,
      }
    : null;

  return {
    id: String(row.id || ''),
    orderCode: String(row.order_code || ''),
    planCode,
    planName: String(row.plan_name || snap.plan_name || `EduFlow ${planCode.toUpperCase()}`),
    billingCycle,
    durationMonths,
    transactionType: (
      row.transaction_type === 'upgrade' || row.transaction_type === 'renewal' || row.transaction_type === 'new'
        ? row.transaction_type
        : snap.transaction_type === 'upgrade' || snap.transaction_type === 'renewal'
          ? snap.transaction_type
          : 'new'
    ) as PaymentTransactionType,
    sourcePlanCode:
      row.source_plan_code === 'free' || row.source_plan_code === 'basic' || row.source_plan_code === 'plus'
        ? (row.source_plan_code as SubscriptionPlanCode)
        : null,
    sourceExpiresAt: typeof row.source_expires_at === 'string' ? row.source_expires_at : null,
    originalAmountVnd:
      row.original_amount_vnd !== undefined && row.original_amount_vnd !== null
        ? Math.round(Number(row.original_amount_vnd))
        : amountVnd,
    discountAmountVnd:
      row.discount_amount_vnd !== undefined && row.discount_amount_vnd !== null
        ? Math.round(Number(row.discount_amount_vnd))
        : 0,
    prorationCreditVnd:
      row.proration_credit_vnd !== undefined && row.proration_credit_vnd !== null
        ? Math.round(Number(row.proration_credit_vnd))
        : 0,
    promotionId: typeof row.promotion_id === 'string' ? row.promotion_id : null,
    promotionCode: typeof row.promotion_code === 'string' ? row.promotion_code : null,
    prorationSnapshot:
      typeof row.proration_snapshot === 'object' && row.proration_snapshot !== null
        ? (row.proration_snapshot as Record<string, unknown>)
        : null,
    amountVnd,
    paidAmountVnd:
      row.paid_amount_vnd !== undefined && row.paid_amount_vnd !== null
        ? Math.round(Number(row.paid_amount_vnd))
        : null,
    currency: 'VND',
    provider: String(row.provider || 'pending_selection') as PaymentProviderCode,
    providerOrderCode:
      row.provider_order_code !== undefined && row.provider_order_code !== null
        ? Number(row.provider_order_code)
        : null,
    paymentLinkId: typeof row.payment_link_id === 'string' ? row.payment_link_id : null,
    checkoutUrl: typeof row.checkout_url === 'string' ? row.checkout_url : null,
    qrCode: typeof row.qr_code === 'string' ? row.qr_code : null,
    bankInfo,
    status: String(row.status || 'pending') as PaymentOrderStatus,
    activationStatus: (
      row.activation_status === 'pending_activation' ||
      row.activation_status === 'activated' ||
      row.activation_status === 'activation_failed' ||
      row.activation_status === 'review_required'
        ? row.activation_status
        : 'not_activated'
    ) as PaymentActivationStatus,
    activatedSubscriptionId:
      typeof row.activated_subscription_id === 'string' ? row.activated_subscription_id : null,
    activatedAt: typeof row.activated_at === 'string' ? row.activated_at : null,
    activationAttempts:
      typeof row.activation_attempts === 'number' ? row.activation_attempts : undefined,
    activationErrorCode:
      typeof row.activation_error_code === 'string' ? row.activation_error_code : null,
    reconciliationStatus: (
      row.reconciliation_status === 'matched' ||
      row.reconciliation_status === 'needs_review' ||
      row.reconciliation_status === 'amount_mismatch' ||
      row.reconciliation_status === 'late_payment' ||
      row.reconciliation_status === 'cancelled_order_paid' ||
      row.reconciliation_status === 'resolved'
        ? row.reconciliation_status
        : 'none'
    ) as PaymentReconciliationStatus,
    refundStatus: (
      row.refund_status === 'requested' ||
      row.refund_status === 'under_review' ||
      row.refund_status === 'refunded' ||
      row.refund_status === 'failed'
        ? row.refund_status
        : 'none'
    ) as PaymentRefundStatus,
    failureCode: typeof row.failure_code === 'string' ? row.failure_code : null,
    reconciliationNote: typeof row.reconciliation_note === 'string' ? row.reconciliation_note : null,
    verifiedAt: typeof row.verified_at === 'string' ? row.verified_at : null,
    paidAt: typeof row.paid_at === 'string' ? row.paid_at : null,
    cancelledAt: typeof row.cancelled_at === 'string' ? row.cancelled_at : null,
    expiresAt: String(row.expires_at || ''),
    createdAt: String(row.created_at || ''),
    planSnapshot: {
      plan_code: planCode,
      plan_name: String(snap.plan_name || row.plan_name || `EduFlow ${planCode.toUpperCase()}`),
      billing_cycle: billingCycle,
      duration_months: durationMonths,
      amount_vnd: amountVnd,
      currency: 'VND',
      ai_daily_limit: typeof snap.ai_daily_limit === 'number' ? snap.ai_daily_limit : undefined,
      ai_monthly_limit: typeof snap.ai_monthly_limit === 'number' ? snap.ai_monthly_limit : undefined,
      captured_at: typeof snap.captured_at === 'string' ? snap.captured_at : undefined,
    },
    subscriptionScope:
      row.subscription_scope === 'group' || snap.subscription_scope === 'group' ? 'group' : 'personal',
    seatLimit: Number(row.seat_limit ?? snap.seat_limit) || 1,
    groupId: typeof row.group_id === 'string' ? row.group_id : null,
  };
}

const GROUP_SCOPE_ERRORS: ReadonlyArray<readonly [PaymentOrderErrorCode, string]> = [
  ['ALREADY_IN_OTHER_GROUP', 'Bạn đang là thành viên của một nhóm khác. Vui lòng rời nhóm trước khi mua gói nhóm.'],
  ['GROUP_TO_PERSONAL_NOT_SUPPORTED', 'Gói nhóm đang còn hạn. Bạn có thể chuyển sang gói cá nhân sau khi gói nhóm hết hạn.'],
  ['GROUP_SUSPENDED', 'Nhóm đang tạm khóa. Vui lòng liên hệ hỗ trợ EduFlow.'],
  ['QUOTE_CHANGED', 'Số tiền vừa thay đổi. Vui lòng xem lại báo giá trước khi thanh toán.'],
  ['RECONCILIATION_PENDING', 'Bạn có giao dịch đang được kiểm tra. Vui lòng chờ EduFlow xử lý trước khi tạo đơn mới.'],
  ['TEST_ALLOWLIST_LIMIT_REACHED', 'Đã đạt giới hạn số đơn thử nghiệm được phê duyệt.'],
  ['PROMO_SCOPE_MISMATCH', 'Ưu đãi không áp dụng cho hình thức đã chọn.'],
];

function classifyRpcError(message: string): { code: PaymentOrderErrorCode; friendly: string } {
  const upper = (message || '').toUpperCase();
  for (const [code, friendly] of GROUP_SCOPE_ERRORS) {
    if (upper.includes(code)) return { code, friendly };
  }
  if (upper.includes('PLAN_NOT_PURCHASABLE')) {
    return {
      code: 'PLAN_NOT_PURCHASABLE',
      friendly:
        'Hệ thống hiện chưa mở thanh toán thương mại cho gói này. Đơn hàng chỉ tạo chính thức khi EduFlow hoàn tất mở bán.',
    };
  }
  if (upper.includes('ORDER_CREATION_DISABLED')) {
    return {
      code: 'ORDER_CREATION_DISABLED',
      friendly: 'Hệ thống hiện đang tạm khóa tạo đơn thanh toán mới.',
    };
  }
  if (upper.includes('CYCLE_NOT_PURCHASABLE')) {
    return {
      code: 'CYCLE_NOT_PURCHASABLE',
      friendly: 'Chu kỳ thanh toán này hiện đang tạm ngưng mở bán. Vui lòng chọn chu kỳ khác.',
    };
  }
  if (upper.includes('CREDIT_EXCEEDS_TARGET') || upper.includes('ZERO_AMOUNT_UPGRADE')) {
    return {
      code: upper.includes('CREDIT_EXCEEDS_TARGET') ? 'CREDIT_EXCEEDS_TARGET' : 'ZERO_AMOUNT_UPGRADE',
      friendly:
        'Giá trị gói BASIC còn lại lớn hơn hoặc bằng chu kỳ PLUS đã chọn. Vui lòng chọn chu kỳ PLUS dài hơn (3 tháng hoặc 1 năm) để sử dụng trọn vẹn giá trị đã thanh toán.',
    };
  }
  if (upper.includes('BELOW_PAYOS_MIN')) {
    return {
      code: 'BELOW_PAYOS_MIN',
      friendly:
        'Số tiền thanh toán sau khấu trừ nhỏ hơn mức tối thiểu của cổng thanh toán (2.000đ). Vui lòng chọn chu kỳ PLUS dài hơn hoặc liên hệ hỗ trợ EduFlow.',
    };
  }
  if (upper.includes('PENDING_CONFLICTING_ORDER')) {
    return {
      code: 'PENDING_CONFLICTING_ORDER',
      friendly:
        'Bạn đang có một đơn nâng cấp hoặc gia hạn chờ thanh toán. Vui lòng hoàn tất hoặc hủy đơn cũ trước khi tạo đơn mới.',
    };
  }
  if (upper.includes('UNRECONCILED_PAYMENT_HISTORY')) {
    return {
      code: 'UNRECONCILED_PAYMENT_HISTORY',
      friendly:
        'Không tìm thấy đủ lịch sử thanh toán của gói BASIC hiện tại để tự động khấu trừ. Vui lòng liên hệ hỗ trợ EduFlow để đối soát.',
    };
  }
  if (upper.includes('FREE_DOWNGRADE_NOT_SUPPORTED')) {
    return {
      code: 'FREE_DOWNGRADE_NOT_SUPPORTED',
      friendly:
        'Không hỗ trợ hủy gói trả phí đang hiệu lực để chuyển về FREE giữa kỳ. Khi gói hết hạn, tài khoản sẽ tự động chuyển về FREE.',
    };
  }
  if (upper.includes('UPGRADE_POLICY_PENDING')) {
    return {
      code: 'UPGRADE_POLICY_PENDING',
      friendly:
        'Máy chủ cơ sở dữ liệu chưa cập nhật chức năng nâng cấp gói giữa kỳ. Vui lòng thử lại sau khi hoàn tất cập nhật hệ thống.',
    };
  }
  if (upper.includes('DOWNGRADE_NOT_SUPPORTED')) {
    return {
      code: 'DOWNGRADE_NOT_SUPPORTED',
      friendly: 'Bạn có thể đăng ký BASIC sau khi gói PLUS hết hạn.',
    };
  }
  if (upper.includes('IDEMPOTENCY_CONFLICT')) {
    return {
      code: 'IDEMPOTENCY_CONFLICT',
      friendly: 'Khóa yêu cầu đã được sử dụng cho một lựa chọn gói hoặc chu kỳ khác.',
    };
  }
  if (upper.includes('RATE_LIMIT_EXCEEDED')) {
    return {
      code: 'RATE_LIMIT_EXCEEDED',
      friendly: 'Bạn đang có quá nhiều đơn chờ thanh toán. Vui lòng hoàn tất hoặc hủy đơn cũ trước.',
    };
  }
  if (upper.includes('ORDER_NOT_CANCELLABLE')) {
    return {
      code: 'ORDER_NOT_CANCELLABLE',
      friendly: 'Chỉ có thể hủy các đơn hàng đang ở trạng thái chờ thanh toán.',
    };
  }
  if (upper.includes('INVALID_PLAN_CODE') || upper.includes('INVALID_BILLING_CYCLE')) {
    return {
      code: 'INVALID_INPUT',
      friendly: 'Gói dịch vụ hoặc chu kỳ thanh toán không hợp lệ.',
    };
  }
  if (upper.includes('COULD NOT FIND THE FUNCTION') || upper.includes('42883')) {
    return {
      code: 'RPC_NOT_DEPLOYED',
      friendly: 'Hệ thống thanh toán đang được cập nhật. Vui lòng thử lại sau.',
    };
  }
  return {
    code: 'UNKNOWN_ERROR',
    friendly: message || 'Không thể xử lý yêu cầu đơn hàng lúc này.',
  };
}

async function getVerifiedClient(
  customClient?: SupabaseClient | null
): Promise<
  | { ok: true; client: SupabaseClient; userId: string }
  | { ok: false; errorCode: PaymentOrderErrorCode; message: string }
> {
  const db = customClient !== undefined ? customClient : isSupabaseConfigured() ? supabase : null;
  if (!db) {
    return {
      ok: false,
      errorCode: 'SUPABASE_NOT_CONFIGURED',
      message: 'Ứng dụng chưa được cấu hình kết nối Supabase.',
    };
  }

  const {
    data: { session },
    error,
  } = await db.auth.getSession();

  if (error || !session?.user) {
    return {
      ok: false,
      errorCode: 'UNAUTHENTICATED',
      message: 'Vui lòng đăng nhập tài khoản giáo viên để thực hiện đăng ký gói.',
    };
  }

  if (!isValidUuid(session.user.id)) {
    return {
      ok: false,
      errorCode: 'DEMO_ACCOUNT',
      message: 'Tài khoản demo cục bộ không hỗ trợ tạo đơn hàng trên máy chủ.',
    };
  }

  return { ok: true, client: db, userId: session.user.id };
}

/**
 * Gọi RPC máy chủ `public.get_my_upgrade_quote` để lấy báo giá đăng ký / gia hạn / nâng cấp
 * kèm giá trị khấu trừ BASIC còn lại và ưu đãi hợp lệ (100% tính phía máy chủ).
 */
export async function getMyUpgradeQuote(
  params: {
    targetPlanCode: SubscriptionPlanCode;
    billingCycle: BillingCycle;
    promotionCode?: string | null;
    scope?: SubscriptionScope;
  },
  customClient?: SupabaseClient | null
): Promise<PaymentOrderServiceResult<UpgradeQuoteResult>> {
  const auth = await getVerifiedClient(customClient);
  if (!auth.ok) return auth;
  const scope: SubscriptionScope = params.scope === 'group' ? 'group' : 'personal';

  try {
    // Chỉ gửi p_scope khi là gói nhóm -> gói cá nhân vẫn tương thích DB trước Migration 17
    const { data, error } = await auth.client.rpc('get_my_upgrade_quote', {
      p_target_plan_code: params.targetPlanCode,
      p_billing_cycle: params.billingCycle,
      p_promotion_code: params.promotionCode?.trim() ? params.promotionCode.trim().toUpperCase() : null,
      ...(scope === 'group' ? { p_scope: 'group' } : {}),
    });

    if (error) {
      const classified = classifyRpcError(error.message || '');
      return { ok: false, errorCode: classified.code, message: classified.friendly };
    }

    const r = (typeof data === 'object' && data !== null ? data : {}) as Record<string, unknown>;
    const suggested = Array.isArray(r.suggested_billing_cycles)
      ? r.suggested_billing_cycles.filter(
          (c): c is BillingCycle => c === 'monthly' || c === 'quarterly' || c === 'yearly'
        )
      : [];

    return {
      ok: true,
      data: {
        ok: Boolean(r.ok),
        eligible: Boolean(r.eligible),
        actionType:
          r.action_type === 'upgrade' ||
          r.action_type === 'renewal' ||
          r.action_type === 'blocked'
            ? r.action_type
            : 'new',
        blockCode: typeof r.block_code === 'string' ? r.block_code : null,
        message: typeof r.message === 'string' ? r.message : null,
        suggestedBillingCycles: suggested,
        hasPendingConflict: Boolean(r.has_pending_conflict),
        currentPlanCode:
          r.current_plan_code === 'basic' || r.current_plan_code === 'plus'
            ? r.current_plan_code
            : 'free',
        currentPlanName: String(r.current_plan_name || 'EduFlow FREE'),
        currentSubscriptionId:
          typeof r.current_subscription_id === 'string' ? r.current_subscription_id : null,
        currentSubscriptionSource: String(r.current_subscription_source || 'default_free'),
        currentSubscriptionVersion:
          typeof r.current_subscription_version === 'number'
            ? r.current_subscription_version
            : null,
        currentExpiresAt: typeof r.current_expires_at === 'string' ? r.current_expires_at : null,
        remainingSeconds: Number(r.remaining_seconds) || 0,
        hasActiveOverride: Boolean(r.has_active_override),
        overridePlanCode:
          r.override_plan_code === 'basic' || r.override_plan_code === 'plus'
            ? r.override_plan_code
            : null,
        overrideExpiresAt: typeof r.override_expires_at === 'string' ? r.override_expires_at : null,
        targetPlanCode:
          r.target_plan_code === 'basic' || r.target_plan_code === 'plus'
            ? r.target_plan_code
            : params.targetPlanCode,
        targetPlanName: String(r.target_plan_name || `EduFlow ${params.targetPlanCode.toUpperCase()}`),
        billingCycle: params.billingCycle,
        durationMonths: Number(r.duration_months) || (params.billingCycle === 'monthly' ? 1 : params.billingCycle === 'quarterly' ? 3 : 12),
        basePriceVnd: Math.round(Number(r.base_price_vnd) || 0),
        promoApplied: Boolean(r.promo_applied),
        promotionId: typeof r.promotion_id === 'string' ? r.promotion_id : null,
        promotionName: typeof r.promotion_name === 'string' ? r.promotion_name : null,
        promotionCode: typeof r.promotion_code === 'string' ? r.promotion_code : null,
        promoDiscountVnd: Math.round(Number(r.promo_discount_vnd) || 0),
        promoErrorCode: typeof r.promo_error_code === 'string' ? r.promo_error_code : null,
        promoErrorMessage: typeof r.promo_error_message === 'string' ? r.promo_error_message : null,
        priceAfterPromoVnd: Math.round(Number(r.price_after_promo_vnd) || 0),
        prorationCreditVnd: Math.round(Number(r.proration_credit_vnd) || 0),
        unusedExcessCreditVnd: Math.round(Number(r.unused_excess_credit_vnd) || 0),
        rawNetVnd: Math.round(Number(r.raw_net_vnd) || 0),
        finalAmountVnd: Math.round(Number(r.final_amount_vnd) || 0),
        projectedStartedAt: typeof r.projected_started_at === 'string' ? r.projected_started_at : null,
        projectedExpiresAt: typeof r.projected_expires_at === 'string' ? r.projected_expires_at : null,
        quotedAt: typeof r.quoted_at === 'string' ? r.quoted_at : null,
        quoteValidUntil: typeof r.quote_valid_until === 'string' ? r.quote_valid_until : null,
        sourceOrderIds: Array.isArray(r.source_order_ids)
          ? r.source_order_ids.map((x) => String(x))
          : [],
        segmentsBreakdown: Array.isArray(r.segments_breakdown)
          ? (r.segments_breakdown as UpgradeProrationSegment[])
          : [],
        isPurchasable: Boolean(r.is_purchasable),
        checkoutAllowed: Boolean(r.checkout_allowed),
        subscriptionScope: r.subscription_scope === 'group' ? 'group' : scope,
        seatLimit: Number(r.seat_limit) || (scope === 'group' ? 3 : 1),
        currentSubscriptionScope:
          r.current_subscription_scope === 'group' || r.current_subscription_scope === 'personal'
            ? r.current_subscription_scope
            : null,
        groupId: typeof r.group_id === 'string' ? r.group_id : null,
        quoteId: typeof r.quote_id === 'string' ? r.quote_id : null,
        pricingVersion: typeof r.pricing_version === 'string' ? r.pricing_version : null,
        checkoutBlockCode: typeof r.checkout_block_code === 'string' ? r.checkout_block_code : null,
        checkoutBlockMessage: typeof r.checkout_block_message === 'string' ? r.checkout_block_message : null,
        promoNote: typeof r.promo_note === 'string' ? r.promo_note : null,
        promoNoteMessage: typeof r.promo_note_message === 'string' ? r.promo_note_message : null,
      },
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      message: err instanceof Error ? err.message : 'Không thể kết nối máy chủ để tính báo giá nâng cấp.',
    };
  }
}

export async function createSubscriptionOrder(
  params: {
    planCode: Exclude<SubscriptionPlanCode, 'free'>;
    billingCycle: BillingCycle;
    requestType?: SubscriptionRequestType;
    idempotencyKey?: string;
  },
  customClient?: SupabaseClient | null
): Promise<PaymentOrderServiceResult<PaymentOrderRecord>> {
  if (params.planCode !== 'basic' && params.planCode !== 'plus') {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: 'Chỉ hỗ trợ tạo đơn cho gói BASIC hoặc PLUS.',
    };
  }
  if (
    params.billingCycle !== 'monthly' &&
    params.billingCycle !== 'quarterly' &&
    params.billingCycle !== 'yearly'
  ) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: 'Chu kỳ thanh toán phải là 1 tháng, 3 tháng hoặc 1 năm.',
    };
  }

  const auth = await getVerifiedClient(customClient);
  if (!auth.ok) return auth;

  const idempotencyKey = params.idempotencyKey || createClientRequestId();

  try {
    const { data, error } = await auth.client.rpc('create_subscription_order', {
      p_plan_code: params.planCode,
      p_billing_cycle: params.billingCycle,
      p_idempotency_key: idempotencyKey,
      p_request_type: params.requestType || 'new',
    });

    if (error) {
      const mapped = classifyRpcError(error.message);
      return { ok: false, errorCode: mapped.code, message: mapped.friendly };
    }

    const payload = data as { idempotent_replay?: boolean; order?: Record<string, unknown> } | null;
    if (!payload?.order) {
      return {
        ok: false,
        errorCode: 'UNKNOWN_ERROR',
        message: 'Máy chủ không trả về thông tin đơn hàng hợp lệ.',
      };
    }

    return {
      ok: true,
      data: mapRpcOrderRow(payload.order),
      idempotentReplay: Boolean(payload.idempotent_replay),
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      message: err instanceof Error ? err.message : 'Lỗi kết nối khi tạo đơn hàng.',
    };
  }
}

export async function listMyPaymentOrders(
  options?: { limit?: number; offset?: number; customClient?: SupabaseClient | null }
): Promise<PaymentOrderServiceResult<PaymentOrderRecord[]>> {
  const auth = await getVerifiedClient(options?.customClient);
  if (!auth.ok) return auth;

  try {
    const { data, error } = await auth.client.rpc('get_my_payment_orders', {
      p_limit: options?.limit ?? 20,
      p_offset: options?.offset ?? 0,
    });

    if (error) {
      const mapped = classifyRpcError(error.message);
      return { ok: false, errorCode: mapped.code, message: mapped.friendly };
    }

    const rows = Array.isArray(data) ? data : [];
    return {
      ok: true,
      data: rows.map((r) => mapRpcOrderRow(r as Record<string, unknown>)),
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      message: err instanceof Error ? err.message : 'Lỗi mạng khi tải lịch sử đơn hàng.',
    };
  }
}

export async function cancelMyPaymentOrder(
  orderId: string,
  reason = 'Giáo viên tự hủy đơn chờ thanh toán',
  customClient?: SupabaseClient | null
): Promise<PaymentOrderServiceResult<PaymentOrderRecord>> {
  if (!isValidUuid(orderId)) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: 'Mã đơn hàng không hợp lệ.',
    };
  }

  const auth = await getVerifiedClient(customClient);
  if (!auth.ok) return auth;

  try {
    const { data, error } = await auth.client.rpc('cancel_my_payment_order', {
      p_order_id: orderId,
      p_reason: reason,
    });

    if (error) {
      const mapped = classifyRpcError(error.message);
      return { ok: false, errorCode: mapped.code, message: mapped.friendly };
    }

    return {
      ok: true,
      data: mapRpcOrderRow((data || {}) as Record<string, unknown>),
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      message: err instanceof Error ? err.message : 'Lỗi mạng khi hủy đơn hàng.',
    };
  }
}

function classifyEdgeFunctionError(
  errorCode: string | undefined,
  fallbackMessage: string
): { code: PaymentOrderErrorCode; friendly: string } {
  const upper = (errorCode || fallbackMessage || '').toUpperCase();
  if (upper.includes('PAYMENTS_DISABLED')) {
    return {
      code: 'PAYMENTS_DISABLED',
      friendly:
        'Cổng thanh toán trực tuyến payOS hiện đang tắt (PAYMENTS_ENABLED=false) trên môi trường này.',
    };
  }
  if (upper.includes('PAYMENT_CONFIG_MISSING')) {
    return {
      code: 'PAYMENT_CONFIG_MISSING',
      friendly: 'Cấu hình cổng thanh toán payOS chưa hoàn tất trên máy chủ.',
    };
  }
  if (upper.includes('PLAN_NOT_PURCHASABLE')) {
    return {
      code: 'PLAN_NOT_PURCHASABLE',
      friendly: 'Gói dịch vụ hiện chưa mở thanh toán thương mại.',
    };
  }
  if (upper.includes('ORDER_CREATION_DISABLED')) {
    return {
      code: 'ORDER_CREATION_DISABLED',
      friendly: 'Hệ thống hiện đang tạm khóa tạo đơn thanh toán mới.',
    };
  }
  if (upper.includes('CYCLE_NOT_PURCHASABLE')) {
    return {
      code: 'CYCLE_NOT_PURCHASABLE',
      friendly: 'Chu kỳ thanh toán này hiện đang tạm ngưng mở bán.',
    };
  }
  if (upper.includes('ORDER_EXPIRED')) {
    return {
      code: 'ORDER_EXPIRED',
      friendly: 'Đơn hàng đã hết hạn thanh toán. Vui lòng tạo đơn mới.',
    };
  }
  if (upper.includes('ORDER_NOT_PENDING')) {
    return {
      code: 'ORDER_NOT_PENDING',
      friendly: 'Đơn hàng không còn ở trạng thái chờ thanh toán.',
    };
  }
  if (upper.includes('PAYOS_TIMEOUT')) {
    return {
      code: 'PAYOS_TIMEOUT',
      friendly: 'Kết nối tới cổng thanh toán payOS quá thời gian chờ. Vui lòng thử lại.',
    };
  }
  if (upper.includes('PAYOS_CREATE_FAILED')) {
    return {
      code: 'PAYOS_CREATE_FAILED',
      friendly: fallbackMessage || 'Không thể khởi tạo phiên thanh toán payOS lúc này.',
    };
  }
  if (upper.includes('CHECKOUT_IN_PROGRESS')) {
    return {
      code: 'UNKNOWN_ERROR',
      friendly: 'Phiên thanh toán cho đơn hàng này đang được khởi tạo. Vui lòng thử lại sau vài giây.',
    };
  }
  // Edge Function trả errorCode riêng + thông điệp thân thiện -> ghép để phân loại đúng mã
  return classifyRpcError(errorCode ? `${errorCode}: ${fallbackMessage}` : fallbackMessage);
}

/**
 * Khởi tạo hoặc tiếp tục phiên thanh toán payOS / VietQR thông qua Edge Function `payment-checkout`.
 * Frontend KHÔNG gửi `amount_vnd` hay `user_id`.
 */
export async function initiatePayosCheckout(
  params:
    | { orderId: string }
    | {
        planCode: Exclude<SubscriptionPlanCode, 'free'>;
        billingCycle: BillingCycle;
        requestType?: SubscriptionRequestType;
        idempotencyKey?: string;
        promotionCode?: string | null;
        promotionId?: string | null;
        scope?: SubscriptionScope;
        /** Số tiền người dùng đang xem (từ báo giá máy chủ) để phát hiện báo giá đã đổi; KHÔNG phải số tiền thu */
        expectedAmountVnd?: number | null;
      },
  customClient?: SupabaseClient | null
): Promise<PaymentOrderServiceResult<PaymentOrderRecord>> {
  const auth = await getVerifiedClient(customClient);
  if (!auth.ok) return auth;

  let requestBody: Record<string, unknown>;
  if ('orderId' in params) {
    if (!isValidUuid(params.orderId)) {
      return { ok: false, errorCode: 'INVALID_INPUT', message: 'Mã đơn hàng không hợp lệ.' };
    }
    requestBody = { orderId: params.orderId };
  } else {
    if (params.planCode !== 'basic' && params.planCode !== 'plus') {
      return {
        ok: false,
        errorCode: 'INVALID_INPUT',
        message: 'Chỉ hỗ trợ thanh toán gói BASIC hoặc PLUS.',
      };
    }
    requestBody = {
      planCode: params.planCode,
      billingCycle: params.billingCycle,
      requestType: params.requestType || 'new',
      idempotencyKey: params.idempotencyKey || createClientRequestId(),
      ...(params.promotionCode?.trim()
        ? { promotionCode: params.promotionCode.trim().toUpperCase() }
        : {}),
      ...(params.promotionId && isValidUuid(params.promotionId)
        ? { promotionId: params.promotionId }
        : {}),
      ...(params.scope === 'group' ? { subscriptionScope: 'group' } : {}),
      ...(typeof params.expectedAmountVnd === 'number' &&
      Number.isSafeInteger(params.expectedAmountVnd) &&
      params.expectedAmountVnd > 0
        ? { expectedAmountVnd: params.expectedAmountVnd }
        : {}),
    };
  }

  try {
    const { data, error } = await auth.client.functions.invoke('payment-checkout', {
      body: requestBody,
    });

    const payload = (data || {}) as {
      ok?: boolean;
      errorCode?: string;
      message?: string;
      reusedExistingLink?: boolean;
      order?: Record<string, unknown>;
    };

    if (error || !payload.ok || !payload.order) {
      const mapped = classifyEdgeFunctionError(
        payload.errorCode,
        payload.message || error?.message || 'Không thể khởi tạo phiên thanh toán payOS.'
      );
      return { ok: false, errorCode: mapped.code, message: mapped.friendly };
    }

    return {
      ok: true,
      data: mapRpcOrderRow(payload.order),
      reusedExistingLink: Boolean(payload.reusedExistingLink),
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      message: err instanceof Error ? err.message : 'Lỗi kết nối khi khởi tạo phiên thanh toán.',
    };
  }
}

/**
 * Tra cứu trạng thái đơn hàng xác thực từ máy chủ qua Edge Function `payment-status`.
 * Khi `forceSync = true`, backend sẽ đối soát trực tiếp với payOS API nếu đủ điều kiện.
 */
export async function fetchPaymentOrderStatus(
  orderId: string,
  options?: { forceSync?: boolean; customClient?: SupabaseClient | null }
): Promise<PaymentOrderServiceResult<PaymentOrderRecord>> {
  if (!isValidUuid(orderId)) {
    return { ok: false, errorCode: 'INVALID_INPUT', message: 'Mã đơn hàng không hợp lệ.' };
  }

  const auth = await getVerifiedClient(options?.customClient);
  if (!auth.ok) return auth;

  try {
    const { data, error } = await auth.client.functions.invoke('payment-status', {
      body: { orderId, forceSync: Boolean(options?.forceSync) },
    });

    const payload = (data || {}) as {
      ok?: boolean;
      errorCode?: string;
      message?: string;
      syncedFromProvider?: boolean;
      providerStatus?: string | null;
      order?: Record<string, unknown>;
    };

    if (error || !payload.ok || !payload.order) {
      const mapped = classifyEdgeFunctionError(
        payload.errorCode,
        payload.message || error?.message || 'Không thể kiểm tra trạng thái đơn hàng.'
      );
      return { ok: false, errorCode: mapped.code, message: mapped.friendly };
    }

    return {
      ok: true,
      data: mapRpcOrderRow(payload.order),
      syncedFromProvider: Boolean(payload.syncedFromProvider),
      providerStatus: payload.providerStatus ?? null,
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      message: err instanceof Error ? err.message : 'Lỗi kết nối khi kiểm tra trạng thái đơn hàng.',
    };
  }
}
