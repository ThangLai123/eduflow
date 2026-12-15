-- ==============================================================================
-- MIGRATION 19 – KIỂM TRA TRƯỚC, BẢN GỘP 1 DÒNG (CHỈ ĐỌC)
-- Kỳ vọng: mig17 = true · mig18 = true · mig19 = false · bad_invite_status = 0 · bad_event_type = 0 · bad_notif_type = 0
-- ==============================================================================
SELECT
  to_regclass('public.subscription_group_invitations') IS NOT NULL AS mig17,
  to_regclass('public.reward_ledger') IS NOT NULL AS mig18,
  EXISTS (SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'subscription_group_invitations' AND column_name = 'requested_by') AS mig19,
  (SELECT count(*) FROM public.subscription_group_invitations WHERE status NOT IN ('pending','accepted','revoked','declined','expired')) AS bad_invite_status,
  (SELECT count(*) FROM public.subscription_group_events WHERE event_type NOT IN (
     'group_created','group_renamed','group_renewed','group_upgraded','invitation_created','invitation_revoked',
     'invitation_accepted','invitation_declined','member_joined','member_removed','member_left',
     'admin_quota_override','admin_status_change')) AS bad_event_type,
  (SELECT count(*) FROM public.trial_notifications WHERE notification_type NOT IN (
     'trial_activated','trial_expiring_6h','trial_expiring_1h','trial_expired')) AS bad_notif_type,
  (SELECT count(*) FROM public.subscription_groups) AS groups,
  (SELECT count(*) FROM public.subscription_group_members) AS members,
  (SELECT count(*) FROM public.subscription_group_invitations) AS invitations,
  (SELECT count(*) FROM public.trial_notifications) AS notifications,
  (SELECT count(*) FROM public.payment_orders) AS orders,
  (SELECT value::text FROM public.system_settings WHERE key = 'group_membership_policy') AS policy;
