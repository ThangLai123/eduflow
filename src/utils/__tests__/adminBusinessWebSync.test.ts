import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  resolveDisplayPromotionForPlan,
  type PublicPromotionItem,
} from '../../services/promotionAndCmsService';

const WEB_ROOT = path.resolve(__dirname, '../../..');

describe('Admin Business Upgrade – Web Promo Sync, PayOS Security & Question Bank Protection', () => {
  const samplePromos: PublicPromotionItem[] = [
    {
      id: 'p-1',
      name: 'Ưu đãi Khai giảng -20%',
      code: 'KHAIGIANG20',
      applicationMode: 'code',
      applicablePlanCodes: ['basic'],
      applicableBillingCycles: ['monthly', 'quarterly'],
      discountType: 'percentage',
      discountValue: 20,
      maxDiscountVnd: 30000,
      targetAudience: 'all_eligible',
      startsAt: '2026-11-01T00:00:00Z',
      endsAt: '2026-12-31T23:59:59Z',
      description: '',
      termsText: 'Áp dụng 1 lần/tài khoản',
    },
    {
      id: 'p-expired',
      name: 'Ưu đãi đã hết hạn',
      code: 'OLD50',
      applicationMode: 'auto',
      applicablePlanCodes: ['plus'],
      applicableBillingCycles: ['monthly'],
      discountType: 'percentage',
      discountValue: 50,
      maxDiscountVnd: null,
      targetAudience: 'all_eligible',
      startsAt: '2026-10-01T00:00:00Z',
      endsAt: '2026-11-01T00:00:00Z',
      description: '',
      termsText: '',
    },
  ];

  it('hiển thị đúng giá ưu đãi khi còn hạn, tôn trọng trần giảm tối đa và tự quay về giá gốc khi hết hạn', () => {
    const now = Date.parse('2026-11-29T12:00:00Z');
    const basic1m = resolveDisplayPromotionForPlan({
      promotions: samplePromos,
      planCode: 'basic',
      billingCycle: 'monthly',
      originalAmountVnd: 99000,
      nowMs: now,
    });
    expect(basic1m).not.toBeNull();
    expect(basic1m?.discountAmountVnd).toBe(19800);
    expect(basic1m?.finalAmountVnd).toBe(79200);

    const basic3m = resolveDisplayPromotionForPlan({
      promotions: samplePromos,
      planCode: 'basic',
      billingCycle: 'quarterly',
      originalAmountVnd: 199000,
      nowMs: now,
    });
    expect(basic3m?.discountAmountVnd).toBe(30000);
    expect(basic3m?.finalAmountVnd).toBe(169000);

    // Ưu đãi hết hạn trên PLUS tự động quay về giá gốc (null)
    const plus1m = resolveDisplayPromotionForPlan({
      promotions: samplePromos,
      planCode: 'plus',
      billingCycle: 'monthly',
      originalAmountVnd: 199000,
      nowMs: now,
    });
    expect(plus1m).toBeNull();

    // Chu kỳ không áp dụng (yearly) trả null
    const basic12m = resolveDisplayPromotionForPlan({
      promotions: samplePromos,
      planCode: 'basic',
      billingCycle: 'yearly',
      originalAmountVnd: 899000,
      nowMs: now,
    });
    expect(basic12m).toBeNull();
  });

  it('payment-checkout chỉ nhận promotionCode/promotionId và không tin số tiền hay mức giảm từ client', () => {
    const checkoutEdge = fs.readFileSync(
      path.join(WEB_ROOT, 'supabase/functions/payment-checkout/index.ts'),
      'utf8'
    );
    expect(checkoutEdge).toContain('p_promotion_code');
    expect(checkoutEdge).not.toMatch(/body\.amountVnd|body\.discountAmountVnd|body\.finalAmountVnd/);
  });

  it('bảo toàn toàn bộ dịch vụ ngân hàng câu hỏi phục vụ chức năng tạo đề Hybrid của PLUS', () => {
    const assessmentSvc = fs.readFileSync(
      path.join(WEB_ROOT, 'src/services/smartAssessmentService.ts'),
      'utf8'
    );
    const qbSvc = fs.readFileSync(
      path.join(WEB_ROOT, 'src/services/sharedQuestionBankService.ts'),
      'utf8'
    );
    expect(assessmentSvc).toContain('sharedQuestionBankService');
    expect(qbSvc).toContain('question_bank');
    const mig13 = fs.readFileSync(
      path.join(WEB_ROOT, 'supabase/migrations/20261129_13_v2_admin_business_promotions_and_cms.sql'),
      'utf8'
    );
    expect(mig13).not.toMatch(/DROP TABLE.*question_bank/i);
    expect(mig13).not.toMatch(/DELETE FROM.*question_bank/i);
  });
});
