-- ==============================================================================
-- EDUFLOW V2 – PHASE 05A – READ-ONLY PREFLIGHT & VERIFICATION SQL
-- ==============================================================================
-- Dành cho Chủ dự án chạy trong Supabase SQL Editor (Project Ref: xjwzlynfkjnzuwuwgvgt)
-- Chỉ thực hiện truy vấn SELECT (KHÔNG ghi/sửa dữ liệu Production).
-- ==============================================================================

-- 1. Kiểm tra bảng giá hiện hành trên subscription_plans
SELECT code, name, tier_level, price_monthly_vnd, price_quarterly_vnd, price_yearly_vnd,
       ai_daily_limit, ai_monthly_limit, is_active, is_purchasable
FROM public.subscription_plans
ORDER BY tier_level;

-- 2. Kiểm tra cột và constraint trên payment_orders
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'payment_orders'
ORDER BY ordinal_position;

-- 3. Kiểm tra các RPC Subscription / Commerce đã tồn tại
SELECT routine_name, security_type
FROM information_schema.routines
WHERE routine_schema = 'public'
  AND routine_name IN (
    'get_my_subscription',
    'get_my_entitlements',
    'get_my_ai_usage',
    'admin_assign_subscription',
    'admin_change_subscription',
    'create_subscription_order',
    'get_my_payment_orders',
    'cancel_my_payment_order',
    'admin_get_business_overview',
    'admin_list_teacher_subscriptions',
    'admin_list_payment_orders',
    'admin_get_ai_usage_summary'
  )
ORDER BY routine_name;

-- 4. Kiểm tra chính sách RLS trên payment_orders, payment_events, subscription_audit_log
SELECT tablename, policyname, cmd, roles
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('subscription_plans', 'user_subscriptions', 'payment_orders', 'payment_events', 'subscription_audit_log', 'teacher_materials')
ORDER BY tablename, policyname;
