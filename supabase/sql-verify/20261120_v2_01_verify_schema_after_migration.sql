-- ==============================================================================
-- EDUFLOW V2 – PHASE 02A – SCRIPT NGHIỆM THU SCHEMA SAU MIGRATION (CHỈ ĐỌC)
-- FILE: supabase/sql-verify/20261120_v2_01_verify_schema_after_migration.sql
-- MỤC ĐÍCH: Chạy sau khi thực thi 4 file migration 20261120_01..04 trên môi trường
--           Staging/Local (hoặc Production sau khi được duyệt) để đối soát toàn diện.
-- ==============================================================================

-- 1. Xác minh đủ đúng 8 bảng V2 và RLS = true trên cả 8 bảng
SELECT
  tablename,
  rowsecurity AS rls_enabled
FROM pg_tables
WHERE schemaname = 'public'
  AND tablename IN (
    'subscription_plans',
    'plan_features',
    'user_subscriptions',
    'subscription_audit_log',
    'payment_orders',
    'payment_events',
    'ai_usage',
    'teacher_materials'
  )
ORDER BY tablename;

-- 2. Xác minh quyền GRANT tối thiểu (không có INSERT/UPDATE/DELETE cho authenticated trên 7 bảng bảo vệ)
SELECT
  table_name,
  grantee,
  string_agg(privilege_type, ', ' ORDER BY privilege_type) AS privileges
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND table_name IN (
    'subscription_plans', 'plan_features', 'user_subscriptions',
    'subscription_audit_log', 'payment_orders', 'payment_events',
    'ai_usage', 'teacher_materials'
  )
  AND grantee IN ('anon', 'authenticated', 'PUBLIC')
GROUP BY table_name, grantee
ORDER BY table_name, grantee;

-- 3. Xác minh toàn bộ RLS Policies trên 8 bảng V2
SELECT tablename, policyname, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN (
    'subscription_plans', 'plan_features', 'user_subscriptions',
    'subscription_audit_log', 'payment_orders', 'payment_events',
    'ai_usage', 'teacher_materials'
  )
ORDER BY tablename, cmd, policyname;

-- 4. Xác minh các Index trọng yếu (bao gồm Partial Unique Index chống 2 gói active và chống trùng webhook/request)
SELECT tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename IN (
    'subscription_plans', 'plan_features', 'user_subscriptions',
    'subscription_audit_log', 'payment_orders', 'payment_events',
    'ai_usage', 'teacher_materials'
  )
ORDER BY tablename, indexname;

-- 5. Xác minh toàn bộ 8 RPC V2 có SECURITY DEFINER và search_path cố định
SELECT
  p.proname AS function_name,
  pg_get_function_identity_arguments(p.oid) AS arguments,
  p.prosecdef AS is_security_definer,
  p.proconfig AS config,
  has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_can_exec,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_can_exec,
  has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_can_exec
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'get_my_subscription',
    'get_my_entitlements',
    'get_my_ai_usage',
    'admin_assign_subscription',
    'admin_change_subscription',
    'admin_update_plan_limits',
    'rpc_reserve_ai_quota',
    'rpc_finalize_ai_usage'
  )
ORDER BY p.proname;

-- 6. Xác minh dữ liệu Seed 3 gói (BASIC/PLUS phải có giá NULL và is_purchasable = false)
SELECT
  code, name, tier_level,
  price_monthly_vnd, price_yearly_vnd,
  is_public, is_purchasable,
  ai_daily_limit, ai_monthly_limit
FROM public.subscription_plans
ORDER BY tier_level;

-- 7. Xác minh dữ liệu Seed 14 quyền phân bổ đúng tầng (FREE: 6, BASIC: 4, PLUS: 4)
SELECT
  sp.code AS plan_code,
  sp.tier_level,
  count(pf.id) AS own_feature_count,
  array_agg(pf.feature_code ORDER BY pf.feature_code) AS own_features
FROM public.subscription_plans sp
LEFT JOIN public.plan_features pf ON pf.plan_id = sp.id AND pf.enabled = true
GROUP BY sp.code, sp.tier_level
ORDER BY sp.tier_level;

-- 8. Đảm bảo bảng user_subscriptions KHÔNG tự chèn hàng loạt tài khoản cũ
SELECT count(*) AS existing_user_subscriptions_count FROM public.user_subscriptions;
