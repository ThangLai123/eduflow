// Tính toán hiển thị giá từ bảng giá thực tế (không hardcode % tiết kiệm).

export type PricingCycle = 'monthly' | 'quarterly' | 'yearly';

export const CYCLE_MONTHS: Record<PricingCycle, number> = { monthly: 1, quarterly: 3, yearly: 12 };

export interface CyclePriceInfo {
  /** Tổng tiền phải trả cho cả chu kỳ */
  totalVnd: number;
  months: number;
  /** Giá bình quân mỗi tháng (làm tròn xuống nghìn đồng để không phóng đại mức tiết kiệm) */
  averageMonthlyVnd: number;
  /** Số tiền tiết kiệm so với trả theo tháng (0 nếu không tiết kiệm) */
  savingsVnd: number;
  /** % tiết kiệm làm tròn xuống, 0 nếu không tiết kiệm */
  savingsPercent: number;
}

export function computeCyclePrice(
  monthlyVnd: number | null | undefined,
  cycleVnd: number | null | undefined,
  cycle: PricingCycle
): CyclePriceInfo | null {
  const months = CYCLE_MONTHS[cycle];
  if (typeof cycleVnd !== 'number' || !Number.isFinite(cycleVnd) || cycleVnd <= 0) return null;
  const average = Math.floor(cycleVnd / months / 1000) * 1000;
  const reference = typeof monthlyVnd === 'number' && monthlyVnd > 0 ? monthlyVnd * months : 0;
  const savings = reference > cycleVnd ? reference - cycleVnd : 0;
  const percent = reference > 0 && savings > 0 ? Math.floor((savings / reference) * 100) : 0;
  return { totalVnd: cycleVnd, months, averageMonthlyVnd: average, savingsVnd: savings, savingsPercent: percent };
}

export function formatVnd(amount: number): string {
  return `${new Intl.NumberFormat('vi-VN').format(Math.round(amount))}đ`;
}
