import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  isPayosTestWebhook,
  isValidPayosCurrency,
} from '../../../supabase/functions/_shared/payment/payosClient';
import {
  computeExpiryWarning,
  getMySubscriptionHistory,
} from '../../services/subscriptionService';
import {
  addCalendarMonthsUtc,
  calculateRenewalWindow,
} from '../subscriptionDuration';
import {
  evaluateCheckoutAccess,
  formatVndCompact,
  getMyCheckoutEligibility,
} from '../../services/paymentOrderService';

const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');

describe('Phase 05C – Subscription Activation, Lifecycle, Expiry & V1 API Hardening', () => {
  it('computes calendar-month expiry accurately across month-end, February, leap year, and consecutive renewals', () => {
    // 2026-01-31 + 1 month = 2026-02-28 (non-leap)
    expect(addCalendarMonthsUtc(new Date('2026-01-31T03:00:00Z'), 1).toISOString()).toBe(
      '2026-02-28T03:00:00.000Z'
    );
    // 2028-01-31 + 1 month = 2028-02-29 (leap year)
    expect(addCalendarMonthsUtc(new Date('2028-01-31T03:00:00Z'), 1).toISOString()).toBe(
      '2028-02-29T03:00:00.000Z'
    );
    // 2026-11-30 + 3 months = 2027-02-28
    expect(addCalendarMonthsUtc(new Date('2026-11-30T03:00:00Z'), 3).toISOString()).toBe(
      '2027-02-28T03:00:00.000Z'
    );
    // 2028-02-29 + 12 months = 2029-02-28
    expect(addCalendarMonthsUtc(new Date('2028-02-29T03:00:00Z'), 12).toISOString()).toBe(
      '2029-02-28T03:00:00.000Z'
    );

    // Renewal while active preserves remaining time (15/12/2026 + 3m -> 15/03/2027)
    const activeRenew = calculateRenewalWindow({
      currentExpiresAt: '2026-12-15T10:00:00Z',
      cycle: 'quarterly',
      now: new Date('2026-12-01T10:00:00Z'),
    });
    expect(activeRenew.preservedRemainingTime).toBe(true);
    expect(activeRenew.newExpiresAt.toISOString()).toBe('2027-03-15T10:00:00.000Z');

    // Renewal after expiry starts from now (never adds onto past expiry date)
    const expiredRenew = calculateRenewalWindow({
      currentExpiresAt: '2026-10-01T10:00:00Z',
      cycle: 'monthly',
      now: new Date('2026-12-01T10:00:00Z'),
    });
    expect(expiredRenew.preservedRemainingTime).toBe(false);
    expect(expiredRenew.newExpiresAt.toISOString()).toBe('2027-01-01T10:00:00.000Z');
  });

  it('produces accurate in-app expiry warnings for 7 days, 3 days, 1 day, and expired states', () => {
    const now = new Date('2026-12-01T00:00:00Z');

    expect(
      computeExpiryWarning({
        planCode: 'basic',
        expiresAt: '2026-12-07T12:00:00Z',
        isExpired: false,
        now,
      }).level
    ).toBe('7_days');

    expect(
      computeExpiryWarning({
        planCode: 'basic',
        expiresAt: '2026-12-03T12:00:00Z',
        isExpired: false,
        now,
      }).level
    ).toBe('3_days');

    expect(
      computeExpiryWarning({
        planCode: 'plus',
        expiresAt: '2026-12-01T18:00:00Z',
        isExpired: false,
        now,
      }).level
    ).toBe('1_day');

    expect(
      computeExpiryWarning({
        planCode: 'free',
        expiresAt: '2026-11-30T00:00:00Z',
        isExpired: true,
        now,
      }).level
    ).toBe('expired');

    expect(
      computeExpiryWarning({
        planCode: 'free',
        expiresAt: null,
        isExpired: false,
        now,
      }).level
    ).toBeNull();
  });

  it('hardens payOS test webhook detection (does not rely solely on orderCode=123) and enforces VND currency', () => {
    // Official test webhook matches BOTH orderCode=123 and sample paymentLinkId / VQRIO123
    expect(
      isPayosTestWebhook({
        orderCode: 123,
        paymentLinkId: '124c33293c43417ab7879e14c8d9eb18',
        description: 'VQRIO123',
      })
    ).toBe(true);

    // OrderCode=123 alone WITHOUT sample paymentLinkId or VQRIO123 is NOT falsely treated as test webhook
    expect(
      isPayosTestWebhook({
        orderCode: 123,
        paymentLinkId: 'real_link_999',
        description: 'EDF20261125001',
      })
    ).toBe(false);

    expect(isValidPayosCurrency({ currency: 'VND' })).toBe(true);
    expect(isValidPayosCurrency({ currency: 'USD' })).toBe(false);
  });

  it('loads teacher subscription history via RPC get_my_subscription_history', async () => {
    const mockClient = {
      auth: {
        getSession: async () => ({
          data: { session: { user: { id: '11111111-1111-4111-8111-111111111111' } } },
          error: null,
        }),
      },
      rpc: async (fn: string) => {
        expect(fn).toBe('get_my_subscription_history');
        return {
          data: [
            {
              id: 'hist-1',
              subscription_id: 'sub-1',
              plan_code: 'basic',
              plan_name: 'BASIC',
              action: 'assign',
              actor_type: 'payment_webhook',
              reason: 'Tự động kích hoạt gói BASIC (3 tháng)',
              created_at: '2026-11-25T10:00:00Z',
              metadata: { order_code: 'EDF-20261125-ABC123' },
            },
          ],
          error: null,
        };
      },
    };
    const res = await getMySubscriptionHistory(10, mockClient as never);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data).toHaveLength(1);
      expect(res.data[0].planCode).toBe('basic');
      expect(res.data[0].actorType).toBe('payment_webhook');
    }
  });

  it('enforces Migration 10 atomic activation, advisory user lock, unique order linking, and policy blocks', () => {
    const mig10 = fs.readFileSync(
      path.join(REPO_ROOT, 'supabase/migrations/20261125_10_v2_subscription_activation_and_lifecycle.sql'),
      'utf8'
    );
    expect(mig10).toContain('CREATE TABLE IF NOT EXISTS public.subscription_order_activations');
    expect(mig10).toContain('CONSTRAINT uq_sub_order_activations_order UNIQUE (payment_order_id)');
    expect(mig10).toContain('pg_advisory_xact_lock(hashtextextended(v_order.user_id::text, 20260201))');
    expect(mig10).toContain('rpc_activate_paid_subscription');
    expect(mig10).toContain('rpc_retry_subscription_activation');
    expect(mig10).toContain('GRANT EXECUTE ON FUNCTION public.rpc_activate_paid_subscription(uuid, text, uuid) TO service_role');
    expect(mig10).toContain('UPGRADE_POLICY_PENDING');
    expect(mig10).toContain('DOWNGRADE_NOT_SUPPORTED');
    expect(mig10).toContain('fn_v2_add_calendar_months_vn');
  });

  it('locks down legacy V1 Gemini AI APIs (generate-exam Edge Function and Vite dev middleware)', () => {
    const legacyEdge = fs.readFileSync(
      path.join(REPO_ROOT, 'supabase/functions/generate-exam/index.ts'),
      'utf8'
    );
    expect(legacyEdge).toContain('auth.getUser(jwt)');
    expect(legacyEdge).toContain('rpc_reserve_ai_quota');
    expect(legacyEdge).toContain('rpc_finalize_ai_usage');
    expect(legacyEdge).toContain('assessment.generate');

    const viteMiddleware = fs.readFileSync(
      path.join(REPO_ROOT, 'src/server/viteApiPlugin.ts'),
      'utf8'
    );
    expect(viteMiddleware).toContain('V1_AI_API_DEPRECATED');
    expect(viteMiddleware).toContain('res.statusCode = 410');
    expect(viteMiddleware).not.toContain('callGeminiToGenerateExam');

    // Webhook & payment-status MUST NOT drop/block reconciliation when PAYMENTS_ENABLED=false
    const webhookFn = fs.readFileSync(
      path.join(REPO_ROOT, 'supabase/functions/payment-webhook/index.ts'),
      'utf8'
    );
    expect(webhookFn).toContain('rpc_retry_subscription_activation');
    expect(webhookFn).not.toContain("Deno.env.get('PAYMENTS_ENABLED')");

    const statusFn = fs.readFileSync(
      path.join(REPO_ROOT, 'supabase/functions/payment-status/index.ts'),
      'utf8'
    );
    expect(statusFn).toContain("action === 'retry_activation'");
    expect(statusFn).not.toContain("Deno.env.get('PAYMENTS_ENABLED') === 'true'");
  });

  it('unlocks checkout button ONLY for allowlisted plan/cycle/amount and keeps all other users locked', async () => {
    const allowlisted = {
      authenticated: true,
      isAllowlisted: true,
      allowedPlanCodes: ['basic'],
      allowedBillingCycles: ['monthly' as const],
      maxAmountVnd: 99000,
      maxOrders: 1,
      usedOrders: 0,
      remainingOrders: 1,
      validUntil: '2026-11-26T23:00:00Z',
    };

    // BASIC 1 tháng 99.000đ -> MỞ
    expect(
      evaluateCheckoutAccess({
        isPurchasable: false,
        eligibility: allowlisted,
        planCode: 'basic',
        billingCycle: 'monthly',
        amountVnd: 99000,
      })
    ).toEqual({ allowed: true, mode: 'allowlist' });
    expect(formatVndCompact(99000)).toBe('99.000đ');

    // BASIC 3 tháng 199.000đ -> KHÓA
    expect(
      evaluateCheckoutAccess({
        isPurchasable: false,
        eligibility: allowlisted,
        planCode: 'basic',
        billingCycle: 'quarterly',
        amountVnd: 199000,
      })
    ).toEqual({ allowed: false, mode: 'locked' });

    // PLUS 1 tháng -> KHÓA
    expect(
      evaluateCheckoutAccess({
        isPurchasable: false,
        eligibility: allowlisted,
        planCode: 'plus',
        billingCycle: 'monthly',
        amountVnd: 199000,
      })
    ).toEqual({ allowed: false, mode: 'locked' });

    // Giáo viên không nằm trong allowlist -> KHÓA
    expect(
      evaluateCheckoutAccess({
        isPurchasable: false,
        eligibility: { ...allowlisted, isAllowlisted: false, remainingOrders: 0 },
        planCode: 'basic',
        billingCycle: 'monthly',
        amountVnd: 99000,
      })
    ).toEqual({ allowed: false, mode: 'locked' });

    // Đọc từ RPC backend `get_my_checkout_eligibility`
    const mockClient = {
      auth: {
        getSession: async () => ({
          data: { session: { user: { id: '11111111-1111-4111-8111-111111111111' } } },
          error: null,
        }),
      },
      rpc: async (fn: string) => {
        expect(fn).toBe('get_my_checkout_eligibility');
        return {
          data: {
            authenticated: true,
            is_allowlisted: true,
            allowed_plan_codes: ['basic'],
            allowed_billing_cycles: ['monthly'],
            max_amount_vnd: 99000,
            max_orders: 1,
            used_orders: 0,
            remaining_orders: 1,
            valid_until: '2026-11-26T23:00:00Z',
          },
          error: null,
        };
      },
    };
    const elRes = await getMyCheckoutEligibility(mockClient as never);
    expect(elRes.ok).toBe(true);
    if (elRes.ok) {
      expect(elRes.data.isAllowlisted).toBe(true);
      expect(elRes.data.maxAmountVnd).toBe(99000);
    }
  });
});
