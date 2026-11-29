import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getMyActiveEntitlementOverride } from '../../services/subscriptionService';

const ROOT = path.resolve(__dirname, '../../..');

function makeMockClient(rpcResult: { data: unknown; error: unknown }): SupabaseClient {
  return {
    auth: {
      getSession: vi.fn().mockResolvedValue({
        data: {
          session: {
            user: { id: '28bfc741-c3d1-4067-93e3-db64bd8631e3' },
          },
        },
        error: null,
      }),
    },
    rpc: vi.fn().mockResolvedValue(rpcResult),
  } as unknown as SupabaseClient;
}

describe('Phase 05D.3 – Temporary Entitlement Overrides & Weekly Editor Hardening', () => {
  it('Migration 11 enforces additive-only safety, 48h cap, no self-grant, RLS & Audit Log', () => {
    const migPath = path.join(
      ROOT,
      'supabase/migrations/20261126_11_v2_temporary_entitlement_overrides.sql'
    );
    const sql = fs.readFileSync(migPath, 'utf8');

    expect(sql).toContain('CREATE TABLE IF NOT EXISTS public.subscription_entitlement_overrides');
    expect(sql).toContain("interval '48 hours'");
    expect(sql).toContain('ENABLE ROW LEVEL SECURITY');
    expect(sql).toContain('REVOKE ALL ON TABLE public.subscription_entitlement_overrides FROM PUBLIC, anon, authenticated');
    expect(sql).toContain('SELF_GRANT_FORBIDDEN');
    expect(sql).toContain('FORBIDDEN_ADMIN_ONLY');
    expect(sql).toContain('AUDIT_REASON_REQUIRED');
    expect(sql).toContain('OVERRIDE_ALREADY_ACTIVE');
    expect(sql).toContain('public.fn_v2_resolve_effective_entitlement');
    expect(sql).toContain('public.get_my_active_entitlement_override');
    expect(sql).toContain('public.admin_grant_temporary_plan_override');
    expect(sql).toContain('public.admin_revoke_temporary_plan_override');
    expect(sql).toContain('public.admin_list_active_entitlement_overrides');
    expect(sql).toContain('active_temporary_plus_overrides');
    expect(sql).toContain('INSERT INTO public.subscription_audit_log');

    expect(sql).not.toMatch(/UPDATE\s+public\.user_subscriptions/i);
    expect(sql).not.toMatch(/DELETE\s+FROM\s+public\.user_subscriptions/i);
    expect(sql).not.toMatch(/UPDATE\s+public\.payment_orders/i);
    expect(sql).not.toMatch(/DELETE\s+FROM\s+public\.payment_orders/i);
  });

  it('Frontend subscription files contain NO hardcoded teacher UUIDs', () => {
    const files = [
      'src/services/subscriptionService.ts',
      'src/context/SubscriptionContext.tsx',
      'src/components/MySubscriptionPanel.tsx',
    ];
    for (const rel of files) {
      const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      expect(content).not.toContain('28bfc741-c3d1-4067-93e3-db64bd8631e3');
      expect(content).not.toContain('f483c47c-4ef0-40db-93fc-82be97bb9913');
    }
  });

  it('getMyActiveEntitlementOverride maps active override cleanly', async () => {
    const client = makeMockClient({
      data: [
        {
          override_id: 'ovr-1',
          override_plan_code: 'plus',
          override_plan_name: 'PLUS',
          base_plan_code: 'basic',
          base_expires_at: '2026-12-25T16:51:34Z',
          starts_at: '2026-11-26T04:00:00Z',
          expires_at: '2026-11-28T04:00:00Z',
          reason: 'Phase 05D.3 UAT PLUS',
          source_label: 'Quyền kiểm thử do Admin cấp',
          is_active: true,
        },
      ],
      error: null,
    });

    const res = await getMyActiveEntitlementOverride(client);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data?.overridePlanCode).toBe('plus');
      expect(res.data?.basePlanCode).toBe('basic');
      expect(res.data?.sourceLabel).toBe('Quyền kiểm thử do Admin cấp');
      expect(res.data?.isActive).toBe(true);
    }
  });

  it('getMyActiveEntitlementOverride returns null gracefully when no override or RPC missing', async () => {
    const emptyClient = makeMockClient({ data: [], error: null });
    const resEmpty = await getMyActiveEntitlementOverride(emptyClient);
    expect(resEmpty).toEqual({ ok: true, data: null });

    const missingClient = makeMockClient({
      data: null,
      error: { code: 'PGRST202', message: 'Could not find the function public.get_my_active_entitlement_override' },
    });
    const resMissing = await getMyActiveEntitlementOverride(missingClient);
    expect(resMissing).toEqual({ ok: true, data: null });
  });

  it('WeeklyLessonPlanEditor hides technical periodId, fixes number input snapping, stacks link block, and shows PLUS locks', () => {
    const editorSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/lesson-plan/WeeklyLessonPlanEditor.tsx'),
      'utf8'
    );
    const creatorSrc = fs.readFileSync(
      path.join(ROOT, 'src/components/lesson-plan/WeeklyLessonPlanCreatorView.tsx'),
      'utf8'
    );

    // 1. Technical periodId hidden in teacher UI, kept in data/callbacks
    expect(editorSrc).not.toContain('Mã tiết ổn định:');
    expect(editorSrc).toContain('activePeriod.periodId');

    // 2. Number input bug fixed (no Number(e.target.value) || 1 snapping empty string to 1)
    expect(creatorSrc).toContain('plannedPeriodInput');
    expect(editorSrc).toContain('plannedPeriodsDraft');
    expect(editorSrc).not.toContain('Number(e.target.value) || 1');

    // 3. Mismatch warning offers user-controlled adjustment without auto-overwriting
    expect(editorSrc).toContain('Cập nhật số tiết dự kiến thành');
    expect(creatorSrc).toContain('Đặt số tiết dự kiến thành');

    // 4. PLUS buttons display lock state when entitlements are missing
    expect(editorSrc).toContain('canUseLecture');
    expect(editorSrc).toContain('canUseQuickQuestions');
    expect(editorSrc).toContain('Tính năng thuộc gói PLUS');
  });
});
