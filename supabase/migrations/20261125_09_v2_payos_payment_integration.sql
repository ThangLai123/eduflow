-- ==============================================================================
-- EDUFLOW V2 – PHASE 05B – MIGRATION 09: PAYOS INTEGRATION, WEBHOOK & RECONCILIATION
-- ==============================================================================
-- LƯU Ý TRIỂN KHAI:
-- - Additive-only migration (CHƯA chạy trên Supabase Production ở Phase 05B).
-- - Phụ thuộc Migration 08 (`20261125_08_v2_subscription_commerce_and_orders.sql`).
-- - Phân tách rạch ròi `status = 'paid'` (đã xác minh thanh toán) với
--   `activation_status = 'pending_activation'` (chờ kích hoạt ở Phase 05C).
-- - RPC ghi giao dịch (`rpc_record_verified_payment_event`) CHỈ cấp quyền `service_role`.
-- ==============================================================================

BEGIN;

-- 1. Sequence bảo đảm provider_order_code cho payOS luôn duy nhất & trong giới hạn safe integer
CREATE SEQUENCE IF NOT EXISTS public.seq_v2_payos_order_code
  START WITH 100001
  INCREMENT BY 1
  NO MAXVALUE
  CACHE 1;

-- 2. Mở rộng additive trên public.payment_orders
ALTER TABLE public.payment_orders
  ADD COLUMN IF NOT EXISTS provider_order_code bigint DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS payment_link_id text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS checkout_url text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS qr_code text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS bank_info jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS verified_at timestamptz DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS activation_status text NOT NULL DEFAULT 'not_activated',
  ADD COLUMN IF NOT EXISTS reconciliation_status text NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS failure_code text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS reconciliation_note text DEFAULT NULL;

ALTER TABLE public.payment_orders
  DROP CONSTRAINT IF EXISTS chk_payment_orders_activation_status;
ALTER TABLE public.payment_orders
  ADD CONSTRAINT chk_payment_orders_activation_status
  CHECK (activation_status IN ('not_activated', 'pending_activation', 'activated', 'activation_failed'));

ALTER TABLE public.payment_orders
  DROP CONSTRAINT IF EXISTS chk_payment_orders_reconciliation_status;
ALTER TABLE public.payment_orders
  ADD CONSTRAINT chk_payment_orders_reconciliation_status
  CHECK (
    reconciliation_status IN (
      'none',
      'matched',
      'needs_review',
      'amount_mismatch',
      'late_payment',
      'cancelled_order_paid',
      'resolved'
    )
  );

CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_orders_provider_order_code
  ON public.payment_orders (provider_order_code)
  WHERE provider_order_code IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_orders_payment_link_id
  ON public.payment_orders (payment_link_id)
  WHERE payment_link_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_payment_orders_reconciliation_status
  ON public.payment_orders (reconciliation_status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_payment_orders_activation_status
  ON public.payment_orders (activation_status, created_at DESC);

-- 3. RPC nội bộ (CHỈ service_role): Cấp mã provider_order_code duy nhất cho payOS
CREATE OR REPLACE FUNCTION public.rpc_next_payos_order_code()
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_seq bigint;
  v_prefix bigint;
BEGIN
  v_seq := nextval('public.seq_v2_payos_order_code');
  -- Dạng YYMMDD + 6 chữ số sequence (12 chữ số << 9007199254740991)
  v_prefix := to_char(timezone('Asia/Ho_Chi_Minh', now()), 'YYMMDD')::bigint * 1000000;
  RETURN v_prefix + (v_seq % 1000000);
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_next_payos_order_code() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_next_payos_order_code() TO service_role;

-- 4. RPC nội bộ (CHỈ service_role): Ghi nhận sự kiện webhook / đối soát nguyên tử & chống trùng
CREATE OR REPLACE FUNCTION public.rpc_record_verified_payment_event(
  p_provider text,
  p_provider_event_id text,
  p_event_type text,
  p_provider_order_code bigint,
  p_payment_link_id text,
  p_provider_tx_id text,
  p_paid_amount_vnd integer,
  p_paid_at timestamptz,
  p_sanitized_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event_id uuid;
  v_order public.payment_orders%ROWTYPE;
  v_now timestamptz := timezone('utc'::text, now());
  v_next_status text;
  v_next_recon text;
  v_next_activation text;
BEGIN
  -- 4.1 Chèn sự kiện chống xử lý trùng bằng UNIQUE (provider, provider_event_id)
  INSERT INTO public.payment_events (
    provider,
    provider_event_id,
    event_type,
    sanitized_payload,
    processing_status
  )
  VALUES (
    p_provider,
    p_provider_event_id,
    p_event_type,
    COALESCE(p_sanitized_payload, '{}'::jsonb),
    'received'
  )
  ON CONFLICT (provider, provider_event_id) DO NOTHING
  RETURNING id INTO v_event_id;

  IF v_event_id IS NULL THEN
    RETURN jsonb_build_object(
      'ok', true,
      'outcome', 'ignored_duplicate',
      'message', 'Sự kiện thanh toán đã được xử lý trước đó.'
    );
  END IF;

  -- 4.2 Khóa dòng đơn hàng tương ứng bằng FOR UPDATE để chống race condition
  SELECT * INTO v_order
  FROM public.payment_orders
  WHERE (p_provider_order_code IS NOT NULL AND provider_order_code = p_provider_order_code)
     OR (p_payment_link_id IS NOT NULL AND payment_link_id = p_payment_link_id)
  FOR UPDATE
  LIMIT 1;

  IF NOT FOUND THEN
    UPDATE public.payment_events
    SET processing_status = 'failed',
        error_message = 'ORDER_NOT_FOUND',
        processed_at = v_now
    WHERE id = v_event_id;

    RETURN jsonb_build_object(
      'ok', false,
      'outcome', 'order_not_found',
      'event_id', v_event_id
    );
  END IF;

  -- Liên kết event với order
  UPDATE public.payment_events
  SET payment_order_id = v_order.id
  WHERE id = v_event_id;

  -- 4.3 Không ghi đè đơn đã paid bằng sự kiện đến muộn
  IF v_order.status = 'paid' THEN
    UPDATE public.payment_events
    SET processing_status = 'ignored_duplicate',
        processed_at = v_now
    WHERE id = v_event_id;

    RETURN jsonb_build_object(
      'ok', true,
      'outcome', 'already_paid',
      'order_id', v_order.id,
      'event_id', v_event_id
    );
  END IF;

  -- 4.4 Kiểm tra lệch payment_link_id
  IF v_order.payment_link_id IS NOT NULL
     AND p_payment_link_id IS NOT NULL
     AND v_order.payment_link_id <> p_payment_link_id THEN
    UPDATE public.payment_orders
    SET status = 'mismatch_review',
        reconciliation_status = 'needs_review',
        failure_code = 'PAYMENT_LINK_MISMATCH',
        paid_amount_vnd = p_paid_amount_vnd,
        provider_transaction_id = COALESCE(p_provider_tx_id, provider_transaction_id)
    WHERE id = v_order.id;

    UPDATE public.payment_events
    SET processing_status = 'processed',
        error_message = 'PAYMENT_LINK_MISMATCH',
        processed_at = v_now
    WHERE id = v_event_id;

    RETURN jsonb_build_object('ok', true, 'outcome', 'mismatch_review', 'reason', 'PAYMENT_LINK_MISMATCH', 'order_id', v_order.id);
  END IF;

  -- 4.5 Kiểm tra đơn đã hủy hoặc đã hết hạn mà vẫn nhận tiền thật -> đưa vào đối soát
  IF v_order.status = 'cancelled' THEN
    v_next_status := 'mismatch_review';
    v_next_recon := 'cancelled_order_paid';
    v_next_activation := 'not_activated';
  ELSIF v_order.status = 'expired' OR v_order.expires_at < v_now THEN
    v_next_status := 'mismatch_review';
    v_next_recon := 'late_payment';
    v_next_activation := 'not_activated';
  ELSIF p_paid_amount_vnd IS NULL OR p_paid_amount_vnd <> v_order.amount_vnd THEN
    -- Sai số tiền (thiếu hoặc thừa) -> KHÔNG tự kích hoạt gói
    v_next_status := 'mismatch_review';
    v_next_recon := 'amount_mismatch';
    v_next_activation := 'not_activated';
  ELSE
    -- Khớp hoàn toàn: xác minh thanh toán & đặt activation_status = 'pending_activation' cho Phase 05C
    v_next_status := 'paid';
    v_next_recon := 'matched';
    v_next_activation := 'pending_activation';
  END IF;

  UPDATE public.payment_orders
  SET status = v_next_status,
      reconciliation_status = v_next_recon,
      activation_status = v_next_activation,
      paid_amount_vnd = p_paid_amount_vnd,
      paid_at = COALESCE(p_paid_at, v_now),
      verified_at = v_now,
      provider_transaction_id = COALESCE(p_provider_tx_id, provider_transaction_id),
      failure_code = CASE WHEN v_next_status = 'paid' THEN NULL ELSE v_next_recon END
  WHERE id = v_order.id;

  UPDATE public.payment_events
  SET processing_status = 'processed',
      processed_at = v_now
  WHERE id = v_event_id;

  RETURN jsonb_build_object(
    'ok', true,
    'outcome', v_next_status,
    'reconciliation_status', v_next_recon,
    'activation_status', v_next_activation,
    'order_id', v_order.id,
    'event_id', v_event_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_record_verified_payment_event(text, text, text, bigint, text, text, integer, timestamptz, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.rpc_record_verified_payment_event(text, text, text, bigint, text, text, integer, timestamptz, jsonb) TO service_role;

-- 5. RPC Admin: Ghi chú xử lý đối soát (KHÔNG sửa số tiền, KHÔNG tự chuyển paid)
CREATE OR REPLACE FUNCTION public.admin_add_order_reconciliation_note(
  p_order_id uuid,
  p_note text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_updated public.payment_orders%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF p_note IS NULL OR char_length(trim(p_note)) < 3 THEN
    RAISE EXCEPTION 'INVALID_NOTE: Ghi chú đối soát phải có tối thiểu 3 ký tự.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.payment_orders
  SET reconciliation_note = left(trim(p_note), 1000)
  WHERE id = p_order_id
  RETURNING * INTO v_updated;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ORDER_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  RETURN jsonb_build_object('id', v_updated.id, 'reconciliation_note', v_updated.reconciliation_note);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_add_order_reconciliation_note(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_add_order_reconciliation_note(uuid, text) TO authenticated;

-- 6. RPC Admin: Xem sự kiện webhook đã lọc bí mật của một đơn hàng
CREATE OR REPLACE FUNCTION public.admin_get_payment_events_for_order(
  p_order_id uuid
)
RETURNS TABLE (
  id uuid,
  provider text,
  provider_event_id text,
  event_type text,
  processing_status text,
  error_message text,
  processed_at timestamptz,
  created_at timestamptz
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
  SELECT
    e.id,
    e.provider,
    e.provider_event_id,
    e.event_type,
    e.processing_status,
    e.error_message,
    e.processed_at,
    e.created_at
  FROM public.payment_events e
  WHERE e.payment_order_id = p_order_id
  ORDER BY e.created_at DESC
  LIMIT 50;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_payment_events_for_order(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_get_payment_events_for_order(uuid) TO authenticated;

-- 7. Cập nhật admin_get_business_overview bổ sung số liệu đối soát & chờ kích hoạt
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

  SELECT COALESCE(sum(COALESCE(paid_amount_vnd, amount_vnd)), 0)
    INTO v_needs_review_vnd
  FROM public.payment_orders
  WHERE status = 'mismatch_review'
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
    'pending_orders', v_pending_orders,
    'paid_orders', v_paid_orders,
    'verified_transaction_vnd', v_verified_paid_vnd,
    'refunded_vnd', v_refunded_vnd,
    'needs_review_vnd', v_needs_review_vnd,
    'paid_unactivated_orders', v_paid_unactivated
  );
END;
$$;

-- 8. Cập nhật get_my_payment_orders trả thêm thông tin payOS, đối soát & kích hoạt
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
  reconciliation_status text,
  verified_at timestamptz,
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
    o.reconciliation_status,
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

REVOKE ALL ON FUNCTION public.get_my_payment_orders(integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_payment_orders(integer, integer) TO authenticated;

-- 9. Cập nhật admin_list_payment_orders hỗ trợ tra cứu mã payOS, lọc đối soát & chờ kích hoạt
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
  reconciliation_status text,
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
      o.reconciliation_status,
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
        OR (p_status = 'needs_review' AND (o.status = 'mismatch_review' OR o.reconciliation_status IN ('needs_review', 'amount_mismatch', 'late_payment', 'cancelled_order_paid')))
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

REVOKE ALL ON FUNCTION public.admin_list_payment_orders(text, text, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_list_payment_orders(text, text, integer, integer) TO authenticated;

COMMIT;
