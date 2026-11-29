import { describe, it, expect, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  SUBSCRIPTION_PLANS,
  BILLING_CYCLE_OPTIONS,
  FEATURE_MATRIX_CATEGORIES,
  PLAN_ORDER,
  getPlanByCode,
  getAllFeatureCodesForPlan,
  planIncludesFeature,
  formatVnd,
  formatPlanPriceDisplay,
} from '../../config/subscriptionPlans';
import {
  calculateSubscriptionExpiry,
  calculateRenewalWindow,
  isLeapYear,
} from '../../utils/subscriptionDuration';
import { getPublicPlans } from '../../services/subscriptionService';

function stripSqlComments(sql: string): string {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split(/\r?\n/)
    .map((line) => line.replace(/--.*$/, ''))
    .join('\n');
}

describe('EDUFLOW V2 – PRICING UPDATE & ENTITLEMENTS (FREE / BASIC / PLUS – 1 THÁNG, 3 THÁNG, 1 NĂM)', () => {
  const rootDir = path.resolve(__dirname, '../../..');

  describe('1. Cấu hình 3 gói, bảng giá chính thức VND và kế thừa quyền (Cases 1–8)', () => {
    it('khai báo đủ đúng 3 gói FREE -> BASIC -> PLUS và 3 chu kỳ 1 tháng / 3 tháng / 1 năm', () => {
      expect(PLAN_ORDER).toEqual(['free', 'basic', 'plus']);
      expect(SUBSCRIPTION_PLANS.map((p) => p.code)).toEqual(['free', 'basic', 'plus']);
      expect(BILLING_CYCLE_OPTIONS.map((c) => c.value)).toEqual(['monthly', 'quarterly', 'yearly']);
    });

    it('Case 1–8: Khớp chính xác 100% bảng giá VND do chủ dự án chốt, không lẫn giá BASIC/PLUS và chưa mở thanh toán', () => {
      const free = getPlanByCode('free');
      const basic = getPlanByCode('basic');
      const plus = getPlanByCode('plus');

      // 1. FREE = 0 đ ở mọi chu kỳ
      expect(free.priceMonthlyVnd).toBe(0);
      expect(free.priceQuarterlyVnd).toBe(0);
      expect(free.priceYearlyVnd).toBe(0);
      expect(free.availabilityStatus).toBe('active');
      expect(formatPlanPriceDisplay(free, 'monthly').amountText).toBe('0 đ');
      expect(formatPlanPriceDisplay(free, 'quarterly').amountText).toBe('0 đ');
      expect(formatPlanPriceDisplay(free, 'yearly').amountText).toBe('0 đ');

      // 2–4. BASIC: 99.000 / 199.000 / 899.000 VND
      expect(basic.priceMonthlyVnd).toBe(99000);
      expect(basic.priceQuarterlyVnd).toBe(199000);
      expect(basic.priceYearlyVnd).toBe(899000);
      expect(basic.availabilityStatus).toBe('coming_soon');
      expect(formatPlanPriceDisplay(basic, 'monthly').amountText).toBe('99.000 đ');
      expect(formatPlanPriceDisplay(basic, 'quarterly').amountText).toBe('199.000 đ');
      expect(formatPlanPriceDisplay(basic, 'yearly').amountText).toBe('899.000 đ');

      // 5–7. PLUS: 199.000 / 399.000 / 1.899.000 VND
      expect(plus.priceMonthlyVnd).toBe(199000);
      expect(plus.priceQuarterlyVnd).toBe(399000);
      expect(plus.priceYearlyVnd).toBe(1899000);
      expect(plus.availabilityStatus).toBe('coming_soon');
      expect(formatPlanPriceDisplay(plus, 'monthly').amountText).toBe('199.000 đ');
      expect(formatPlanPriceDisplay(plus, 'quarterly').amountText).toBe('399.000 đ');
      expect(formatPlanPriceDisplay(plus, 'yearly').amountText).toBe('1.899.000 đ');

      // 8. Không lẫn giá BASIC / PLUS ở bất kỳ chu kỳ nào
      expect(plus.priceMonthlyVnd).toBeGreaterThan(basic.priceMonthlyVnd!);
      expect(plus.priceQuarterlyVnd).toBeGreaterThan(basic.priceQuarterlyVnd!);
      expect(plus.priceYearlyVnd).toBeGreaterThan(basic.priceYearlyVnd!);

      // Kiểm tra định dạng VND chuẩn
      expect(formatVnd(99000)).toBe('99.000 đ');
      expect(formatVnd(1899000)).toBe('1.899.000 đ');

      // Kiểm tra trung bình tháng minh bạch
      expect(formatPlanPriceDisplay(basic, 'quarterly').averageMonthlyText).toContain('66.333 đ');
      expect(formatPlanPriceDisplay(basic, 'yearly').averageMonthlyText).toContain('74.917 đ');
      expect(formatPlanPriceDisplay(plus, 'quarterly').averageMonthlyText).toContain('133.000 đ');
      expect(formatPlanPriceDisplay(plus, 'yearly').averageMonthlyText).toContain('158.250 đ');
    });

    it('không làm thay đổi nguyên tắc kế thừa quyền FREE ⊂ BASIC ⊂ PLUS', () => {
      const freeFeatures = getAllFeatureCodesForPlan('free');
      const basicFeatures = getAllFeatureCodesForPlan('basic');
      const plusFeatures = getAllFeatureCodesForPlan('plus');

      expect(freeFeatures.length).toBe(6);
      for (const f of freeFeatures) {
        expect(basicFeatures).toContain(f);
        expect(plusFeatures).toContain(f);
      }
      for (const f of basicFeatures) {
        expect(plusFeatures).toContain(f);
      }

      expect(planIncludesFeature('free', 'lesson_plan.create_period')).toBe(false);
      expect(planIncludesFeature('free', 'lecture.generate')).toBe(false);
      expect(planIncludesFeature('basic', 'lesson_plan.create_period')).toBe(true);
      expect(planIncludesFeature('basic', 'lesson_plan.create_weekly')).toBe(true);
      expect(planIncludesFeature('basic', 'lecture.generate')).toBe(false);
      expect(planIncludesFeature('plus', 'lecture.generate')).toBe(true);
      expect(planIncludesFeature('plus', 'quick_questions.generate')).toBe(true);
      expect(planIncludesFeature('plus', 'assessment.generate')).toBe(true);
      expect(planIncludesFeature('plus', 'question_bank.compose')).toBe(true);
    });

    it('ma trận so sánh phủ đầy đủ 4 nhóm nghiệp vụ cốt lõi', () => {
      expect(FEATURE_MATRIX_CATEGORIES.length).toBe(4);
      const allCodesInMatrix = FEATURE_MATRIX_CATEGORIES.flatMap((c) =>
        c.rows.map((r) => r.featureCode)
      );
      expect(allCodesInMatrix).toContain('grading.quick_entry');
      expect(allCodesInMatrix).toContain('classes.manage');
      expect(allCodesInMatrix).toContain('analytics.view');
      expect(allCodesInMatrix).toContain('lesson_plan.create_period');
      expect(allCodesInMatrix).toContain('lesson_plan.create_weekly');
      expect(allCodesInMatrix).toContain('lecture.generate');
      expect(allCodesInMatrix).toContain('quick_questions.generate');
      expect(allCodesInMatrix).toContain('assessment.generate');
      expect(allCodesInMatrix).toContain('question_bank.compose');
    });
  });

  describe('2. Tính thời hạn theo tháng lịch thực tế & quy tắc gia hạn (Case 9 & 10)', () => {
    it('Case 9: Cộng đúng 1 tháng, 3 tháng, 12 tháng lịch – xử lý đúng cuối tháng, tháng 2 và năm nhuận (không cố định 30 ngày)', () => {
      expect(isLeapYear(2028)).toBe(true);
      expect(isLeapYear(2026)).toBe(false);

      // Cuối tháng 1 + 1 tháng -> 28/02 (năm thường) và 29/02 (năm nhuận)
      expect(calculateSubscriptionExpiry('2026-01-31T08:00:00.000Z', 'monthly').toISOString()).toBe(
        '2026-02-28T08:00:00.000Z'
      );
      expect(calculateSubscriptionExpiry('2028-01-31T08:00:00.000Z', 'monthly').toISOString()).toBe(
        '2028-02-29T08:00:00.000Z'
      );

      // Chu kỳ 3 tháng (quarterly) không cố định 90 ngày
      expect(calculateSubscriptionExpiry('2026-11-30T10:00:00.000Z', 'quarterly').toISOString()).toBe(
        '2027-02-28T10:00:00.000Z'
      );
      expect(calculateSubscriptionExpiry('2027-11-30T10:00:00.000Z', 'quarterly').toISOString()).toBe(
        '2028-02-29T10:00:00.000Z'
      );
      expect(calculateSubscriptionExpiry('2026-03-31T10:00:00.000Z', 'quarterly').toISOString()).toBe(
        '2026-06-30T10:00:00.000Z'
      );

      // Chu kỳ 12 tháng (yearly) qua năm nhuận
      expect(calculateSubscriptionExpiry('2028-02-29T12:00:00.000Z', 'yearly').toISOString()).toBe(
        '2029-02-28T12:00:00.000Z'
      );
    });

    it('Case 10: Gia hạn khi gói còn hạn nối tiếp từ expires_at cũ (không mất ngày còn lại) và không bật tự động trừ tiền', () => {
      const now = new Date('2026-11-20T00:00:00.000Z');
      const existingExp = new Date('2026-12-10T00:00:00.000Z');

      const activeRenewal = calculateRenewalWindow({
        currentExpiresAt: existingExp,
        cycle: 'quarterly',
        now,
      });
      expect(activeRenewal.preservedRemainingTime).toBe(true);
      expect(activeRenewal.effectiveStartAt.toISOString()).toBe('2026-12-10T00:00:00.000Z');
      expect(activeRenewal.newExpiresAt.toISOString()).toBe('2027-03-10T00:00:00.000Z');
      expect(activeRenewal.autoRenew).toBe(false);

      // Đã hết hạn -> tính từ hiện tại
      const expiredRenewal = calculateRenewalWindow({
        currentExpiresAt: '2026-11-01T00:00:00.000Z',
        cycle: 'quarterly',
        now,
      });
      expect(expiredRenewal.preservedRemainingTime).toBe(false);
      expect(expiredRenewal.effectiveStartAt.toISOString()).toBe('2026-11-20T00:00:00.000Z');
      expect(expiredRenewal.newExpiresAt.toISOString()).toBe('2027-02-20T00:00:00.000Z');
      expect(expiredRenewal.autoRenew).toBe(false);
    });
  });

  describe('3. Kiểm tra getPublicPlans (hỗ trợ price_quarterly_vnd & tương thích ngược trước Migration 06)', () => {
    it('đọc đủ 3 cột giá từ Supabase và tự fallback an toàn nếu cột price_quarterly_vnd chưa tồn tại', async () => {
      const fullMock = {
        from: vi.fn(() => ({
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              order: vi.fn(async () => ({
                data: [
                  {
                    id: 'p-basic',
                    code: 'basic',
                    name: 'BASIC',
                    description: 'Basic',
                    tier_level: 1,
                    price_monthly_vnd: 99000,
                    price_quarterly_vnd: 199000,
                    price_yearly_vnd: 899000,
                    is_public: true,
                    is_purchasable: false,
                    ai_daily_limit: 8,
                    ai_monthly_limit: 40,
                    plan_features: [],
                  },
                ],
                error: null,
              })),
            })),
          })),
        })),
      } as unknown as SupabaseClient;

      const fullRes = await getPublicPlans(fullMock);
      expect(fullRes.ok).toBe(true);
      if (fullRes.ok) {
        expect(fullRes.data[0].priceMonthlyVnd).toBe(99000);
        expect(fullRes.data[0].priceQuarterlyVnd).toBe(199000);
        expect(fullRes.data[0].priceYearlyVnd).toBe(899000);
        expect(fullRes.data[0].isPurchasable).toBe(false);
      }

      // Fallback khi cột price_quarterly_vnd chưa có trên DB (42703)
      let callCount = 0;
      const legacyMock = {
        from: vi.fn(() => ({
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              order: vi.fn(async () => {
                callCount += 1;
                if (callCount === 1) {
                  return {
                    data: null,
                    error: {
                      code: '42703',
                      message: 'column subscription_plans.price_quarterly_vnd does not exist',
                    },
                  };
                }
                return {
                  data: [
                    {
                      id: 'p-plus',
                      code: 'plus',
                      name: 'PLUS',
                      description: 'Plus',
                      tier_level: 2,
                      price_monthly_vnd: null,
                      price_yearly_vnd: null,
                      is_public: true,
                      is_purchasable: false,
                      ai_daily_limit: 25,
                      ai_monthly_limit: 180,
                      plan_features: [],
                    },
                  ],
                  error: null,
                };
              }),
            })),
          })),
        })),
      } as unknown as SupabaseClient;

      const legacyRes = await getPublicPlans(legacyMock);
      expect(legacyRes.ok).toBe(true);
      expect(callCount).toBe(2);
      if (legacyRes.ok) {
        expect(legacyRes.data[0].priceQuarterlyVnd).toBeNull();
        expect(legacyRes.data[0].isPurchasable).toBe(false);
      }
    });
  });

  describe('4. Kiểm tra Migration 06 SQL & PricingView UI (Cases 11–15)', () => {
    const pricingViewPath = path.join(rootDir, 'src/components/PricingView.tsx');
    const pricingViewCode = fs.readFileSync(pricingViewPath, 'utf8');

    it('Case 11, 12, 14: PricingView có 3 tab chu kỳ responsive 320px, hiển thị Chưa mở thanh toán, KHÔNG gắn nhãn Tiết kiệm nhất / Giá tốt nhất cho gói năm', () => {
      expect(pricingViewCode).toContain('grid-cols-3');
      expect(pricingViewCode).toContain('grid-cols-1 lg:grid-cols-3');
      expect(pricingViewCode).toContain('overflow-x-auto');
      expect(pricingViewCode).toContain('min-w-[600px]');
      expect(pricingViewCode).toContain('min-h-[44px]');
      expect(pricingViewCode).toContain('Chưa mở thanh toán');

      // Tuyệt đối không dùng nhãn sai lệch cho gói năm & không tạo đơn hàng giả
      expect(pricingViewCode).not.toContain('Tiết kiệm nhất');
      expect(pricingViewCode).not.toContain('Giá tốt nhất');
      expect(pricingViewCode).not.toContain('/api/payment');
      expect(pricingViewCode).not.toContain('vnpay');
      expect(pricingViewCode).not.toContain('Giảm 50%');

      // Không lộ tên bảng Database kỹ thuật trên giao diện giáo viên
      expect(pricingViewCode).not.toContain('user_subscriptions');
      expect(pricingViewCode).not.toContain('payment_orders');
      expect(pricingViewCode).not.toContain('ai_usage');
      expect(pricingViewCode).not.toContain('teacher_materials');
    });

    it('Case 10, 12, 13: Migration 06 bổ sung price_quarterly_vnd, cập nhật CHECK quarterly, upsert đúng giá VND, giữ is_purchasable = false và không phá hủy dữ liệu/RLS', () => {
      const m06Path = path.join(
        rootDir,
        'supabase/migrations/20261120_06_v2_pricing_quarterly_and_official_prices.sql'
      );
      expect(fs.existsSync(m06Path)).toBe(true);
      const sql = stripSqlComments(fs.readFileSync(m06Path, 'utf8'));

      expect(sql).toContain('ADD COLUMN IF NOT EXISTS price_quarterly_vnd integer');
      expect(sql).toContain("'quarterly'");
      expect(sql).toContain('chk_user_subscriptions_billing_cycle');
      expect(sql).toContain('chk_payment_orders_billing_cycle');
      expect(sql).toContain('ON CONFLICT (code) DO UPDATE');
      expect(sql).toContain('99000');
      expect(sql).toContain('199000');
      expect(sql).toContain('899000');
      expect(sql).toContain('399000');
      expect(sql).toContain('1899000');
      expect(sql).toContain('is_purchasable      = false');
      expect(sql).toContain('fn_v2_calculate_subscription_expiry');
      expect(sql).toContain('fn_v2_calculate_renewal_expiry');

      // Bảo vệ tuyệt đối không DROP TABLE, TRUNCATE, DELETE hay sửa RLS
      expect(sql).not.toMatch(/\bDROP\s+TABLE\b/i);
      expect(sql).not.toMatch(/\bTRUNCATE\b/i);
      expect(sql).not.toMatch(/\bDELETE\s+FROM\b/i);
      expect(sql).not.toMatch(/\bDROP\s+POLICY\b/i);
    });

    it('Case 15: Không ảnh hưởng các chức năng Nhập điểm, Phân tích, Tạo giáo án và giữ đủ 3 tài liệu thiết kế', () => {
      expect(fs.existsSync(path.join(rootDir, 'docs/EDUFLOW_V2_ARCHITECTURE.md'))).toBe(true);
      expect(fs.existsSync(path.join(rootDir, 'docs/EDUFLOW_V2_PLAN_MATRIX.md'))).toBe(true);
      expect(fs.existsSync(path.join(rootDir, 'docs/EDUFLOW_V2_DATABASE_DESIGN.md'))).toBe(true);

      const appCode = fs.readFileSync(path.join(rootDir, 'src/App.tsx'), 'utf8');
      const sidebarCode = fs.readFileSync(
        path.join(rootDir, 'src/components/layout/AppSidebar.tsx'),
        'utf8'
      );

      expect(appCode).toContain("currentTab === 'pricing'");
      expect(appCode).toContain('<PricingView');
      expect(appCode).toContain('<ClassAndGradingUnifiedView');
      expect(appCode).toContain('<AnalyticsView');
      expect(appCode).toContain('<ExamGradingView');
      expect(appCode).toContain('<LessonPlanCreatorView');
      expect(sidebarCode).toContain("id: 'pricing'");
    });
  });
});
