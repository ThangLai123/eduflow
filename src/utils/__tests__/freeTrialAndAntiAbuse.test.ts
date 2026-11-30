import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeServerSyncedRemainingSeconds,
  formatTrialCountdown,
} from '../../services/trialService';
import {
  formatPromotionAudienceLabel,
  resolveDisplayPromotionForPlan,
  type PublicPromotionItem,
} from '../../services/promotionAndCmsService';

describe('EduFlow V2 – Free Trial 24h, Promotions & Anti-Abuse Frontend Contracts', () => {
  it('computes countdown strictly from server offset so client clock tampering cannot fake remaining time', () => {
    const expiresAt = '2026-12-02T01:00:00.000Z';
    const trueServerNowMs = new Date('2026-12-01T23:00:00.000Z').getTime(); // 2 hours remaining
    // Client tampered their device clock back by 24 hours
    const tamperedClientNowMs = trueServerNowMs - 24 * 3600 * 1000;
    const serverOffsetMs = trueServerNowMs - tamperedClientNowMs; // +24h offset recorded at RPC response

    const remaining = computeServerSyncedRemainingSeconds(
      expiresAt,
      serverOffsetMs,
      tamperedClientNowMs
    );
    expect(remaining).toBe(7200);
    expect(formatTrialCountdown(remaining)).toBe('02:00:00');

    // After 2 hours pass on tampered clock -> hits 0 cleanly
    expect(
      computeServerSyncedRemainingSeconds(expiresAt, serverOffsetMs, tamperedClientNowMs + 7205 * 1000)
    ).toBe(0);
  });

  it('resolves display promotions accurately by audience (new, renewal, upgrade, returning_expired)', () => {
    const now = new Date('2026-12-01T10:00:00.000Z').getTime();
    const promos: PublicPromotionItem[] = [
      {
        id: 'p-new',
        name: 'Ưu đãi ra mắt',
        code: 'RAMAT20',
        applicationMode: 'code',
        applicablePlanCodes: ['basic', 'plus'],
        applicableBillingCycles: ['monthly'],
        discountType: 'percentage',
        discountValue: 20,
        maxDiscountVnd: null,
        targetAudience: 'new_customers',
        startsAt: '2026-12-01T00:00:00.000Z',
        endsAt: '2026-12-10T00:00:00.000Z',
        description: '',
        termsText: '',
      },
      {
        id: 'p-ret',
        name: 'Chào mừng quay lại',
        code: 'QUAYLAI15',
        applicationMode: 'code',
        applicablePlanCodes: ['basic', 'plus'],
        applicableBillingCycles: ['monthly'],
        discountType: 'percentage',
        discountValue: 15,
        maxDiscountVnd: null,
        targetAudience: 'returning_expired',
        startsAt: '2026-12-01T00:00:00.000Z',
        endsAt: '2026-12-10T00:00:00.000Z',
        description: '',
        termsText: '',
      },
      {
        id: 'p-upg',
        name: 'Ưu đãi nâng cấp',
        code: 'NANGCAP10',
        applicationMode: 'code',
        applicablePlanCodes: ['plus'],
        applicableBillingCycles: ['monthly'],
        discountType: 'percentage',
        discountValue: 10,
        maxDiscountVnd: null,
        targetAudience: 'plan_upgrade',
        startsAt: '2026-12-01T00:00:00.000Z',
        endsAt: '2026-12-10T00:00:00.000Z',
        description: '',
        termsText: '',
      },
    ];

    const newRes = resolveDisplayPromotionForPlan({
      promotions: promos,
      planCode: 'basic',
      billingCycle: 'monthly',
      originalAmountVnd: 99000,
      nowMs: now,
    });
    expect(newRes?.promotion.code).toBe('RAMAT20');

    const retRes = resolveDisplayPromotionForPlan({
      promotions: promos,
      planCode: 'basic',
      billingCycle: 'monthly',
      originalAmountVnd: 99000,
      isReturningExpired: true,
      nowMs: now,
    });
    expect(retRes?.promotion.code).toBe('QUAYLAI15');

    const upgRes = resolveDisplayPromotionForPlan({
      promotions: promos,
      planCode: 'plus',
      billingCycle: 'monthly',
      originalAmountVnd: 199000,
      isUpgradePlan: true,
      nowMs: now,
    });
    expect(upgRes?.promotion.code).toBe('NANGCAP10');
    expect(formatPromotionAudienceLabel('returning_expired')).toBe('Khách hàng quay lại');
  });

  it('Scenario 39: Service Worker strictly blocks caching trial/auth/RPC/Edge Function endpoints', () => {
    const swPath = path.resolve(process.cwd(), 'public/sw.js');
    const sw = fs.readFileSync(swPath, 'utf8');
    expect(sw).toContain("'/rest/v1'");
    expect(sw).toContain("'/auth/v1'");
    expect(sw).toContain("'/functions/v1'");
    expect(sw).toContain("url.origin !== self.location.origin");
    expect(sw).toContain("request.headers.get('authorization')");
  });

  it('verifies Privacy & Trial draft policy and Signup trial copy exist without exposing anti-abuse internals', () => {
    const policy = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/legal/PolicyCenterModal.tsx'),
      'utf8'
    );
    expect(policy).toContain('trial_anti_abuse');
    expect(policy).toContain('(Bản dự thảo)');
    expect(policy).toContain('TUYỆT ĐỐI KHÔNG sử dụng dữ liệu học sinh');

    const authModal = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/AuthModal.tsx'),
      'utf8'
    );
    expect(authModal).toContain('Không cần thanh toán trước.');
    expect(authModal).toContain('TurnstileWidget');
  });

  it('verifies Proposed Migration 15 does not enable trial by default or alter official prices', () => {
    const mig15 = fs.readFileSync(
      path.resolve(
        process.cwd(),
        'supabase/migrations/proposed/20261130_15_v2_free_trial_promotions_anti_abuse.sql'
      ),
      'utf8'
    );
    expect(mig15).toContain('enabled boolean NOT NULL DEFAULT false');
    expect(mig15).toContain('REVOKE ALL ON FUNCTION public.rpc_evaluate_and_claim_plus_trial');
    expect(mig15).toContain('TRIAL_QUOTA_EXCEEDED');
    expect(mig15).toContain('TRIAL_GLOBAL_BUDGET_EXCEEDED');
    expect(mig15).not.toMatch(/UPDATE\s+public\.subscription_plans\s+SET\s+price_/i);
  });
});
