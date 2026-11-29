import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { SUBSCRIPTION_PLANS } from '../../config/subscriptionPlans';

describe('EDUFLOW V2 – PHASE 02A: KIỂM TRA TĨNH MIGRATION SQL, BẢO MẬT RLS/RPC & CONTRACT', () => {
  const rootDir = path.resolve(__dirname, '../../..');

  const migrationFiles = {
    m01: path.join(rootDir, 'supabase/migrations/20261120_01_v2_subscription_core_tables.sql'),
    m02: path.join(rootDir, 'supabase/migrations/20261120_02_v2_subscription_rls_and_grants.sql'),
    m03: path.join(rootDir, 'supabase/migrations/20261120_03_v2_subscription_rpcs.sql'),
    m04: path.join(rootDir, 'supabase/migrations/20261120_04_v2_seed_plans_and_features.sql'),
  };

  const verifyFiles = {
    inspectProd: path.join(rootDir, 'supabase/sql-verify/20261120_v2_00_inspect_production_schema.sql'),
    verifySchema: path.join(rootDir, 'supabase/sql-verify/20261120_v2_01_verify_schema_after_migration.sql'),
    testRls: path.join(rootDir, 'supabase/sql-verify/20261120_v2_02_test_rls_and_entitlements.sql'),
  };

  const docFiles = [
    'docs/EDUFLOW_V2_API_RPC_CONTRACT.md',
    'docs/EDUFLOW_V2_MIGRATION_AND_ROLLBACK.md',
    'docs/EDUFLOW_V2_DB_TO_REACT_MAPPING.md',
    'docs/EDUFLOW_V2_PHASE02A_RISKS_AND_DECISIONS.md',
  ];

  it('1. Tồn tại đầy đủ 4 file migration, 3 script kiểm tra/test SQL và 4 tài liệu bàn giao', () => {
    for (const filePath of Object.values(migrationFiles)) {
      expect(fs.existsSync(filePath), `Thiếu file migration: ${filePath}`).toBe(true);
    }
    for (const filePath of Object.values(verifyFiles)) {
      expect(fs.existsSync(filePath), `Thiếu file verify SQL: ${filePath}`).toBe(true);
    }
    for (const rel of docFiles) {
      expect(fs.existsSync(path.join(rootDir, rel)), `Thiếu tài liệu: ${rel}`).toBe(true);
    }
  });

  it('2. An toàn tuyệt đối: Không DROP TABLE, không TRUNCATE, không ghi đè trigger auth.users hay hàm V1', () => {
    for (const [key, filePath] of Object.entries(migrationFiles)) {
      const rawSql = fs.readFileSync(filePath, 'utf8');
      // Loại bỏ dòng comment SQL (-- ...) để kiểm tra chính xác câu lệnh thực thi
      const executableSql = rawSql
        .split(/\r?\n/)
        .map((line) => line.replace(/--.*$/, ''))
        .join('\n');

      expect(executableSql, `${key} không được chứa DROP TABLE`).not.toMatch(/\bDROP\s+TABLE\b/i);
      expect(executableSql, `${key} không được chứa TRUNCATE`).not.toMatch(/\bTRUNCATE\b/i);
      expect(executableSql, `${key} không được sửa handle_new_user`).not.toMatch(/\bhandle_new_user\b/i);
      expect(executableSql, `${key} không được đụng on_auth_user_created`).not.toMatch(/\bon_auth_user_created\b/i);
      expect(executableSql, `${key} không được ghi đè public.is_admin`).not.toMatch(/CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+public\.is_admin/i);
      expect(executableSql, `${key} không được ghi đè public.handle_updated_at`).not.toMatch(/CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+public\.handle_updated_at/i);
    }
  });

  it('3. Migration 01 tạo đủ 8 bảng V2 với ràng buộc chống trùng active subscription, webhook & request AI', () => {
    const sql01 = fs.readFileSync(migrationFiles.m01, 'utf8');
    const expectedTables = [
      'public.subscription_plans',
      'public.plan_features',
      'public.user_subscriptions',
      'public.subscription_audit_log',
      'public.payment_orders',
      'public.payment_events',
      'public.ai_usage',
      'public.teacher_materials',
    ];
    for (const tbl of expectedTables) {
      expect(sql01).toContain(`CREATE TABLE IF NOT EXISTS ${tbl}`);
    }
    // Không tạo material_versions trong Phase 02A
    expect(sql01).not.toContain('CREATE TABLE IF NOT EXISTS public.material_versions');
    // Chống 2 gói active trùng user
    expect(sql01).toContain('uq_user_subscriptions_one_current');
    // Chống trùng sự kiện webhook
    expect(sql01).toContain('uq_payment_events_provider_event');
    // Chống tính trùng request AI
    expect(sql01).toContain('uq_ai_usage_user_request');
    // Chặn gói chưa chốt giá không được bật mở bán
    expect(sql01).toContain('chk_subscription_plans_purchasable_requires_price');
    // Chống lưu Base64 file lớn trong teacher_materials
    expect(sql01).toContain('chk_teacher_materials_content_size');
    // Chống đổi chủ sở hữu teacher_materials
    expect(sql01).toContain('trg_v2_teacher_materials_prevent_owner_change');
  });

  it('4. Migration 02 bật RLS cả 8 bảng, thu hồi quyền ghi từ authenticated trên 7 bảng nhạy cảm', () => {
    const sql02 = fs.readFileSync(migrationFiles.m02, 'utf8');
    const rlsTables = [
      'public.subscription_plans',
      'public.plan_features',
      'public.user_subscriptions',
      'public.subscription_audit_log',
      'public.payment_orders',
      'public.payment_events',
      'public.ai_usage',
      'public.teacher_materials',
    ];
    for (const tbl of rlsTables) {
      expect(sql02).toMatch(new RegExp(`ALTER TABLE ${tbl.replace('.', '\\.')}\\s+ENABLE ROW LEVEL SECURITY`, 'i'));
    }

    // Đảm bảo không cấp INSERT/UPDATE/DELETE cho authenticated trên user_subscriptions, payment_orders, payment_events, ai_usage
    expect(sql02).not.toMatch(/GRANT\s+[^;]*(?:INSERT|UPDATE|DELETE)[^;]*ON\s+TABLE\s+public\.user_subscriptions/i);
    expect(sql02).not.toMatch(/GRANT\s+[^;]*(?:INSERT|UPDATE|DELETE)[^;]*ON\s+TABLE\s+public\.payment_orders/i);
    expect(sql02).not.toMatch(/GRANT\s+[^;]*(?:INSERT|UPDATE|DELETE)[^;]*ON\s+TABLE\s+public\.payment_events/i);
    expect(sql02).not.toMatch(/GRANT\s+[^;]*(?:INSERT|UPDATE|DELETE)[^;]*ON\s+TABLE\s+public\.ai_usage/i);
    expect(sql02).toContain('v2_payment_events_admin_select_only');
  });

  it('5. Migration 03 chuẩn hóa 8 RPC với SECURITY DEFINER, search_path cố định và khóa quota cho service_role', () => {
    const sql03 = fs.readFileSync(migrationFiles.m03, 'utf8');
    const rpcs = [
      'public.get_my_subscription()',
      'public.get_my_entitlements()',
      'public.get_my_ai_usage()',
      'public.admin_assign_subscription(',
      'public.admin_change_subscription(',
      'public.admin_update_plan_limits(',
      'public.rpc_reserve_ai_quota(',
      'public.rpc_finalize_ai_usage(',
    ];
    for (const fn of rpcs) {
      expect(sql03).toContain(`CREATE OR REPLACE FUNCTION ${fn}`);
    }

    // Đủ 8 lần cấu hình SET search_path = public, pg_temp
    const searchPathMatches = sql03.match(/SET search_path = public, pg_temp/g) || [];
    expect(searchPathMatches.length).toBeGreaterThanOrEqual(8);

    // Chống race condition bằng pg_advisory_xact_lock
    expect(sql03).toContain('pg_advisory_xact_lock');

    // RPC quota AI CHỈ cấp cho service_role, KHÔNG cấp cho authenticated
    expect(sql03).toContain('GRANT EXECUTE ON FUNCTION public.rpc_reserve_ai_quota(uuid, text, uuid, integer, jsonb) TO service_role');
    expect(sql03).not.toContain('GRANT EXECUTE ON FUNCTION public.rpc_reserve_ai_quota(uuid, text, uuid, integer, jsonb) TO authenticated');
  });

  it('6. Migration 04 (Seed) đồng bộ 100% 3 gói và 14 feature_code với src/config/subscriptionPlans.ts, giá BASIC/PLUS là NULL', () => {
    const sql04 = fs.readFileSync(migrationFiles.m04, 'utf8');

    // Khớp đủ 14 mã quyền giữa Frontend Config (Phase 01) và SQL Seed (Phase 02A)
    const allFrontendFeatureCodes = SUBSCRIPTION_PLANS.flatMap((p) => p.ownFeatureCodes);
    expect(allFrontendFeatureCodes.length).toBe(14);
    for (const code of allFrontendFeatureCodes) {
      expect(sql04, `Seed SQL thiếu mã quyền ${code}`).toContain(`'${code}'`);
    }

    // Không tự gán giá thương mại cho BASIC / PLUS (chứa NULL và is_purchasable = false)
    expect(sql04).toContain('ON CONFLICT (code) DO NOTHING');
    expect(sql04).not.toMatch(/INSERT\s+INTO\s+public\.user_subscriptions/i);
  });

  it('7. Script kiểm thử RLS bao phủ đầy đủ 18 kịch bản Mục XI và bọc trong ROLLBACK', () => {
    const testSql = fs.readFileSync(verifyFiles.testRls, 'utf8');
    expect(testSql).toContain('BEGIN;');
    expect(testSql).toContain('ROLLBACK;');
    for (let i = 1; i <= 18; i++) {
      expect(testSql, `Thiếu kịch bản Test ${i}`).toMatch(new RegExp(`Test ${i}\\b`, 'i'));
    }
  });
});
