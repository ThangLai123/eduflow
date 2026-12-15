-- ==============================================================================
-- MIGRATION 18 – KIỂM TRA SAU, BẢN GỘP 1 DÒNG (CHỈ ĐỌC)
-- Kỳ vọng:
--   new_tables_rls = 7 · programs_all_off = true · seeded_codes = 6 mã, tất cả 'draft'
--   orders / subscriptions / faq_items giống trước migration · redemptions = 0
--   auth_select_reward = false · anon_offers = false · auth_offers = true · auth_process = false
--   growth_triggers = 2
-- ==============================================================================
SELECT
  (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relrowsecurity AND c.relname IN (
     'referral_codes', 'referral_attributions', 'reward_ledger', 'affiliate_accounts',
     'affiliate_commissions', 'affiliate_payouts', 'growth_events')) AS new_tables_rls,
  (SELECT NOT (COALESCE((value -> 'referral' ->> 'enabled')::boolean, false)
            OR COALESCE((value -> 'feedback_reward' ->> 'enabled')::boolean, false)
            OR COALESCE((value -> 'affiliate' ->> 'enabled')::boolean, false))
   FROM public.system_settings WHERE key = 'growth_programs') AS programs_all_off,
  (SELECT string_agg(COALESCE(code, 'AUTO') || ':' || status, ', ' ORDER BY program_key)
   FROM public.promotions WHERE program_key IS NOT NULL) AS seeded_codes,
  (SELECT count(*) FROM public.promotions WHERE program_key IS NOT NULL AND status <> 'draft') AS seeded_not_draft,
  (SELECT count(*) FROM public.payment_orders) AS orders,
  (SELECT count(*) FROM public.user_subscriptions) AS subscriptions,
  (SELECT count(*) FROM public.faq_items) AS faq_items,
  (SELECT count(*) FROM public.promotion_redemptions) AS redemptions,
  has_table_privilege('authenticated', 'public.reward_ledger', 'SELECT') AS auth_select_reward,
  has_function_privilege('anon', 'public.get_my_offers()', 'EXECUTE') AS anon_offers,
  has_function_privilege('authenticated', 'public.get_my_offers()', 'EXECUTE') AS auth_offers,
  has_function_privilege('authenticated', 'public.fn_v2_growth_process_activation(uuid)', 'EXECUTE') AS auth_process,
  (SELECT count(*) FROM pg_trigger WHERE tgname IN ('trg_v2_growth_on_activation', 'trg_v2_growth_on_refund')) AS growth_triggers,
  (SELECT count(*) FROM (
     SELECT p.proname FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
     WHERE ns.nspname = 'public' AND p.proname IN ('create_subscription_order', 'get_my_upgrade_quote', 'fn_v2_compute_subscription_quote')
     GROUP BY p.proname HAVING count(*) > 1) d) AS ambiguous_rpcs;
