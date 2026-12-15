-- ==============================================================================
-- MIGRATION 17 – KIỂM TRA SAU KHI CHẠY, BẢN GỘP 1 DÒNG (CHỈ ĐỌC)
-- Dùng khi SQL Editor chỉ hiện kết quả câu cuối. Nội dung tương đương phase17_02.
-- Kỳ vọng:
--   new_tables_rls = 5 · group_prices = basic 139000/329000/1199000 seat 3 | plus 249000/599000/2199000 seat 3
--   group_not_open = true · personal_plans giống trước migration
--   subs_total = subs_personal · orders_total = orders_personal · ai_usage_total = ai_usage_no_group · groups = 0
--   anon_get_my_group = false · anon_accept = false · auth_get_my_group = true · auth_reserve = false
--   auth_core = false · service_reserve = true · inv_auth_select = false · gp_anon_select = true
--   members_auth_insert = false · ambiguous_rpcs = 0
-- ==============================================================================
SELECT
  (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relrowsecurity AND c.relname IN (
     'subscription_group_plans','subscription_groups','subscription_group_members',
     'subscription_group_invitations','subscription_group_events')) AS new_tables_rls,
  (SELECT string_agg(plan_code || ' ' || price_monthly_vnd || '/' || price_quarterly_vnd || '/' || price_yearly_vnd
                     || ' seat ' || seat_limit, ' | ' ORDER BY plan_code)
   FROM public.subscription_group_plans) AS group_prices,
  (SELECT bool_and(NOT is_purchasable) FROM public.subscription_group_plans) AS group_not_open,
  (SELECT string_agg(code || ' ' || price_monthly_vnd || '/' || price_quarterly_vnd || '/' || price_yearly_vnd
                     || ' quota ' || ai_daily_limit || '/' || ai_monthly_limit, ' | ' ORDER BY tier_level)
   FROM public.subscription_plans) AS personal_plans,
  (SELECT count(*) FROM public.user_subscriptions) AS subs_total,
  (SELECT count(*) FROM public.user_subscriptions WHERE subscription_scope = 'personal') AS subs_personal,
  (SELECT count(*) FROM public.payment_orders) AS orders_total,
  (SELECT count(*) FROM public.payment_orders WHERE subscription_scope = 'personal') AS orders_personal,
  (SELECT count(*) FROM public.ai_usage) AS ai_usage_total,
  (SELECT count(*) FROM public.ai_usage WHERE group_id IS NULL) AS ai_usage_no_group,
  (SELECT count(*) FROM public.subscription_groups) AS groups,
  has_function_privilege('anon', 'public.get_my_group()', 'EXECUTE') AS anon_get_my_group,
  has_function_privilege('anon', 'public.accept_group_invitation(text)', 'EXECUTE') AS anon_accept,
  has_function_privilege('authenticated', 'public.get_my_group()', 'EXECUTE') AS auth_get_my_group,
  has_function_privilege('authenticated', 'public.rpc_reserve_ai_quota(uuid,text,uuid,integer,jsonb)', 'EXECUTE') AS auth_reserve,
  has_function_privilege('authenticated', 'public.fn_v2_entitlement_core(uuid,timestamptz)', 'EXECUTE') AS auth_core,
  has_function_privilege('service_role', 'public.rpc_reserve_ai_quota(uuid,text,uuid,integer,jsonb)', 'EXECUTE') AS service_reserve,
  has_table_privilege('authenticated', 'public.subscription_group_invitations', 'SELECT') AS inv_auth_select,
  has_table_privilege('anon', 'public.subscription_group_plans', 'SELECT') AS gp_anon_select,
  has_table_privilege('authenticated', 'public.subscription_group_members', 'INSERT') AS members_auth_insert,
  (SELECT count(*) FROM (
     SELECT p.proname FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
     WHERE ns.nspname = 'public' AND p.proname IN ('create_subscription_order','get_my_upgrade_quote','admin_list_payment_orders','admin_upsert_payment_allowlist')
     GROUP BY p.proname HAVING count(*) > 1) d) AS ambiguous_rpcs,
  (SELECT string_agg(e.effective_plan_code || '/' || e.base_subscription_status, ', ')
   FROM (SELECT DISTINCT user_id FROM public.user_subscriptions) us
   CROSS JOIN LATERAL public.fn_v2_resolve_effective_entitlement(us.user_id) e) AS current_entitlements,
  (SELECT value::text FROM public.system_settings WHERE key = 'order_creation_enabled') AS order_creation_enabled;
