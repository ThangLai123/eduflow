-- ==============================================================================
-- EDUFLOW V2 – PHASE 03A-UAT – KIỂM TRA PRODUCTION CHỈ ĐỌC (100% READ-ONLY)
-- FILE: supabase/sql-verify/20261120_v2_03_readonly_uat_production_check.sql
-- MỤC ĐÍCH: Chạy trong Supabase SQL Editor (Production) để xác minh toàn bộ
--           schema, RLS policies, indexes, RPCs và trạng thái Migration 05
--           mà KHÔNG thay đổi bất kỳ bảng, quyền hay dữ liệu nào.
-- ==============================================================================

-- 1. Xác minh sự tồn tại & bật RLS của 8 bảng V2
SELECT
  c.relname AS table_name,
  c.relrowsecurity AS rls_enabled,
  c.relforcerowsecurity AS rls_forced
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN (
    'subscription_plans',
    'plan_features',
    'user_subscriptions',
    'subscription_audit_log',
    'payment_orders',
    'payment_events',
    'ai_usage',
    'teacher_materials'
  )
ORDER BY c.relname;

-- 2. Xác minh cấu trúc cột & ràng buộc bảng teacher_materials
SELECT
  column_name,
  data_type,
  is_nullable,
  column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'teacher_materials'
ORDER BY ordinal_position;

SELECT
  conname AS constraint_name,
  pg_get_constraintdef(oid) AS constraint_def
FROM pg_constraint
WHERE conrelid = 'public.teacher_materials'::regclass
ORDER BY conname;

-- 3. Xác minh các policy RLS hiện hành trên các bảng V2 (kiểm tra Migration 05)
SELECT
  tablename,
  policyname,
  roles,
  cmd,
  qual,
  with_check
FROM pg_policies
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
ORDER BY tablename, policyname;

-- 4. Xác minh Partial Unique Index chống lưu trùng (Migration 05)
SELECT
  indexname,
  tablename,
  indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename IN ('teacher_materials', 'ai_usage', 'user_subscriptions')
ORDER BY tablename, indexname;

-- 5. Xác minh các RPC V2 & Migration 05 cùng quyền EXECUTE theo từng role
SELECT
  p.proname AS function_name,
  p.prosecdef AS is_security_definer,
  pg_get_function_identity_arguments(p.oid) AS args,
  has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec,
  has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_exec
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'is_admin',
    'get_my_subscription',
    'get_my_entitlements',
    'get_my_ai_usage',
    'admin_assign_subscription',
    'admin_change_subscription',
    'admin_update_plan_limits',
    'rpc_reserve_ai_quota',
    'rpc_finalize_ai_usage',
    'fn_v2_user_has_material_feature',
    'rpc_release_stale_ai_reservations'
  )
ORDER BY p.proname;

-- 6. Xác minh dữ liệu seed 3 gói & 14 quyền (đọc thuần)
SELECT
  sp.code,
  sp.name,
  sp.tier_level,
  sp.price_monthly_vnd,
  sp.price_yearly_vnd,
  sp.is_public,
  sp.is_purchasable,
  sp.ai_daily_limit,
  sp.ai_monthly_limit,
  COUNT(pf.id) FILTER (WHERE pf.enabled) AS enabled_feature_count
FROM public.subscription_plans sp
LEFT JOIN public.plan_features pf ON pf.plan_id = sp.id
GROUP BY sp.id
ORDER BY sp.tier_level;

-- 7. Xác minh các bảng V1 quan trọng vẫn tồn tại và nguyên vẹn (chỉ đếm số dòng)
SELECT
  relname AS v1_table_name,
  n_live_tup AS estimated_rows
FROM pg_stat_user_tables
WHERE schemaname = 'public'
  AND relname IN ('profiles', 'classes', 'exam_papers', 'exam_paper_files', 'question_bank', 'teacher_feedback')
ORDER BY relname;
