-- ==============================================================================
-- EDUFLOW V2 – PHASE 02A – MIGRATION 03
-- FILE: supabase/migrations/20261120_03_v2_subscription_rpcs.sql
-- MỤC ĐÍCH: Xây dựng hệ thống RPC bảo mật (SECURITY DEFINER + search_path cố định)
--           cho Giáo viên, Quản trị viên (Admin) và AI Quota nguyên tử (service_role).
-- ==============================================================================
-- QUY TẮC BẢO MẬT RPC:
-- 1. Mọi hàm đều cố định: SET search_path = public, pg_temp và tham chiếu rõ schema public.*
-- 2. RPC cho giáo viên TUYỆT ĐỐI KHÔNG nhận tham số user_id tùy ý; luôn dùng auth.uid().
-- 3. RPC quản trị bắt buộc kiểm tra auth.uid() IS NOT NULL AND public.is_admin().
-- 4. REVOKE ALL ON FUNCTION ... FROM PUBLIC, anon trước khi GRANT đúng vai trò.
-- 5. RPC giữ chỗ / quyết toán AI quota chỉ cấp quyền cho service_role (Edge Functions),
--    KHÔNG cấp quyền cho authenticated/anon để chống gọi trực tiếp từ trình duyệt.
-- ==============================================================================

BEGIN;

-- ==============================================================================
-- 1. RPC GIÁO VIÊN: public.get_my_subscription()
-- Trả về thông tin gói hiệu lực của người dùng hiện tại.
-- Nếu chưa có subscription hoặc đã hết hạn (qua cả grace_until) -> tự động trả FREE.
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
  v_now timestamptz := timezone('utc'::text, now());
  v_free public.subscription_plans%ROWTYPE;
  v_sub public.user_subscriptions%ROWTYPE;
  v_plan public.subscription_plans%ROWTYPE;
  v_has_sub boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Yêu cầu đăng nhập để xem thông tin gói.' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_free
  FROM public.subscription_plans
  WHERE code = 'free'
  LIMIT 1;

  IF v_free.id IS NULL THEN
    RAISE EXCEPTION 'CONFIG_MISSING: Gói mặc định free chưa được khởi tạo trong public.subscription_plans.';
  END IF;

  -- Ưu tiên bản ghi đang active/grace_period; nếu không có thì lấy bản ghi mới nhất để biết trạng thái hết hạn
  SELECT * INTO v_sub
  FROM public.user_subscriptions us
  WHERE us.user_id = v_uid
  ORDER BY
    CASE WHEN us.status IN ('active', 'grace_period') THEN 0 ELSE 1 END,
    us.created_at DESC
  LIMIT 1;

  v_has_sub := FOUND;

  -- Trường hợp 1: Tài khoản chưa có bản ghi subscription nào -> mặc định FREE
  IF NOT v_has_sub THEN
    RETURN QUERY SELECT
      NULL::uuid,
      v_uid,
      v_free.id,
      v_free.code,
      v_free.name,
      v_free.tier_level,
      'default_free'::text,
      v_free.code,
      'none'::text,
      NULL::timestamptz,
      NULL::timestamptz,
      NULL::timestamptz,
      NULL::timestamptz,
      true,
      false,
      false,
      v_free.ai_daily_limit,
      v_free.ai_monthly_limit;
    RETURN;
  END IF;

  SELECT * INTO v_plan
  FROM public.subscription_plans sp
  WHERE sp.id = v_sub.plan_id;

  -- Trường hợp 2: Đang active và còn hạn (hoặc vô thời hạn)
  IF v_sub.status = 'active' AND (v_sub.expires_at IS NULL OR v_sub.expires_at > v_now) THEN
    RETURN QUERY SELECT
      v_sub.id,
      v_uid,
      v_plan.id,
      v_plan.code,
      v_plan.name,
      v_plan.tier_level,
      'active'::text,
      v_plan.code,
      v_sub.billing_cycle,
      v_sub.started_at,
      v_sub.expires_at,
      v_sub.grace_until,
      v_sub.cancelled_at,
      false,
      false,
      false,
      v_plan.ai_daily_limit,
      v_plan.ai_monthly_limit;
    RETURN;
  END IF;

  -- Trường hợp 3: Đang trong thời gian ân hạn (grace_period) và chưa qua grace_until
  IF (
    (v_sub.status = 'grace_period' AND v_sub.grace_until IS NOT NULL AND v_sub.grace_until > v_now)
    OR (v_sub.status = 'active' AND v_sub.expires_at IS NOT NULL AND v_sub.expires_at <= v_now AND v_sub.grace_until IS NOT NULL AND v_sub.grace_until > v_now)
  ) THEN
    RETURN QUERY SELECT
      v_sub.id,
      v_uid,
      v_plan.id,
      v_plan.code,
      v_plan.name,
      v_plan.tier_level,
      'grace_period'::text,
      v_plan.code,
      v_sub.billing_cycle,
      v_sub.started_at,
      v_sub.expires_at,
      v_sub.grace_until,
      v_sub.cancelled_at,
      false,
      false,
      true,
      v_plan.ai_daily_limit,
      v_plan.ai_monthly_limit;
    RETURN;
  END IF;

  -- Trường hợp 4: Đã hết hạn hoặc đã hủy -> quyền hiệu lực quay về FREE (bảo toàn dữ liệu)
  RETURN QUERY SELECT
    v_sub.id,
    v_uid,
    v_free.id,
    v_plan.code,
    v_free.name,
    v_free.tier_level,
    CASE WHEN v_sub.status = 'cancelled' THEN 'cancelled'::text ELSE 'expired'::text END,
    v_free.code,
    v_sub.billing_cycle,
    v_sub.started_at,
    v_sub.expires_at,
    v_sub.grace_until,
    v_sub.cancelled_at,
    true,
    true,
    false,
    v_free.ai_daily_limit,
    v_free.ai_monthly_limit;
END;
$$;

-- ==============================================================================
-- 2. RPC GIÁO VIÊN: public.get_my_entitlements()
-- Trả về danh sách đầy đủ mã quyền (feature_codes) sau khi áp kế thừa FREE ⊂ BASIC ⊂ PLUS.
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.get_my_entitlements()
RETURNS TABLE (
  user_id uuid,
  effective_plan_code text,
  effective_plan_name text,
  tier_level integer,
  subscription_status text,
  expires_at timestamptz,
  is_fallback_free boolean,
  is_expired boolean,
  in_grace_period boolean,
  ai_daily_limit integer,
  ai_monthly_limit integer,
  feature_codes text[]
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_sub record;
  v_features text[];
BEGIN
  SELECT * INTO v_sub FROM public.get_my_subscription() LIMIT 1;

  -- Kế thừa lũy tiến: lấy mọi feature_code đang enabled=true thuộc các gói có tier_level <= gói hiệu lực
  -- Nếu cùng feature_code bị tắt tường minh (enabled=false) ở đúng gói hiện tại, loại trừ khỏi kết quả.
  SELECT COALESCE(array_agg(DISTINCT pf.feature_code ORDER BY pf.feature_code), ARRAY[]::text[])
  INTO v_features
  FROM public.plan_features pf
  JOIN public.subscription_plans sp ON sp.id = pf.plan_id
  WHERE sp.tier_level <= v_sub.tier_level
    AND pf.enabled = true
    AND NOT EXISTS (
      SELECT 1
      FROM public.plan_features pf_deny
      JOIN public.subscription_plans sp_deny ON sp_deny.id = pf_deny.plan_id
      WHERE sp_deny.tier_level <= v_sub.tier_level
        AND sp_deny.tier_level > sp.tier_level
        AND pf_deny.feature_code = pf.feature_code
        AND pf_deny.enabled = false
    );

  RETURN QUERY SELECT
    v_sub.user_id,
    v_sub.effective_plan_code,
    v_sub.plan_name,
    v_sub.tier_level,
    v_sub.subscription_status,
    v_sub.expires_at,
    v_sub.is_fallback_free,
    v_sub.is_expired,
    v_sub.in_grace_period,
    v_sub.ai_daily_limit,
    v_sub.ai_monthly_limit,
    v_features;
END;
$$;

-- ==============================================================================
-- 3. RPC GIÁO VIÊN: public.get_my_ai_usage()
-- Trả về thống kê lượt AI đã dùng và còn lại theo ngày/tháng (Asia/Ho_Chi_Minh).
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
  v_sub record;
  v_today date := (timezone('Asia/Ho_Chi_Minh'::text, now()))::date;
  v_month text := to_char(timezone('Asia/Ho_Chi_Minh'::text, now()), 'YYYY-MM');
  v_daily_used integer := 0;
  v_monthly_used integer := 0;
BEGIN
  SELECT * INTO v_sub FROM public.get_my_subscription() LIMIT 1;

  SELECT COALESCE(SUM(au.units_consumed), 0)::integer INTO v_daily_used
  FROM public.ai_usage au
  WHERE au.user_id = v_sub.user_id
    AND au.usage_date = v_today
    AND au.usage_status IN ('reserved', 'succeeded');

  SELECT COALESCE(SUM(au.units_consumed), 0)::integer INTO v_monthly_used
  FROM public.ai_usage au
  WHERE au.user_id = v_sub.user_id
    AND au.usage_month = v_month
    AND au.usage_status IN ('reserved', 'succeeded');

  RETURN QUERY SELECT
    v_sub.user_id,
    v_sub.effective_plan_code,
    'Asia/Ho_Chi_Minh'::text,
    v_today,
    v_month,
    v_sub.ai_daily_limit,
    v_daily_used,
    GREATEST(0, v_sub.ai_daily_limit - v_daily_used),
    v_sub.ai_monthly_limit,
    v_monthly_used,
    GREATEST(0, v_sub.ai_monthly_limit - v_monthly_used);
END;
$$;

-- ==============================================================================
-- 4. RPC QUẢN TRỊ: public.admin_assign_subscription(...)
-- Cấp mới hoặc gán gói cho một giáo viên (bắt buộc public.is_admin() + Audit Log).
-- Đóng an toàn mọi bản ghi active/grace_period cũ trước khi tạo bản ghi mới.
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.admin_assign_subscription(
  p_target_user_id uuid,
  p_plan_code text,
  p_billing_cycle text DEFAULT 'custom',
  p_expires_at timestamptz DEFAULT NULL,
  p_reason text DEFAULT '',
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS public.user_subscriptions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_admin_id uuid := auth.uid();
  v_now timestamptz := timezone('utc'::text, now());
  v_plan public.subscription_plans%ROWTYPE;
  v_prev public.user_subscriptions%ROWTYPE;
  v_new_sub public.user_subscriptions%ROWTYPE;
  v_has_prev boolean := false;
BEGIN
  IF v_admin_id IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN_ADMIN_ONLY: Chỉ Quản trị viên EduFlow hợp lệ mới được thực hiện thao tác này.' USING ERRCODE = '42501';
  END IF;

  IF p_target_user_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_INPUT: p_target_user_id không được để trống.' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p_target_user_id) THEN
    RAISE EXCEPTION 'USER_NOT_FOUND: Không tìm thấy tài khoản giáo viên đích.' USING ERRCODE = 'P0002';
  END IF;

  IF char_length(trim(COALESCE(p_reason, ''))) < 3 THEN
    RAISE EXCEPTION 'AUDIT_REASON_REQUIRED: Bắt buộc nhập lý do tối thiểu 3 ký tự khi cấp gói.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_plan
  FROM public.subscription_plans
  WHERE code = p_plan_code;

  IF v_plan.id IS NULL THEN
    RAISE EXCEPTION 'INVALID_PLAN: Mã gói % không tồn tại.', p_plan_code USING ERRCODE = '22023';
  END IF;

  IF p_plan_code <> 'free' AND p_expires_at IS NOT NULL AND p_expires_at <= v_now THEN
    RAISE EXCEPTION 'INVALID_EXPIRY: Ngày hết hạn phải lớn hơn thời điểm hiện tại.' USING ERRCODE = '22023';
  END IF;

  -- Khóa mức transaction theo từng user để chống race condition tạo 2 gói active cùng lúc
  PERFORM pg_advisory_xact_lock(hashtextextended(p_target_user_id::text, 20260201));

  SELECT * INTO v_prev
  FROM public.user_subscriptions
  WHERE user_id = p_target_user_id
    AND status IN ('active', 'grace_period')
  LIMIT 1;
  v_has_prev := FOUND;

  -- Chuyển subscription hiện hành (nếu có) sang cancelled trước khi chèn bản mới
  IF v_has_prev THEN
    UPDATE public.user_subscriptions
    SET status = 'cancelled',
        cancelled_at = v_now
    WHERE id = v_prev.id;
  END IF;

  INSERT INTO public.user_subscriptions (
    user_id,
    plan_id,
    status,
    billing_cycle,
    source,
    started_at,
    expires_at
  )
  VALUES (
    p_target_user_id,
    v_plan.id,
    'active',
    COALESCE(NULLIF(p_billing_cycle, ''), 'custom'),
    'admin_grant',
    v_now,
    CASE WHEN v_plan.code = 'free' THEN NULL ELSE p_expires_at END
  )
  RETURNING * INTO v_new_sub;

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
    v_new_sub.id,
    CASE WHEN v_has_prev THEN v_prev.plan_id ELSE NULL END,
    v_plan.id,
    'assign',
    'admin',
    v_admin_id,
    trim(p_reason),
    COALESCE(p_metadata, '{}'::jsonb) || jsonb_build_object(
      'billing_cycle', v_new_sub.billing_cycle,
      'expires_at', v_new_sub.expires_at
    )
  );

  RETURN v_new_sub;
END;
$$;

-- ==============================================================================
-- 5. RPC QUẢN TRỊ: public.admin_change_subscription(...)
-- Đổi gói, gia hạn, chuyển grace_period / expired / cancelled với Audit Log bắt buộc.
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.admin_change_subscription(
  p_target_user_id uuid,
  p_new_plan_code text DEFAULT NULL,
  p_new_status text DEFAULT NULL,
  p_new_expires_at timestamptz DEFAULT NULL,
  p_new_grace_until timestamptz DEFAULT NULL,
  p_reason text DEFAULT '',
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS public.user_subscriptions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_admin_id uuid := auth.uid();
  v_now timestamptz := timezone('utc'::text, now());
  v_curr public.user_subscriptions%ROWTYPE;
  v_prev_plan public.subscription_plans%ROWTYPE;
  v_new_plan public.subscription_plans%ROWTYPE;
  v_updated public.user_subscriptions%ROWTYPE;
  v_action text := 'admin_adjust';
  v_final_status text;
BEGIN
  IF v_admin_id IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN_ADMIN_ONLY: Chỉ Quản trị viên EduFlow hợp lệ mới được thực hiện thao tác này.' USING ERRCODE = '42501';
  END IF;

  IF char_length(trim(COALESCE(p_reason, ''))) < 3 THEN
    RAISE EXCEPTION 'AUDIT_REASON_REQUIRED: Bắt buộc nhập lý do tối thiểu 3 ký tự khi thay đổi gói.' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_target_user_id::text, 20260201));

  SELECT * INTO v_curr
  FROM public.user_subscriptions
  WHERE user_id = p_target_user_id
    AND status IN ('active', 'grace_period')
  LIMIT 1;

  IF v_curr.id IS NULL THEN
    -- Nếu chưa có gói active nhưng Admin truyền p_new_plan_code -> chuyển sang admin_assign_subscription
    IF p_new_plan_code IS NOT NULL THEN
      RETURN public.admin_assign_subscription(
        p_target_user_id,
        p_new_plan_code,
        'custom',
        p_new_expires_at,
        p_reason,
        p_metadata
      );
    END IF;
    RAISE EXCEPTION 'SUBSCRIPTION_NOT_FOUND: Tài khoản chưa có gói đang hoạt động để điều chỉnh.' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_prev_plan FROM public.subscription_plans WHERE id = v_curr.plan_id;

  IF p_new_plan_code IS NOT NULL THEN
    SELECT * INTO v_new_plan FROM public.subscription_plans WHERE code = p_new_plan_code;
    IF v_new_plan.id IS NULL THEN
      RAISE EXCEPTION 'INVALID_PLAN: Mã gói % không tồn tại.', p_new_plan_code USING ERRCODE = '22023';
    END IF;
  ELSE
    v_new_plan := v_prev_plan;
  END IF;

  v_final_status := COALESCE(p_new_status, v_curr.status);
  IF v_final_status NOT IN ('active', 'grace_period', 'expired', 'cancelled') THEN
    RAISE EXCEPTION 'INVALID_STATUS: Trạng thái % không hợp lệ.', v_final_status USING ERRCODE = '22023';
  END IF;

  -- Xác định loại action cho Audit Log
  IF v_final_status = 'cancelled' THEN
    v_action := 'cancel';
  ELSIF v_final_status = 'expired' THEN
    v_action := 'expire';
  ELSIF v_final_status = 'grace_period' THEN
    v_action := 'grace_start';
  ELSIF v_new_plan.tier_level > v_prev_plan.tier_level THEN
    v_action := 'upgrade';
  ELSIF v_new_plan.tier_level < v_prev_plan.tier_level THEN
    v_action := 'downgrade';
  ELSIF p_new_expires_at IS NOT NULL AND (v_curr.expires_at IS NULL OR p_new_expires_at > v_curr.expires_at) THEN
    v_action := 'renew';
  END IF;

  UPDATE public.user_subscriptions
  SET plan_id = v_new_plan.id,
      status = v_final_status,
      expires_at = COALESCE(p_new_expires_at, expires_at),
      grace_until = COALESCE(p_new_grace_until, grace_until),
      cancelled_at = CASE WHEN v_final_status = 'cancelled' THEN COALESCE(cancelled_at, v_now) ELSE cancelled_at END
  WHERE id = v_curr.id
  RETURNING * INTO v_updated;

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
    v_updated.id,
    v_prev_plan.id,
    v_new_plan.id,
    v_action,
    'admin',
    v_admin_id,
    trim(p_reason),
    COALESCE(p_metadata, '{}'::jsonb) || jsonb_build_object(
      'previous_status', v_curr.status,
      'new_status', v_updated.status,
      'previous_expires_at', v_curr.expires_at,
      'new_expires_at', v_updated.expires_at
    )
  );

  RETURN v_updated;
END;
$$;

-- ==============================================================================
-- 6. RPC QUẢN TRỊ: public.admin_update_plan_limits(...)
-- Cho phép Admin điều chỉnh hạn mức AI ngày/tháng trên DB mà không cần sửa code.
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.admin_update_plan_limits(
  p_plan_code text,
  p_ai_daily_limit integer,
  p_ai_monthly_limit integer,
  p_reason text
)
RETURNS public.subscription_plans
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_admin_id uuid := auth.uid();
  v_prev public.subscription_plans%ROWTYPE;
  v_updated public.subscription_plans%ROWTYPE;
BEGIN
  IF v_admin_id IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN_ADMIN_ONLY: Chỉ Quản trị viên EduFlow hợp lệ mới được cập nhật hạn mức gói.' USING ERRCODE = '42501';
  END IF;

  IF char_length(trim(COALESCE(p_reason, ''))) < 3 THEN
    RAISE EXCEPTION 'AUDIT_REASON_REQUIRED: Bắt buộc nhập lý do thay đổi hạn mức.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_prev FROM public.subscription_plans WHERE code = p_plan_code;
  IF v_prev.id IS NULL THEN
    RAISE EXCEPTION 'INVALID_PLAN: Mã gói % không tồn tại.', p_plan_code USING ERRCODE = '22023';
  END IF;

  UPDATE public.subscription_plans
  SET ai_daily_limit = p_ai_daily_limit,
      ai_monthly_limit = p_ai_monthly_limit
  WHERE id = v_prev.id
  RETURNING * INTO v_updated;

  INSERT INTO public.subscription_audit_log (
    user_id,
    previous_plan_id,
    new_plan_id,
    action,
    actor_type,
    actor_user_id,
    reason,
    metadata
  )
  VALUES (
    v_admin_id,
    v_prev.id,
    v_updated.id,
    'plan_limit_update',
    'admin',
    v_admin_id,
    trim(p_reason),
    jsonb_build_object(
      'plan_code', p_plan_code,
      'previous_daily_limit', v_prev.ai_daily_limit,
      'new_daily_limit', v_updated.ai_daily_limit,
      'previous_monthly_limit', v_prev.ai_monthly_limit,
      'new_monthly_limit', v_updated.ai_monthly_limit
    )
  );

  RETURN v_updated;
END;
$$;

-- ==============================================================================
-- 7. RPC NỘI BỘ SERVER (SERVICE_ROLE ONLY): public.rpc_reserve_ai_quota(...)
-- Giữ chỗ lượt AI NGUYÊN TỬ (chống race condition + chống tính trùng request_id).
-- KHÔNG CẤP QUYỀN cho authenticated/anon -> chỉ Edge Function (service_role) gọi.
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
  v_sub public.user_subscriptions%ROWTYPE;
  v_plan public.subscription_plans%ROWTYPE;
  v_has_feature boolean := false;
  v_daily_used integer := 0;
  v_monthly_used integer := 0;
  v_inserted_id uuid;
BEGIN
  IF p_user_id IS NULL OR p_request_id IS NULL OR p_units < 1 THEN
    RAISE EXCEPTION 'INVALID_INPUT: Thiếu p_user_id, p_request_id hoặc p_units không hợp lệ.' USING ERRCODE = '22023';
  END IF;

  -- Khóa advisory theo user trong suốt transaction -> loại bỏ 100% race condition khi gửi song song
  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 20260301));

  -- 1. Kiểm tra idempotency theo (user_id, request_id)
  SELECT * INTO v_existing
  FROM public.ai_usage au
  WHERE au.user_id = p_user_id AND au.request_id = p_request_id
  LIMIT 1;

  IF FOUND THEN
    SELECT * INTO v_plan FROM public.subscription_plans WHERE id = v_existing.plan_id;
    RETURN QUERY SELECT
      (v_existing.usage_status IN ('reserved', 'succeeded')),
      'IDEMPOTENT_REPLAY'::text,
      v_existing.id,
      COALESCE(v_plan.code, 'free'),
      0, COALESCE(v_plan.ai_daily_limit, 0),
      0, COALESCE(v_plan.ai_monthly_limit, 0);
    RETURN;
  END IF;

  -- 2. Xác định gói hiệu lực của p_user_id
  SELECT * INTO v_sub
  FROM public.user_subscriptions us
  WHERE us.user_id = p_user_id
    AND (
      (us.status = 'active' AND (us.expires_at IS NULL OR us.expires_at > v_now))
      OR (us.status = 'grace_period' AND us.grace_until IS NOT NULL AND us.grace_until > v_now)
      OR (us.status = 'active' AND us.expires_at IS NOT NULL AND us.expires_at <= v_now AND us.grace_until IS NOT NULL AND us.grace_until > v_now)
    )
  LIMIT 1;

  IF FOUND THEN
    SELECT * INTO v_plan FROM public.subscription_plans WHERE id = v_sub.plan_id;
  ELSE
    SELECT * INTO v_plan FROM public.subscription_plans WHERE code = 'free' LIMIT 1;
  END IF;

  -- 3. Kiểm tra quyền feature_code theo kế thừa tier_level
  SELECT EXISTS (
    SELECT 1
    FROM public.plan_features pf
    JOIN public.subscription_plans sp ON sp.id = pf.plan_id
    WHERE sp.tier_level <= v_plan.tier_level
      AND pf.feature_code = p_feature_code
      AND pf.enabled = true
  ) INTO v_has_feature;

  IF NOT v_has_feature THEN
    RETURN QUERY SELECT
      false, 'FEATURE_NOT_IN_PLAN'::text, NULL::uuid, v_plan.code,
      0, v_plan.ai_daily_limit, 0, v_plan.ai_monthly_limit;
    RETURN;
  END IF;

  -- 4. Tính tổng lượt đã giữ chỗ hoặc thành công trong ngày & tháng hiện tại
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

  IF (v_daily_used + p_units) > v_plan.ai_daily_limit THEN
    RETURN QUERY SELECT
      false, 'DAILY_QUOTA_EXCEEDED'::text, NULL::uuid, v_plan.code,
      v_daily_used, v_plan.ai_daily_limit, v_monthly_used, v_plan.ai_monthly_limit;
    RETURN;
  END IF;

  IF (v_monthly_used + p_units) > v_plan.ai_monthly_limit THEN
    RETURN QUERY SELECT
      false, 'MONTHLY_QUOTA_EXCEEDED'::text, NULL::uuid, v_plan.code,
      v_daily_used, v_plan.ai_daily_limit, v_monthly_used, v_plan.ai_monthly_limit;
    RETURN;
  END IF;

  -- 5. Chèn bản ghi reserved nguyên tử
  INSERT INTO public.ai_usage (
    user_id, plan_id, feature_code, request_id, usage_status,
    units_consumed, usage_date, usage_month, metadata
  )
  VALUES (
    p_user_id, v_plan.id, p_feature_code, p_request_id, 'reserved',
    p_units, v_today, v_month, COALESCE(p_metadata, '{}'::jsonb)
  )
  RETURNING id INTO v_inserted_id;

  RETURN QUERY SELECT
    true, 'RESERVED'::text, v_inserted_id, v_plan.code,
    (v_daily_used + p_units), v_plan.ai_daily_limit,
    (v_monthly_used + p_units), v_plan.ai_monthly_limit;
END;
$$;

-- ==============================================================================
-- 8. RPC NỘI BỘ SERVER (SERVICE_ROLE ONLY): public.rpc_finalize_ai_usage(...)
-- Cập nhật kết quả yêu cầu AI: succeeded | failed | refunded (tự nhả quota khi failed/refunded).
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.rpc_finalize_ai_usage(
  p_user_id uuid,
  p_request_id uuid,
  p_final_status text,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS public.ai_usage
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_updated public.ai_usage%ROWTYPE;
BEGIN
  IF p_final_status NOT IN ('succeeded', 'failed', 'refunded') THEN
    RAISE EXCEPTION 'INVALID_STATUS: p_final_status phải là succeeded, failed hoặc refunded.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.ai_usage
  SET usage_status = p_final_status,
      metadata = COALESCE(metadata, '{}'::jsonb) || COALESCE(p_metadata, '{}'::jsonb)
  WHERE user_id = p_user_id
    AND request_id = p_request_id
  RETURNING * INTO v_updated;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'AI_USAGE_NOT_FOUND: Không tìm thấy bản ghi ai_usage cho request_id này.' USING ERRCODE = 'P0002';
  END IF;

  RETURN v_updated;
END;
$$;

-- ==============================================================================
-- 9. PHÂN QUYỀN EXECUTE CHẶT CHẼ CHO TỪNG RPC
-- ==============================================================================
REVOKE ALL ON FUNCTION public.get_my_subscription() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_my_entitlements() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_my_ai_usage()     FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.admin_assign_subscription(uuid, text, text, timestamptz, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_change_subscription(uuid, text, text, timestamptz, timestamptz, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_update_plan_limits(text, integer, integer, text) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.rpc_reserve_ai_quota(uuid, text, uuid, integer, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rpc_finalize_ai_usage(uuid, uuid, text, jsonb)         FROM PUBLIC, anon, authenticated;

-- Cấp quyền cho giáo viên đã đăng nhập (RPC tự kiểm tra auth.uid())
GRANT EXECUTE ON FUNCTION public.get_my_subscription() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_entitlements() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_ai_usage()     TO authenticated;

-- Cấp quyền cho Admin app (RPC tự chặn cứng nếu NOT public.is_admin())
GRANT EXECUTE ON FUNCTION public.admin_assign_subscription(uuid, text, text, timestamptz, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_change_subscription(uuid, text, text, timestamptz, timestamptz, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_plan_limits(text, integer, integer, text) TO authenticated;

-- RPC quota AI CHỈ dành cho service_role (Edge Functions), không mở cho authenticated/anon
GRANT EXECUTE ON FUNCTION public.rpc_reserve_ai_quota(uuid, text, uuid, integer, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.rpc_finalize_ai_usage(uuid, uuid, text, jsonb)         TO service_role;

COMMIT;
