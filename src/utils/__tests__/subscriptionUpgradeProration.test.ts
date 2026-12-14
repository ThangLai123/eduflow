import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SUBSCRIPTION_PLANS } from '../../config/subscriptionPlans';
import { evaluateCheckoutAccess, getMyUpgradeQuote } from '../../services/paymentOrderService';
import { SubscriptionCheckoutView } from '../../components/subscription/SubscriptionCheckoutView';

const WEB_ROOT = path.resolve(__dirname, '../../..');

describe('EduFlow V2 – Subscription Upgrade & Proration (Web UI, Services, Edge Functions & Migration 14)', () => {
  it('1. Không còn thông báo lỗi thời "Chưa hỗ trợ đổi gói giữa kỳ" hay "chốt ở Phase 05C" trong giao diện khách hàng', () => {
    const checkoutSrc = fs.readFileSync(
      path.join(WEB_ROOT, 'src/components/subscription/SubscriptionCheckoutView.tsx'),
      'utf8'
    );
    const pricingSrc = fs.readFileSync(
      path.join(WEB_ROOT, 'src/components/PricingView.tsx'),
      'utf8'
    );

    expect(checkoutSrc).not.toContain('Chưa hỗ trợ đổi gói giữa kỳ');
    expect(checkoutSrc).not.toContain('Phase 05C');
    expect(checkoutSrc).not.toContain('Phase 05B');
    expect(checkoutSrc).not.toContain('Migration');
    expect(checkoutSrc).toContain('Nâng cấp lên EduFlow PLUS');
    expect(checkoutSrc).toContain('Khấu trừ giá trị BASIC chưa sử dụng.');
    expect(checkoutSrc).toContain('Chưa thể tính chi phí nâng cấp. Vui lòng thử lại.');
    expect(checkoutSrc).toContain('Thanh toán nâng cấp');
    expect(checkoutSrc).toContain('Đang tạo thanh toán...');
    expect(checkoutSrc).toContain('Chưa mở thanh toán');
    expect(checkoutSrc).toContain('Bạn có thể đăng ký BASIC sau khi gói PLUS hết hạn');
    expect(checkoutSrc).toContain('getMyUpgradeQuote');
    expect(checkoutSrc).toContain('quoteSeqRef');

    expect(pricingSrc).toContain('Nâng cấp lên PLUS');
    expect(pricingSrc).toContain('Bạn có thể đăng ký BASIC sau khi gói PLUS hết hạn.');
    expect(pricingSrc).toContain('hasTemporaryOverride');
  });

  it('2. CORS allowlist hỗ trợ đầy đủ domain hiện tại eduflow-edu-vn.vercel.app và không dùng wildcard *', () => {
    const corsSrc = fs.readFileSync(
      path.join(WEB_ROOT, 'supabase/functions/_shared/payment/cors.ts'),
      'utf8'
    );
    expect(corsSrc).toContain('https://eduflow-edu-vn.vercel.app');
    expect(corsSrc).toContain('https://eduflow-sepia-two.vercel.app');
    expect(corsSrc).not.toContain("'*'");
  });

  it('3. payment-checkout và payment-status trả về đầy đủ snapshot nâng cấp & proration', () => {
    // Migration 17: bảng phân loại lỗi tạo đơn được tách sang module dùng chung có Deno test riêng
    const checkoutFn =
      fs.readFileSync(path.join(WEB_ROOT, 'supabase/functions/payment-checkout/index.ts'), 'utf8') +
      fs.readFileSync(path.join(WEB_ROOT, 'supabase/functions/_shared/payment/checkoutErrors.ts'), 'utf8');
    expect(checkoutFn).toContain("from '../_shared/payment/checkoutErrors.ts'");
    const statusFn = fs.readFileSync(
      path.join(WEB_ROOT, 'supabase/functions/payment-status/index.ts'),
      'utf8'
    );
    expect(checkoutFn).toContain('proration_credit_vnd');
    expect(checkoutFn).toContain('transaction_type');
    expect(checkoutFn).toContain('CREDIT_EXCEEDS_TARGET');
    expect(checkoutFn).toContain('BELOW_PAYOS_MIN');
    expect(checkoutFn).toContain('PENDING_CONFLICTING_ORDER');
    expect(statusFn).toContain('proration_credit_vnd');
    expect(statusFn).toContain('proration_snapshot');
  });

  it('4. Proposed Migration 14 giữ nguyên bảng giá chính thức, bật RLS cho subscription_paid_segments và có rollback script', () => {
    const mig14Path = path.join(
      WEB_ROOT,
      'supabase/migrations/20261130_14_v2_subscription_upgrade_proration.sql'
    );
    expect(fs.existsSync(mig14Path)).toBe(true);
    const sql = fs.readFileSync(mig14Path, 'utf8');

    expect(sql).toContain('CREATE TABLE IF NOT EXISTS public.subscription_paid_segments');
    expect(sql).toContain('ALTER TABLE public.subscription_paid_segments ENABLE ROW LEVEL SECURITY');
    expect(sql).toContain('uq_payment_orders_one_pending_upgrade_per_user');
    expect(sql).toContain('CREATE OR REPLACE FUNCTION public.get_my_upgrade_quote');
    expect(sql).toContain("'plan_upgrade'");
    expect(sql).toContain('ROLLBACK SCRIPT');
    // Tuyệt đối không tự bật is_purchasable = true hay đổi bảng giá
    expect(sql).not.toMatch(/SET\s+is_purchasable\s*=\s*true/i);
  });

  it('5. Chính sách dự thảo cập nhật rõ quy tắc nâng cấp BASIC -> PLUS, không hạ gói giữa kỳ và giữ nguyên đánh dấu Dự thảo', () => {
    const policySrc = fs.readFileSync(
      path.join(WEB_ROOT, 'src/components/legal/PolicyCenterModal.tsx'),
      'utf8'
    );
    expect(policySrc).toContain('Nâng cấp từ BASIC lên PLUS giữa kỳ');
    expect(policySrc).toContain('Không hỗ trợ hạ từ gói trả phí cao (PLUS) xuống gói thấp (BASIC)');
    expect(policySrc).toContain('Bản dự thảo');
  });

  it('6. getMyUpgradeQuote fail-closed khi RPC chưa triển khai và map chính xác dữ liệu proration từ backend', async () => {
    const validUser = { id: '11111111-1111-4111-8111-111111111111' };

    const missingRpcClient = {
      auth: { getSession: vi.fn().mockResolvedValue({ data: { session: { user: validUser } }, error: null }) },
      rpc: vi.fn().mockResolvedValue({
        data: null,
        error: { message: 'Could not find the function public.get_my_upgrade_quote in the schema cache' },
      }),
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const failRes = await getMyUpgradeQuote({ targetPlanCode: 'plus', billingCycle: 'monthly' }, missingRpcClient as any);
    expect(failRes.ok).toBe(false);
    if (!failRes.ok) {
      expect(failRes.errorCode).toBe('RPC_NOT_DEPLOYED');
    }

    const okClient = {
      auth: { getSession: vi.fn().mockResolvedValue({ data: { session: { user: validUser } }, error: null }) },
      rpc: vi.fn().mockResolvedValue({
        data: {
          ok: true,
          eligible: true,
          action_type: 'upgrade',
          block_code: null,
          message: null,
          suggested_billing_cycles: [],
          has_pending_conflict: false,
          current_plan_code: 'basic',
          current_plan_name: 'EduFlow BASIC',
          current_subscription_id: '22222222-2222-4222-8222-222222222222',
          current_subscription_source: 'payment',
          current_subscription_version: 1,
          current_expires_at: '2026-12-22T00:00:00Z',
          remaining_seconds: 1296000,
          has_active_override: false,
          target_plan_code: 'plus',
          target_plan_name: 'EduFlow PLUS',
          billing_cycle: 'monthly',
          duration_months: 1,
          base_price_vnd: 199000,
          promo_applied: false,
          promo_discount_vnd: 0,
          price_after_promo_vnd: 199000,
          proration_credit_vnd: 49500,
          unused_excess_credit_vnd: 0,
          raw_net_vnd: 149500,
          final_amount_vnd: 149500,
          projected_started_at: '2026-12-07T00:00:00Z',
          projected_expires_at: '2027-01-07T00:00:00Z',
          quoted_at: '2026-12-07T00:00:00Z',
          quote_valid_until: '2026-12-07T00:15:00Z',
          source_order_ids: ['33333333-3333-4333-8333-333333333333'],
          segments_breakdown: [],
          is_purchasable: true,
          checkout_allowed: true,
        },
        error: null,
      }),
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const okRes = await getMyUpgradeQuote({ targetPlanCode: 'plus', billingCycle: 'monthly' }, okClient as any);
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.data.actionType).toBe('upgrade');
      expect(okRes.data.prorationCreditVnd).toBe(49500);
      expect(okRes.data.finalAmountVnd).toBe(149500);
      expect(okRes.data.checkoutAllowed).toBe(true);
    }

    expect(
      evaluateCheckoutAccess({
        isPurchasable: false,
        eligibility: null,
        planCode: 'plus',
        billingCycle: 'monthly',
        amountVnd: 149500,
      }).allowed
    ).toBe(false);
  });

  it('7. SubscriptionCheckoutView hiển thị giao diện nâng cấp gọn, không lặp họ tên/email khi nâng cấp BASIC -> PLUS', () => {
    const plusPlan = SUBSCRIPTION_PLANS.find((p) => p.code === 'plus')!;
    const html = renderToStaticMarkup(
      React.createElement(SubscriptionCheckoutView, {
        plan: plusPlan,
        billingCycle: 'monthly',
        isPurchasable: false,
        requestType: 'upgrade',
        teacherName: 'GV Không Lặp Lại Tên',
        teacherEmail: 'khonglaplai@eduflow.vn',
        currentPlanCode: 'basic',
        currentPlanName: 'BASIC',
        currentExpiresAt: '2026-12-22T00:00:00Z',
        onChangeBillingCycle: () => {},
        onBack: () => {},
      })
    );
    expect(html).toContain('Nâng cấp lên EduFlow PLUS');
    expect(html).toContain('Khấu trừ giá trị BASIC chưa sử dụng.');
    expect(html).toContain('Toàn bộ quyền lợi BASIC');
    expect(html).toContain('Ma trận, đáp án và hướng dẫn chấm');
    expect(html).not.toContain('GV Không Lặp Lại Tên');
    expect(html).not.toContain('khonglaplai@eduflow.vn');
  });
});
