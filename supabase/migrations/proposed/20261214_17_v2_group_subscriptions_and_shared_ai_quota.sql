-- ==============================================================================
-- EDUFLOW V2 – MIGRATION 17: GÓI NHÓM (1–3 TÀI KHOẢN), HẠN MỨC AI DÙNG CHUNG,
--                            BÁO GIÁ / ĐƠN HÀNG / KÍCH HOẠT THEO PHẠM VI CÁ NHÂN – NHÓM
-- FILE: supabase/migrations/20261214_17_v2_group_subscriptions_and_shared_ai_quota.sql
-- PROJECT: EduFlow V2 (Supabase ref dự kiến: xjwzlynfkjnzuwuwgvgt)
-- PHỤ THUỘC: Migration 01 → 16 (đặc biệt 14, 15, 16) đã áp dụng.
-- ==============================================================================
-- NGUYÊN TẮC:
--   * Chỉ 3 cấp quyền lợi (free/basic/plus). Gói nhóm = cấp basic/plus + phạm vi 'group'.
--   * KHÔNG đổi giá cá nhân, KHÔNG đổi quota cá nhân (8/40, 25/180), KHÔNG sửa đơn cũ,
--     KHÔNG reset ai_usage, KHÔNG chuyển subscription cá nhân sang nhóm.
--   * Gói nhóm KHÔNG mở bán công khai sau migration (is_purchasable = false,
--     quota_status = 'pending_approval'); chỉ allowlist có allowed_scopes chứa 'group'.
--   * Lớp học / học sinh / tài liệu KHÔNG chia sẻ; RLS dữ liệu nghiệp vụ không đổi.
--   * Người dùng không có quyền INSERT/UPDATE/DELETE trực tiếp trên bảng mới; mọi
--     thao tác qua RPC SECURITY DEFINER kiểm tra auth.uid() + khóa hàng (FOR UPDATE).
-- ==============================================================================

BEGIN;

-- ==============================================================================
-- 1. CẤU HÌNH GÓI NHÓM (giá 3 chu kỳ, số chỗ, hạn mức AI nhiều lớp, rate limit)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.subscription_group_plans (
  plan_id uuid PRIMARY KEY REFERENCES public.subscription_plans(id) ON DELETE RESTRICT,
  plan_code text NOT NULL,
  name text NOT NULL,
  price_monthly_vnd integer NOT NULL,
  price_quarterly_vnd integer NOT NULL,
  price_yearly_vnd integer NOT NULL,
  seat_limit integer NOT NULL DEFAULT 3,
  is_purchasable boolean NOT NULL DEFAULT false,
  purchasable_cycles text[] NOT NULL DEFAULT ARRAY['monthly', 'quarterly', 'yearly']::text[],
  group_ai_daily_limit integer NOT NULL,
  group_ai_monthly_limit integer NOT NULL,
  member_ai_daily_limit integer NOT NULL,
  member_ai_monthly_limit integer NOT NULL,
  member_rate_limit_per_minute integer NOT NULL DEFAULT 4,
  group_rate_limit_per_minute integer NOT NULL DEFAULT 8,
  member_max_concurrent integer NOT NULL DEFAULT 2,
  group_max_concurrent integer NOT NULL DEFAULT 3,
  feature_monthly_caps jsonb NOT NULL DEFAULT '{}'::jsonb,
  quota_status text NOT NULL DEFAULT 'pending_approval',
  config_version integer NOT NULL DEFAULT 1,
  updated_by uuid DEFAULT NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),

  CONSTRAINT uq_subscription_group_plans_code UNIQUE (plan_code),
  CONSTRAINT chk_sgp_code CHECK (plan_code IN ('basic', 'plus')),
  CONSTRAINT chk_sgp_prices CHECK (
    price_monthly_vnd >= 2000 AND price_quarterly_vnd >= 2000 AND price_yearly_vnd >= 2000
  ),
  CONSTRAINT chk_sgp_seat_limit CHECK (seat_limit BETWEEN 1 AND 3),
  CONSTRAINT chk_sgp_cycles CHECK (purchasable_cycles <@ ARRAY['monthly', 'quarterly', 'yearly']::text[]),
  CONSTRAINT chk_sgp_limits CHECK (
    group_ai_daily_limit >= 0 AND group_ai_monthly_limit >= 0
    AND member_ai_daily_limit >= 0 AND member_ai_monthly_limit >= 0
    AND member_ai_daily_limit <= member_ai_monthly_limit
    AND group_ai_daily_limit <= group_ai_monthly_limit
    AND member_ai_monthly_limit <= group_ai_monthly_limit
    AND member_ai_daily_limit <= group_ai_daily_limit
  ),
  CONSTRAINT chk_sgp_rate CHECK (
    member_rate_limit_per_minute BETWEEN 1 AND 60
    AND group_rate_limit_per_minute BETWEEN 1 AND 120
    AND member_max_concurrent BETWEEN 1 AND 5
    AND group_max_concurrent BETWEEN 1 AND 10
    AND member_rate_limit_per_minute <= group_rate_limit_per_minute
    AND member_max_concurrent <= group_max_concurrent
  ),
  CONSTRAINT chk_sgp_feature_caps CHECK (jsonb_typeof(feature_monthly_caps) = 'object'),
  CONSTRAINT chk_sgp_quota_status CHECK (quota_status IN ('pending_approval', 'approved')),
  CONSTRAINT chk_sgp_version CHECK (config_version >= 1)
);

COMMENT ON TABLE public.subscription_group_plans IS 'Cấu hình gói NHÓM (1–3 tài khoản) cho cấp basic/plus: giá cố định toàn nhóm, hạn mức AI tổng nhóm + từng thành viên, rate limit, số tác vụ đồng thời.';
COMMENT ON COLUMN public.subscription_group_plans.quota_status IS 'pending_approval = quota đề xuất chờ chủ dự án duyệt (không mở bán công khai); approved = đã duyệt.';
COMMENT ON COLUMN public.subscription_group_plans.feature_monthly_caps IS 'Giới hạn đơn vị AI theo tháng cho từng feature_code ở cấp nhóm, VD {"assessment.generate": 60}. Rỗng = không giới hạn riêng.';

DROP TRIGGER IF EXISTS trg_v2_subscription_group_plans_updated_at ON public.subscription_group_plans;
CREATE TRIGGER trg_v2_subscription_group_plans_updated_at
  BEFORE UPDATE ON public.subscription_group_plans
  FOR EACH ROW EXECUTE FUNCTION public.fn_v2_set_updated_at();

-- Seed giá nhóm mục tiêu đã thống nhất + quota ĐỀ XUẤT (chờ duyệt, không mở bán)
INSERT INTO public.subscription_group_plans (
  plan_id, plan_code, name,
  price_monthly_vnd, price_quarterly_vnd, price_yearly_vnd,
  seat_limit, is_purchasable,
  group_ai_daily_limit, group_ai_monthly_limit, member_ai_daily_limit, member_ai_monthly_limit,
  member_rate_limit_per_minute, group_rate_limit_per_minute, member_max_concurrent, group_max_concurrent,
  quota_status
)
SELECT p.id, p.code,
  CASE p.code WHEN 'basic' THEN 'EduFlow BASIC Nhóm' ELSE 'EduFlow PLUS Nhóm' END,
  CASE p.code WHEN 'basic' THEN 139000 ELSE 249000 END,
  CASE p.code WHEN 'basic' THEN 329000 ELSE 599000 END,
  CASE p.code WHEN 'basic' THEN 1199000 ELSE 2199000 END,
  3, false,
  CASE p.code WHEN 'basic' THEN 16 ELSE 50 END,
  CASE p.code WHEN 'basic' THEN 80 ELSE 300 END,
  CASE p.code WHEN 'basic' THEN 8 ELSE 25 END,
  CASE p.code WHEN 'basic' THEN 40 ELSE 180 END,
  4, 8, 2, 3,
  'pending_approval'
FROM public.subscription_plans p
WHERE p.code IN ('basic', 'plus')
ON CONFLICT (plan_id) DO NOTHING;

-- ==============================================================================
-- 2. NHÓM, THÀNH VIÊN, LỜI MỜI, NHẬT KÝ NHÓM
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.subscription_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  name text NOT NULL,
  plan_id uuid NOT NULL REFERENCES public.subscription_plans(id) ON DELETE RESTRICT,
  subscription_id uuid DEFAULT NULL REFERENCES public.user_subscriptions(id) ON DELETE SET NULL,
  seat_limit integer NOT NULL DEFAULT 3,
  status text NOT NULL DEFAULT 'active',
  quota_override jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_from_order_id uuid DEFAULT NULL REFERENCES public.payment_orders(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),

  CONSTRAINT chk_subscription_groups_name CHECK (char_length(btrim(name)) BETWEEN 2 AND 80),
  CONSTRAINT chk_subscription_groups_seats CHECK (seat_limit BETWEEN 1 AND 3),
  CONSTRAINT chk_subscription_groups_status CHECK (status IN ('active', 'suspended', 'archived')),
  CONSTRAINT chk_subscription_groups_override CHECK (jsonb_typeof(quota_override) = 'object')
);

COMMENT ON TABLE public.subscription_groups IS 'Nhóm dùng chung gói BASIC/PLUS (tối đa 3 tài khoản gồm chủ nhóm). Quyền lợi lấy từ subscription_id (subscription phạm vi group của chủ nhóm). Không chia sẻ dữ liệu nghiệp vụ.';
COMMENT ON COLUMN public.subscription_groups.status IS 'active = bình thường (hiệu lực còn phụ thuộc hạn subscription); suspended = Admin tạm khóa quyền lợi nhóm; archived = lưu trữ.';

-- Mỗi chủ nhóm chỉ có 1 nhóm chưa lưu trữ -> gia hạn / mua lại luôn dùng lại nhóm cũ
CREATE UNIQUE INDEX IF NOT EXISTS uq_subscription_groups_one_per_owner
  ON public.subscription_groups (owner_user_id)
  WHERE status <> 'archived';
CREATE INDEX IF NOT EXISTS idx_subscription_groups_status_created
  ON public.subscription_groups (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_subscription_groups_subscription
  ON public.subscription_groups (subscription_id);

DROP TRIGGER IF EXISTS trg_v2_subscription_groups_updated_at ON public.subscription_groups;
CREATE TRIGGER trg_v2_subscription_groups_updated_at
  BEFORE UPDATE ON public.subscription_groups
  FOR EACH ROW EXECUTE FUNCTION public.fn_v2_set_updated_at();

CREATE TABLE IF NOT EXISTS public.subscription_group_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES public.subscription_groups(id) ON DELETE RESTRICT,
  token_hash text NOT NULL,
  invited_email text DEFAULT NULL,
  status text NOT NULL DEFAULT 'pending',
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  expires_at timestamptz NOT NULL,
  accepted_by uuid DEFAULT NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  accepted_at timestamptz DEFAULT NULL,
  revoked_at timestamptz DEFAULT NULL,
  declined_at timestamptz DEFAULT NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),

  CONSTRAINT uq_sg_invitations_token_hash UNIQUE (token_hash),
  CONSTRAINT chk_sg_invitations_hash CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT chk_sg_invitations_email CHECK (
    invited_email IS NULL
    OR (invited_email = lower(btrim(invited_email)) AND invited_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')
  ),
  CONSTRAINT chk_sg_invitations_status CHECK (status IN ('pending', 'accepted', 'revoked', 'declined', 'expired')),
  CONSTRAINT chk_sg_invitations_expiry CHECK (expires_at > created_at)
);

COMMENT ON TABLE public.subscription_group_invitations IS 'Lời mời tham gia nhóm. Chỉ lưu SHA-256 của token (không lưu token gốc). Token dùng 1 lần, có hạn, thu hồi được.';

CREATE INDEX IF NOT EXISTS idx_sg_invitations_group_status
  ON public.subscription_group_invitations (group_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.subscription_group_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES public.subscription_groups(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL,
  status text NOT NULL DEFAULT 'active',
  invitation_id uuid DEFAULT NULL REFERENCES public.subscription_group_invitations(id) ON DELETE SET NULL,
  joined_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  ended_at timestamptz DEFAULT NULL,
  ended_reason text DEFAULT NULL,
  ended_by uuid DEFAULT NULL REFERENCES auth.users(id) ON DELETE SET NULL,

  CONSTRAINT chk_sg_members_role CHECK (role IN ('owner', 'member')),
  CONSTRAINT chk_sg_members_status CHECK (status IN ('active', 'removed', 'left')),
  CONSTRAINT chk_sg_members_ended CHECK ((status = 'active') = (ended_at IS NULL))
);

COMMENT ON TABLE public.subscription_group_members IS 'Thành viên nhóm (lịch sử đầy đủ). Mỗi tài khoản chỉ thuộc tối đa 1 nhóm đang hoạt động (UNIQUE partial).';

CREATE UNIQUE INDEX IF NOT EXISTS uq_sg_members_one_active_group_per_user
  ON public.subscription_group_members (user_id)
  WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_sg_members_group_status
  ON public.subscription_group_members (group_id, status, joined_at);
CREATE INDEX IF NOT EXISTS idx_sg_members_user_joined
  ON public.subscription_group_members (user_id, joined_at DESC);

CREATE TABLE IF NOT EXISTS public.subscription_group_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES public.subscription_groups(id) ON DELETE RESTRICT,
  event_type text NOT NULL,
  actor_type text NOT NULL,
  actor_user_id uuid DEFAULT NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  target_user_id uuid DEFAULT NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  invitation_id uuid DEFAULT NULL REFERENCES public.subscription_group_invitations(id) ON DELETE SET NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),

  CONSTRAINT chk_sg_events_type CHECK (event_type IN (
    'group_created', 'group_renamed', 'group_renewed', 'group_upgraded',
    'invitation_created', 'invitation_revoked', 'invitation_accepted', 'invitation_declined',
    'member_joined', 'member_removed', 'member_left',
    'admin_quota_override', 'admin_status_change'
  )),
  CONSTRAINT chk_sg_events_actor CHECK (actor_type IN ('owner', 'member', 'system', 'admin', 'payment'))
);

COMMENT ON TABLE public.subscription_group_events IS 'Nhật ký bất biến thay đổi nhóm / thành viên / lời mời (append-only, không cấp UPDATE/DELETE).';

CREATE INDEX IF NOT EXISTS idx_sg_events_group_time ON public.subscription_group_events (group_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sg_events_actor_type_time ON public.subscription_group_events (actor_user_id, event_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sg_events_target_type_time ON public.subscription_group_events (target_user_id, event_type, created_at DESC);

-- ==============================================================================
-- 3. MỞ RỘNG ADDITIVE CÁC BẢNG HIỆN CÓ (KHÔNG ĐỔI DỮ LIỆU CŨ)
-- ==============================================================================
-- 3.1 user_subscriptions: phạm vi + nhóm + snapshot quota tại thời điểm mua
ALTER TABLE public.user_subscriptions
  ADD COLUMN IF NOT EXISTS subscription_scope text NOT NULL DEFAULT 'personal',
  ADD COLUMN IF NOT EXISTS group_id uuid DEFAULT NULL REFERENCES public.subscription_groups(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS limits_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.user_subscriptions DROP CONSTRAINT IF EXISTS chk_user_subscriptions_scope;
ALTER TABLE public.user_subscriptions
  ADD CONSTRAINT chk_user_subscriptions_scope CHECK (
    subscription_scope IN ('personal', 'group')
    AND ((subscription_scope = 'group') = (group_id IS NOT NULL))
  );
CREATE INDEX IF NOT EXISTS idx_user_subscriptions_group ON public.user_subscriptions (group_id) WHERE group_id IS NOT NULL;

-- 3.2 payment_orders: snapshot phạm vi / nhóm / số chỗ
ALTER TABLE public.payment_orders
  ADD COLUMN IF NOT EXISTS subscription_scope text NOT NULL DEFAULT 'personal',
  ADD COLUMN IF NOT EXISTS group_id uuid DEFAULT NULL REFERENCES public.subscription_groups(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS seat_limit integer NOT NULL DEFAULT 1;

ALTER TABLE public.payment_orders DROP CONSTRAINT IF EXISTS chk_payment_orders_scope;
ALTER TABLE public.payment_orders
  ADD CONSTRAINT chk_payment_orders_scope CHECK (
    subscription_scope IN ('personal', 'group')
    AND seat_limit BETWEEN 1 AND 3
    AND (subscription_scope = 'group' OR seat_limit = 1)
  );
CREATE INDEX IF NOT EXISTS idx_payment_orders_scope_created ON public.payment_orders (subscription_scope, created_at DESC);

-- 3.3 ai_usage: nguồn quota + nhóm (dòng cũ giữ NULL = tính như trước)
ALTER TABLE public.ai_usage
  ADD COLUMN IF NOT EXISTS quota_source text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS group_id uuid DEFAULT NULL REFERENCES public.subscription_groups(id) ON DELETE SET NULL;

ALTER TABLE public.ai_usage DROP CONSTRAINT IF EXISTS chk_ai_usage_quota_source;
ALTER TABLE public.ai_usage
  ADD CONSTRAINT chk_ai_usage_quota_source CHECK (
    quota_source IS NULL OR quota_source IN ('personal', 'group', 'trial', 'override', 'free')
  );

CREATE INDEX IF NOT EXISTS idx_ai_usage_group_month_counted
  ON public.ai_usage (group_id, usage_month)
  WHERE group_id IS NOT NULL AND usage_status IN ('reserved', 'succeeded');
CREATE INDEX IF NOT EXISTS idx_ai_usage_group_date_counted
  ON public.ai_usage (group_id, usage_date)
  WHERE group_id IS NOT NULL AND usage_status IN ('reserved', 'succeeded');
CREATE INDEX IF NOT EXISTS idx_ai_usage_group_created
  ON public.ai_usage (group_id, created_at DESC)
  WHERE group_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ai_usage_user_created
  ON public.ai_usage (user_id, created_at DESC);

-- 3.4 payment_test_allowlist: cho phép kiểm thử theo phạm vi
ALTER TABLE public.payment_test_allowlist
  ADD COLUMN IF NOT EXISTS allowed_scopes text[] NOT NULL DEFAULT ARRAY['personal']::text[];
ALTER TABLE public.payment_test_allowlist DROP CONSTRAINT IF EXISTS chk_payment_test_allowlist_scopes;
ALTER TABLE public.payment_test_allowlist
  ADD CONSTRAINT chk_payment_test_allowlist_scopes CHECK (
    cardinality(allowed_scopes) >= 1 AND allowed_scopes <@ ARRAY['personal', 'group']::text[]
  );

-- 3.5 promotions: phạm vi áp dụng (mặc định CHỈ cá nhân -> voucher cũ không áp vào gói nhóm)
ALTER TABLE public.promotions
  ADD COLUMN IF NOT EXISTS applicable_scopes text[] NOT NULL DEFAULT ARRAY['personal']::text[];
ALTER TABLE public.promotions DROP CONSTRAINT IF EXISTS chk_promotions_scopes;
ALTER TABLE public.promotions
  ADD CONSTRAINT chk_promotions_scopes CHECK (
    cardinality(applicable_scopes) >= 1 AND applicable_scopes <@ ARRAY['personal', 'group']::text[]
  );

-- 3.6 system_settings: khóa cấu hình mới (chính sách thành viên, rate limit cá nhân)
ALTER TABLE public.system_settings DROP CONSTRAINT IF EXISTS chk_system_settings_safe_keys;
ALTER TABLE public.system_settings
  ADD CONSTRAINT chk_system_settings_safe_keys CHECK (
    key IN (
      'system_name', 'support_email', 'contact_info', 'maintenance_notice',
      'maintenance_enabled', 'short_intro', 'plans_visibility', 'order_creation_enabled',
      'group_membership_policy', 'ai_personal_rate_limits'
    )
  );

INSERT INTO public.system_settings (key, value)
VALUES
  ('group_membership_policy', jsonb_build_object(
    'invite_ttl_hours', 72,
    'max_member_removals_per_30_days', 3,
    'max_group_joins_per_user_per_30_days', 2,
    'rejoin_cooldown_hours', 24,
    'max_invitations_per_day', 10
  )),
  ('ai_personal_rate_limits', jsonb_build_object(
    'enabled', false,
    'per_minute', 6,
    'max_concurrent', 2
  ))
ON CONFLICT (key) DO NOTHING;

-- 3.7 admin_activity_logs: thêm module 'groups' cho nhật ký quản trị nhóm
ALTER TABLE public.admin_activity_logs DROP CONSTRAINT IF EXISTS chk_admin_activity_module;
ALTER TABLE public.admin_activity_logs
  ADD CONSTRAINT chk_admin_activity_module CHECK (
    module IN ('plans', 'promotions', 'announcements', 'faq', 'settings', 'subscriptions', 'orders',
               'feedback', 'trial_anti_abuse', 'groups')
  );

-- ==============================================================================
-- 4. RLS & GRANT: bảng mới KHÔNG cho authenticated đọc/ghi trực tiếp (trừ bảng giá nhóm công khai)
-- ==============================================================================
ALTER TABLE public.subscription_group_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_group_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_group_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_group_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.subscription_group_plans FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.subscription_groups FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.subscription_group_members FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.subscription_group_invitations FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.subscription_group_events FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE public.subscription_group_plans TO anon, authenticated;
GRANT ALL ON TABLE
  public.subscription_group_plans, public.subscription_groups, public.subscription_group_members,
  public.subscription_group_invitations, public.subscription_group_events
TO service_role;

DROP POLICY IF EXISTS "v2_sgp_public_select" ON public.subscription_group_plans;
CREATE POLICY "v2_sgp_public_select"
  ON public.subscription_group_plans
  FOR SELECT
  TO anon, authenticated
  USING (true);

-- Admin chỉ đọc qua RPC có is_admin(); thêm policy SELECT cho admin để tương thích công cụ quản trị
DROP POLICY IF EXISTS "v2_sg_admin_select" ON public.subscription_groups;
CREATE POLICY "v2_sg_admin_select" ON public.subscription_groups FOR SELECT TO authenticated USING (public.is_admin());
DROP POLICY IF EXISTS "v2_sgm_admin_select" ON public.subscription_group_members;
CREATE POLICY "v2_sgm_admin_select" ON public.subscription_group_members FOR SELECT TO authenticated USING (public.is_admin());
DROP POLICY IF EXISTS "v2_sge_admin_select" ON public.subscription_group_events;
CREATE POLICY "v2_sge_admin_select" ON public.subscription_group_events FOR SELECT TO authenticated USING (public.is_admin());
GRANT SELECT ON TABLE public.subscription_groups, public.subscription_group_members, public.subscription_group_events TO authenticated;
-- Lưu ý: subscription_group_invitations KHÔNG cấp SELECT cho bất kỳ ai ngoài service_role (chứa token_hash).

-- ==============================================================================
-- 5. TRẠNG THÁI NHÓM & HẠN MỨC NHÓM HIỆU LỰC (service_role only)
--    Quota hiệu lực = MAX(cấu hình hiện hành, snapshot lúc mua) -> tăng áp dụng ngay,
--    giảm chỉ áp dụng từ kỳ gia hạn sau (bảo toàn quyền lợi đã cam kết);
--    quota_override của Admin (có audit) áp dụng tuyệt đối để xử lý lạm dụng.
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.fn_v2_group_state(p_group_id uuid, p_now timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := COALESCE(p_now, timezone('utc'::text, now()));
  v_g public.subscription_groups%ROWTYPE;
  v_sub public.user_subscriptions%ROWTYPE;
  v_plan public.subscription_plans%ROWTYPE;
  v_cfg public.subscription_group_plans%ROWTYPE;
  v_has_sub boolean := false;
  v_sub_state text := 'none';
  v_is_active boolean := false;
  v_snap jsonb := '{}'::jsonb;
  v_ov jsonb := '{}'::jsonb;
  v_limits jsonb := '{}'::jsonb;
  v_key text;
  v_live integer;
  v_snapv integer;
BEGIN
  IF p_group_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_g FROM public.subscription_groups WHERE id = p_group_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF v_g.subscription_id IS NOT NULL THEN
    SELECT * INTO v_sub FROM public.user_subscriptions WHERE id = v_g.subscription_id;
    v_has_sub := FOUND AND v_sub.subscription_scope = 'group' AND v_sub.group_id = v_g.id;
  END IF;

  IF v_has_sub THEN
    SELECT * INTO v_plan FROM public.subscription_plans WHERE id = v_sub.plan_id;
    IF v_sub.status = 'active' AND (v_sub.expires_at IS NULL OR v_sub.expires_at > v_now) THEN
      v_sub_state := 'active';
    ELSIF v_sub.status IN ('active', 'grace_period') AND v_sub.grace_until IS NOT NULL AND v_sub.grace_until > v_now THEN
      v_sub_state := 'grace_period';
    ELSIF v_sub.status = 'upgraded' THEN
      v_sub_state := 'upgraded';
    ELSE
      v_sub_state := 'expired';
    END IF;
    v_snap := COALESCE(v_sub.limits_snapshot, '{}'::jsonb);
  ELSE
    SELECT * INTO v_plan FROM public.subscription_plans WHERE id = v_g.plan_id;
  END IF;

  v_is_active := v_g.status = 'active' AND v_sub_state IN ('active', 'grace_period');

  SELECT * INTO v_cfg FROM public.subscription_group_plans WHERE plan_id = v_plan.id;
  v_ov := COALESCE(v_g.quota_override, '{}'::jsonb);

  FOREACH v_key IN ARRAY ARRAY[
    'group_ai_daily_limit', 'group_ai_monthly_limit', 'member_ai_daily_limit', 'member_ai_monthly_limit',
    'member_rate_limit_per_minute', 'group_rate_limit_per_minute', 'member_max_concurrent', 'group_max_concurrent'
  ] LOOP
    v_live := COALESCE((to_jsonb(v_cfg) ->> v_key)::integer, 0);
    v_snapv := NULLIF(v_snap ->> v_key, '')::integer;
    IF v_ov ? v_key THEN
      v_limits := v_limits || jsonb_build_object(v_key, GREATEST(0, (v_ov ->> v_key)::integer));
    ELSE
      v_limits := v_limits || jsonb_build_object(v_key, GREATEST(v_live, COALESCE(v_snapv, v_live)));
    END IF;
  END LOOP;

  v_limits := v_limits || jsonb_build_object(
    'feature_monthly_caps',
    COALESCE(v_cfg.feature_monthly_caps, '{}'::jsonb) || COALESCE(v_ov -> 'feature_monthly_caps', '{}'::jsonb)
  );

  RETURN jsonb_build_object(
    'group_id', v_g.id,
    'owner_user_id', v_g.owner_user_id,
    'name', v_g.name,
    'group_status', v_g.status,
    'seat_limit', v_g.seat_limit,
    'plan_id', v_plan.id,
    'plan_code', v_plan.code,
    'plan_name', COALESCE(v_cfg.name, v_plan.name),
    'tier_level', v_plan.tier_level,
    'subscription_id', CASE WHEN v_has_sub THEN v_sub.id ELSE NULL END,
    'subscription_state', v_sub_state,
    'billing_cycle', CASE WHEN v_has_sub THEN v_sub.billing_cycle ELSE NULL END,
    'started_at', CASE WHEN v_has_sub THEN v_sub.started_at ELSE NULL END,
    'expires_at', CASE WHEN v_has_sub THEN v_sub.expires_at ELSE NULL END,
    'grace_until', CASE WHEN v_has_sub THEN v_sub.grace_until ELSE NULL END,
    'is_active', v_is_active,
    'limits', v_limits,
    'has_quota_override', (v_ov <> '{}'::jsonb),
    'config_version', COALESCE(v_cfg.config_version, 1)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.fn_v2_group_state(uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_v2_group_state(uuid, timestamptz) TO service_role;

-- ==============================================================================
-- 6. BỘ XÁC ĐỊNH QUYỀN LỢI TẬP TRUNG DUY NHẤT (service_role only)
--    Thứ tự: (A) subscription của chính người dùng (cá nhân, hoặc nhóm nếu là chủ nhóm)
--            (B) Admin override nếu cấp cao hơn (A)
--            (C) Thành viên nhóm (không phải chủ) nếu cấp nhóm CAO HƠN (A)/(B)
--            (D) PLUS_TRIAL chỉ khi (A)(B)(C) đều không có quyền trả phí
--    Hòa cấp giữa cá nhân và nhóm -> ưu tiên CÁ NHÂN (bảo toàn ngân sách nhóm).
--    Mỗi request AI chỉ tính vào DUY NHẤT nguồn quota_source trả về; không tự chuyển nguồn.
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.fn_v2_entitlement_core(p_user_id uuid, p_now timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := COALESCE(p_now, timezone('utc'::text, now()));
  v_free public.subscription_plans%ROWTYPE;
  v_sub public.user_subscriptions%ROWTYPE;
  v_base_plan public.subscription_plans%ROWTYPE;
  v_base_eff_plan public.subscription_plans%ROWTYPE;
  v_has_sub boolean := false;
  v_base_status text := 'default_free';
  v_base_cycle text := 'none';
  v_base_fallback_free boolean := true;
  v_base_expired boolean := false;
  v_base_in_grace boolean := false;
  v_base_scope text := 'personal';
  v_own_group jsonb := NULL;

  v_ov public.subscription_entitlement_overrides%ROWTYPE;
  v_ov_plan public.subscription_plans%ROWTYPE;
  v_use_override boolean := false;

  v_mem public.subscription_group_members%ROWTYPE;
  v_mem_group jsonb := NULL;
  v_use_member_group boolean := false;

  v_trial public.trial_grants%ROWTYPE;
  v_trial_plan public.subscription_plans%ROWTYPE;
  v_use_trial boolean := false;

  v_eff_plan public.subscription_plans%ROWTYPE;
  v_source text := 'free';
  v_daily integer := 0;
  v_monthly integer := 0;
  v_group jsonb := NULL;
  v_role text := NULL;
  v_cur_tier integer;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_INPUT: p_user_id không được rỗng.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_free FROM public.subscription_plans WHERE code = 'free' LIMIT 1;
  IF v_free.id IS NULL THEN
    RAISE EXCEPTION 'CONFIG_MISSING: Gói mặc định free chưa được khởi tạo.';
  END IF;

  -- A. Subscription của chính người dùng (giữ nguyên quy tắc chọn bản ghi của Migration 15)
  SELECT * INTO v_sub
  FROM public.user_subscriptions us
  WHERE us.user_id = p_user_id
  ORDER BY CASE WHEN us.status IN ('active', 'grace_period') THEN 0 ELSE 1 END, us.created_at DESC
  LIMIT 1;
  v_has_sub := FOUND;

  IF NOT v_has_sub THEN
    v_base_plan := v_free;
    v_base_eff_plan := v_free;
  ELSE
    SELECT * INTO v_base_plan FROM public.subscription_plans sp WHERE sp.id = v_sub.plan_id;
    v_base_cycle := v_sub.billing_cycle;
    v_base_scope := COALESCE(v_sub.subscription_scope, 'personal');

    IF v_sub.status = 'active' AND (v_sub.expires_at IS NULL OR v_sub.expires_at > v_now) THEN
      v_base_eff_plan := v_base_plan;
      v_base_status := 'active';
      v_base_fallback_free := false;
    ELSIF (
      (v_sub.status = 'grace_period' AND v_sub.grace_until IS NOT NULL AND v_sub.grace_until > v_now)
      OR (v_sub.status = 'active' AND v_sub.expires_at IS NOT NULL AND v_sub.expires_at <= v_now
          AND v_sub.grace_until IS NOT NULL AND v_sub.grace_until > v_now)
    ) THEN
      v_base_eff_plan := v_base_plan;
      v_base_status := 'grace_period';
      v_base_fallback_free := false;
      v_base_in_grace := true;
    ELSE
      v_base_eff_plan := v_free;
      v_base_status := CASE WHEN v_sub.status = 'cancelled' THEN 'cancelled' ELSE 'expired' END;
      v_base_expired := true;
    END IF;

    -- Subscription phạm vi nhóm của chủ nhóm chỉ hiệu lực khi nhóm còn 'active' (không bị Admin tạm khóa)
    IF v_base_scope = 'group' THEN
      v_own_group := public.fn_v2_group_state(v_sub.group_id, v_now);
      IF NOT v_base_fallback_free AND NOT COALESCE((v_own_group ->> 'is_active')::boolean, false) THEN
        v_base_eff_plan := v_free;
        v_base_fallback_free := true;
        v_base_status := 'group_suspended';
      END IF;
    END IF;
  END IF;

  v_cur_tier := v_base_eff_plan.tier_level;

  -- B. Admin temporary override (chỉ khi cấp cao hơn)
  SELECT * INTO v_ov
  FROM public.subscription_entitlement_overrides ov
  WHERE ov.user_id = p_user_id AND ov.revoked_at IS NULL AND ov.starts_at <= v_now AND ov.expires_at > v_now
  ORDER BY ov.created_at DESC
  LIMIT 1;
  IF FOUND THEN
    SELECT * INTO v_ov_plan FROM public.subscription_plans sp WHERE sp.id = v_ov.override_plan_id;
    IF v_ov_plan.id IS NOT NULL AND v_ov_plan.tier_level > v_cur_tier THEN
      v_use_override := true;
      v_cur_tier := v_ov_plan.tier_level;
    END IF;
  END IF;

  -- C. Thành viên nhóm của người khác (vai trò member) nếu cấp cao hơn
  SELECT * INTO v_mem
  FROM public.subscription_group_members m
  WHERE m.user_id = p_user_id AND m.status = 'active'
  LIMIT 1;
  IF FOUND AND v_mem.role = 'member' THEN
    v_mem_group := public.fn_v2_group_state(v_mem.group_id, v_now);
    IF COALESCE((v_mem_group ->> 'is_active')::boolean, false)
       AND (v_mem_group ->> 'tier_level')::integer > v_cur_tier THEN
      v_use_member_group := true;
      v_use_override := false;
      v_cur_tier := (v_mem_group ->> 'tier_level')::integer;
    END IF;
  END IF;

  -- D. PLUS_TRIAL chỉ khi không có quyền trả phí nào
  IF NOT v_use_override AND NOT v_use_member_group AND v_base_eff_plan.code = 'free' THEN
    SELECT * INTO v_trial
    FROM public.trial_grants tg
    WHERE tg.user_id = p_user_id AND tg.status = 'active' AND tg.revoked_at IS NULL
      AND tg.starts_at <= v_now AND tg.expires_at > v_now
    LIMIT 1;
    IF FOUND THEN
      SELECT * INTO v_trial_plan FROM public.subscription_plans sp WHERE sp.id = v_trial.plan_id;
      v_use_trial := v_trial_plan.id IS NOT NULL;
    END IF;
  END IF;

  -- E. Chốt quyền lợi + nguồn quota duy nhất
  IF v_use_member_group THEN
    SELECT * INTO v_eff_plan FROM public.subscription_plans WHERE id = (v_mem_group ->> 'plan_id')::uuid;
    v_source := 'group';
    v_group := v_mem_group;
    v_role := 'member';
  ELSIF v_use_override THEN
    v_eff_plan := v_ov_plan;
    v_source := 'override';
  ELSIF v_use_trial THEN
    v_eff_plan := v_trial_plan;
    v_source := 'trial';
  ELSIF NOT v_base_fallback_free AND v_base_scope = 'group' THEN
    v_eff_plan := v_base_eff_plan;
    v_source := 'group';
    v_group := v_own_group;
    v_role := 'owner';
  ELSIF NOT v_base_fallback_free THEN
    v_eff_plan := v_base_eff_plan;
    v_source := 'personal';
  ELSE
    v_eff_plan := v_free;
    v_source := 'free';
  END IF;

  IF v_source = 'group' THEN
    v_daily := COALESCE((v_group -> 'limits' ->> 'member_ai_daily_limit')::integer, 0);
    v_monthly := COALESCE((v_group -> 'limits' ->> 'member_ai_monthly_limit')::integer, 0);
  ELSIF v_source = 'trial' THEN
    v_daily := v_trial.ai_quota_limit;
    v_monthly := v_trial.ai_quota_limit;
  ELSE
    v_daily := v_eff_plan.ai_daily_limit;
    v_monthly := v_eff_plan.ai_monthly_limit;
  END IF;

  RETURN jsonb_build_object(
    'user_id', p_user_id,
    'base_subscription_id', CASE WHEN v_has_sub THEN v_sub.id ELSE NULL END,
    'base_plan_id', v_base_plan.id,
    'base_plan_code', v_base_plan.code,
    'base_plan_name', v_base_plan.name,
    'base_tier_level', v_base_plan.tier_level,
    'base_subscription_status', v_base_status,
    'base_billing_cycle', v_base_cycle,
    'base_started_at', CASE WHEN v_has_sub THEN v_sub.started_at ELSE NULL END,
    'base_expires_at', CASE WHEN v_has_sub THEN v_sub.expires_at ELSE NULL END,
    'base_grace_until', CASE WHEN v_has_sub THEN v_sub.grace_until ELSE NULL END,
    'base_cancelled_at', CASE WHEN v_has_sub THEN v_sub.cancelled_at ELSE NULL END,
    'base_is_fallback_free', v_base_fallback_free,
    'base_is_expired', v_base_expired,
    'base_in_grace_period', v_base_in_grace,
    'base_scope', v_base_scope,
    'base_group_id', CASE WHEN v_has_sub THEN v_sub.group_id ELSE NULL END
  ) || jsonb_build_object(
    'has_active_override', v_use_override,
    'override_id', CASE WHEN v_use_override THEN v_ov.id ELSE NULL END,
    'override_plan_id', CASE WHEN v_use_override THEN v_ov_plan.id ELSE NULL END,
    'override_plan_code', CASE WHEN v_use_override THEN v_ov_plan.code ELSE NULL END,
    'override_plan_name', CASE WHEN v_use_override THEN v_ov_plan.name ELSE NULL END,
    'override_starts_at', CASE WHEN v_use_override THEN v_ov.starts_at ELSE NULL END,
    'override_expires_at', CASE WHEN v_use_override THEN v_ov.expires_at ELSE NULL END,
    'override_reason', CASE WHEN v_use_override THEN v_ov.reason ELSE NULL END,
    'trial_grant_id', CASE WHEN v_use_trial THEN v_trial.id ELSE NULL END,
    'trial_starts_at', CASE WHEN v_use_trial THEN v_trial.starts_at ELSE NULL END,
    'trial_expires_at', CASE WHEN v_use_trial THEN v_trial.expires_at ELSE NULL END,
    'trial_quota_limit', CASE WHEN v_use_trial THEN v_trial.ai_quota_limit ELSE NULL END
  ) || jsonb_build_object(
    'quota_source', v_source,
    'group', v_group,
    'group_role', v_role,
    'membership_group_id', CASE WHEN v_mem.id IS NOT NULL THEN v_mem.group_id ELSE NULL END,
    'membership_role', CASE WHEN v_mem.id IS NOT NULL THEN v_mem.role ELSE NULL END,
    'membership_group', CASE WHEN v_mem.id IS NOT NULL AND v_mem.role = 'member' THEN v_mem_group ELSE NULL END,
    'effective_plan_id', v_eff_plan.id,
    'effective_plan_code', v_eff_plan.code,
    'effective_plan_name', v_eff_plan.name,
    'effective_tier_level', v_eff_plan.tier_level,
    'effective_is_fallback_free', (v_eff_plan.code = 'free'),
    'effective_ai_daily_limit', v_daily,
    'effective_ai_monthly_limit', v_monthly
  );
END;
$$;

REVOKE ALL ON FUNCTION public.fn_v2_entitlement_core(uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_v2_entitlement_core(uuid, timestamptz) TO service_role;

-- Giữ NGUYÊN chữ ký 30 cột (Migration 11/15) -> mọi hàm phụ thuộc tự nhận quyền nhóm
CREATE OR REPLACE FUNCTION public.fn_v2_resolve_effective_entitlement(p_user_id uuid)
RETURNS TABLE (
  base_subscription_id uuid,
  user_id uuid,
  base_plan_id uuid,
  base_plan_code text,
  base_plan_name text,
  base_tier_level integer,
  base_subscription_status text,
  base_billing_cycle text,
  base_started_at timestamptz,
  base_expires_at timestamptz,
  base_grace_until timestamptz,
  base_cancelled_at timestamptz,
  base_is_fallback_free boolean,
  base_is_expired boolean,
  base_in_grace_period boolean,
  has_active_override boolean,
  override_id uuid,
  override_plan_id uuid,
  override_plan_code text,
  override_plan_name text,
  override_starts_at timestamptz,
  override_expires_at timestamptz,
  override_reason text,
  effective_plan_id uuid,
  effective_plan_code text,
  effective_plan_name text,
  effective_tier_level integer,
  effective_is_fallback_free boolean,
  effective_ai_daily_limit integer,
  effective_ai_monthly_limit integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  c jsonb := public.fn_v2_entitlement_core(p_user_id, NULL);
BEGIN
  RETURN QUERY SELECT
    (c ->> 'base_subscription_id')::uuid,
    p_user_id,
    (c ->> 'base_plan_id')::uuid,
    c ->> 'base_plan_code',
    c ->> 'base_plan_name',
    (c ->> 'base_tier_level')::integer,
    c ->> 'base_subscription_status',
    c ->> 'base_billing_cycle',
    (c ->> 'base_started_at')::timestamptz,
    (c ->> 'base_expires_at')::timestamptz,
    (c ->> 'base_grace_until')::timestamptz,
    (c ->> 'base_cancelled_at')::timestamptz,
    (c ->> 'base_is_fallback_free')::boolean,
    (c ->> 'base_is_expired')::boolean,
    (c ->> 'base_in_grace_period')::boolean,
    (c ->> 'has_active_override')::boolean,
    (c ->> 'override_id')::uuid,
    (c ->> 'override_plan_id')::uuid,
    c ->> 'override_plan_code',
    c ->> 'override_plan_name',
    (c ->> 'override_starts_at')::timestamptz,
    (c ->> 'override_expires_at')::timestamptz,
    c ->> 'override_reason',
    (c ->> 'effective_plan_id')::uuid,
    c ->> 'effective_plan_code',
    c ->> 'effective_plan_name',
    (c ->> 'effective_tier_level')::integer,
    (c ->> 'effective_is_fallback_free')::boolean,
    (c ->> 'effective_ai_daily_limit')::integer,
    (c ->> 'effective_ai_monthly_limit')::integer;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_v2_resolve_effective_entitlement(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_v2_resolve_effective_entitlement(uuid) TO service_role;

-- ==============================================================================
-- 7. ENGINE GIỮ CHỖ QUOTA AI (giữ NGUYÊN chữ ký & cột trả về để Edge Functions cũ chạy an toàn)
--    Quy trình: khóa user -> idempotency -> quyền lợi tập trung -> feature -> (trial | nhóm | cá nhân)
--    Nhóm: khóa tư vấn theo group_id -> rate limit thành viên/nhóm -> tác vụ đồng thời ->
--          quota ngày/tháng thành viên -> quota ngày/tháng nhóm -> giới hạn theo công cụ -> INSERT 'reserved'.
--    Quota cá nhân / thành viên đếm TOÀN BỘ lượt của người dùng trong ngày/tháng (mọi nguồn) =>
--    rời nhóm, tham gia lại, nâng cấp, gia hạn sớm KHÔNG reset quota.
--    Quota tổng nhóm đếm mọi lượt có group_id của nhóm (kể cả thành viên đã rời) => xóa/thêm
--    thành viên KHÔNG tạo thêm quota nhóm.
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.rpc_reserve_ai_quota(
  p_user_id uuid,
  p_feature_code text,
  p_request_id uuid,
  p_units integer DEFAULT 1,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS TABLE (
  allowed boolean,
  reason_code text,
  usage_id uuid,
  effective_plan_code text,
  daily_used integer,
  daily_limit integer,
  monthly_used integer,
  monthly_limit integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := timezone('utc'::text, now());
  v_today date := (timezone('Asia/Ho_Chi_Minh'::text, v_now))::date;
  v_month text := to_char(timezone('Asia/Ho_Chi_Minh'::text, v_now), 'YYYY-MM');
  v_existing public.ai_usage%ROWTYPE;
  v_existing_plan public.subscription_plans%ROWTYPE;
  v_ctx jsonb;
  v_source text;
  v_tier integer;
  v_plan_code text;
  v_plan_id uuid;
  v_has_feature boolean := false;
  v_daily_used integer := 0;
  v_monthly_used integer := 0;
  v_daily_limit integer := 0;
  v_monthly_limit integer := 0;
  v_inserted_id uuid;
  v_final_meta jsonb;

  v_group jsonb;
  v_group_id uuid;
  v_limits jsonb;
  v_g_daily_used integer := 0;
  v_g_monthly_used integer := 0;
  v_recent integer := 0;
  v_running integer := 0;
  v_feature_cap integer;
  v_feature_used integer := 0;

  v_trial public.trial_grants%ROWTYPE;
  v_cfg public.trial_program_config%ROWTYPE;
  v_trial_used integer := 0;
  v_global_trial_units_today integer := 0;
  v_global_trial_units_month integer := 0;

  v_rl jsonb;
BEGIN
  IF p_user_id IS NULL OR p_request_id IS NULL OR p_units IS NULL OR p_units < 1 OR p_units > 20 THEN
    RAISE EXCEPTION 'INVALID_INPUT: Thiếu p_user_id, p_request_id hoặc p_units không hợp lệ.' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 20260301));

  -- 1. Idempotency theo (user_id, request_id): retry KHÔNG trừ quota lần 2
  SELECT * INTO v_existing FROM public.ai_usage au WHERE au.user_id = p_user_id AND au.request_id = p_request_id LIMIT 1;
  IF FOUND THEN
    SELECT * INTO v_existing_plan FROM public.subscription_plans WHERE id = v_existing.plan_id;
    RETURN QUERY SELECT
      (v_existing.usage_status IN ('reserved', 'succeeded')),
      'IDEMPOTENT_REPLAY'::text,
      v_existing.id,
      COALESCE(v_existing_plan.code, 'free'),
      0, COALESCE(v_existing_plan.ai_daily_limit, 0),
      0, COALESCE(v_existing_plan.ai_monthly_limit, 0);
    RETURN;
  END IF;

  -- 2. Quyền lợi tập trung (cá nhân / nhóm / override / trial) + nguồn quota duy nhất
  v_ctx := public.fn_v2_entitlement_core(p_user_id, v_now);
  v_source := v_ctx ->> 'quota_source';
  v_tier := (v_ctx ->> 'effective_tier_level')::integer;
  v_plan_code := v_ctx ->> 'effective_plan_code';
  v_plan_id := (v_ctx ->> 'effective_plan_id')::uuid;
  v_daily_limit := COALESCE((v_ctx ->> 'effective_ai_daily_limit')::integer, 0);
  v_monthly_limit := COALESCE((v_ctx ->> 'effective_ai_monthly_limit')::integer, 0);

  -- 3. Quyền feature theo cấp hiệu lực (kế thừa lũy tiến như cũ)
  SELECT EXISTS (
    SELECT 1
    FROM public.plan_features pf
    JOIN public.subscription_plans sp ON sp.id = pf.plan_id
    WHERE sp.tier_level <= v_tier
      AND pf.feature_code = p_feature_code
      AND pf.enabled = true
      AND NOT EXISTS (
        SELECT 1 FROM public.plan_features pf_deny
        JOIN public.subscription_plans sp_deny ON sp_deny.id = pf_deny.plan_id
        WHERE sp_deny.tier_level <= v_tier AND sp_deny.tier_level > sp.tier_level
          AND pf_deny.feature_code = pf.feature_code AND pf_deny.enabled = false
      )
  ) INTO v_has_feature;

  IF NOT v_has_feature THEN
    RETURN QUERY SELECT false, 'FEATURE_NOT_IN_PLAN'::text, NULL::uuid, v_plan_code, 0, v_daily_limit, 0, v_monthly_limit;
    RETURN;
  END IF;

  -- 4. NHÁNH TRIAL (giữ nguyên hành vi Migration 15)
  IF v_source = 'trial' THEN
    SELECT * INTO v_trial FROM public.trial_grants WHERE id = (v_ctx ->> 'trial_grant_id')::uuid;
    PERFORM pg_advisory_xact_lock(hashtextextended('eduflow_trial_global_budget', 20261130));
    SELECT * INTO v_cfg FROM public.trial_program_config WHERE id = 'default';

    IF COALESCE(v_cfg.emergency_stop, false) THEN
      RETURN QUERY SELECT false, 'TRIAL_BUDGET_PAUSED'::text, NULL::uuid, v_plan_code, 0, v_trial.ai_quota_limit, 0, v_trial.ai_quota_limit;
      RETURN;
    END IF;

    SELECT COALESCE(SUM(au.units_consumed), 0)::integer INTO v_trial_used
    FROM public.ai_usage au
    WHERE au.user_id = p_user_id
      AND au.usage_status IN ('reserved', 'succeeded')
      AND ((au.metadata ->> 'trial_grant_id') = v_trial.id::text
           OR (au.created_at >= v_trial.starts_at AND au.created_at <= v_trial.expires_at));

    IF (v_trial_used + p_units) > v_trial.ai_quota_limit THEN
      RETURN QUERY SELECT false, 'TRIAL_QUOTA_EXCEEDED'::text, NULL::uuid, v_plan_code, v_trial_used, v_trial.ai_quota_limit, v_trial_used, v_trial.ai_quota_limit;
      RETURN;
    END IF;

    SELECT COALESCE(SUM(au.units_consumed), 0)::integer INTO v_global_trial_units_today
    FROM public.ai_usage au
    WHERE au.usage_date = v_today AND au.usage_status IN ('reserved', 'succeeded')
      AND (au.metadata ->> 'entitlement_source') = 'plus_trial';

    SELECT COALESCE(SUM(au.units_consumed), 0)::integer INTO v_global_trial_units_month
    FROM public.ai_usage au
    WHERE au.usage_month = v_month AND au.usage_status IN ('reserved', 'succeeded')
      AND (au.metadata ->> 'entitlement_source') = 'plus_trial';

    IF (v_global_trial_units_today + p_units) > COALESCE(v_cfg.max_trial_ai_units_per_day, 400)
       OR ((v_global_trial_units_today + p_units) * COALESCE(v_cfg.estimated_cost_per_ai_unit_vnd, 350)) > COALESCE(v_cfg.daily_ai_budget_vnd, 200000)
       OR ((v_global_trial_units_month + p_units) * COALESCE(v_cfg.estimated_cost_per_ai_unit_vnd, 350)) > COALESCE(v_cfg.monthly_ai_budget_vnd, 3000000)
    THEN
      RETURN QUERY SELECT false, 'TRIAL_GLOBAL_BUDGET_EXCEEDED'::text, NULL::uuid, v_plan_code, v_trial_used, v_trial.ai_quota_limit, v_trial_used, v_trial.ai_quota_limit;
      RETURN;
    END IF;

    v_final_meta := COALESCE(p_metadata, '{}'::jsonb) || jsonb_build_object(
      'entitlement_source', 'plus_trial', 'trial_grant_id', v_trial.id,
      'base_plan_code', 'free', 'effective_plan_code', v_plan_code
    );

    INSERT INTO public.ai_usage (user_id, plan_id, feature_code, request_id, usage_status, units_consumed, usage_date, usage_month, metadata, quota_source)
    VALUES (p_user_id, v_plan_id, p_feature_code, p_request_id, 'reserved', p_units, v_today, v_month, v_final_meta, 'trial')
    RETURNING id INTO v_inserted_id;

    RETURN QUERY SELECT true, 'RESERVED'::text, v_inserted_id, v_plan_code,
      (v_trial_used + p_units), v_trial.ai_quota_limit, (v_trial_used + p_units), v_trial.ai_quota_limit;
    RETURN;
  END IF;

  -- 5. Lượt đã dùng của CHÍNH người dùng (mọi nguồn) -> không reset khi đổi nguồn
  SELECT COALESCE(SUM(au.units_consumed), 0)::integer INTO v_daily_used
  FROM public.ai_usage au
  WHERE au.user_id = p_user_id AND au.usage_date = v_today AND au.usage_status IN ('reserved', 'succeeded');

  SELECT COALESCE(SUM(au.units_consumed), 0)::integer INTO v_monthly_used
  FROM public.ai_usage au
  WHERE au.user_id = p_user_id AND au.usage_month = v_month AND au.usage_status IN ('reserved', 'succeeded');

  -- 6. NHÁNH NHÓM
  IF v_source = 'group' THEN
    v_group := v_ctx -> 'group';
    v_group_id := (v_group ->> 'group_id')::uuid;
    v_limits := v_group -> 'limits';

    -- Khóa tuần tự theo nhóm: N request đồng thời của cả nhóm được xét lần lượt
    PERFORM pg_advisory_xact_lock(hashtextextended('eduflow_group_quota:' || v_group_id::text, 20261214));

    -- 6a. Rate limit (đếm mọi lượt tạo trong 60 giây, kể cả lượt lỗi -> chống spam)
    SELECT count(*)::integer INTO v_recent FROM public.ai_usage au
    WHERE au.user_id = p_user_id AND au.created_at > v_now - interval '60 seconds';
    IF v_recent >= COALESCE((v_limits ->> 'member_rate_limit_per_minute')::integer, 4) THEN
      RETURN QUERY SELECT false, 'RATE_LIMITED'::text, NULL::uuid, v_plan_code, v_daily_used, v_daily_limit, v_monthly_used, v_monthly_limit;
      RETURN;
    END IF;

    SELECT count(*)::integer INTO v_recent FROM public.ai_usage au
    WHERE au.group_id = v_group_id AND au.created_at > v_now - interval '60 seconds';
    IF v_recent >= COALESCE((v_limits ->> 'group_rate_limit_per_minute')::integer, 8) THEN
      RETURN QUERY SELECT false, 'GROUP_RATE_LIMITED'::text, NULL::uuid, v_plan_code, v_daily_used, v_daily_limit, v_monthly_used, v_monthly_limit;
      RETURN;
    END IF;

    -- 6b. Số tác vụ AI đang chạy (reserved chưa quá hạn treo 10 phút)
    SELECT count(*)::integer INTO v_running FROM public.ai_usage au
    WHERE au.user_id = p_user_id AND au.usage_status = 'reserved' AND au.created_at > v_now - interval '10 minutes';
    IF v_running >= COALESCE((v_limits ->> 'member_max_concurrent')::integer, 2) THEN
      RETURN QUERY SELECT false, 'TOO_MANY_CONCURRENT'::text, NULL::uuid, v_plan_code, v_daily_used, v_daily_limit, v_monthly_used, v_monthly_limit;
      RETURN;
    END IF;

    SELECT count(*)::integer INTO v_running FROM public.ai_usage au
    WHERE au.group_id = v_group_id AND au.usage_status = 'reserved' AND au.created_at > v_now - interval '10 minutes';
    IF v_running >= COALESCE((v_limits ->> 'group_max_concurrent')::integer, 3) THEN
      RETURN QUERY SELECT false, 'GROUP_TOO_MANY_CONCURRENT'::text, NULL::uuid, v_plan_code, v_daily_used, v_daily_limit, v_monthly_used, v_monthly_limit;
      RETURN;
    END IF;

    -- 6c. Quota từng thành viên
    IF (v_daily_used + p_units) > v_daily_limit THEN
      RETURN QUERY SELECT false, 'DAILY_QUOTA_EXCEEDED'::text, NULL::uuid, v_plan_code, v_daily_used, v_daily_limit, v_monthly_used, v_monthly_limit;
      RETURN;
    END IF;
    IF (v_monthly_used + p_units) > v_monthly_limit THEN
      RETURN QUERY SELECT false, 'MONTHLY_QUOTA_EXCEEDED'::text, NULL::uuid, v_plan_code, v_daily_used, v_daily_limit, v_monthly_used, v_monthly_limit;
      RETURN;
    END IF;

    -- 6d. Quota tổng nhóm
    SELECT COALESCE(SUM(au.units_consumed), 0)::integer INTO v_g_daily_used FROM public.ai_usage au
    WHERE au.group_id = v_group_id AND au.usage_date = v_today AND au.usage_status IN ('reserved', 'succeeded');
    SELECT COALESCE(SUM(au.units_consumed), 0)::integer INTO v_g_monthly_used FROM public.ai_usage au
    WHERE au.group_id = v_group_id AND au.usage_month = v_month AND au.usage_status IN ('reserved', 'succeeded');

    IF (v_g_daily_used + p_units) > COALESCE((v_limits ->> 'group_ai_daily_limit')::integer, 0) THEN
      RETURN QUERY SELECT false, 'GROUP_DAILY_QUOTA_EXCEEDED'::text, NULL::uuid, v_plan_code,
        v_g_daily_used, COALESCE((v_limits ->> 'group_ai_daily_limit')::integer, 0), v_g_monthly_used, COALESCE((v_limits ->> 'group_ai_monthly_limit')::integer, 0);
      RETURN;
    END IF;
    IF (v_g_monthly_used + p_units) > COALESCE((v_limits ->> 'group_ai_monthly_limit')::integer, 0) THEN
      RETURN QUERY SELECT false, 'GROUP_MONTHLY_QUOTA_EXCEEDED'::text, NULL::uuid, v_plan_code,
        v_g_daily_used, COALESCE((v_limits ->> 'group_ai_daily_limit')::integer, 0), v_g_monthly_used, COALESCE((v_limits ->> 'group_ai_monthly_limit')::integer, 0);
      RETURN;
    END IF;

    -- 6e. Giới hạn theo công cụ (nếu Admin cấu hình)
    v_feature_cap := NULLIF(v_limits -> 'feature_monthly_caps' ->> p_feature_code, '')::integer;
    IF v_feature_cap IS NOT NULL THEN
      SELECT COALESCE(SUM(au.units_consumed), 0)::integer INTO v_feature_used FROM public.ai_usage au
      WHERE au.group_id = v_group_id AND au.usage_month = v_month AND au.feature_code = p_feature_code
        AND au.usage_status IN ('reserved', 'succeeded');
      IF (v_feature_used + p_units) > v_feature_cap THEN
        RETURN QUERY SELECT false, 'FEATURE_QUOTA_EXCEEDED'::text, NULL::uuid, v_plan_code, v_feature_used, v_feature_cap, v_feature_used, v_feature_cap;
        RETURN;
      END IF;
    END IF;

    v_final_meta := COALESCE(p_metadata, '{}'::jsonb) || jsonb_build_object(
      'entitlement_source', 'group_subscription',
      'group_id', v_group_id,
      'group_role', v_ctx ->> 'group_role',
      'base_plan_code', v_ctx ->> 'base_plan_code',
      'effective_plan_code', v_plan_code
    );

    INSERT INTO public.ai_usage (user_id, plan_id, feature_code, request_id, usage_status, units_consumed, usage_date, usage_month, metadata, quota_source, group_id)
    VALUES (p_user_id, v_plan_id, p_feature_code, p_request_id, 'reserved', p_units, v_today, v_month, v_final_meta, 'group', v_group_id)
    RETURNING id INTO v_inserted_id;

    RETURN QUERY SELECT true, 'RESERVED'::text, v_inserted_id, v_plan_code,
      (v_daily_used + p_units), v_daily_limit, (v_monthly_used + p_units), v_monthly_limit;
    RETURN;
  END IF;

  -- 7. NHÁNH CÁ NHÂN / OVERRIDE (giữ nguyên quota 8/40, 25/180). Rate limit cá nhân TẮT mặc định.
  SELECT value INTO v_rl FROM public.system_settings WHERE key = 'ai_personal_rate_limits';
  IF COALESCE((v_rl ->> 'enabled')::boolean, false) THEN
    SELECT count(*)::integer INTO v_recent FROM public.ai_usage au
    WHERE au.user_id = p_user_id AND au.created_at > v_now - interval '60 seconds';
    IF v_recent >= GREATEST(1, COALESCE((v_rl ->> 'per_minute')::integer, 6)) THEN
      RETURN QUERY SELECT false, 'RATE_LIMITED'::text, NULL::uuid, v_plan_code, v_daily_used, v_daily_limit, v_monthly_used, v_monthly_limit;
      RETURN;
    END IF;
    SELECT count(*)::integer INTO v_running FROM public.ai_usage au
    WHERE au.user_id = p_user_id AND au.usage_status = 'reserved' AND au.created_at > v_now - interval '10 minutes';
    IF v_running >= GREATEST(1, COALESCE((v_rl ->> 'max_concurrent')::integer, 2)) THEN
      RETURN QUERY SELECT false, 'TOO_MANY_CONCURRENT'::text, NULL::uuid, v_plan_code, v_daily_used, v_daily_limit, v_monthly_used, v_monthly_limit;
      RETURN;
    END IF;
  END IF;

  IF (v_daily_used + p_units) > v_daily_limit THEN
    RETURN QUERY SELECT false, 'DAILY_QUOTA_EXCEEDED'::text, NULL::uuid, v_plan_code, v_daily_used, v_daily_limit, v_monthly_used, v_monthly_limit;
    RETURN;
  END IF;
  IF (v_monthly_used + p_units) > v_monthly_limit THEN
    RETURN QUERY SELECT false, 'MONTHLY_QUOTA_EXCEEDED'::text, NULL::uuid, v_plan_code, v_daily_used, v_daily_limit, v_monthly_used, v_monthly_limit;
    RETURN;
  END IF;

  v_final_meta := COALESCE(p_metadata, '{}'::jsonb) || jsonb_build_object(
    'entitlement_source', CASE WHEN v_source = 'override' THEN 'admin_override' ELSE 'paid_subscription' END,
    'base_plan_code', v_ctx ->> 'base_plan_code',
    'effective_plan_code', v_plan_code
  );
  IF v_source = 'override' THEN
    v_final_meta := v_final_meta || jsonb_build_object('entitlement_override_id', v_ctx ->> 'override_id');
  END IF;

  INSERT INTO public.ai_usage (user_id, plan_id, feature_code, request_id, usage_status, units_consumed, usage_date, usage_month, metadata, quota_source)
  VALUES (p_user_id, v_plan_id, p_feature_code, p_request_id, 'reserved', p_units, v_today, v_month, v_final_meta,
          CASE WHEN v_source IN ('personal', 'override', 'free') THEN v_source ELSE 'personal' END)
  RETURNING id INTO v_inserted_id;

  RETURN QUERY SELECT true, 'RESERVED'::text, v_inserted_id, v_plan_code,
    (v_daily_used + p_units), v_daily_limit, (v_monthly_used + p_units), v_monthly_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_reserve_ai_quota(uuid, text, uuid, integer, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_reserve_ai_quota(uuid, text, uuid, integer, jsonb) TO service_role;

-- ==============================================================================
-- 8. get_my_ai_usage(): giữ chữ ký; trial giữ nguyên; nhóm trả số liệu cấp thành viên
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.get_my_ai_usage()
RETURNS TABLE (
  user_id uuid,
  effective_plan_code text,
  quota_timezone text,
  usage_date date,
  usage_month text,
  daily_limit integer,
  daily_used integer,
  daily_remaining integer,
  monthly_limit integer,
  monthly_used integer,
  monthly_remaining integer
)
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
  v_ctx jsonb;
  v_daily_used integer := 0;
  v_monthly_used integer := 0;
  v_trial_used integer := 0;
  v_trial public.trial_grants%ROWTYPE;
  v_dl integer;
  v_ml integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Yêu cầu đăng nhập để xem hạn mức AI.' USING ERRCODE = '28000';
  END IF;

  v_ctx := public.fn_v2_entitlement_core(v_uid, v_now);
  v_dl := COALESCE((v_ctx ->> 'effective_ai_daily_limit')::integer, 0);
  v_ml := COALESCE((v_ctx ->> 'effective_ai_monthly_limit')::integer, 0);

  IF v_ctx ->> 'quota_source' = 'trial' THEN
    SELECT * INTO v_trial FROM public.trial_grants WHERE id = (v_ctx ->> 'trial_grant_id')::uuid;
    SELECT COALESCE(SUM(au.units_consumed), 0)::integer INTO v_trial_used
    FROM public.ai_usage au
    WHERE au.user_id = v_uid AND au.usage_status IN ('reserved', 'succeeded')
      AND ((au.metadata ->> 'trial_grant_id') = v_trial.id::text
           OR (au.created_at >= v_trial.starts_at AND au.created_at <= v_trial.expires_at));
    RETURN QUERY SELECT v_uid, v_ctx ->> 'effective_plan_code', 'Asia/Ho_Chi_Minh'::text, v_today, v_month,
      v_trial.ai_quota_limit, v_trial_used, GREATEST(0, v_trial.ai_quota_limit - v_trial_used),
      v_trial.ai_quota_limit, v_trial_used, GREATEST(0, v_trial.ai_quota_limit - v_trial_used);
    RETURN;
  END IF;

  SELECT COALESCE(SUM(au.units_consumed), 0)::integer INTO v_daily_used
  FROM public.ai_usage au
  WHERE au.user_id = v_uid AND au.usage_date = v_today AND au.usage_status IN ('reserved', 'succeeded');
  SELECT COALESCE(SUM(au.units_consumed), 0)::integer INTO v_monthly_used
  FROM public.ai_usage au
  WHERE au.user_id = v_uid AND au.usage_month = v_month AND au.usage_status IN ('reserved', 'succeeded');

  RETURN QUERY SELECT v_uid, v_ctx ->> 'effective_plan_code', 'Asia/Ho_Chi_Minh'::text, v_today, v_month,
    v_dl, v_daily_used, GREATEST(0, v_dl - v_daily_used),
    v_ml, v_monthly_used, GREATEST(0, v_ml - v_monthly_used);
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_ai_usage() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_ai_usage() TO authenticated;

-- ==============================================================================
-- 9. get_my_quota_status(): tổng hợp quyền lợi + nguồn quota + quota nhóm (cho UI giáo viên)
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.get_my_quota_status()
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
  v_ctx jsonb;
  v_usage record;
  v_group jsonb;
  v_gid uuid;
  v_g_daily integer := 0;
  v_g_monthly integer := 0;
  v_next_day timestamptz;
  v_next_month timestamptz;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000';
  END IF;

  v_ctx := public.fn_v2_entitlement_core(v_uid, v_now);
  SELECT * INTO v_usage FROM public.get_my_ai_usage() LIMIT 1;

  v_next_day := ((v_today + 1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh');
  v_next_month := ((date_trunc('month', v_today::timestamp) + interval '1 month') AT TIME ZONE 'Asia/Ho_Chi_Minh');

  v_group := v_ctx -> 'group';
  IF v_group IS NOT NULL AND jsonb_typeof(v_group) = 'object' THEN
    v_gid := (v_group ->> 'group_id')::uuid;
    SELECT COALESCE(SUM(units_consumed), 0)::integer INTO v_g_daily FROM public.ai_usage
    WHERE group_id = v_gid AND usage_date = v_today AND usage_status IN ('reserved', 'succeeded');
    SELECT COALESCE(SUM(units_consumed), 0)::integer INTO v_g_monthly FROM public.ai_usage
    WHERE group_id = v_gid AND usage_month = v_month AND usage_status IN ('reserved', 'succeeded');
  END IF;

  RETURN jsonb_build_object(
    'quota_source', v_ctx ->> 'quota_source',
    'effective_plan_code', v_ctx ->> 'effective_plan_code',
    'group_role', v_ctx ->> 'group_role',
    'group_id', v_gid,
    'timezone', 'Asia/Ho_Chi_Minh',
    'daily_resets_at', v_next_day,
    'monthly_resets_at', v_next_month,
    'member', jsonb_build_object(
      'daily_limit', v_usage.daily_limit, 'daily_used', v_usage.daily_used, 'daily_remaining', v_usage.daily_remaining,
      'monthly_limit', v_usage.monthly_limit, 'monthly_used', v_usage.monthly_used, 'monthly_remaining', v_usage.monthly_remaining
    ),
    'group', CASE WHEN v_gid IS NULL THEN NULL ELSE jsonb_build_object(
      'daily_limit', (v_group -> 'limits' ->> 'group_ai_daily_limit')::integer,
      'daily_used', v_g_daily,
      'daily_remaining', GREATEST(0, (v_group -> 'limits' ->> 'group_ai_daily_limit')::integer - v_g_daily),
      'monthly_limit', (v_group -> 'limits' ->> 'group_ai_monthly_limit')::integer,
      'monthly_used', v_g_monthly,
      'monthly_remaining', GREATEST(0, (v_group -> 'limits' ->> 'group_ai_monthly_limit')::integer - v_g_monthly)
    ) END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_quota_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_quota_status() TO authenticated;

-- ==============================================================================
-- 10. QUẢN LÝ NHÓM, LỜI MỜI, THÀNH VIÊN (authenticated, tự kiểm tra auth.uid())
--     Thứ tự khóa thống nhất: subscription_groups (FOR UPDATE) -> invitation/member rows.
--     Số chỗ được kiểm tra SAU khi khóa hàng nhóm -> không thể vượt seat_limit khi đồng thời.
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.fn_v2_group_policy()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'invite_ttl_hours', 72,
    'max_member_removals_per_30_days', 3,
    'max_group_joins_per_user_per_30_days', 2,
    'rejoin_cooldown_hours', 24,
    'max_invitations_per_day', 10
  ) || COALESCE((SELECT value FROM public.system_settings WHERE key = 'group_membership_policy'), '{}'::jsonb);
$$;
REVOKE ALL ON FUNCTION public.fn_v2_group_policy() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_v2_group_policy() TO service_role;

CREATE OR REPLACE FUNCTION public.fn_v2_hash_invite_token(p_token text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT encode(sha256(convert_to(btrim(COALESCE(p_token, '')), 'UTF8')), 'hex');
$$;
REVOKE ALL ON FUNCTION public.fn_v2_hash_invite_token(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_v2_hash_invite_token(text) TO service_role;

CREATE OR REPLACE FUNCTION public.fn_v2_log_group_event(
  p_group_id uuid, p_event_type text, p_actor_type text, p_actor_user_id uuid,
  p_target_user_id uuid DEFAULT NULL, p_invitation_id uuid DEFAULT NULL, p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  INSERT INTO public.subscription_group_events (group_id, event_type, actor_type, actor_user_id, target_user_id, invitation_id, metadata)
  VALUES (p_group_id, p_event_type, p_actor_type, p_actor_user_id, p_target_user_id, p_invitation_id, COALESCE(p_metadata, '{}'::jsonb));
$$;
REVOKE ALL ON FUNCTION public.fn_v2_log_group_event(uuid, text, text, uuid, uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_v2_log_group_event(uuid, text, text, uuid, uuid, uuid, jsonb) TO service_role;

-- 10.1 Xem nhóm của tôi (chủ nhóm thấy email + usage từng thành viên; thành viên chỉ thấy tên + usage của mình)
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
  v_mem public.subscription_group_members%ROWTYPE;
  v_g public.subscription_groups%ROWTYPE;
  v_state jsonb;
  v_is_owner boolean;
  v_members jsonb;
  v_invites jsonb := '[]'::jsonb;
  v_active_count integer;
  v_g_daily integer;
  v_g_monthly integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_mem FROM public.subscription_group_members WHERE user_id = v_uid AND status = 'active' LIMIT 1;
  IF NOT FOUND THEN
    -- Chủ nhóm có nhóm chưa lưu trữ (VD: nhóm hết hạn) vẫn xem được để gia hạn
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

  SELECT COALESCE(SUM(units_consumed), 0)::integer INTO v_g_daily FROM public.ai_usage
  WHERE group_id = v_g.id AND usage_date = v_today AND usage_status IN ('reserved', 'succeeded');
  SELECT COALESCE(SUM(units_consumed), 0)::integer INTO v_g_monthly FROM public.ai_usage
  WHERE group_id = v_g.id AND usage_month = v_month AND usage_status IN ('reserved', 'succeeded');

  SELECT COALESCE(jsonb_agg(x ORDER BY (x ->> 'role') DESC, (x ->> 'joined_at')), '[]'::jsonb) INTO v_members
  FROM (
    SELECT jsonb_build_object(
      'user_id', CASE WHEN v_is_owner OR m.user_id = v_uid THEN m.user_id ELSE NULL END,
      'display_name', COALESCE(NULLIF(btrim(pr.full_name), ''), 'Giáo viên'),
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
    LEFT JOIN public.profiles pr ON pr.id = m.user_id
    LEFT JOIN auth.users au ON au.id = m.user_id
    WHERE m.group_id = v_g.id AND m.status = 'active'
  ) s;

  IF v_is_owner THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id', i.id, 'invited_email', i.invited_email, 'expires_at', i.expires_at, 'created_at', i.created_at
    ) ORDER BY i.created_at DESC), '[]'::jsonb) INTO v_invites
    FROM public.subscription_group_invitations i
    WHERE i.group_id = v_g.id AND i.status = 'pending' AND i.expires_at > v_now;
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
    'owner_name', (SELECT COALESCE(NULLIF(btrim(full_name), ''), 'Chủ nhóm') FROM public.profiles WHERE id = v_g.owner_user_id),
    'members', v_members,
    'invitations', v_invites,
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

-- 10.2 Đổi tên nhóm (chỉ chủ nhóm)
CREATE OR REPLACE FUNCTION public.rename_my_group(p_name text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_g public.subscription_groups%ROWTYPE;
  v_name text := btrim(regexp_replace(COALESCE(p_name, ''), '\s+', ' ', 'g'));
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000'; END IF;
  IF char_length(v_name) < 2 OR char_length(v_name) > 80 THEN
    RAISE EXCEPTION 'INVALID_GROUP_NAME: Tên nhóm cần từ 2 đến 80 ký tự.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_g FROM public.subscription_groups WHERE owner_user_id = v_uid AND status <> 'archived' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'GROUP_OWNER_REQUIRED: Chỉ chủ nhóm được đổi tên nhóm.' USING ERRCODE = '42501'; END IF;

  UPDATE public.subscription_groups SET name = v_name WHERE id = v_g.id;
  PERFORM public.fn_v2_log_group_event(v_g.id, 'group_renamed', 'owner', v_uid, NULL, NULL,
    jsonb_build_object('from', v_g.name, 'to', v_name));
  RETURN jsonb_build_object('ok', true, 'name', v_name);
END;
$$;
REVOKE ALL ON FUNCTION public.rename_my_group(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rename_my_group(text) TO authenticated;

-- 10.3 Tạo lời mời (token ngẫu nhiên 244 bit, chỉ lưu SHA-256, trả token gốc DUY NHẤT 1 lần)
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
  v_pending integer;
  v_today_count integer;
  v_token text;
  v_inv_id uuid;
  v_expires timestamptz;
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

  UPDATE public.subscription_group_invitations SET status = 'expired'
  WHERE group_id = v_g.id AND status = 'pending' AND expires_at <= v_now;

  SELECT count(*)::integer INTO v_active FROM public.subscription_group_members WHERE group_id = v_g.id AND status = 'active';
  SELECT count(*)::integer INTO v_pending FROM public.subscription_group_invitations WHERE group_id = v_g.id AND status = 'pending';

  IF v_active >= v_g.seat_limit THEN
    RAISE EXCEPTION 'GROUP_FULL: Nhóm đã đủ % tài khoản.', v_g.seat_limit USING ERRCODE = '54000';
  END IF;
  IF v_pending >= (v_g.seat_limit - v_active) THEN
    RAISE EXCEPTION 'PENDING_INVITES_FILL_SEATS: Các chỗ trống đã có lời mời đang chờ. Hãy hủy lời mời cũ trước.' USING ERRCODE = '54000';
  END IF;

  SELECT count(*)::integer INTO v_today_count FROM public.subscription_group_invitations
  WHERE group_id = v_g.id AND created_at > v_now - interval '24 hours';
  IF v_today_count >= COALESCE((v_policy ->> 'max_invitations_per_day')::integer, 10) THEN
    RAISE EXCEPTION 'RATE_LIMITED: Đã tạo quá nhiều lời mời trong 24 giờ.' USING ERRCODE = '54000';
  END IF;

  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  v_expires := v_now + make_interval(hours => GREATEST(1, LEAST(168, COALESCE((v_policy ->> 'invite_ttl_hours')::integer, 72))));

  INSERT INTO public.subscription_group_invitations (group_id, token_hash, invited_email, status, created_by, expires_at, created_at)
  VALUES (v_g.id, public.fn_v2_hash_invite_token(v_token), v_email, 'pending', v_uid, v_expires, v_now)
  RETURNING id INTO v_inv_id;

  PERFORM public.fn_v2_log_group_event(v_g.id, 'invitation_created', 'owner', v_uid, NULL, v_inv_id,
    jsonb_build_object('email_restricted', v_email IS NOT NULL, 'expires_at', v_expires));

  RETURN jsonb_build_object('ok', true, 'invitation_id', v_inv_id, 'token', v_token, 'expires_at', v_expires, 'invited_email', v_email);
END;
$$;
REVOKE ALL ON FUNCTION public.create_group_invitation(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_group_invitation(text) TO authenticated;

-- 10.4 Thu hồi lời mời (chỉ chủ nhóm)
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
  IF v_inv.status <> 'pending' THEN
    RETURN jsonb_build_object('ok', true, 'status', v_inv.status);
  END IF;

  UPDATE public.subscription_group_invitations SET status = 'revoked', revoked_at = timezone('utc'::text, now()) WHERE id = v_inv.id;
  PERFORM public.fn_v2_log_group_event(v_g.id, 'invitation_revoked', 'owner', v_uid, NULL, v_inv.id, '{}'::jsonb);
  RETURN jsonb_build_object('ok', true, 'status', 'revoked');
END;
$$;
REVOKE ALL ON FUNCTION public.revoke_group_invitation(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_group_invitation(uuid) TO authenticated;

-- 10.5 Xem trước lời mời (không trả email của bất kỳ ai)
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
  v_inv public.subscription_group_invitations%ROWTYPE;
  v_g public.subscription_groups%ROWTYPE;
  v_state jsonb;
  v_active integer;
  v_my_email text;
  v_code text := 'OK';
  v_my_group uuid;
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
  SELECT lower(email) INTO v_my_email FROM auth.users WHERE id = v_uid;
  SELECT group_id INTO v_my_group FROM public.subscription_group_members WHERE user_id = v_uid AND status = 'active' LIMIT 1;

  IF v_inv.status = 'accepted' THEN v_code := 'INVITE_ALREADY_USED';
  ELSIF v_inv.status = 'revoked' THEN v_code := 'INVITE_REVOKED';
  ELSIF v_inv.status = 'declined' THEN v_code := 'INVITE_DECLINED';
  ELSIF v_inv.status = 'expired' OR v_inv.expires_at <= v_now THEN v_code := 'INVITE_EXPIRED';
  ELSIF NOT COALESCE((v_state ->> 'is_active')::boolean, false) THEN v_code := 'GROUP_NOT_ACTIVE';
  ELSIF v_g.owner_user_id = v_uid THEN v_code := 'CANNOT_JOIN_OWN_GROUP';
  ELSIF v_my_group = v_g.id THEN v_code := 'ALREADY_MEMBER';
  ELSIF v_my_group IS NOT NULL THEN v_code := 'ALREADY_IN_OTHER_GROUP';
  ELSIF v_inv.invited_email IS NOT NULL AND v_inv.invited_email IS DISTINCT FROM v_my_email THEN v_code := 'INVITE_EMAIL_MISMATCH';
  ELSIF v_active >= v_g.seat_limit THEN v_code := 'GROUP_FULL';
  END IF;

  RETURN jsonb_build_object(
    'valid', v_code = 'OK',
    'code', v_code,
    'group_name', v_g.name,
    'owner_name', (SELECT COALESCE(NULLIF(btrim(full_name), ''), 'Chủ nhóm') FROM public.profiles WHERE id = v_g.owner_user_id),
    'plan_code', v_state ->> 'plan_code',
    'plan_name', v_state ->> 'plan_name',
    'expires_at', v_state ->> 'expires_at',
    'seats_used', v_active,
    'seat_limit', v_g.seat_limit,
    'invite_expires_at', v_inv.expires_at,
    'email_restricted', v_inv.invited_email IS NOT NULL,
    'has_personal_paid_plan', EXISTS (
      SELECT 1 FROM public.user_subscriptions s
      WHERE s.user_id = v_uid AND s.status IN ('active', 'grace_period') AND s.source = 'payment'
        AND (s.expires_at IS NULL OR s.expires_at > v_now)
    )
  );
END;
$$;
REVOKE ALL ON FUNCTION public.preview_group_invitation(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.preview_group_invitation(text) TO authenticated;

-- 10.6 Chấp nhận lời mời (khóa hàng nhóm -> kiểm tra số chỗ -> thêm thành viên; token dùng 1 lần)
CREATE OR REPLACE FUNCTION public.accept_group_invitation(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_now timestamptz := timezone('utc'::text, now());
  v_hash text;
  v_inv_peek public.subscription_group_invitations%ROWTYPE;
  v_inv public.subscription_group_invitations%ROWTYPE;
  v_g public.subscription_groups%ROWTYPE;
  v_state jsonb;
  v_policy jsonb := public.fn_v2_group_policy();
  v_my_email text;
  v_existing public.subscription_group_members%ROWTYPE;
  v_active integer;
  v_joins integer;
  v_last_end timestamptz;
  v_member_id uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000'; END IF;
  IF p_token IS NULL OR btrim(p_token) !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'INVITE_NOT_FOUND: Lời mời không hợp lệ.' USING ERRCODE = 'P0002';
  END IF;
  v_hash := public.fn_v2_hash_invite_token(p_token);

  SELECT * INTO v_inv_peek FROM public.subscription_group_invitations WHERE token_hash = v_hash;
  IF NOT FOUND THEN RAISE EXCEPTION 'INVITE_NOT_FOUND: Lời mời không hợp lệ.' USING ERRCODE = 'P0002'; END IF;

  -- Khóa nhóm trước (cùng thứ tự với chủ nhóm) rồi khóa lời mời
  SELECT * INTO v_g FROM public.subscription_groups WHERE id = v_inv_peek.group_id FOR UPDATE;
  SELECT * INTO v_inv FROM public.subscription_group_invitations WHERE id = v_inv_peek.id FOR UPDATE;

  IF v_inv.status = 'accepted' THEN RAISE EXCEPTION 'INVITE_ALREADY_USED: Lời mời đã được sử dụng.' USING ERRCODE = '23505'; END IF;
  IF v_inv.status = 'revoked' THEN RAISE EXCEPTION 'INVITE_REVOKED: Lời mời đã bị hủy.' USING ERRCODE = '42501'; END IF;
  IF v_inv.status = 'declined' THEN RAISE EXCEPTION 'INVITE_DECLINED: Lời mời đã bị từ chối.' USING ERRCODE = '42501'; END IF;
  IF v_inv.status = 'expired' OR v_inv.expires_at <= v_now THEN
    UPDATE public.subscription_group_invitations SET status = 'expired' WHERE id = v_inv.id AND status = 'pending';
    RAISE EXCEPTION 'INVITE_EXPIRED: Lời mời đã hết hạn.' USING ERRCODE = '42501';
  END IF;

  v_state := public.fn_v2_group_state(v_g.id, v_now);
  IF NOT COALESCE((v_state ->> 'is_active')::boolean, false) THEN
    RAISE EXCEPTION 'GROUP_NOT_ACTIVE: Gói nhóm đã hết hạn hoặc đang tạm khóa.' USING ERRCODE = '42501';
  END IF;
  IF v_g.owner_user_id = v_uid THEN
    RAISE EXCEPTION 'CANNOT_JOIN_OWN_GROUP: Bạn là chủ nhóm này.' USING ERRCODE = '22023';
  END IF;

  SELECT lower(email) INTO v_my_email FROM auth.users WHERE id = v_uid;
  IF v_inv.invited_email IS NOT NULL AND v_inv.invited_email IS DISTINCT FROM v_my_email THEN
    RAISE EXCEPTION 'INVITE_EMAIL_MISMATCH: Lời mời dành cho tài khoản khác.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_existing FROM public.subscription_group_members WHERE user_id = v_uid AND status = 'active' LIMIT 1;
  IF FOUND THEN
    IF v_existing.group_id = v_g.id THEN
      RAISE EXCEPTION 'ALREADY_MEMBER: Bạn đã là thành viên nhóm này.' USING ERRCODE = '23505';
    END IF;
    RAISE EXCEPTION 'ALREADY_IN_OTHER_GROUP: Bạn đang thuộc một nhóm khác. Hãy rời nhóm đó trước.' USING ERRCODE = '23505';
  END IF;

  SELECT count(*)::integer INTO v_joins FROM public.subscription_group_members
  WHERE user_id = v_uid AND role = 'member' AND joined_at > v_now - interval '30 days';
  IF v_joins >= COALESCE((v_policy ->> 'max_group_joins_per_user_per_30_days')::integer, 2) THEN
    RAISE EXCEPTION 'JOIN_LIMIT_REACHED: Tài khoản đã tham gia nhóm quá số lần cho phép trong 30 ngày.' USING ERRCODE = '54000';
  END IF;

  SELECT max(ended_at) INTO v_last_end FROM public.subscription_group_members
  WHERE user_id = v_uid AND group_id = v_g.id AND status IN ('removed', 'left');
  IF v_last_end IS NOT NULL
     AND v_last_end > v_now - make_interval(hours => COALESCE((v_policy ->> 'rejoin_cooldown_hours')::integer, 24)) THEN
    RAISE EXCEPTION 'REJOIN_COOLDOWN: Vui lòng thử lại sau.' USING ERRCODE = '54000';
  END IF;

  SELECT count(*)::integer INTO v_active FROM public.subscription_group_members WHERE group_id = v_g.id AND status = 'active';
  IF v_active >= v_g.seat_limit THEN
    RAISE EXCEPTION 'GROUP_FULL: Nhóm đã đủ % tài khoản.', v_g.seat_limit USING ERRCODE = '54000';
  END IF;

  INSERT INTO public.subscription_group_members (group_id, user_id, role, status, invitation_id, joined_at)
  VALUES (v_g.id, v_uid, 'member', 'active', v_inv.id, v_now)
  RETURNING id INTO v_member_id;

  UPDATE public.subscription_group_invitations
  SET status = 'accepted', accepted_by = v_uid, accepted_at = v_now
  WHERE id = v_inv.id;

  PERFORM public.fn_v2_log_group_event(v_g.id, 'invitation_accepted', 'member', v_uid, v_uid, v_inv.id, '{}'::jsonb);
  PERFORM public.fn_v2_log_group_event(v_g.id, 'member_joined', 'member', v_uid, v_uid, v_inv.id,
    jsonb_build_object('seats_used', v_active + 1, 'seat_limit', v_g.seat_limit));

  RETURN jsonb_build_object('ok', true, 'group_id', v_g.id, 'membership_id', v_member_id);
END;
$$;
REVOKE ALL ON FUNCTION public.accept_group_invitation(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_group_invitation(text) TO authenticated;

-- 10.7 Từ chối lời mời (chỉ lời mời gắn đúng email của người dùng; link mở thì không ai "đốt" được)
CREATE OR REPLACE FUNCTION public.decline_group_invitation(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_inv public.subscription_group_invitations%ROWTYPE;
  v_my_email text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000'; END IF;
  IF p_token IS NULL OR btrim(p_token) !~ '^[0-9a-f]{64}$' THEN
    RETURN jsonb_build_object('ok', true, 'status', 'ignored');
  END IF;
  SELECT * INTO v_inv FROM public.subscription_group_invitations WHERE token_hash = public.fn_v2_hash_invite_token(p_token) FOR UPDATE;
  IF NOT FOUND OR v_inv.status <> 'pending' OR v_inv.invited_email IS NULL THEN
    RETURN jsonb_build_object('ok', true, 'status', 'ignored');
  END IF;
  SELECT lower(email) INTO v_my_email FROM auth.users WHERE id = v_uid;
  IF v_inv.invited_email IS DISTINCT FROM v_my_email THEN
    RETURN jsonb_build_object('ok', true, 'status', 'ignored');
  END IF;
  UPDATE public.subscription_group_invitations SET status = 'declined', declined_at = timezone('utc'::text, now()) WHERE id = v_inv.id;
  PERFORM public.fn_v2_log_group_event(v_inv.group_id, 'invitation_declined', 'member', v_uid, v_uid, v_inv.id, '{}'::jsonb);
  RETURN jsonb_build_object('ok', true, 'status', 'declined');
END;
$$;
REVOKE ALL ON FUNCTION public.decline_group_invitation(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decline_group_invitation(text) TO authenticated;

-- 10.8 Chủ nhóm xóa thành viên (giới hạn số lần / 30 ngày chống bán lại chỗ)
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
  WHERE group_id = v_g.id AND event_type = 'member_removed' AND created_at > v_now - interval '30 days';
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

-- 10.9 Thành viên rời nhóm (chủ nhóm không rời được trong phiên bản này)
CREATE OR REPLACE FUNCTION public.leave_my_group()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_peek public.subscription_group_members%ROWTYPE;
  v_m public.subscription_group_members%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000'; END IF;
  SELECT * INTO v_peek FROM public.subscription_group_members WHERE user_id = v_uid AND status = 'active' LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_IN_GROUP: Bạn chưa thuộc nhóm nào.' USING ERRCODE = 'P0002'; END IF;
  IF v_peek.role = 'owner' THEN RAISE EXCEPTION 'OWNER_CANNOT_LEAVE: Chủ nhóm không thể rời nhóm.' USING ERRCODE = '22023'; END IF;

  PERFORM 1 FROM public.subscription_groups WHERE id = v_peek.group_id FOR UPDATE;
  SELECT * INTO v_m FROM public.subscription_group_members WHERE id = v_peek.id AND status = 'active' FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', true); END IF;

  UPDATE public.subscription_group_members
  SET status = 'left', ended_at = timezone('utc'::text, now()), ended_reason = 'left_by_member', ended_by = v_uid
  WHERE id = v_m.id;
  PERFORM public.fn_v2_log_group_event(v_m.group_id, 'member_left', 'member', v_uid, v_uid, NULL, '{}'::jsonb);
  RETURN jsonb_build_object('ok', true);
END;
$$;
REVOKE ALL ON FUNCTION public.leave_my_group() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leave_my_group() TO authenticated;

-- ==============================================================================
-- 11. KIỂM SOÁT MỞ BÁN THEO PHẠM VI (personal: subscription_plans; group: subscription_group_plans)
--     Mở công khai cần: order_creation_enabled AND is_purchasable AND chu kỳ được mở
--                       (+ với nhóm: quota_status = 'approved').
--     Allowlist cần: còn hạn + đúng gói/chu kỳ/phạm vi + số tiền <= trần + chưa vượt số đơn.
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.fn_v2_check_checkout_permission_v2(
  p_user_id uuid,
  p_plan_code text,
  p_scope text,
  p_billing_cycle text,
  p_final_amount_vnd integer,
  p_now timestamptz DEFAULT NULL
)
RETURNS TABLE (
  checkout_allowed boolean,
  used_allowlist boolean,
  block_code text,
  block_message text,
  order_creation_enabled boolean,
  cycle_purchasable boolean,
  is_purchasable boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := COALESCE(p_now, timezone('utc'::text, now()));
  v_oce boolean := public.fn_v2_is_order_creation_enabled();
  v_plan public.subscription_plans%ROWTYPE;
  v_gcfg public.subscription_group_plans%ROWTYPE;
  v_purchasable boolean := false;
  v_cycles text[];
  v_cycle_ok boolean;
  v_al public.payment_test_allowlist%ROWTYPE;
  v_used integer;
BEGIN
  order_creation_enabled := v_oce;
  checkout_allowed := false;
  used_allowlist := false;

  SELECT * INTO v_plan FROM public.subscription_plans WHERE code = p_plan_code;
  IF p_scope = 'group' THEN
    SELECT * INTO v_gcfg FROM public.subscription_group_plans WHERE plan_id = v_plan.id;
    v_purchasable := COALESCE(v_gcfg.is_purchasable, false) AND COALESCE(v_gcfg.quota_status, '') = 'approved';
    v_cycles := COALESCE(v_gcfg.purchasable_cycles, ARRAY[]::text[]);
  ELSE
    v_purchasable := COALESCE(v_plan.is_purchasable, false);
    v_cycles := COALESCE(v_plan.purchasable_cycles, ARRAY['monthly', 'quarterly', 'yearly']::text[]);
  END IF;
  v_cycle_ok := COALESCE(p_billing_cycle = ANY(v_cycles), false);
  cycle_purchasable := v_cycle_ok;
  is_purchasable := v_purchasable;

  IF v_oce AND v_purchasable AND v_cycle_ok AND COALESCE(p_final_amount_vnd, 0) >= 2000 THEN
    checkout_allowed := true;
    RETURN NEXT;
    RETURN;
  END IF;

  IF p_user_id IS NOT NULL THEN
    SELECT * INTO v_al FROM public.payment_test_allowlist
    WHERE user_id = p_user_id
      AND valid_until > v_now
      AND p_plan_code = ANY(allowed_plan_codes)
      AND p_billing_cycle = ANY(allowed_billing_cycles)
      AND COALESCE(p_scope, 'personal') = ANY(COALESCE(allowed_scopes, ARRAY['personal']::text[]))
      AND COALESCE(p_final_amount_vnd, 0) >= 2000
      AND COALESCE(p_final_amount_vnd, 0) <= max_amount_vnd
    LIMIT 1;

    IF FOUND THEN
      -- Chỉ đếm đơn còn hiệu lực (pending chưa hết hạn) hoặc đã thanh toán / cần đối soát
      SELECT count(*)::integer INTO v_used FROM public.payment_orders
      WHERE user_id = p_user_id AND created_at >= v_al.created_at
        AND (status IN ('paid', 'mismatch_review') OR (status = 'pending' AND expires_at > v_now));
      IF v_used < v_al.max_orders THEN
        checkout_allowed := true;
        used_allowlist := true;
        RETURN NEXT;
        RETURN;
      END IF;
      block_code := 'TEST_ALLOWLIST_LIMIT_REACHED';
      block_message := 'Đã đạt giới hạn số đơn kiểm thử được phê duyệt.';
      RETURN NEXT;
      RETURN;
    END IF;
  END IF;

  IF NOT v_purchasable THEN
    block_code := 'PLAN_NOT_PURCHASABLE';
    block_message := 'Gói dịch vụ chưa mở thanh toán.';
  ELSIF NOT v_oce THEN
    block_code := 'ORDER_CREATION_DISABLED';
    block_message := 'Hệ thống đang tạm dừng tạo đơn mới.';
  ELSIF NOT v_cycle_ok THEN
    block_code := 'CYCLE_NOT_PURCHASABLE';
    block_message := 'Chu kỳ này đang tạm ngưng mở bán.';
  ELSE
    block_code := 'PLAN_NOT_PURCHASABLE';
    block_message := 'Gói dịch vụ chưa mở thanh toán.';
  END IF;
  RETURN NEXT;
END;
$$;
REVOKE ALL ON FUNCTION public.fn_v2_check_checkout_permission_v2(uuid, text, text, text, integer, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_v2_check_checkout_permission_v2(uuid, text, text, text, integer, timestamptz) TO service_role;

-- ==============================================================================
-- 12. BÁO GIÁ HỢP NHẤT (cá nhân + nhóm). Backend là nguồn giá DUY NHẤT.
--     Ma trận hành động (gói hiện tại -> mục tiêu):
--       không có gói trả phí còn hạn          -> new
--       cùng phạm vi, cùng cấp                 -> renewal (nối tiếp hạn)
--       cùng phạm vi, cấp cao hơn              -> upgrade (khấu trừ giá trị thực trả còn lại)
--       cá nhân -> nhóm, cấp >= hiện tại       -> upgrade (khấu trừ; nhóm bắt đầu ngay)
--       cấp thấp hơn (gói trả phí)             -> blocked DOWNGRADE_NOT_SUPPORTED
--       nhóm (còn hạn) -> cá nhân              -> blocked GROUP_TO_PERSONAL_NOT_SUPPORTED
--       đang là thành viên nhóm khác -> nhóm   -> blocked ALREADY_IN_OTHER_GROUP
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.fn_v2_compute_subscription_quote(
  p_user_id uuid,
  p_target_plan_code text,
  p_scope text,
  p_billing_cycle text,
  p_promotion_code text DEFAULT NULL,
  p_promotion_id uuid DEFAULT NULL,
  p_now timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := COALESCE(p_now, timezone('utc'::text, now()));
  v_min_payos_vnd CONSTANT integer := 2000;
  v_scope text := COALESCE(NULLIF(p_scope, ''), 'personal');

  v_target_plan public.subscription_plans%ROWTYPE;
  v_gcfg public.subscription_group_plans%ROWTYPE;
  v_months integer;
  v_base_price integer;
  v_price_m integer;
  v_price_q integer;
  v_price_y integer;
  v_seat_limit integer := 1;
  v_pricing_version text;

  v_curr_sub public.user_subscriptions%ROWTYPE;
  v_curr_plan public.subscription_plans%ROWTYPE;
  v_has_active_base boolean := false;
  v_curr_scope text := 'personal';

  v_ov public.subscription_entitlement_overrides%ROWTYPE;
  v_ov_plan public.subscription_plans%ROWTYPE;
  v_has_active_override boolean := false;

  v_member_of uuid := NULL;
  v_owned_group public.subscription_groups%ROWTYPE;
  v_has_owned_group boolean := false;

  v_action_type text := 'new';
  v_eligible boolean := true;
  v_block_code text := NULL;
  v_message text := NULL;

  v_remaining_seconds numeric := 0;
  v_proration_credit_numeric numeric := 0;
  v_proration_credit_vnd integer := 0;
  v_segments_json jsonb := '[]'::jsonb;
  v_source_order_ids jsonb := '[]'::jsonb;
  v_segment_count integer := 0;
  v_seg record;
  v_seg_total_sec numeric;
  v_seg_rem_sec numeric;
  v_seg_credit_num numeric;

  v_norm_code text := NULLIF(upper(trim(COALESCE(p_promotion_code, ''))), '');
  v_promo public.promotions%ROWTYPE;
  v_has_promo boolean := false;
  v_has_paid_before boolean := false;
  v_promo_calc record;
  v_total_used integer := 0;
  v_user_used integer := 0;
  v_promo_discount_vnd integer := 0;
  v_price_after_promo_vnd integer;
  v_promo_error_code text := NULL;
  v_promo_error_msg text := NULL;

  v_raw_net_vnd integer;
  v_final_amount_vnd integer;
  v_unused_excess_credit_vnd integer := 0;
  v_suggested_cycles jsonb := '[]'::jsonb;
  v_projected_start timestamptz;
  v_projected_end timestamptz;
  v_quote_valid_until timestamptz := v_now + interval '15 minutes';
  v_has_pending_conflict boolean := false;
  v_perm record;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'eligible', false, 'block_code', 'UNAUTHENTICATED', 'message', 'Vui lòng đăng nhập để xem báo giá.');
  END IF;

  IF v_scope NOT IN ('personal', 'group') THEN
    RETURN jsonb_build_object('ok', false, 'eligible', false, 'block_code', 'INVALID_SCOPE', 'message', 'Hình thức sử dụng không hợp lệ.');
  END IF;

  IF p_target_plan_code NOT IN ('basic', 'plus') THEN
    RETURN jsonb_build_object('ok', false, 'eligible', false, 'block_code', 'INVALID_PLAN_CODE', 'message', 'Gói dịch vụ không hợp lệ.');
  END IF;

  IF p_billing_cycle NOT IN ('monthly', 'quarterly', 'yearly') THEN
    RETURN jsonb_build_object('ok', false, 'eligible', false, 'block_code', 'INVALID_BILLING_CYCLE', 'message', 'Chu kỳ thanh toán không hợp lệ.');
  END IF;

  SELECT * INTO v_target_plan FROM public.subscription_plans WHERE code = p_target_plan_code AND is_public = true LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'eligible', false, 'block_code', 'PLAN_NOT_FOUND', 'message', 'Không tìm thấy gói dịch vụ.');
  END IF;

  IF v_scope = 'group' THEN
    SELECT * INTO v_gcfg FROM public.subscription_group_plans WHERE plan_id = v_target_plan.id;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('ok', false, 'eligible', false, 'block_code', 'PLAN_NOT_FOUND', 'message', 'Không tìm thấy gói nhóm.');
    END IF;
    v_price_m := v_gcfg.price_monthly_vnd;
    v_price_q := v_gcfg.price_quarterly_vnd;
    v_price_y := v_gcfg.price_yearly_vnd;
    v_seat_limit := v_gcfg.seat_limit;
    v_pricing_version := 'group:' || v_gcfg.plan_code || ':v' || v_gcfg.config_version;
  ELSE
    v_price_m := v_target_plan.price_monthly_vnd;
    v_price_q := v_target_plan.price_quarterly_vnd;
    v_price_y := v_target_plan.price_yearly_vnd;
    v_seat_limit := 1;
    v_pricing_version := 'personal:' || v_target_plan.code || ':' || to_char(v_target_plan.updated_at, 'YYYYMMDDHH24MISS');
  END IF;

  v_months := CASE p_billing_cycle WHEN 'monthly' THEN 1 WHEN 'quarterly' THEN 3 ELSE 12 END;
  v_base_price := CASE p_billing_cycle WHEN 'monthly' THEN v_price_m WHEN 'quarterly' THEN v_price_q ELSE v_price_y END;

  IF v_base_price IS NULL OR v_base_price < v_min_payos_vnd THEN
    RETURN jsonb_build_object('ok', false, 'eligible', false, 'block_code', 'PLAN_PRICE_UNAVAILABLE', 'message', 'Chu kỳ đã chọn chưa có giá hợp lệ.');
  END IF;

  SELECT * INTO v_ov FROM public.subscription_entitlement_overrides
  WHERE user_id = p_user_id AND revoked_at IS NULL AND starts_at <= v_now AND expires_at > v_now
  ORDER BY created_at DESC LIMIT 1;
  IF FOUND THEN
    SELECT * INTO v_ov_plan FROM public.subscription_plans WHERE id = v_ov.override_plan_id;
    v_has_active_override := v_ov_plan.id IS NOT NULL;
  END IF;

  SELECT * INTO v_curr_sub FROM public.user_subscriptions
  WHERE user_id = p_user_id
    AND status IN ('active', 'grace_period')
    AND (expires_at IS NULL OR expires_at > v_now OR (grace_until IS NOT NULL AND grace_until > v_now))
  ORDER BY CASE WHEN status = 'active' THEN 0 ELSE 1 END, created_at DESC
  LIMIT 1;
  IF FOUND THEN
    SELECT * INTO v_curr_plan FROM public.subscription_plans WHERE id = v_curr_sub.plan_id;
    IF v_curr_plan.id IS NOT NULL AND v_curr_plan.code <> 'free' THEN
      v_has_active_base := true;
      v_curr_scope := COALESCE(v_curr_sub.subscription_scope, 'personal');
    END IF;
  END IF;

  SELECT group_id INTO v_member_of FROM public.subscription_group_members
  WHERE user_id = p_user_id AND status = 'active' AND role = 'member' LIMIT 1;

  SELECT * INTO v_owned_group FROM public.subscription_groups
  WHERE owner_user_id = p_user_id AND status <> 'archived' LIMIT 1;
  v_has_owned_group := FOUND;

  -- A. Xác định hành động theo ma trận phạm vi
  IF v_scope = 'group' AND v_member_of IS NOT NULL THEN
    v_action_type := 'blocked';
    v_eligible := false;
    v_block_code := 'ALREADY_IN_OTHER_GROUP';
    v_message := 'Bạn đang là thành viên của một nhóm khác. Vui lòng rời nhóm trước khi mua gói nhóm.';
  ELSIF v_scope = 'group' AND v_has_owned_group AND v_owned_group.status = 'suspended' THEN
    v_action_type := 'blocked';
    v_eligible := false;
    v_block_code := 'GROUP_SUSPENDED';
    v_message := 'Nhóm đang tạm khóa. Vui lòng liên hệ hỗ trợ EduFlow.';
  ELSIF NOT v_has_active_base THEN
    v_action_type := 'new';
    v_projected_start := v_now;
    v_projected_end := public.fn_v2_add_calendar_months_vn(v_projected_start, v_months);
  ELSIF v_curr_scope = 'group' AND v_scope = 'personal' THEN
    v_action_type := 'blocked';
    v_eligible := false;
    v_block_code := 'GROUP_TO_PERSONAL_NOT_SUPPORTED';
    v_message := 'Gói nhóm đang còn hạn. Bạn có thể chuyển sang gói cá nhân sau khi gói nhóm hết hạn.';
    v_remaining_seconds := GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(v_curr_sub.expires_at, v_now) - v_now)));
  ELSIF v_curr_scope = v_scope AND v_target_plan.tier_level = v_curr_plan.tier_level THEN
    v_action_type := 'renewal';
    v_projected_start := GREATEST(COALESCE(v_curr_sub.expires_at, v_now), v_now);
    v_projected_end := public.fn_v2_add_calendar_months_vn(v_projected_start, v_months);
    v_remaining_seconds := GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(v_curr_sub.expires_at, v_now) - v_now)));
  ELSIF v_target_plan.tier_level < v_curr_plan.tier_level THEN
    IF v_curr_sub.source = 'payment' THEN
      v_action_type := 'blocked';
      v_eligible := false;
      v_block_code := 'DOWNGRADE_NOT_SUPPORTED';
      v_message := 'Bạn có thể đăng ký gói thấp hơn sau khi gói hiện tại hết hạn.';
      v_remaining_seconds := GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(v_curr_sub.expires_at, v_now) - v_now)));
    ELSE
      v_action_type := 'new';
      v_projected_start := v_now;
      v_projected_end := public.fn_v2_add_calendar_months_vn(v_projected_start, v_months);
    END IF;
  ELSE
    -- Cấp cao hơn (cùng phạm vi) hoặc cá nhân -> nhóm với cấp >= hiện tại
    v_action_type := 'upgrade';
    v_projected_start := v_now;
    v_projected_end := public.fn_v2_add_calendar_months_vn(v_projected_start, v_months);
    v_remaining_seconds := GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(v_curr_sub.expires_at, v_now) - v_now)));

    IF v_curr_sub.source = 'payment' AND v_remaining_seconds > 0 THEN
      FOR v_seg IN
        SELECT s.id, s.payment_order_id, s.billing_cycle, s.paid_amount_vnd, s.segment_starts_at, s.segment_ends_at
        FROM public.subscription_paid_segments s
        WHERE s.subscription_id = v_curr_sub.id AND s.user_id = p_user_id
          AND s.status = 'active' AND s.segment_ends_at > v_now
        ORDER BY s.segment_starts_at ASC
      LOOP
        v_segment_count := v_segment_count + 1;
        v_seg_total_sec := EXTRACT(EPOCH FROM (v_seg.segment_ends_at - v_seg.segment_starts_at));
        IF v_seg.segment_starts_at >= v_now THEN
          v_seg_rem_sec := v_seg_total_sec;
        ELSE
          v_seg_rem_sec := GREATEST(0, EXTRACT(EPOCH FROM (v_seg.segment_ends_at - v_now)));
        END IF;
        IF v_seg_total_sec > 0 AND v_seg_rem_sec > 0 THEN
          v_seg_credit_num := (v_seg.paid_amount_vnd::numeric * v_seg_rem_sec) / v_seg_total_sec;
          v_proration_credit_numeric := v_proration_credit_numeric + v_seg_credit_num;
          v_source_order_ids := v_source_order_ids || to_jsonb(v_seg.payment_order_id);
          v_segments_json := v_segments_json || jsonb_build_object(
            'segment_id', v_seg.id, 'payment_order_id', v_seg.payment_order_id, 'billing_cycle', v_seg.billing_cycle,
            'paid_amount_vnd', v_seg.paid_amount_vnd, 'segment_starts_at', v_seg.segment_starts_at,
            'segment_ends_at', v_seg.segment_ends_at, 'total_seconds', round(v_seg_total_sec, 2),
            'remaining_seconds', round(v_seg_rem_sec, 2), 'unused_value_numeric', round(v_seg_credit_num, 4)
          );
        END IF;
      END LOOP;

      IF v_segment_count = 0 THEN
        v_eligible := false;
        v_block_code := 'UNRECONCILED_PAYMENT_HISTORY';
        v_message := 'Chưa đủ lịch sử thanh toán của gói hiện tại để tính khấu trừ tự động. Vui lòng liên hệ hỗ trợ EduFlow.';
      ELSE
        v_proration_credit_vnd := GREATEST(0, round(v_proration_credit_numeric)::integer);
      END IF;
    END IF;
  END IF;

  -- B. Ưu đãi (chỉ áp dụng khi phạm vi nằm trong applicable_scopes)
  v_price_after_promo_vnd := v_base_price;

  IF v_action_type <> 'blocked' THEN
    SELECT EXISTS(SELECT 1 FROM public.payment_orders WHERE user_id = p_user_id AND status = 'paid') INTO v_has_paid_before;

    IF v_norm_code IS NOT NULL THEN
      SELECT * INTO v_promo FROM public.promotions WHERE upper(code) = v_norm_code LIMIT 1;
      IF NOT FOUND THEN
        v_promo_error_code := 'PROMO_NOT_FOUND'; v_promo_error_msg := 'Mã ưu đãi không tồn tại.';
      ELSE
        v_has_promo := true;
      END IF;
    ELSIF p_promotion_id IS NOT NULL THEN
      SELECT * INTO v_promo FROM public.promotions WHERE id = p_promotion_id LIMIT 1;
      IF NOT FOUND THEN
        v_promo_error_code := 'PROMO_NOT_FOUND'; v_promo_error_msg := 'Chương trình ưu đãi không tồn tại.';
      ELSE
        v_has_promo := true;
      END IF;
    ELSE
      SELECT p.* INTO v_promo
      FROM public.promotions p
      WHERE p.application_mode = 'auto'
        AND p.status IN ('active', 'scheduled')
        AND p.starts_at <= v_now AND p.ends_at > v_now
        AND p_target_plan_code = ANY(p.applicable_plan_codes)
        AND p_billing_cycle = ANY(p.applicable_billing_cycles)
        AND v_scope = ANY(COALESCE(p.applicable_scopes, ARRAY['personal']::text[]))
        AND (
          p.target_audience = 'all_eligible'
          OR (p.target_audience = 'new_customers' AND NOT v_has_paid_before AND v_action_type = 'new')
          OR (p.target_audience = 'same_plan_renewal' AND v_action_type = 'renewal')
          OR (p.target_audience = 'plan_upgrade' AND v_action_type = 'upgrade')
          OR (p.target_audience = 'returning_expired' AND v_has_paid_before AND NOT v_has_active_base)
          OR (p.target_audience = 'specific_users' AND p_user_id = ANY(p.target_user_ids))
        )
      ORDER BY CASE WHEN p.target_audience = 'plan_upgrade' AND v_action_type = 'upgrade' THEN 0 ELSE 1 END,
               p.starts_at ASC, p.created_at ASC
      LIMIT 1;
      IF FOUND THEN v_has_promo := true; END IF;
    END IF;

    IF v_has_promo THEN
      IF v_promo.status IN ('draft', 'paused', 'ended') THEN
        v_promo_error_code := 'PROMO_NOT_ACTIVE'; v_promo_error_msg := 'Chương trình ưu đãi không còn hiệu lực.'; v_has_promo := false;
      ELSIF v_promo.starts_at > v_now THEN
        v_promo_error_code := 'PROMO_NOT_STARTED'; v_promo_error_msg := 'Chương trình ưu đãi chưa bắt đầu.'; v_has_promo := false;
      ELSIF v_promo.ends_at <= v_now THEN
        v_promo_error_code := 'PROMO_EXPIRED'; v_promo_error_msg := 'Chương trình ưu đãi đã kết thúc.'; v_has_promo := false;
      ELSIF NOT (p_target_plan_code = ANY(v_promo.applicable_plan_codes)) THEN
        v_promo_error_code := 'PROMO_PLAN_MISMATCH'; v_promo_error_msg := 'Ưu đãi không áp dụng cho gói đã chọn.'; v_has_promo := false;
      ELSIF NOT (p_billing_cycle = ANY(v_promo.applicable_billing_cycles)) THEN
        v_promo_error_code := 'PROMO_CYCLE_MISMATCH'; v_promo_error_msg := 'Ưu đãi không áp dụng cho chu kỳ đã chọn.'; v_has_promo := false;
      ELSIF NOT (v_scope = ANY(COALESCE(v_promo.applicable_scopes, ARRAY['personal']::text[]))) THEN
        v_promo_error_code := 'PROMO_SCOPE_MISMATCH'; v_promo_error_msg := 'Ưu đãi không áp dụng cho hình thức đã chọn.'; v_has_promo := false;
      ELSIF v_promo.target_audience = 'new_customers' AND (v_has_paid_before OR v_action_type <> 'new') THEN
        v_promo_error_code := 'PROMO_AUDIENCE_INELIGIBLE'; v_promo_error_msg := 'Ưu đãi chỉ dành cho khách hàng đăng ký mới lần đầu.'; v_has_promo := false;
      ELSIF v_promo.target_audience = 'same_plan_renewal' AND v_action_type <> 'renewal' THEN
        v_promo_error_code := 'PROMO_AUDIENCE_INELIGIBLE'; v_promo_error_msg := 'Ưu đãi chỉ dành cho gia hạn cùng gói.'; v_has_promo := false;
      ELSIF v_promo.target_audience = 'plan_upgrade' AND v_action_type <> 'upgrade' THEN
        v_promo_error_code := 'PROMO_AUDIENCE_INELIGIBLE'; v_promo_error_msg := 'Ưu đãi chỉ dành cho khách hàng nâng cấp gói.'; v_has_promo := false;
      ELSIF v_promo.target_audience = 'returning_expired' AND (NOT v_has_paid_before OR v_has_active_base) THEN
        v_promo_error_code := 'PROMO_RETURNING_ONLY'; v_promo_error_msg := 'Ưu đãi chỉ dành cho khách hàng quay lại sau khi hết hạn.'; v_has_promo := false;
      ELSIF v_promo.target_audience = 'specific_users' AND NOT (p_user_id = ANY(v_promo.target_user_ids)) THEN
        v_promo_error_code := 'PROMO_AUDIENCE_INELIGIBLE'; v_promo_error_msg := 'Tài khoản không thuộc đối tượng áp dụng ưu đãi này.'; v_has_promo := false;
      END IF;
    END IF;

    IF v_has_promo THEN
      SELECT count(*)::integer INTO v_total_used FROM public.promotion_redemptions
      WHERE promotion_id = v_promo.id AND (status = 'confirmed' OR (status = 'reserved' AND reserved_until > v_now));
      IF v_promo.max_total_redemptions IS NOT NULL AND v_total_used >= v_promo.max_total_redemptions THEN
        v_promo_error_code := 'PROMO_LIMIT_REACHED'; v_promo_error_msg := 'Chương trình ưu đãi đã hết lượt sử dụng.'; v_has_promo := false;
      END IF;
    END IF;

    IF v_has_promo THEN
      SELECT count(*)::integer INTO v_user_used FROM public.promotion_redemptions
      WHERE promotion_id = v_promo.id AND user_id = p_user_id
        AND (status = 'confirmed' OR (status = 'reserved' AND reserved_until > v_now));
      IF v_user_used >= v_promo.max_per_user THEN
        v_promo_error_code := 'PROMO_USER_LIMIT_REACHED'; v_promo_error_msg := 'Tài khoản đã dùng hết lượt ưu đãi này.'; v_has_promo := false;
      END IF;
    END IF;

    IF v_has_promo THEN
      SELECT * INTO v_promo_calc FROM public.fn_v2_calculate_promo_price(v_base_price, v_promo.discount_type, v_promo.discount_value, v_promo.max_discount_vnd);
      IF v_promo_calc.valid THEN
        v_promo_discount_vnd := v_promo_calc.discount_amount_vnd;
        v_price_after_promo_vnd := v_promo_calc.final_amount_vnd;
      ELSE
        v_promo_error_code := v_promo_calc.error_code; v_promo_error_msg := 'Mức ưu đãi không hợp lệ cho gói đã chọn.'; v_has_promo := false;
      END IF;
    END IF;
  END IF;

  -- C. Số tiền cuối (không âm, không 0đ qua payOS, không xóa phần dư của khách)
  v_raw_net_vnd := v_price_after_promo_vnd - v_proration_credit_vnd;

  IF v_eligible AND v_action_type = 'upgrade' THEN
    IF v_raw_net_vnd <= 0 THEN
      v_eligible := false;
      v_final_amount_vnd := 0;
      v_unused_excess_credit_vnd := ABS(v_raw_net_vnd);
      v_block_code := CASE WHEN v_raw_net_vnd < 0 THEN 'CREDIT_EXCEEDS_TARGET' ELSE 'ZERO_AMOUNT_UPGRADE' END;
      IF p_billing_cycle = 'monthly' THEN
        IF COALESCE(v_price_q, 0) - v_proration_credit_vnd >= v_min_payos_vnd THEN v_suggested_cycles := v_suggested_cycles || to_jsonb('quarterly'::text); END IF;
        IF COALESCE(v_price_y, 0) - v_proration_credit_vnd >= v_min_payos_vnd THEN v_suggested_cycles := v_suggested_cycles || to_jsonb('yearly'::text); END IF;
      ELSIF p_billing_cycle = 'quarterly' THEN
        IF COALESCE(v_price_y, 0) - v_proration_credit_vnd >= v_min_payos_vnd THEN v_suggested_cycles := v_suggested_cycles || to_jsonb('yearly'::text); END IF;
      END IF;
      v_message := 'Giá trị gói hiện tại còn lại lớn hơn giá chu kỳ đã chọn. Vui lòng chọn chu kỳ dài hơn để dùng trọn giá trị đã thanh toán.';
    ELSIF v_raw_net_vnd < v_min_payos_vnd THEN
      v_eligible := false;
      v_final_amount_vnd := v_raw_net_vnd;
      v_block_code := 'BELOW_PAYOS_MIN';
      IF p_billing_cycle = 'monthly' THEN v_suggested_cycles := '["quarterly", "yearly"]'::jsonb;
      ELSIF p_billing_cycle = 'quarterly' THEN v_suggested_cycles := '["yearly"]'::jsonb; END IF;
      v_message := 'Số tiền sau khấu trừ nhỏ hơn mức tối thiểu 2.000đ của cổng thanh toán. Vui lòng chọn chu kỳ dài hơn.';
    ELSE
      v_final_amount_vnd := v_raw_net_vnd;
    END IF;
  ELSE
    v_final_amount_vnd := GREATEST(0, v_raw_net_vnd);
  END IF;

  IF v_eligible AND v_action_type IN ('upgrade', 'renewal') THEN
    SELECT EXISTS(
      SELECT 1 FROM public.payment_orders
      WHERE user_id = p_user_id AND status = 'pending' AND expires_at > v_now
        AND ((v_action_type = 'upgrade' AND transaction_type IN ('upgrade', 'renewal'))
             OR (v_action_type = 'renewal' AND transaction_type = 'upgrade'))
    ) INTO v_has_pending_conflict;
  END IF;

  SELECT * INTO v_perm FROM public.fn_v2_check_checkout_permission_v2(
    p_user_id, v_target_plan.code, v_scope, p_billing_cycle, v_final_amount_vnd, v_now
  );

  RETURN jsonb_build_object(
    'ok', true,
    'eligible', v_eligible,
    'action_type', v_action_type,
    'block_code', v_block_code,
    'message', v_message,
    'suggested_billing_cycles', v_suggested_cycles,
    'has_pending_conflict', v_has_pending_conflict,
    'subscription_scope', v_scope,
    'seat_limit', v_seat_limit,
    'group_id', CASE WHEN v_scope = 'group' AND v_has_owned_group THEN v_owned_group.id ELSE NULL END,
    'pricing_version', v_pricing_version,
    'current_plan_code', CASE WHEN v_has_active_base THEN v_curr_plan.code ELSE 'free' END,
    'current_plan_name', CASE WHEN v_has_active_base THEN v_curr_plan.name ELSE 'EduFlow FREE' END,
    'current_subscription_scope', CASE WHEN v_has_active_base THEN v_curr_scope ELSE NULL END,
    'current_subscription_id', CASE WHEN v_has_active_base THEN v_curr_sub.id ELSE NULL END,
    'current_subscription_source', CASE WHEN v_has_active_base THEN v_curr_sub.source ELSE 'default_free' END,
    'current_subscription_version', CASE WHEN v_has_active_base THEN COALESCE(v_curr_sub.version, 1) ELSE NULL END,
    'current_expires_at', CASE WHEN v_has_active_base THEN v_curr_sub.expires_at ELSE NULL END,
    'remaining_seconds', round(v_remaining_seconds, 2)
  ) || jsonb_build_object(
    'has_active_override', v_has_active_override,
    'override_plan_code', CASE WHEN v_has_active_override THEN v_ov_plan.code ELSE NULL END,
    'override_expires_at', CASE WHEN v_has_active_override THEN v_ov.expires_at ELSE NULL END,
    'target_plan_code', v_target_plan.code,
    'target_plan_name', CASE WHEN v_scope = 'group' THEN v_gcfg.name ELSE v_target_plan.name END,
    'billing_cycle', p_billing_cycle,
    'duration_months', v_months,
    'base_price_vnd', v_base_price,
    'promo_applied', v_has_promo,
    'promotion_id', CASE WHEN v_has_promo THEN v_promo.id ELSE NULL END,
    'promotion_name', CASE WHEN v_has_promo THEN v_promo.name ELSE NULL END,
    'promotion_code', CASE WHEN v_has_promo THEN v_promo.code ELSE NULL END,
    'promo_discount_vnd', v_promo_discount_vnd,
    'promo_error_code', v_promo_error_code,
    'promo_error_message', v_promo_error_msg,
    'price_after_promo_vnd', v_price_after_promo_vnd,
    'proration_credit_vnd', v_proration_credit_vnd,
    'unused_excess_credit_vnd', v_unused_excess_credit_vnd,
    'raw_net_vnd', v_raw_net_vnd,
    'final_amount_vnd', v_final_amount_vnd
  ) || jsonb_build_object(
    'projected_started_at', v_projected_start,
    'projected_expires_at', v_projected_end,
    'quoted_at', v_now,
    'quote_valid_until', v_quote_valid_until,
    'quote_id', md5(concat_ws('|', p_user_id, v_target_plan.code, v_scope, p_billing_cycle, v_final_amount_vnd,
                              v_curr_sub.id, v_curr_sub.version, v_pricing_version, date_trunc('minute', v_now))),
    'source_order_ids', v_source_order_ids,
    'segments_breakdown', v_segments_json,
    'is_purchasable', COALESCE(v_perm.is_purchasable, false),
    'order_creation_enabled', COALESCE(v_perm.order_creation_enabled, false),
    'cycle_purchasable', COALESCE(v_perm.cycle_purchasable, false),
    'purchasable_cycles', to_jsonb(CASE WHEN v_scope = 'group' THEN v_gcfg.purchasable_cycles
                                         ELSE COALESCE(v_target_plan.purchasable_cycles, ARRAY['monthly', 'quarterly', 'yearly']::text[]) END),
    'used_allowlist', COALESCE(v_perm.used_allowlist, false),
    'checkout_block_code', v_perm.block_code,
    'checkout_block_message', v_perm.block_message,
    'checkout_allowed', (v_eligible AND COALESCE(v_perm.checkout_allowed, false) AND NOT v_has_pending_conflict)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.fn_v2_compute_subscription_quote(uuid, text, text, text, text, uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_v2_compute_subscription_quote(uuid, text, text, text, text, uuid, timestamptz) TO service_role;

-- Tương thích ngược: hàm cũ = báo giá phạm vi cá nhân (FREE target giữ thông báo cũ)
CREATE OR REPLACE FUNCTION public.fn_v2_compute_upgrade_proration(
  p_user_id uuid,
  p_target_plan_code text,
  p_billing_cycle text,
  p_promotion_code text DEFAULT NULL,
  p_promotion_id uuid DEFAULT NULL,
  p_now timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_target_plan_code = 'free' THEN
    RETURN jsonb_build_object('ok', true, 'eligible', false, 'action_type', 'blocked', 'block_code', 'INVALID_PLAN_CODE',
      'message', 'Gói FREE là gói mặc định miễn phí, không cần tạo đơn thanh toán.');
  END IF;
  RETURN public.fn_v2_compute_subscription_quote(p_user_id, p_target_plan_code, 'personal', p_billing_cycle, p_promotion_code, p_promotion_id, p_now);
END;
$$;
REVOKE ALL ON FUNCTION public.fn_v2_compute_upgrade_proration(uuid, text, text, text, uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_v2_compute_upgrade_proration(uuid, text, text, text, uuid, timestamptz) TO service_role;

-- RPC báo giá cho giáo viên (thêm p_scope mặc định 'personal'; drop bản 3 tham số để tránh nhập nhằng PostgREST)
DROP FUNCTION IF EXISTS public.get_my_upgrade_quote(text, text, text);
CREATE OR REPLACE FUNCTION public.get_my_upgrade_quote(
  p_target_plan_code text,
  p_billing_cycle text,
  p_promotion_code text DEFAULT NULL,
  p_scope text DEFAULT 'personal'
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'eligible', false, 'block_code', 'UNAUTHENTICATED', 'message', 'Vui lòng đăng nhập để xem báo giá.');
  END IF;
  IF p_target_plan_code = 'free' THEN
    RETURN public.fn_v2_compute_upgrade_proration(v_uid, 'free', p_billing_cycle, NULL, NULL, NULL);
  END IF;
  RETURN public.fn_v2_compute_subscription_quote(v_uid, p_target_plan_code, COALESCE(p_scope, 'personal'), p_billing_cycle,
    p_promotion_code, NULL, timezone('utc'::text, now()));
END;
$$;
REVOKE ALL ON FUNCTION public.get_my_upgrade_quote(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_upgrade_quote(text, text, text, text) TO authenticated;

-- Allowlist hiển thị thêm phạm vi được phép
CREATE OR REPLACE FUNCTION public.get_my_checkout_eligibility()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_now timestamptz := timezone('utc'::text, now());
  v_row public.payment_test_allowlist%ROWTYPE;
  v_used integer := 0;
  v_oce boolean := public.fn_v2_is_order_creation_enabled();
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('authenticated', false, 'is_allowlisted', false, 'order_creation_enabled', v_oce,
      'allowed_plan_codes', '[]'::jsonb, 'allowed_billing_cycles', '[]'::jsonb, 'allowed_scopes', '[]'::jsonb,
      'max_amount_vnd', 0, 'max_orders', 0, 'used_orders', 0, 'remaining_orders', 0, 'valid_until', NULL);
  END IF;

  SELECT * INTO v_row FROM public.payment_test_allowlist WHERE user_id = v_uid AND valid_until > v_now LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('authenticated', true, 'is_allowlisted', false, 'order_creation_enabled', v_oce,
      'allowed_plan_codes', '[]'::jsonb, 'allowed_billing_cycles', '[]'::jsonb, 'allowed_scopes', '[]'::jsonb,
      'max_amount_vnd', 0, 'max_orders', 0, 'used_orders', 0, 'remaining_orders', 0, 'valid_until', NULL);
  END IF;

  SELECT count(*)::integer INTO v_used FROM public.payment_orders
  WHERE user_id = v_uid AND created_at >= v_row.created_at
    AND (status IN ('paid', 'mismatch_review') OR (status = 'pending' AND expires_at > v_now));

  RETURN jsonb_build_object(
    'authenticated', true,
    'is_allowlisted', (v_used < v_row.max_orders),
    'order_creation_enabled', v_oce,
    'allowed_plan_codes', to_jsonb(v_row.allowed_plan_codes),
    'allowed_billing_cycles', to_jsonb(v_row.allowed_billing_cycles),
    'allowed_scopes', to_jsonb(COALESCE(v_row.allowed_scopes, ARRAY['personal']::text[])),
    'max_amount_vnd', v_row.max_amount_vnd,
    'max_orders', v_row.max_orders,
    'used_orders', v_used,
    'remaining_orders', GREATEST(v_row.max_orders - v_used, 0),
    'valid_until', v_row.valid_until
  );
END;
$$;
REVOKE ALL ON FUNCTION public.get_my_checkout_eligibility() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_checkout_eligibility() TO authenticated;

-- ==============================================================================
-- 13. TẠO ĐƠN HÀNG (thêm p_scope + p_expected_amount_vnd; giá luôn tính lại phía server)
--     p_expected_amount_vnd CHỈ dùng để phát hiện báo giá đã thay đổi (QUOTE_CHANGED),
--     KHÔNG bao giờ dùng làm số tiền thanh toán.
-- ==============================================================================
DROP FUNCTION IF EXISTS public.create_subscription_order(text, text, text, text, text, uuid);

CREATE OR REPLACE FUNCTION public.create_subscription_order(
  p_plan_code text,
  p_billing_cycle text,
  p_idempotency_key text,
  p_request_type text DEFAULT 'new',
  p_promotion_code text DEFAULT NULL,
  p_promotion_id uuid DEFAULT NULL,
  p_scope text DEFAULT 'personal',
  p_expected_amount_vnd integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_now timestamptz := timezone('utc'::text, now());
  v_scope text := COALESCE(NULLIF(p_scope, ''), 'personal');
  v_plan public.subscription_plans%ROWTYPE;
  v_gcfg public.subscription_group_plans%ROWTYPE;
  v_norm_promo_code text := NULLIF(upper(trim(COALESCE(p_promotion_code, ''))), '');
  v_quote jsonb;
  v_action_type text;
  v_base_amount integer;
  v_promo_discount integer := 0;
  v_price_after_promo integer;
  v_proration_credit integer := 0;
  v_final_amount integer;
  v_months integer;
  v_payload_hash text;
  v_existing public.payment_orders%ROWTYPE;
  v_recent_pending integer;
  v_order_code text;
  v_created public.payment_orders%ROWTYPE;
  v_perm record;
  v_promo public.promotions%ROWTYPE;
  v_has_promo boolean := false;
  v_total_used integer := 0;
  v_user_used integer := 0;
  v_expires_at timestamptz := v_now + interval '24 hours';
  v_promo_snapshot jsonb := '{}'::jsonb;
  v_proration_snapshot jsonb := '{}'::jsonb;
  v_source_sub_id uuid := NULL;
  v_source_sub_ver integer := NULL;
  v_source_plan_code text := NULL;
  v_source_expires_at timestamptz := NULL;
  v_seat_limit integer := 1;
  v_group_limits jsonb := '{}'::jsonb;
  v_reconcile_pending integer := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Vui lòng đăng nhập để tạo đơn hàng.' USING ERRCODE = '42501';
  END IF;
  IF p_plan_code NOT IN ('basic', 'plus') THEN
    RAISE EXCEPTION 'INVALID_PLAN_CODE: Chỉ hỗ trợ gói BASIC hoặc PLUS.' USING ERRCODE = '22023';
  END IF;
  IF v_scope NOT IN ('personal', 'group') THEN
    RAISE EXCEPTION 'INVALID_SCOPE: Hình thức sử dụng không hợp lệ.' USING ERRCODE = '22023';
  END IF;
  IF p_billing_cycle NOT IN ('monthly', 'quarterly', 'yearly') THEN
    RAISE EXCEPTION 'INVALID_BILLING_CYCLE: Chu kỳ thanh toán không hợp lệ.' USING ERRCODE = '22023';
  END IF;
  IF p_idempotency_key IS NULL OR char_length(trim(p_idempotency_key)) < 8 THEN
    RAISE EXCEPTION 'INVALID_IDEMPOTENCY_KEY: Thiếu khóa chống tạo trùng hợp lệ.' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(v_user_id::text, 20260201));

  UPDATE public.payment_orders SET status = 'expired'
  WHERE user_id = v_user_id AND status = 'pending' AND expires_at <= v_now;

  UPDATE public.promotion_redemptions SET status = 'expired', released_at = COALESCE(released_at, v_now)
  WHERE status = 'reserved' AND reserved_until <= v_now;

  SELECT * INTO v_existing FROM public.payment_orders
  WHERE user_id = v_user_id AND idempotency_key = trim(p_idempotency_key) LIMIT 1;
  IF FOUND THEN
    IF v_existing.plan_snapshot ->> 'plan_code' IS DISTINCT FROM p_plan_code
       OR v_existing.billing_cycle IS DISTINCT FROM p_billing_cycle
       OR COALESCE(v_existing.subscription_scope, 'personal') IS DISTINCT FROM v_scope
       OR COALESCE(v_existing.promotion_code, '') IS DISTINCT FROM COALESCE(v_norm_promo_code, '') THEN
      RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT: Khóa giao dịch đã dùng cho lựa chọn khác.' USING ERRCODE = '23505';
    END IF;
    RETURN jsonb_build_object('idempotent_replay', true, 'order', to_jsonb(v_existing));
  END IF;

  -- Không tạo đơn mới khi còn giao dịch đã trả tiền đang chờ đối soát / kích hoạt
  SELECT count(*)::integer INTO v_reconcile_pending FROM public.payment_orders
  WHERE user_id = v_user_id
    AND (status = 'mismatch_review'
         OR (status = 'paid' AND activation_status IN ('pending_activation', 'activation_failed', 'review_required')));
  IF v_reconcile_pending > 0 THEN
    RAISE EXCEPTION 'RECONCILIATION_PENDING: Bạn có giao dịch đang được kiểm tra. Vui lòng chờ EduFlow xử lý trước khi tạo đơn mới.' USING ERRCODE = '55000';
  END IF;

  v_quote := public.fn_v2_compute_subscription_quote(v_user_id, p_plan_code, v_scope, p_billing_cycle, v_norm_promo_code, p_promotion_id, v_now);

  IF COALESCE((v_quote ->> 'ok')::boolean, false) = false THEN
    RAISE EXCEPTION '%: %', COALESCE(v_quote ->> 'block_code', 'QUOTE_ERROR'), COALESCE(v_quote ->> 'message', 'Không thể tạo đơn hàng.') USING ERRCODE = '22023';
  END IF;
  IF (v_norm_promo_code IS NOT NULL OR p_promotion_id IS NOT NULL) AND COALESCE((v_quote ->> 'promo_applied')::boolean, false) = false THEN
    RAISE EXCEPTION '%: %', COALESCE(v_quote ->> 'promo_error_code', 'PROMO_INVALID'), COALESCE(v_quote ->> 'promo_error_message', 'Mã ưu đãi không hợp lệ.') USING ERRCODE = '22023';
  END IF;

  v_action_type := COALESCE(v_quote ->> 'action_type', 'new');
  IF COALESCE((v_quote ->> 'eligible')::boolean, false) = false THEN
    RAISE EXCEPTION '%: %', COALESCE(v_quote ->> 'block_code', 'CHECKOUT_BLOCKED'), COALESCE(v_quote ->> 'message', 'Không đủ điều kiện tạo đơn hàng.') USING ERRCODE = '42501';
  END IF;
  IF COALESCE((v_quote ->> 'has_pending_conflict')::boolean, false) = true THEN
    RAISE EXCEPTION 'PENDING_CONFLICTING_ORDER: Bạn đang có đơn nâng cấp hoặc gia hạn chờ thanh toán. Vui lòng hoàn tất hoặc hủy đơn cũ.' USING ERRCODE = '23505';
  END IF;

  SELECT * INTO v_plan FROM public.subscription_plans WHERE code = p_plan_code AND is_public = true LIMIT 1;
  IF v_scope = 'group' THEN
    SELECT * INTO v_gcfg FROM public.subscription_group_plans WHERE plan_id = v_plan.id;
    v_seat_limit := v_gcfg.seat_limit;
    v_group_limits := jsonb_build_object(
      'group_ai_daily_limit', v_gcfg.group_ai_daily_limit, 'group_ai_monthly_limit', v_gcfg.group_ai_monthly_limit,
      'member_ai_daily_limit', v_gcfg.member_ai_daily_limit, 'member_ai_monthly_limit', v_gcfg.member_ai_monthly_limit,
      'member_rate_limit_per_minute', v_gcfg.member_rate_limit_per_minute, 'group_rate_limit_per_minute', v_gcfg.group_rate_limit_per_minute,
      'member_max_concurrent', v_gcfg.member_max_concurrent, 'group_max_concurrent', v_gcfg.group_max_concurrent,
      'config_version', v_gcfg.config_version
    );
  END IF;

  v_months := (v_quote ->> 'duration_months')::integer;
  v_base_amount := (v_quote ->> 'base_price_vnd')::integer;
  v_promo_discount := COALESCE((v_quote ->> 'promo_discount_vnd')::integer, 0);
  v_price_after_promo := (v_quote ->> 'price_after_promo_vnd')::integer;
  v_proration_credit := COALESCE((v_quote ->> 'proration_credit_vnd')::integer, 0);
  v_final_amount := (v_quote ->> 'final_amount_vnd')::integer;

  IF v_final_amount < 2000 THEN
    RAISE EXCEPTION 'BELOW_PAYOS_MIN: Số tiền thanh toán tối thiểu qua payOS là 2.000 VND.' USING ERRCODE = '22023';
  END IF;

  IF COALESCE((v_quote ->> 'promo_applied')::boolean, false) = true THEN
    SELECT * INTO v_promo FROM public.promotions WHERE id = (v_quote ->> 'promotion_id')::uuid FOR UPDATE;
    IF FOUND THEN
      SELECT count(*)::integer INTO v_total_used FROM public.promotion_redemptions
      WHERE promotion_id = v_promo.id AND (status = 'confirmed' OR (status = 'reserved' AND reserved_until > v_now));
      SELECT count(*)::integer INTO v_user_used FROM public.promotion_redemptions
      WHERE promotion_id = v_promo.id AND user_id = v_user_id AND (status = 'confirmed' OR (status = 'reserved' AND reserved_until > v_now));

      IF v_promo.max_total_redemptions IS NOT NULL AND v_total_used >= v_promo.max_total_redemptions THEN
        IF v_norm_promo_code IS NOT NULL OR p_promotion_id IS NOT NULL THEN
          RAISE EXCEPTION 'PROMO_LIMIT_REACHED: Chương trình ưu đãi vừa hết lượt sử dụng.' USING ERRCODE = '54000';
        END IF;
      ELSIF v_user_used >= v_promo.max_per_user THEN
        IF v_norm_promo_code IS NOT NULL OR p_promotion_id IS NOT NULL THEN
          RAISE EXCEPTION 'PROMO_USER_LIMIT_REACHED: Bạn đã dùng hết lượt ưu đãi này.' USING ERRCODE = '54000';
        END IF;
      ELSE
        v_has_promo := true;
        v_promo_snapshot := jsonb_build_object(
          'promotion_id', v_promo.id, 'promotion_name', v_promo.name, 'promotion_code', v_promo.code,
          'application_mode', v_promo.application_mode, 'discount_type', v_promo.discount_type,
          'discount_value', v_promo.discount_value, 'max_discount_vnd', v_promo.max_discount_vnd,
          'original_amount_vnd', v_base_amount, 'discount_amount_vnd', v_promo_discount,
          'final_amount_vnd', v_price_after_promo, 'captured_at', v_now
        );
      END IF;
    END IF;
  END IF;

  IF NOT v_has_promo AND v_promo_discount > 0 THEN
    v_promo_discount := 0;
    v_price_after_promo := v_base_amount;
    v_final_amount := v_base_amount - v_proration_credit;
    IF v_final_amount < 2000 THEN
      RAISE EXCEPTION 'BELOW_PAYOS_MIN: Số tiền thanh toán tối thiểu qua payOS là 2.000 VND.' USING ERRCODE = '22023';
    END IF;
  END IF;

  -- Báo giá người dùng đã xem khác số tiền máy chủ vừa tính -> yêu cầu xem lại (không tự thu khác giá)
  IF p_expected_amount_vnd IS NOT NULL AND p_expected_amount_vnd <> v_final_amount THEN
    RAISE EXCEPTION 'QUOTE_CHANGED: Số tiền đã thay đổi thành % VND. Vui lòng xem lại báo giá.', v_final_amount USING ERRCODE = '40001';
  END IF;

  SELECT * INTO v_perm FROM public.fn_v2_check_checkout_permission_v2(v_user_id, v_plan.code, v_scope, p_billing_cycle, v_final_amount, v_now);
  IF NOT COALESCE(v_perm.checkout_allowed, false) THEN
    IF v_perm.block_code = 'TEST_ALLOWLIST_LIMIT_REACHED' THEN
      RAISE EXCEPTION 'TEST_ALLOWLIST_LIMIT_REACHED: %', COALESCE(v_perm.block_message, 'Đã đạt giới hạn số đơn kiểm thử.') USING ERRCODE = '54000';
    END IF;
    RAISE EXCEPTION '%: %', COALESCE(v_perm.block_code, 'PLAN_NOT_PURCHASABLE'), COALESCE(v_perm.block_message, 'Gói dịch vụ chưa mở thanh toán.') USING ERRCODE = '42501';
  END IF;

  SELECT count(*) INTO v_recent_pending FROM public.payment_orders
  WHERE user_id = v_user_id AND status = 'pending' AND created_at >= v_now - interval '60 minutes';
  IF v_recent_pending >= 5 THEN
    RAISE EXCEPTION 'RATE_LIMIT_EXCEEDED: Bạn đang có quá nhiều đơn chờ thanh toán. Vui lòng hoàn tất hoặc hủy đơn cũ.' USING ERRCODE = '54000';
  END IF;

  IF v_action_type IN ('upgrade', 'renewal') THEN
    v_source_sub_id := NULLIF(v_quote ->> 'current_subscription_id', '')::uuid;
    v_source_sub_ver := NULLIF(v_quote ->> 'current_subscription_version', '')::integer;
    v_source_plan_code := v_quote ->> 'current_plan_code';
    v_source_expires_at := NULLIF(v_quote ->> 'current_expires_at', '')::timestamptz;
  END IF;

  IF v_action_type = 'upgrade' THEN
    -- Đơn nâng cấp có thời hạn 60 phút (đủ thời gian chuyển khoản; khấu trừ được khóa bằng
    -- uq_payment_orders_one_pending_upgrade_per_user + kiểm tra version khi kích hoạt)
    v_expires_at := v_now + interval '60 minutes';
    v_proration_snapshot := jsonb_build_object(
      'source_subscription_id', v_source_sub_id,
      'source_subscription_version', v_source_sub_ver,
      'source_subscription_source', v_quote ->> 'current_subscription_source',
      'source_subscription_scope', v_quote ->> 'current_subscription_scope',
      'source_plan_code', v_source_plan_code,
      'source_expires_at', v_source_expires_at,
      'source_order_ids', COALESCE(v_quote -> 'source_order_ids', '[]'::jsonb),
      'segments_breakdown', COALESCE(v_quote -> 'segments_breakdown', '[]'::jsonb),
      'target_plan_code', v_plan.code,
      'target_scope', v_scope,
      'target_billing_cycle', p_billing_cycle,
      'base_price_vnd', v_base_amount,
      'promo_discount_vnd', v_promo_discount,
      'price_after_promo_vnd', v_price_after_promo,
      'proration_credit_vnd', v_proration_credit,
      'final_amount_vnd', v_final_amount,
      'remaining_seconds', v_quote -> 'remaining_seconds',
      'quoted_at', v_now,
      'quote_id', v_quote ->> 'quote_id',
      'quote_expires_at', v_expires_at,
      'projected_expires_at', v_quote -> 'projected_expires_at'
    );
  END IF;

  v_payload_hash := md5(p_plan_code || '|' || v_scope || '|' || p_billing_cycle || '|' || v_action_type || '|' ||
    COALESCE(v_norm_promo_code, '') || '|' || COALESCE(p_promotion_id::text, ''));

  v_order_code := 'EDF-' || to_char(timezone('Asia/Ho_Chi_Minh', v_now), 'YYYYMMDD') || '-' ||
    upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  INSERT INTO public.payment_orders (
    order_code, user_id, plan_id, billing_cycle, duration_months, transaction_type,
    source_subscription_id, source_subscription_version, source_plan_code, source_expires_at,
    original_amount_vnd, discount_amount_vnd, proration_credit_vnd, amount_vnd,
    currency, provider, status, expires_at, idempotency_key, request_payload_hash,
    promotion_id, promotion_code, promotion_snapshot, proration_snapshot, plan_snapshot, metadata,
    subscription_scope, group_id, seat_limit
  )
  VALUES (
    v_order_code, v_user_id, v_plan.id, p_billing_cycle, v_months, v_action_type,
    v_source_sub_id, v_source_sub_ver, v_source_plan_code, v_source_expires_at,
    v_base_amount, v_promo_discount, v_proration_credit, v_final_amount,
    'VND', 'pending_selection', 'pending', v_expires_at, trim(p_idempotency_key), v_payload_hash,
    CASE WHEN v_has_promo THEN v_promo.id ELSE NULL END,
    CASE WHEN v_has_promo THEN v_promo.code ELSE NULL END,
    v_promo_snapshot, v_proration_snapshot,
    jsonb_build_object(
      'plan_code', v_plan.code,
      'plan_name', CASE WHEN v_scope = 'group' THEN v_gcfg.name ELSE v_plan.name END,
      'subscription_scope', v_scope,
      'seat_limit', v_seat_limit,
      'billing_cycle', p_billing_cycle,
      'duration_months', v_months,
      'transaction_type', v_action_type,
      'source_plan_code', v_source_plan_code,
      'original_amount_vnd', v_base_amount,
      'discount_amount_vnd', v_promo_discount,
      'proration_credit_vnd', v_proration_credit,
      'amount_vnd', v_final_amount,
      'currency', 'VND',
      'ai_daily_limit', CASE WHEN v_scope = 'group' THEN v_gcfg.member_ai_daily_limit ELSE v_plan.ai_daily_limit END,
      'ai_monthly_limit', CASE WHEN v_scope = 'group' THEN v_gcfg.member_ai_monthly_limit ELSE v_plan.ai_monthly_limit END,
      'group_limits', v_group_limits,
      'pricing_version', v_quote ->> 'pricing_version',
      'captured_at', v_now
    ),
    jsonb_build_object(
      'request_type', CASE WHEN v_action_type = 'renewal' THEN 'renew' ELSE v_action_type END,
      'transaction_type', v_action_type,
      'test_allowlist', COALESCE(v_perm.used_allowlist, false),
      'has_promotion', v_has_promo,
      'has_proration', (v_proration_credit > 0),
      'subscription_scope', v_scope
    ),
    v_scope,
    CASE WHEN v_scope = 'group' THEN NULLIF(v_quote ->> 'group_id', '')::uuid ELSE NULL END,
    v_seat_limit
  )
  RETURNING * INTO v_created;

  IF v_has_promo THEN
    INSERT INTO public.promotion_redemptions (promotion_id, user_id, payment_order_id, status, original_amount_vnd, discount_amount_vnd, final_amount_vnd, reserved_until)
    VALUES (v_promo.id, v_user_id, v_created.id, 'reserved', v_base_amount, v_promo_discount, v_price_after_promo, v_expires_at);
  END IF;

  RETURN jsonb_build_object('idempotent_replay', false, 'order', to_jsonb(v_created));
END;
$$;
REVOKE ALL ON FUNCTION public.create_subscription_order(text, text, text, text, text, uuid, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_subscription_order(text, text, text, text, text, uuid, text, integer) TO authenticated;

-- ==============================================================================
-- 14. KÍCH HOẠT ĐƠN ĐÃ THANH TOÁN (dùng chung cho webhook + payment-status + Admin retry)
--     Sửa lỗi: bản Migration 14 chứa nhầm câu INSERT backfill toàn bảng bên trong thân hàm.
--     Bổ sung: phạm vi nhóm (tạo nhóm 1 lần / dùng lại nhóm cũ khi gia hạn – mua lại),
--              chuyển cá nhân -> nhóm có khấu trừ, snapshot quota nhóm.
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.rpc_activate_paid_subscription(
  p_order_id uuid,
  p_actor_type text DEFAULT 'payment_webhook',
  p_actor_user_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := timezone('utc'::text, now());
  v_order public.payment_orders%ROWTYPE;
  v_existing_act public.subscription_order_activations%ROWTYPE;
  v_target_plan public.subscription_plans%ROWTYPE;
  v_curr_sub public.user_subscriptions%ROWTYPE;
  v_curr_plan public.subscription_plans%ROWTYPE;
  v_has_curr boolean := false;
  v_curr_scope text := 'personal';
  v_scope text;
  v_months integer;
  v_prev_expires timestamptz := NULL;
  v_new_start timestamptz;
  v_new_expires timestamptz;
  v_seg_start timestamptz;
  v_sub_id uuid;
  v_action_type text;
  v_audit_action text;
  v_actor text := CASE WHEN p_actor_type IN ('payment_webhook', 'system', 'admin') THEN p_actor_type ELSE 'system' END;
  v_prev_plan_id uuid := NULL;
  v_unconsumed_expected integer := 0;
  v_consumed_already integer := 0;
  v_group public.subscription_groups%ROWTYPE;
  v_group_id uuid := NULL;
  v_group_created boolean := false;
  v_owner_name text;
  v_other_mem public.subscription_group_members%ROWTYPE;
  v_limits_snapshot jsonb := '{}'::jsonb;
  v_review_code text := NULL;
BEGIN
  IF p_order_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'outcome', 'invalid_order_id');
  END IF;

  SELECT * INTO v_order FROM public.payment_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'outcome', 'order_not_found');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(v_order.user_id::text, 20260201));

  SELECT * INTO v_existing_act FROM public.subscription_order_activations WHERE payment_order_id = v_order.id LIMIT 1;
  IF FOUND THEN
    IF v_order.activation_status <> 'activated' THEN
      UPDATE public.payment_orders
      SET activation_status = 'activated', activated_subscription_id = v_existing_act.subscription_id,
          activated_at = v_existing_act.activated_at, activation_error_code = NULL
      WHERE id = v_order.id;
    END IF;
    RETURN jsonb_build_object('ok', true, 'outcome', 'already_activated', 'order_id', v_order.id,
      'subscription_id', v_existing_act.subscription_id, 'started_at', v_existing_act.new_started_at,
      'expires_at', v_existing_act.new_expires_at, 'action_type', v_existing_act.action_type);
  END IF;

  IF v_order.status <> 'paid' THEN
    RETURN jsonb_build_object('ok', false, 'outcome', 'order_not_paid', 'status', v_order.status, 'order_id', v_order.id);
  END IF;
  IF v_order.reconciliation_status NOT IN ('matched', 'resolved') THEN
    RETURN jsonb_build_object('ok', false, 'outcome', 'reconciliation_required', 'reconciliation_status', v_order.reconciliation_status, 'order_id', v_order.id);
  END IF;
  IF v_order.paid_amount_vnd IS NULL OR v_order.paid_amount_vnd <> v_order.amount_vnd THEN
    UPDATE public.payment_orders
    SET activation_status = 'review_required', reconciliation_status = 'amount_mismatch', activation_error_code = 'PAID_AMOUNT_MISMATCH',
        activation_attempts = activation_attempts + 1, activation_last_attempt_at = v_now
    WHERE id = v_order.id;
    RETURN jsonb_build_object('ok', false, 'outcome', 'review_required', 'error_code', 'PAID_AMOUNT_MISMATCH', 'order_id', v_order.id);
  END IF;

  UPDATE public.payment_orders SET activation_attempts = activation_attempts + 1, activation_last_attempt_at = v_now WHERE id = v_order.id;

  SELECT * INTO v_target_plan FROM public.subscription_plans WHERE id = v_order.plan_id LIMIT 1;
  IF NOT FOUND OR v_target_plan.code NOT IN ('basic', 'plus') THEN
    UPDATE public.payment_orders SET activation_status = 'activation_failed', activation_error_code = 'INVALID_ORDER_PLAN' WHERE id = v_order.id;
    RETURN jsonb_build_object('ok', false, 'outcome', 'activation_failed', 'error_code', 'INVALID_ORDER_PLAN');
  END IF;

  v_scope := COALESCE(v_order.subscription_scope, 'personal');
  v_months := COALESCE(NULLIF((v_order.plan_snapshot ->> 'duration_months')::integer, 0), v_order.duration_months,
    CASE v_order.billing_cycle WHEN 'monthly' THEN 1 WHEN 'quarterly' THEN 3 WHEN 'yearly' THEN 12 ELSE NULL END);
  IF v_months IS NULL OR v_months NOT IN (1, 3, 12) THEN
    UPDATE public.payment_orders SET activation_status = 'activation_failed', activation_error_code = 'INVALID_DURATION_MONTHS' WHERE id = v_order.id;
    RETURN jsonb_build_object('ok', false, 'outcome', 'activation_failed', 'error_code', 'INVALID_DURATION_MONTHS');
  END IF;

  IF v_scope = 'group' THEN
    v_limits_snapshot := COALESCE(v_order.plan_snapshot -> 'group_limits', '{}'::jsonb);
  END IF;

  SELECT * INTO v_curr_sub FROM public.user_subscriptions
  WHERE user_id = v_order.user_id AND status IN ('active', 'grace_period')
  FOR UPDATE LIMIT 1;
  v_has_curr := FOUND;
  IF v_has_curr THEN
    SELECT * INTO v_curr_plan FROM public.subscription_plans WHERE id = v_curr_sub.plan_id;
    v_prev_plan_id := v_curr_sub.plan_id;
    v_prev_expires := v_curr_sub.expires_at;
    v_curr_scope := COALESCE(v_curr_sub.subscription_scope, 'personal');
  END IF;

  -- Nhóm của chủ đơn (khóa hàng nhóm trước khi thay đổi subscription)
  IF v_scope = 'group' THEN
    SELECT * INTO v_group FROM public.subscription_groups
    WHERE owner_user_id = v_order.user_id AND status <> 'archived' FOR UPDATE;
    IF FOUND THEN
      IF v_group.status = 'suspended' THEN
        v_review_code := 'GROUP_SUSPENDED_REVIEW';
      END IF;
      v_group_id := v_group.id;
    END IF;
  END IF;

  IF v_review_code IS NULL AND v_order.transaction_type = 'upgrade' THEN
    -- Nâng cấp hợp lệ: cấp cao hơn (cùng phạm vi) HOẶC cá nhân -> nhóm với cấp >= hiện tại
    IF NOT v_has_curr
       OR (v_order.source_subscription_id IS NOT NULL AND v_curr_sub.id <> v_order.source_subscription_id)
       OR (v_order.source_subscription_version IS NOT NULL AND COALESCE(v_curr_sub.version, 1) <> v_order.source_subscription_version)
       OR NOT (
         (v_curr_scope = v_scope AND v_target_plan.tier_level > COALESCE(v_curr_plan.tier_level, 0))
         OR (v_curr_scope = 'personal' AND v_scope = 'group' AND v_target_plan.tier_level >= COALESCE(v_curr_plan.tier_level, 0))
       ) THEN
      v_review_code := 'UPGRADE_SOURCE_CHANGED_REVIEW';
    ELSIF v_order.proration_credit_vnd > 0 THEN
      SELECT count(*) INTO v_consumed_already FROM public.subscription_paid_segments
      WHERE subscription_id = v_curr_sub.id AND status = 'consumed_by_upgrade' AND consumed_by_order_id IS DISTINCT FROM v_order.id;
      SELECT count(*) INTO v_unconsumed_expected FROM public.subscription_paid_segments
      WHERE subscription_id = v_curr_sub.id AND status = 'active' AND segment_ends_at > v_order.created_at;
      IF v_consumed_already > 0 OR v_unconsumed_expected = 0 THEN
        v_review_code := 'PRORATION_CREDIT_ALREADY_CONSUMED';
      END IF;
    END IF;
  END IF;

  IF v_review_code IS NULL AND v_order.transaction_type <> 'upgrade' AND v_has_curr
     AND NOT (v_curr_sub.expires_at IS NOT NULL AND v_curr_sub.expires_at <= v_now
              AND (v_curr_sub.grace_until IS NULL OR v_curr_sub.grace_until <= v_now))
     AND v_curr_plan.code <> 'free' AND v_curr_sub.source = 'payment'
     AND NOT (v_curr_sub.plan_id = v_target_plan.id AND v_curr_scope = v_scope) THEN
    v_review_code := CASE WHEN v_target_plan.tier_level > v_curr_plan.tier_level OR v_curr_scope <> v_scope
                          THEN 'UPGRADE_POLICY_REVIEW_REQUIRED' ELSE 'DOWNGRADE_POLICY_REVIEW_REQUIRED' END;
  END IF;

  IF v_review_code IS NOT NULL THEN
    UPDATE public.payment_orders
    SET activation_status = 'review_required', reconciliation_status = 'needs_review', activation_error_code = v_review_code
    WHERE id = v_order.id;
    RETURN jsonb_build_object('ok', false, 'outcome', 'review_required', 'error_code', v_review_code, 'order_id', v_order.id);
  END IF;

  -- Tạo nhóm lần đầu (chỉ khi chưa có nhóm chưa lưu trữ) – không bao giờ tạo nhóm trùng
  IF v_scope = 'group' AND v_group_id IS NULL THEN
    SELECT COALESCE(NULLIF(btrim(full_name), ''), 'giáo viên') INTO v_owner_name FROM public.profiles WHERE id = v_order.user_id;
    INSERT INTO public.subscription_groups (owner_user_id, name, plan_id, seat_limit, status, created_from_order_id)
    VALUES (v_order.user_id, left('Nhóm của ' || COALESCE(v_owner_name, 'giáo viên'), 80), v_target_plan.id,
            GREATEST(1, LEAST(3, COALESCE(v_order.seat_limit, 3))), 'active', v_order.id)
    RETURNING * INTO v_group;
    v_group_id := v_group.id;
    v_group_created := true;
  END IF;

  -- ============================ NHÁNH A: NÂNG CẤP ============================
  IF v_order.transaction_type = 'upgrade' THEN
    UPDATE public.user_subscriptions SET status = 'upgraded', upgraded_at = v_now WHERE id = v_curr_sub.id;

    v_new_start := v_now;
    v_new_expires := public.fn_v2_add_calendar_months_vn(v_new_start, v_months);
    v_seg_start := v_new_start;

    INSERT INTO public.user_subscriptions (user_id, plan_id, status, billing_cycle, source, started_at, expires_at, last_order_id,
                                           subscription_scope, group_id, limits_snapshot)
    VALUES (v_order.user_id, v_target_plan.id, 'active', v_order.billing_cycle, 'payment', v_new_start, v_new_expires, v_order.id,
            v_scope, v_group_id, v_limits_snapshot)
    RETURNING id INTO v_sub_id;

    UPDATE public.user_subscriptions SET upgraded_to_subscription_id = v_sub_id WHERE id = v_curr_sub.id;

    UPDATE public.subscription_paid_segments
    SET status = 'consumed_by_upgrade', consumed_by_order_id = v_order.id, consumed_at = v_now, consumed_credit_vnd = v_order.proration_credit_vnd
    WHERE subscription_id = v_curr_sub.id AND status = 'active';

    v_action_type := CASE WHEN v_curr_sub.source = 'payment' THEN 'upgrade_from_basic' ELSE 'upgrade_from_unpaid' END;
    v_audit_action := 'upgrade';

  -- ======================= NHÁNH B: MỚI / GIA HẠN ============================
  ELSIF v_has_curr AND v_curr_sub.expires_at IS NOT NULL AND v_curr_sub.expires_at <= v_now
        AND (v_curr_sub.grace_until IS NULL OR v_curr_sub.grace_until <= v_now) THEN
    UPDATE public.user_subscriptions SET status = 'expired' WHERE id = v_curr_sub.id;
    v_new_start := v_now;
    v_new_expires := public.fn_v2_add_calendar_months_vn(v_new_start, v_months);
    v_seg_start := v_new_start;
    INSERT INTO public.user_subscriptions (user_id, plan_id, status, billing_cycle, source, started_at, expires_at, last_order_id,
                                           subscription_scope, group_id, limits_snapshot)
    VALUES (v_order.user_id, v_target_plan.id, 'active', v_order.billing_cycle, 'payment', v_new_start, v_new_expires, v_order.id,
            v_scope, v_group_id, v_limits_snapshot)
    RETURNING id INTO v_sub_id;
    v_action_type := 'renew_after_expiry';
    v_audit_action := 'renew';

  ELSIF v_has_curr AND (v_curr_plan.code = 'free' OR v_curr_sub.source <> 'payment') THEN
    UPDATE public.user_subscriptions SET status = 'cancelled', cancelled_at = v_now WHERE id = v_curr_sub.id;
    v_new_start := v_now;
    v_new_expires := public.fn_v2_add_calendar_months_vn(v_new_start, v_months);
    v_seg_start := v_new_start;
    INSERT INTO public.user_subscriptions (user_id, plan_id, status, billing_cycle, source, started_at, expires_at, last_order_id,
                                           subscription_scope, group_id, limits_snapshot)
    VALUES (v_order.user_id, v_target_plan.id, 'active', v_order.billing_cycle, 'payment', v_new_start, v_new_expires, v_order.id,
            v_scope, v_group_id, v_limits_snapshot)
    RETURNING id INTO v_sub_id;
    v_action_type := 'activate_new';
    v_audit_action := 'assign';

  ELSIF v_has_curr THEN
    -- Gia hạn CÙNG gói & CÙNG phạm vi khi còn hạn -> nối tiếp hạn (không reset quota)
    v_new_start := v_curr_sub.started_at;
    v_seg_start := GREATEST(COALESCE(v_curr_sub.expires_at, v_now), v_now);
    v_new_expires := public.fn_v2_add_calendar_months_vn(v_seg_start, v_months);
    UPDATE public.user_subscriptions
    SET status = 'active', billing_cycle = v_order.billing_cycle, source = 'payment', expires_at = v_new_expires,
        grace_until = NULL, cancelled_at = NULL, last_order_id = v_order.id,
        limits_snapshot = CASE WHEN v_scope = 'group' THEN v_limits_snapshot ELSE limits_snapshot END
    WHERE id = v_curr_sub.id
    RETURNING id INTO v_sub_id;
    v_action_type := 'renew_active';
    v_audit_action := 'renew';

  ELSE
    v_new_start := v_now;
    v_new_expires := public.fn_v2_add_calendar_months_vn(v_new_start, v_months);
    v_seg_start := v_new_start;
    INSERT INTO public.user_subscriptions (user_id, plan_id, status, billing_cycle, source, started_at, expires_at, last_order_id,
                                           subscription_scope, group_id, limits_snapshot)
    VALUES (v_order.user_id, v_target_plan.id, 'active', v_order.billing_cycle, 'payment', v_new_start, v_new_expires, v_order.id,
            v_scope, v_group_id, v_limits_snapshot)
    RETURNING id INTO v_sub_id;
    v_action_type := 'activate_new';
    v_audit_action := 'assign';
  END IF;

  -- Đồng bộ nhóm: trỏ subscription hiện hành, cấp gói, đảm bảo chủ nhóm là thành viên 'owner'
  IF v_scope = 'group' THEN
    UPDATE public.subscription_groups
    SET subscription_id = v_sub_id, plan_id = v_target_plan.id,
        seat_limit = GREATEST(1, LEAST(3, COALESCE(v_order.seat_limit, seat_limit)))
    WHERE id = v_group_id;

    IF NOT EXISTS (SELECT 1 FROM public.subscription_group_members
                   WHERE group_id = v_group_id AND user_id = v_order.user_id AND status = 'active') THEN
      -- Chủ đơn đang là thành viên nhóm khác (race hiếm gặp) -> kết thúc membership cũ, có nhật ký
      SELECT * INTO v_other_mem FROM public.subscription_group_members
      WHERE user_id = v_order.user_id AND status = 'active' FOR UPDATE;
      IF FOUND THEN
        UPDATE public.subscription_group_members
        SET status = 'left', ended_at = v_now, ended_reason = 'became_owner_of_paid_group', ended_by = v_order.user_id
        WHERE id = v_other_mem.id;
        PERFORM public.fn_v2_log_group_event(v_other_mem.group_id, 'member_left', 'system', v_order.user_id, v_order.user_id, NULL,
          jsonb_build_object('reason', 'became_owner_of_paid_group', 'order_id', v_order.id));
      END IF;
      INSERT INTO public.subscription_group_members (group_id, user_id, role, status, joined_at)
      VALUES (v_group_id, v_order.user_id, 'owner', 'active', v_now);
    END IF;

    UPDATE public.payment_orders SET group_id = v_group_id WHERE id = v_order.id AND group_id IS DISTINCT FROM v_group_id;

    PERFORM public.fn_v2_log_group_event(v_group_id,
      CASE WHEN v_group_created THEN 'group_created' WHEN v_order.transaction_type = 'upgrade' THEN 'group_upgraded' ELSE 'group_renewed' END,
      'payment', v_order.user_id, NULL, NULL,
      jsonb_build_object('order_id', v_order.id, 'order_code', v_order.order_code, 'plan_code', v_target_plan.code,
                         'billing_cycle', v_order.billing_cycle, 'expires_at', v_new_expires));
  END IF;

  -- Phân đoạn thanh toán thực thu của đơn này (phục vụ khấu trừ lần sau)
  INSERT INTO public.subscription_paid_segments (user_id, subscription_id, payment_order_id, plan_id, billing_cycle,
                                                 paid_amount_vnd, segment_starts_at, segment_ends_at, status)
  VALUES (v_order.user_id, v_sub_id, v_order.id, v_target_plan.id, v_order.billing_cycle,
          v_order.paid_amount_vnd, v_seg_start, v_new_expires, 'active')
  ON CONFLICT (payment_order_id) DO NOTHING;

  INSERT INTO public.subscription_order_activations (payment_order_id, user_id, subscription_id, plan_id, action_type, billing_cycle,
    duration_months, previous_expires_at, new_started_at, new_expires_at, actor_type, actor_user_id, activated_at)
  VALUES (v_order.id, v_order.user_id, v_sub_id, v_target_plan.id, v_action_type, v_order.billing_cycle,
    v_months, v_prev_expires, v_new_start, v_new_expires, v_actor, p_actor_user_id, v_now);

  INSERT INTO public.subscription_audit_log (user_id, subscription_id, previous_plan_id, new_plan_id, action, actor_type, actor_user_id, reason, metadata)
  VALUES (
    v_order.user_id, v_sub_id, v_prev_plan_id, v_target_plan.id, v_audit_action, v_actor, p_actor_user_id,
    CASE
      WHEN v_order.transaction_type = 'upgrade' THEN
        format('Nâng cấp từ %s (%s) lên %s (%s, %s tháng) từ đơn %s (khấu trừ %s VND)',
          upper(COALESCE(v_order.source_plan_code, 'basic')), v_curr_scope, upper(v_target_plan.code), v_scope, v_months, v_order.order_code, v_order.proration_credit_vnd)
      ELSE
        format('Kích hoạt gói %s (%s, %s tháng) từ đơn %s', upper(v_target_plan.code), v_scope, v_months, v_order.order_code)
    END,
    jsonb_build_object(
      'order_id', v_order.id, 'order_code', v_order.order_code, 'transaction_type', v_order.transaction_type,
      'subscription_scope', v_scope, 'group_id', v_group_id,
      'source_subscription_id', v_order.source_subscription_id, 'source_plan_code', v_order.source_plan_code,
      'source_expires_at', v_order.source_expires_at,
      'original_amount_vnd', COALESCE(v_order.original_amount_vnd, v_order.amount_vnd),
      'discount_amount_vnd', COALESCE(v_order.discount_amount_vnd, 0),
      'proration_credit_vnd', COALESCE(v_order.proration_credit_vnd, 0),
      'amount_vnd', v_order.amount_vnd, 'paid_amount_vnd', v_order.paid_amount_vnd,
      'billing_cycle', v_order.billing_cycle, 'duration_months', v_months, 'action_type', v_action_type,
      'previous_expires_at', v_prev_expires, 'new_expires_at', v_new_expires
    )
  );

  UPDATE public.payment_orders
  SET activation_status = 'activated', activated_subscription_id = v_sub_id, activated_at = v_now, activation_error_code = NULL
  WHERE id = v_order.id;

  RETURN jsonb_build_object(
    'ok', true, 'outcome', 'activated', 'order_id', v_order.id, 'subscription_id', v_sub_id,
    'plan_code', v_target_plan.code, 'subscription_scope', v_scope, 'group_id', v_group_id,
    'group_created', v_group_created, 'transaction_type', v_order.transaction_type, 'action_type', v_action_type,
    'proration_credit_vnd', v_order.proration_credit_vnd, 'started_at', v_new_start, 'expires_at', v_new_expires
  );
END;
$$;
REVOKE ALL ON FUNCTION public.rpc_activate_paid_subscription(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_activate_paid_subscription(uuid, text, uuid) TO service_role;

-- ==============================================================================
-- 15. RPC QUẢN TRỊ (bắt buộc public.is_admin() + admin_activity_logs)
-- ==============================================================================

-- 15.1 Cập nhật cấu hình gói nhóm (giá, số chỗ <= 3, quota, rate limit, mở bán, duyệt quota)
CREATE OR REPLACE FUNCTION public.admin_update_group_plan(
  p_plan_code text,
  p_price_monthly_vnd integer,
  p_price_quarterly_vnd integer,
  p_price_yearly_vnd integer,
  p_seat_limit integer,
  p_group_ai_daily_limit integer,
  p_group_ai_monthly_limit integer,
  p_member_ai_daily_limit integer,
  p_member_ai_monthly_limit integer,
  p_member_rate_limit_per_minute integer,
  p_group_rate_limit_per_minute integer,
  p_member_max_concurrent integer,
  p_group_max_concurrent integer,
  p_is_purchasable boolean,
  p_purchasable_cycles text[],
  p_quota_status text,
  p_feature_monthly_caps jsonb DEFAULT '{}'::jsonb,
  p_reason text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_before public.subscription_group_plans%ROWTYPE;
  v_after public.subscription_group_plans%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501'; END IF;
  IF p_reason IS NULL OR char_length(btrim(p_reason)) < 5 THEN
    RAISE EXCEPTION 'INVALID_REASON: Vui lòng nhập lý do tối thiểu 5 ký tự.' USING ERRCODE = '22023';
  END IF;
  IF p_is_purchasable AND COALESCE(p_quota_status, '') <> 'approved' THEN
    RAISE EXCEPTION 'QUOTA_NOT_APPROVED: Cần duyệt quota trước khi mở bán gói nhóm.' USING ERRCODE = '22023';
  END IF;

  SELECT g.* INTO v_before FROM public.subscription_group_plans g WHERE g.plan_code = p_plan_code FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PLAN_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;

  UPDATE public.subscription_group_plans SET
    price_monthly_vnd = p_price_monthly_vnd,
    price_quarterly_vnd = p_price_quarterly_vnd,
    price_yearly_vnd = p_price_yearly_vnd,
    seat_limit = p_seat_limit,
    group_ai_daily_limit = p_group_ai_daily_limit,
    group_ai_monthly_limit = p_group_ai_monthly_limit,
    member_ai_daily_limit = p_member_ai_daily_limit,
    member_ai_monthly_limit = p_member_ai_monthly_limit,
    member_rate_limit_per_minute = p_member_rate_limit_per_minute,
    group_rate_limit_per_minute = p_group_rate_limit_per_minute,
    member_max_concurrent = p_member_max_concurrent,
    group_max_concurrent = p_group_max_concurrent,
    is_purchasable = COALESCE(p_is_purchasable, false),
    purchasable_cycles = COALESCE(p_purchasable_cycles, ARRAY['monthly', 'quarterly', 'yearly']::text[]),
    quota_status = COALESCE(p_quota_status, 'pending_approval'),
    feature_monthly_caps = COALESCE(p_feature_monthly_caps, '{}'::jsonb),
    config_version = config_version + 1,
    updated_by = auth.uid()
  WHERE plan_id = v_before.plan_id
  RETURNING * INTO v_after;

  PERFORM public.fn_v2_log_admin_activity('plans', 'update_group_plan', 'subscription_group_plan', p_plan_code,
    format('Cập nhật gói nhóm %s (v%s)', upper(p_plan_code), v_after.config_version),
    to_jsonb(v_before), to_jsonb(v_after), p_reason);

  RETURN to_jsonb(v_after);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_update_group_plan(text, integer, integer, integer, integer, integer, integer, integer, integer, integer, integer, integer, integer, boolean, text[], text, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_group_plan(text, integer, integer, integer, integer, integer, integer, integer, integer, integer, integer, integer, integer, boolean, text[], text, jsonb, text) TO authenticated;

-- 15.2 Danh sách nhóm (tìm kiếm + lọc)
CREATE OR REPLACE FUNCTION public.admin_list_subscription_groups(
  p_search text DEFAULT NULL,
  p_status text DEFAULT 'all',
  p_limit integer DEFAULT 50,
  p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_month text := to_char(timezone('Asia/Ho_Chi_Minh'::text, now()), 'YYYY-MM');
  v_rows jsonb;
  v_total integer;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501'; END IF;

  WITH base AS (
    SELECT g.*, st.state, pr.full_name AS owner_name, au.email::text AS owner_email
    FROM public.subscription_groups g
    CROSS JOIN LATERAL (SELECT public.fn_v2_group_state(g.id, NULL) AS state) st
    LEFT JOIN public.profiles pr ON pr.id = g.owner_user_id
    LEFT JOIN auth.users au ON au.id = g.owner_user_id
    WHERE (p_search IS NULL OR btrim(p_search) = ''
           OR g.name ILIKE '%' || btrim(p_search) || '%'
           OR g.id::text = btrim(p_search)
           OR pr.full_name ILIKE '%' || btrim(p_search) || '%'
           OR au.email ILIKE '%' || btrim(p_search) || '%')
      AND (p_status IS NULL OR p_status = 'all'
           OR (p_status = 'active' AND (st.state ->> 'is_active')::boolean)
           OR (p_status = 'expired' AND g.status = 'active' AND NOT (st.state ->> 'is_active')::boolean)
           OR g.status = p_status)
  )
  SELECT COALESCE(max(b.total_rows), 0)::integer,
         COALESCE(jsonb_agg(jsonb_build_object(
           'group_id', b.id, 'name', b.name, 'owner_user_id', b.owner_user_id,
           'owner_name', b.owner_name, 'owner_email', b.owner_email,
           'plan_code', b.state ->> 'plan_code', 'group_status', b.status,
           'is_active', (b.state ->> 'is_active')::boolean,
           'subscription_state', b.state ->> 'subscription_state',
           'started_at', b.state ->> 'started_at', 'expires_at', b.state ->> 'expires_at',
           'seat_limit', b.seat_limit,
           'seats_used', (SELECT count(*) FROM public.subscription_group_members m WHERE m.group_id = b.id AND m.status = 'active'),
           'group_monthly_limit', (b.state -> 'limits' ->> 'group_ai_monthly_limit')::integer,
           'group_monthly_used', (SELECT COALESCE(SUM(u.units_consumed), 0) FROM public.ai_usage u
                                  WHERE u.group_id = b.id AND u.usage_month = v_month AND u.usage_status IN ('reserved', 'succeeded')),
           'has_quota_override', (b.state ->> 'has_quota_override')::boolean,
           'created_at', b.created_at
         ) ORDER BY b.created_at DESC), '[]'::jsonb)
  INTO v_total, v_rows
  FROM (SELECT base.*, count(*) OVER () AS total_rows FROM base
        ORDER BY created_at DESC LIMIT LEAST(GREATEST(p_limit, 1), 200) OFFSET GREATEST(p_offset, 0)) b;

  RETURN jsonb_build_object('rows', v_rows, 'total_count', v_total, 'usage_month', v_month);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_list_subscription_groups(text, text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_subscription_groups(text, text, integer, integer) TO authenticated;

-- 15.3 Chi tiết nhóm (thành viên, usage từng người, lời mời, lịch sử membership, đơn hàng)
CREATE OR REPLACE FUNCTION public.admin_get_subscription_group(p_group_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_month text := to_char(timezone('Asia/Ho_Chi_Minh'::text, now()), 'YYYY-MM');
  v_g public.subscription_groups%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_g FROM public.subscription_groups WHERE id = p_group_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'GROUP_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;

  RETURN jsonb_build_object(
    'group', to_jsonb(v_g),
    'state', public.fn_v2_group_state(v_g.id, NULL),
    'usage_month', v_month,
    'members', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'user_id', m.user_id, 'full_name', pr.full_name, 'email', au.email::text, 'role', m.role, 'status', m.status,
        'joined_at', m.joined_at, 'ended_at', m.ended_at, 'ended_reason', m.ended_reason,
        'monthly_used', (SELECT COALESCE(SUM(u.units_consumed), 0) FROM public.ai_usage u
                         WHERE u.group_id = v_g.id AND u.user_id = m.user_id AND u.usage_month = v_month
                           AND u.usage_status IN ('reserved', 'succeeded')),
        'monthly_failed', (SELECT count(*) FROM public.ai_usage u
                           WHERE u.group_id = v_g.id AND u.user_id = m.user_id AND u.usage_month = v_month
                             AND u.usage_status IN ('failed', 'refunded'))
      ) ORDER BY m.status, m.joined_at)
      FROM public.subscription_group_members m
      LEFT JOIN public.profiles pr ON pr.id = m.user_id
      LEFT JOIN auth.users au ON au.id = m.user_id
      WHERE m.group_id = v_g.id), '[]'::jsonb),
    'invitations', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', i.id, 'invited_email', i.invited_email, 'status', i.status,
        'expires_at', i.expires_at, 'created_at', i.created_at, 'accepted_at', i.accepted_at) ORDER BY i.created_at DESC)
      FROM public.subscription_group_invitations i WHERE i.group_id = v_g.id), '[]'::jsonb),
    'events', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('event_type', e.event_type, 'actor_type', e.actor_type,
        'actor_user_id', e.actor_user_id, 'target_user_id', e.target_user_id, 'metadata', e.metadata,
        'created_at', e.created_at) ORDER BY e.created_at DESC)
      FROM (SELECT * FROM public.subscription_group_events WHERE group_id = v_g.id ORDER BY created_at DESC LIMIT 100) e), '[]'::jsonb),
    'orders', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('order_code', o.order_code, 'transaction_type', o.transaction_type,
        'billing_cycle', o.billing_cycle, 'amount_vnd', o.amount_vnd, 'paid_amount_vnd', o.paid_amount_vnd,
        'status', o.status, 'activation_status', o.activation_status, 'created_at', o.created_at) ORDER BY o.created_at DESC)
      FROM public.payment_orders o WHERE o.group_id = v_g.id), '[]'::jsonb)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.admin_get_subscription_group(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_subscription_group(uuid) TO authenticated;

-- 15.4 Điều chỉnh quota riêng cho 1 nhóm (audit, không sửa ledger)
CREATE OR REPLACE FUNCTION public.admin_set_group_quota_override(p_group_id uuid, p_override jsonb, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_before public.subscription_groups%ROWTYPE;
  v_clean jsonb := '{}'::jsonb;
  v_key text;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501'; END IF;
  IF p_reason IS NULL OR char_length(btrim(p_reason)) < 5 THEN
    RAISE EXCEPTION 'INVALID_REASON: Vui lòng nhập lý do tối thiểu 5 ký tự.' USING ERRCODE = '22023';
  END IF;
  IF p_override IS NULL OR jsonb_typeof(p_override) <> 'object' THEN
    RAISE EXCEPTION 'INVALID_OVERRIDE' USING ERRCODE = '22023';
  END IF;

  FOR v_key IN SELECT jsonb_object_keys(p_override) LOOP
    IF v_key IN ('group_ai_daily_limit', 'group_ai_monthly_limit', 'member_ai_daily_limit', 'member_ai_monthly_limit',
                 'member_rate_limit_per_minute', 'group_rate_limit_per_minute', 'member_max_concurrent', 'group_max_concurrent') THEN
      IF jsonb_typeof(p_override -> v_key) <> 'number' OR (p_override ->> v_key)::numeric < 0 OR (p_override ->> v_key)::numeric > 100000 THEN
        RAISE EXCEPTION 'INVALID_OVERRIDE_VALUE: %', v_key USING ERRCODE = '22023';
      END IF;
      v_clean := v_clean || jsonb_build_object(v_key, (p_override ->> v_key)::integer);
    ELSIF v_key = 'feature_monthly_caps' AND jsonb_typeof(p_override -> v_key) = 'object' THEN
      v_clean := v_clean || jsonb_build_object(v_key, p_override -> v_key);
    ELSE
      RAISE EXCEPTION 'INVALID_OVERRIDE_KEY: %', v_key USING ERRCODE = '22023';
    END IF;
  END LOOP;

  SELECT * INTO v_before FROM public.subscription_groups WHERE id = p_group_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'GROUP_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;

  UPDATE public.subscription_groups SET quota_override = v_clean WHERE id = p_group_id;
  PERFORM public.fn_v2_log_group_event(p_group_id, 'admin_quota_override', 'admin', auth.uid(), NULL, NULL,
    jsonb_build_object('before', v_before.quota_override, 'after', v_clean, 'reason', p_reason));
  PERFORM public.fn_v2_log_admin_activity('groups', 'set_quota_override', 'subscription_group', p_group_id::text,
    'Điều chỉnh quota riêng cho nhóm', jsonb_build_object('quota_override', v_before.quota_override),
    jsonb_build_object('quota_override', v_clean), p_reason);
  RETURN jsonb_build_object('ok', true, 'quota_override', v_clean);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_set_group_quota_override(uuid, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_group_quota_override(uuid, jsonb, text) TO authenticated;

-- 15.5 Tạm khóa / mở lại quyền lợi nhóm (không xóa nhóm, không xóa dữ liệu)
CREATE OR REPLACE FUNCTION public.admin_set_group_status(p_group_id uuid, p_status text, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_before public.subscription_groups%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501'; END IF;
  IF p_status NOT IN ('active', 'suspended') THEN RAISE EXCEPTION 'INVALID_STATUS' USING ERRCODE = '22023'; END IF;
  IF p_reason IS NULL OR char_length(btrim(p_reason)) < 5 THEN
    RAISE EXCEPTION 'INVALID_REASON: Vui lòng nhập lý do tối thiểu 5 ký tự.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_before FROM public.subscription_groups WHERE id = p_group_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'GROUP_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
  IF v_before.status = 'archived' THEN RAISE EXCEPTION 'GROUP_ARCHIVED' USING ERRCODE = '22023'; END IF;

  UPDATE public.subscription_groups SET status = p_status WHERE id = p_group_id;
  PERFORM public.fn_v2_log_group_event(p_group_id, 'admin_status_change', 'admin', auth.uid(), NULL, NULL,
    jsonb_build_object('from', v_before.status, 'to', p_status, 'reason', p_reason));
  PERFORM public.fn_v2_log_admin_activity('groups', 'set_status', 'subscription_group', p_group_id::text,
    format('Đổi trạng thái nhóm %s -> %s', v_before.status, p_status),
    jsonb_build_object('status', v_before.status), jsonb_build_object('status', p_status), p_reason);
  RETURN jsonb_build_object('ok', true, 'status', p_status);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_set_group_status(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_group_status(uuid, text, text) TO authenticated;

-- 15.6 Usage & chi phí AI (chi phí là ƯỚC TÍNH từ token metadata, không phải chi phí đã xác minh)
CREATE OR REPLACE FUNCTION public.admin_get_ai_usage_overview(p_month text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_month text := COALESCE(NULLIF(p_month, ''), to_char(timezone('Asia/Ho_Chi_Minh'::text, now()), 'YYYY-MM'));
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501'; END IF;
  IF v_month !~ '^\d{4}-\d{2}$' THEN RAISE EXCEPTION 'INVALID_MONTH' USING ERRCODE = '22023'; END IF;

  RETURN jsonb_build_object(
    'usage_month', v_month,
    'totals', (
      SELECT jsonb_build_object(
        'requests', count(*),
        'succeeded', count(*) FILTER (WHERE usage_status = 'succeeded'),
        'failed_or_refunded', count(*) FILTER (WHERE usage_status IN ('failed', 'refunded')),
        'reserved_now', count(*) FILTER (WHERE usage_status = 'reserved'),
        'units_counted', COALESCE(SUM(units_consumed) FILTER (WHERE usage_status IN ('reserved', 'succeeded')), 0),
        'input_tokens', COALESCE(SUM(NULLIF(metadata ->> 'input_tokens', '')::bigint), 0),
        'output_tokens', COALESCE(SUM(NULLIF(metadata ->> 'output_tokens', '')::bigint), 0),
        'provider_cost_incurred_refunds', count(*) FILTER (WHERE (metadata ->> 'provider_cost_incurred')::boolean IS TRUE
                                                           AND usage_status IN ('failed', 'refunded'))
      ) FROM public.ai_usage WHERE usage_month = v_month
    ),
    'by_source', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('quota_source', src, 'plan_code', plan_code, 'units', units, 'requests', reqs))
      FROM (
        SELECT COALESCE(u.quota_source, 'legacy') AS src, COALESCE(p.code, 'free') AS plan_code,
               COALESCE(SUM(u.units_consumed) FILTER (WHERE u.usage_status IN ('reserved', 'succeeded')), 0) AS units,
               count(*) AS reqs
        FROM public.ai_usage u LEFT JOIN public.subscription_plans p ON p.id = u.plan_id
        WHERE u.usage_month = v_month GROUP BY 1, 2 ORDER BY 3 DESC
      ) s), '[]'::jsonb),
    'by_feature', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('feature_code', feature_code, 'units', units, 'requests', reqs))
      FROM (
        SELECT feature_code, COALESCE(SUM(units_consumed) FILTER (WHERE usage_status IN ('reserved', 'succeeded')), 0) AS units, count(*) AS reqs
        FROM public.ai_usage WHERE usage_month = v_month GROUP BY 1 ORDER BY 2 DESC
      ) f), '[]'::jsonb),
    'top_groups', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('group_id', group_id, 'name', name, 'units', units, 'members_used', members))
      FROM (
        SELECT u.group_id, g.name, COALESCE(SUM(u.units_consumed), 0) AS units, count(DISTINCT u.user_id) AS members
        FROM public.ai_usage u JOIN public.subscription_groups g ON g.id = u.group_id
        WHERE u.usage_month = v_month AND u.usage_status IN ('reserved', 'succeeded')
        GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 20
      ) t), '[]'::jsonb),
    'top_users', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('user_id', user_id, 'full_name', full_name, 'units', units, 'failed', failed))
      FROM (
        SELECT u.user_id, pr.full_name,
               COALESCE(SUM(u.units_consumed) FILTER (WHERE u.usage_status IN ('reserved', 'succeeded')), 0) AS units,
               count(*) FILTER (WHERE u.usage_status IN ('failed', 'refunded')) AS failed
        FROM public.ai_usage u LEFT JOIN public.profiles pr ON pr.id = u.user_id
        WHERE u.usage_month = v_month GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 20
      ) t), '[]'::jsonb),
    'cost_note', 'Chi phí chưa được xác minh với hóa đơn nhà cung cấp; số token chỉ có khi Edge Function ghi metadata.'
  );
END;
$$;
REVOKE ALL ON FUNCTION public.admin_get_ai_usage_overview(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_ai_usage_overview(text) TO authenticated;

-- 15.7 Allowlist hỗ trợ phạm vi (giữ chữ ký cũ + thêm p_allowed_scopes mặc định personal)
DROP FUNCTION IF EXISTS public.admin_upsert_payment_allowlist(uuid, text[], text[], integer, integer, timestamptz, text);
CREATE OR REPLACE FUNCTION public.admin_upsert_payment_allowlist(
  p_user_id uuid,
  p_allowed_plan_codes text[],
  p_allowed_billing_cycles text[],
  p_max_amount_vnd integer,
  p_max_orders integer,
  p_valid_until timestamptz,
  p_reason text,
  p_allowed_scopes text[] DEFAULT ARRAY['personal']::text[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_before public.payment_test_allowlist%ROWTYPE;
  v_after public.payment_test_allowlist%ROWTYPE;
  v_now timestamptz := timezone('utc'::text, now());
  v_scopes text[] := COALESCE(p_allowed_scopes, ARRAY['personal']::text[]);
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501'; END IF;
  IF p_user_id IS NULL OR NOT EXISTS (SELECT 1 FROM auth.users WHERE id = p_user_id) THEN
    RAISE EXCEPTION 'USER_NOT_FOUND: Không tìm thấy tài khoản người dùng.' USING ERRCODE = 'P0002';
  END IF;
  IF p_reason IS NULL OR char_length(trim(p_reason)) < 5 THEN
    RAISE EXCEPTION 'INVALID_REASON: Vui lòng nhập lý do tối thiểu 5 ký tự.' USING ERRCODE = '22023';
  END IF;
  IF COALESCE(cardinality(p_allowed_plan_codes), 0) = 0 OR NOT (p_allowed_plan_codes <@ ARRAY['basic', 'plus']::text[]) THEN
    RAISE EXCEPTION 'INVALID_PLANS: Gói allowlist chỉ gồm basic, plus.' USING ERRCODE = '22023';
  END IF;
  IF COALESCE(cardinality(p_allowed_billing_cycles), 0) = 0 OR NOT (p_allowed_billing_cycles <@ ARRAY['monthly', 'quarterly', 'yearly']::text[]) THEN
    RAISE EXCEPTION 'INVALID_CYCLES: Chu kỳ allowlist chỉ gồm monthly, quarterly, yearly.' USING ERRCODE = '22023';
  END IF;
  IF cardinality(v_scopes) = 0 OR NOT (v_scopes <@ ARRAY['personal', 'group']::text[]) THEN
    RAISE EXCEPTION 'INVALID_SCOPES: Phạm vi chỉ gồm personal, group.' USING ERRCODE = '22023';
  END IF;
  -- Ràng buộc bảng: max_orders 1..10 (sửa lệch với bản cũ cho phép 100)
  IF COALESCE(p_max_amount_vnd, 0) < 2000 OR COALESCE(p_max_orders, 0) < 1 OR COALESCE(p_max_orders, 0) > 10 THEN
    RAISE EXCEPTION 'INVALID_LIMITS: Hạn mức tối thiểu 2.000 VND và 1–10 đơn.' USING ERRCODE = '22023';
  END IF;
  IF p_valid_until IS NULL OR p_valid_until <= v_now OR p_valid_until > v_now + interval '90 days' THEN
    RAISE EXCEPTION 'INVALID_VALID_UNTIL: Thời hạn allowlist phải trong 90 ngày tới.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_before FROM public.payment_test_allowlist WHERE user_id = p_user_id FOR UPDATE;

  INSERT INTO public.payment_test_allowlist (user_id, allowed_plan_codes, allowed_billing_cycles, allowed_scopes,
    max_amount_vnd, max_orders, valid_until, reason, created_by, created_at)
  VALUES (p_user_id, p_allowed_plan_codes, p_allowed_billing_cycles, v_scopes,
    p_max_amount_vnd, p_max_orders, p_valid_until, trim(p_reason), auth.uid(), v_now)
  ON CONFLICT (user_id) DO UPDATE
  SET allowed_plan_codes = EXCLUDED.allowed_plan_codes,
      allowed_billing_cycles = EXCLUDED.allowed_billing_cycles,
      allowed_scopes = EXCLUDED.allowed_scopes,
      max_amount_vnd = EXCLUDED.max_amount_vnd,
      max_orders = EXCLUDED.max_orders,
      valid_until = EXCLUDED.valid_until,
      reason = EXCLUDED.reason,
      created_by = EXCLUDED.created_by,
      created_at = v_now
  RETURNING * INTO v_after;

  PERFORM public.fn_v2_log_admin_activity('settings', 'upsert_allowlist', 'payment_test_allowlist', p_user_id::text,
    'Cấp / cập nhật allowlist thanh toán kiểm thử',
    CASE WHEN v_before.user_id IS NULL THEN NULL ELSE to_jsonb(v_before) END, to_jsonb(v_after), p_reason);

  RETURN to_jsonb(v_after);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_upsert_payment_allowlist(uuid, text[], text[], integer, integer, timestamptz, text, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_upsert_payment_allowlist(uuid, text[], text[], integer, integer, timestamptz, text, text[]) TO authenticated;

DROP FUNCTION IF EXISTS public.admin_list_payment_allowlist();
CREATE OR REPLACE FUNCTION public.admin_list_payment_allowlist()
RETURNS TABLE (
  user_id uuid, full_name text, email text, allowed_plan_codes text[], allowed_billing_cycles text[],
  allowed_scopes text[], max_amount_vnd integer, max_orders integer, used_orders integer,
  valid_until timestamptz, reason text, created_at timestamptz, is_currently_active boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := timezone('utc'::text, now());
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
  SELECT a.user_id, pr.full_name, au.email::text, a.allowed_plan_codes, a.allowed_billing_cycles,
         COALESCE(a.allowed_scopes, ARRAY['personal']::text[]), a.max_amount_vnd, a.max_orders,
         (SELECT count(*)::integer FROM public.payment_orders o
          WHERE o.user_id = a.user_id AND o.created_at >= a.created_at
            AND (o.status IN ('paid', 'mismatch_review') OR (o.status = 'pending' AND o.expires_at > v_now))),
         a.valid_until, a.reason, a.created_at, (a.valid_until > v_now)
  FROM public.payment_test_allowlist a
  LEFT JOIN public.profiles pr ON pr.id = a.user_id
  LEFT JOIN auth.users au ON au.id = a.user_id
  ORDER BY a.created_at DESC;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_list_payment_allowlist() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_payment_allowlist() TO authenticated;

-- 15.8 Danh sách đơn hàng: thêm phạm vi + nhóm + lọc phạm vi (doanh thu vẫn chỉ tính paid_amount thực thu)
DROP FUNCTION IF EXISTS public.admin_list_payment_orders(text, text, integer, integer, text);
CREATE OR REPLACE FUNCTION public.admin_list_payment_orders(
  p_search text DEFAULT NULL,
  p_status text DEFAULT NULL,
  p_limit integer DEFAULT 20,
  p_offset integer DEFAULT 0,
  p_transaction_type text DEFAULT 'all',
  p_scope text DEFAULT 'all'
)
RETURNS TABLE (
  id uuid, order_code text, provider_order_code bigint, payment_link_id text, user_id uuid,
  teacher_name text, teacher_email text, plan_code text, plan_name text, billing_cycle text,
  transaction_type text, source_plan_code text, source_expires_at timestamptz,
  original_amount_vnd integer, discount_amount_vnd integer, proration_credit_vnd integer,
  amount_vnd integer, paid_amount_vnd integer, promotion_code text, status text,
  activation_status text, activated_subscription_id uuid, activated_at timestamptz,
  activation_attempts integer, activation_error_code text, reconciliation_status text,
  refund_status text, failure_code text, reconciliation_note text, provider text,
  verified_at timestamptz, paid_at timestamptz, expires_at timestamptz, created_at timestamptz,
  proration_snapshot jsonb, subscription_scope text, group_id uuid, seat_limit integer, total_count bigint
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501'; END IF;

  RETURN QUERY
  WITH base AS (
    SELECT o.id, o.order_code, o.provider_order_code, o.payment_link_id, o.user_id,
      pr.full_name AS teacher_name, au.email::text AS teacher_email,
      COALESCE(o.plan_snapshot ->> 'plan_code', p.code) AS plan_code,
      COALESCE(o.plan_snapshot ->> 'plan_name', p.name) AS plan_name,
      o.billing_cycle, o.transaction_type, o.source_plan_code, o.source_expires_at,
      COALESCE(o.original_amount_vnd, o.amount_vnd) AS original_amount_vnd,
      COALESCE(o.discount_amount_vnd, 0) AS discount_amount_vnd,
      COALESCE(o.proration_credit_vnd, 0) AS proration_credit_vnd,
      o.amount_vnd, o.paid_amount_vnd, o.promotion_code, o.status, o.activation_status,
      o.activated_subscription_id, o.activated_at, o.activation_attempts, o.activation_error_code,
      o.reconciliation_status, o.refund_status, o.failure_code, o.reconciliation_note, o.provider,
      o.verified_at, o.paid_at, o.expires_at, o.created_at, o.proration_snapshot,
      COALESCE(o.subscription_scope, 'personal') AS subscription_scope, o.group_id, COALESCE(o.seat_limit, 1) AS seat_limit
    FROM public.payment_orders o
    JOIN public.subscription_plans p ON p.id = o.plan_id
    LEFT JOIN public.profiles pr ON pr.id = o.user_id
    LEFT JOIN auth.users au ON au.id = o.user_id
    WHERE (
        p_status IS NULL OR p_status = 'all'
        OR (p_status = 'paid_unactivated' AND o.status = 'paid' AND o.activation_status <> 'activated')
        OR (p_status = 'pending_activation' AND o.status = 'paid' AND o.activation_status = 'pending_activation')
        OR (p_status = 'activation_failed' AND o.activation_status IN ('activation_failed', 'review_required'))
        OR (p_status = 'needs_review' AND (o.status = 'mismatch_review' OR o.activation_status = 'review_required'
            OR o.reconciliation_status IN ('needs_review', 'amount_mismatch', 'late_payment', 'cancelled_order_paid')))
        OR o.status = p_status)
      AND (p_transaction_type IS NULL OR p_transaction_type = 'all' OR o.transaction_type = p_transaction_type)
      AND (p_scope IS NULL OR p_scope = 'all' OR COALESCE(o.subscription_scope, 'personal') = p_scope)
      AND (p_search IS NULL OR trim(p_search) = ''
        OR o.order_code ILIKE '%' || trim(p_search) || '%'
        OR COALESCE(o.provider_order_code::text, '') ILIKE '%' || trim(p_search) || '%'
        OR COALESCE(o.payment_link_id, '') ILIKE '%' || trim(p_search) || '%'
        OR pr.full_name ILIKE '%' || trim(p_search) || '%'
        OR au.email ILIKE '%' || trim(p_search) || '%')
  )
  SELECT b.*, count(*) OVER () AS total_count
  FROM base b
  ORDER BY b.created_at DESC
  LIMIT LEAST(GREATEST(p_limit, 1), 100)
  OFFSET GREATEST(p_offset, 0);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_list_payment_orders(text, text, integer, integer, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_payment_orders(text, text, integer, integer, text, text) TO authenticated;

COMMIT;

-- ==============================================================================
-- FORWARD-FIX / ROLLBACK (chỉ dùng khi cần, chạy thủ công sau khi đánh giá):
--   * Không DROP bảng mới nếu đã có đơn nhóm / nhóm / usage nhóm (mất lịch sử).
--   * Cách tắt khẩn cấp gói nhóm không cần rollback:
--       UPDATE public.subscription_group_plans SET is_purchasable = false;
--       DELETE FROM ... KHÔNG cần; thu hồi allowlist 'group' qua Admin.
--   * Khôi phục hàm cũ: dùng file backup pg_get_functiondef đã xuất trước khi chạy (xem
--     docs/EDUFLOW_GROUP_SUBSCRIPTION_DATABASE.md mục Backup).
-- ==============================================================================
