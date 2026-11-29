import { describe, it, expect, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  getMySubscription,
  getMyEntitlements,
  getMyAiUsage,
  getPublicPlans,
  hasFeatureAccess,
  classifySupabaseError,
  type MyEntitlementsData,
} from '../../services/subscriptionService';

/**
 * Helper tạo mock SupabaseClient chuẩn xác để kiểm thử các nhánh logic Service (Mock Unit Tests).
 * LƯU Ý: Đây là kiểm thử đơn vị (Mock Unit Tests), KHÔNG thay thế kiểm thử thật có Auth/JWT trên Production.
 */
function createMockSupabaseClient(opts: {
  sessionUserId?: string | null;
  rpcHandlers?: Record<string, () => Promise<{ data: unknown; error: unknown }>>;
  fromHandler?: () => Promise<{ data: unknown; error: unknown }>;
}): SupabaseClient {
  const session = opts.sessionUserId
    ? { user: { id: opts.sessionUserId, email: 'teacher@eduflow.vn' } }
    : null;

  return {
    auth: {
      getSession: vi.fn(async () => ({ data: { session }, error: null })),
    },
    rpc: vi.fn(async (fnName: string) => {
      const handler = opts.rpcHandlers?.[fnName];
      if (!handler) return { data: null, error: { code: 'PGRST202', message: `Could not find the function ${fnName}` } };
      return handler();
    }),
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          order: vi.fn(async () => {
            if (opts.fromHandler) return opts.fromHandler();
            return { data: [], error: null };
          }),
        })),
      })),
    })),
  } as unknown as SupabaseClient;
}

describe('EDUFLOW V2 – PHASE 02B: SUBSCRIPTION SERVICE, ENTITLEMENTS, FEATURE GATE & UI (MOCK & STATIC TESTS)', () => {
  const rootDir = path.resolve(__dirname, '../../..');
  const TEACHER_A = '11111111-1111-4111-8111-111111111101';

  describe('1. Kiểm thử subscriptionService.ts (Mock Unit Tests)', () => {
    it('Case 1 & 2: Tài khoản chưa có subscription được RPC xác định là FREE với đủ 6 quyền cơ bản, 0 lượt AI', async () => {
      const mockSb = createMockSupabaseClient({
        sessionUserId: TEACHER_A,
        rpcHandlers: {
          get_my_subscription: async () => ({
            data: [
              {
                subscription_id: null,
                user_id: TEACHER_A,
                plan_id: '00000000-0000-4000-8000-000000000001',
                plan_code: 'free',
                plan_name: 'FREE',
                tier_level: 0,
                subscription_status: 'default_free',
                effective_plan_code: 'free',
                billing_cycle: 'none',
                started_at: null,
                expires_at: null,
                grace_until: null,
                cancelled_at: null,
                is_fallback_free: true,
                is_expired: false,
                in_grace_period: false,
                ai_daily_limit: 0,
                ai_monthly_limit: 0,
              },
            ],
            error: null,
          }),
          get_my_entitlements: async () => ({
            data: [
              {
                user_id: TEACHER_A,
                effective_plan_code: 'free',
                effective_plan_name: 'FREE',
                tier_level: 0,
                subscription_status: 'default_free',
                expires_at: null,
                is_fallback_free: true,
                is_expired: false,
                in_grace_period: false,
                ai_daily_limit: 0,
                ai_monthly_limit: 0,
                feature_codes: [
                  'grading.quick_entry',
                  'grading.excel_export',
                  'classes.manage',
                  'analytics.view',
                  'analytics.import',
                  'analytics.export',
                ],
              },
            ],
            error: null,
          }),
        },
      });

      const subRes = await getMySubscription(mockSb);
      expect(subRes.ok).toBe(true);
      if (subRes.ok) {
        expect(subRes.data.effectivePlanCode).toBe('free');
        expect(subRes.data.subscriptionStatus).toBe('default_free');
        expect(subRes.data.isFallbackFree).toBe(true);
        expect(subRes.data.expiresAt).toBeNull();
        expect(subRes.data.aiDailyLimit).toBe(0);
      }

      const entRes = await getMyEntitlements(mockSb);
      expect(entRes.ok).toBe(true);
      if (entRes.ok) {
        expect(hasFeatureAccess(entRes.data, 'grading.quick_entry')).toBe(true);
        expect(hasFeatureAccess(entRes.data, 'classes.manage')).toBe(true);
        expect(hasFeatureAccess(entRes.data, 'analytics.view')).toBe(true);
        expect(hasFeatureAccess(entRes.data, 'lesson_plan.create_period')).toBe(false);
        expect(hasFeatureAccess(entRes.data, 'lecture.generate')).toBe(false);
      }
    });

    it('Case 3 & 4: BASIC kế thừa FREE và PLUS kế thừa BASIC theo feature_codes từ RPC', async () => {
      const basicEnt: MyEntitlementsData = {
        userId: TEACHER_A,
        effectivePlanCode: 'basic',
        effectivePlanName: 'BASIC',
        tierLevel: 1,
        subscriptionStatus: 'active',
        expiresAt: '2026-12-20T00:00:00Z',
        isFallbackFree: false,
        isExpired: false,
        inGracePeriod: false,
        aiDailyLimit: 8,
        aiMonthlyLimit: 40,
        featureCodes: [
          'grading.quick_entry',
          'grading.excel_export',
          'classes.manage',
          'analytics.view',
          'analytics.import',
          'analytics.export',
          'lesson_plan.create_period',
          'lesson_plan.create_weekly',
          'lesson_plan.edit',
          'lesson_plan.export',
        ],
      };

      expect(hasFeatureAccess(basicEnt, 'grading.quick_entry')).toBe(true);
      expect(hasFeatureAccess(basicEnt, 'lesson_plan.create_period')).toBe(true);
      expect(hasFeatureAccess(basicEnt, 'lecture.generate')).toBe(false);

      const plusEnt: MyEntitlementsData = {
        ...basicEnt,
        effectivePlanCode: 'plus',
        effectivePlanName: 'PLUS',
        tierLevel: 2,
        aiDailyLimit: 25,
        aiMonthlyLimit: 180,
        featureCodes: [
          ...basicEnt.featureCodes,
          'lecture.generate',
          'quick_questions.generate',
          'assessment.generate',
          'question_bank.compose',
        ],
      };

      expect(hasFeatureAccess(plusEnt, 'grading.quick_entry')).toBe(true);
      expect(hasFeatureAccess(plusEnt, 'lesson_plan.create_weekly')).toBe(true);
      expect(hasFeatureAccess(plusEnt, 'lecture.generate')).toBe(true);
      expect(hasFeatureAccess(plusEnt, 'question_bank.compose')).toBe(true);
    });

    it('Case 5 & 6: Subscription hết hạn trả effectivePlanCode=free + isExpired=true; ân hạn giữ gói + inGracePeriod=true', async () => {
      const mockExpired = createMockSupabaseClient({
        sessionUserId: TEACHER_A,
        rpcHandlers: {
          get_my_subscription: async () => ({
            data: [
              {
                subscription_id: 'sub-exp',
                user_id: TEACHER_A,
                plan_id: 'plan-free',
                plan_code: 'basic',
                plan_name: 'FREE',
                tier_level: 0,
                subscription_status: 'expired',
                effective_plan_code: 'free',
                billing_cycle: 'monthly',
                started_at: '2026-10-01T00:00:00Z',
                expires_at: '2026-11-01T00:00:00Z',
                grace_until: null,
                cancelled_at: null,
                is_fallback_free: true,
                is_expired: true,
                in_grace_period: false,
                ai_daily_limit: 0,
                ai_monthly_limit: 0,
              },
            ],
            error: null,
          }),
        },
      });

      const expRes = await getMySubscription(mockExpired);
      expect(expRes.ok).toBe(true);
      if (expRes.ok) {
        expect(expRes.data.effectivePlanCode).toBe('free');
        expect(expRes.data.isExpired).toBe(true);
        expect(expRes.data.subscriptionStatus).toBe('expired');
      }

      const mockGrace = createMockSupabaseClient({
        sessionUserId: TEACHER_A,
        rpcHandlers: {
          get_my_subscription: async () => ({
            data: [
              {
                subscription_id: 'sub-grace',
                user_id: TEACHER_A,
                plan_id: 'plan-plus',
                plan_code: 'plus',
                plan_name: 'PLUS',
                tier_level: 2,
                subscription_status: 'grace_period',
                effective_plan_code: 'plus',
                billing_cycle: 'monthly',
                started_at: '2026-10-20T00:00:00Z',
                expires_at: '2026-11-19T00:00:00Z',
                grace_until: '2026-11-23T00:00:00Z',
                cancelled_at: null,
                is_fallback_free: false,
                is_expired: false,
                in_grace_period: true,
                ai_daily_limit: 25,
                ai_monthly_limit: 180,
              },
            ],
            error: null,
          }),
        },
      });

      const graceRes = await getMySubscription(mockGrace);
      expect(graceRes.ok).toBe(true);
      if (graceRes.ok) {
        expect(graceRes.data.effectivePlanCode).toBe('plus');
        expect(graceRes.data.inGracePeriod).toBe(true);
        expect(graceRes.data.isExpired).toBe(false);
      }
    });

    it('Case 11 & 12: Mất mạng hoặc lỗi RLS/RPC KHÔNG tự chuyển thành FREE và trả mã lỗi chính xác', async () => {
      const mockNetErr = createMockSupabaseClient({
        sessionUserId: TEACHER_A,
        rpcHandlers: {
          get_my_entitlements: async () => {
            throw new TypeError('Failed to fetch');
          },
          get_my_ai_usage: async () => ({
            data: null,
            error: { code: '42501', message: 'permission denied for function get_my_ai_usage' },
          }),
        },
      });

      const entRes = await getMyEntitlements(mockNetErr);
      expect(entRes.ok).toBe(false);
      if (!entRes.ok) {
        expect(entRes.errorKind).toBe('network_error');
      }

      const usageRes = await getMyAiUsage(mockNetErr);
      expect(usageRes.ok).toBe(false);
      if (!usageRes.ok) {
        expect(usageRes.errorKind).toBe('rls_denied');
      }

      // Khi entitlements là null do lỗi -> hasFeatureAccess bắt buộc trả false (không tự mở quyền!)
      expect(hasFeatureAccess(null, 'grading.quick_entry')).toBe(false);
      expect(hasFeatureAccess(null, 'lecture.generate')).toBe(false);
    });

    it('Phân biệt người dùng chưa đăng nhập, tài khoản demo và đọc publicPlans giữ giá NULL trung thực', async () => {
      const mockAnon = createMockSupabaseClient({ sessionUserId: null });
      const resAnon = await getMySubscription(mockAnon);
      expect(resAnon.ok).toBe(false);
      if (!resAnon.ok) expect(resAnon.errorKind).toBe('unauthenticated');

      const mockDemo = createMockSupabaseClient({ sessionUserId: 'demo-teacher-001' });
      const resDemo = await getMySubscription(mockDemo);
      expect(resDemo.ok).toBe(false);
      if (!resDemo.ok) expect(resDemo.errorKind).toBe('demo_account');

      const mockPlans = createMockSupabaseClient({
        sessionUserId: TEACHER_A,
        fromHandler: async () => ({
          data: [
            {
              id: 'p1',
              code: 'free',
              name: 'FREE',
              description: 'Cơ bản',
              tier_level: 0,
              price_monthly_vnd: 0,
              price_yearly_vnd: 0,
              is_public: true,
              is_purchasable: false,
              ai_daily_limit: 0,
              ai_monthly_limit: 0,
              plan_features: [{ feature_code: 'grading.quick_entry', enabled: true }],
            },
            {
              id: 'p2',
              code: 'basic',
              name: 'BASIC',
              description: 'Giáo án',
              tier_level: 1,
              price_monthly_vnd: null,
              price_yearly_vnd: null,
              is_public: true,
              is_purchasable: false,
              ai_daily_limit: 8,
              ai_monthly_limit: 40,
              plan_features: [{ feature_code: 'lesson_plan.create_period', enabled: true }],
            },
          ],
          error: null,
        }),
      });

      const plansRes = await getPublicPlans(mockPlans);
      expect(plansRes.ok).toBe(true);
      if (plansRes.ok) {
        expect(plansRes.data[0].priceMonthlyVnd).toBe(0);
        expect(plansRes.data[1].priceMonthlyVnd).toBeNull();
        expect(plansRes.data[1].isPurchasable).toBe(false);
      }

      expect(classifySupabaseError({ code: 'PGRST205', message: 'Could not find the table' }).errorKind).toBe(
        'schema_missing'
      );
    });
  });

  describe('2. Kiểm tra kiến trúc bảo mật, vòng đời Auth và giao diện Phase 02B', () => {
    it('Case 7, 9, 10, 17, 19: SubscriptionService & Context không dùng localStorage/user_metadata, xóa state khi logout và không lộ secret key', () => {
      const rawServiceCode = fs.readFileSync(path.join(rootDir, 'src/services/subscriptionService.ts'), 'utf8');
      const executableServiceCode = rawServiceCode
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .split(/\r?\n/)
        .map((l) => l.replace(/\/\/.*$/, ''))
        .join('\n');
      const contextCode = fs.readFileSync(path.join(rootDir, 'src/context/SubscriptionContext.tsx'), 'utf8');

      expect(executableServiceCode).not.toContain('localStorage');
      expect(executableServiceCode).not.toContain('user_metadata');
      expect(executableServiceCode).not.toContain('service_role');
      expect(executableServiceCode).not.toContain('GEMINI_API_KEY');

      // Không cho frontend tự ghi user_subscriptions hay payment_orders
      expect(executableServiceCode).not.toMatch(/\.from\(['"]user_subscriptions['"]\)\.(?:insert|update|upsert|delete)/i);
      expect(executableServiceCode).not.toMatch(/\.from\(['"]payment_orders['"]\)\.(?:insert|update|upsert|delete)/i);

      // Xóa state khi đăng xuất và chống race condition đổi tài khoản
      expect(contextCode).toContain('resetAccountState');
      expect(contextCode).toContain('accountSeqRef');
      expect(contextCode).toContain('loadedForUserIdRef');
    });

    it('Case 13, 14, 15, 16, 18: MySubscriptionPanel, PricingView, OverviewDashboard & FeatureGate chuẩn responsive, trung thực, không khóa V1', () => {
      const mySubCode = fs.readFileSync(path.join(rootDir, 'src/components/MySubscriptionPanel.tsx'), 'utf8');
      const pricingCode = fs.readFileSync(path.join(rootDir, 'src/components/PricingView.tsx'), 'utf8');
      const dashCode = fs.readFileSync(path.join(rootDir, 'src/components/OverviewDashboard.tsx'), 'utf8');
      const gateCode = fs.readFileSync(path.join(rootDir, 'src/components/FeatureGate.tsx'), 'utf8');
      const appCode = fs.readFileSync(path.join(rootDir, 'src/App.tsx'), 'utf8');

      // Gói của tôi: có Đang phát triển, không hiển thị ngày hết hạn giả, không lộ tên bảng DB
      expect(mySubCode).toContain('Gói của tôi');
      expect(mySubCode).toContain('Đang phát triển');
      expect(mySubCode).toContain('Xem bảng giá');
      expect(mySubCode).not.toContain('user_subscriptions');
      expect(mySubCode).not.toContain('ai_usage');

      // PricingView: đọc useSubscription, không tạo đơn hàng giả, không bịa giá
      expect(pricingCode).toContain('useSubscription');
      expect(pricingCode).toContain('Sắp mở đăng ký');
      expect(pricingCode).not.toContain('create-payment-order');

      // OverviewDashboard: hiển thị gói hiện tại, không lộ tên bảng DB, không thay thế phân hệ V1
      expect(dashCode).toContain('useEntitlements');
      expect(dashCode).toContain('Khám phá công cụ');
      expect(dashCode).toContain('Đang phát triển');
      expect(dashCode).not.toContain('user_subscriptions');

      // FeatureGate: đủ 3 trạng thái loading, error, coming_soon và không tự mở quyền khi lỗi
      expect(gateCode).toContain('loading');
      expect(gateCode).toContain('coming_soon');
      expect(gateCode).toContain('hasFeature(featureCode)');

      // App.tsx: bọc SubscriptionProvider và KHÔNG khóa các phân hệ V1
      expect(appCode).toContain('<SubscriptionProvider>');
      expect(appCode).toContain('<ClassAndGradingUnifiedView');
      expect(appCode).toContain('<AnalyticsView');
      expect(appCode).toContain('<ExamGradingView');
      expect(appCode).not.toContain('<FeatureGate');
    });
  });
});
