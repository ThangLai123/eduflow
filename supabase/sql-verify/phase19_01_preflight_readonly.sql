-- ==============================================================================
-- MIGRATION 19 – KIỂM TRA TRƯỚC KHI CHẠY (CHỈ ĐỌC). Project: xjwzlynfkjnzuwuwgvgt
-- ==============================================================================

-- [P1] Thứ tự: Migration 17 và 18 ĐÃ chạy, Migration 19 CHƯA chạy
-- Kỳ vọng: mig17 = true, mig18 = true, mig19 = false
SELECT
  to_regclass('public.subscription_group_invitations') IS NOT NULL AS mig17,
  to_regclass('public.reward_ledger') IS NOT NULL AS mig18,
  EXISTS (SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'subscription_group_invitations' AND column_name = 'requested_by') AS mig19;

-- [P2] Không có dữ liệu vi phạm ràng buộc sẽ thêm. Kỳ vọng: 0 | 0 | 0
SELECT
  (SELECT count(*) FROM public.subscription_group_invitations WHERE status NOT IN ('pending','accepted','revoked','declined','expired')) AS bad_invite_status,
  (SELECT count(*) FROM public.subscription_group_events WHERE event_type NOT IN (
     'group_created','group_renamed','group_renewed','group_upgraded','invitation_created','invitation_revoked',
     'invitation_accepted','invitation_declined','member_joined','member_removed','member_left',
     'admin_quota_override','admin_status_change')) AS bad_event_type,
  (SELECT count(*) FROM public.trial_notifications WHERE notification_type NOT IN (
     'trial_activated','trial_expiring_6h','trial_expiring_1h','trial_expired')) AS bad_notif_type;

-- [P3] Mốc số liệu (so sánh sau migration: không đổi)
SELECT 'groups' t, count(*) FROM public.subscription_groups
UNION ALL SELECT 'members', count(*) FROM public.subscription_group_members
UNION ALL SELECT 'invitations', count(*) FROM public.subscription_group_invitations
UNION ALL SELECT 'events', count(*) FROM public.subscription_group_events
UNION ALL SELECT 'notifications', count(*) FROM public.trial_notifications
UNION ALL SELECT 'payment_orders', count(*) FROM public.payment_orders;

-- [P4] Chính sách nhóm hiện tại (ghi lại; migration chỉ thêm khóa mới, đổi hạn lời mời 72h -> 168h nếu chưa ai chỉnh)
SELECT value, updated_by FROM public.system_settings WHERE key = 'group_membership_policy';

-- [P5] BACKUP định nghĩa các hàm sẽ bị thay (Export & lưu file)
SELECT p.oid::regprocedure AS signature, pg_get_functiondef(p.oid) AS definition
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname IN (
  'fn_v2_group_policy', 'create_group_invitation', 'revoke_group_invitation', 'preview_group_invitation',
  'accept_group_invitation', 'remove_group_member', 'get_my_group')
ORDER BY 1;
