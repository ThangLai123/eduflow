-- ==============================================================================
-- EDUFLOW V2 – PHASE 05A – MIGRATION 08: SUBSCRIPTION COMMERCE, ORDERS & ADMIN RPCs
-- ==============================================================================
-- LƯU Ý TRIỂN KHAI:
-- - Additive-only migration (CHƯA chạy trên Supabase Production ở Phase 05A).
-- - KHÔNG sửa/xóa bảng cũ, KHÔNG thay đổi giá gói hay cờ `is_purchasable = false`.
-- - KHÔNG cho phép frontend INSERT/UPDATE trực tiếp vào `payment_orders` hay `payment_events`.
-- - Mọi RPC đều dùng SECURITY DEFINER + `SET search_path = public` + kiểm tra `auth.uid()`
--   hoặc `public.is_admin()`.
-- ==============================================================================

BEGIN;

-- 1. Mở rộng additive trên public.payment_orders (bảo toàn 100% dữ liệu cũ)
ALTER TABLE public.payment_orders
  ADD COLUMN IF NOT EXISTS duration_months integer DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS idempotency_key text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS request_payload_hash text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS cancelled_at timestamptz DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS plan_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.payment_orders
  DROP CONSTRAINT IF EXISTS chk_payment_orders_duration_months;
ALTER TABLE public.payment_orders
  ADD CONSTRAINT chk_payment_orders_duration_months
  CHECK (duration_months IS NULL OR duration_months IN (1, 3, 12));

ALTER TABLE public.payment_orders
  DROP CONSTRAINT IF EXISTS chk_payment_orders_provider;
ALTER TABLE public.payment_orders
  ADD CONSTRAINT chk_payment_orders_provider
  CHECK (provider IN ('pending_selection', 'payos', 'sepay', 'vnpay', 'momo', 'manual_transfer'));

CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_orders_user_idempotency
  ON public.payment_orders (user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_payment_orders_expires_pending
  ON public.payment_orders (expires_at)
  WHERE status = 'pending';

-- 2. Siết chặt RLS trên payment_orders và payment_events
ALTER TABLE public.payment_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_events ENABLE ROW LEVEL SECURITY;

REVOKE INSERT, UPDATE, DELETE ON public.payment_orders FROM anon, authenticated;
REVOKE ALL ON public.payment_events FROM anon, authenticated;

DROP POLICY IF EXISTS "v2_payment_orders_select_own" ON public.payment_orders;
CREATE POLICY "v2_payment_orders_select_own"
  ON public.payment_orders
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- 3. RPC Giáo viên: Tạo đơn hàng đăng ký / gia hạn gói (giá đọc hoàn toàn từ DB)
CREATE OR REPLACE FUNCTION public.create_subscription_order(
  p_plan_code text,
  p_billing_cycle text,
  p_idempotency_key text,
  p_request_type text DEFAULT 'new'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_plan public.subscription_plans%ROWTYPE;
  v_amount integer;
  v_months integer;
  v_payload_hash text;
  v_existing public.payment_orders%ROWTYPE;
  v_recent_pending integer;
  v_order_code text;
  v_created public.payment_orders%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Vui lòng đăng nhập để tạo đơn hàng.' USING ERRCODE = '42501';
  END IF;

  IF p_plan_code NOT IN ('basic', 'plus') THEN
    RAISE EXCEPTION 'INVALID_PLAN_CODE: Chỉ hỗ trợ đăng ký gói BASIC hoặc PLUS.' USING ERRCODE = '22023';
  END IF;

  IF p_billing_cycle NOT IN ('monthly', 'quarterly', 'yearly') THEN
    RAISE EXCEPTION 'INVALID_BILLING_CYCLE: Chu kỳ thanh toán không hợp lệ.' USING ERRCODE = '22023';
  END IF;

  IF p_idempotency_key IS NULL OR char_length(trim(p_idempotency_key)) < 8 THEN
    RAISE EXCEPTION 'INVALID_IDEMPOTENCY_KEY: Thiếu khóa chống tạo trùng hợp lệ.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_plan
  FROM public.subscription_plans
  WHERE code = p_plan_code AND is_public = true
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PLAN_NOT_FOUND: Không tìm thấy gói dịch vụ.' USING ERRCODE = 'P0002';
  END IF;

  -- Chặn tạo đơn thương mại ở backend khi chưa bật mở bán
  IF COALESCE(v_plan.is_purchasable, false) = false THEN
    RAISE EXCEPTION 'PLAN_NOT_PURCHASABLE: Gói dịch vụ chưa mở thanh toán thương mại.' USING ERRCODE = '42501';
  END IF;

  IF p_billing_cycle = 'monthly' THEN
    v_amount := v_plan.price_monthly_vnd;
    v_months := 1;
  ELSIF p_billing_cycle = 'quarterly' THEN
    v_amount := v_plan.price_quarterly_vnd;
    v_months := 3;
  ELSE
    v_amount := v_plan.price_yearly_vnd;
    v_months := 12;
  END IF;

  IF v_amount IS NULL OR v_amount <= 0 THEN
    RAISE EXCEPTION 'PLAN_PRICE_UNAVAILABLE: Chu kỳ đã chọn chưa có giá hợp lệ.' USING ERRCODE = '22023';
  END IF;

  v_payload_hash := md5(p_plan_code || '|' || p_billing_cycle || '|' || COALESCE(p_request_type, 'new'));

  -- Kiểm tra Idempotency
  SELECT * INTO v_existing
  FROM public.payment_orders
  WHERE user_id = v_user_id AND idempotency_key = trim(p_idempotency_key)
  LIMIT 1;

  IF FOUND THEN
    IF v_existing.request_payload_hash IS DISTINCT FROM v_payload_hash THEN
      RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT: Khóa giao dịch đã dùng cho một lựa chọn gói khác.' USING ERRCODE = '23505';
    END IF;
    RETURN jsonb_build_object(
      'idempotent_replay', true,
      'order', to_jsonb(v_existing)
    );
  END IF;

  -- Giới hạn tạo đơn liên tục (tối đa 5 đơn pending trong 60 phút)
  SELECT count(*) INTO v_recent_pending
  FROM public.payment_orders
  WHERE user_id = v_user_id
    AND status = 'pending'
    AND created_at >= timezone('utc'::text, now()) - interval '60 minutes';

  IF v_recent_pending >= 5 THEN
    RAISE EXCEPTION 'RATE_LIMIT_EXCEEDED: Bạn đang có quá nhiều đơn chờ thanh toán. Vui lòng hoàn tất hoặc hủy đơn cũ.' USING ERRCODE = '54000';
  END IF;

  v_order_code := 'EDF-' || to_char(timezone('Asia/Ho_Chi_Minh', now()), 'YYYYMMDD') || '-' ||
    upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  INSERT INTO public.payment_orders (
    order_code,
    user_id,
    plan_id,
    billing_cycle,
    duration_months,
    amount_vnd,
    currency,
    provider,
    status,
    expires_at,
    idempotency_key,
    request_payload_hash,
    plan_snapshot,
    metadata
  )
  VALUES (
    v_order_code,
    v_user_id,
    v_plan.id,
    p_billing_cycle,
    v_months,
    v_amount,
    'VND',
    'pending_selection',
    'pending',
    timezone('utc'::text, now()) + interval '24 hours',
    trim(p_idempotency_key),
    v_payload_hash,
    jsonb_build_object(
      'plan_code', v_plan.code,
      'plan_name', v_plan.name,
      'billing_cycle', p_billing_cycle,
      'duration_months', v_months,
      'amount_vnd', v_amount,
      'currency', 'VND',
      'ai_daily_limit', v_plan.ai_daily_limit,
      'ai_monthly_limit', v_plan.ai_monthly_limit,
      'captured_at', timezone('utc'::text, now())
    ),
    jsonb_build_object('request_type', COALESCE(p_request_type, 'new'))
  )
  RETURNING * INTO v_created;

  RETURN jsonb_build_object(
    'idempotent_replay', false,
    'order', to_jsonb(v_created)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_subscription_order(text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_subscription_order(text, text, text, text) TO authenticated;

-- 4. RPC Giáo viên: Lấy danh sách đơn hàng cá nhân
CREATE OR REPLACE FUNCTION public.get_my_payment_orders(
  p_limit integer DEFAULT 20,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  id uuid,
  order_code text,
  plan_code text,
  plan_name text,
  billing_cycle text,
  duration_months integer,
  amount_vnd integer,
  currency text,
  provider text,
  status text,
  paid_at timestamptz,
  cancelled_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz,
  plan_snapshot jsonb
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    o.id,
    o.order_code,
    COALESCE(o.plan_snapshot ->> 'plan_code', p.code) AS plan_code,
    COALESCE(o.plan_snapshot ->> 'plan_name', p.name) AS plan_name,
    o.billing_cycle,
    COALESCE(o.duration_months, CASE o.billing_cycle WHEN 'monthly' THEN 1 WHEN 'quarterly' THEN 3 ELSE 12 END) AS duration_months,
    o.amount_vnd,
    o.currency,
    o.provider,
    o.status,
    o.paid_at,
    o.cancelled_at,
    o.expires_at,
    o.created_at,
    o.plan_snapshot
  FROM public.payment_orders o
  JOIN public.subscription_plans p ON p.id = o.plan_id
  WHERE o.user_id = auth.uid()
  ORDER BY o.created_at DESC
  LIMIT LEAST(GREATEST(p_limit, 1), 100)
  OFFSET GREATEST(p_offset, 0);
$$;

REVOKE ALL ON FUNCTION public.get_my_payment_orders(integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_payment_orders(integer, integer) TO authenticated;

-- 5. RPC Giáo viên: Hủy đơn chờ thanh toán của chính mình
CREATE OR REPLACE FUNCTION public.cancel_my_payment_order(
  p_order_id uuid,
  p_reason text DEFAULT 'Giáo viên tự hủy đơn chờ thanh toán'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_updated public.payment_orders%ROWTYPE;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '42501';
  END IF;

  UPDATE public.payment_orders
  SET status = 'cancelled',
      cancelled_at = timezone('utc'::text, now()),
      metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('cancel_reason', left(COALESCE(p_reason, ''), 200))
  WHERE id = p_order_id
    AND user_id = v_user_id
    AND status = 'pending'
  RETURNING * INTO v_updated;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ORDER_NOT_CANCELLABLE: Không tìm thấy đơn chờ thanh toán hợp lệ để hủy.' USING ERRCODE = 'P0002';
  END IF;

  RETURN to_jsonb(v_updated);
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_my_payment_order(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cancel_my_payment_order(uuid, text) TO authenticated;

-- 6. RPC Admin: Dashboard thống kê kinh doanh (KHÔNG tính đơn pending hay dùng thử vào doanh thu)
CREATE OR REPLACE FUNCTION public.admin_get_business_overview()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_total_teachers bigint;
  v_active_basic bigint;
  v_active_plus bigint;
  v_expired_subs bigint;
  v_pending_orders bigint;
  v_paid_orders bigint;
  v_verified_paid_vnd bigint;
  v_refunded_vnd bigint;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501';
  END IF;

  SELECT count(*) INTO v_total_teachers FROM public.profiles;

  SELECT count(DISTINCT s.user_id) INTO v_active_basic
  FROM public.user_subscriptions s
  JOIN public.subscription_plans p ON p.id = s.plan_id
  WHERE p.code = 'basic'
    AND s.status IN ('active', 'grace_period')
    AND (s.expires_at IS NULL OR s.expires_at > timezone('utc'::text, now()));

  SELECT count(DISTINCT s.user_id) INTO v_active_plus
  FROM public.user_subscriptions s
  JOIN public.subscription_plans p ON p.id = s.plan_id
  WHERE p.code = 'plus'
    AND s.status IN ('active', 'grace_period')
    AND (s.expires_at IS NULL OR s.expires_at > timezone('utc'::text, now()));

  SELECT count(*) INTO v_expired_subs
  FROM public.user_subscriptions
  WHERE status = 'expired' OR (expires_at IS NOT NULL AND expires_at <= timezone('utc'::text, now()));

  SELECT count(*) INTO v_pending_orders FROM public.payment_orders WHERE status = 'pending';
  SELECT count(*), COALESCE(sum(COALESCE(paid_amount_vnd, amount_vnd)), 0)
    INTO v_paid_orders, v_verified_paid_vnd
  FROM public.payment_orders
  WHERE status = 'paid';

  SELECT COALESCE(sum(COALESCE(paid_amount_vnd, amount_vnd)), 0)
    INTO v_refunded_vnd
  FROM public.payment_orders
  WHERE status = 'refunded';

  RETURN jsonb_build_object(
    'total_teachers', v_total_teachers,
    'free_teachers', GREATEST(v_total_teachers - v_active_basic - v_active_plus, 0),
    'active_basic', v_active_basic,
    'active_plus', v_active_plus,
    'expired_subscriptions', v_expired_subs,
    'pending_orders', v_pending_orders,
    'paid_orders', v_paid_orders,
    'verified_transaction_vnd', v_verified_paid_vnd,
    'refunded_vnd', v_refunded_vnd
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_business_overview() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_get_business_overview() TO authenticated;

-- 7. RPC Admin: Danh sách giáo viên & gói sử dụng (phân trang, chỉ trả trường cần thiết)
CREATE OR REPLACE FUNCTION public.admin_list_teacher_subscriptions(
  p_search text DEFAULT NULL,
  p_plan_code text DEFAULT NULL,
  p_status text DEFAULT NULL,
  p_limit integer DEFAULT 20,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  user_id uuid,
  full_name text,
  email text,
  education_level text,
  subject text,
  effective_plan_code text,
  subscription_status text,
  started_at timestamptz,
  expires_at timestamptz,
  source text,
  created_at timestamptz,
  total_count bigint
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH latest_sub AS (
    SELECT DISTINCT ON (s.user_id)
      s.user_id,
      p.code AS plan_code,
      s.status,
      s.started_at,
      s.expires_at,
      s.source
    FROM public.user_subscriptions s
    JOIN public.subscription_plans p ON p.id = s.plan_id
    ORDER BY s.user_id, s.created_at DESC
  ),
  joined AS (
    SELECT
      pr.id AS user_id,
      pr.full_name,
      au.email::text AS email,
      pr.education_level,
      pr.subject,
      CASE
        WHEN ls.plan_code IS NOT NULL
          AND ls.status IN ('active', 'grace_period')
          AND (ls.expires_at IS NULL OR ls.expires_at > timezone('utc'::text, now()))
        THEN ls.plan_code
        ELSE 'free'
      END AS effective_plan_code,
      COALESCE(ls.status, 'free_default') AS subscription_status,
      ls.started_at,
      ls.expires_at,
      COALESCE(ls.source, 'default_free') AS source,
      pr.created_at
    FROM public.profiles pr
    LEFT JOIN auth.users au ON au.id = pr.id
    LEFT JOIN latest_sub ls ON ls.user_id = pr.id
    WHERE (p_search IS NULL OR trim(p_search) = ''
      OR pr.full_name ILIKE '%' || trim(p_search) || '%'
      OR au.email ILIKE '%' || trim(p_search) || '%'
      OR pr.id::text = trim(p_search))
  ),
  filtered AS (
    SELECT * FROM joined j
    WHERE (p_plan_code IS NULL OR p_plan_code = 'all' OR j.effective_plan_code = p_plan_code)
      AND (p_status IS NULL OR p_status = 'all' OR j.subscription_status = p_status)
  )
  SELECT
    f.user_id,
    f.full_name,
    f.email,
    f.education_level,
    f.subject,
    f.effective_plan_code,
    f.subscription_status,
    f.started_at,
    f.expires_at,
    f.source,
    f.created_at,
    count(*) OVER () AS total_count
  FROM filtered f
  ORDER BY f.created_at DESC
  LIMIT LEAST(GREATEST(p_limit, 1), 100)
  OFFSET GREATEST(p_offset, 0);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_teacher_subscriptions(text, text, text, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_list_teacher_subscriptions(text, text, text, integer, integer) TO authenticated;

-- 8. RPC Admin: Danh sách đơn hàng dịch vụ (chỉ đọc, không tự xác nhận thanh toán)
CREATE OR REPLACE FUNCTION public.admin_list_payment_orders(
  p_search text DEFAULT NULL,
  p_status text DEFAULT NULL,
  p_limit integer DEFAULT 20,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  id uuid,
  order_code text,
  user_id uuid,
  teacher_name text,
  teacher_email text,
  plan_code text,
  plan_name text,
  billing_cycle text,
  amount_vnd integer,
  status text,
  provider text,
  paid_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz,
  total_count bigint
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH base AS (
    SELECT
      o.id,
      o.order_code,
      o.user_id,
      pr.full_name AS teacher_name,
      au.email::text AS teacher_email,
      COALESCE(o.plan_snapshot ->> 'plan_code', p.code) AS plan_code,
      COALESCE(o.plan_snapshot ->> 'plan_name', p.name) AS plan_name,
      o.billing_cycle,
      o.amount_vnd,
      o.status,
      o.provider,
      o.paid_at,
      o.expires_at,
      o.created_at
    FROM public.payment_orders o
    JOIN public.subscription_plans p ON p.id = o.plan_id
    LEFT JOIN public.profiles pr ON pr.id = o.user_id
    LEFT JOIN auth.users au ON au.id = o.user_id
    WHERE (p_status IS NULL OR p_status = 'all' OR o.status = p_status)
      AND (p_search IS NULL OR trim(p_search) = ''
        OR o.order_code ILIKE '%' || trim(p_search) || '%'
        OR pr.full_name ILIKE '%' || trim(p_search) || '%'
        OR au.email ILIKE '%' || trim(p_search) || '%')
  )
  SELECT
    b.*,
    count(*) OVER () AS total_count
  FROM base b
  ORDER BY b.created_at DESC
  LIMIT LEAST(GREATEST(p_limit, 1), 100)
  OFFSET GREATEST(p_offset, 0);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_payment_orders(text, text, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_list_payment_orders(text, text, integer, integer) TO authenticated;

-- 9. RPC Admin: Tổng hợp mức sử dụng AI theo tác vụ & trạng thái
CREATE OR REPLACE FUNCTION public.admin_get_ai_usage_summary(
  p_days integer DEFAULT 30
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_since timestamptz := timezone('utc'::text, now()) - make_interval(days => LEAST(GREATEST(p_days, 1), 365));
  v_result jsonb;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501';
  END IF;

  SELECT jsonb_build_object(
    'window_days', LEAST(GREATEST(p_days, 1), 365),
    'total_units_succeeded', COALESCE(sum(units_consumed) FILTER (WHERE usage_status = 'succeeded'), 0),
    'succeeded_count', count(*) FILTER (WHERE usage_status = 'succeeded'),
    'failed_count', count(*) FILTER (WHERE usage_status = 'failed'),
    'refunded_count', count(*) FILTER (WHERE usage_status = 'refunded'),
    'stale_reserved_count', count(*) FILTER (WHERE usage_status = 'reserved' AND created_at < timezone('utc'::text, now()) - interval '10 minutes'),
    'by_feature', COALESCE((
      SELECT jsonb_object_agg(feature_code, cnt)
      FROM (
        SELECT feature_code, count(*) AS cnt
        FROM public.ai_usage
        WHERE created_at >= v_since AND usage_status = 'succeeded'
        GROUP BY feature_code
      ) f
    ), '{}'::jsonb)
  ) INTO v_result
  FROM public.ai_usage
  WHERE created_at >= v_since;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_ai_usage_summary(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_get_ai_usage_summary(integer) TO authenticated;

COMMIT;
