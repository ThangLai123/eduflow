-- ==============================================================================
-- MIGRATION 17 – KIỂM TRA SAU KHI CHẠY (CHỈ ĐỌC)
-- So sánh với kết quả phase17_01_preflight_readonly.sql.
-- ==============================================================================

-- [Q1] Bảng mới tồn tại + RLS bật
-- Kỳ vọng: 5 dòng, rls = true
SELECT c.relname, c.relrowsecurity AS rls
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relname IN (
  'subscription_group_plans','subscription_groups','subscription_group_members',
  'subscription_group_invitations','subscription_group_events')
ORDER BY 1;

-- [Q2] Cấu hình gói nhóm được seed đúng, CHƯA mở bán
-- Kỳ vọng: basic 139000/329000/1199000, plus 249000/599000/2199000, seat 3, is_purchasable=false, quota_status=pending_approval
SELECT plan_code, price_monthly_vnd, price_quarterly_vnd, price_yearly_vnd, seat_limit, is_purchasable, quota_status,
       group_ai_daily_limit, group_ai_monthly_limit, member_ai_daily_limit, member_ai_monthly_limit
FROM public.subscription_group_plans ORDER BY plan_code;

-- [Q3] Giá & quota cá nhân KHÔNG đổi (so với P5)
SELECT code, price_monthly_vnd, price_quarterly_vnd, price_yearly_vnd, ai_daily_limit, ai_monthly_limit, is_purchasable
FROM public.subscription_plans ORDER BY tier_level;

-- [Q4] Số liệu mốc KHÔNG đổi (so với P4); dữ liệu cũ đều là phạm vi cá nhân
SELECT 'user_subscriptions' AS t, count(*) AS total, count(*) FILTER (WHERE subscription_scope = 'personal') AS personal FROM public.user_subscriptions
UNION ALL SELECT 'payment_orders', count(*), count(*) FILTER (WHERE subscription_scope = 'personal') FROM public.payment_orders
UNION ALL SELECT 'subscription_paid_segments', count(*), NULL FROM public.subscription_paid_segments
UNION ALL SELECT 'ai_usage', count(*), count(*) FILTER (WHERE group_id IS NULL) FROM public.ai_usage
UNION ALL SELECT 'subscription_groups', count(*), NULL FROM public.subscription_groups;
-- Kỳ vọng: total = personal cho 2 dòng đầu; ai_usage total = group_id IS NULL; subscription_groups = 0

-- [Q5] Quyền lợi hiệu lực của từng tài khoản KHÔNG đổi (so sánh từng dòng với P6)
SELECT us.user_id, e.base_plan_code, e.effective_plan_code, e.base_subscription_status,
       e.effective_ai_daily_limit, e.effective_ai_monthly_limit
FROM (SELECT DISTINCT user_id FROM public.user_subscriptions) us
CROSS JOIN LATERAL public.fn_v2_resolve_effective_entitlement(us.user_id) e
ORDER BY us.user_id;

-- [Q6] Usage tháng hiện tại KHÔNG bị reset (so với P7)
SELECT user_id, usage_month, sum(units_consumed) FILTER (WHERE usage_status IN ('reserved','succeeded')) AS counted
FROM public.ai_usage
WHERE usage_month = to_char(timezone('Asia/Ho_Chi_Minh', now()), 'YYYY-MM')
GROUP BY 1, 2 ORDER BY 1;

-- [Q7] Phân quyền EXECUTE
-- Kỳ vọng: anon_* = false; auth_get_my_group = true; auth_reserve = false; auth_core = false; service_reserve = true
SELECT
  has_function_privilege('anon', 'public.get_my_group()', 'EXECUTE') AS anon_get_my_group,
  has_function_privilege('anon', 'public.accept_group_invitation(text)', 'EXECUTE') AS anon_accept,
  has_function_privilege('authenticated', 'public.get_my_group()', 'EXECUTE') AS auth_get_my_group,
  has_function_privilege('authenticated', 'public.rpc_reserve_ai_quota(uuid,text,uuid,integer,jsonb)', 'EXECUTE') AS auth_reserve,
  has_function_privilege('authenticated', 'public.fn_v2_entitlement_core(uuid,timestamptz)', 'EXECUTE') AS auth_core,
  has_function_privilege('service_role', 'public.rpc_reserve_ai_quota(uuid,text,uuid,integer,jsonb)', 'EXECUTE') AS service_reserve;

-- [Q8] Bảng lời mời không cấp SELECT cho người dùng; bảng giá nhóm cho đọc công khai
-- Kỳ vọng: inv_auth_select = false, gp_anon_select = true, members_auth_insert = false
SELECT
  has_table_privilege('authenticated', 'public.subscription_group_invitations', 'SELECT') AS inv_auth_select,
  has_table_privilege('anon', 'public.subscription_group_plans', 'SELECT') AS gp_anon_select,
  has_table_privilege('authenticated', 'public.subscription_group_members', 'INSERT') AS members_auth_insert;

-- [Q9] Chữ ký RPC mới (PostgREST không nhập nhằng): mỗi tên đúng 1 phiên bản
-- Kỳ vọng: mỗi dòng n = 1
SELECT p.proname, count(*) AS n
FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
WHERE ns.nspname = 'public' AND p.proname IN ('create_subscription_order','get_my_upgrade_quote','admin_list_payment_orders','admin_upsert_payment_allowlist')
GROUP BY 1 ORDER BY 1;

-- [Q10] Thanh toán đại trà vẫn KHÓA
-- Kỳ vọng: order_creation_enabled như trước (false nếu chưa mở bán)
SELECT key, value FROM public.system_settings WHERE key IN ('order_creation_enabled','group_membership_policy','ai_personal_rate_limits');
