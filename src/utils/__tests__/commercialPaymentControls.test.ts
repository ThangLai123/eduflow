import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SUBSCRIPTION_PLANS } from '../../config/subscriptionPlans';
import { evaluateCheckoutAccess } from '../../services/paymentOrderService';
import { SubscriptionCheckoutView } from '../../components/subscription/SubscriptionCheckoutView';

const WEB_ROOT = path.resolve(__dirname, '../../..');

describe('EduFlow V2 – Commercial Payment Controls & All 7 Flows', () => {
  it('enforces orderCreationEnabled, cyclePurchasable, and allowlist in evaluateCheckoutAccess', () => {
    // Public disabled when orderCreationEnabled = false even if isPurchasable = true
    expect(
      evaluateCheckoutAccess({
        isPurchasable: true,
        cyclePurchasable: true,
        orderCreationEnabled: false,
        planCode: 'plus',
        billingCycle: 'monthly',
        amountVnd: 199000,
      })
    ).toEqual({ allowed: false, mode: 'locked' });

    // Public disabled when specific cycle is paused
    expect(
      evaluateCheckoutAccess({
        isPurchasable: true,
        cyclePurchasable: false,
        orderCreationEnabled: true,
        planCode: 'plus',
        billingCycle: 'yearly',
        amountVnd: 1899000,
      })
    ).toEqual({ allowed: false, mode: 'locked' });

    // Controlled allowlist works even when isPurchasable = false and orderCreationEnabled = false
    expect(
      evaluateCheckoutAccess({
        isPurchasable: false,
        cyclePurchasable: false,
        orderCreationEnabled: false,
        eligibility: {
          authenticated: true,
          isAllowlisted: true,
          orderCreationEnabled: false,
          allowedPlanCodes: ['basic', 'plus'],
          allowedBillingCycles: ['monthly', 'quarterly', 'yearly'],
          maxAmountVnd: 1899000,
          maxOrders: 5,
          usedOrders: 0,
          remainingOrders: 5,
          validUntil: '2027-01-01T00:00:00Z',
        },
        planCode: 'plus',
        billingCycle: 'monthly',
        amountVnd: 139530,
      })
    ).toEqual({ allowed: true, mode: 'allowlist' });
  });

  it('lets expired PLUS and PLUS trial users request a BASIC quote before checkout', () => {
    const basicPlan = { ...SUBSCRIPTION_PLANS.find((p) => p.code === 'basic')!, priceMonthlyVnd: 99000 };
    // Expired PLUS -> PricingView normalizes currentPlanCode='free', currentExpiresAt=null
    const htmlExpiredPlus = renderToStaticMarkup(
      React.createElement(SubscriptionCheckoutView, {
        plan: basicPlan,
        billingCycle: 'monthly',
        isPurchasable: true,
        orderCreationEnabled: true,
        cyclePurchasable: true,
        requestType: 'new',
        currentPlanCode: 'free',
        currentPlanName: 'EduFlow FREE',
        currentExpiresAt: null,
        hasTemporaryOverride: false,
        onChangeBillingCycle: () => {},
        onBack: () => {},
      })
    );
    expect(htmlExpiredPlus).not.toContain('Chờ hết hạn PLUS để đăng ký BASIC');
    expect(htmlExpiredPlus).toContain('Đang tải báo giá');
    expect(htmlExpiredPlus).not.toContain('Thanh toán 99.000đ');

    // PLUS Trial -> hasTemporaryOverride=true
    const htmlTrialBuyBasic = renderToStaticMarkup(
      React.createElement(SubscriptionCheckoutView, {
        plan: basicPlan,
        billingCycle: 'monthly',
        isPurchasable: true,
        orderCreationEnabled: true,
        cyclePurchasable: true,
        requestType: 'new',
        currentPlanCode: 'free',
        currentPlanName: 'EduFlow FREE',
        currentExpiresAt: null,
        hasTemporaryOverride: true,
        onChangeBillingCycle: () => {},
        onBack: () => {},
      })
    );
    expect(htmlTrialBuyBasic).not.toContain('Chờ hết hạn PLUS để đăng ký BASIC');
    expect(htmlTrialBuyBasic).toContain('Đang tải báo giá');
    expect(htmlTrialBuyBasic).not.toContain('Thanh toán 99.000đ');
  });

  it('verifies Migration 14, 15, and 16 are synced in supabase/migrations and Migration 16 keeps public sales locked by default', () => {
    const migDir = path.join(WEB_ROOT, 'supabase/migrations');
    expect(fs.existsSync(path.join(migDir, '20261130_14_v2_subscription_upgrade_proration.sql'))).toBe(true);
    expect(fs.existsSync(path.join(migDir, '20261130_15_v2_free_trial_promotions_anti_abuse.sql'))).toBe(true);
    const mig16 = fs.readFileSync(
      path.join(migDir, '20261208_16_v2_commercial_payment_controls.sql'),
      'utf8'
    );
    expect(mig16).toContain('fn_v2_check_checkout_permission');
    expect(mig16).toContain('fn_v2_is_order_creation_enabled');
    expect(mig16).toContain('purchasable_cycles');
    expect(mig16).toContain('admin_upsert_payment_allowlist');
    expect(mig16).not.toMatch(/is_purchasable\s*=\s*true/i);
    expect(mig16).not.toMatch(/enabled\s*=\s*true/i);
  });
});
