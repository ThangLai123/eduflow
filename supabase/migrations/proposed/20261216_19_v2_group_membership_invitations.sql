-- ==============================================================================
-- EDUFLOW V2 – MIGRATION 19: HOÀN THIỆN THÀNH VIÊN & LỜI MỜI GÓI NHÓM
-- FILE: supabase/migrations/proposed/20261216_19_v2_group_membership_invitations.sql
-- PHỤ THUỘC: Migration 01 → 17 + teacher_feedback + 18 (chạy SAU Migration 18).
-- NGUYÊN TẮC:
--   * Dùng lại bảng nhóm / thành viên / lời mời / nhật ký của Migration 17. KHÔNG tạo hệ thống nhóm mới.
--   * Liên kết mở (không gắn email) -> chỉ tạo YÊU CẦU tham gia, chủ nhóm duyệt mới cấp chỗ.
--   * Lời mời gắn email: chỉ tài khoản có email ĐÃ XÁC MINH trùng khớp được chấp nhận; xem & chấp nhận
--     ngay trong ứng dụng (không cần token).
--   * Lời mời đang chờ / yêu cầu đang chờ GIỮ CHỖ; hết hạn tính theo giờ máy chủ (không cần cron).
--   * Thông báo trong ứng dụng dùng lại bảng trial_notifications (mở rộng loại + chống trùng).
--   * Không đụng dữ liệu nghiệp vụ (lớp, học sinh, điểm, tài liệu) – nhóm chỉ chia sẻ gói & hạn mức AI.
-- ==============================================================================

BEGIN;

-- ==============================================================================
-- 1. CHÍNH SÁCH NHÓM (mặc định + cấu hình Admin trong system_settings.group_membership_policy)
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.fn_v2_group_policy()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'invite_ttl_hours', 168,
    'max_member_removals_per_30_days', 3,
    'max_group_joins_per_user_per_30_days', 2,
    'rejoin_cooldown_hours', 24,
    'max_invitations_per_day', 10,
    'max_new_members_per_group_per_30_days', 4,
    'max_reissues_per_day', 3,
    'require_verified_email', true,
    'open_link_requires_approval', true,
    'expiry_warning_days', 3,
    'quota_warning_percent', 80
  ) || COALESCE((SELECT value FROM public.system_settings WHERE key = 'group_membership_policy'), '{}'::jsonb);
$$;
REVOKE ALL ON FUNCTION public.fn_v2_group_policy() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_v2_group_policy() TO service_role;

-- Bổ sung khóa mới, giữ giá trị Admin đã chỉnh. Thời hạn lời mời 72h -> 7 ngày chỉ khi chưa ai chỉnh.
UPDATE public.system_settings
SET value = jsonb_build_object(
      'max_new_members_per_group_per_30_days', 4,
      'max_reissues_per_day', 3,
      'require_verified_email', true,
      'open_link_requires_approval', true,
      'expiry_warning_days', 3,
      'quota_warning_percent', 80
    ) || value
WHERE key = 'group_membership_policy';
UPDATE public.system_settings
SET value = value || jsonb_build_object('invite_ttl_hours', 168)
WHERE key = 'group_membership_policy' AND updated_by IS NULL AND value ->> 'invite_ttl_hours' = '72';

-- ==============================================================================
-- 2. LỜI MỜI: TRẠNG THÁI 'requested' (yêu cầu tham gia qua liên kết mở) + phát hành lại
-- ==============================================================================
ALTER TABLE public.subscription_group_invitations
  ADD COLUMN IF NOT EXISTS requested_by uuid DEFAULT NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS requested_at timestamptz DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS reissue_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_reissued_at timestamptz DEFAULT NULL;

ALTER TABLE public.subscription_group_invitations DROP CONSTRAINT IF EXISTS chk_sg_invitations_status;
ALTER TABLE public.subscription_group_invitations
  ADD CONSTRAINT chk_sg_invitations_status CHECK (status IN ('pending', 'requested', 'accepted', 'revoked', 'declined', 'expired'));
ALTER TABLE public.subscription_group_invitations DROP CONSTRAINT IF EXISTS chk_sg_invitations_requested;
ALTER TABLE public.subscription_group_invitations
  ADD CONSTRAINT chk_sg_invitations_requested CHECK (status <> 'requested' OR (requested_by IS NOT NULL AND requested_at IS NOT NULL));
-- expires_at có thể được gia hạn khi phát hành lại / khi có yêu cầu tham gia -> nới CHECK theo thời điểm tạo
ALTER TABLE public.subscription_group_invitations DROP CONSTRAINT IF EXISTS chk_sg_invitations_reissue;
ALTER TABLE public.subscription_group_invitations
  ADD CONSTRAINT chk_sg_invitations_reissue CHECK (reissue_count >= 0 AND reissue_count <= 1000);

CREATE INDEX IF NOT EXISTS idx_sg_invitations_email_status
  ON public.subscription_group_invitations (invited_email, status) WHERE invited_email IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_sg_invitations_requested_by
  ON public.subscription_group_invitations (requested_by) WHERE requested_by IS NOT NULL;

COMMENT ON COLUMN public.subscription_group_invitations.status IS
  'pending = chờ (giữ chỗ); requested = người có liên kết mở đã gửi yêu cầu, chờ chủ nhóm duyệt (giữ chỗ); accepted/revoked/declined/expired = kết thúc.';

-- ==============================================================================
-- 3. NHẬT KÝ NHÓM: thêm loại sự kiện
-- ==============================================================================
ALTER TABLE public.subscription_group_events DROP CONSTRAINT IF EXISTS chk_sg_events_type;
ALTER TABLE public.subscription_group_events
  ADD CONSTRAINT chk_sg_events_type CHECK (event_type IN (
    'group_created', 'group_renamed', 'group_renewed', 'group_upgraded',
    'invitation_created', 'invitation_revoked', 'invitation_accepted', 'invitation_declined',
    'invitation_expired', 'invitation_reissued',
    'join_requested', 'join_approved', 'join_rejected',
    'member_joined', 'member_removed', 'member_left',
    'admin_quota_override', 'admin_status_change', 'admin_policy_update'
  ));

-- ==============================================================================
-- 4. THÔNG BÁO TRONG ỨNG DỤNG (dùng lại trial_notifications: thêm loại + khóa chống trùng)
-- ==============================================================================
ALTER TABLE public.trial_notifications ADD COLUMN IF NOT EXISTS dedupe_key text DEFAULT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_trial_notifications_user_dedupe
  ON public.trial_notifications (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;

ALTER TABLE public.trial_notifications DROP CONSTRAINT IF EXISTS chk_trial_notif_type;
ALTER TABLE public.trial_notifications
  ADD CONSTRAINT chk_trial_notif_type CHECK (notification_type IN (
    'trial_activated', 'trial_expiring_6h', 'trial_expiring_1h', 'trial_expired',
    'group_invite_received', 'group_member_joined', 'group_invite_declined', 'group_invite_expired',
    'group_join_requested', 'group_join_rejected', 'group_member_left', 'group_member_removed',
    'group_expiring', 'group_expired', 'group_renewed', 'group_upgraded',
    'group_quota_warning', 'group_quota_exhausted'
  ));

COMMENT ON TABLE public.trial_notifications IS
  'Thông báo trong ứng dụng (dùng thử + gói nhóm). dedupe_key chống gửi trùng. Không chứa token mời hay dữ liệu thanh toán.';

CREATE OR REPLACE FUNCTION public.fn_v2_notify(
  p_user_id uuid, p_type text, p_title text, p_body text, p_metadata jsonb, p_dedupe_key text
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  INSERT INTO public.trial_notifications (user_id, notification_type, title, body, metadata, dedupe_key)
  SELECT p_user_id, p_type, left(p_title, 200), left(p_body, 1000), COALESCE(p_metadata, '{}'::jsonb), p_dedupe_key
  WHERE p_user_id IS NOT NULL
  ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING;
$$;
REVOKE ALL ON FUNCTION public.fn_v2_notify(uuid, text, text, text, jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_v2_notify(uuid, text, text, text, jsonb, text) TO service_role;

CREATE OR REPLACE FUNCTION public.fn_v2_display_name(p_user_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE((SELECT NULLIF(btrim(full_name), '') FROM public.profiles WHERE id = p_user_id), 'Giáo viên');
$$;
REVOKE ALL ON FUNCTION public.fn_v2_display_name(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_v2_display_name(uuid) TO service_role;

-- Sự kiện nhóm -> thông báo (không bao giờ làm hỏng thao tác chính)
CREATE OR REPLACE FUNCTION public.fn_v2_trg_group_event_notify()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_g public.subscription_groups%ROWTYPE;
  v_key text := 'evt:' || NEW.id::text;
  v_target text := public.fn_v2_display_name(NEW.target_user_id);
  v_meta jsonb := jsonb_build_object('group_id', NEW.group_id, 'event', NEW.event_type);
  r record;
BEGIN
  SELECT * INTO v_g FROM public.subscription_groups WHERE id = NEW.group_id;
  IF NOT FOUND THEN RETURN NEW; END IF;

  IF NEW.event_type = 'member_joined' AND NEW.target_user_id IS DISTINCT FROM v_g.owner_user_id THEN
    PERFORM public.fn_v2_notify(v_g.owner_user_id, 'group_member_joined', 'Thành viên mới',
      format('%s đã tham gia nhóm %s.', v_target, v_g.name), v_meta, v_key);
    PERFORM public.fn_v2_notify(NEW.target_user_id, 'group_member_joined', 'Đã tham gia nhóm',
      format('Bạn đã tham gia nhóm %s và được dùng quyền lợi của gói nhóm.', v_g.name), v_meta, v_key);
  ELSIF NEW.event_type = 'invitation_declined' THEN
    PERFORM public.fn_v2_notify(v_g.owner_user_id, 'group_invite_declined', 'Lời mời bị từ chối',
      format('%s đã từ chối lời mời vào nhóm %s.', v_target, v_g.name), v_meta, v_key);
  ELSIF NEW.event_type = 'invitation_expired' THEN
    PERFORM public.fn_v2_notify(v_g.owner_user_id, 'group_invite_expired', 'Lời mời đã hết hạn',
      'Một lời mời vào nhóm đã hết hạn, chỗ trống đã được giải phóng.', v_meta, v_key);
  ELSIF NEW.event_type = 'join_requested' THEN
    PERFORM public.fn_v2_notify(v_g.owner_user_id, 'group_join_requested', 'Yêu cầu tham gia nhóm',
      format('%s muốn tham gia nhóm %s. Vào Nhóm của tôi để duyệt.', v_target, v_g.name), v_meta, v_key);
  ELSIF NEW.event_type = 'join_rejected' THEN
    PERFORM public.fn_v2_notify(NEW.target_user_id, 'group_join_rejected', 'Yêu cầu chưa được duyệt',
      format('Chủ nhóm %s chưa duyệt yêu cầu tham gia của bạn.', v_g.name), v_meta, v_key);
  ELSIF NEW.event_type = 'member_left' THEN
    PERFORM public.fn_v2_notify(v_g.owner_user_id, 'group_member_left', 'Thành viên rời nhóm',
      format('%s đã rời nhóm %s.', v_target, v_g.name), v_meta, v_key);
  ELSIF NEW.event_type = 'member_removed' THEN
    PERFORM public.fn_v2_notify(NEW.target_user_id, 'group_member_removed', 'Bạn không còn trong nhóm',
      format('Bạn đã được đưa ra khỏi nhóm %s. Dữ liệu của bạn vẫn được giữ nguyên.', v_g.name), v_meta, v_key);
  ELSIF NEW.event_type IN ('group_renewed', 'group_upgraded') THEN
    FOR r IN SELECT user_id FROM public.subscription_group_members WHERE group_id = NEW.group_id AND status = 'active' LOOP
      PERFORM public.fn_v2_notify(r.user_id,
        CASE WHEN NEW.event_type = 'group_upgraded' THEN 'group_upgraded' ELSE 'group_renewed' END,
        CASE WHEN NEW.event_type = 'group_upgraded' THEN 'Nhóm đã nâng cấp' ELSE 'Nhóm đã gia hạn' END,
        CASE WHEN NEW.event_type = 'group_upgraded'
          THEN format('Nhóm %s đã được nâng cấp lên PLUS.', v_g.name)
          ELSE format('Gói của nhóm %s đã được gia hạn.', v_g.name) END,
        v_meta, v_key);
    END LOOP;
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.fn_v2_trg_group_event_notify() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_v2_group_event_notify ON public.subscription_group_events;
CREATE TRIGGER trg_v2_group_event_notify
  AFTER INSERT ON public.subscription_group_events
  FOR EACH ROW EXECUTE FUNCTION public.fn_v2_trg_group_event_notify();

-- ==============================================================================
-- 5. HẾT HẠN LỜI MỜI THEO GIỜ MÁY CHỦ (gọi từ mọi RPC thay đổi; không cần cron)
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.fn_v2_expire_group_invitations(p_group_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  r record;
  n integer := 0;
BEGIN
  FOR r IN
    UPDATE public.subscription_group_invitations
    SET status = 'expired'
    WHERE group_id = p_group_id AND status IN ('pending', 'requested') AND expires_at <= timezone('utc'::text, now())
    RETURNING id, requested_by
  LOOP
    PERFORM public.fn_v2_log_group_event(p_group_id, 'invitation_expired', 'system', NULL, r.requested_by, r.id, '{}'::jsonb);
    n := n + 1;
  END LOOP;
  RETURN n;
END;
$$;
REVOKE ALL ON FUNCTION public.fn_v2_expire_group_invitations(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_v2_expire_group_invitations(uuid) TO service_role;

-- ==============================================================================
-- 6. LÕI THÊM THÀNH VIÊN (người gọi PHẢI đã khóa hàng nhóm FOR UPDATE)
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.fn_v2_group_join_core(
  p_group_id uuid, p_user_id uuid, p_invitation_id uuid, p_actor_type text, p_actor_user_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := timezone('utc'::text, now());
  v_g public.subscription_groups%ROWTYPE;
  v_policy jsonb := public.fn_v2_group_policy();
  v_existing public.subscription_group_members%ROWTYPE;
  v_other_state jsonb;
  v_joins integer;
  v_new_members integer;
  v_last_end timestamptz;
  v_active integer;
  v_member_id uuid;
BEGIN
  SELECT * INTO v_g FROM public.subscription_groups WHERE id = p_group_id;
  IF v_g.owner_user_id = p_user_id THEN
    RAISE EXCEPTION 'CANNOT_JOIN_OWN_GROUP: Bạn là chủ nhóm này.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_existing FROM public.subscription_group_members WHERE user_id = p_user_id AND status = 'active' LIMIT 1;
  IF FOUND THEN
    IF v_existing.group_id = p_group_id THEN
      RETURN jsonb_build_object('ok', true, 'already_member', true, 'group_id', p_group_id, 'membership_id', v_existing.id);
    END IF;
    v_other_state := public.fn_v2_group_state(v_existing.group_id, v_now);
    IF v_existing.role = 'owner' OR COALESCE((v_other_state ->> 'is_active')::boolean, false) THEN
      RAISE EXCEPTION 'ALREADY_IN_OTHER_GROUP: Bạn đang thuộc một nhóm khác. Hãy rời nhóm đó trước.' USING ERRCODE = '23505';
    END IF;
    -- Nhóm cũ đã hết hạn / tạm khóa: kết thúc membership cũ để không thuộc 2 nhóm và không tự kích hoạt lại
    PERFORM 1 FROM public.subscription_groups WHERE id = v_existing.group_id FOR UPDATE;
    UPDATE public.subscription_group_members
    SET status = 'left', ended_at = v_now, ended_reason = 'switched_from_inactive_group', ended_by = p_user_id
    WHERE id = v_existing.id AND status = 'active';
    PERFORM public.fn_v2_log_group_event(v_existing.group_id, 'member_left', 'system', p_user_id, p_user_id, NULL,
      jsonb_build_object('reason', 'switched_from_inactive_group'));
  END IF;

  SELECT count(*)::integer INTO v_joins FROM public.subscription_group_members
  WHERE user_id = p_user_id AND role = 'member' AND joined_at > v_now - interval '30 days';
  IF v_joins >= COALESCE((v_policy ->> 'max_group_joins_per_user_per_30_days')::integer, 2) THEN
    RAISE EXCEPTION 'JOIN_LIMIT_REACHED: Tài khoản đã tham gia nhóm quá số lần cho phép trong 30 ngày.' USING ERRCODE = '54000';
  END IF;

  SELECT max(ended_at) INTO v_last_end FROM public.subscription_group_members
  WHERE user_id = p_user_id AND group_id = p_group_id AND status IN ('removed', 'left');
  IF v_last_end IS NOT NULL
     AND v_last_end > v_now - make_interval(hours => COALESCE((v_policy ->> 'rejoin_cooldown_hours')::integer, 24)) THEN
    RAISE EXCEPTION 'REJOIN_COOLDOWN: Vui lòng thử lại sau.' USING ERRCODE = '54000';
  END IF;

  SELECT count(*)::integer INTO v_new_members FROM public.subscription_group_members
  WHERE group_id = p_group_id AND role = 'member' AND joined_at > v_now - interval '30 days';
  IF v_new_members >= COALESCE((v_policy ->> 'max_new_members_per_group_per_30_days')::integer, 4) THEN
    RAISE EXCEPTION 'GROUP_CHURN_LIMIT: Nhóm đã thay đổi thành viên quá số lần cho phép trong 30 ngày.' USING ERRCODE = '54000';
  END IF;

  SELECT count(*)::integer INTO v_active FROM public.subscription_group_members WHERE group_id = p_group_id AND status = 'active';
  IF v_active >= v_g.seat_limit THEN
    RAISE EXCEPTION 'GROUP_FULL: Nhóm đã đủ % tài khoản.', v_g.seat_limit USING ERRCODE = '54000';
  END IF;

  INSERT INTO public.subscription_group_members (group_id, user_id, role, status, invitation_id, joined_at)
  VALUES (p_group_id, p_user_id, 'member', 'active', p_invitation_id, v_now)
  RETURNING id INTO v_member_id;

  PERFORM public.fn_v2_log_group_event(p_group_id, 'member_joined', p_actor_type, p_actor_user_id, p_user_id, p_invitation_id,
    jsonb_build_object('seats_used', v_active + 1, 'seat_limit', v_g.seat_limit));

  RETURN jsonb_build_object('ok', true, 'already_member', false, 'group_id', p_group_id, 'membership_id', v_member_id);
END;
$$;
REVOKE ALL ON FUNCTION public.fn_v2_group_join_core(uuid, uuid, uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_v2_group_join_core(uuid, uuid, uuid, text, uuid) TO service_role;

-- ==============================================================================
-- 7. CHẤP NHẬN LỜI MỜI (lõi dùng chung cho liên kết và lời mời trong ứng dụng)
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.fn_v2_accept_invitation_core(p_invitation_id uuid, p_uid uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := timezone('utc'::text, now());
  v_policy jsonb := public.fn_v2_group_policy();
  v_peek public.subscription_group_invitations%ROWTYPE;
  v_inv public.subscription_group_invitations%ROWTYPE;
  v_g public.subscription_groups%ROWTYPE;
  v_state jsonb;
  v_user record;
  v_existing public.subscription_group_members%ROWTYPE;
  v_active integer;
  v_reserved integer;
  v_res jsonb;
BEGIN
  SELECT * INTO v_peek FROM public.subscription_group_invitations WHERE id = p_invitation_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'INVITE_NOT_FOUND: Lời mời không hợp lệ.' USING ERRCODE = 'P0002'; END IF;

  -- Khóa nhóm trước rồi lời mời (cùng thứ tự với mọi RPC khác -> 2 người cùng nhận chỗ cuối được xét lần lượt)
  SELECT * INTO v_g FROM public.subscription_groups WHERE id = v_peek.group_id FOR UPDATE;
  SELECT * INTO v_inv FROM public.subscription_group_invitations WHERE id = v_peek.id FOR UPDATE;

  IF v_inv.status = 'accepted' THEN
    IF v_inv.accepted_by = p_uid AND EXISTS (
      SELECT 1 FROM public.subscription_group_members WHERE group_id = v_g.id AND user_id = p_uid AND status = 'active') THEN
      RETURN jsonb_build_object('ok', true, 'status', 'joined', 'already_member', true, 'group_id', v_g.id);
    END IF;
    RAISE EXCEPTION 'INVITE_ALREADY_USED: Lời mời đã được sử dụng.' USING ERRCODE = '23505';
  END IF;
  IF v_inv.status = 'requested' THEN
    IF v_inv.requested_by = p_uid THEN
      RETURN jsonb_build_object('ok', true, 'status', 'requested', 'group_id', v_g.id);
    END IF;
    RAISE EXCEPTION 'INVITE_ALREADY_USED: Lời mời đã được sử dụng.' USING ERRCODE = '23505';
  END IF;
  IF v_inv.status = 'revoked' THEN RAISE EXCEPTION 'INVITE_REVOKED: Lời mời đã bị hủy.' USING ERRCODE = '42501'; END IF;
  IF v_inv.status = 'declined' THEN RAISE EXCEPTION 'INVITE_DECLINED: Lời mời đã bị từ chối.' USING ERRCODE = '42501'; END IF;
  IF v_inv.status = 'expired' OR v_inv.expires_at <= v_now THEN
    PERFORM public.fn_v2_expire_group_invitations(v_g.id);
    RAISE EXCEPTION 'INVITE_EXPIRED: Lời mời đã hết hạn.' USING ERRCODE = '42501';
  END IF;

  v_state := public.fn_v2_group_state(v_g.id, v_now);
  IF NOT COALESCE((v_state ->> 'is_active')::boolean, false) THEN
    RAISE EXCEPTION 'GROUP_NOT_ACTIVE: Gói nhóm đã hết hạn hoặc đang tạm khóa.' USING ERRCODE = '42501';
  END IF;
  IF v_g.owner_user_id = p_uid THEN
    RAISE EXCEPTION 'CANNOT_JOIN_OWN_GROUP: Bạn là chủ nhóm này.' USING ERRCODE = '22023';
  END IF;

  SELECT lower(email) AS email, email_confirmed_at INTO v_user FROM auth.users WHERE id = p_uid;
  IF COALESCE((v_policy ->> 'require_verified_email')::boolean, true) AND v_user.email_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'EMAIL_NOT_VERIFIED: Vui lòng xác minh email trước khi tham gia nhóm.' USING ERRCODE = '42501';
  END IF;
  IF v_inv.invited_email IS NOT NULL AND v_inv.invited_email IS DISTINCT FROM v_user.email THEN
    RAISE EXCEPTION 'INVITE_EMAIL_MISMATCH: Lời mời dành cho tài khoản khác.' USING ERRCODE = '42501';
  END IF;

  -- Liên kết mở: chỉ tạo yêu cầu, chủ nhóm duyệt mới cấp chỗ
  IF v_inv.invited_email IS NULL AND COALESCE((v_policy ->> 'open_link_requires_approval')::boolean, true) THEN
    SELECT * INTO v_existing FROM public.subscription_group_members WHERE user_id = p_uid AND status = 'active' LIMIT 1;
    IF FOUND THEN
      IF v_existing.group_id = v_g.id THEN
        RETURN jsonb_build_object('ok', true, 'status', 'joined', 'already_member', true, 'group_id', v_g.id);
      END IF;
      IF v_existing.role = 'owner'
         OR COALESCE((public.fn_v2_group_state(v_existing.group_id, v_now) ->> 'is_active')::boolean, false) THEN
        RAISE EXCEPTION 'ALREADY_IN_OTHER_GROUP: Bạn đang thuộc một nhóm khác. Hãy rời nhóm đó trước.' USING ERRCODE = '23505';
      END IF;
    END IF;
    IF EXISTS (SELECT 1 FROM public.subscription_group_invitations
               WHERE group_id = v_g.id AND status = 'requested' AND requested_by = p_uid AND expires_at > v_now) THEN
      RAISE EXCEPTION 'JOIN_ALREADY_REQUESTED: Bạn đã gửi yêu cầu tham gia nhóm này.' USING ERRCODE = '23505';
    END IF;
    SELECT count(*)::integer INTO v_active FROM public.subscription_group_members WHERE group_id = v_g.id AND status = 'active';
    IF v_active >= v_g.seat_limit THEN
      RAISE EXCEPTION 'GROUP_FULL: Nhóm đã đủ % tài khoản.', v_g.seat_limit USING ERRCODE = '54000';
    END IF;
    UPDATE public.subscription_group_invitations
    SET status = 'requested', requested_by = p_uid, requested_at = v_now,
        expires_at = GREATEST(expires_at, v_now + interval '72 hours')
    WHERE id = v_inv.id;
    PERFORM public.fn_v2_log_group_event(v_g.id, 'join_requested', 'member', p_uid, p_uid, v_inv.id, '{}'::jsonb);
    RETURN jsonb_build_object('ok', true, 'status', 'requested', 'group_id', v_g.id);
  END IF;

  -- Lời mời gắn email (hoặc Admin tắt yêu cầu duyệt): tham gia ngay
  v_res := public.fn_v2_group_join_core(v_g.id, p_uid, v_inv.id, 'member', p_uid);
  IF NOT COALESCE((v_res ->> 'already_member')::boolean, false) THEN
    UPDATE public.subscription_group_invitations SET status = 'accepted', accepted_by = p_uid, accepted_at = v_now WHERE id = v_inv.id;
    PERFORM public.fn_v2_log_group_event(v_g.id, 'invitation_accepted', 'member', p_uid, p_uid, v_inv.id, '{}'::jsonb);
  END IF;
  RETURN v_res || jsonb_build_object('status', 'joined');
END;
$$;
REVOKE ALL ON FUNCTION public.fn_v2_accept_invitation_core(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_v2_accept_invitation_core(uuid, uuid) TO service_role;

-- 7a. Chấp nhận bằng liên kết (token)
CREATE OR REPLACE FUNCTION public.accept_group_invitation(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_id uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000'; END IF;
  IF p_token IS NULL OR btrim(p_token) !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'INVITE_NOT_FOUND: Lời mời không hợp lệ.' USING ERRCODE = 'P0002';
  END IF;
  SELECT id INTO v_id FROM public.subscription_group_invitations WHERE token_hash = public.fn_v2_hash_invite_token(p_token);
  IF v_id IS NULL THEN RAISE EXCEPTION 'INVITE_NOT_FOUND: Lời mời không hợp lệ.' USING ERRCODE = 'P0002'; END IF;
  RETURN public.fn_v2_accept_invitation_core(v_id, v_uid);
END;
$$;
REVOKE ALL ON FUNCTION public.accept_group_invitation(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_group_invitation(text) TO authenticated;

-- 7b. Chấp nhận lời mời gắn email ngay trong ứng dụng (không cần token).
--     Lời mời không thuộc email của mình -> INVITE_NOT_FOUND (không cho dò).
CREATE OR REPLACE FUNCTION public.accept_group_invitation_by_id(p_invitation_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000'; END IF;
  SELECT lower(email) INTO v_email FROM auth.users WHERE id = v_uid;
  IF NOT EXISTS (SELECT 1 FROM public.subscription_group_invitations
                 WHERE id = p_invitation_id AND invited_email IS NOT NULL AND invited_email = v_email) THEN
    RAISE EXCEPTION 'INVITE_NOT_FOUND: Lời mời không hợp lệ.' USING ERRCODE = 'P0002';
  END IF;
  RETURN public.fn_v2_accept_invitation_core(p_invitation_id, v_uid);
END;
$$;
REVOKE ALL ON FUNCTION public.accept_group_invitation_by_id(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_group_invitation_by_id(uuid) TO authenticated;

-- 7c. Từ chối lời mời gắn email trong ứng dụng
CREATE OR REPLACE FUNCTION public.decline_group_invitation_by_id(p_invitation_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text;
  v_inv public.subscription_group_invitations%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000'; END IF;
  SELECT lower(email) INTO v_email FROM auth.users WHERE id = v_uid;
  SELECT * INTO v_inv FROM public.subscription_group_invitations
  WHERE id = p_invitation_id AND invited_email IS NOT NULL AND invited_email = v_email FOR UPDATE;
  IF NOT FOUND OR v_inv.status <> 'pending' THEN
    RETURN jsonb_build_object('ok', true, 'status', 'ignored');
  END IF;
  UPDATE public.subscription_group_invitations SET status = 'declined', declined_at = timezone('utc'::text, now()) WHERE id = v_inv.id;
  PERFORM public.fn_v2_log_group_event(v_inv.group_id, 'invitation_declined', 'member', v_uid, v_uid, v_inv.id, '{}'::jsonb);
  RETURN jsonb_build_object('ok', true, 'status', 'declined');
END;
$$;
REVOKE ALL ON FUNCTION public.decline_group_invitation_by_id(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decline_group_invitation_by_id(uuid) TO authenticated;

-- 7d. Xem trước lời mời bằng liên kết (không trả email của bất kỳ ai)
CREATE OR REPLACE FUNCTION public.preview_group_invitation(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_now timestamptz := timezone('utc'::text, now());
  v_policy jsonb := public.fn_v2_group_policy();
  v_inv public.subscription_group_invitations%ROWTYPE;
  v_g public.subscription_groups%ROWTYPE;
  v_state jsonb;
  v_active integer;
  v_user record;
  v_code text := 'OK';
  v_mem public.subscription_group_members%ROWTYPE;
  v_mem_active boolean := false;
  v_requires_approval boolean;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000'; END IF;
  IF p_token IS NULL OR btrim(p_token) !~ '^[0-9a-f]{64}$' THEN
    RETURN jsonb_build_object('valid', false, 'code', 'INVITE_NOT_FOUND');
  END IF;
  SELECT * INTO v_inv FROM public.subscription_group_invitations WHERE token_hash = public.fn_v2_hash_invite_token(p_token);
  IF NOT FOUND THEN RETURN jsonb_build_object('valid', false, 'code', 'INVITE_NOT_FOUND'); END IF;

  SELECT * INTO v_g FROM public.subscription_groups WHERE id = v_inv.group_id;
  v_state := public.fn_v2_group_state(v_g.id, v_now);
  SELECT count(*)::integer INTO v_active FROM public.subscription_group_members WHERE group_id = v_g.id AND status = 'active';
  SELECT lower(email) AS email, email_confirmed_at INTO v_user FROM auth.users WHERE id = v_uid;
  SELECT * INTO v_mem FROM public.subscription_group_members WHERE user_id = v_uid AND status = 'active' LIMIT 1;
  IF FOUND AND v_mem.group_id <> v_g.id THEN
    v_mem_active := v_mem.role = 'owner' OR COALESCE((public.fn_v2_group_state(v_mem.group_id, v_now) ->> 'is_active')::boolean, false);
  END IF;
  v_requires_approval := v_inv.invited_email IS NULL AND COALESCE((v_policy ->> 'open_link_requires_approval')::boolean, true);

  IF v_inv.status = 'accepted' THEN
    v_code := CASE WHEN v_inv.accepted_by = v_uid THEN 'ALREADY_MEMBER' ELSE 'INVITE_ALREADY_USED' END;
  ELSIF v_inv.status = 'requested' THEN
    v_code := CASE WHEN v_inv.requested_by = v_uid THEN 'JOIN_ALREADY_REQUESTED' ELSE 'INVITE_ALREADY_USED' END;
  ELSIF v_inv.status = 'revoked' THEN v_code := 'INVITE_REVOKED';
  ELSIF v_inv.status = 'declined' THEN v_code := 'INVITE_DECLINED';
  ELSIF v_inv.status = 'expired' OR v_inv.expires_at <= v_now THEN v_code := 'INVITE_EXPIRED';
  ELSIF NOT COALESCE((v_state ->> 'is_active')::boolean, false) THEN v_code := 'GROUP_NOT_ACTIVE';
  ELSIF v_g.owner_user_id = v_uid THEN v_code := 'CANNOT_JOIN_OWN_GROUP';
  ELSIF v_mem.group_id = v_g.id THEN v_code := 'ALREADY_MEMBER';
  ELSIF v_mem_active THEN v_code := 'ALREADY_IN_OTHER_GROUP';
  ELSIF v_inv.invited_email IS NOT NULL AND v_inv.invited_email IS DISTINCT FROM v_user.email THEN v_code := 'INVITE_EMAIL_MISMATCH';
  ELSIF COALESCE((v_policy ->> 'require_verified_email')::boolean, true) AND v_user.email_confirmed_at IS NULL THEN v_code := 'EMAIL_NOT_VERIFIED';
  ELSIF v_active >= v_g.seat_limit THEN v_code := 'GROUP_FULL';
  END IF;

  RETURN jsonb_build_object(
    'valid', v_code = 'OK',
    'code', v_code,
    'group_name', v_g.name,
    'owner_name', public.fn_v2_display_name(v_g.owner_user_id),
    'plan_code', v_state ->> 'plan_code',
    'plan_name', v_state ->> 'plan_name',
    'expires_at', v_state ->> 'expires_at',
    'seats_used', v_active,
    'seat_limit', v_g.seat_limit,
    'invite_expires_at', v_inv.expires_at,
    'email_restricted', v_inv.invited_email IS NOT NULL,
    'requires_approval', v_requires_approval,
    'leaves_inactive_group', v_mem.id IS NOT NULL AND v_mem.group_id <> v_g.id AND NOT v_mem_active,
    'has_personal_paid_plan', EXISTS (
      SELECT 1 FROM public.user_subscriptions s
      WHERE s.user_id = v_uid AND s.status IN ('active', 'grace_period') AND s.source = 'payment'
        AND COALESCE(s.subscription_scope, 'personal') = 'personal'
        AND (s.expires_at IS NULL OR s.expires_at > v_now)
    )
  );
END;
$$;
REVOKE ALL ON FUNCTION public.preview_group_invitation(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.preview_group_invitation(text) TO authenticated;

-- ==============================================================================
-- 8. CHỦ NHÓM: TẠO / PHÁT HÀNH LẠI / HỦY LỜI MỜI, DUYỆT YÊU CẦU, XÓA THÀNH VIÊN
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.create_group_invitation(p_email text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_now timestamptz := timezone('utc'::text, now());
  v_g public.subscription_groups%ROWTYPE;
  v_state jsonb;
  v_policy jsonb := public.fn_v2_group_policy();
  v_email text := NULLIF(lower(btrim(COALESCE(p_email, ''))), '');
  v_owner_email text;
  v_active integer;
  v_reserved integer;
  v_today_count integer;
  v_token text;
  v_inv_id uuid;
  v_expires timestamptz;
  v_invitee uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000'; END IF;

  SELECT * INTO v_g FROM public.subscription_groups WHERE owner_user_id = v_uid AND status <> 'archived' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'GROUP_OWNER_REQUIRED: Chỉ chủ nhóm được mời thành viên.' USING ERRCODE = '42501'; END IF;

  v_state := public.fn_v2_group_state(v_g.id, v_now);
  IF NOT COALESCE((v_state ->> 'is_active')::boolean, false) THEN
    RAISE EXCEPTION 'GROUP_NOT_ACTIVE: Gói nhóm đã hết hạn hoặc đang tạm khóa.' USING ERRCODE = '42501';
  END IF;

  IF v_email IS NOT NULL THEN
    IF v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' OR char_length(v_email) > 254 THEN
      RAISE EXCEPTION 'INVALID_EMAIL: Email không hợp lệ.' USING ERRCODE = '22023';
    END IF;
    SELECT lower(email) INTO v_owner_email FROM auth.users WHERE id = v_uid;
    IF v_owner_email = v_email THEN
      RAISE EXCEPTION 'CANNOT_INVITE_SELF: Không thể mời chính mình.' USING ERRCODE = '22023';
    END IF;
  END IF;

  PERFORM public.fn_v2_expire_group_invitations(v_g.id);

  IF v_email IS NOT NULL THEN
    -- Chủ nhóm đã thấy email thành viên của mình -> báo trùng không làm lộ thông tin tài khoản bên ngoài
    IF EXISTS (SELECT 1 FROM public.subscription_group_members m JOIN auth.users au ON au.id = m.user_id
               WHERE m.group_id = v_g.id AND m.status = 'active' AND lower(au.email) = v_email) THEN
      RAISE EXCEPTION 'ALREADY_MEMBER: Email này đã là thành viên nhóm.' USING ERRCODE = '23505';
    END IF;
    IF EXISTS (SELECT 1 FROM public.subscription_group_invitations
               WHERE group_id = v_g.id AND status = 'pending' AND invited_email = v_email) THEN
      RAISE EXCEPTION 'DUPLICATE_INVITE: Email này đã có lời mời đang chờ. Hãy dùng "Tạo lại liên kết".' USING ERRCODE = '23505';
    END IF;
  END IF;

  SELECT count(*)::integer INTO v_active FROM public.subscription_group_members WHERE group_id = v_g.id AND status = 'active';
  SELECT count(*)::integer INTO v_reserved FROM public.subscription_group_invitations
  WHERE group_id = v_g.id AND status IN ('pending', 'requested');

  IF v_active >= v_g.seat_limit THEN
    RAISE EXCEPTION 'GROUP_FULL: Nhóm đã đủ % tài khoản.', v_g.seat_limit USING ERRCODE = '54000';
  END IF;
  IF v_reserved >= (v_g.seat_limit - v_active) THEN
    RAISE EXCEPTION 'PENDING_INVITES_FILL_SEATS: Các chỗ trống đã có lời mời đang chờ. Hãy hủy lời mời cũ trước.' USING ERRCODE = '54000';
  END IF;

  SELECT count(*)::integer INTO v_today_count FROM public.subscription_group_invitations
  WHERE group_id = v_g.id AND created_at > v_now - interval '24 hours';
  IF v_today_count >= COALESCE((v_policy ->> 'max_invitations_per_day')::integer, 10) THEN
    RAISE EXCEPTION 'RATE_LIMITED: Đã tạo quá nhiều lời mời trong 24 giờ.' USING ERRCODE = '54000';
  END IF;

  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  v_expires := v_now + make_interval(hours => GREATEST(1, LEAST(720, COALESCE((v_policy ->> 'invite_ttl_hours')::integer, 168))));

  INSERT INTO public.subscription_group_invitations (group_id, token_hash, invited_email, status, created_by, expires_at, created_at)
  VALUES (v_g.id, public.fn_v2_hash_invite_token(v_token), v_email, 'pending', v_uid, v_expires, v_now)
  RETURNING id INTO v_inv_id;

  PERFORM public.fn_v2_log_group_event(v_g.id, 'invitation_created', 'owner', v_uid, NULL, v_inv_id,
    jsonb_build_object('email_restricted', v_email IS NOT NULL, 'expires_at', v_expires));

  -- Thông báo trong ứng dụng nếu email thuộc tài khoản đã xác minh. Kết quả trả về GIỐNG NHAU
  -- dù email đã đăng ký hay chưa (không cho dò tài khoản).
  IF v_email IS NOT NULL THEN
    SELECT id INTO v_invitee FROM auth.users WHERE lower(email) = v_email AND email_confirmed_at IS NOT NULL LIMIT 1;
    IF v_invitee IS NOT NULL THEN
      PERFORM public.fn_v2_notify(v_invitee, 'group_invite_received', 'Lời mời tham gia nhóm',
        format('%s mời bạn tham gia nhóm %s. Vào Nhóm của tôi để xem.', public.fn_v2_display_name(v_uid), v_g.name),
        jsonb_build_object('group_id', v_g.id, 'invitation_id', v_inv_id), 'inv:' || v_inv_id::text || ':0');
    END IF;
  END IF;

  RETURN jsonb_build_object('ok', true, 'invitation_id', v_inv_id, 'token', v_token, 'expires_at', v_expires,
    'invited_email', v_email, 'email_sent', false);
END;
$$;
REVOKE ALL ON FUNCTION public.create_group_invitation(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_group_invitation(text) TO authenticated;

-- 8b. Phát hành lại liên kết (token cũ mất hiệu lực ngay; giới hạn số lần / ngày)
CREATE OR REPLACE FUNCTION public.reissue_group_invitation(p_invitation_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_now timestamptz := timezone('utc'::text, now());
  v_policy jsonb := public.fn_v2_group_policy();
  v_g public.subscription_groups%ROWTYPE;
  v_inv public.subscription_group_invitations%ROWTYPE;
  v_count integer;
  v_token text;
  v_expires timestamptz;
  v_invitee uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000'; END IF;
  SELECT * INTO v_g FROM public.subscription_groups WHERE owner_user_id = v_uid AND status <> 'archived' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'GROUP_OWNER_REQUIRED' USING ERRCODE = '42501'; END IF;
  IF NOT COALESCE((public.fn_v2_group_state(v_g.id, v_now) ->> 'is_active')::boolean, false) THEN
    RAISE EXCEPTION 'GROUP_NOT_ACTIVE: Gói nhóm đã hết hạn hoặc đang tạm khóa.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.fn_v2_expire_group_invitations(v_g.id);

  SELECT * INTO v_inv FROM public.subscription_group_invitations WHERE id = p_invitation_id AND group_id = v_g.id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'INVITE_NOT_FOUND: Không tìm thấy lời mời.' USING ERRCODE = 'P0002'; END IF;
  IF v_inv.status <> 'pending' THEN
    RAISE EXCEPTION 'INVITE_NOT_PENDING: Lời mời không còn ở trạng thái chờ. Hãy tạo lời mời mới.' USING ERRCODE = '22023';
  END IF;

  SELECT count(*)::integer INTO v_count FROM public.subscription_group_events
  WHERE group_id = v_g.id AND event_type = 'invitation_reissued' AND created_at > v_now - interval '24 hours';
  IF v_count >= COALESCE((v_policy ->> 'max_reissues_per_day')::integer, 3) THEN
    RAISE EXCEPTION 'RATE_LIMITED: Đã tạo lại liên kết quá số lần cho phép trong 24 giờ.' USING ERRCODE = '54000';
  END IF;

  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  v_expires := v_now + make_interval(hours => GREATEST(1, LEAST(720, COALESCE((v_policy ->> 'invite_ttl_hours')::integer, 168))));
  UPDATE public.subscription_group_invitations
  SET token_hash = public.fn_v2_hash_invite_token(v_token), expires_at = v_expires,
      reissue_count = reissue_count + 1, last_reissued_at = v_now
  WHERE id = v_inv.id;
  PERFORM public.fn_v2_log_group_event(v_g.id, 'invitation_reissued', 'owner', v_uid, NULL, v_inv.id,
    jsonb_build_object('expires_at', v_expires));

  IF v_inv.invited_email IS NOT NULL THEN
    SELECT id INTO v_invitee FROM auth.users WHERE lower(email) = v_inv.invited_email AND email_confirmed_at IS NOT NULL LIMIT 1;
    IF v_invitee IS NOT NULL THEN
      PERFORM public.fn_v2_notify(v_invitee, 'group_invite_received', 'Nhắc lời mời tham gia nhóm',
        format('%s nhắc bạn tham gia nhóm %s.', public.fn_v2_display_name(v_uid), v_g.name),
        jsonb_build_object('group_id', v_g.id, 'invitation_id', v_inv.id),
        'inv:' || v_inv.id::text || ':' || (v_inv.reissue_count + 1)::text);
    END IF;
  END IF;

  RETURN jsonb_build_object('ok', true, 'invitation_id', v_inv.id, 'token', v_token, 'expires_at', v_expires,
    'invited_email', v_inv.invited_email, 'email_sent', false);
END;
$$;
REVOKE ALL ON FUNCTION public.reissue_group_invitation(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reissue_group_invitation(uuid) TO authenticated;

-- 8c. Hủy lời mời / yêu cầu đang chờ (giải phóng chỗ)
CREATE OR REPLACE FUNCTION public.revoke_group_invitation(p_invitation_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_g public.subscription_groups%ROWTYPE;
  v_inv public.subscription_group_invitations%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000'; END IF;
  SELECT * INTO v_g FROM public.subscription_groups WHERE owner_user_id = v_uid AND status <> 'archived' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'GROUP_OWNER_REQUIRED' USING ERRCODE = '42501'; END IF;

  SELECT * INTO v_inv FROM public.subscription_group_invitations WHERE id = p_invitation_id AND group_id = v_g.id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'INVITE_NOT_FOUND: Không tìm thấy lời mời.' USING ERRCODE = 'P0002'; END IF;
  IF v_inv.status NOT IN ('pending', 'requested') THEN
    RETURN jsonb_build_object('ok', true, 'status', v_inv.status);
  END IF;

  UPDATE public.subscription_group_invitations SET status = 'revoked', revoked_at = timezone('utc'::text, now()) WHERE id = v_inv.id;
  PERFORM public.fn_v2_log_group_event(v_g.id, 'invitation_revoked', 'owner', v_uid, v_inv.requested_by, v_inv.id, '{}'::jsonb);
  RETURN jsonb_build_object('ok', true, 'status', 'revoked');
END;
$$;
REVOKE ALL ON FUNCTION public.revoke_group_invitation(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_group_invitation(uuid) TO authenticated;

-- 8d. Duyệt / từ chối yêu cầu tham gia qua liên kết mở
CREATE OR REPLACE FUNCTION public.respond_group_join_request(p_invitation_id uuid, p_approve boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_now timestamptz := timezone('utc'::text, now());
  v_policy jsonb := public.fn_v2_group_policy();
  v_g public.subscription_groups%ROWTYPE;
  v_inv public.subscription_group_invitations%ROWTYPE;
  v_res jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000'; END IF;
  SELECT * INTO v_g FROM public.subscription_groups WHERE owner_user_id = v_uid AND status <> 'archived' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'GROUP_OWNER_REQUIRED: Chỉ chủ nhóm được duyệt yêu cầu.' USING ERRCODE = '42501'; END IF;

  SELECT * INTO v_inv FROM public.subscription_group_invitations WHERE id = p_invitation_id AND group_id = v_g.id FOR UPDATE;
  IF NOT FOUND OR v_inv.status <> 'requested' THEN
    RAISE EXCEPTION 'REQUEST_NOT_FOUND: Không tìm thấy yêu cầu đang chờ.' USING ERRCODE = 'P0002';
  END IF;
  IF v_inv.expires_at <= v_now THEN
    PERFORM public.fn_v2_expire_group_invitations(v_g.id);
    RAISE EXCEPTION 'INVITE_EXPIRED: Yêu cầu đã hết hạn.' USING ERRCODE = '42501';
  END IF;

  IF NOT COALESCE(p_approve, false) THEN
    UPDATE public.subscription_group_invitations SET status = 'declined', declined_at = v_now WHERE id = v_inv.id;
    PERFORM public.fn_v2_log_group_event(v_g.id, 'join_rejected', 'owner', v_uid, v_inv.requested_by, v_inv.id, '{}'::jsonb);
    RETURN jsonb_build_object('ok', true, 'status', 'rejected');
  END IF;

  IF NOT COALESCE((public.fn_v2_group_state(v_g.id, v_now) ->> 'is_active')::boolean, false) THEN
    RAISE EXCEPTION 'GROUP_NOT_ACTIVE: Gói nhóm đã hết hạn hoặc đang tạm khóa.' USING ERRCODE = '42501';
  END IF;
  IF COALESCE((v_policy ->> 'require_verified_email')::boolean, true)
     AND (SELECT email_confirmed_at FROM auth.users WHERE id = v_inv.requested_by) IS NULL THEN
    RAISE EXCEPTION 'EMAIL_NOT_VERIFIED: Tài khoản này chưa xác minh email.' USING ERRCODE = '42501';
  END IF;

  v_res := public.fn_v2_group_join_core(v_g.id, v_inv.requested_by, v_inv.id, 'owner', v_uid);
  UPDATE public.subscription_group_invitations
  SET status = 'accepted', accepted_by = v_inv.requested_by, accepted_at = v_now
  WHERE id = v_inv.id;
  PERFORM public.fn_v2_log_group_event(v_g.id, 'join_approved', 'owner', v_uid, v_inv.requested_by, v_inv.id, '{}'::jsonb);
  RETURN v_res || jsonb_build_object('status', 'approved');
END;
$$;
REVOKE ALL ON FUNCTION public.respond_group_join_request(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.respond_group_join_request(uuid, boolean) TO authenticated;

-- 8e. Xóa thành viên (giới hạn chỉ tính thao tác của chủ nhóm, thao tác Admin không trừ hạn mức của chủ nhóm)
CREATE OR REPLACE FUNCTION public.remove_group_member(p_member_user_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_now timestamptz := timezone('utc'::text, now());
  v_g public.subscription_groups%ROWTYPE;
  v_m public.subscription_group_members%ROWTYPE;
  v_policy jsonb := public.fn_v2_group_policy();
  v_removals integer;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000'; END IF;
  SELECT * INTO v_g FROM public.subscription_groups WHERE owner_user_id = v_uid AND status <> 'archived' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'GROUP_OWNER_REQUIRED: Chỉ chủ nhóm được xóa thành viên.' USING ERRCODE = '42501'; END IF;

  SELECT * INTO v_m FROM public.subscription_group_members
  WHERE group_id = v_g.id AND user_id = p_member_user_id AND status = 'active' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'MEMBER_NOT_FOUND: Không tìm thấy thành viên.' USING ERRCODE = 'P0002'; END IF;
  IF v_m.role = 'owner' THEN RAISE EXCEPTION 'CANNOT_REMOVE_OWNER: Không thể xóa chủ nhóm.' USING ERRCODE = '22023'; END IF;

  SELECT count(*)::integer INTO v_removals FROM public.subscription_group_events
  WHERE group_id = v_g.id AND event_type = 'member_removed' AND actor_type = 'owner' AND created_at > v_now - interval '30 days';
  IF v_removals >= COALESCE((v_policy ->> 'max_member_removals_per_30_days')::integer, 3) THEN
    RAISE EXCEPTION 'REMOVAL_LIMIT_REACHED: Nhóm đã xóa thành viên quá số lần cho phép trong 30 ngày.' USING ERRCODE = '54000';
  END IF;

  UPDATE public.subscription_group_members
  SET status = 'removed', ended_at = v_now, ended_reason = 'removed_by_owner', ended_by = v_uid
  WHERE id = v_m.id;
  PERFORM public.fn_v2_log_group_event(v_g.id, 'member_removed', 'owner', v_uid, p_member_user_id, NULL, '{}'::jsonb);
  RETURN jsonb_build_object('ok', true);
END;
$$;
REVOKE ALL ON FUNCTION public.remove_group_member(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.remove_group_member(uuid) TO authenticated;

-- ==============================================================================
-- 9. XEM NHÓM CỦA TÔI (thêm trạng thái lời mời, yêu cầu tham gia, lịch sử, chính sách)
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.get_my_group()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_now timestamptz := timezone('utc'::text, now());
  v_today date := (timezone('Asia/Ho_Chi_Minh'::text, v_now))::date;
  v_month text := to_char(timezone('Asia/Ho_Chi_Minh'::text, v_now), 'YYYY-MM');
  v_policy jsonb := public.fn_v2_group_policy();
  v_mem public.subscription_group_members%ROWTYPE;
  v_g public.subscription_groups%ROWTYPE;
  v_state jsonb;
  v_is_owner boolean;
  v_members jsonb;
  v_invites jsonb := '[]'::jsonb;
  v_history jsonb := '[]'::jsonb;
  v_active_count integer;
  v_reserved integer;
  v_g_daily integer;
  v_g_monthly integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_mem FROM public.subscription_group_members WHERE user_id = v_uid AND status = 'active' LIMIT 1;
  IF NOT FOUND THEN
    SELECT * INTO v_g FROM public.subscription_groups WHERE owner_user_id = v_uid AND status <> 'archived' LIMIT 1;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('has_group', false);
    END IF;
    v_is_owner := true;
  ELSE
    SELECT * INTO v_g FROM public.subscription_groups WHERE id = v_mem.group_id;
    v_is_owner := (v_g.owner_user_id = v_uid);
  END IF;

  v_state := public.fn_v2_group_state(v_g.id, v_now);
  SELECT count(*)::integer INTO v_active_count FROM public.subscription_group_members WHERE group_id = v_g.id AND status = 'active';
  SELECT count(*)::integer INTO v_reserved FROM public.subscription_group_invitations
  WHERE group_id = v_g.id AND status IN ('pending', 'requested') AND expires_at > v_now;

  SELECT COALESCE(SUM(units_consumed), 0)::integer INTO v_g_daily FROM public.ai_usage
  WHERE group_id = v_g.id AND usage_date = v_today AND usage_status IN ('reserved', 'succeeded');
  SELECT COALESCE(SUM(units_consumed), 0)::integer INTO v_g_monthly FROM public.ai_usage
  WHERE group_id = v_g.id AND usage_month = v_month AND usage_status IN ('reserved', 'succeeded');

  SELECT COALESCE(jsonb_agg(x ORDER BY (x ->> 'role') DESC, (x ->> 'joined_at')), '[]'::jsonb) INTO v_members
  FROM (
    SELECT jsonb_build_object(
      'user_id', CASE WHEN v_is_owner OR m.user_id = v_uid THEN m.user_id ELSE NULL END,
      'display_name', public.fn_v2_display_name(m.user_id),
      'email', CASE WHEN v_is_owner THEN au.email::text ELSE NULL END,
      'role', m.role,
      'is_me', m.user_id = v_uid,
      'joined_at', m.joined_at,
      'monthly_used', CASE WHEN v_is_owner OR m.user_id = v_uid THEN (
        SELECT COALESCE(SUM(u.units_consumed), 0)::integer FROM public.ai_usage u
        WHERE u.group_id = v_g.id AND u.user_id = m.user_id AND u.usage_month = v_month
          AND u.usage_status IN ('reserved', 'succeeded')) ELSE NULL END,
      'daily_used', CASE WHEN v_is_owner OR m.user_id = v_uid THEN (
        SELECT COALESCE(SUM(u.units_consumed), 0)::integer FROM public.ai_usage u
        WHERE u.group_id = v_g.id AND u.user_id = m.user_id AND u.usage_date = v_today
          AND u.usage_status IN ('reserved', 'succeeded')) ELSE NULL END
    ) AS x
    FROM public.subscription_group_members m
    LEFT JOIN auth.users au ON au.id = m.user_id
    WHERE m.group_id = v_g.id AND m.status = 'active'
  ) s;

  IF v_is_owner THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id', i.id, 'invited_email', i.invited_email, 'status', i.status,
      'expires_at', i.expires_at, 'created_at', i.created_at,
      'requester_name', CASE WHEN i.status = 'requested' THEN public.fn_v2_display_name(i.requested_by) ELSE NULL END,
      'requested_at', i.requested_at, 'reissue_count', i.reissue_count
    ) ORDER BY i.created_at DESC), '[]'::jsonb) INTO v_invites
    FROM public.subscription_group_invitations i
    WHERE i.group_id = v_g.id AND i.status IN ('pending', 'requested') AND i.expires_at > v_now;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'event_type', e.event_type, 'created_at', e.created_at,
      'target_name', CASE WHEN e.target_user_id IS NULL THEN NULL ELSE public.fn_v2_display_name(e.target_user_id) END
    ) ORDER BY e.created_at DESC), '[]'::jsonb) INTO v_history
    FROM (
      SELECT * FROM public.subscription_group_events
      WHERE group_id = v_g.id AND event_type IN (
        'group_created', 'group_renewed', 'group_upgraded', 'member_joined', 'member_left', 'member_removed',
        'invitation_created', 'invitation_revoked', 'invitation_declined', 'invitation_expired', 'join_requested', 'join_rejected')
      ORDER BY created_at DESC LIMIT 20
    ) e;
  END IF;

  RETURN jsonb_build_object(
    'has_group', true,
    'role', CASE WHEN v_is_owner THEN 'owner' ELSE 'member' END,
    'group_id', v_g.id,
    'name', v_g.name,
    'group_status', v_g.status,
    'plan_code', v_state ->> 'plan_code',
    'plan_name', v_state ->> 'plan_name',
    'subscription_state', v_state ->> 'subscription_state',
    'is_active', (v_state ->> 'is_active')::boolean,
    'billing_cycle', CASE WHEN v_is_owner THEN v_state ->> 'billing_cycle' ELSE NULL END,
    'started_at', v_state ->> 'started_at',
    'expires_at', v_state ->> 'expires_at',
    'seat_limit', v_g.seat_limit,
    'seats_used', v_active_count,
    'seats_reserved', CASE WHEN v_is_owner THEN v_reserved ELSE NULL END,
    'owner_name', public.fn_v2_display_name(v_g.owner_user_id),
    'members', v_members,
    'invitations', v_invites,
    'history', v_history,
    'policy', jsonb_build_object(
      'invite_ttl_hours', (v_policy ->> 'invite_ttl_hours')::integer,
      'open_link_requires_approval', (v_policy ->> 'open_link_requires_approval')::boolean,
      'max_member_removals_per_30_days', (v_policy ->> 'max_member_removals_per_30_days')::integer
    ),
    'quota', jsonb_build_object(
      'group_daily_limit', (v_state -> 'limits' ->> 'group_ai_daily_limit')::integer,
      'group_daily_used', v_g_daily,
      'group_monthly_limit', (v_state -> 'limits' ->> 'group_ai_monthly_limit')::integer,
      'group_monthly_used', v_g_monthly,
      'member_daily_limit', (v_state -> 'limits' ->> 'member_ai_daily_limit')::integer,
      'member_monthly_limit', (v_state -> 'limits' ->> 'member_ai_monthly_limit')::integer,
      'monthly_resets_at', ((date_trunc('month', v_today::timestamp) + interval '1 month') AT TIME ZONE 'Asia/Ho_Chi_Minh'),
      'daily_resets_at', ((v_today + 1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
    )
  );
END;
$$;
REVOKE ALL ON FUNCTION public.get_my_group() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_group() TO authenticated;

-- 9b. Lời mời gửi tới email ĐÃ XÁC MINH của tôi (không trả token, không trả email người khác)
CREATE OR REPLACE FUNCTION public.get_my_group_invitations()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_now timestamptz := timezone('utc'::text, now());
  v_user record;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000'; END IF;
  SELECT lower(email) AS email, email_confirmed_at INTO v_user FROM auth.users WHERE id = v_uid;
  IF v_user.email IS NULL OR v_user.email_confirmed_at IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'id', i.id,
      'group_name', g.name,
      'owner_name', public.fn_v2_display_name(g.owner_user_id),
      'plan_code', st ->> 'plan_code',
      'plan_name', st ->> 'plan_name',
      'expires_at', st ->> 'expires_at',
      'invite_expires_at', i.expires_at,
      'created_at', i.created_at
    ) ORDER BY i.created_at DESC)
    FROM public.subscription_group_invitations i
    JOIN public.subscription_groups g ON g.id = i.group_id
    CROSS JOIN LATERAL (SELECT public.fn_v2_group_state(g.id, v_now) AS st) s
    WHERE i.invited_email = v_user.email AND i.status = 'pending' AND i.expires_at > v_now
      AND g.owner_user_id <> v_uid AND COALESCE((st ->> 'is_active')::boolean, false)
  ), '[]'::jsonb);
END;
$$;
REVOKE ALL ON FUNCTION public.get_my_group_invitations() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_group_invitations() TO authenticated;

-- 9c. Đồng bộ thông báo theo thời gian máy chủ (sắp hết hạn, đã hết hạn, hạn mức) – gọi khi mở ứng dụng
CREATE OR REPLACE FUNCTION public.sync_my_group_notifications()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_now timestamptz := timezone('utc'::text, now());
  v_month text := to_char(timezone('Asia/Ho_Chi_Minh'::text, v_now), 'YYYY-MM');
  v_policy jsonb := public.fn_v2_group_policy();
  v_gid uuid;
  v_g public.subscription_groups%ROWTYPE;
  v_state jsonb;
  v_exp timestamptz;
  v_limit integer;
  v_used integer;
  v_meta jsonb;
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('ok', false); END IF;

  SELECT group_id INTO v_gid FROM public.subscription_group_members WHERE user_id = v_uid AND status = 'active' LIMIT 1;
  IF v_gid IS NULL THEN
    SELECT id INTO v_gid FROM public.subscription_groups WHERE owner_user_id = v_uid AND status <> 'archived' LIMIT 1;
  END IF;
  IF v_gid IS NULL THEN RETURN jsonb_build_object('ok', true); END IF;

  SELECT * INTO v_g FROM public.subscription_groups WHERE id = v_gid;
  IF v_g.owner_user_id = v_uid THEN
    PERFORM public.fn_v2_expire_group_invitations(v_gid);
  END IF;

  v_state := public.fn_v2_group_state(v_gid, v_now);
  v_exp := NULLIF(v_state ->> 'expires_at', '')::timestamptz;
  v_meta := jsonb_build_object('group_id', v_gid);

  IF COALESCE((v_state ->> 'is_active')::boolean, false) THEN
    IF v_exp IS NOT NULL AND v_exp - v_now <= make_interval(days => COALESCE((v_policy ->> 'expiry_warning_days')::integer, 3)) THEN
      PERFORM public.fn_v2_notify(v_uid, 'group_expiring', 'Gói nhóm sắp hết hạn',
        CASE WHEN v_g.owner_user_id = v_uid
          THEN format('Gói nhóm %s sắp hết hạn. Gia hạn để cả nhóm tiếp tục sử dụng.', v_g.name)
          ELSE format('Gói nhóm %s sắp hết hạn. Chủ nhóm có thể gia hạn.', v_g.name) END,
        v_meta, 'grp-expiring:' || v_gid::text || ':' || v_exp::text);
    END IF;
    v_limit := NULLIF((v_state -> 'limits' ->> 'group_ai_monthly_limit')::integer, 0);
    IF v_limit IS NOT NULL THEN
      SELECT COALESCE(SUM(units_consumed), 0)::integer INTO v_used FROM public.ai_usage
      WHERE group_id = v_gid AND usage_month = v_month AND usage_status IN ('reserved', 'succeeded');
      IF v_used >= v_limit THEN
        PERFORM public.fn_v2_notify(v_uid, 'group_quota_exhausted', 'Nhóm đã hết hạn mức AI tháng này',
          'Các tác vụ AI của nhóm tạm dừng tới kỳ làm mới. Các chức năng khác vẫn dùng bình thường.',
          v_meta, 'grp-quota100:' || v_gid::text || ':' || v_month);
      ELSIF v_used * 100 >= v_limit * COALESCE((v_policy ->> 'quota_warning_percent')::integer, 80) THEN
        PERFORM public.fn_v2_notify(v_uid, 'group_quota_warning', 'Hạn mức AI của nhóm sắp hết',
          format('Nhóm đã dùng %s/%s lượt AI tháng này.', v_used, v_limit),
          v_meta, 'grp-quota80:' || v_gid::text || ':' || v_month);
      END IF;
    END IF;
  ELSIF v_exp IS NOT NULL AND v_exp <= v_now THEN
    PERFORM public.fn_v2_notify(v_uid, 'group_expired', 'Gói nhóm đã hết hạn',
      CASE WHEN v_g.owner_user_id = v_uid
        THEN format('Gói nhóm %s đã hết hạn. Gia hạn để khôi phục quyền lợi cho cả nhóm.', v_g.name)
        ELSE format('Gói nhóm %s đã hết hạn. Dữ liệu của bạn vẫn được giữ nguyên.', v_g.name) END,
      v_meta, 'grp-expired:' || v_gid::text || ':' || v_exp::text);
  END IF;
  RETURN jsonb_build_object('ok', true);
END;
$$;
REVOKE ALL ON FUNCTION public.sync_my_group_notifications() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_my_group_notifications() TO authenticated;

-- ==============================================================================
-- 10. ADMIN: CHÍNH SÁCH, DẤU HIỆU LẠM DỤNG, HỦY LỜI MỜI, ĐƯA THÀNH VIÊN RA KHỎI NHÓM
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.admin_get_group_policy()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501'; END IF;
  RETURN public.fn_v2_group_policy();
END;
$$;
REVOKE ALL ON FUNCTION public.admin_get_group_policy() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_group_policy() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_update_group_policy(p_policy jsonb, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_before jsonb := public.fn_v2_group_policy();
  v_after jsonb;
  v_ranges jsonb := jsonb_build_object(
    'invite_ttl_hours', jsonb_build_array(1, 720),
    'max_member_removals_per_30_days', jsonb_build_array(0, 30),
    'max_group_joins_per_user_per_30_days', jsonb_build_array(1, 30),
    'rejoin_cooldown_hours', jsonb_build_array(0, 720),
    'max_invitations_per_day', jsonb_build_array(1, 50),
    'max_new_members_per_group_per_30_days', jsonb_build_array(1, 30),
    'max_reissues_per_day', jsonb_build_array(0, 20),
    'expiry_warning_days', jsonb_build_array(1, 30),
    'quota_warning_percent', jsonb_build_array(50, 99)
  );
  k text;
  v jsonb;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501'; END IF;
  IF p_reason IS NULL OR char_length(btrim(p_reason)) < 5 THEN
    RAISE EXCEPTION 'INVALID_REASON: Vui lòng nhập lý do tối thiểu 5 ký tự.' USING ERRCODE = '22023';
  END IF;
  IF p_policy IS NULL OR jsonb_typeof(p_policy) <> 'object' THEN
    RAISE EXCEPTION 'INVALID_POLICY' USING ERRCODE = '22023';
  END IF;

  FOR k, v IN SELECT key, value FROM jsonb_each(p_policy) LOOP
    IF v_ranges ? k THEN
      IF jsonb_typeof(v) <> 'number' OR (v #>> '{}')::numeric <> trunc((v #>> '{}')::numeric)
         OR (v #>> '{}')::integer < (v_ranges -> k ->> 0)::integer OR (v #>> '{}')::integer > (v_ranges -> k ->> 1)::integer THEN
        RAISE EXCEPTION 'INVALID_POLICY_VALUE: % phải là số nguyên từ % đến %.', k, v_ranges -> k ->> 0, v_ranges -> k ->> 1 USING ERRCODE = '22023';
      END IF;
    ELSIF k IN ('require_verified_email', 'open_link_requires_approval') THEN
      IF jsonb_typeof(v) <> 'boolean' THEN
        RAISE EXCEPTION 'INVALID_POLICY_VALUE: % phải là true/false.', k USING ERRCODE = '22023';
      END IF;
    ELSE
      RAISE EXCEPTION 'UNKNOWN_POLICY_KEY: %', k USING ERRCODE = '22023';
    END IF;
  END LOOP;

  v_after := v_before || p_policy;
  INSERT INTO public.system_settings (key, value, updated_by, updated_at)
  VALUES ('group_membership_policy', v_after, auth.uid(), timezone('utc'::text, now()))
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at;

  PERFORM public.fn_v2_log_admin_activity('groups', 'update_policy', 'system_settings', 'group_membership_policy',
    'Cập nhật chính sách thành viên nhóm', v_before, v_after, p_reason);
  RETURN v_after;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_update_group_policy(jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_group_policy(jsonb, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_get_group_abuse_signals()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := timezone('utc'::text, now());
  v_policy jsonb := public.fn_v2_group_policy();
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'policy', v_policy,
    'groups', COALESCE((
      SELECT jsonb_agg(x ORDER BY (x ->> 'score')::integer DESC) FROM (
        SELECT jsonb_build_object(
          'group_id', g.id, 'name', g.name, 'owner_name', public.fn_v2_display_name(g.owner_user_id),
          'owner_email', (SELECT email::text FROM auth.users WHERE id = g.owner_user_id),
          'new_members_30d', c.new_members, 'removals_30d', c.removals, 'leaves_30d', c.leaves,
          'invitations_30d', c.invites, 'reissues_30d', c.reissues, 'rejected_requests_30d', c.rejected,
          'score', c.new_members * 2 + c.removals * 2 + c.leaves + c.reissues + c.rejected
        ) AS x
        FROM public.subscription_groups g
        CROSS JOIN LATERAL (
          SELECT
            (SELECT count(*) FROM public.subscription_group_members m WHERE m.group_id = g.id AND m.role = 'member' AND m.joined_at > v_now - interval '30 days')::integer AS new_members,
            count(*) FILTER (WHERE e.event_type = 'member_removed')::integer AS removals,
            count(*) FILTER (WHERE e.event_type = 'member_left')::integer AS leaves,
            count(*) FILTER (WHERE e.event_type = 'invitation_created')::integer AS invites,
            count(*) FILTER (WHERE e.event_type = 'invitation_reissued')::integer AS reissues,
            count(*) FILTER (WHERE e.event_type = 'join_rejected')::integer AS rejected
          FROM public.subscription_group_events e
          WHERE e.group_id = g.id AND e.created_at > v_now - interval '30 days'
        ) c
        WHERE g.status <> 'archived'
          AND (c.new_members >= 2 OR c.removals >= 2 OR c.leaves >= 2 OR c.reissues >= 3 OR c.rejected >= 2 OR c.invites >= 8)
      ) s
    ), '[]'::jsonb),
    'users', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'user_id', u.user_id, 'name', public.fn_v2_display_name(u.user_id),
        'email', (SELECT email::text FROM auth.users WHERE id = u.user_id),
        'groups_joined_90d', u.groups_n, 'joins_90d', u.joins_n
      ) ORDER BY u.joins_n DESC)
      FROM (
        SELECT m.user_id, count(DISTINCT m.group_id)::integer AS groups_n, count(*)::integer AS joins_n
        FROM public.subscription_group_members m
        WHERE m.role = 'member' AND m.joined_at > v_now - interval '90 days'
        GROUP BY m.user_id
        HAVING count(DISTINCT m.group_id) >= 2 OR count(*) >= 3
      ) u
    ), '[]'::jsonb),
    'note', 'Dấu hiệu chỉ để Admin xem xét. Hệ thống không tự khóa tài khoản (nhiều giáo viên có thể dùng chung mạng trường).'
  );
END;
$$;
REVOKE ALL ON FUNCTION public.admin_get_group_abuse_signals() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_group_abuse_signals() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_revoke_group_invitation(p_invitation_id uuid, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_inv public.subscription_group_invitations%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501'; END IF;
  IF p_reason IS NULL OR char_length(btrim(p_reason)) < 5 THEN
    RAISE EXCEPTION 'INVALID_REASON: Vui lòng nhập lý do tối thiểu 5 ký tự.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_inv FROM public.subscription_group_invitations WHERE id = p_invitation_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'INVITE_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
  PERFORM 1 FROM public.subscription_groups WHERE id = v_inv.group_id FOR UPDATE;
  SELECT * INTO v_inv FROM public.subscription_group_invitations WHERE id = p_invitation_id FOR UPDATE;
  IF v_inv.status NOT IN ('pending', 'requested') THEN
    RETURN jsonb_build_object('ok', true, 'status', v_inv.status);
  END IF;
  UPDATE public.subscription_group_invitations SET status = 'revoked', revoked_at = timezone('utc'::text, now()) WHERE id = v_inv.id;
  PERFORM public.fn_v2_log_group_event(v_inv.group_id, 'invitation_revoked', 'admin', auth.uid(), v_inv.requested_by, v_inv.id,
    jsonb_build_object('reason', p_reason));
  PERFORM public.fn_v2_log_admin_activity('groups', 'revoke_invitation', 'subscription_group_invitation', v_inv.id::text,
    'Admin hủy lời mời nhóm', jsonb_build_object('status', v_inv.status), jsonb_build_object('status', 'revoked'), p_reason);
  RETURN jsonb_build_object('ok', true, 'status', 'revoked');
END;
$$;
REVOKE ALL ON FUNCTION public.admin_revoke_group_invitation(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_revoke_group_invitation(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_remove_group_member(p_group_id uuid, p_user_id uuid, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_m public.subscription_group_members%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501'; END IF;
  IF p_reason IS NULL OR char_length(btrim(p_reason)) < 5 THEN
    RAISE EXCEPTION 'INVALID_REASON: Vui lòng nhập lý do tối thiểu 5 ký tự.' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM public.subscription_groups WHERE id = p_group_id FOR UPDATE;
  SELECT * INTO v_m FROM public.subscription_group_members
  WHERE group_id = p_group_id AND user_id = p_user_id AND status = 'active' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'MEMBER_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
  IF v_m.role = 'owner' THEN RAISE EXCEPTION 'CANNOT_REMOVE_OWNER: Không thể đưa chủ nhóm ra khỏi nhóm.' USING ERRCODE = '22023'; END IF;
  UPDATE public.subscription_group_members
  SET status = 'removed', ended_at = timezone('utc'::text, now()), ended_reason = 'removed_by_admin', ended_by = auth.uid()
  WHERE id = v_m.id;
  PERFORM public.fn_v2_log_group_event(p_group_id, 'member_removed', 'admin', auth.uid(), p_user_id, NULL,
    jsonb_build_object('reason', p_reason));
  PERFORM public.fn_v2_log_admin_activity('groups', 'remove_member', 'subscription_group', p_group_id::text,
    'Admin đưa thành viên ra khỏi nhóm', jsonb_build_object('user_id', p_user_id, 'status', 'active'),
    jsonb_build_object('user_id', p_user_id, 'status', 'removed'), p_reason);
  RETURN jsonb_build_object('ok', true);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_remove_group_member(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_remove_group_member(uuid, uuid, text) TO authenticated;

COMMIT;

-- ==============================================================================
-- GHI CHÚ VẬN HÀNH
-- * Không có Edge Function mới; website gọi RPC trực tiếp bằng phiên người dùng.
-- * Không gửi email: lời mời gắn email hiện trong ứng dụng của người nhận (nếu đã có tài khoản xác minh)
--   + chủ nhóm sao chép liên kết gửi qua Zalo/Messenger/email cá nhân. RPC trả email_sent = false.
-- * Rollback logic: chạy lại định nghĩa hàm đã sao lưu ở pre-check (P5). Các cột/ràng buộc mới tương thích ngược.
-- ==============================================================================
