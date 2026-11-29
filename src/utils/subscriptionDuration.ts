import type { BillingCycle } from '../config/subscriptionPlans';

// ==============================================================================
// EDUFLOW V2 – PRICING UPDATE – TÍNH THỜI HẠN ĐĂNG KÝ THEO THÁNG LỊCH THỰC TẾ
// ==============================================================================
// - Monthly  : cộng 1 tháng lịch (KHÔNG cố định 30 ngày)
// - Quarterly: cộng 3 tháng lịch (KHÔNG cố định 90 ngày)
// - Yearly   : cộng 12 tháng lịch (KHÔNG cố định 365 ngày)
// - Xử lý chính xác ngày cuối tháng (31 -> 30/28/29), tháng 2 và năm nhuận.
// - Quy tắc gia hạn: nối tiếp từ ngày hết hạn cũ nếu còn hạn để không mất thời gian còn lại.
// - Chưa kích hoạt tự động gia hạn hay tự động trừ tiền (`autoRenew = false`).
// ==============================================================================

export const BILLING_CYCLE_MONTHS: Record<BillingCycle, number> = {
  monthly: 1,
  quarterly: 3,
  yearly: 12,
};

/**
 * Kiểm tra năm nhuận theo lịch Gregory (dương lịch).
 */
export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * Trả về số ngày của một tháng trong năm (monthIndex: 0 = tháng 1 ... 11 = tháng 12).
 */
export function getDaysInMonth(year: number, monthIndex: number): number {
  const normalizedYear = year + Math.floor(monthIndex / 12);
  const normalizedMonth = ((monthIndex % 12) + 12) % 12;
  const days = [31, isLeapYear(normalizedYear) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return days[normalizedMonth];
}

/**
 * Cộng đúng `monthsToAdd` tháng lịch theo UTC, bảo toàn giờ/phút/giây và kẹp ngày hợp lệ
 * vào ngày cuối tháng đích khi ngày gốc vượt quá số ngày của tháng đích.
 *
 * Ví dụ:
 * - 2026-01-31 + 1 tháng  -> 2026-02-28 (năm thường)
 * - 2028-01-31 + 1 tháng  -> 2028-02-29 (năm nhuận)
 * - 2026-11-30 + 3 tháng  -> 2027-02-28
 * - 2027-11-30 + 3 tháng  -> 2028-02-29 (năm nhuận)
 * - 2028-02-29 + 12 tháng -> 2029-02-28
 */
export function addCalendarMonthsUtc(baseDate: Date, monthsToAdd: number): Date {
  const srcYear = baseDate.getUTCFullYear();
  const srcMonth = baseDate.getUTCMonth();
  const srcDay = baseDate.getUTCDate();

  const totalMonths = srcYear * 12 + srcMonth + monthsToAdd;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = ((totalMonths % 12) + 12) % 12;
  const maxDayInTarget = getDaysInMonth(targetYear, targetMonth);
  const clampedDay = Math.min(srcDay, maxDayInTarget);

  return new Date(
    Date.UTC(
      targetYear,
      targetMonth,
      clampedDay,
      baseDate.getUTCHours(),
      baseDate.getUTCMinutes(),
      baseDate.getUTCSeconds(),
      baseDate.getUTCMilliseconds()
    )
  );
}

/**
 * Tính thời điểm hết hạn cho một chu kỳ đăng ký mới từ mốc `startDate`.
 */
export function calculateSubscriptionExpiry(
  startDate: Date | string,
  cycle: BillingCycle
): Date {
  const base = startDate instanceof Date ? new Date(startDate.getTime()) : new Date(startDate);
  if (Number.isNaN(base.getTime())) {
    throw new Error('Thời điểm bắt đầu không hợp lệ.');
  }
  return addCalendarMonthsUtc(base, BILLING_CYCLE_MONTHS[cycle]);
}

export interface RenewalCalculationResult {
  effectiveStartAt: Date;
  newExpiresAt: Date;
  preservedRemainingTime: boolean;
  autoRenew: false;
}

/**
 * Quy tắc gia hạn an toàn:
 * - Nếu gói hiện tại vẫn còn hạn (`currentExpiresAt > now`): cộng nối tiếp từ `currentExpiresAt`
 *   để giáo viên KHÔNG bị mất thời gian sử dụng còn lại.
 * - Nếu đã hết hạn hoặc đăng ký mới: tính từ `now`.
 * - Luôn trả `autoRenew: false` (chưa kích hoạt tự động gia hạn / trừ tiền).
 */
export function calculateRenewalWindow(params: {
  currentExpiresAt?: Date | string | null;
  cycle: BillingCycle;
  now?: Date;
}): RenewalCalculationResult {
  const nowDate = params.now ? new Date(params.now.getTime()) : new Date();
  const currentExp =
    params.currentExpiresAt instanceof Date
      ? new Date(params.currentExpiresAt.getTime())
      : params.currentExpiresAt
      ? new Date(params.currentExpiresAt)
      : null;

  const hasValidRemaining =
    Boolean(currentExp && !Number.isNaN(currentExp.getTime()) && currentExp.getTime() > nowDate.getTime());

  const effectiveStartAt = hasValidRemaining && currentExp ? currentExp : nowDate;
  const newExpiresAt = calculateSubscriptionExpiry(effectiveStartAt, params.cycle);

  return {
    effectiveStartAt,
    newExpiresAt,
    preservedRemainingTime: hasValidRemaining,
    autoRenew: false,
  };
}
