-- ==============================================================================
-- MIGRATION 17 – KIỂM TRA TRƯỚC KHI CHẠY (CHỈ ĐỌC, KHÔNG THAY ĐỔI DỮ LIỆU)
-- Project: xjwzlynfkjnzuwuwgvgt  ·  Chạy trong Supabase SQL Editor, từng khối một.
-- Lưu lại toàn bộ kết quả (Export CSV) làm mốc so sánh sau migration.
-- ==============================================================================

-- [P1] Đúng database / phiên bản Postgres
-- Kỳ vọng: 1 dòng, server_version bắt đầu bằng 17.
SELECT current_database() AS db, current_setting('server_version') AS server_version, now() AS checked_at;

-- [P2] Migration 16 đã áp dụng, Migration 17 CHƯA áp dụng
-- Kỳ vọng: mig16_function = true, mig16_cycles_column = true, mig17_groups_table = false, mig17_scope_column = false
SELECT
  to_regprocedure('public.fn_v2_check_checkout_permission(uuid,text,text,boolean,text[],integer,timestamptz)') IS NOT NULL AS mig16_function,
  EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='subscription_plans' AND column_name='purchasable_cycles') AS mig16_cycles_column,
  to_regclass('public.subscription_groups') IS NOT NULL AS mig17_groups_table,
  EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='user_subscriptions' AND column_name='subscription_scope') AS mig17_scope_column;

-- [P3] Phụ thuộc bắt buộc tồn tại
-- Kỳ vọng: tất cả = true
SELECT
  to_regprocedure('public.is_admin()') IS NOT NULL AS has_is_admin,
  to_regclass('public.profiles') IS NOT NULL AS has_profiles,
  to_regclass('public.trial_grants') IS NOT NULL AS has_trial_grants,
  to_regclass('public.subscription_paid_segments') IS NOT NULL AS has_paid_segments,
  to_regclass('public.admin_activity_logs') IS NOT NULL AS has_admin_logs,
  to_regprocedure('public.fn_v2_add_calendar_months_vn(timestamptz,integer)') IS NOT NULL AS has_calendar_fn,
  to_regprocedure('public.fn_v2_calculate_promo_price(integer,text,numeric,integer)') IS NOT NULL
    OR EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'fn_v2_calculate_promo_price') AS has_promo_calc;

-- [P4] Số liệu mốc (sau migration phải GIỮ NGUYÊN)
SELECT 'profiles' AS t, count(*) FROM public.profiles
UNION ALL SELECT 'user_subscriptions', count(*) FROM public.user_subscriptions
UNION ALL SELECT 'payment_orders', count(*) FROM public.payment_orders
UNION ALL SELECT 'payment_orders_paid', count(*) FROM public.payment_orders WHERE status = 'paid'
UNION ALL SELECT 'subscription_paid_segments', count(*) FROM public.subscription_paid_segments
UNION ALL SELECT 'ai_usage', count(*) FROM public.ai_usage
UNION ALL SELECT 'payment_test_allowlist', count(*) FROM public.payment_test_allowlist
UNION ALL SELECT 'promotions', count(*) FROM public.promotions
ORDER BY 1;

-- [P5] Giá & quota cá nhân hiện hành (Kỳ vọng: basic 99000/199000/899000 8/40; plus 199000/399000/1899000 25/180)
SELECT code, price_monthly_vnd, price_quarterly_vnd, price_yearly_vnd, ai_daily_limit, ai_monthly_limit,
       is_purchasable, purchasable_cycles
FROM public.subscription_plans ORDER BY tier_level;

-- [P6] Quyền lợi hiệu lực hiện tại của mọi tài khoản có subscription (mốc so sánh sau migration)
SELECT us.user_id, e.base_plan_code, e.effective_plan_code, e.base_subscription_status,
       e.effective_ai_daily_limit, e.effective_ai_monthly_limit
FROM (SELECT DISTINCT user_id FROM public.user_subscriptions) us
CROSS JOIN LATERAL public.fn_v2_resolve_effective_entitlement(us.user_id) e
ORDER BY us.user_id;

-- [P7] Usage AI tháng hiện tại theo người dùng (mốc: không được reset)
SELECT user_id, usage_month, sum(units_consumed) FILTER (WHERE usage_status IN ('reserved','succeeded')) AS counted
FROM public.ai_usage
WHERE usage_month = to_char(timezone('Asia/Ho_Chi_Minh', now()), 'YYYY-MM')
GROUP BY 1, 2 ORDER BY 1;

-- [P8] Không có giá trị nào xung đột với CHECK mới
-- Kỳ vọng: 0 dòng
SELECT DISTINCT module FROM public.admin_activity_logs
WHERE module NOT IN ('plans','promotions','announcements','faq','settings','subscriptions','orders','feedback','trial_anti_abuse','groups');

-- [P9] BACKUP định nghĩa các hàm sẽ bị thay thế -> Export kết quả và lưu file .sql
--      (dùng để khôi phục nhanh nếu cần forward-fix / rollback)
SELECT p.oid::regprocedure AS signature, pg_get_functiondef(p.oid) AS definition
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname IN (
  'fn_v2_resolve_effective_entitlement', 'rpc_reserve_ai_quota', 'get_my_ai_usage',
  'fn_v2_compute_upgrade_proration', 'get_my_upgrade_quote', 'get_my_checkout_eligibility',
  'create_subscription_order', 'rpc_activate_paid_subscription',
  'admin_upsert_payment_allowlist', 'admin_list_payment_allowlist', 'admin_list_payment_orders'
)
ORDER BY 1;
