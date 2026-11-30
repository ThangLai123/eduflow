import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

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
    expect(checkoutSrc).toContain('Nâng cấp lên PLUS');
    expect(checkoutSrc).toContain('Giá trị còn lại của gói BASIC được khấu trừ vào chi phí nâng cấp PLUS.');
    expect(checkoutSrc).toContain('Bạn có thể đăng ký BASIC sau khi gói PLUS hết hạn');
    expect(checkoutSrc).toContain('getMyUpgradeQuote');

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
    const checkoutFn = fs.readFileSync(
      path.join(WEB_ROOT, 'supabase/functions/payment-checkout/index.ts'),
      'utf8'
    );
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
      'supabase/migrations/proposed/20261130_14_v2_subscription_upgrade_proration.sql'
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
});
