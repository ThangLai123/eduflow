-- ==============================================================================
-- EDUFLOW V2 – PHASE 05D.3 – MIGRATION 11:
-- QUYỀN NÂNG TẠM CÓ THỜI HẠN (TEMPORARY ENTITLEMENT OVERRIDES)
-- FILE: supabase/migrations/20261126_11_v2_temporary_entitlement_overrides.sql
-- ==============================================================================
-- NGUYÊN TẮC BẢO TOÀN & AN TOÀN:
-- 1. Migration additive-only: KHÔNG xóa bảng, KHÔNG sửa/hủy bản ghi trong
--    `public.user_subscriptions`, KHÔNG chạm `public.payment_orders`, KHÔNG tạo
--    doanh thu giả, KHÔNG reset `public.ai_usage`.
-- 2. Tách bạch rõ 3 khái niệm:
--    - Base Subscription (`user_subscriptions`): gói thương mại thực tế đã mua.
--    - Temporary Override (`subscription_entitlement_overrides`): quyền bổ sung có hạn.
--    - Effective Entitlements (`fn_v2_resolve_effective_entitlement`): quyền hiệu lực
--      tập trung dùng chung cho `get_my_subscription`, `get_my_entitlements`,
--      `get_my_ai_usage`, `rpc_reserve_ai_quota` và RLS `teacher_materials`.
-- 3. Override KHÔNG ảnh hưởng đến tính giá, đơn hàng, gia hạn, nâng cấp hay doanh thu.
-- 4. Giới hạn cứng ở Phase 05D.3: tối đa 48 giờ, không cấp vô thời hạn, không tự cấp
--    quyền cho chính mình, bắt buộc lý do & Audit Log đầy đủ.
-- 5. KẾ HOẠCH ROLLBACK AN TOÀN:
--    - Thu hồi mọi override qua `admin_revoke_temporary_plan_override`, hoặc
--      DROP TABLE `public.subscription_entitlement_overrides` + DROP các hàm mới và
--      khôi phục lại định nghĩa `get_my_subscription`, `rpc_reserve_ai_quota`,
--      `admin_get_business_overview` từ Migration 03/10. Toàn bộ `user_subscriptions`,
--      `payment_orders`, `teacher_materials`, `ai_usage` còn nguyên vẹn 100%.
-- ==============================================================================

BEGIN;

-- ==============================================================================
-- 1. BẢNG QUYỀN BỔ SUNG CÓ THỜI HẠN: public.subscription_entitlement_overrides
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.subscription_entitlement_overrides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  override_plan_id uuid NOT NULL REFERENCES public.subscription_plans(id) ON DELETE RESTRICT,
  starts_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  expires_at timestamptz NOT NULL,
  granted_by uuid DEFAULT NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  revoked_at timestamptz DEFAULT NULL,
  revoked_by uuid DEFAULT NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  revocation_reason text DEFAULT NULL,

  CONSTRAINT chk_sub_override_dates CHECK (expires_at > starts_at),
  CONSTRAINT chk_sub_override_max_48h CHECK (expires_at <= starts_at + interval '48 hours'),
  CONSTRAINT chk_sub_override_reason CHECK (char_length(trim(reason)) >= 5),
  CONSTRAINT chk_sub_override_revocation CHECK (
    revoked_at IS NULL OR char_length(trim(COALESCE(revocation_reason, ''))) >= 3
  )
);

-- Bảo đảm tại mọi thời điểm mỗi user chỉ có TỐI ĐA 1 bản ghi override chưa bị thu hồi
-- (kết hợp advisory lock trong RPC để chống cấp trùng khi gọi đồng thời)
CREATE UNIQUE INDEX IF NOT EXISTS uq_sub_entitlement_overrides_one_unrevoked
  ON public.subscription_entitlement_overrides (user_id)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_sub_entitlement_overrides_user_window
  ON public.subscription_entitlement_overrides (user_id, starts_at, expires_at)
  WHERE revoked_at IS NULL;

ALTER TABLE public.subscription_entitlement_overrides ENABLE ROW LEVEL SECURITY;

-- Khóa chặt quyền trực tiếp: giáo viên CHỈ được SELECT dòng của chính mình;
-- tuyệt đối KHÔNG cấp INSERT/UPDATE/DELETE trực tiếp cho authenticated/anon.
REVOKE ALL ON TABLE public.subscription_entitlement_overrides FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.subscription_entitlement_overrides TO authenticated;

DROP POLICY IF EXISTS "v2_sub_overrides_select_own_or_admin" ON public.subscription_entitlement_overrides;
CREATE POLICY "v2_sub_overrides_select_own_or_admin"
  ON public.subscription_entitlement_overrides
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id OR public.is_admin());

-- ==============================================================================
-- 2. HÀM NỘI BỘ TẬP TRUNG XÁC ĐỊNH QUYỀN HIỆU LỰC (SINGLE SOURCE OF TRUTH)
--    Tách bạch Base Subscription vs Temporary Override vs Effective Entitlements.
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.fn_v2_resolve_effective_entitlement(p_user_id uuid)
RETURNS TABLE (
  -- Thông tin Base Subscription (gói thương mại gốc, KHÔNG bị override ghi đè)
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

  -- Thông tin Temporary Override (nếu đang hiệu lực tại thời điểm v_now)
  has_active_override boolean,
  override_id uuid,
  override_plan_id uuid,
  override_plan_code text,
  override_plan_name text,
  override_starts_at timestamptz,
  override_expires_at timestamptz,
  override_reason text,

  -- Thông tin Effective Entitlements (quyền chức năng & hạn mức AI hiệu lực)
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
  v_now timestamptz := timezone('utc'::text, now());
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

  v_ov public.subscription_entitlement_overrides%ROWTYPE;
  v_ov_plan public.subscription_plans%ROWTYPE;
  v_use_override boolean := false;

  v_eff_plan public.subscription_plans%ROWTYPE;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_INPUT: p_user_id không được rỗng.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_free
  FROM public.subscription_plans
  WHERE code = 'free'
  LIMIT 1;

  IF v_free.id IS NULL THEN
    RAISE EXCEPTION 'CONFIG_MISSING: Gói mặc định free chưa được khởi tạo trong public.subscription_plans.';
  END IF;

  -- A. Xác định Base Subscription (gói gốc đã mua/được gán trong user_subscriptions)
  SELECT * INTO v_sub
  FROM public.user_subscriptions us
  WHERE us.user_id = p_user_id
  ORDER BY
    CASE WHEN us.status IN ('active', 'grace_period') THEN 0 ELSE 1 END,
    us.created_at DESC
  LIMIT 1;

  v_has_sub := FOUND;

  IF NOT v_has_sub THEN
    v_base_plan := v_free;
    v_base_eff_plan := v_free;
    v_base_status := 'default_free';
    v_base_cycle := 'none';
    v_base_fallback_free := true;
    v_base_expired := false;
    v_base_in_grace := false;
  ELSE
    SELECT * INTO v_base_plan
    FROM public.subscription_plans sp
    WHERE sp.id = v_sub.plan_id;

    v_base_cycle := v_sub.billing_cycle;

    IF v_sub.status = 'active' AND (v_sub.expires_at IS NULL OR v_sub.expires_at > v_now) THEN
      v_base_eff_plan := v_base_plan;
      v_base_status := 'active';
      v_base_fallback_free := false;
      v_base_expired := false;
      v_base_in_grace := false;
    ELSIF (
      (v_sub.status = 'grace_period' AND v_sub.grace_until IS NOT NULL AND v_sub.grace_until > v_now)
      OR (v_sub.status = 'active' AND v_sub.expires_at IS NOT NULL AND v_sub.expires_at <= v_now AND v_sub.grace_until IS NOT NULL AND v_sub.grace_until > v_now)
    ) THEN
      v_base_eff_plan := v_base_plan;
      v_base_status := 'grace_period';
      v_base_fallback_free := false;
      v_base_expired := false;
      v_base_in_grace := true;
    ELSE
      v_base_eff_plan := v_free;
      v_base_status := CASE WHEN v_sub.status = 'cancelled' THEN 'cancelled' ELSE 'expired' END;
      v_base_fallback_free := true;
      v_base_expired := true;
      v_base_in_grace := false;
    END IF;
  END IF;

  -- B. Kiểm tra Temporary Override đang hiệu lực (starts_at <= now < expires_at và chưa bị thu hồi)
  SELECT * INTO v_ov
  FROM public.subscription_entitlement_overrides ov
  WHERE ov.user_id = p_user_id
    AND ov.revoked_at IS NULL
    AND ov.starts_at <= v_now
    AND ov.expires_at > v_now
  ORDER BY ov.created_at DESC
  LIMIT 1;

  IF FOUND THEN
    SELECT * INTO v_ov_plan
    FROM public.subscription_plans sp
    WHERE sp.id = v_ov.override_plan_id;

    -- Override chỉ nâng quyền lên cao hơn gói nền hiệu lực (không bao giờ hạ quyền gói đã mua)
    IF v_ov_plan.id IS NOT NULL AND v_ov_plan.tier_level > v_base_eff_plan.tier_level THEN
      v_use_override := true;
    END IF;
  END IF;

  -- C. Chốt Effective Entitlements
  IF v_use_override THEN
    v_eff_plan := v_ov_plan;
  ELSE
    v_eff_plan := v_base_eff_plan;
  END IF;

  RETURN QUERY SELECT
    CASE WHEN v_has_sub THEN v_sub.id ELSE NULL::uuid END,
    p_user_id,
    v_base_plan.id,
    v_base_plan.code,
    v_base_plan.name,
    v_base_plan.tier_level,
    v_base_status,
    v_base_cycle,
    CASE WHEN v_has_sub THEN v_sub.started_at ELSE NULL::timestamptz END,
    CASE WHEN v_has_sub THEN v_sub.expires_at ELSE NULL::timestamptz END,
    CASE WHEN v_has_sub THEN v_sub.grace_until ELSE NULL::timestamptz END,
    CASE WHEN v_has_sub THEN v_sub.cancelled_at ELSE NULL::timestamptz END,
    v_base_fallback_free,
    v_base_expired,
    v_base_in_grace,

    v_use_override,
    CASE WHEN v_use_override THEN v_ov.id ELSE NULL::uuid END,
    CASE WHEN v_use_override THEN v_ov_plan.id ELSE NULL::uuid END,
    CASE WHEN v_use_override THEN v_ov_plan.code ELSE NULL::text END,
    CASE WHEN v_use_override THEN v_ov_plan.name ELSE NULL::text END,
    CASE WHEN v_use_override THEN v_ov.starts_at ELSE NULL::timestamptz END,
    CASE WHEN v_use_override THEN v_ov.expires_at ELSE NULL::timestamptz END,
    CASE WHEN v_use_override THEN v_ov.reason ELSE NULL::text END,

    v_eff_plan.id,
    v_eff_plan.code,
    v_eff_plan.name,
    v_eff_plan.tier_level,
    (v_eff_plan.code = 'free'),
    v_eff_plan.ai_daily_limit,
    v_eff_plan.ai_monthly_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_v2_resolve_effective_entitlement(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_v2_resolve_effective_entitlement(uuid) TO service_role;

-- ==============================================================================
-- 3. ĐỒNG BỘ public.get_my_subscription() QUA HÀM TẬP TRUNG
--    (Giữ nguyên hoàn toàn chữ ký 18 cột cũ để tương thích 100% frontend/tests:
--     plan_code + started_at + expires_at là Base Subscription;
--     effective_plan_code + tier_level + ai_daily_limit + ai_monthly_limit là Effective!)
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.get_my_subscription()
RETURNS TABLE (
  subscription_id uuid,
  user_id uuid,
  plan_id uuid,
  plan_code text,
  plan_name text,
  tier_level integer,
  subscription_status text,
  effective_plan_code text,
  billing_cycle text,
  started_at timestamptz,
  expires_at timestamptz,
  grace_until timestamptz,
  cancelled_at timestamptz,
  is_fallback_free boolean,
  is_expired boolean,
  in_grace_period boolean,
  ai_daily_limit integer,
  ai_monthly_limit integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_res record;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Yêu cầu đăng nhập để xem thông tin gói.' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_res
  FROM public.fn_v2_resolve_effective_entitlement(v_uid)
  LIMIT 1;

  RETURN QUERY SELECT
    v_res.base_subscription_id,
    v_res.user_id,
    v_res.effective_plan_id,
    v_res.base_plan_code,
    v_res.effective_plan_name,
    v_res.effective_tier_level,
    v_res.base_subscription_status,
    v_res.effective_plan_code,
    v_res.base_billing_cycle,
    v_res.base_started_at,
    v_res.base_expires_at,
    v_res.base_grace_until,
    v_res.base_cancelled_at,
    v_res.effective_is_fallback_free,
    CASE WHEN v_res.has_active_override THEN false ELSE v_res.base_is_expired END,
    v_res.base_in_grace_period,
    v_res.effective_ai_daily_limit,
    v_res.effective_ai_monthly_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_subscription() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_subscription() TO authenticated;

-- ==============================================================================
-- 4. RPC GIÁO VIÊN: public.get_my_active_entitlement_override()
--    Trả về thông tin chi tiết quyền kiểm thử tạm thời đang hiệu lực (nếu có)
--    để hiển thị tách bạch với gói đã mua trong mục "Gói của tôi".
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.get_my_active_entitlement_override()
RETURNS TABLE (
  override_id uuid,
  override_plan_code text,
  override_plan_name text,
  base_plan_code text,
  base_expires_at timestamptz,
  starts_at timestamptz,
  expires_at timestamptz,
  reason text,
  source_label text,
  is_active boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_res record;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Yêu cầu đăng nhập.' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_res
  FROM public.fn_v2_resolve_effective_entitlement(v_uid)
  LIMIT 1;

  IF NOT v_res.has_active_override THEN
    RETURN;
  END IF;

  RETURN QUERY SELECT
    v_res.override_id,
    v_res.override_plan_code,
    v_res.override_plan_name,
    v_res.base_plan_code,
    v_res.base_expires_at,
    v_res.override_starts_at,
    v_res.override_expires_at,
    v_res.override_reason,
    'Quyền kiểm thử do Admin cấp'::text,
    true;
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_active_entitlement_override() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_active_entitlement_override() TO authenticated;

-- ==============================================================================
-- 5. ĐỒNG BỘ public.rpc_reserve_ai_quota(...) QUA HÀM TẬP TRUNG
--    (Giữ chỗ nguyên tử, tôn trọng override đang hiệu lực, KHÔNG reset quota cũ,
--     khi override hết hạn tự quay về hạn mức BASIC và chặn nếu đã dùng >= limit BASIC)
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
  v_eff record;
  v_existing_plan public.subscription_plans%ROWTYPE;
  v_has_feature boolean := false;
  v_daily_used integer := 0;
  v_monthly_used integer := 0;
  v_inserted_id uuid;
  v_final_meta jsonb;
BEGIN
  IF p_user_id IS NULL OR p_request_id IS NULL OR p_units < 1 THEN
    RAISE EXCEPTION 'INVALID_INPUT: Thiếu p_user_id, p_request_id hoặc p_units không hợp lệ.' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 20260301));

  -- 1. Idempotency theo (user_id, request_id)
  SELECT * INTO v_existing
  FROM public.ai_usage au
  WHERE au.user_id = p_user_id AND au.request_id = p_request_id
  LIMIT 1;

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

  -- 2. Xác định quyền hiệu lực tập trung (Base Subscription + Temporary Override)
  SELECT * INTO v_eff
  FROM public.fn_v2_resolve_effective_entitlement(p_user_id)
  LIMIT 1;

  -- 3. Kiểm tra feature_code theo tier_level hiệu lực
  SELECT EXISTS (
    SELECT 1
    FROM public.plan_features pf
    JOIN public.subscription_plans sp ON sp.id = pf.plan_id
    WHERE sp.tier_level <= v_eff.effective_tier_level
      AND pf.feature_code = p_feature_code
      AND pf.enabled = true
      AND NOT EXISTS (
        SELECT 1
        FROM public.plan_features pf_deny
        JOIN public.subscription_plans sp_deny ON sp_deny.id = pf_deny.plan_id
        WHERE sp_deny.tier_level <= v_eff.effective_tier_level
          AND sp_deny.tier_level > sp.tier_level
          AND pf_deny.feature_code = pf.feature_code
          AND pf_deny.enabled = false
      )
  ) INTO v_has_feature;

  IF NOT v_has_feature THEN
    RETURN QUERY SELECT
      false, 'FEATURE_NOT_IN_PLAN'::text, NULL::uuid, v_eff.effective_plan_code,
      0, v_eff.effective_ai_daily_limit, 0, v_eff.effective_ai_monthly_limit;
    RETURN;
  END IF;

  -- 4. Tính tổng lượt đã giữ chỗ / thành công (KHÔNG reset lịch sử khi đổi override)
  SELECT COALESCE(SUM(au.units_consumed), 0)::integer INTO v_daily_used
  FROM public.ai_usage au
  WHERE au.user_id = p_user_id
    AND au.usage_date = v_today
    AND au.usage_status IN ('reserved', 'succeeded');

  SELECT COALESCE(SUM(au.units_consumed), 0)::integer INTO v_monthly_used
  FROM public.ai_usage au
  WHERE au.user_id = p_user_id
    AND au.usage_month = v_month
    AND au.usage_status IN ('reserved', 'succeeded');

  IF (v_daily_used + p_units) > v_eff.effective_ai_daily_limit THEN
    RETURN QUERY SELECT
      false, 'DAILY_QUOTA_EXCEEDED'::text, NULL::uuid, v_eff.effective_plan_code,
      v_daily_used, v_eff.effective_ai_daily_limit, v_monthly_used, v_eff.effective_ai_monthly_limit;
    RETURN;
  END IF;

  IF (v_monthly_used + p_units) > v_eff.effective_ai_monthly_limit THEN
    RETURN QUERY SELECT
      false, 'MONTHLY_QUOTA_EXCEEDED'::text, NULL::uuid, v_eff.effective_plan_code,
      v_daily_used, v_eff.effective_ai_daily_limit, v_monthly_used, v_eff.effective_ai_monthly_limit;
    RETURN;
  END IF;

  v_final_meta := COALESCE(p_metadata, '{}'::jsonb);
  IF v_eff.has_active_override THEN
    v_final_meta := v_final_meta || jsonb_build_object(
      'entitlement_override_id', v_eff.override_id,
      'base_plan_code', v_eff.base_plan_code,
      'effective_plan_code', v_eff.effective_plan_code
    );
  END IF;

  -- 5. Chèn bản ghi reserved nguyên tử
  INSERT INTO public.ai_usage (
    user_id, plan_id, feature_code, request_id, usage_status,
    units_consumed, usage_date, usage_month, metadata
  )
  VALUES (
    p_user_id, v_eff.effective_plan_id, p_feature_code, p_request_id, 'reserved',
    p_units, v_today, v_month, v_final_meta
  )
  RETURNING id INTO v_inserted_id;

  RETURN QUERY SELECT
    true, 'RESERVED'::text, v_inserted_id, v_eff.effective_plan_code,
    (v_daily_used + p_units), v_eff.effective_ai_daily_limit,
    (v_monthly_used + p_units), v_eff.effective_ai_monthly_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_reserve_ai_quota(uuid, text, uuid, integer, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_reserve_ai_quota(uuid, text, uuid, integer, jsonb) TO service_role;

-- ==============================================================================
-- 6. RPC QUẢN TRỊ: CẤP & THU HỒI QUYỀN TẠM THỜI (ADMIN ONLY + AUDIT LOG)
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.admin_grant_temporary_plan_override(
  p_target_user_id uuid,
  p_plan_code text,
  p_duration_hours integer DEFAULT 48,
  p_reason text DEFAULT '',
  p_starts_at timestamptz DEFAULT NULL
)
RETURNS public.subscription_entitlement_overrides
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_admin_id uuid := auth.uid();
  v_now timestamptz := timezone('utc'::text, now());
  v_starts timestamptz := COALESCE(p_starts_at, v_now);
  v_expires timestamptz;
  v_plan public.subscription_plans%ROWTYPE;
  v_base record;
  v_inserted public.subscription_entitlement_overrides%ROWTYPE;
BEGIN
  IF v_admin_id IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN_ADMIN_ONLY: Chỉ Quản trị viên EduFlow hợp lệ mới được cấp quyền kiểm thử tạm thời.' USING ERRCODE = '42501';
  END IF;

  IF p_target_user_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_INPUT: Thiếu p_target_user_id.' USING ERRCODE = '22023';
  END IF;

  -- Chống tự cấp quyền cho chính tài khoản Admin đang thao tác
  IF p_target_user_id = v_admin_id THEN
    RAISE EXCEPTION 'SELF_GRANT_FORBIDDEN: Không được phép tự cấp quyền tạm thời cho chính mình.' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p_target_user_id) THEN
    RAISE EXCEPTION 'USER_NOT_FOUND: Không tìm thấy tài khoản giáo viên đích.' USING ERRCODE = 'P0002';
  END IF;

  IF p_plan_code NOT IN ('basic', 'plus') THEN
    RAISE EXCEPTION 'INVALID_PLAN: Chỉ hỗ trợ cấp quyền tạm thời cho gói basic hoặc plus.' USING ERRCODE = '22023';
  END IF;

  IF p_duration_hours IS NULL OR p_duration_hours < 1 OR p_duration_hours > 48 THEN
    RAISE EXCEPTION 'INVALID_DURATION: Thời hạn quyền tạm thời ở giai đoạn này phải từ 1 đến 48 giờ (không cấp vô thời hạn).' USING ERRCODE = '22023';
  END IF;

  IF char_length(trim(COALESCE(p_reason, ''))) < 5 THEN
    RAISE EXCEPTION 'AUDIT_REASON_REQUIRED: Bắt buộc nhập lý do cấp quyền tối thiểu 5 ký tự.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_plan FROM public.subscription_plans WHERE code = p_plan_code LIMIT 1;
  IF v_plan.id IS NULL THEN
    RAISE EXCEPTION 'INVALID_PLAN: Mã gói % không tồn tại.', p_plan_code USING ERRCODE = '22023';
  END IF;

  v_expires := v_starts + make_interval(hours => p_duration_hours);
  IF v_expires <= v_now THEN
    RAISE EXCEPTION 'INVALID_EXPIRY: Thời điểm hết hạn phải lớn hơn hiện tại.' USING ERRCODE = '22023';
  END IF;

  -- Khóa advisory theo từng user để chống cấp trùng khi gọi RPC đồng thời
  PERFORM pg_advisory_xact_lock(hashtextextended(p_target_user_id::text, 20261126));

  -- Đóng sạch các bản ghi override đã tự hết hạn trước đây (giữ lịch sử, không xóa)
  UPDATE public.subscription_entitlement_overrides
  SET revoked_at = expires_at,
      revocation_reason = 'Hết hiệu lực tự động trước lượt cấp mới'
  WHERE user_id = p_target_user_id
    AND revoked_at IS NULL
    AND expires_at <= v_now;

  -- Không cho phép tồn tại 2 override đang hiệu lực/đang chờ hiệu lực mâu thuẫn nhau
  IF EXISTS (
    SELECT 1
    FROM public.subscription_entitlement_overrides
    WHERE user_id = p_target_user_id
      AND revoked_at IS NULL
      AND expires_at > v_now
  ) THEN
    RAISE EXCEPTION 'OVERRIDE_ALREADY_ACTIVE: Tài khoản đang có quyền tạm thời chưa hết hạn. Hãy thu hồi trước khi cấp mới.' USING ERRCODE = '23505';
  END IF;

  SELECT * INTO v_base
  FROM public.fn_v2_resolve_effective_entitlement(p_target_user_id)
  LIMIT 1;

  INSERT INTO public.subscription_entitlement_overrides (
    user_id,
    override_plan_id,
    starts_at,
    expires_at,
    granted_by,
    reason
  )
  VALUES (
    p_target_user_id,
    v_plan.id,
    v_starts,
    v_expires,
    v_admin_id,
    trim(p_reason)
  )
  RETURNING * INTO v_inserted;

  INSERT INTO public.subscription_audit_log (
    user_id,
    subscription_id,
    previous_plan_id,
    new_plan_id,
    action,
    actor_type,
    actor_user_id,
    reason,
    metadata
  )
  VALUES (
    p_target_user_id,
    v_base.base_subscription_id,
    v_base.base_plan_id,
    v_plan.id,
    'admin_adjust',
    'admin',
    v_admin_id,
    trim(p_reason),
    jsonb_build_object(
      'override_type', 'temporary_entitlement_override',
      'override_action', 'grant',
      'override_id', v_inserted.id,
      'override_plan_code', v_plan.code,
      'base_plan_code', v_base.base_plan_code,
      'base_expires_at', v_base.base_expires_at,
      'starts_at', v_inserted.starts_at,
      'expires_at', v_inserted.expires_at,
      'duration_hours', p_duration_hours,
      'base_subscription_preserved', true
    )
  );

  RETURN v_inserted;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_grant_temporary_plan_override(uuid, text, integer, text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_grant_temporary_plan_override(uuid, text, integer, text, timestamptz) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_revoke_temporary_plan_override(
  p_target_user_id uuid,
  p_reason text DEFAULT ''
)
RETURNS public.subscription_entitlement_overrides
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_admin_id uuid := auth.uid();
  v_now timestamptz := timezone('utc'::text, now());
  v_updated public.subscription_entitlement_overrides%ROWTYPE;
  v_base record;
  v_ov_plan public.subscription_plans%ROWTYPE;
BEGIN
  IF v_admin_id IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN_ADMIN_ONLY: Chỉ Quản trị viên EduFlow hợp lệ mới được thu hồi quyền tạm thời.' USING ERRCODE = '42501';
  END IF;

  IF p_target_user_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_INPUT: Thiếu p_target_user_id.' USING ERRCODE = '22023';
  END IF;

  IF char_length(trim(COALESCE(p_reason, ''))) < 3 THEN
    RAISE EXCEPTION 'AUDIT_REASON_REQUIRED: Bắt buộc nhập lý do thu hồi tối thiểu 3 ký tự.' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_target_user_id::text, 20261126));

  UPDATE public.subscription_entitlement_overrides
  SET revoked_at = v_now,
      revoked_by = v_admin_id,
      revocation_reason = trim(p_reason)
  WHERE user_id = p_target_user_id
    AND revoked_at IS NULL
  RETURNING * INTO v_updated;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'OVERRIDE_NOT_FOUND: Tài khoản không có quyền tạm thời nào đang mở để thu hồi.' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_ov_plan FROM public.subscription_plans WHERE id = v_updated.override_plan_id;
  SELECT * INTO v_base FROM public.fn_v2_resolve_effective_entitlement(p_target_user_id) LIMIT 1;

  INSERT INTO public.subscription_audit_log (
    user_id,
    subscription_id,
    previous_plan_id,
    new_plan_id,
    action,
    actor_type,
    actor_user_id,
    reason,
    metadata
  )
  VALUES (
    p_target_user_id,
    v_base.base_subscription_id,
    v_ov_plan.id,
    v_base.base_plan_id,
    'admin_adjust',
    'admin',
    v_admin_id,
    trim(p_reason),
    jsonb_build_object(
      'override_type', 'temporary_entitlement_override',
      'override_action', 'revoke',
      'override_id', v_updated.id,
      'revoked_plan_code', v_ov_plan.code,
      'restored_effective_plan_code', v_base.effective_plan_code,
      'base_expires_at', v_base.base_expires_at,
      'revoked_at', v_updated.revoked_at
    )
  );

  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_revoke_temporary_plan_override(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_revoke_temporary_plan_override(uuid, text) TO authenticated;

-- ==============================================================================
-- 7. ADMIN DASHBOARD: PHÂN BIỆT RÕ PLUS MUA THẬT vs PLUS TẠM THỜI (KHÔNG TÍNH DOANH THU)
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.admin_list_active_entitlement_overrides()
RETURNS TABLE (
  override_id uuid,
  user_id uuid,
  override_plan_code text,
  override_plan_name text,
  starts_at timestamptz,
  expires_at timestamptz,
  reason text,
  granted_by uuid,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := timezone('utc'::text, now());
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    ov.id,
    ov.user_id,
    sp.code,
    sp.name,
    ov.starts_at,
    ov.expires_at,
    ov.reason,
    ov.granted_by,
    ov.created_at
  FROM public.subscription_entitlement_overrides ov
  JOIN public.subscription_plans sp ON sp.id = ov.override_plan_id
  WHERE ov.revoked_at IS NULL
    AND ov.expires_at > v_now
  ORDER BY ov.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_active_entitlement_overrides() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_active_entitlement_overrides() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_get_business_overview()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := timezone('utc'::text, now());
  v_total_teachers bigint;
  v_active_basic bigint;
  v_active_plus bigint;
  v_active_temp_plus_overrides bigint;
  v_active_temp_overrides_total bigint;
  v_expired_subs bigint;
  v_expiring_soon bigint;
  v_pending_orders bigint;
  v_paid_orders bigint;
  v_pending_activation bigint;
  v_activation_failed bigint;
  v_needs_review_orders bigint;
  v_verified_paid_vnd bigint;
  v_refunded_vnd bigint;
  v_needs_review_vnd bigint;
  v_paid_unactivated bigint;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501';
  END IF;

  SELECT count(*) INTO v_total_teachers FROM public.profiles;

  -- Chỉ đếm gói thương mại/chính thức trong user_subscriptions (KHÔNG trộn override vào số khách mua PLUS)
  SELECT count(DISTINCT s.user_id) INTO v_active_basic
  FROM public.user_subscriptions s
  JOIN public.subscription_plans p ON p.id = s.plan_id
  WHERE p.code = 'basic'
    AND s.status IN ('active', 'grace_period')
    AND (s.expires_at IS NULL OR s.expires_at > v_now);

  SELECT count(DISTINCT s.user_id) INTO v_active_plus
  FROM public.user_subscriptions s
  JOIN public.subscription_plans p ON p.id = s.plan_id
  WHERE p.code = 'plus'
    AND s.status IN ('active', 'grace_period')
    AND (s.expires_at IS NULL OR s.expires_at > v_now);

  -- Đếm riêng biệt các quyền kiểm thử tạm thời đang hiệu lực
  SELECT count(DISTINCT ov.user_id) INTO v_active_temp_overrides_total
  FROM public.subscription_entitlement_overrides ov
  WHERE ov.revoked_at IS NULL
    AND ov.starts_at <= v_now
    AND ov.expires_at > v_now;

  SELECT count(DISTINCT ov.user_id) INTO v_active_temp_plus_overrides
  FROM public.subscription_entitlement_overrides ov
  JOIN public.subscription_plans p ON p.id = ov.override_plan_id
  WHERE p.code = 'plus'
    AND ov.revoked_at IS NULL
    AND ov.starts_at <= v_now
    AND ov.expires_at > v_now;

  SELECT count(*) INTO v_expired_subs
  FROM public.user_subscriptions
  WHERE status = 'expired' OR (expires_at IS NOT NULL AND expires_at <= v_now);

  SELECT count(*) INTO v_expiring_soon
  FROM public.user_subscriptions s
  JOIN public.subscription_plans p ON p.id = s.plan_id
  WHERE p.code IN ('basic', 'plus')
    AND s.status IN ('active', 'grace_period')
    AND s.expires_at IS NOT NULL
    AND s.expires_at > v_now
    AND s.expires_at <= v_now + interval '7 days';

  SELECT count(*) INTO v_pending_orders FROM public.payment_orders WHERE status = 'pending';

  SELECT count(*), COALESCE(sum(COALESCE(paid_amount_vnd, amount_vnd)), 0)
    INTO v_paid_orders, v_verified_paid_vnd
  FROM public.payment_orders
  WHERE status = 'paid';

  SELECT count(*) INTO v_pending_activation
  FROM public.payment_orders
  WHERE status = 'paid' AND activation_status = 'pending_activation';

  SELECT count(*) INTO v_activation_failed
  FROM public.payment_orders
  WHERE status = 'paid' AND activation_status IN ('activation_failed', 'review_required');

  SELECT COALESCE(sum(COALESCE(paid_amount_vnd, amount_vnd)), 0)
    INTO v_refunded_vnd
  FROM public.payment_orders
  WHERE status = 'refunded' OR refund_status = 'refunded';

  SELECT count(*), COALESCE(sum(COALESCE(paid_amount_vnd, amount_vnd)), 0)
    INTO v_needs_review_orders, v_needs_review_vnd
  FROM public.payment_orders
  WHERE status = 'mismatch_review'
     OR activation_status = 'review_required'
     OR reconciliation_status IN ('needs_review', 'amount_mismatch', 'late_payment', 'cancelled_order_paid');

  SELECT count(*) INTO v_paid_unactivated
  FROM public.payment_orders
  WHERE status = 'paid' AND activation_status <> 'activated';

  RETURN jsonb_build_object(
    'total_teachers', v_total_teachers,
    'free_teachers', GREATEST(v_total_teachers - v_active_basic - v_active_plus, 0),
    'active_basic', v_active_basic,
    'active_plus', v_active_plus,
    'active_temporary_plus_overrides', v_active_temp_plus_overrides,
    'active_temporary_overrides_total', v_active_temp_overrides_total,
    'expired_subscriptions', v_expired_subs,
    'expiring_soon_subscriptions', v_expiring_soon,
    'pending_orders', v_pending_orders,
    'paid_orders', v_paid_orders,
    'pending_activation_orders', v_pending_activation,
    'activation_failed_orders', v_activation_failed,
    'needs_review_orders', v_needs_review_orders,
    'verified_transaction_vnd', v_verified_paid_vnd,
    'refunded_vnd', v_refunded_vnd,
    'needs_review_vnd', v_needs_review_vnd,
    'paid_unactivated_orders', v_paid_unactivated
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_business_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_business_overview() TO authenticated;

COMMIT;
