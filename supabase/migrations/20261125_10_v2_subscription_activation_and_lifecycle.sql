-- ==============================================================================
-- EDUFLOW V2 – PHASE 05C – MIGRATION 10:
-- TỰ ĐỘNG KÍCH HOẠT SUBSCRIPTION, GIA HẠN, QUẢN LÝ HẾT HẠN & PHỤC HỒI LỖI
-- FILE: supabase/migrations/20261125_10_v2_subscription_activation_and_lifecycle.sql
-- ==============================================================================
-- NGUYÊN TẮC AN TOÀN:
-- - Additive-only migration (CHƯA chạy trên Supabase Production ở Phase 05C).
-- - Phụ thuộc Migration 01 -> 09. KHÔNG sửa/xóa dữ liệu cũ, KHÔNG đổi giá gói,
--   KHÔNG bật `is_purchasable = true`.
-- - Một đơn hàng đã thanh toán hợp lệ chỉ kích hoạt ĐÚNG 1 LẦN nhờ bảng
--   `public.subscription_order_activations` với `UNIQUE (payment_order_id)`.
-- - Một `user_subscriptions` có thể nhận nhiều đơn gia hạn (KHÔNG đặt UNIQUE lên `subscription_id`).
-- - Tuần tự hóa thao tác thay đổi gói theo từng giáo viên bằng `pg_advisory_xact_lock`
--   cùng khóa `20260201` với `admin_assign_subscription` & `admin_change_subscription`.
-- - RPC kích hoạt & retry CHỈ cấp quyền `service_role`.
-- ==============================================================================

BEGIN;

-- ==============================================================================
-- 1. MỞ RỘNG ADDITIVE TRÊN public.payment_orders & public.user_subscriptions
-- ==============================================================================
ALTER TABLE public.payment_orders
  ADD COLUMN IF NOT EXISTS activated_subscription_id uuid DEFAULT NULL REFERENCES public.user_subscriptions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS activated_at timestamptz DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS activation_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS activation_error_code text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS activation_last_attempt_at timestamptz DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS refund_status text NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS refund_note text DEFAULT NULL;

ALTER TABLE public.payment_orders
  DROP CONSTRAINT IF EXISTS chk_payment_orders_activation_status;
ALTER TABLE public.payment_orders
  ADD CONSTRAINT chk_payment_orders_activation_status
  CHECK (
    activation_status IN (
      'not_activated',
      'pending_activation',
      'activated',
      'activation_failed',
      'review_required'
    )
  );

ALTER TABLE public.payment_orders
  DROP CONSTRAINT IF EXISTS chk_payment_orders_refund_status;
ALTER TABLE public.payment_orders
  ADD CONSTRAINT chk_payment_orders_refund_status
  CHECK (refund_status IN ('none', 'requested', 'under_review', 'refunded', 'failed'));

ALTER TABLE public.payment_orders
  DROP CONSTRAINT IF EXISTS chk_payment_orders_activation_attempts;
ALTER TABLE public.payment_orders
  ADD CONSTRAINT chk_payment_orders_activation_attempts
  CHECK (activation_attempts >= 0);

CREATE INDEX IF NOT EXISTS idx_payment_orders_pending_activation
  ON public.payment_orders (status, activation_status, created_at ASC)
  WHERE status = 'paid' AND activation_status IN ('pending_activation', 'activation_failed');

CREATE INDEX IF NOT EXISTS idx_payment_orders_activated_sub
  ON public.payment_orders (activated_subscription_id)
  WHERE activated_subscription_id IS NOT NULL;

ALTER TABLE public.user_subscriptions
  ADD COLUMN IF NOT EXISTS last_order_id uuid DEFAULT NULL REFERENCES public.payment_orders(id) ON DELETE SET NULL;

-- ==============================================================================
-- 2. BẢNG LIÊN KẾT NGUYÊN TỬ ĐƠN HÀNG <-> QUYỀN LỢI SUBSCRIPTION (IDEMPOTENCY)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.subscription_order_activations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_order_id uuid NOT NULL REFERENCES public.payment_orders(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  subscription_id uuid NOT NULL REFERENCES public.user_subscriptions(id) ON DELETE RESTRICT,
  plan_id uuid NOT NULL REFERENCES public.subscription_plans(id) ON DELETE RESTRICT,
  action_type text NOT NULL,
  billing_cycle text NOT NULL,
  duration_months integer NOT NULL,
  previous_expires_at timestamptz DEFAULT NULL,
  new_started_at timestamptz NOT NULL,
  new_expires_at timestamptz NOT NULL,
  actor_type text NOT NULL,
  actor_user_id uuid DEFAULT NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  activated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),

  -- Ràng buộc bảo đảm 1 đơn hàng chỉ tạo quyền lợi ĐÚNG 1 LẦN;
  -- subscription_id KHÔNG unique để 1 gói nhận được nhiều lần gia hạn hợp lệ.
  CONSTRAINT uq_sub_order_activations_order UNIQUE (payment_order_id),
  CONSTRAINT chk_sub_order_activations_action CHECK (
    action_type IN ('activate_new', 'renew_active', 'renew_after_expiry', 'trial_to_paid_same_plan')
  ),
  CONSTRAINT chk_sub_order_activations_cycle CHECK (billing_cycle IN ('monthly', 'quarterly', 'yearly')),
  CONSTRAINT chk_sub_order_activations_months CHECK (duration_months IN (1, 3, 12)),
  CONSTRAINT chk_sub_order_activations_actor CHECK (actor_type IN ('payment_webhook', 'system', 'admin')),
  CONSTRAINT chk_sub_order_activations_dates CHECK (new_expires_at > new_started_at)
);

CREATE INDEX IF NOT EXISTS idx_sub_order_activations_user_time
  ON public.subscription_order_activations (user_id, activated_at DESC);

CREATE INDEX IF NOT EXISTS idx_sub_order_activations_subscription
  ON public.subscription_order_activations (subscription_id, activated_at DESC);

ALTER TABLE public.subscription_order_activations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.subscription_order_activations FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.subscription_order_activations TO authenticated;

DROP POLICY IF EXISTS "v2_sub_order_activations_select_own_or_admin" ON public.subscription_order_activations;
CREATE POLICY "v2_sub_order_activations_select_own_or_admin"
  ON public.subscription_order_activations
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id OR public.is_admin());

-- ==============================================================================
-- 2B. BẢNG ALLOWLIST KIỂM THỬ THANH TOÁN THẬT GIỚI HẠN (CHỈ BACKEND / ADMIN)
--     Phục vụ UAT Phase 05D.1 cho duy nhất UUID tài khoản chủ dự án khi
--     `is_purchasable = false` cho toàn bộ giáo viên công khai.
--     TUYỆT ĐỐI KHÔNG cấp quyền miễn thanh toán, KHÔNG sửa giá chính thức.
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.payment_test_allowlist (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  allowed_plan_codes text[] NOT NULL DEFAULT ARRAY['basic']::text[],
  allowed_billing_cycles text[] NOT NULL DEFAULT ARRAY['monthly']::text[],
  max_amount_vnd integer NOT NULL DEFAULT 99000,
  max_orders integer NOT NULL DEFAULT 2,
  valid_until timestamptz NOT NULL,
  reason text NOT NULL,
  created_by uuid DEFAULT NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),

  CONSTRAINT chk_payment_test_allowlist_amount CHECK (max_amount_vnd > 0),
  CONSTRAINT chk_payment_test_allowlist_orders CHECK (max_orders >= 1 AND max_orders <= 10),
  CONSTRAINT chk_payment_test_allowlist_reason CHECK (char_length(trim(reason)) >= 5)
);

ALTER TABLE public.payment_test_allowlist ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.payment_test_allowlist FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.payment_test_allowlist TO authenticated;

DROP POLICY IF EXISTS "v2_payment_test_allowlist_admin_select" ON public.payment_test_allowlist;
CREATE POLICY "v2_payment_test_allowlist_admin_select"
  ON public.payment_test_allowlist
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

-- RPC Giáo viên (chỉ đọc, SECURITY DEFINER, dùng auth.uid()):
-- Cho phép frontend biết tài khoản hiện tại có nằm trong allowlist kiểm thử hợp lệ hay không
-- mà KHÔNG hardcode email/UUID ở frontend và KHÔNG cho phép sửa quyền từ trình duyệt.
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
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object(
      'authenticated', false,
      'is_allowlisted', false,
      'allowed_plan_codes', '[]'::jsonb,
      'allowed_billing_cycles', '[]'::jsonb,
      'max_amount_vnd', 0,
      'max_orders', 0,
      'used_orders', 0,
      'remaining_orders', 0,
      'valid_until', NULL
    );
  END IF;

  SELECT * INTO v_row
  FROM public.payment_test_allowlist
  WHERE user_id = v_uid
    AND valid_until > v_now
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'authenticated', true,
      'is_allowlisted', false,
      'allowed_plan_codes', '[]'::jsonb,
      'allowed_billing_cycles', '[]'::jsonb,
      'max_amount_vnd', 0,
      'max_orders', 0,
      'used_orders', 0,
      'remaining_orders', 0,
      'valid_until', NULL
    );
  END IF;

  SELECT count(*) INTO v_used
  FROM public.payment_orders
  WHERE user_id = v_uid
    AND created_at >= v_row.created_at
    AND status IN ('pending', 'paid', 'mismatch_review');

  RETURN jsonb_build_object(
    'authenticated', true,
    'is_allowlisted', (v_used < v_row.max_orders),
    'allowed_plan_codes', to_jsonb(v_row.allowed_plan_codes),
    'allowed_billing_cycles', to_jsonb(v_row.allowed_billing_cycles),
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
-- 3. CHUẨN HÓA CỘNG THÁNG LỊCH THEO MÚI GIỜ VIỆT NAM (Asia/Ho_Chi_Minh)
--    Tự động xử lý ngày 28/29/30/31, tháng 2 và năm nhuận nhất quán tuyệt đối ở DB.
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.fn_v2_add_calendar_months_vn(
  p_base timestamptz,
  p_months integer
)
RETURNS timestamptz
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_local timestamp;
  v_shifted timestamp;
BEGIN
  IF p_base IS NULL OR p_months IS NULL OR p_months <= 0 THEN
    RAISE EXCEPTION 'INVALID_DURATION: Thời điểm gốc và số tháng cộng phải hợp lệ.' USING ERRCODE = '22023';
  END IF;

  v_local := p_base AT TIME ZONE 'Asia/Ho_Chi_Minh';
  v_shifted := v_local + make_interval(months => p_months);
  RETURN v_shifted AT TIME ZONE 'Asia/Ho_Chi_Minh';
END;
$$;

REVOKE ALL ON FUNCTION public.fn_v2_add_calendar_months_vn(timestamptz, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_v2_add_calendar_months_vn(timestamptz, integer) TO authenticated, service_role;

-- ==============================================================================
-- 4. CẬP NHẬT create_subscription_order: CHẶN NÂNG CẤP GIỮA KỲ / HẠ GÓI Ở BACKEND
--    Khi chính sách chênh lệch giá chưa được chủ dự án phê duyệt (Mục XIV & XV).
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.create_subscription_order(
  p_plan_code text,
  p_billing_cycle text,
  p_idempotency_key text,
  p_request_type text DEFAULT 'new'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_now timestamptz := timezone('utc'::text, now());
  v_plan public.subscription_plans%ROWTYPE;
  v_curr_sub public.user_subscriptions%ROWTYPE;
  v_curr_plan public.subscription_plans%ROWTYPE;
  v_amount integer;
  v_months integer;
  v_payload_hash text;
  v_existing public.payment_orders%ROWTYPE;
  v_recent_pending integer;
  v_order_code text;
  v_created public.payment_orders%ROWTYPE;
  v_effective_request_type text := COALESCE(NULLIF(trim(p_request_type), ''), 'new');
  v_allowlist public.payment_test_allowlist%ROWTYPE;
  v_allowlist_used integer := 0;
  v_used_test_allowlist boolean := false;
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

  -- Nếu gói chưa mở bán công khai (`is_purchasable = false`), chỉ cho phép duy nhất tài khoản
  -- nằm trong `payment_test_allowlist` còn hiệu lực, đúng gói, đúng chu kỳ, đúng trần tiền & số đơn.
  IF COALESCE(v_plan.is_purchasable, false) = false THEN
    SELECT * INTO v_allowlist
    FROM public.payment_test_allowlist
    WHERE user_id = v_user_id
      AND valid_until > v_now
      AND p_plan_code = ANY(allowed_plan_codes)
      AND p_billing_cycle = ANY(allowed_billing_cycles)
      AND v_amount <= max_amount_vnd
    LIMIT 1;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'PLAN_NOT_PURCHASABLE: Gói dịch vụ chưa mở thanh toán thương mại.' USING ERRCODE = '42501';
    END IF;

    SELECT count(*) INTO v_allowlist_used
    FROM public.payment_orders
    WHERE user_id = v_user_id
      AND created_at >= v_allowlist.created_at
      AND status IN ('pending', 'paid', 'mismatch_review');

    IF v_allowlist_used >= v_allowlist.max_orders THEN
      RAISE EXCEPTION 'TEST_ALLOWLIST_LIMIT_REACHED: Đã đạt giới hạn số đơn kiểm thử được phê duyệt.' USING ERRCODE = '54000';
    END IF;

    v_used_test_allowlist := true;
  END IF;

  -- Kiểm tra gói hiện hành còn hiệu lực của giáo viên để chặn nâng cấp giữa kỳ / hạ gói chưa phê duyệt
  SELECT * INTO v_curr_sub
  FROM public.user_subscriptions
  WHERE user_id = v_user_id
    AND status IN ('active', 'grace_period')
    AND (expires_at IS NULL OR expires_at > v_now OR (grace_until IS NOT NULL AND grace_until > v_now))
  LIMIT 1;

  IF FOUND THEN
    SELECT * INTO v_curr_plan FROM public.subscription_plans WHERE id = v_curr_sub.plan_id;
    IF v_curr_plan.id IS NOT NULL AND v_curr_plan.code <> 'free' THEN
      IF v_plan.tier_level > v_curr_plan.tier_level THEN
        RAISE EXCEPTION 'UPGRADE_POLICY_PENDING: Chính sách nâng cấp giữa kỳ từ % lên % chưa được phê duyệt để thu tiền tự động.', upper(v_curr_plan.code), upper(v_plan.code)
          USING ERRCODE = '42501';
      ELSIF v_plan.tier_level < v_curr_plan.tier_level THEN
        RAISE EXCEPTION 'DOWNGRADE_NOT_SUPPORTED: Tài khoản đang dùng gói % còn hiệu lực. Vui lòng chờ hết hạn trước khi đăng ký %.', upper(v_curr_plan.code), upper(v_plan.code)
          USING ERRCODE = '42501';
      ELSE
        v_effective_request_type := 'renew';
      END IF;
    END IF;
  END IF;

  v_payload_hash := md5(p_plan_code || '|' || p_billing_cycle || '|' || v_effective_request_type);

  SELECT * INTO v_existing
  FROM public.payment_orders
  WHERE user_id = v_user_id AND idempotency_key = trim(p_idempotency_key)
  LIMIT 1;

  IF FOUND THEN
    IF v_existing.request_payload_hash IS DISTINCT FROM v_payload_hash THEN
      RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT: Khóa giao dịch đã dùng cho một lựa chọn gói khác.' USING ERRCODE = '23505';
    END IF;
    RETURN jsonb_build_object('idempotent_replay', true, 'order', to_jsonb(v_existing));
  END IF;

  SELECT count(*) INTO v_recent_pending
  FROM public.payment_orders
  WHERE user_id = v_user_id
    AND status = 'pending'
    AND created_at >= v_now - interval '60 minutes';

  IF v_recent_pending >= 5 THEN
    RAISE EXCEPTION 'RATE_LIMIT_EXCEEDED: Bạn đang có quá nhiều đơn chờ thanh toán. Vui lòng hoàn tất hoặc hủy đơn cũ.' USING ERRCODE = '54000';
  END IF;

  v_order_code := 'EDF-' || to_char(timezone('Asia/Ho_Chi_Minh', v_now), 'YYYYMMDD') || '-' ||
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
    v_now + interval '24 hours',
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
      'captured_at', v_now
    ),
    jsonb_build_object('request_type', v_effective_request_type, 'test_allowlist', v_used_test_allowlist)
  )
  RETURNING * INTO v_created;

  RETURN jsonb_build_object('idempotent_replay', false, 'order', to_jsonb(v_created));
END;
$$;

REVOKE ALL ON FUNCTION public.create_subscription_order(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_subscription_order(text, text, text, text) TO authenticated;

-- ==============================================================================
-- 5. RPC NỘI BỘ (CHỈ service_role): public.rpc_activate_paid_subscription(...)
--    Kích hoạt Subscription nguyên tử, khóa theo user_id + chống trùng 2 lớp.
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
  v_months integer;
  v_prev_expires timestamptz := NULL;
  v_new_start timestamptz;
  v_new_expires timestamptz;
  v_sub_id uuid;
  v_action_type text;
  v_audit_action text;
  v_actor text := CASE WHEN p_actor_type IN ('payment_webhook', 'system', 'admin') THEN p_actor_type ELSE 'system' END;
  v_prev_plan_id uuid := NULL;
BEGIN
  IF p_order_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'outcome', 'invalid_order_id');
  END IF;

  -- 5.1 Khóa bản ghi đơn hàng
  SELECT * INTO v_order
  FROM public.payment_orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'outcome', 'order_not_found');
  END IF;

  -- 5.2 Khóa mức transaction theo từng giáo viên (cùng lock key 20260201 với admin_assign/change_subscription)
  -- Đảm bảo 2 webhook / 2 đơn gia hạn / Admin retry không bao giờ ghi đè thời hạn của nhau.
  PERFORM pg_advisory_xact_lock(hashtextextended(v_order.user_id::text, 20260201));

  -- 5.3 Kiểm tra idempotency lớp 1 & lớp 2 (đã kích hoạt trước đó -> trả về an toàn, không cộng hạn lần 2)
  SELECT * INTO v_existing_act
  FROM public.subscription_order_activations
  WHERE payment_order_id = v_order.id
  LIMIT 1;

  IF FOUND THEN
    IF v_order.activation_status <> 'activated' THEN
      UPDATE public.payment_orders
      SET activation_status = 'activated',
          activated_subscription_id = v_existing_act.subscription_id,
          activated_at = v_existing_act.activated_at,
          activation_error_code = NULL
      WHERE id = v_order.id;
    END IF;

    RETURN jsonb_build_object(
      'ok', true,
      'outcome', 'already_activated',
      'order_id', v_order.id,
      'subscription_id', v_existing_act.subscription_id,
      'started_at', v_existing_act.new_started_at,
      'expires_at', v_existing_act.new_expires_at,
      'action_type', v_existing_act.action_type
    );
  END IF;

  -- 5.4 Thẩm định điều kiện đơn hàng hoàn toàn từ Database (KHÔNG tin dữ liệu truyền ngoài)
  IF v_order.status <> 'paid' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'outcome', 'order_not_paid',
      'status', v_order.status,
      'order_id', v_order.id
    );
  END IF;

  IF v_order.reconciliation_status NOT IN ('matched', 'resolved') THEN
    RETURN jsonb_build_object(
      'ok', false,
      'outcome', 'reconciliation_required',
      'reconciliation_status', v_order.reconciliation_status,
      'order_id', v_order.id
    );
  END IF;

  IF v_order.paid_amount_vnd IS NULL OR v_order.paid_amount_vnd <> v_order.amount_vnd THEN
    UPDATE public.payment_orders
    SET activation_status = 'review_required',
        reconciliation_status = 'amount_mismatch',
        activation_error_code = 'PAID_AMOUNT_MISMATCH',
        activation_attempts = activation_attempts + 1,
        activation_last_attempt_at = v_now
    WHERE id = v_order.id;

    RETURN jsonb_build_object(
      'ok', false,
      'outcome', 'review_required',
      'error_code', 'PAID_AMOUNT_MISMATCH',
      'order_id', v_order.id
    );
  END IF;

  -- Ghi nhận 1 lần thử kích hoạt
  UPDATE public.payment_orders
  SET activation_attempts = activation_attempts + 1,
      activation_last_attempt_at = v_now
  WHERE id = v_order.id;

  -- 5.5 Xác định gói và số tháng lịch từ snapshot bất biến trong đơn hàng
  SELECT * INTO v_target_plan
  FROM public.subscription_plans
  WHERE id = v_order.plan_id
  LIMIT 1;

  IF NOT FOUND OR v_target_plan.code NOT IN ('basic', 'plus') THEN
    UPDATE public.payment_orders
    SET activation_status = 'activation_failed',
        activation_error_code = 'INVALID_ORDER_PLAN'
    WHERE id = v_order.id;

    RETURN jsonb_build_object('ok', false, 'outcome', 'activation_failed', 'error_code', 'INVALID_ORDER_PLAN');
  END IF;

  v_months := COALESCE(
    NULLIF((v_order.plan_snapshot ->> 'duration_months')::integer, 0),
    v_order.duration_months,
    CASE v_order.billing_cycle
      WHEN 'monthly' THEN 1
      WHEN 'quarterly' THEN 3
      WHEN 'yearly' THEN 12
      ELSE NULL
    END
  );

  IF v_months IS NULL OR v_months NOT IN (1, 3, 12) THEN
    UPDATE public.payment_orders
    SET activation_status = 'activation_failed',
        activation_error_code = 'INVALID_DURATION_MONTHS'
    WHERE id = v_order.id;

    RETURN jsonb_build_object('ok', false, 'outcome', 'activation_failed', 'error_code', 'INVALID_DURATION_MONTHS');
  END IF;

  -- 5.6 Đọc & khóa bản ghi subscription hiện hành của giáo viên
  SELECT * INTO v_curr_sub
  FROM public.user_subscriptions
  WHERE user_id = v_order.user_id
    AND status IN ('active', 'grace_period')
  FOR UPDATE
  LIMIT 1;
  v_has_curr := FOUND;

  IF v_has_curr THEN
    SELECT * INTO v_curr_plan FROM public.subscription_plans WHERE id = v_curr_sub.plan_id;
    v_prev_plan_id := v_curr_sub.plan_id;
    v_prev_expires := v_curr_sub.expires_at;

    -- Nếu bản ghi cũ thực chất đã hết hạn (qua cả expires_at và grace_until) -> đóng sang 'expired' trước
    IF v_curr_sub.expires_at IS NOT NULL
       AND v_curr_sub.expires_at <= v_now
       AND (v_curr_sub.grace_until IS NULL OR v_curr_sub.grace_until <= v_now) THEN
      UPDATE public.user_subscriptions
      SET status = 'expired'
      WHERE id = v_curr_sub.id;

      v_new_start := v_now;
      v_new_expires := public.fn_v2_add_calendar_months_vn(v_new_start, v_months);

      INSERT INTO public.user_subscriptions (
        user_id, plan_id, status, billing_cycle, source, started_at, expires_at, last_order_id
      )
      VALUES (
        v_order.user_id, v_target_plan.id, 'active', v_order.billing_cycle, 'payment',
        v_new_start, v_new_expires, v_order.id
      )
      RETURNING id INTO v_sub_id;

      v_action_type := 'renew_after_expiry';
      v_audit_action := 'renew';

    ELSIF v_curr_plan.code = 'free' THEN
      -- Đang ở bản ghi free -> đóng bản ghi cũ, tạo gói trả phí mới
      UPDATE public.user_subscriptions
      SET status = 'cancelled', cancelled_at = v_now
      WHERE id = v_curr_sub.id;

      v_new_start := v_now;
      v_new_expires := public.fn_v2_add_calendar_months_vn(v_new_start, v_months);

      INSERT INTO public.user_subscriptions (
        user_id, plan_id, status, billing_cycle, source, started_at, expires_at, last_order_id
      )
      VALUES (
        v_order.user_id, v_target_plan.id, 'active', v_order.billing_cycle, 'payment',
        v_new_start, v_new_expires, v_order.id
      )
      RETURNING id INTO v_sub_id;

      v_action_type := 'activate_new';
      v_audit_action := 'assign';

    ELSIF v_curr_sub.plan_id = v_target_plan.id THEN
      -- Gia hạn CÙNG GÓI khi còn hạn (bao gồm cả trường hợp đang dùng thử cùng gói -> bảo toàn thời gian còn lại)
      v_new_start := v_curr_sub.started_at;
      v_new_expires := public.fn_v2_add_calendar_months_vn(
        GREATEST(COALESCE(v_curr_sub.expires_at, v_now), v_now),
        v_months
      );

      UPDATE public.user_subscriptions
      SET status = 'active',
          billing_cycle = v_order.billing_cycle,
          source = 'payment',
          expires_at = v_new_expires,
          grace_until = NULL,
          cancelled_at = NULL,
          last_order_id = v_order.id
      WHERE id = v_curr_sub.id
      RETURNING id INTO v_sub_id;

      v_action_type := CASE
        WHEN v_curr_sub.source = 'admin_grant' THEN 'trial_to_paid_same_plan'
        ELSE 'renew_active'
      END;
      v_audit_action := 'renew';

    ELSE
      -- Đang có gói KHÁC còn hiệu lực (VD: BASIC còn hạn mua PLUS, hoặc PLUS còn hạn mua BASIC)
      -- Theo Mục XIV & XV: KHÔNG tự trừ/hủy thời gian đã mua khi chính sách chênh lệch chưa duyệt -> đưa vào review_required!
      UPDATE public.payment_orders
      SET activation_status = 'review_required',
          reconciliation_status = 'needs_review',
          activation_error_code = CASE
            WHEN v_target_plan.tier_level > v_curr_plan.tier_level THEN 'UPGRADE_POLICY_REVIEW_REQUIRED'
            ELSE 'DOWNGRADE_POLICY_REVIEW_REQUIRED'
          END
      WHERE id = v_order.id;

      RETURN jsonb_build_object(
        'ok', false,
        'outcome', 'review_required',
        'error_code', CASE
          WHEN v_target_plan.tier_level > v_curr_plan.tier_level THEN 'UPGRADE_POLICY_REVIEW_REQUIRED'
          ELSE 'DOWNGRADE_POLICY_REVIEW_REQUIRED'
        END,
        'order_id', v_order.id,
        'current_plan', v_curr_plan.code,
        'target_plan', v_target_plan.code
      );
    END IF;
  ELSE
    -- Chưa có gói active nào (FREE mặc định hoặc gói trước đã có status expired/cancelled)
    v_new_start := v_now;
    v_new_expires := public.fn_v2_add_calendar_months_vn(v_new_start, v_months);

    INSERT INTO public.user_subscriptions (
      user_id, plan_id, status, billing_cycle, source, started_at, expires_at, last_order_id
    )
    VALUES (
      v_order.user_id, v_target_plan.id, 'active', v_order.billing_cycle, 'payment',
      v_new_start, v_new_expires, v_order.id
    )
    RETURNING id INTO v_sub_id;

    v_action_type := 'activate_new';
    v_audit_action := 'assign';
  END IF;

  -- 5.7 Lưu bản ghi liên kết nguyên tử Order <-> Subscription (UNIQUE payment_order_id)
  INSERT INTO public.subscription_order_activations (
    payment_order_id,
    user_id,
    subscription_id,
    plan_id,
    action_type,
    billing_cycle,
    duration_months,
    previous_expires_at,
    new_started_at,
    new_expires_at,
    actor_type,
    actor_user_id,
    activated_at
  )
  VALUES (
    v_order.id,
    v_order.user_id,
    v_sub_id,
    v_target_plan.id,
    v_action_type,
    v_order.billing_cycle,
    v_months,
    v_prev_expires,
    v_new_start,
    v_new_expires,
    v_actor,
    p_actor_user_id,
    v_now
  );

  -- 5.8 Ghi Audit Log bất biến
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
    v_order.user_id,
    v_sub_id,
    v_prev_plan_id,
    v_target_plan.id,
    v_audit_action,
    v_actor,
    p_actor_user_id,
    format('Tự động kích hoạt gói %s (%s tháng) từ đơn thanh toán %s', upper(v_target_plan.code), v_months, v_order.order_code),
    jsonb_build_object(
      'order_id', v_order.id,
      'order_code', v_order.order_code,
      'provider', v_order.provider,
      'provider_order_code', v_order.provider_order_code,
      'amount_vnd', v_order.amount_vnd,
      'paid_amount_vnd', v_order.paid_amount_vnd,
      'billing_cycle', v_order.billing_cycle,
      'duration_months', v_months,
      'action_type', v_action_type,
      'previous_expires_at', v_prev_expires,
      'new_expires_at', v_new_expires
    )
  );

  -- 5.9 Đánh dấu đơn hàng đã kích hoạt hoàn tất
  UPDATE public.payment_orders
  SET activation_status = 'activated',
      activated_subscription_id = v_sub_id,
      activated_at = v_now,
      activation_error_code = NULL
  WHERE id = v_order.id;

  RETURN jsonb_build_object(
    'ok', true,
    'outcome', 'activated',
    'order_id', v_order.id,
    'subscription_id', v_sub_id,
    'plan_code', v_target_plan.code,
    'action_type', v_action_type,
    'started_at', v_new_start,
    'expires_at', v_new_expires
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_activate_paid_subscription(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_activate_paid_subscription(uuid, text, uuid) TO service_role;

-- ==============================================================================
-- 6. RPC PHỤC HỒI KÍCH HOẠT LỖI (CHỈ service_role): rpc_retry_subscription_activation
--    Không bao giờ đổi đơn paid thành unpaid; lưu mã lỗi an toàn nếu gặp sự cố bất ngờ.
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.rpc_retry_subscription_activation(
  p_order_id uuid,
  p_actor_type text DEFAULT 'admin',
  p_actor_user_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_result jsonb;
  v_err_state text;
BEGIN
  BEGIN
    v_result := public.rpc_activate_paid_subscription(p_order_id, p_actor_type, p_actor_user_id);
    RETURN v_result;
  EXCEPTION WHEN OTHERS THEN
    v_err_state := COALESCE(SQLSTATE, 'ACTIVATION_EXCEPTION');
    -- Giữ nguyên status = 'paid'; chỉ đánh dấu activation_failed để Admin theo dõi & thử lại an toàn
    UPDATE public.payment_orders
    SET activation_status = 'activation_failed',
        activation_error_code = left('DB_' || v_err_state, 60),
        activation_attempts = activation_attempts + 1,
        activation_last_attempt_at = timezone('utc'::text, now())
    WHERE id = p_order_id
      AND status = 'paid'
      AND activation_status <> 'activated';

    RETURN jsonb_build_object(
      'ok', false,
      'outcome', 'activation_failed',
      'error_code', left('DB_' || v_err_state, 60),
      'order_id', p_order_id
    );
  END;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_retry_subscription_activation(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_retry_subscription_activation(uuid, text, uuid) TO service_role;

-- ==============================================================================
-- 7. RPC BẢO TRÌ TRẠNG THÁI HẾT HẠN (CHỈ service_role): rpc_mark_expired_subscriptions
--    Phục vụ đồng bộ trạng thái báo cáo/quản trị; bảo mật Entitlements luôn tự tính thời gian thực.
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.rpc_mark_expired_subscriptions()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := timezone('utc'::text, now());
  v_rec record;
  v_count integer := 0;
BEGIN
  FOR v_rec IN
    SELECT s.id, s.user_id, s.plan_id, s.expires_at
    FROM public.user_subscriptions s
    WHERE s.status IN ('active', 'grace_period')
      AND s.expires_at IS NOT NULL
      AND s.expires_at <= v_now
      AND (s.grace_until IS NULL OR s.grace_until <= v_now)
    FOR UPDATE SKIP LOCKED
  LOOP
    UPDATE public.user_subscriptions
    SET status = 'expired'
    WHERE id = v_rec.id;

    INSERT INTO public.subscription_audit_log (
      user_id,
      subscription_id,
      previous_plan_id,
      new_plan_id,
      action,
      actor_type,
      reason,
      metadata
    )
    VALUES (
      v_rec.user_id,
      v_rec.id,
      v_rec.plan_id,
      NULL,
      'expire',
      'system',
      'Gói dịch vụ hết hạn theo thời điểm hệ thống',
      jsonb_build_object('expired_at', v_rec.expires_at, 'marked_at', v_now)
    );

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_mark_expired_subscriptions() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_mark_expired_subscriptions() TO service_role;

-- ==============================================================================
-- 8. RPC GIÁO VIÊN: LỊCH SỬ ĐĂNG KÝ / GIA HẠN GÓI CỦA CHÍNH MÌNH
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.get_my_subscription_history(
  p_limit integer DEFAULT 20
)
RETURNS TABLE (
  id uuid,
  subscription_id uuid,
  plan_code text,
  plan_name text,
  action text,
  actor_type text,
  reason text,
  created_at timestamptz,
  metadata jsonb
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    l.id,
    l.subscription_id,
    COALESCE(p.code, 'free') AS plan_code,
    COALESCE(p.name, 'FREE') AS plan_name,
    l.action,
    l.actor_type,
    l.reason,
    l.created_at,
    l.metadata
  FROM public.subscription_audit_log l
  LEFT JOIN public.subscription_plans p ON p.id = l.new_plan_id
  WHERE l.user_id = auth.uid()
  ORDER BY l.created_at DESC
  LIMIT LEAST(GREATEST(p_limit, 1), 50);
$$;

REVOKE ALL ON FUNCTION public.get_my_subscription_history(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_subscription_history(integer) TO authenticated;

-- ==============================================================================
-- 9. CẬP NHẬT get_my_payment_orders BỔ SUNG THÔNG TIN KÍCH HOẠT & HOÀN TIỀN
-- ==============================================================================
DROP FUNCTION IF EXISTS public.get_my_payment_orders(integer, integer);
CREATE FUNCTION public.get_my_payment_orders(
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
  paid_amount_vnd integer,
  currency text,
  provider text,
  provider_order_code bigint,
  payment_link_id text,
  checkout_url text,
  qr_code text,
  bank_info jsonb,
  status text,
  activation_status text,
  activated_subscription_id uuid,
  activated_at timestamptz,
  activation_error_code text,
  reconciliation_status text,
  refund_status text,
  verified_at timestamptz,
  paid_at timestamptz,
  cancelled_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz,
  plan_snapshot jsonb
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    o.id,
    o.order_code,
    COALESCE(o.plan_snapshot ->> 'plan_code', p.code) AS plan_code,
    COALESCE(o.plan_snapshot ->> 'plan_name', p.name) AS plan_name,
    o.billing_cycle,
    COALESCE(o.duration_months, CASE o.billing_cycle WHEN 'monthly' THEN 1 WHEN 'quarterly' THEN 3 ELSE 12 END) AS duration_months,
    o.amount_vnd,
    o.paid_amount_vnd,
    o.currency,
    o.provider,
    o.provider_order_code,
    o.payment_link_id,
    o.checkout_url,
    o.qr_code,
    o.bank_info,
    o.status,
    o.activation_status,
    o.activated_subscription_id,
    o.activated_at,
    o.activation_error_code,
    o.reconciliation_status,
    o.refund_status,
    o.verified_at,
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

REVOKE ALL ON FUNCTION public.get_my_payment_orders(integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_payment_orders(integer, integer) TO authenticated;

-- ==============================================================================
-- 10. CẬP NHẬT RPC ADMIN: OVERVIEW, DANH SÁCH ĐƠN HÀNG & DANH SÁCH GIÁO VIÊN
-- ==============================================================================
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

DROP FUNCTION IF EXISTS public.admin_list_payment_orders(text, text, integer, integer);
CREATE FUNCTION public.admin_list_payment_orders(
  p_search text DEFAULT NULL,
  p_status text DEFAULT NULL,
  p_limit integer DEFAULT 20,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  id uuid,
  order_code text,
  provider_order_code bigint,
  payment_link_id text,
  user_id uuid,
  teacher_name text,
  teacher_email text,
  plan_code text,
  plan_name text,
  billing_cycle text,
  amount_vnd integer,
  paid_amount_vnd integer,
  status text,
  activation_status text,
  activated_subscription_id uuid,
  activated_at timestamptz,
  activation_attempts integer,
  activation_error_code text,
  reconciliation_status text,
  refund_status text,
  failure_code text,
  reconciliation_note text,
  provider text,
  verified_at timestamptz,
  paid_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz,
  total_count bigint
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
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
      o.provider_order_code,
      o.payment_link_id,
      o.user_id,
      pr.full_name AS teacher_name,
      au.email::text AS teacher_email,
      COALESCE(o.plan_snapshot ->> 'plan_code', p.code) AS plan_code,
      COALESCE(o.plan_snapshot ->> 'plan_name', p.name) AS plan_name,
      o.billing_cycle,
      o.amount_vnd,
      o.paid_amount_vnd,
      o.status,
      o.activation_status,
      o.activated_subscription_id,
      o.activated_at,
      o.activation_attempts,
      o.activation_error_code,
      o.reconciliation_status,
      o.refund_status,
      o.failure_code,
      o.reconciliation_note,
      o.provider,
      o.verified_at,
      o.paid_at,
      o.expires_at,
      o.created_at
    FROM public.payment_orders o
    JOIN public.subscription_plans p ON p.id = o.plan_id
    LEFT JOIN public.profiles pr ON pr.id = o.user_id
    LEFT JOIN auth.users au ON au.id = o.user_id
    WHERE (
        p_status IS NULL
        OR p_status = 'all'
        OR (p_status = 'paid_unactivated' AND o.status = 'paid' AND o.activation_status <> 'activated')
        OR (p_status = 'pending_activation' AND o.status = 'paid' AND o.activation_status = 'pending_activation')
        OR (p_status = 'activation_failed' AND o.activation_status IN ('activation_failed', 'review_required'))
        OR (p_status = 'needs_review' AND (o.status = 'mismatch_review' OR o.activation_status = 'review_required' OR o.reconciliation_status IN ('needs_review', 'amount_mismatch', 'late_payment', 'cancelled_order_paid')))
        OR o.status = p_status
      )
      AND (
        p_search IS NULL
        OR trim(p_search) = ''
        OR o.order_code ILIKE '%' || trim(p_search) || '%'
        OR COALESCE(o.provider_order_code::text, '') ILIKE '%' || trim(p_search) || '%'
        OR COALESCE(o.payment_link_id, '') ILIKE '%' || trim(p_search) || '%'
        OR pr.full_name ILIKE '%' || trim(p_search) || '%'
        OR au.email ILIKE '%' || trim(p_search) || '%'
      )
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

REVOKE ALL ON FUNCTION public.admin_list_payment_orders(text, text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_payment_orders(text, text, integer, integer) TO authenticated;

COMMIT;
