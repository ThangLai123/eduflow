-- ==============================================================================
-- MIGRATION 19 – KIỂM TRA SAU KHI CHẠY (CHỈ ĐỌC)
-- ==============================================================================

-- [Q1] Cột mới + ràng buộc. Kỳ vọng: 4 cột; 1 dòng chứa 'requested'
SELECT column_name FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'subscription_group_invitations'
  AND column_name IN ('requested_by', 'requested_at', 'reissue_count', 'last_reissued_at') ORDER BY 1;
SELECT pg_get_constraintdef(oid) LIKE '%requested%' AS has_requested FROM pg_constraint WHERE conname = 'chk_sg_invitations_status';

-- [Q2] Chính sách hiệu lực. Kỳ vọng: invite_ttl_hours = 168 (hoặc giá trị Admin đã chỉnh), open_link_requires_approval = true
SELECT value ->> 'invite_ttl_hours' AS ttl, value ->> 'open_link_requires_approval' AS approval,
       value ->> 'max_new_members_per_group_per_30_days' AS churn_cap
FROM public.system_settings WHERE key = 'group_membership_policy';

-- [Q3] Quyền gọi hàm. Kỳ vọng: auth_accept=true, anon_accept=false, auth_join_core=false, auth_notify=false, auth_admin_policy=true
SELECT
  has_function_privilege('authenticated', 'public.accept_group_invitation_by_id(uuid)', 'EXECUTE') AS auth_accept,
  has_function_privilege('anon', 'public.accept_group_invitation_by_id(uuid)', 'EXECUTE') AS anon_accept,
  has_function_privilege('authenticated', 'public.fn_v2_group_join_core(uuid,uuid,uuid,text,uuid)', 'EXECUTE') AS auth_join_core,
  has_function_privilege('authenticated', 'public.fn_v2_notify(uuid,text,text,text,jsonb,text)', 'EXECUTE') AS auth_notify,
  has_function_privilege('authenticated', 'public.admin_update_group_policy(jsonb,text)', 'EXECUTE') AS auth_admin_policy;

-- [Q4] Người dùng không ghi trực tiếp thông báo / thành viên. Kỳ vọng: false | false | false
SELECT
  has_table_privilege('authenticated', 'public.trial_notifications', 'INSERT') AS notif_insert,
  has_table_privilege('authenticated', 'public.subscription_group_members', 'INSERT') AS member_insert,
  has_table_privilege('authenticated', 'public.subscription_group_invitations', 'SELECT') AS invite_select;

-- [Q5] Trigger thông báo đã gắn. Kỳ vọng: 1 dòng
SELECT tgname FROM pg_trigger WHERE tgname = 'trg_v2_group_event_notify';

-- [Q6] Hàm SECURITY DEFINER đều cố định search_path. Kỳ vọng: 0 dòng
SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.prosecdef AND p.proname IN (
  'fn_v2_notify','fn_v2_group_join_core','fn_v2_accept_invitation_core','accept_group_invitation','accept_group_invitation_by_id',
  'decline_group_invitation_by_id','reissue_group_invitation','respond_group_join_request','get_my_group_invitations',
  'sync_my_group_notifications','admin_update_group_policy','admin_get_group_abuse_signals','admin_revoke_group_invitation',
  'admin_remove_group_member','fn_v2_expire_group_invitations','fn_v2_trg_group_event_notify')
  AND NOT EXISTS (SELECT 1 FROM unnest(COALESCE(p.proconfig, '{}')) c WHERE c LIKE 'search_path=%');

-- [Q7] Số liệu (so với P3): groups / members / invitations / payment_orders KHÔNG đổi
SELECT 'groups' t, count(*) FROM public.subscription_groups
UNION ALL SELECT 'members', count(*) FROM public.subscription_group_members
UNION ALL SELECT 'invitations', count(*) FROM public.subscription_group_invitations
UNION ALL SELECT 'payment_orders', count(*) FROM public.payment_orders;
