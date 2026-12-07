-- ==============================================================================
-- EDUFLOW V2 – SUBSCRIPTION UPGRADE & PRORATION – PROPOSED MIGRATION 14
-- FILE: supabase/migrations/proposed/20261130_14_v2_subscription_upgrade_proration.sql
-- ==============================================================================
-- TRẠNG THÁI: PROPOSED – KHÔNG TỰ CHẠY TRÊN PRODUCTION KHI CHƯA ĐƯỢC CHỦ DỰ ÁN DUYỆT.
-- PHỤ THUỘC: Migration 01 -> 13 (KHÔNG sửa lại Migration 13 đã áp dụng Production).
-- NGUYÊN TẮC AN TOÀN & KẾ TOÁN:
--   1. Additive-only: KHÔNG xóa lịch sử subscription BASIC, KHÔNG xóa đơn hàng cũ,
--      KHÔNG đổi bảng giá niêm yết (BASIC 99k/199k/899k, PLUS 199k/399k/1.899k),
--      KHÔNG đổi hạn mức AI thương mại, KHÔNG tự bật `is_purchasable = true`.
--   2. Proration tính 100% phía server bằng timestamp DB thực tế, theo từng phân đoạn
--      thanh toán thật (`subscription_paid_segments`), KHÔNG làm tròn số ngày trước khi
--      tính, làm tròn nhất quán `ROUND(SUM(segment_unused_vnd))::integer` về VND nguyên.
--   3. Giá trị khấu trừ BASIC là khoản chuyển đổi từ số tiền khách đã trả trước đó,
--      KHÔNG phải giảm giá khuyến mãi và KHÔNG được hạch toán thành doanh thu mới.
--   4. Không tạo đơn payOS <= 0đ hoặc < 2.000đ; không xóa phần giá trị dư của khách.
--   5. Chống trùng nâng cấp/gia hạn bằng `pg_advisory_xact_lock`, partial unique index,
--      idempotency key, `source_subscription_version` và `subscription_paid_segments`.
--   6. Có sẵn ROLLBACK SCRIPT an toàn ở cuối tệp (bảo toàn 100% giao dịch & lịch sử).
-- ==============================================================================

BEGIN;

-- ==============================================================================
-- 1. MỞ RỘNG ADDITIVE TRÊN public.user_subscriptions
-- ==============================================================================
ALTER TABLE public.user_subscriptions
  ADD COLUMN IF NOT EXISTS upgraded_to_subscription_id uuid DEFAULT NULL REFERENCES public.user_subscriptions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS upgraded_at timestamptz DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;

ALTER TABLE public.user_subscriptions
  DROP CONSTRAINT IF EXISTS chk_user_subscriptions_status;
ALTER TABLE public.user_subscriptions
  ADD CONSTRAINT chk_user_subscriptions_status
  CHECK (status IN ('active', 'grace_period', 'expired', 'cancelled', 'upgraded'));

ALTER TABLE public.user_subscriptions
  DROP CONSTRAINT IF EXISTS chk_user_subscriptions_version;
ALTER TABLE public.user_subscriptions
  ADD CONSTRAINT chk_user_subscriptions_version
  CHECK (version >= 1);

-- Trigger tự động tăng version khi trạng thái / gói / hạn sử dụng của subscription thay đổi
-- (phát hiện mọi thay đổi từ Admin hoặc gia hạn song song khi đơn nâng cấp đang chờ thanh toán)
CREATE OR REPLACE FUNCTION public.fn_v2_bump_subscription_version()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.plan_id IS DISTINCT FROM OLD.plan_id
     OR NEW.status IS DISTINCT FROM OLD.status
     OR NEW.expires_at IS DISTINCT FROM OLD.expires_at
     OR NEW.billing_cycle IS DISTINCT FROM OLD.billing_cycle THEN
    NEW.version := COALESCE(OLD.version, 1) + 1;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_v2_user_subscriptions_bump_version ON public.user_subscriptions;
CREATE TRIGGER trg_v2_user_subscriptions_bump_version
  BEFORE UPDATE ON public.user_subscriptions
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_v2_bump_subscription_version();

-- ==============================================================================
-- 2. SỔ PHÂN ĐOẠN THANH TOÁN ĐỂ TÍNH PRORATION CHÍNH XÁC KỂ CẢ KHI GIA HẠN NHIỀU LẦN
--    Mỗi đơn hàng đã thanh toán thật -> 1 bản ghi duy nhất (`UNIQUE (payment_order_id)`)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.subscription_paid_segments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  subscription_id uuid NOT NULL REFERENCES public.user_subscriptions(id) ON DELETE RESTRICT,
  payment_order_id uuid NOT NULL REFERENCES public.payment_orders(id) ON DELETE RESTRICT,
  plan_id uuid NOT NULL REFERENCES public.subscription_plans(id) ON DELETE RESTRICT,
  billing_cycle text NOT NULL,
  paid_amount_vnd integer NOT NULL,
  segment_starts_at timestamptz NOT NULL,
  segment_ends_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'active',
  consumed_by_order_id uuid DEFAULT NULL REFERENCES public.payment_orders(id) ON DELETE SET NULL,
  consumed_at timestamptz DEFAULT NULL,
  consumed_credit_vnd integer DEFAULT NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),

  CONSTRAINT uq_sub_paid_segments_order UNIQUE (payment_order_id),
  CONSTRAINT chk_sub_paid_segments_cycle CHECK (billing_cycle IN ('monthly', 'quarterly', 'yearly')),
  CONSTRAINT chk_sub_paid_segments_amount CHECK (paid_amount_vnd > 0),
  CONSTRAINT chk_sub_paid_segments_window CHECK (segment_ends_at > segment_starts_at),
  CONSTRAINT chk_sub_paid_segments_status CHECK (
    status IN ('active', 'consumed_by_upgrade', 'expired', 'refunded')
  ),
  CONSTRAINT chk_sub_paid_segments_consumed_credit CHECK (
    consumed_credit_vnd IS NULL OR consumed_credit_vnd >= 0
  )
);

CREATE INDEX IF NOT EXISTS idx_sub_paid_segments_sub_status
  ON public.subscription_paid_segments (subscription_id, status, segment_starts_at ASC);

CREATE INDEX IF NOT EXISTS idx_sub_paid_segments_user_status
  ON public.subscription_paid_segments (user_id, status, segment_ends_at DESC);

ALTER TABLE public.subscription_paid_segments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.subscription_paid_segments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.subscription_paid_segments TO authenticated;

DROP POLICY IF EXISTS "v2_sub_paid_segments_select_own_or_admin" ON public.subscription_paid_segments;
CREATE POLICY "v2_sub_paid_segments_select_own_or_admin"
  ON public.subscription_paid_segments
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id OR public.is_admin());

-- Backfill idempotent cho các đơn hàng đã thanh toán & đã kích hoạt trước Migration 14
INSERT INTO public.subscription_paid_segments (
  user_id,
  subscription_id,
  payment_order_id,
  plan_id,
  billing_cycle,
  paid_amount_vnd,
  segment_starts_at,
  segment_ends_at,
  status
)
SELECT
  a.user_id,
  a.subscription_id,
  a.payment_order_id,
  a.plan_id,
  a.billing_cycle,
  COALESCE(o.paid_amount_vnd, o.amount_vnd) AS paid_amount_vnd,
  CASE
    WHEN a.action_type IN ('renew_active', 'trial_to_paid_same_plan')
         AND a.previous_expires_at IS NOT NULL
         AND a.previous_expires_at > a.new_started_at
         AND a.previous_expires_at < a.new_expires_at
    THEN a.previous_expires_at
    ELSE a.new_started_at
  END AS segment_starts_at,
  a.new_expires_at AS segment_ends_at,
  CASE
    WHEN o.status = 'refunded' OR o.refund_status = 'refunded' THEN 'refunded'
    WHEN a.new_expires_at <= timezone('utc'::text, now()) THEN 'expired'
    ELSE 'active'
  END AS status
FROM public.subscription_order_activations a
JOIN public.payment_orders o ON o.id = a.payment_order_id
WHERE o.status IN ('paid', 'refunded')
  AND COALESCE(o.paid_amount_vnd, o.amount_vnd) > 0
  AND a.new_expires_at > CASE
    WHEN a.action_type IN ('renew_active', 'trial_to_paid_same_plan')
         AND a.previous_expires_at IS NOT NULL
         AND a.previous_expires_at > a.new_started_at
         AND a.previous_expires_at < a.new_expires_at
    THEN a.previous_expires_at
    ELSE a.new_started_at
  END
ON CONFLICT (payment_order_id) DO NOTHING;

-- Backfill bổ sung (idempotent) cho subscription trả phí liên kết qua `last_order_id`
-- trong trường hợp chưa có bản ghi `subscription_order_activations`
INSERT INTO public.subscription_paid_segments (
  user_id,
  subscription_id,
  payment_order_id,
  plan_id,
  billing_cycle,
  paid_amount_vnd,
  segment_starts_at,
  segment_ends_at,
  status
)
SELECT
  s.user_id,
  s.id AS subscription_id,
  o.id AS payment_order_id,
  s.plan_id,
  o.billing_cycle,
  COALESCE(o.paid_amount_vnd, o.amount_vnd) AS paid_amount_vnd,
  COALESCE(s.started_at, o.paid_at, o.created_at) AS segment_starts_at,
  s.expires_at AS segment_ends_at,
  CASE
    WHEN o.status = 'refunded' OR o.refund_status = 'refunded' THEN 'refunded'
    WHEN s.status = 'upgraded' THEN 'consumed_by_upgrade'
    WHEN s.expires_at <= timezone('utc'::text, now()) THEN 'expired'
    ELSE 'active'
  END AS status
FROM public.user_subscriptions s
JOIN public.payment_orders o ON o.id = s.last_order_id
WHERE s.source = 'payment'
  AND s.last_order_id IS NOT NULL
  AND o.user_id = s.user_id
  AND o.status IN ('paid', 'refunded')
  AND COALESCE(o.paid_amount_vnd, o.amount_vnd) > 0
  AND s.expires_at IS NOT NULL
  AND s.expires_at > COALESCE(s.started_at, o.paid_at, o.created_at)
ON CONFLICT (payment_order_id) DO NOTHING;

-- ==============================================================================
-- 3. MỞ RỘNG ADDITIVE TRÊN public.payment_orders, subscription_order_activations & promotions
-- ==============================================================================
ALTER TABLE public.payment_orders
  ADD COLUMN IF NOT EXISTS transaction_type text NOT NULL DEFAULT 'new',
  ADD COLUMN IF NOT EXISTS source_subscription_id uuid DEFAULT NULL REFERENCES public.user_subscriptions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS source_subscription_version integer DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS source_plan_code text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS source_expires_at timestamptz DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS proration_credit_vnd integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS proration_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.payment_orders
  DROP CONSTRAINT IF EXISTS chk_payment_orders_transaction_type;
ALTER TABLE public.payment_orders
  ADD CONSTRAINT chk_payment_orders_transaction_type
  CHECK (transaction_type IN ('new', 'renewal', 'upgrade'));

ALTER TABLE public.payment_orders
  DROP CONSTRAINT IF EXISTS chk_payment_orders_proration_credit;
ALTER TABLE public.payment_orders
  ADD CONSTRAINT chk_payment_orders_proration_credit
  CHECK (proration_credit_vnd >= 0);

-- Đồng bộ transaction_type cho đơn cũ dựa trên metadata->>'request_type'
UPDATE public.payment_orders
SET transaction_type = CASE
  WHEN metadata ->> 'request_type' IN ('renew', 'renewal') THEN 'renewal'
  WHEN metadata ->> 'request_type' = 'upgrade' THEN 'upgrade'
  ELSE 'new'
END
WHERE transaction_type = 'new'
  AND metadata ->> 'request_type' IN ('renew', 'renewal', 'upgrade');

-- Khóa cứng mức DB: 1 giáo viên chỉ có TỐI ĐA 1 đơn nâng cấp đang chờ thanh toán tại 1 thời điểm
-- (ngăn tuyệt đối mở nhiều tab tạo nhiều đơn nâng cấp cùng tiêu thụ 1 khoản khấu trừ BASIC)
CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_orders_one_pending_upgrade_per_user
  ON public.payment_orders (user_id)
  WHERE status = 'pending' AND transaction_type = 'upgrade';

CREATE INDEX IF NOT EXISTS idx_payment_orders_tx_type_created
  ON public.payment_orders (transaction_type, created_at DESC);

ALTER TABLE public.subscription_order_activations
  DROP CONSTRAINT IF EXISTS chk_sub_order_activations_action;
ALTER TABLE public.subscription_order_activations
  ADD CONSTRAINT chk_sub_order_activations_action
  CHECK (
    action_type IN (
      'activate_new',
      'renew_active',
      'renew_after_expiry',
      'trial_to_paid_same_plan',
      'upgrade_from_basic',
      'upgrade_from_unpaid'
    )
  );

-- Bổ sung đối tượng ưu đãi `plan_upgrade` cho khách hàng nâng cấp gói (BASIC -> PLUS)
ALTER TABLE public.promotions
  DROP CONSTRAINT IF EXISTS chk_promotions_audience;
ALTER TABLE public.promotions
  ADD CONSTRAINT chk_promotions_audience
  CHECK (
    target_audience IN (
      'all_eligible',
      'new_customers',
      'same_plan_renewal',
      'plan_upgrade',
      'specific_users'
    )
  );

-- ==============================================================================
-- 4. HÀM TÍNH GIÁ NÂNG CẤP & PRORATION TẬP TRUNG (SINGLE SOURCE OF TRUTH PHÍA SERVER)
-- ==============================================================================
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
DECLARE
  v_now timestamptz := COALESCE(p_now, timezone('utc'::text, now()));
  v_min_payos_vnd CONSTANT integer := 2000;

  v_target_plan public.subscription_plans%ROWTYPE;
  v_months integer;
  v_base_price integer;

  v_curr_sub public.user_subscriptions%ROWTYPE;
  v_curr_plan public.subscription_plans%ROWTYPE;
  v_has_active_base boolean := false;

  v_ov public.subscription_entitlement_overrides%ROWTYPE;
  v_ov_plan public.subscription_plans%ROWTYPE;
  v_has_active_override boolean := false;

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
  v_allowlist public.payment_test_allowlist%ROWTYPE;
  v_allowlist_used integer := 0;
  v_checkout_allowed boolean := false;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN jsonb_build_object(
      'ok', false,
      'eligible', false,
      'block_code', 'UNAUTHENTICATED',
      'message', 'Vui lòng đăng nhập để xem báo giá.'
    );
  END IF;

  -- Kiểm tra yêu cầu chuyển xuống FREE giữa kỳ
  IF p_target_plan_code = 'free' THEN
    SELECT * INTO v_curr_sub
    FROM public.user_subscriptions
    WHERE user_id = p_user_id
      AND status IN ('active', 'grace_period')
      AND (expires_at IS NULL OR expires_at > v_now OR (grace_until IS NOT NULL AND grace_until > v_now))
    LIMIT 1;

    IF FOUND THEN
      SELECT * INTO v_curr_plan FROM public.subscription_plans WHERE id = v_curr_sub.plan_id;
      IF v_curr_plan.code IN ('basic', 'plus') AND v_curr_sub.source = 'payment' THEN
        RETURN jsonb_build_object(
          'ok', true,
          'eligible', false,
          'action_type', 'blocked',
          'block_code', 'FREE_DOWNGRADE_NOT_SUPPORTED',
          'message', 'Không thể hủy gói trả phí đang hiệu lực để chuyển về FREE giữa kỳ. Khi gói hết hạn và không gia hạn, hệ thống tự động chuyển về FREE.',
          'current_plan_code', v_curr_plan.code,
          'current_plan_name', v_curr_plan.name,
          'current_expires_at', v_curr_sub.expires_at,
          'target_plan_code', 'free'
        );
      END IF;
    END IF;

    RETURN jsonb_build_object(
      'ok', true,
      'eligible', false,
      'action_type', 'blocked',
      'block_code', 'INVALID_PLAN_CODE',
      'message', 'Gói FREE là gói mặc định miễn phí, không cần tạo đơn thanh toán.'
    );
  END IF;

  IF p_target_plan_code NOT IN ('basic', 'plus') THEN
    RETURN jsonb_build_object('ok', false, 'eligible', false, 'block_code', 'INVALID_PLAN_CODE', 'message', 'Gói dịch vụ không hợp lệ.');
  END IF;

  IF p_billing_cycle NOT IN ('monthly', 'quarterly', 'yearly') THEN
    RETURN jsonb_build_object('ok', false, 'eligible', false, 'block_code', 'INVALID_BILLING_CYCLE', 'message', 'Chu kỳ thanh toán không hợp lệ.');
  END IF;

  SELECT * INTO v_target_plan
  FROM public.subscription_plans
  WHERE code = p_target_plan_code AND is_public = true
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'eligible', false, 'block_code', 'PLAN_NOT_FOUND', 'message', 'Không tìm thấy gói dịch vụ.');
  END IF;

  v_months := CASE p_billing_cycle WHEN 'monthly' THEN 1 WHEN 'quarterly' THEN 3 ELSE 12 END;
  v_base_price := CASE p_billing_cycle
    WHEN 'monthly' THEN v_target_plan.price_monthly_vnd
    WHEN 'quarterly' THEN v_target_plan.price_quarterly_vnd
    ELSE v_target_plan.price_yearly_vnd
  END;

  IF v_base_price IS NULL OR v_base_price < v_min_payos_vnd THEN
    RETURN jsonb_build_object('ok', false, 'eligible', false, 'block_code', 'PLAN_PRICE_UNAVAILABLE', 'message', 'Chu kỳ đã chọn chưa có giá hợp lệ.');
  END IF;

  -- Đọc Temporary Override (nếu đang có quyền tạm thời / dùng thử PLUS)
  SELECT * INTO v_ov
  FROM public.subscription_entitlement_overrides
  WHERE user_id = p_user_id
    AND revoked_at IS NULL
    AND starts_at <= v_now
    AND expires_at > v_now
  ORDER BY created_at DESC
  LIMIT 1;

  IF FOUND THEN
    SELECT * INTO v_ov_plan FROM public.subscription_plans WHERE id = v_ov.override_plan_id;
    IF v_ov_plan.id IS NOT NULL THEN
      v_has_active_override := true;
    END IF;
  END IF;

  -- Đọc Base Subscription đang hiệu lực
  SELECT * INTO v_curr_sub
  FROM public.user_subscriptions
  WHERE user_id = p_user_id
    AND status IN ('active', 'grace_period')
    AND (expires_at IS NULL OR expires_at > v_now OR (grace_until IS NOT NULL AND grace_until > v_now))
  ORDER BY CASE WHEN status = 'active' THEN 0 ELSE 1 END, created_at DESC
  LIMIT 1;

  IF FOUND THEN
    SELECT * INTO v_curr_plan FROM public.subscription_plans WHERE id = v_curr_sub.plan_id;
    IF v_curr_plan.id IS NOT NULL AND v_curr_plan.code <> 'free' THEN
      v_has_active_base := true;
    END IF;
  END IF;

  -- Phân loại hành động chuyển đổi gói (FREE -> BASIC/PLUS, BASIC -> PLUS, Renewal, Blocked Downgrade)
  IF NOT v_has_active_base THEN
    -- Đang ở FREE (kể cả đang có Temporary Override PLUS miễn phí -> được mua BASIC hoặc PLUS bình thường, 0đ khấu trừ)
    v_action_type := 'new';
    v_projected_start := v_now;
    v_projected_end := public.fn_v2_add_calendar_months_vn(v_projected_start, v_months);
  ELSIF v_target_plan.tier_level = v_curr_plan.tier_level THEN
    -- Gia hạn cùng gói (cộng nối tiếp vào expires_at hiện tại)
    v_action_type := 'renewal';
    v_projected_start := GREATEST(COALESCE(v_curr_sub.expires_at, v_now), v_now);
    v_projected_end := public.fn_v2_add_calendar_months_vn(v_projected_start, v_months);
    v_remaining_seconds := GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(v_curr_sub.expires_at, v_now) - v_now)));
  ELSIF v_target_plan.tier_level < v_curr_plan.tier_level THEN
    -- Đang có PLUS (cấp cao hơn) muốn chọn BASIC
    IF v_curr_sub.source = 'payment' THEN
      -- Gói PLUS ĐÃ THANH TOÁN còn hiệu lực -> CHẶN hạ gói giữa kỳ
      v_action_type := 'blocked';
      v_eligible := false;
      v_block_code := 'DOWNGRADE_NOT_SUPPORTED';
      v_message := 'Bạn có thể đăng ký BASIC sau khi gói PLUS hết hạn.';
      v_remaining_seconds := GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(v_curr_sub.expires_at, v_now) - v_now)));
    ELSE
      -- Quyền PLUS không phải gói trả phí (VD: admin_grant dùng thử) -> cho phép mua BASIC bình thường, 0đ khấu trừ
      v_action_type := 'new';
      v_projected_start := v_now;
      v_projected_end := public.fn_v2_add_calendar_months_vn(v_projected_start, v_months);
    END IF;
  ELSE
    -- v_target_plan.tier_level > v_curr_plan.tier_level (BASIC -> PLUS): NÂNG CẤP GIỮA KỲ!
    v_action_type := 'upgrade';
    v_projected_start := v_now;
    v_projected_end := public.fn_v2_add_calendar_months_vn(v_projected_start, v_months);
    v_remaining_seconds := GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(v_curr_sub.expires_at, v_now) - v_now)));

    -- Tính giá trị khấu trừ Proration CHỈ từ các phân đoạn thanh toán thật (KHÔNG tính gói miễn phí/dùng thử/admin_grant)
    IF v_curr_sub.source = 'payment' AND v_remaining_seconds > 0 THEN
      FOR v_seg IN
        SELECT
          s.id,
          s.payment_order_id,
          s.billing_cycle,
          s.paid_amount_vnd,
          s.segment_starts_at,
          s.segment_ends_at
        FROM public.subscription_paid_segments s
        WHERE s.subscription_id = v_curr_sub.id
          AND s.user_id = p_user_id
          AND s.status = 'active'
          AND s.segment_ends_at > v_now
        ORDER BY s.segment_starts_at ASC
      LOOP
        v_segment_count := v_segment_count + 1;
        v_seg_total_sec := EXTRACT(EPOCH FROM (v_seg.segment_ends_at - v_seg.segment_starts_at));
        IF v_seg.segment_starts_at >= v_now THEN
          -- Chu kỳ gia hạn tương lai chưa bắt đầu -> bảo toàn 100% giá trị thực trả
          v_seg_rem_sec := v_seg_total_sec;
        ELSE
          v_seg_rem_sec := GREATEST(0, EXTRACT(EPOCH FROM (v_seg.segment_ends_at - v_now)));
        END IF;

        IF v_seg_total_sec > 0 AND v_seg_rem_sec > 0 THEN
          v_seg_credit_num := (v_seg.paid_amount_vnd::numeric * v_seg_rem_sec) / v_seg_total_sec;
          v_proration_credit_numeric := v_proration_credit_numeric + v_seg_credit_num;
          v_source_order_ids := v_source_order_ids || to_jsonb(v_seg.payment_order_id);
          v_segments_json := v_segments_json || jsonb_build_object(
            'segment_id', v_seg.id,
            'payment_order_id', v_seg.payment_order_id,
            'billing_cycle', v_seg.billing_cycle,
            'paid_amount_vnd', v_seg.paid_amount_vnd,
            'segment_starts_at', v_seg.segment_starts_at,
            'segment_ends_at', v_seg.segment_ends_at,
            'total_seconds', round(v_seg_total_sec, 2),
            'remaining_seconds', round(v_seg_rem_sec, 2),
            'unused_value_numeric', round(v_seg_credit_num, 4)
          );
        END IF;
      END LOOP;

      IF v_segment_count = 0 THEN
        -- Lịch sử thanh toán cũ thiếu thông tin để xác định giá trị còn lại -> KHÔNG tự đoán!
        v_eligible := false;
        v_block_code := 'UNRECONCILED_PAYMENT_HISTORY';
        v_message := 'Không tìm thấy đủ lịch sử thanh toán của gói BASIC hiện tại để tính khấu trừ tự động. Vui lòng liên hệ hỗ trợ EduFlow để đối soát.';
      ELSE
        -- Quy tắc làm tròn thống nhất phía server: làm tròn VND nguyên sau khi cộng tổng phân đoạn
        v_proration_credit_vnd := GREATEST(0, round(v_proration_credit_numeric)::integer);
      END IF;
    ELSE
      -- Gói BASIC được cấp miễn phí (admin_grant) hoặc trong grace_period đã hết hạn chính -> 0đ khấu trừ
      v_proration_credit_vnd := 0;
    END IF;
  END IF;

  -- Áp dụng ưu đãi hợp lệ (giá PLUS sau ưu đãi rồi mới trừ khấu trừ BASIC)
  v_price_after_promo_vnd := v_base_price;

  IF v_action_type <> 'blocked' THEN
    SELECT EXISTS(
      SELECT 1 FROM public.payment_orders WHERE user_id = p_user_id AND status = 'paid'
    ) INTO v_has_paid_before;

    IF v_norm_code IS NOT NULL THEN
      SELECT * INTO v_promo FROM public.promotions WHERE upper(code) = v_norm_code LIMIT 1;
      IF NOT FOUND THEN
        v_promo_error_code := 'PROMO_NOT_FOUND';
        v_promo_error_msg := 'Mã ưu đãi không tồn tại.';
      ELSE
        v_has_promo := true;
      END IF;
    ELSIF p_promotion_id IS NOT NULL THEN
      SELECT * INTO v_promo FROM public.promotions WHERE id = p_promotion_id LIMIT 1;
      IF NOT FOUND THEN
        v_promo_error_code := 'PROMO_NOT_FOUND';
        v_promo_error_msg := 'Chương trình ưu đãi không tồn tại.';
      ELSE
        v_has_promo := true;
      END IF;
    ELSE
      -- Tìm ưu đãi tự động phù hợp đúng đối tượng (KHÔNG áp dụng new_customers cho khách nâng cấp đã từng trả tiền)
      SELECT p.* INTO v_promo
      FROM public.promotions p
      WHERE p.application_mode = 'auto'
        AND p.status IN ('active', 'scheduled')
        AND p.starts_at <= v_now
        AND p.ends_at > v_now
        AND p_target_plan_code = ANY(p.applicable_plan_codes)
        AND p_billing_cycle = ANY(p.applicable_billing_cycles)
        AND (
          p.target_audience = 'all_eligible'
          OR (p.target_audience = 'new_customers' AND NOT v_has_paid_before AND v_action_type = 'new')
          OR (p.target_audience = 'same_plan_renewal' AND v_action_type = 'renewal')
          OR (p.target_audience = 'plan_upgrade' AND v_action_type = 'upgrade')
          OR (p.target_audience = 'returning_expired' AND v_has_paid_before AND NOT v_has_active_base)
          OR (p.target_audience = 'specific_users' AND p_user_id = ANY(p.target_user_ids))
        )
      ORDER BY
        CASE WHEN p.target_audience = 'plan_upgrade' AND v_action_type = 'upgrade' THEN 0 ELSE 1 END,
        p.starts_at ASC,
        p.created_at ASC
      LIMIT 1;

      IF FOUND THEN
        v_has_promo := true;
      END IF;
    END IF;

    IF v_has_promo THEN
      IF v_promo.status IN ('draft', 'paused', 'ended') THEN
        v_promo_error_code := 'PROMO_NOT_ACTIVE';
        v_promo_error_msg := 'Chương trình ưu đãi không còn hiệu lực.';
        v_has_promo := false;
      ELSIF v_promo.starts_at > v_now THEN
        v_promo_error_code := 'PROMO_NOT_STARTED';
        v_promo_error_msg := 'Chương trình ưu đãi chưa bắt đầu.';
        v_has_promo := false;
      ELSIF v_promo.ends_at <= v_now THEN
        v_promo_error_code := 'PROMO_EXPIRED';
        v_promo_error_msg := 'Chương trình ưu đãi đã kết thúc.';
        v_has_promo := false;
      ELSIF NOT (p_target_plan_code = ANY(v_promo.applicable_plan_codes)) THEN
        v_promo_error_code := 'PROMO_PLAN_MISMATCH';
        v_promo_error_msg := 'Ưu đãi không áp dụng cho gói dịch vụ đã chọn.';
        v_has_promo := false;
      ELSIF NOT (p_billing_cycle = ANY(v_promo.applicable_billing_cycles)) THEN
        v_promo_error_code := 'PROMO_CYCLE_MISMATCH';
        v_promo_error_msg := 'Ưu đãi không áp dụng cho chu kỳ thanh toán đã chọn.';
        v_has_promo := false;
      ELSIF v_promo.target_audience = 'new_customers' AND (v_has_paid_before OR v_action_type <> 'new') THEN
        v_promo_error_code := 'PROMO_AUDIENCE_INELIGIBLE';
        v_promo_error_msg := 'Ưu đãi chỉ dành cho khách hàng đăng ký mới lần đầu.';
        v_has_promo := false;
      ELSIF v_promo.target_audience = 'same_plan_renewal' AND v_action_type <> 'renewal' THEN
        v_promo_error_code := 'PROMO_AUDIENCE_INELIGIBLE';
        v_promo_error_msg := 'Ưu đãi chỉ dành cho gia hạn cùng gói.';
        v_has_promo := false;
      ELSIF v_promo.target_audience = 'plan_upgrade' AND v_action_type <> 'upgrade' THEN
        v_promo_error_code := 'PROMO_AUDIENCE_INELIGIBLE';
        v_promo_error_msg := 'Ưu đãi chỉ dành cho khách hàng nâng cấp gói.';
        v_has_promo := false;
      ELSIF v_promo.target_audience = 'returning_expired' AND (NOT v_has_paid_before OR v_has_active_base) THEN
        v_promo_error_code := 'PROMO_RETURNING_ONLY';
        v_promo_error_msg := 'Ưu đãi chỉ dành cho khách hàng từng mua gói và đã hết hạn quay lại.';
        v_has_promo := false;
      ELSIF v_promo.target_audience = 'specific_users' AND NOT (p_user_id = ANY(v_promo.target_user_ids)) THEN
        v_promo_error_code := 'PROMO_AUDIENCE_INELIGIBLE';
        v_promo_error_msg := 'Tài khoản không thuộc đối tượng áp dụng ưu đãi này.';
        v_has_promo := false;
      END IF;
    END IF;

    IF v_has_promo THEN
      SELECT count(*)::integer INTO v_total_used
      FROM public.promotion_redemptions
      WHERE promotion_id = v_promo.id
        AND (status = 'confirmed' OR (status = 'reserved' AND reserved_until > v_now));

      IF v_promo.max_total_redemptions IS NOT NULL AND v_total_used >= v_promo.max_total_redemptions THEN
        v_promo_error_code := 'PROMO_LIMIT_REACHED';
        v_promo_error_msg := 'Chương trình ưu đãi đã hết lượt sử dụng.';
        v_has_promo := false;
      END IF;
    END IF;

    IF v_has_promo THEN
      SELECT count(*)::integer INTO v_user_used
      FROM public.promotion_redemptions
      WHERE promotion_id = v_promo.id
        AND user_id = p_user_id
        AND (status = 'confirmed' OR (status = 'reserved' AND reserved_until > v_now));

      IF v_user_used >= v_promo.max_per_user THEN
        v_promo_error_code := 'PROMO_USER_LIMIT_REACHED';
        v_promo_error_msg := 'Tài khoản đã sử dụng hết lượt ưu đãi của chương trình này.';
        v_has_promo := false;
      END IF;
    END IF;

    IF v_has_promo THEN
      SELECT * INTO v_promo_calc
      FROM public.fn_v2_calculate_promo_price(
        v_base_price, v_promo.discount_type, v_promo.discount_value, v_promo.max_discount_vnd
      );
      IF v_promo_calc.valid THEN
        v_promo_discount_vnd := v_promo_calc.discount_amount_vnd;
        v_price_after_promo_vnd := v_promo_calc.final_amount_vnd;
      ELSE
        v_promo_error_code := v_promo_calc.error_code;
        v_promo_error_msg := 'Mức ưu đãi không hợp lệ cho gói đã chọn.';
        v_has_promo := false;
      END IF;
    END IF;
  END IF;

  -- Tính số tiền nâng cấp cuối cùng = Giá PLUS sau ưu đãi - Giá trị BASIC còn lại
  v_raw_net_vnd := v_price_after_promo_vnd - v_proration_credit_vnd;

  IF v_eligible AND v_action_type = 'upgrade' THEN
    IF v_raw_net_vnd <= 0 THEN
      -- Giá trị BASIC còn lại >= Giá PLUS sau ưu đãi -> KHÔNG xóa phần dư, KHÔNG tạo đơn 0đ/âm
      v_eligible := false;
      v_final_amount_vnd := 0;
      v_unused_excess_credit_vnd := ABS(v_raw_net_vnd);
      v_block_code := CASE WHEN v_raw_net_vnd < 0 THEN 'CREDIT_EXCEEDS_TARGET' ELSE 'ZERO_AMOUNT_UPGRADE' END;

      IF p_billing_cycle = 'monthly' THEN
        IF COALESCE(v_target_plan.price_quarterly_vnd, 0) - v_proration_credit_vnd >= v_min_payos_vnd THEN
          v_suggested_cycles := v_suggested_cycles || to_jsonb('quarterly'::text);
        END IF;
        IF COALESCE(v_target_plan.price_yearly_vnd, 0) - v_proration_credit_vnd >= v_min_payos_vnd THEN
          v_suggested_cycles := v_suggested_cycles || to_jsonb('yearly'::text);
        END IF;
      ELSIF p_billing_cycle = 'quarterly' THEN
        IF COALESCE(v_target_plan.price_yearly_vnd, 0) - v_proration_credit_vnd >= v_min_payos_vnd THEN
          v_suggested_cycles := v_suggested_cycles || to_jsonb('yearly'::text);
        END IF;
      END IF;

      v_message := 'Giá trị gói BASIC còn lại lớn hơn hoặc bằng giá chu kỳ PLUS đã chọn. Vui lòng chọn chu kỳ PLUS dài hơn (3 tháng hoặc 1 năm) để sử dụng trọn vẹn giá trị đã thanh toán.';
    ELSIF v_raw_net_vnd < v_min_payos_vnd THEN
      -- Số tiền còn phải thanh toán > 0 nhưng thấp hơn ngưỡng tối thiểu payOS (2.000 VND)
      v_eligible := false;
      v_final_amount_vnd := v_raw_net_vnd;
      v_block_code := 'BELOW_PAYOS_MIN';

      IF p_billing_cycle = 'monthly' THEN
        v_suggested_cycles := '["quarterly", "yearly"]'::jsonb;
      ELSIF p_billing_cycle = 'quarterly' THEN
        v_suggested_cycles := '["yearly"]'::jsonb;
      END IF;

      v_message := 'Số tiền thanh toán sau khấu trừ nhỏ hơn mức tối thiểu của cổng thanh toán (2.000đ). Vui lòng chọn chu kỳ PLUS dài hơn hoặc liên hệ hỗ trợ EduFlow.';
    ELSE
      v_final_amount_vnd := v_raw_net_vnd;
    END IF;
  ELSE
    v_final_amount_vnd := GREATEST(0, v_raw_net_vnd);
  END IF;

  -- Kiểm tra xung đột đơn pending (VD: đang có đơn upgrade pending hoặc renewal pending chưa hết hạn)
  IF v_eligible AND v_action_type IN ('upgrade', 'renewal') THEN
    SELECT EXISTS(
      SELECT 1 FROM public.payment_orders
      WHERE user_id = p_user_id
        AND status = 'pending'
        AND expires_at > v_now
        AND (
          (v_action_type = 'upgrade' AND transaction_type IN ('upgrade', 'renewal'))
          OR (v_action_type = 'renewal' AND transaction_type = 'upgrade')
        )
    ) INTO v_has_pending_conflict;
  END IF;

  -- Kiểm tra quyền mở bán thương mại (`is_purchasable` hoặc allowlist kiểm thử còn hạn)
  IF COALESCE(v_target_plan.is_purchasable, false) = true AND v_final_amount_vnd >= v_min_payos_vnd THEN
    v_checkout_allowed := true;
  ELSE
    SELECT * INTO v_allowlist
    FROM public.payment_test_allowlist
    WHERE user_id = p_user_id
      AND valid_until > v_now
      AND p_target_plan_code = ANY(allowed_plan_codes)
      AND p_billing_cycle = ANY(allowed_billing_cycles)
      AND v_final_amount_vnd >= v_min_payos_vnd
      AND v_final_amount_vnd <= max_amount_vnd
    LIMIT 1;

    IF FOUND THEN
      SELECT count(*) INTO v_allowlist_used
      FROM public.payment_orders
      WHERE user_id = p_user_id
        AND created_at >= v_allowlist.created_at
        AND status IN ('pending', 'paid', 'mismatch_review');
      IF v_allowlist_used < v_allowlist.max_orders THEN
        v_checkout_allowed := true;
      END IF;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'eligible', v_eligible,
    'action_type', v_action_type,
    'block_code', v_block_code,
    'message', v_message,
    'suggested_billing_cycles', v_suggested_cycles,
    'has_pending_conflict', v_has_pending_conflict,

    'current_plan_code', CASE WHEN v_has_active_base THEN v_curr_plan.code ELSE 'free' END,
    'current_plan_name', CASE WHEN v_has_active_base THEN v_curr_plan.name ELSE 'EduFlow FREE' END,
    'current_subscription_id', CASE WHEN v_has_active_base THEN v_curr_sub.id ELSE NULL END,
    'current_subscription_source', CASE WHEN v_has_active_base THEN v_curr_sub.source ELSE 'default_free' END,
    'current_subscription_version', CASE WHEN v_has_active_base THEN COALESCE(v_curr_sub.version, 1) ELSE NULL END,
    'current_expires_at', CASE WHEN v_has_active_base THEN v_curr_sub.expires_at ELSE NULL END,
    'remaining_seconds', round(v_remaining_seconds, 2),

    'has_active_override', v_has_active_override,
    'override_plan_code', CASE WHEN v_has_active_override THEN v_ov_plan.code ELSE NULL END,
    'override_expires_at', CASE WHEN v_has_active_override THEN v_ov.expires_at ELSE NULL END,

    'target_plan_code', v_target_plan.code,
    'target_plan_name', v_target_plan.name,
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
    'final_amount_vnd', v_final_amount_vnd,

    'projected_started_at', v_projected_start,
    'projected_expires_at', v_projected_end,
    'quoted_at', v_now,
    'quote_valid_until', v_quote_valid_until,
    'source_order_ids', v_source_order_ids,
    'segments_breakdown', v_segments_json,
    'is_purchasable', COALESCE(v_target_plan.is_purchasable, false),
    'checkout_allowed', (v_eligible AND v_checkout_allowed)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.fn_v2_compute_upgrade_proration(uuid, text, text, text, uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_v2_compute_upgrade_proration(uuid, text, text, text, uuid, timestamptz) TO service_role;

-- ==============================================================================
-- 5. RPC GIÁO VIÊN: BÁO GIÁ ĐĂNG KÝ / GIA HẠN / NÂNG CẤP PHÍA SERVER
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.get_my_upgrade_quote(
  p_target_plan_code text,
  p_billing_cycle text,
  p_promotion_code text DEFAULT NULL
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
    RETURN jsonb_build_object(
      'ok', false,
      'eligible', false,
      'block_code', 'UNAUTHENTICATED',
      'message', 'Vui lòng đăng nhập để xem báo giá.'
    );
  END IF;

  RETURN public.fn_v2_compute_upgrade_proration(
    v_uid,
    p_target_plan_code,
    p_billing_cycle,
    p_promotion_code,
    NULL,
    timezone('utc'::text, now())
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_upgrade_quote(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_upgrade_quote(text, text, text) TO authenticated;

-- ==============================================================================
-- 6. CẬP NHẬT preview_promotion_for_checkout HỖ TRỢ ĐỐI TƯỢNG `plan_upgrade`
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.preview_promotion_for_checkout(
  p_plan_code text,
  p_billing_cycle text,
  p_promotion_code text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := timezone('utc'::text, now());
  v_uid uuid := auth.uid();
  v_plan public.subscription_plans%ROWTYPE;
  v_base_amount integer;
  v_norm_code text := NULLIF(upper(trim(COALESCE(p_promotion_code, ''))), '');
  v_promo public.promotions%ROWTYPE;
  v_calc record;
  v_total_used integer := 0;
  v_user_used integer := 0;
  v_has_paid_before boolean := false;
  v_has_same_active_sub boolean := false;
  v_is_upgrade_context boolean := false;
BEGIN
  IF p_plan_code NOT IN ('basic', 'plus') THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'INVALID_PLAN_CODE', 'message', 'Gói dịch vụ không hợp lệ.');
  END IF;
  IF p_billing_cycle NOT IN ('monthly', 'quarterly', 'yearly') THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'INVALID_BILLING_CYCLE', 'message', 'Chu kỳ không hợp lệ.');
  END IF;

  SELECT * INTO v_plan FROM public.subscription_plans WHERE code = p_plan_code AND is_public = true LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'PLAN_NOT_FOUND', 'message', 'Không tìm thấy gói dịch vụ.');
  END IF;

  v_base_amount := CASE p_billing_cycle
    WHEN 'monthly' THEN v_plan.price_monthly_vnd
    WHEN 'quarterly' THEN v_plan.price_quarterly_vnd
    ELSE v_plan.price_yearly_vnd
  END;

  IF v_base_amount IS NULL OR v_base_amount < 2000 THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'PLAN_PRICE_UNAVAILABLE', 'message', 'Chưa có giá hợp lệ cho chu kỳ này.');
  END IF;

  IF v_uid IS NOT NULL THEN
    SELECT EXISTS(
      SELECT 1 FROM public.payment_orders WHERE user_id = v_uid AND status = 'paid'
    ) INTO v_has_paid_before;

    SELECT EXISTS(
      SELECT 1 FROM public.user_subscriptions
      WHERE user_id = v_uid AND plan_id = v_plan.id
        AND status IN ('active', 'grace_period')
        AND (expires_at IS NULL OR expires_at > v_now)
    ) INTO v_has_same_active_sub;

    SELECT EXISTS(
      SELECT 1
      FROM public.user_subscriptions s
      JOIN public.subscription_plans sp ON sp.id = s.plan_id
      WHERE s.user_id = v_uid
        AND s.status IN ('active', 'grace_period')
        AND (s.expires_at IS NULL OR s.expires_at > v_now)
        AND sp.code <> 'free'
        AND v_plan.tier_level > sp.tier_level
    ) INTO v_is_upgrade_context;
  END IF;

  IF v_norm_code IS NOT NULL THEN
    SELECT * INTO v_promo FROM public.promotions WHERE upper(code) = v_norm_code LIMIT 1;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('ok', false, 'error_code', 'PROMO_NOT_FOUND', 'message', 'Mã ưu đãi không tồn tại.', 'original_amount_vnd', v_base_amount, 'final_amount_vnd', v_base_amount);
    END IF;
  ELSE
    SELECT p.* INTO v_promo
    FROM public.promotions p
    WHERE p.application_mode = 'auto'
      AND p.status IN ('active', 'scheduled')
      AND p.starts_at <= v_now
      AND p.ends_at > v_now
      AND p_plan_code = ANY(p.applicable_plan_codes)
      AND p_billing_cycle = ANY(p.applicable_billing_cycles)
      AND (
        p.target_audience = 'all_eligible'
        OR (p.target_audience = 'new_customers' AND (v_uid IS NULL OR (NOT v_has_paid_before AND NOT v_is_upgrade_context)))
        OR (p.target_audience = 'same_plan_renewal' AND v_uid IS NOT NULL AND v_has_same_active_sub)
        OR (p.target_audience = 'plan_upgrade' AND v_uid IS NOT NULL AND v_is_upgrade_context)
        OR (p.target_audience = 'specific_users' AND v_uid IS NOT NULL AND v_uid = ANY(p.target_user_ids))
      )
    ORDER BY
      CASE WHEN p.target_audience = 'plan_upgrade' AND v_is_upgrade_context THEN 0 ELSE 1 END,
      p.starts_at ASC,
      p.created_at ASC
    LIMIT 1;

    IF NOT FOUND THEN
      RETURN jsonb_build_object(
        'ok', true,
        'applied', false,
        'original_amount_vnd', v_base_amount,
        'discount_amount_vnd', 0,
        'final_amount_vnd', v_base_amount
      );
    END IF;
  END IF;

  IF v_promo.status IN ('draft', 'paused', 'ended') THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'PROMO_NOT_ACTIVE', 'message', 'Chương trình ưu đãi không còn hiệu lực.', 'original_amount_vnd', v_base_amount, 'final_amount_vnd', v_base_amount);
  END IF;
  IF v_promo.starts_at > v_now THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'PROMO_NOT_STARTED', 'message', 'Chương trình ưu đãi chưa bắt đầu.', 'original_amount_vnd', v_base_amount, 'final_amount_vnd', v_base_amount);
  END IF;
  IF v_promo.ends_at <= v_now THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'PROMO_EXPIRED', 'message', 'Chương trình ưu đãi đã kết thúc.', 'original_amount_vnd', v_base_amount, 'final_amount_vnd', v_base_amount);
  END IF;
  IF NOT (p_plan_code = ANY(v_promo.applicable_plan_codes)) THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'PROMO_PLAN_MISMATCH', 'message', 'Ưu đãi không áp dụng cho gói dịch vụ này.', 'original_amount_vnd', v_base_amount, 'final_amount_vnd', v_base_amount);
  END IF;
  IF NOT (p_billing_cycle = ANY(v_promo.applicable_billing_cycles)) THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'PROMO_CYCLE_MISMATCH', 'message', 'Ưu đãi không áp dụng cho chu kỳ đã chọn.', 'original_amount_vnd', v_base_amount, 'final_amount_vnd', v_base_amount);
  END IF;

  IF v_promo.target_audience = 'new_customers' AND v_uid IS NOT NULL AND (v_has_paid_before OR v_is_upgrade_context) THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'PROMO_AUDIENCE_INELIGIBLE', 'message', 'Ưu đãi chỉ dành cho khách hàng đăng ký mới lần đầu.', 'original_amount_vnd', v_base_amount, 'final_amount_vnd', v_base_amount);
  END IF;
  IF v_promo.target_audience = 'same_plan_renewal' AND (v_uid IS NULL OR NOT v_has_same_active_sub) THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'PROMO_AUDIENCE_INELIGIBLE', 'message', 'Ưu đãi chỉ dành cho tài khoản đang gia hạn cùng gói.', 'original_amount_vnd', v_base_amount, 'final_amount_vnd', v_base_amount);
  END IF;
  IF v_promo.target_audience = 'plan_upgrade' AND (v_uid IS NULL OR NOT v_is_upgrade_context) THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'PROMO_AUDIENCE_INELIGIBLE', 'message', 'Ưu đãi chỉ dành cho tài khoản nâng cấp gói.', 'original_amount_vnd', v_base_amount, 'final_amount_vnd', v_base_amount);
  END IF;
  IF v_promo.target_audience = 'specific_users' AND (v_uid IS NULL OR NOT (v_uid = ANY(v_promo.target_user_ids))) THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'PROMO_AUDIENCE_INELIGIBLE', 'message', 'Tài khoản không thuộc đối tượng áp dụng ưu đãi này.', 'original_amount_vnd', v_base_amount, 'final_amount_vnd', v_base_amount);
  END IF;

  SELECT count(*)::integer INTO v_total_used
  FROM public.promotion_redemptions
  WHERE promotion_id = v_promo.id
    AND (status = 'confirmed' OR (status = 'reserved' AND reserved_until > v_now));

  IF v_promo.max_total_redemptions IS NOT NULL AND v_total_used >= v_promo.max_total_redemptions THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'PROMO_LIMIT_REACHED', 'message', 'Chương trình ưu đãi đã hết lượt sử dụng.', 'original_amount_vnd', v_base_amount, 'final_amount_vnd', v_base_amount);
  END IF;

  IF v_uid IS NOT NULL THEN
    SELECT count(*)::integer INTO v_user_used
    FROM public.promotion_redemptions
    WHERE promotion_id = v_promo.id
      AND user_id = v_uid
      AND (status = 'confirmed' OR (status = 'reserved' AND reserved_until > v_now));

    IF v_user_used >= v_promo.max_per_user THEN
      RETURN jsonb_build_object('ok', false, 'error_code', 'PROMO_USER_LIMIT_REACHED', 'message', 'Tài khoản của bạn đã sử dụng hết lượt cho chương trình này.', 'original_amount_vnd', v_base_amount, 'final_amount_vnd', v_base_amount);
    END IF;
  END IF;

  SELECT * INTO v_calc
  FROM public.fn_v2_calculate_promo_price(
    v_base_amount, v_promo.discount_type, v_promo.discount_value, v_promo.max_discount_vnd
  );

  IF NOT v_calc.valid THEN
    RETURN jsonb_build_object('ok', false, 'error_code', v_calc.error_code, 'message', 'Mức ưu đãi không hợp lệ cho gói này.', 'original_amount_vnd', v_base_amount, 'final_amount_vnd', v_base_amount);
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'applied', true,
    'promotion_id', v_promo.id,
    'promotion_name', v_promo.name,
    'promotion_code', v_promo.code,
    'application_mode', v_promo.application_mode,
    'discount_type', v_promo.discount_type,
    'discount_value', v_promo.discount_value,
    'original_amount_vnd', v_calc.original_amount_vnd,
    'discount_amount_vnd', v_calc.discount_amount_vnd,
    'final_amount_vnd', v_calc.final_amount_vnd,
    'ends_at', v_promo.ends_at,
    'terms_text', v_promo.terms_text
  );
END;
$$;

-- ==============================================================================
-- 7. NÂNG CẤP create_subscription_order: HỖ TRỢ NÂNG CẤP BASIC -> PLUS, PRORATION,
--    CHỐNG ĐƠN TRÙNG ĐỒNG THỜI & ĐÓNG BĂNG SNAPSHOT BẤT BIẾN
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.create_subscription_order(
  p_plan_code text,
  p_billing_cycle text,
  p_idempotency_key text,
  p_request_type text DEFAULT 'new',
  p_promotion_code text DEFAULT NULL,
  p_promotion_id uuid DEFAULT NULL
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
  v_norm_promo_code text := NULLIF(upper(trim(COALESCE(p_promotion_code, ''))), '');
  v_quote jsonb;
  v_action_type text;
  v_block_code text;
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
  v_allowlist public.payment_test_allowlist%ROWTYPE;
  v_allowlist_used integer := 0;
  v_used_test_allowlist boolean := false;
  v_promo_id uuid := NULL;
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

  -- Khóa tuần tự theo user_id (cùng khóa 20260201 với rpc_activate_paid_subscription)
  PERFORM pg_advisory_xact_lock(hashtextextended(v_user_id::text, 20260201));

  -- Tự động đóng các đơn pending đã quá hạn của user trước khi tính báo giá & kiểm tra xung đột
  UPDATE public.payment_orders
  SET status = 'expired'
  WHERE user_id = v_user_id
    AND status = 'pending'
    AND expires_at <= v_now;

  UPDATE public.promotion_redemptions
  SET status = 'expired',
      released_at = COALESCE(released_at, v_now)
  WHERE status = 'reserved'
    AND reserved_until <= v_now;

  -- Kiểm tra Idempotency trước khi kiểm tra xung đột mới
  SELECT * INTO v_existing
  FROM public.payment_orders
  WHERE user_id = v_user_id AND idempotency_key = trim(p_idempotency_key)
  LIMIT 1;

  IF FOUND THEN
    IF v_existing.plan_snapshot ->> 'plan_code' IS DISTINCT FROM p_plan_code
       OR v_existing.billing_cycle IS DISTINCT FROM p_billing_cycle
       OR COALESCE(v_existing.promotion_code, '') IS DISTINCT FROM COALESCE(v_norm_promo_code, '') THEN
      RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT: Khóa giao dịch đã dùng cho một lựa chọn gói hoặc ưu đãi khác.' USING ERRCODE = '23505';
    END IF;
    RETURN jsonb_build_object('idempotent_replay', true, 'order', to_jsonb(v_existing));
  END IF;

  -- Tính báo giá nâng cấp / gia hạn / đăng ký mới 100% phía server
  v_quote := public.fn_v2_compute_upgrade_proration(
    v_user_id,
    p_plan_code,
    p_billing_cycle,
    v_norm_promo_code,
    p_promotion_id,
    v_now
  );

  IF COALESCE((v_quote ->> 'ok')::boolean, false) = false THEN
    RAISE EXCEPTION '%: %', COALESCE(v_quote ->> 'block_code', 'QUOTE_ERROR'), COALESCE(v_quote ->> 'message', 'Không thể tạo đơn hàng.')
      USING ERRCODE = '22023';
  END IF;

  -- Nếu người dùng chủ động gửi mã ưu đãi / promotion_id nhưng mã không hợp lệ -> báo lỗi rõ ràng
  IF (v_norm_promo_code IS NOT NULL OR p_promotion_id IS NOT NULL)
     AND COALESCE((v_quote ->> 'promo_applied')::boolean, false) = false THEN
    RAISE EXCEPTION '%: %', COALESCE(v_quote ->> 'promo_error_code', 'PROMO_INVALID'), COALESCE(v_quote ->> 'promo_error_message', 'Mã ưu đãi không hợp lệ.')
      USING ERRCODE = '22023';
  END IF;

  v_action_type := COALESCE(v_quote ->> 'action_type', 'new');
  v_block_code := v_quote ->> 'block_code';

  IF COALESCE((v_quote ->> 'eligible')::boolean, false) = false THEN
    RAISE EXCEPTION '%: %', COALESCE(v_block_code, 'CHECKOUT_BLOCKED'), COALESCE(v_quote ->> 'message', 'Không đủ điều kiện tạo đơn hàng.')
      USING ERRCODE = '42501';
  END IF;

  -- Chặn tạo đơn nâng cấp/gia hạn xung đột khi đã có đơn nâng cấp/gia hạn pending còn hạn
  IF COALESCE((v_quote ->> 'has_pending_conflict')::boolean, false) = true THEN
    RAISE EXCEPTION 'PENDING_CONFLICTING_ORDER: Bạn đang có một đơn nâng cấp hoặc gia hạn chờ thanh toán. Vui lòng hoàn tất hoặc hủy đơn cũ trước khi tạo đơn mới.'
      USING ERRCODE = '23505';
  END IF;

  SELECT * INTO v_plan FROM public.subscription_plans WHERE code = p_plan_code AND is_public = true LIMIT 1;

  v_months := (v_quote ->> 'duration_months')::integer;
  v_base_amount := (v_quote ->> 'base_price_vnd')::integer;
  v_promo_discount := COALESCE((v_quote ->> 'promo_discount_vnd')::integer, 0);
  v_price_after_promo := (v_quote ->> 'price_after_promo_vnd')::integer;
  v_proration_credit := COALESCE((v_quote ->> 'proration_credit_vnd')::integer, 0);
  v_final_amount := (v_quote ->> 'final_amount_vnd')::integer;

  IF v_final_amount < 2000 THEN
    RAISE EXCEPTION 'BELOW_PAYOS_MIN: Số tiền thanh toán tối thiểu qua cổng payOS là 2.000 VND.' USING ERRCODE = '22023';
  END IF;

  -- Khóa dòng promotion với FOR UPDATE để đảm bảo giới hạn lượt nguyên tử khi mua đồng thời
  IF COALESCE((v_quote ->> 'promo_applied')::boolean, false) = true THEN
    v_promo_id := (v_quote ->> 'promotion_id')::uuid;
    SELECT * INTO v_promo FROM public.promotions WHERE id = v_promo_id FOR UPDATE;
    IF FOUND THEN
      SELECT count(*)::integer INTO v_total_used
      FROM public.promotion_redemptions
      WHERE promotion_id = v_promo.id
        AND (status = 'confirmed' OR (status = 'reserved' AND reserved_until > v_now));

      SELECT count(*)::integer INTO v_user_used
      FROM public.promotion_redemptions
      WHERE promotion_id = v_promo.id
        AND user_id = v_user_id
        AND (status = 'confirmed' OR (status = 'reserved' AND reserved_until > v_now));

      IF (v_promo.max_total_redemptions IS NOT NULL AND v_total_used >= v_promo.max_total_redemptions) THEN
        IF v_norm_promo_code IS NOT NULL OR p_promotion_id IS NOT NULL THEN
          RAISE EXCEPTION 'PROMO_LIMIT_REACHED: Chương trình ưu đãi đã hết lượt sử dụng.' USING ERRCODE = '54000';
        END IF;
      ELSIF v_user_used >= v_promo.max_per_user THEN
        IF v_norm_promo_code IS NOT NULL OR p_promotion_id IS NOT NULL THEN
          RAISE EXCEPTION 'PROMO_USER_LIMIT_REACHED: Bạn đã dùng hết lượt ưu đãi cho chương trình này.' USING ERRCODE = '54000';
        END IF;
      ELSE
        v_has_promo := true;
        v_promo_snapshot := jsonb_build_object(
          'promotion_id', v_promo.id,
          'promotion_name', v_promo.name,
          'promotion_code', v_promo.code,
          'application_mode', v_promo.application_mode,
          'discount_type', v_promo.discount_type,
          'discount_value', v_promo.discount_value,
          'max_discount_vnd', v_promo.max_discount_vnd,
          'original_amount_vnd', v_base_amount,
          'discount_amount_vnd', v_promo_discount,
          'final_amount_vnd', v_price_after_promo,
          'captured_at', v_now
        );
      END IF;
    END IF;
  END IF;

  -- Nếu ưu đãi auto hết lượt ngay lúc khóa FOR UPDATE -> tính lại số tiền cuối cùng không có ưu đãi
  IF NOT v_has_promo AND v_promo_discount > 0 THEN
    v_promo_discount := 0;
    v_price_after_promo := v_base_amount;
    v_final_amount := v_base_amount - v_proration_credit;
    IF v_final_amount < 2000 THEN
      RAISE EXCEPTION 'BELOW_PAYOS_MIN: Số tiền thanh toán tối thiểu qua cổng payOS là 2.000 VND.' USING ERRCODE = '22023';
    END IF;
  END IF;

  -- Kiểm tra quyền mở bán (`is_purchasable` hoặc allowlist kiểm thử)
  IF COALESCE(v_plan.is_purchasable, false) = false THEN
    SELECT * INTO v_allowlist
    FROM public.payment_test_allowlist
    WHERE user_id = v_user_id
      AND valid_until > v_now
      AND p_plan_code = ANY(allowed_plan_codes)
      AND p_billing_cycle = ANY(allowed_billing_cycles)
      AND v_final_amount <= max_amount_vnd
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

  -- Giới hạn tạo đơn liên tục
  SELECT count(*) INTO v_recent_pending
  FROM public.payment_orders
  WHERE user_id = v_user_id
    AND status = 'pending'
    AND created_at >= v_now - interval '60 minutes';

  IF v_recent_pending >= 5 THEN
    RAISE EXCEPTION 'RATE_LIMIT_EXCEEDED: Bạn đang có quá nhiều đơn chờ thanh toán. Vui lòng hoàn tất hoặc hủy đơn cũ.' USING ERRCODE = '54000';
  END IF;

  -- Chuẩn bị snapshot nâng cấp bất biến (đóng băng trong thời hạn đơn hàng)
  IF v_action_type = 'upgrade' THEN
    v_expires_at := v_now + interval '30 minutes'; -- Đơn nâng cấp đóng băng báo giá 30 phút để giảm sai lệch thời gian còn lại
    v_source_sub_id := NULLIF(v_quote ->> 'current_subscription_id', '')::uuid;
    v_source_sub_ver := NULLIF(v_quote ->> 'current_subscription_version', '')::integer;
    v_source_plan_code := v_quote ->> 'current_plan_code';
    v_source_expires_at := NULLIF(v_quote ->> 'current_expires_at', '')::timestamptz;

    v_proration_snapshot := jsonb_build_object(
      'source_subscription_id', v_source_sub_id,
      'source_subscription_version', v_source_sub_ver,
      'source_subscription_source', v_quote ->> 'current_subscription_source',
      'source_plan_code', v_source_plan_code,
      'source_expires_at', v_source_expires_at,
      'source_order_ids', COALESCE(v_quote -> 'source_order_ids', '[]'::jsonb),
      'segments_breakdown', COALESCE(v_quote -> 'segments_breakdown', '[]'::jsonb),
      'target_plan_code', v_plan.code,
      'target_billing_cycle', p_billing_cycle,
      'base_price_vnd', v_base_amount,
      'promo_discount_vnd', v_promo_discount,
      'price_after_promo_vnd', v_price_after_promo,
      'proration_credit_vnd', v_proration_credit,
      'final_amount_vnd', v_final_amount,
      'remaining_seconds', v_quote -> 'remaining_seconds',
      'quoted_at', v_now,
      'quote_expires_at', v_expires_at,
      'projected_expires_at', v_quote -> 'projected_expires_at'
    );
  ELSIF v_action_type = 'renewal' THEN
    v_source_sub_id := NULLIF(v_quote ->> 'current_subscription_id', '')::uuid;
    v_source_sub_ver := NULLIF(v_quote ->> 'current_subscription_version', '')::integer;
    v_source_plan_code := v_quote ->> 'current_plan_code';
    v_source_expires_at := NULLIF(v_quote ->> 'current_expires_at', '')::timestamptz;
  END IF;

  v_payload_hash := md5(
    p_plan_code || '|' || p_billing_cycle || '|' || v_action_type || '|' ||
    COALESCE(v_norm_promo_code, '') || '|' || COALESCE(p_promotion_id::text, '')
  );

  v_order_code := 'EDF-' || to_char(timezone('Asia/Ho_Chi_Minh', v_now), 'YYYYMMDD') || '-' ||
    upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  INSERT INTO public.payment_orders (
    order_code,
    user_id,
    plan_id,
    billing_cycle,
    duration_months,
    transaction_type,
    source_subscription_id,
    source_subscription_version,
    source_plan_code,
    source_expires_at,
    original_amount_vnd,
    discount_amount_vnd,
    proration_credit_vnd,
    amount_vnd,
    currency,
    provider,
    status,
    expires_at,
    idempotency_key,
    request_payload_hash,
    promotion_id,
    promotion_code,
    promotion_snapshot,
    proration_snapshot,
    plan_snapshot,
    metadata
  )
  VALUES (
    v_order_code,
    v_user_id,
    v_plan.id,
    p_billing_cycle,
    v_months,
    v_action_type,
    v_source_sub_id,
    v_source_sub_ver,
    v_source_plan_code,
    v_source_expires_at,
    v_base_amount,
    v_promo_discount,
    v_proration_credit,
    v_final_amount,
    'VND',
    'pending_selection',
    'pending',
    v_expires_at,
    trim(p_idempotency_key),
    v_payload_hash,
    CASE WHEN v_has_promo THEN v_promo.id ELSE NULL END,
    CASE WHEN v_has_promo THEN v_promo.code ELSE NULL END,
    v_promo_snapshot,
    v_proration_snapshot,
    jsonb_build_object(
      'plan_code', v_plan.code,
      'plan_name', v_plan.name,
      'billing_cycle', p_billing_cycle,
      'duration_months', v_months,
      'transaction_type', v_action_type,
      'source_plan_code', v_source_plan_code,
      'original_amount_vnd', v_base_amount,
      'discount_amount_vnd', v_promo_discount,
      'proration_credit_vnd', v_proration_credit,
      'amount_vnd', v_final_amount,
      'currency', 'VND',
      'ai_daily_limit', v_plan.ai_daily_limit,
      'ai_monthly_limit', v_plan.ai_monthly_limit,
      'captured_at', v_now
    ),
    jsonb_build_object(
      'request_type', CASE WHEN v_action_type = 'renewal' THEN 'renew' ELSE v_action_type END,
      'transaction_type', v_action_type,
      'test_allowlist', v_used_test_allowlist,
      'has_promotion', v_has_promo,
      'has_proration', (v_proration_credit > 0)
    )
  )
  RETURNING * INTO v_created;

  -- Giữ lượt ưu đãi nguyên tử (ghi nhận đúng giá gốc gói PLUS & giảm ưu đãi, KHÔNG trộn khấu trừ BASIC)
  IF v_has_promo THEN
    INSERT INTO public.promotion_redemptions (
      promotion_id,
      user_id,
      payment_order_id,
      status,
      original_amount_vnd,
      discount_amount_vnd,
      final_amount_vnd,
      reserved_until
    )
    VALUES (
      v_promo.id,
      v_user_id,
      v_created.id,
      'reserved',
      v_base_amount,
      v_promo_discount,
      v_price_after_promo,
      v_expires_at
    );
  END IF;

  RETURN jsonb_build_object('idempotent_replay', false, 'order', to_jsonb(v_created));
END;
$$;

REVOKE ALL ON FUNCTION public.create_subscription_order(text, text, text, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_subscription_order(text, text, text, text, text, uuid) TO authenticated;

-- ==============================================================================
-- 8. NÂNG CẤP rpc_activate_paid_subscription (CHỈ service_role):
--    KÍCH HOẠT AN TOÀN CHO ĐĂNG KÝ MỚI, GIA HẠN & NÂNG CẤP BASIC -> PLUS
--    + GHI NHẬN subscription_paid_segments + CHỐNG DÙNG TRÙNG KHẤU TRỪ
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
  v_seg_start timestamptz;
  v_sub_id uuid;
  v_action_type text;
  v_audit_action text;
  v_actor text := CASE WHEN p_actor_type IN ('payment_webhook', 'system', 'admin') THEN p_actor_type ELSE 'system' END;
  v_prev_plan_id uuid := NULL;
  v_unconsumed_expected integer := 0;
  v_consumed_already integer := 0;
BEGIN
  IF p_order_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'outcome', 'invalid_order_id');
  END IF;

  -- 1. Khóa dòng đơn hàng
  SELECT * INTO v_order
  FROM public.payment_orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'outcome', 'order_not_found');
  END IF;

  -- 2. Khóa transaction theo user_id
  PERFORM pg_advisory_xact_lock(hashtextextended(v_order.user_id::text, 20260201));

  -- 3. Idempotency check (đã kích hoạt trước đó -> trả về an toàn)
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

  -- 4. Xác minh trạng thái thanh toán & đối chiếu số tiền với snapshot đóng băng
  IF v_order.status <> 'paid' THEN
    RETURN jsonb_build_object('ok', false, 'outcome', 'order_not_paid', 'status', v_order.status, 'order_id', v_order.id);
  END IF;

  IF v_order.reconciliation_status NOT IN ('matched', 'resolved') THEN
    RETURN jsonb_build_object('ok', false, 'outcome', 'reconciliation_required', 'reconciliation_status', v_order.reconciliation_status, 'order_id', v_order.id);
  END IF;

  IF v_order.paid_amount_vnd IS NULL OR v_order.paid_amount_vnd <> v_order.amount_vnd THEN
    UPDATE public.payment_orders
    SET activation_status = 'review_required',
        reconciliation_status = 'amount_mismatch',
        activation_error_code = 'PAID_AMOUNT_MISMATCH',
        activation_attempts = activation_attempts + 1,
        activation_last_attempt_at = v_now
    WHERE id = v_order.id;

    RETURN jsonb_build_object('ok', false, 'outcome', 'review_required', 'error_code', 'PAID_AMOUNT_MISMATCH', 'order_id', v_order.id);
  END IF;

  UPDATE public.payment_orders
  SET activation_attempts = activation_attempts + 1,
      activation_last_attempt_at = v_now
  WHERE id = v_order.id;

  SELECT * INTO v_target_plan FROM public.subscription_plans WHERE id = v_order.plan_id LIMIT 1;
  IF NOT FOUND OR v_target_plan.code NOT IN ('basic', 'plus') THEN
    UPDATE public.payment_orders
    SET activation_status = 'activation_failed', activation_error_code = 'INVALID_ORDER_PLAN'
    WHERE id = v_order.id;
    RETURN jsonb_build_object('ok', false, 'outcome', 'activation_failed', 'error_code', 'INVALID_ORDER_PLAN');
  END IF;

  v_months := COALESCE(
    NULLIF((v_order.plan_snapshot ->> 'duration_months')::integer, 0),
    v_order.duration_months,
    CASE v_order.billing_cycle WHEN 'monthly' THEN 1 WHEN 'quarterly' THEN 3 WHEN 'yearly' THEN 12 ELSE NULL END
  );

  IF v_months IS NULL OR v_months NOT IN (1, 3, 12) THEN
    UPDATE public.payment_orders
    SET activation_status = 'activation_failed', activation_error_code = 'INVALID_DURATION_MONTHS'
    WHERE id = v_order.id;
    RETURN jsonb_build_object('ok', false, 'outcome', 'activation_failed', 'error_code', 'INVALID_DURATION_MONTHS');
  END IF;

  -- 5. Khóa subscription hiện hành của giáo viên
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
  END IF;

  -- ============================================================================
  -- NHÁNH A: ĐƠN NÂNG CẤP (transaction_type = 'upgrade')
  -- ============================================================================
  IF v_order.transaction_type = 'upgrade' THEN
    -- Kiểm tra subscription gốc có còn đúng trạng thái & phiên bản tại thời điểm tạo đơn không
    IF NOT v_has_curr
       OR (v_order.source_subscription_id IS NOT NULL AND v_curr_sub.id <> v_order.source_subscription_id)
       OR (v_order.source_subscription_version IS NOT NULL AND COALESCE(v_curr_sub.version, 1) <> v_order.source_subscription_version)
       OR v_target_plan.tier_level <= COALESCE(v_curr_plan.tier_level, 0) THEN
      -- Subscription gốc đã đổi (VD: Admin sửa gói / đã gia hạn / đã nâng cấp bằng đơn khác)
      -- KHÔNG bỏ qua giao dịch, KHÔNG mất tiền khách -> đưa vào đối soát an toàn!
      UPDATE public.payment_orders
      SET activation_status = 'review_required',
          reconciliation_status = 'needs_review',
          activation_error_code = 'UPGRADE_SOURCE_CHANGED_REVIEW'
      WHERE id = v_order.id;

      RETURN jsonb_build_object(
        'ok', false,
        'outcome', 'review_required',
        'error_code', 'UPGRADE_SOURCE_CHANGED_REVIEW',
        'order_id', v_order.id
      );
    END IF;

    -- Kiểm tra khoản khấu trừ BASIC chưa bị tiêu thụ bởi đơn nâng cấp khác
    IF v_order.proration_credit_vnd > 0 THEN
      SELECT count(*) INTO v_consumed_already
      FROM public.subscription_paid_segments
      WHERE subscription_id = v_curr_sub.id
        AND status = 'consumed_by_upgrade'
        AND consumed_by_order_id IS DISTINCT FROM v_order.id;

      SELECT count(*) INTO v_unconsumed_expected
      FROM public.subscription_paid_segments
      WHERE subscription_id = v_curr_sub.id
        AND status = 'active'
        AND segment_ends_at > v_order.created_at;

      IF v_consumed_already > 0 OR v_unconsumed_expected = 0 THEN
        UPDATE public.payment_orders
        SET activation_status = 'review_required',
            reconciliation_status = 'needs_review',
            activation_error_code = 'PRORATION_CREDIT_ALREADY_CONSUMED'
        WHERE id = v_order.id;

        RETURN jsonb_build_object(
          'ok', false,
          'outcome', 'review_required',
          'error_code', 'PRORATION_CREDIT_ALREADY_CONSUMED',
          'order_id', v_order.id
        );
      END IF;
    END IF;

    -- Kết thúc hiệu lực gói BASIC cũ theo nghiệp vụ nâng cấp (GIỮ NGUYÊN bản ghi lịch sử!)
    UPDATE public.user_subscriptions
    SET status = 'upgraded',
        upgraded_at = v_now
    WHERE id = v_curr_sub.id;

    -- Tạo gói PLUS mới bắt đầu từ thời điểm nâng cấp có hiệu lực
    v_new_start := v_now;
    v_new_expires := public.fn_v2_add_calendar_months_vn(v_new_start, v_months);
    v_seg_start := v_new_start;

    INSERT INTO public.user_subscriptions (
      user_id, plan_id, status, billing_cycle, source, started_at, expires_at, last_order_id
    )
    VALUES (
      v_order.user_id, v_target_plan.id, 'active', v_order.billing_cycle, 'payment',
      v_new_start, v_new_expires, v_order.id
    )
    RETURNING id INTO v_sub_id;

    -- Liên kết ngược từ gói BASIC cũ sang gói PLUS mới
    UPDATE public.user_subscriptions
    SET upgraded_to_subscription_id = v_sub_id
    WHERE id = v_curr_sub.id;

    -- Đánh dấu toàn bộ các phân đoạn BASIC còn hiệu lực đã được chuyển sang đơn nâng cấp PLUS này
    UPDATE public.subscription_paid_segments
    SET status = 'consumed_by_upgrade',
        consumed_by_order_id = v_order.id,
        consumed_at = v_now,
        consumed_credit_vnd = v_order.proration_credit_vnd
    WHERE subscription_id = v_curr_sub.id
      AND status = 'active';

    v_action_type := CASE
      WHEN v_curr_sub.source = 'payment' THEN 'upgrade_from_basic'
      ELSE 'upgrade_from_unpaid'
    END;
    v_audit_action := 'upgrade';

  -- ============================================================================
  -- NHÁNH B: ĐĂNG KÝ MỚI HOẶC GIA HẠN CÙNG GÓI
  -- ============================================================================
  ELSIF v_has_curr THEN
    IF v_curr_sub.expires_at IS NOT NULL
       AND v_curr_sub.expires_at <= v_now
       AND (v_curr_sub.grace_until IS NULL OR v_curr_sub.grace_until <= v_now) THEN
      UPDATE public.user_subscriptions SET status = 'expired' WHERE id = v_curr_sub.id;

      v_new_start := v_now;
      v_new_expires := public.fn_v2_add_calendar_months_vn(v_new_start, v_months);
      v_seg_start := v_new_start;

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

    ELSIF v_curr_plan.code = 'free' OR v_curr_sub.source <> 'payment' THEN
      -- Đang ở bản ghi FREE hoặc gói trải nghiệm/admin_grant không trả phí -> đóng bản ghi cũ, kích hoạt gói mới
      UPDATE public.user_subscriptions
      SET status = 'cancelled', cancelled_at = v_now
      WHERE id = v_curr_sub.id;

      v_new_start := v_now;
      v_new_expires := public.fn_v2_add_calendar_months_vn(v_new_start, v_months);
      v_seg_start := v_new_start;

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
      -- Gia hạn CÙNG GÓI khi còn hạn -> cộng nối tiếp vào expires_at hiện tại
      v_new_start := v_curr_sub.started_at;
      v_seg_start := GREATEST(COALESCE(v_curr_sub.expires_at, v_now), v_now);
      v_new_expires := public.fn_v2_add_calendar_months_vn(v_seg_start, v_months);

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

      v_action_type := 'renew_active';
      v_audit_action := 'renew';

    ELSE
      -- Xung đột bất ngờ (VD: đơn tạo ở trạng thái `new` nhưng giữa chừng người dùng có gói trả phí khác)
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
        'order_id', v_order.id
      );
    END IF;
  ELSE
    -- Chưa có gói active nào
    v_new_start := v_now;
    v_new_expires := public.fn_v2_add_calendar_months_vn(v_new_start, v_months);
    v_seg_start := v_new_start;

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

  -- 6. Ghi nhận phân đoạn thanh toán thật của đơn hàng này để phục vụ mọi lần nâng cấp/đối soát tương lai
  INSERT INTO public.subscription_paid_segments (
    user_id,
    subscription_id,
    payment_order_id,
    plan_id,
    billing_cycle,
    paid_amount_vnd,
    segment_starts_at,
    segment_ends_at,
    status
  )
  VALUES (
    v_order.user_id,
    v_sub_id,
    v_order.id,
    v_target_plan.id,
    v_order.billing_cycle,
    v_order.paid_amount_vnd,
    v_seg_start,
    v_new_expires,
    'active'
  )
  ON CONFLICT (payment_order_id) DO NOTHING;

-- Backfill bổ sung (idempotent) cho subscription trả phí liên kết qua `last_order_id`
-- trong trường hợp chưa có bản ghi `subscription_order_activations`
INSERT INTO public.subscription_paid_segments (
  user_id,
  subscription_id,
  payment_order_id,
  plan_id,
  billing_cycle,
  paid_amount_vnd,
  segment_starts_at,
  segment_ends_at,
  status
)
SELECT
  s.user_id,
  s.id AS subscription_id,
  o.id AS payment_order_id,
  s.plan_id,
  o.billing_cycle,
  COALESCE(o.paid_amount_vnd, o.amount_vnd) AS paid_amount_vnd,
  COALESCE(s.started_at, o.paid_at, o.created_at) AS segment_starts_at,
  s.expires_at AS segment_ends_at,
  CASE
    WHEN o.status = 'refunded' OR o.refund_status = 'refunded' THEN 'refunded'
    WHEN s.status = 'upgraded' THEN 'consumed_by_upgrade'
    WHEN s.expires_at <= timezone('utc'::text, now()) THEN 'expired'
    ELSE 'active'
  END AS status
FROM public.user_subscriptions s
JOIN public.payment_orders o ON o.id = s.last_order_id
WHERE s.source = 'payment'
  AND s.last_order_id IS NOT NULL
  AND o.user_id = s.user_id
  AND o.status IN ('paid', 'refunded')
  AND COALESCE(o.paid_amount_vnd, o.amount_vnd) > 0
  AND s.expires_at IS NOT NULL
  AND s.expires_at > COALESCE(s.started_at, o.paid_at, o.created_at)
ON CONFLICT (payment_order_id) DO NOTHING;

  -- 7. Lưu bản ghi liên kết nguyên tử Order <-> Subscription (UNIQUE payment_order_id)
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

  -- 8. Ghi Audit Log bất biến (không reset ai_usage!)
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
    CASE
      WHEN v_order.transaction_type = 'upgrade' THEN
        format('Nâng cấp từ %s lên %s (%s tháng) từ đơn %s (khấu trừ %s VND)',
          upper(COALESCE(v_order.source_plan_code, 'basic')), upper(v_target_plan.code), v_months, v_order.order_code, v_order.proration_credit_vnd)
      ELSE
        format('Tự động kích hoạt gói %s (%s tháng) từ đơn thanh toán %s', upper(v_target_plan.code), v_months, v_order.order_code)
    END,
    jsonb_build_object(
      'order_id', v_order.id,
      'order_code', v_order.order_code,
      'transaction_type', v_order.transaction_type,
      'source_subscription_id', v_order.source_subscription_id,
      'source_plan_code', v_order.source_plan_code,
      'source_expires_at', v_order.source_expires_at,
      'original_amount_vnd', COALESCE(v_order.original_amount_vnd, v_order.amount_vnd),
      'discount_amount_vnd', COALESCE(v_order.discount_amount_vnd, 0),
      'proration_credit_vnd', COALESCE(v_order.proration_credit_vnd, 0),
      'amount_vnd', v_order.amount_vnd,
      'paid_amount_vnd', v_order.paid_amount_vnd,
      'billing_cycle', v_order.billing_cycle,
      'duration_months', v_months,
      'action_type', v_action_type,
      'previous_expires_at', v_prev_expires,
      'new_expires_at', v_new_expires
    )
  );

  -- 9. Đánh dấu đơn hàng đã kích hoạt hoàn tất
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
    'transaction_type', v_order.transaction_type,
    'action_type', v_action_type,
    'proration_credit_vnd', v_order.proration_credit_vnd,
    'started_at', v_new_start,
    'expires_at', v_new_expires
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_activate_paid_subscription(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_activate_paid_subscription(uuid, text, uuid) TO service_role;

-- ==============================================================================
-- 9. CẬP NHẬT get_my_payment_orders & RPC ADMIN (HIỂN THỊ NÂNG CẤP & DOANH THU THỰC THU)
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
  transaction_type text,
  source_plan_code text,
  source_expires_at timestamptz,
  original_amount_vnd integer,
  discount_amount_vnd integer,
  proration_credit_vnd integer,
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
  plan_snapshot jsonb,
  proration_snapshot jsonb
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
    o.transaction_type,
    o.source_plan_code,
    o.source_expires_at,
    COALESCE(o.original_amount_vnd, o.amount_vnd) AS original_amount_vnd,
    COALESCE(o.discount_amount_vnd, 0) AS discount_amount_vnd,
    COALESCE(o.proration_credit_vnd, 0) AS proration_credit_vnd,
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
    o.plan_snapshot,
    o.proration_snapshot
  FROM public.payment_orders o
  JOIN public.subscription_plans p ON p.id = o.plan_id
  WHERE o.user_id = auth.uid()
  ORDER BY o.created_at DESC
  LIMIT LEAST(GREATEST(p_limit, 1), 100)
  OFFSET GREATEST(p_offset, 0);
$$;

REVOKE ALL ON FUNCTION public.get_my_payment_orders(integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_payment_orders(integer, integer) TO authenticated;

-- Cập nhật admin_list_payment_orders hỗ trợ lọc loại giao dịch (new / renewal / upgrade)
-- và trả đầy đủ thông tin khấu trừ BASIC, giảm ưu đãi, gói cũ -> gói mới
DROP FUNCTION IF EXISTS public.admin_list_payment_orders(text, text, integer, integer);
DROP FUNCTION IF EXISTS public.admin_list_payment_orders(text, text, integer, integer, text);
CREATE FUNCTION public.admin_list_payment_orders(
  p_search text DEFAULT NULL,
  p_status text DEFAULT NULL,
  p_limit integer DEFAULT 20,
  p_offset integer DEFAULT 0,
  p_transaction_type text DEFAULT 'all'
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
  transaction_type text,
  source_plan_code text,
  source_expires_at timestamptz,
  original_amount_vnd integer,
  discount_amount_vnd integer,
  proration_credit_vnd integer,
  amount_vnd integer,
  paid_amount_vnd integer,
  promotion_code text,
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
  proration_snapshot jsonb,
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
      o.transaction_type,
      o.source_plan_code,
      o.source_expires_at,
      COALESCE(o.original_amount_vnd, o.amount_vnd) AS original_amount_vnd,
      COALESCE(o.discount_amount_vnd, 0) AS discount_amount_vnd,
      COALESCE(o.proration_credit_vnd, 0) AS proration_credit_vnd,
      o.amount_vnd,
      o.paid_amount_vnd,
      o.promotion_code,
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
      o.created_at,
      o.proration_snapshot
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
        p_transaction_type IS NULL
        OR p_transaction_type = 'all'
        OR o.transaction_type = p_transaction_type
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

REVOKE ALL ON FUNCTION public.admin_list_payment_orders(text, text, integer, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_payment_orders(text, text, integer, integer, text) TO authenticated;

-- Cập nhật admin_get_business_overview bổ sung số liệu nâng cấp minh bạch (CHỈ cộng tiền thực thu vào doanh thu)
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
  v_active_temp_plus bigint := 0;
  v_active_temp_total bigint := 0;
  v_expired_subs bigint;
  v_expiring_soon bigint;
  v_pending_orders bigint;
  v_paid_orders bigint;
  v_upgrade_paid_orders bigint;
  v_upgrade_cash_vnd bigint;
  v_upgrade_proration_credit_vnd bigint;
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

  SELECT count(DISTINCT ov.user_id) INTO v_active_temp_total
  FROM public.subscription_entitlement_overrides ov
  WHERE ov.revoked_at IS NULL AND ov.starts_at <= v_now AND ov.expires_at > v_now;

  SELECT count(DISTINCT ov.user_id) INTO v_active_temp_plus
  FROM public.subscription_entitlement_overrides ov
  JOIN public.subscription_plans p ON p.id = ov.override_plan_id
  WHERE p.code = 'plus' AND ov.revoked_at IS NULL AND ov.starts_at <= v_now AND ov.expires_at > v_now;

  SELECT count(*) INTO v_expired_subs
  FROM public.user_subscriptions
  WHERE status = 'expired' OR (status IN ('active', 'grace_period') AND expires_at IS NOT NULL AND expires_at <= v_now);

  SELECT count(*) INTO v_expiring_soon
  FROM public.user_subscriptions s
  JOIN public.subscription_plans p ON p.id = s.plan_id
  WHERE p.code IN ('basic', 'plus')
    AND s.status IN ('active', 'grace_period')
    AND s.expires_at IS NOT NULL
    AND s.expires_at > v_now
    AND s.expires_at <= v_now + interval '7 days';

  SELECT count(*) INTO v_pending_orders FROM public.payment_orders WHERE status = 'pending';

  -- Doanh thu thực thu CHỈ tính `COALESCE(paid_amount_vnd, amount_vnd)` của đơn `paid`
  -- KHÔNG cộng proration_credit_vnd và KHÔNG tính gói miễn phí/dùng thử
  SELECT count(*), COALESCE(sum(COALESCE(paid_amount_vnd, amount_vnd)), 0)
    INTO v_paid_orders, v_verified_paid_vnd
  FROM public.payment_orders
  WHERE status = 'paid';

  SELECT
    count(*),
    COALESCE(sum(COALESCE(paid_amount_vnd, amount_vnd)), 0),
    COALESCE(sum(COALESCE(proration_credit_vnd, 0)), 0)
    INTO v_upgrade_paid_orders, v_upgrade_cash_vnd, v_upgrade_proration_credit_vnd
  FROM public.payment_orders
  WHERE status = 'paid' AND transaction_type = 'upgrade';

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
    'active_temporary_plus_overrides', v_active_temp_plus,
    'active_temporary_overrides_total', v_active_temp_total,
    'expired_subscriptions', v_expired_subs,
    'expiring_soon_subscriptions', v_expiring_soon,
    'pending_orders', v_pending_orders,
    'paid_orders', v_paid_orders,
    'upgrade_paid_orders', v_upgrade_paid_orders,
    'upgrade_cash_collected_vnd', v_upgrade_cash_vnd,
    'upgrade_proration_credit_vnd', v_upgrade_proration_credit_vnd,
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

-- ==============================================================================
-- ROLLBACK SCRIPT AN TOÀN (BẢO TOÀN 100% GIAO DỊCH & LỊCH SỬ SUBSCRIPTION)
-- ==============================================================================
-- Lưu ý: Không xóa dữ liệu `payment_orders` hoặc `user_subscriptions` đã phát sinh.
-- DROP INDEX IF EXISTS public.uq_payment_orders_one_pending_upgrade_per_user;
-- DROP TRIGGER IF EXISTS trg_v2_user_subscriptions_bump_version ON public.user_subscriptions;
-- DROP FUNCTION IF EXISTS public.fn_v2_bump_subscription_version();
-- DROP FUNCTION IF EXISTS public.get_my_upgrade_quote(text, text, text);
-- DROP FUNCTION IF EXISTS public.fn_v2_compute_upgrade_proration(uuid, text, text, text, uuid, timestamptz);
-- (Khôi phục lại `create_subscription_order`, `preview_promotion_for_checkout` từ Migration 13
--  và `rpc_activate_paid_subscription`, `get_my_payment_orders`, `admin_list_payment_orders` từ Migration 10.)
