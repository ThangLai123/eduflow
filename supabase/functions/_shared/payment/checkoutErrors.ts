// ==============================================================================
// EDUFLOW V2 – Phân loại lỗi RPC create_subscription_order -> mã lỗi + HTTP status cho Edge Function
// Thứ tự quan trọng: mã cụ thể hơn đứng trước (VD FREE_DOWNGRADE_NOT_SUPPORTED trước DOWNGRADE_NOT_SUPPORTED).
// Sửa lỗi cũ: FREE_DOWNGRADE_NOT_SUPPORTED không bao giờ khớp; TEST_ALLOWLIST_LIMIT_REACHED bị
// gộp nhầm thành RATE_LIMIT_EXCEEDED.
// ==============================================================================

const RULES: ReadonlyArray<readonly [string, number]> = [
  ['FREE_DOWNGRADE_NOT_SUPPORTED', 409],
  ['DOWNGRADE_NOT_SUPPORTED', 409],
  ['GROUP_TO_PERSONAL_NOT_SUPPORTED', 409],
  ['ALREADY_IN_OTHER_GROUP', 409],
  ['GROUP_SUSPENDED', 403],
  ['PLAN_NOT_PURCHASABLE', 403],
  ['ORDER_CREATION_DISABLED', 403],
  ['CYCLE_NOT_PURCHASABLE', 403],
  ['TEST_ALLOWLIST_LIMIT_REACHED', 429],
  ['RECONCILIATION_PENDING', 409],
  ['QUOTE_CHANGED', 409],
  ['CREDIT_EXCEEDS_TARGET', 400],
  ['ZERO_AMOUNT_UPGRADE', 400],
  ['BELOW_PAYOS_MIN', 400],
  ['UNRECONCILED_PAYMENT_HISTORY', 400],
  ['PENDING_CONFLICTING_ORDER', 409],
  ['PROMO_NOT_FOUND', 400],
  ['PROMO_EXPIRED', 400],
  ['PROMO_NOT_STARTED', 400],
  ['PROMO_NOT_ACTIVE', 400],
  ['PROMO_PLAN_MISMATCH', 400],
  ['PROMO_CYCLE_MISMATCH', 400],
  ['PROMO_SCOPE_MISMATCH', 400],
  ['PROMO_RETURNING_ONLY', 403],
  ['PROMO_AUDIENCE_INELIGIBLE', 403],
  ['PROMO_USER_LIMIT_REACHED', 409],
  ['PROMO_LIMIT_REACHED', 409],
  ['PROMO_INVALID_FINAL_PRICE', 400],
  ['RATE_LIMIT_EXCEEDED', 429],
  ['IDEMPOTENCY_CONFLICT', 409],
  ['INVALID_SCOPE', 400],
];

const FRIENDLY: Record<string, string> = {
  ALREADY_IN_OTHER_GROUP: 'Bạn đang là thành viên của một nhóm khác. Vui lòng rời nhóm trước khi mua gói nhóm.',
  GROUP_TO_PERSONAL_NOT_SUPPORTED: 'Gói nhóm đang còn hạn. Bạn có thể chuyển sang gói cá nhân sau khi gói nhóm hết hạn.',
  GROUP_SUSPENDED: 'Nhóm đang tạm khóa. Vui lòng liên hệ hỗ trợ EduFlow.',
  RECONCILIATION_PENDING: 'Bạn có giao dịch đang được kiểm tra. Vui lòng chờ EduFlow xử lý trước khi tạo đơn mới.',
  QUOTE_CHANGED: 'Số tiền vừa thay đổi. Vui lòng xem lại báo giá.',
  TEST_ALLOWLIST_LIMIT_REACHED: 'Đã đạt giới hạn số đơn thử nghiệm được phê duyệt.',
};

export interface ClassifiedCheckoutError {
  errorCode: string;
  status: number;
  message: string;
}

export function classifyCreateOrderError(rawMessage: string | null | undefined): ClassifiedCheckoutError {
  const message = String(rawMessage || '');
  const upper = message.toUpperCase();
  for (const [code, status] of RULES) {
    if (upper.includes(code)) {
      const errorCode = code === 'PROMO_RETURNING_ONLY' ? 'PROMO_AUDIENCE_INELIGIBLE' : code;
      // Thông điệp RPC dạng "CODE: nội dung" -> chỉ trả phần nội dung tiếng Việt
      const human = FRIENDLY[code] || message.replace(/^[A-Z_]+:\s*/, '').trim() || 'Không thể tạo đơn hàng.';
      return { errorCode, status, message: human };
    }
  }
  return { errorCode: 'ORDER_CREATION_FAILED', status: 400, message: 'Không thể tạo đơn hàng lúc này. Vui lòng thử lại.' };
}

export function normalizeSubscriptionScope(value: unknown): 'personal' | 'group' | null {
  if (value === undefined || value === null || value === '') return 'personal';
  if (value === 'personal' || value === 'group') return value;
  return null;
}
