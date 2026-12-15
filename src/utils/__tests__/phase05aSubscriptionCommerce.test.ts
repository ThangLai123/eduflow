import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SUBSCRIPTION_PLANS } from '../../config/subscriptionPlans';
import { DisabledPreviewPaymentAdapter } from './fixtures/previewPaymentAdapter';
import {
  cancelMyPaymentOrder,
  clearPendingCheckoutSelection,
  createSubscriptionOrder,
  formatVndAmount,
  listMyPaymentOrders,
  readPendingCheckoutSelection,
  savePendingCheckoutSelection,
} from '../../services/paymentOrderService';
import { addCalendarMonthsUtc, calculateSubscriptionExpiry } from '../subscriptionDuration';

const ROOT_DIR = path.resolve(__dirname, '..', '..', '..');

describe('EduFlow V2 Phase 05A – Subscription Commerce, Orders & Security', () => {
  it('enforces exact official VND integer prices across FREE, BASIC, PLUS and 3 cycles', () => {
    const byCode = new Map(SUBSCRIPTION_PLANS.map((p) => [p.code, p]));
    expect(byCode.get('free')?.priceMonthlyVnd).toBe(0);
    expect(byCode.get('basic')?.priceMonthlyVnd).toBe(99000);
    expect(byCode.get('basic')?.priceQuarterlyVnd).toBe(199000);
    expect(byCode.get('basic')?.priceYearlyVnd).toBe(899000);
    expect(byCode.get('plus')?.priceMonthlyVnd).toBe(199000);
    expect(byCode.get('plus')?.priceQuarterlyVnd).toBe(399000);
    expect(byCode.get('plus')?.priceYearlyVnd).toBe(1899000);
    expect(formatVndAmount(1899000)).toContain('1.899.000');

    // Calendar month edge cases (Feb, leap year, end of month)
    expect(addCalendarMonthsUtc(new Date('2026-01-31T10:00:00Z'), 1).toISOString()).toBe(
      '2026-02-28T10:00:00.000Z'
    );
    expect(addCalendarMonthsUtc(new Date('2028-01-31T10:00:00Z'), 1).toISOString()).toBe(
      '2028-02-29T10:00:00.000Z'
    );
    expect(calculateSubscriptionExpiry('2027-11-30T16:59:00Z', 'quarterly').toISOString()).toBe(
      '2028-02-29T16:59:00.000Z'
    );
  });

  it('persists and restores PendingCheckoutSelection across guest login flow', () => {
    clearPendingCheckoutSelection();
    expect(readPendingCheckoutSelection()).toBeNull();

    savePendingCheckoutSelection({
      planCode: 'plus',
      billingCycle: 'quarterly',
      requestType: 'new',
      savedAt: '2026-11-25T10:00:00Z',
    });
    const restored = readPendingCheckoutSelection();
    expect(restored?.planCode).toBe('plus');
    expect(restored?.billingCycle).toBe('quarterly');

    clearPendingCheckoutSelection();
    expect(readPendingCheckoutSelection()).toBeNull();
  });

  it('calls create_subscription_order RPC without client-supplied amount/user_id and handles error codes', async () => {
    const rpcCalls: Array<{ fn: string; args: Record<string, unknown> }> = [];
    const mockClient = {
      auth: {
        getSession: async () => ({
          data: { session: { user: { id: '22222222-2222-4222-8222-222222222222' } } },
          error: null,
        }),
      },
      rpc: async (fn: string, args: Record<string, unknown>) => {
        rpcCalls.push({ fn, args });
        if (args.p_idempotency_key === 'key-conflict-123') {
          return { data: null, error: { message: 'IDEMPOTENCY_CONFLICT: mismatch' } };
        }
        if (args.p_plan_code === 'basic') {
          return { data: null, error: { message: 'PLAN_NOT_PURCHASABLE: locked' } };
        }
        return {
          data: {
            idempotent_replay: false,
            order: {
              id: '33333333-3333-4333-8333-333333333333',
              order_code: 'EDF-20261125-ABC123',
              plan_code: 'plus',
              plan_name: 'EduFlow PLUS',
              billing_cycle: 'quarterly',
              duration_months: 3,
              amount_vnd: 399000,
              currency: 'VND',
              provider: 'pending_selection',
              status: 'pending',
              expires_at: '2026-11-26T10:00:00Z',
              created_at: '2026-11-25T10:00:00Z',
              plan_snapshot: {
                plan_code: 'plus',
                plan_name: 'EduFlow PLUS',
                billing_cycle: 'quarterly',
                duration_months: 3,
                amount_vnd: 399000,
                currency: 'VND',
              },
            },
          },
          error: null,
        };
      },
    };

    const lockedRes = await createSubscriptionOrder(
      { planCode: 'basic', billingCycle: 'monthly', idempotencyKey: 'key-locked-123' },
      mockClient as never
    );
    expect(lockedRes.ok).toBe(false);
    if (!lockedRes.ok) expect(lockedRes.errorCode).toBe('PLAN_NOT_PURCHASABLE');

    const conflictRes = await createSubscriptionOrder(
      { planCode: 'plus', billingCycle: 'yearly', idempotencyKey: 'key-conflict-123' },
      mockClient as never
    );
    expect(conflictRes.ok).toBe(false);
    if (!conflictRes.ok) expect(conflictRes.errorCode).toBe('IDEMPOTENCY_CONFLICT');

    const okRes = await createSubscriptionOrder(
      { planCode: 'plus', billingCycle: 'quarterly', idempotencyKey: 'key-valid-123456' },
      mockClient as never
    );
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.data.orderCode).toBe('EDF-20261125-ABC123');
      expect(okRes.data.amountVnd).toBe(399000);
      expect(okRes.data.status).toBe('pending');
    }

    // Verify client NEVER passes amount_vnd or user_id
    for (const call of rpcCalls) {
      expect(call.args).not.toHaveProperty('amount_vnd');
      expect(call.args).not.toHaveProperty('p_amount_vnd');
      expect(call.args).not.toHaveProperty('user_id');
      expect(call.args).not.toHaveProperty('p_user_id');
    }
  });

  it('rejects unauthenticated/demo order creation, validates cancel order UUID, and tests preview payment adapter', async () => {
    const guestClient = {
      auth: { getSession: async () => ({ data: { session: null }, error: null }) },
    };
    const guestRes = await createSubscriptionOrder(
      { planCode: 'basic', billingCycle: 'monthly' },
      guestClient as never
    );
    expect(guestRes.ok).toBe(false);
    if (!guestRes.ok) expect(guestRes.errorCode).toBe('UNAUTHENTICATED');

    const invalidCancel = await cancelMyPaymentOrder('not-a-uuid', 'test', guestClient as never);
    expect(invalidCancel.ok).toBe(false);
    if (!invalidCancel.ok) expect(invalidCancel.errorCode).toBe('INVALID_INPUT');

    const listGuest = await listMyPaymentOrders({ customClient: guestClient as never });
    expect(listGuest.ok).toBe(false);

    const adapter = new DisabledPreviewPaymentAdapter();
    const session = await adapter.createPaymentRequest({
      orderId: 'o-1',
      orderCode: 'EDF-TEST-1',
      amountVnd: 199000,
      description: 'Test',
      returnUrl: 'https://example.com/ok',
      cancelUrl: 'https://example.com/cancel',
    });
    expect(session.isMock).toBe(true);
    expect(session.qrCodePayload).toBeNull();
    const status = await adapter.getTransactionStatus('EDF-TEST-1');
    expect(status.status).toBe('pending');
  });

  it('verifies Migration 08 SQL security contracts and UI guardrails', () => {
    const migration08 = fs.readFileSync(
      path.join(ROOT_DIR, 'supabase/migrations/20261125_08_v2_subscription_commerce_and_orders.sql'),
      'utf8'
    );
    expect(migration08).toContain('REVOKE INSERT, UPDATE, DELETE ON public.payment_orders FROM anon, authenticated');
    expect(migration08).toContain('REVOKE ALL ON public.payment_events FROM anon, authenticated');
    expect(migration08).toContain('PLAN_NOT_PURCHASABLE');
    expect(migration08).toContain('IDEMPOTENCY_CONFLICT');
    expect(migration08).toContain('public.is_admin()');
    expect(migration08).toContain("WHERE status = 'paid'");

    const checkoutUi = fs.readFileSync(
      path.join(ROOT_DIR, 'src/components/subscription/SubscriptionCheckoutView.tsx'),
      'utf8'
    );
    expect(checkoutUi).toContain('min-h-[44px]');
    expect(checkoutUi).not.toContain('service_role');

    const pricingUi = fs.readFileSync(path.join(ROOT_DIR, 'src/components/PricingView.tsx'), 'utf8');
    expect(pricingUi).not.toContain('Tiết kiệm nhất');
  });
});
