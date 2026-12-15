-- ==============================================================================
-- MIGRATION 19 – KIỂM TRA SAU, BẢN GỘP 1 DÒNG (CHỈ ĐỌC)
-- Kỳ vọng: new_columns = 4 · has_requested = true · ttl = 168 · approval = true · churn_cap = 4
--   auth_accept = true · anon_accept = false · auth_join_core = false · auth_notify = false · auth_admin_policy = true
--   notif_insert = false · member_insert = false · invite_select = false · notify_trigger = 1 · secdef_without_path = 0
--   groups / members / invitations / orders giống trước migration
-- ==============================================================================
SELECT
  (SELECT count(*) FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'subscription_group_invitations'
     AND column_name IN ('requested_by', 'requested_at', 'reissue_count', 'last_reissued_at')) AS new_columns,
  (SELECT pg_get_constraintdef(oid) LIKE '%requested%' FROM pg_constraint WHERE conname = 'chk_sg_invitations_status') AS has_requested,
  (SELECT value ->> 'invite_ttl_hours' FROM public.system_settings WHERE key = 'group_membership_policy') AS ttl,
  (SELECT value ->> 'open_link_requires_approval' FROM public.system_settings WHERE key = 'group_membership_policy') AS approval,
  (SELECT value ->> 'max_new_members_per_group_per_30_days' FROM public.system_settings WHERE key = 'group_membership_policy') AS churn_cap,
  has_function_privilege('authenticated', 'public.accept_group_invitation_by_id(uuid)', 'EXECUTE') AS auth_accept,
  has_function_privilege('anon', 'public.accept_group_invitation_by_id(uuid)', 'EXECUTE') AS anon_accept,
  has_function_privilege('authenticated', 'public.fn_v2_group_join_core(uuid,uuid,uuid,text,uuid)', 'EXECUTE') AS auth_join_core,
  has_function_privilege('authenticated', 'public.fn_v2_notify(uuid,text,text,text,jsonb,text)', 'EXECUTE') AS auth_notify,
  has_function_privilege('authenticated', 'public.admin_update_group_policy(jsonb,text)', 'EXECUTE') AS auth_admin_policy,
  has_table_privilege('authenticated', 'public.trial_notifications', 'INSERT') AS notif_insert,
  has_table_privilege('authenticated', 'public.subscription_group_members', 'INSERT') AS member_insert,
  has_table_privilege('authenticated', 'public.subscription_group_invitations', 'SELECT') AS invite_select,
  (SELECT count(*) FROM pg_trigger WHERE tgname = 'trg_v2_group_event_notify') AS notify_trigger,
  (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.prosecdef AND p.proname IN (
     'fn_v2_notify','fn_v2_group_join_core','fn_v2_accept_invitation_core','accept_group_invitation','accept_group_invitation_by_id',
     'decline_group_invitation_by_id','reissue_group_invitation','respond_group_join_request','get_my_group_invitations',
     'sync_my_group_notifications','admin_update_group_policy','admin_get_group_abuse_signals','admin_revoke_group_invitation',
     'admin_remove_group_member','fn_v2_expire_group_invitations','fn_v2_trg_group_event_notify')
     AND NOT EXISTS (SELECT 1 FROM unnest(COALESCE(p.proconfig, '{}')) c WHERE c LIKE 'search_path=%')) AS secdef_without_path,
  (SELECT count(*) FROM public.subscription_groups) AS groups,
  (SELECT count(*) FROM public.subscription_group_members) AS members,
  (SELECT count(*) FROM public.subscription_group_invitations) AS invitations,
  (SELECT count(*) FROM public.payment_orders) AS orders;
