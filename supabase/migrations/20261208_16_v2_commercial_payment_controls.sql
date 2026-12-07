-- ==============================================================================
-- EDUFLOW V2 – MIGRATION 16: HOÀN THIỆN KIỂM SOÁT THANH TOÁN THƯƠNG MẠI & ALLOWLIST
-- FILE: supabase/migrations/20261208_16_v2_commercial_payment_controls.sql
-- ==============================================================================
-- MỤC TIÊU:
-- 1. Thêm kiểm soát mở bán theo TỪNG CHU KỲ (`purchasable_cycles`) trên `subscription_plans`
--    nhưng giữ nguyên mặc định `is_purchasable = false`, `order_creation_enabled = false`,
--    bảng giá (`99k/199k/899k`, `199k/399k/1.899k`) và quota AI (`8/40`, `25/180`).
-- 2. Đồng bộ cưỡng chế cờ `system_settings.order_creation_enabled` + `is_purchasable` +
--    `purchasable_cycles` + `payment_test_allowlist` qua helper dùng chung duy nhất
--    `public.fn_v2_check_checkout_permission` (không lặp logic giữa báo giá và tạo đơn).
-- 3. Cho phép tài khoản nằm trong `payment_test_allowlist` còn hiệu lực thanh toán kiểm soát
--    ngay cả khi mở bán công khai (`is_purchasable`, `order_creation_enabled`, `PAYMENTS_ENABLED`)
--    đang đóng an toàn.
-- 4. Bổ sung RPC quản trị Allowlist & mở/tạm dừng từng gói/chu kỳ cho EduFlow Admin (`is_admin()`).
-- ==============================================================================

BEGIN;

-- 1. Mở rộng `subscription_plans` hỗ trợ bật/tạm dừng từng chu kỳ (mặc định đủ 3 chu kỳ, vẫn giữ is_purchasable = false)
ALTER TABLE public.subscription_plans
  ADD COLUMN IF NOT EXISTS purchasable_cycles text[] NOT NULL DEFAULT ARRAY['monthly', 'quarterly', 'yearly']::text[];

ALTER TABLE public.subscription_plans
  DROP CONSTRAINT IF EXISTS chk_subscription_plans_purchasable_cycles;
ALTER TABLE public.subscription_plans
  ADD CONSTRAINT chk_subscription_plans_purchasable_cycles
  CHECK (purchasable_cycles <@ ARRAY['monthly', 'quarterly', 'yearly']::text[]);

-- 2. Helper đọc cờ toàn cục `system_settings.order_creation_enabled` (fail-closed = false)
CREATE OR REPLACE FUNCTION public.fn_v2_is_order_creation_enabled()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_raw jsonb;
BEGIN
  SELECT value INTO v_raw
  FROM public.system_settings
  WHERE key = 'order_creation_enabled'
  LIMIT 1;

  IF v_raw IS NULL THEN
    RETURN false;
  END IF;

  RETURN COALESCE((v_raw #>> '{}')::boolean, false);
EXCEPTION WHEN OTHERS THEN
  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_v2_is_order_creation_enabled() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_v2_is_order_creation_enabled() TO service_role;

-- 3. Helper duy nhất kiểm tra quyền checkout (mở bán công khai vs allowlist có kiểm soát)
CREATE OR REPLACE FUNCTION public.fn_v2_check_checkout_permission(
  p_user_id uuid,
  p_plan_code text,
  p_billing_cycle text,
  p_is_purchasable boolean,
  p_purchasable_cycles text[],
  p_final_amount_vnd integer,
  p_now timestamptz DEFAULT timezone('utc'::text, now())
)
RETURNS TABLE (
  checkout_allowed boolean,
  used_allowlist boolean,
  block_code text,
  block_message text,
  order_creation_enabled boolean,
  cycle_purchasable boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := COALESCE(p_now, timezone('utc'::text, now()));
  v_order_creation_enabled boolean := public.fn_v2_is_order_creation_enabled();
  v_cycles text[] := COALESCE(p_purchasable_cycles, ARRAY['monthly', 'quarterly', 'yearly']::text[]);
  v_cycle_purchasable boolean := COALESCE(p_billing_cycle = ANY(v_cycles), false);
  v_allowlist public.payment_test_allowlist%ROWTYPE;
  v_allowlist_used integer := 0;
BEGIN
  order_creation_enabled := v_order_creation_enabled;
  cycle_purchasable := v_cycle_purchasable;
  checkout_allowed := false;
  used_allowlist := false;
  block_code := NULL;
  block_message := NULL;

  -- Nhánh 1: Mở bán thương mại công khai (phải bật CẢ order_creation_enabled + is_purchasable + chu kỳ cho phép)
  IF v_order_creation_enabled
     AND COALESCE(p_is_purchasable, false) = true
     AND v_cycle_purchasable
     AND COALESCE(p_final_amount_vnd, 0) >= 2000 THEN
    checkout_allowed := true;
    used_allowlist := false;
    RETURN NEXT;
    RETURN;
  END IF;

  -- Nhánh 2: Allowlist kiểm soát cho tài khoản chủ dự án / UAT (không phụ thuộc order_creation_enabled / is_purchasable)
  IF p_user_id IS NOT NULL THEN
    SELECT * INTO v_allowlist
    FROM public.payment_test_allowlist
    WHERE user_id = p_user_id
      AND valid_until > v_now
      AND p_plan_code = ANY(allowed_plan_codes)
      AND p_billing_cycle = ANY(allowed_billing_cycles)
      AND COALESCE(p_final_amount_vnd, 0) >= 2000
      AND COALESCE(p_final_amount_vnd, 0) <= max_amount_vnd
    LIMIT 1;

    IF FOUND THEN
      SELECT count(*)::integer INTO v_allowlist_used
      FROM public.payment_orders
      WHERE user_id = p_user_id
        AND created_at >= v_allowlist.created_at
        AND status IN ('pending', 'paid', 'mismatch_review');

      IF v_allowlist_used < v_allowlist.max_orders THEN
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

  -- Nhánh 3: Trả mã lý do khóa rõ ràng theo đúng trạng thái cấu hình
  IF NOT COALESCE(p_is_purchasable, false) THEN
    block_code := 'PLAN_NOT_PURCHASABLE';
    block_message := 'Gói dịch vụ chưa mở thanh toán thương mại.';
  ELSIF NOT v_order_creation_enabled THEN
    block_code := 'ORDER_CREATION_DISABLED';
    block_message := 'Hệ thống hiện đang tạm khóa tạo đơn thanh toán mới.';
  ELSIF NOT v_cycle_purchasable THEN
    block_code := 'CYCLE_NOT_PURCHASABLE';
    block_message := 'Chu kỳ thanh toán này hiện đang tạm ngưng mở bán.';
  ELSE
    block_code := 'PLAN_NOT_PURCHASABLE';
    block_message := 'Gói dịch vụ chưa mở thanh toán thương mại.';
  END IF;

  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_v2_check_checkout_permission(uuid, text, text, boolean, text[], integer, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_v2_check_checkout_permission(uuid, text, text, boolean, text[], integer, timestamptz) TO service_role;

-- 4. Cập nhật get_my_checkout_eligibility bổ sung `order_creation_enabled`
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
  v_order_creation_enabled boolean := public.fn_v2_is_order_creation_enabled();
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object(
      'authenticated', false,
      'is_allowlisted', false,
      'order_creation_enabled', v_order_creation_enabled,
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
      'order_creation_enabled', v_order_creation_enabled,
      'allowed_plan_codes', '[]'::jsonb,
      'allowed_billing_cycles', '[]'::jsonb,
      'max_amount_vnd', 0,
      'max_orders', 0,
      'used_orders', 0,
      'remaining_orders', 0,
      'valid_until', NULL
    );
  END IF;

  SELECT count(*)::integer INTO v_used
  FROM public.payment_orders
  WHERE user_id = v_uid
    AND created_at >= v_row.created_at
    AND status IN ('pending', 'paid', 'mismatch_review');

  RETURN jsonb_build_object(
    'authenticated', true,
    'is_allowlisted', (v_used < v_row.max_orders),
    'order_creation_enabled', v_order_creation_enabled,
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

-- 5. Cập nhật `fn_v2_compute_upgrade_proration` sử dụng helper `fn_v2_check_checkout_permission`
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
  v_perm record;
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

  IF NOT v_has_active_base THEN
    v_action_type := 'new';
    v_projected_start := v_now;
    v_projected_end := public.fn_v2_add_calendar_months_vn(v_projected_start, v_months);
  ELSIF v_target_plan.tier_level = v_curr_plan.tier_level THEN
    v_action_type := 'renewal';
    v_projected_start := GREATEST(COALESCE(v_curr_sub.expires_at, v_now), v_now);
    v_projected_end := public.fn_v2_add_calendar_months_vn(v_projected_start, v_months);
    v_remaining_seconds := GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(v_curr_sub.expires_at, v_now) - v_now)));
  ELSIF v_target_plan.tier_level < v_curr_plan.tier_level THEN
    IF v_curr_sub.source = 'payment' THEN
      v_action_type := 'blocked';
      v_eligible := false;
      v_block_code := 'DOWNGRADE_NOT_SUPPORTED';
      v_message := 'Bạn có thể đăng ký BASIC sau khi gói PLUS hết hạn.';
      v_remaining_seconds := GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(v_curr_sub.expires_at, v_now) - v_now)));
    ELSE
      v_action_type := 'new';
      v_projected_start := v_now;
      v_projected_end := public.fn_v2_add_calendar_months_vn(v_projected_start, v_months);
    END IF;
  ELSE
    v_action_type := 'upgrade';
    v_projected_start := v_now;
    v_projected_end := public.fn_v2_add_calendar_months_vn(v_projected_start, v_months);
    v_remaining_seconds := GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(v_curr_sub.expires_at, v_now) - v_now)));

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
        v_eligible := false;
        v_block_code := 'UNRECONCILED_PAYMENT_HISTORY';
        v_message := 'Không tìm thấy đủ lịch sử thanh toán của gói BASIC hiện tại để tính khấu trừ tự động. Vui lòng liên hệ hỗ trợ EduFlow để đối soát.';
      ELSE
        v_proration_credit_vnd := GREATEST(0, round(v_proration_credit_numeric)::integer);
      END IF;
    ELSE
      v_proration_credit_vnd := 0;
    END IF;
  END IF;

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

  v_raw_net_vnd := v_price_after_promo_vnd - v_proration_credit_vnd;

  IF v_eligible AND v_action_type = 'upgrade' THEN
    IF v_raw_net_vnd <= 0 THEN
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

  -- Kiểm tra quyền thanh toán hợp nhất (order_creation_enabled + is_purchasable + purchasable_cycles OR allowlist)
  SELECT * INTO v_perm
  FROM public.fn_v2_check_checkout_permission(
    p_user_id,
    v_target_plan.code,
    p_billing_cycle,
    v_target_plan.is_purchasable,
    v_target_plan.purchasable_cycles,
    v_final_amount_vnd,
    v_now
  );
  v_checkout_allowed := COALESCE(v_perm.checkout_allowed, false);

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
    'order_creation_enabled', COALESCE(v_perm.order_creation_enabled, false),
    'cycle_purchasable', COALESCE(v_perm.cycle_purchasable, false),
    'purchasable_cycles', to_jsonb(COALESCE(v_target_plan.purchasable_cycles, ARRAY['monthly', 'quarterly', 'yearly']::text[])),
    'used_allowlist', COALESCE(v_perm.used_allowlist, false),
    'checkout_block_code', v_perm.block_code,
    'checkout_block_message', v_perm.block_message,
    'checkout_allowed', (v_eligible AND v_checkout_allowed)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.fn_v2_compute_upgrade_proration(uuid, text, text, text, uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_v2_compute_upgrade_proration(uuid, text, text, text, uuid, timestamptz) TO service_role;

-- 6. Cập nhật `create_subscription_order` dùng đúng helper `fn_v2_check_checkout_permission`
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
  v_perm record;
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

  PERFORM pg_advisory_xact_lock(hashtextextended(v_user_id::text, 20260201));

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

      IF v_promo.max_total_redemptions IS NOT NULL AND v_total_used >= v_promo.max_total_redemptions THEN
        IF v_norm_promo_code IS NOT NULL OR p_promotion_id IS NOT NULL THEN
          RAISE EXCEPTION 'PROMO_LIMIT_REACHED: Chương trình ưu đãi vừa hết lượt sử dụng.' USING ERRCODE = '54000';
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

  IF NOT v_has_promo AND v_promo_discount > 0 THEN
    v_promo_discount := 0;
    v_price_after_promo := v_base_amount;
    v_final_amount := v_base_amount - v_proration_credit;
    IF v_final_amount < 2000 THEN
      RAISE EXCEPTION 'BELOW_PAYOS_MIN: Số tiền thanh toán tối thiểu qua cổng payOS là 2.000 VND.' USING ERRCODE = '22023';
    END IF;
  END IF;

  -- Kiểm tra quyền mở bán / tạo đơn cuối cùng (sau khi chốt giá cuối và giữ khóa FOR UPDATE)
  SELECT * INTO v_perm
  FROM public.fn_v2_check_checkout_permission(
    v_user_id,
    v_plan.code,
    p_billing_cycle,
    v_plan.is_purchasable,
    v_plan.purchasable_cycles,
    v_final_amount,
    v_now
  );

  IF NOT COALESCE(v_perm.checkout_allowed, false) THEN
    IF v_perm.block_code = 'TEST_ALLOWLIST_LIMIT_REACHED' THEN
      RAISE EXCEPTION 'TEST_ALLOWLIST_LIMIT_REACHED: %', COALESCE(v_perm.block_message, 'Đã đạt giới hạn số đơn kiểm thử được phê duyệt.') USING ERRCODE = '54000';
    ELSE
      RAISE EXCEPTION '%: %', COALESCE(v_perm.block_code, 'PLAN_NOT_PURCHASABLE'), COALESCE(v_perm.block_message, 'Gói dịch vụ chưa mở thanh toán thương mại.') USING ERRCODE = '42501';
    END IF;
  END IF;

  v_used_test_allowlist := COALESCE(v_perm.used_allowlist, false);

  SELECT count(*) INTO v_recent_pending
  FROM public.payment_orders
  WHERE user_id = v_user_id
    AND status = 'pending'
    AND created_at >= v_now - interval '60 minutes';

  IF v_recent_pending >= 5 THEN
    RAISE EXCEPTION 'RATE_LIMIT_EXCEEDED: Bạn đang có quá nhiều đơn chờ thanh toán. Vui lòng hoàn tất hoặc hủy đơn cũ.' USING ERRCODE = '54000';
  END IF;

  IF v_action_type = 'upgrade' THEN
    v_expires_at := v_now + interval '30 minutes';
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
    order_code, user_id, plan_id, billing_cycle, duration_months, transaction_type,
    source_subscription_id, source_subscription_version, source_plan_code, source_expires_at,
    original_amount_vnd, discount_amount_vnd, proration_credit_vnd, amount_vnd,
    currency, provider, status, expires_at, idempotency_key, request_payload_hash,
    promotion_id, promotion_code, promotion_snapshot, proration_snapshot, plan_snapshot, metadata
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

  IF v_has_promo THEN
    INSERT INTO public.promotion_redemptions (
      promotion_id, user_id, payment_order_id, status,
      original_amount_vnd, discount_amount_vnd, final_amount_vnd, reserved_until
    )
    VALUES (
      v_promo.id, v_user_id, v_created.id, 'reserved',
      v_base_amount, v_promo_discount, v_price_after_promo, v_expires_at
    );
  END IF;

  RETURN jsonb_build_object('idempotent_replay', false, 'order', to_jsonb(v_created));
END;
$$;

REVOKE ALL ON FUNCTION public.create_subscription_order(text, text, text, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_subscription_order(text, text, text, text, text, uuid) TO authenticated;

-- 7. Cập nhật `admin_update_subscription_plan` hỗ trợ cấu hình `p_purchasable_cycles` (tương thích ngược 13 tham số cũ)
DROP FUNCTION IF EXISTS public.admin_update_subscription_plan(uuid, text, text, jsonb, integer, integer, integer, integer, integer, boolean, boolean, integer, text);

CREATE OR REPLACE FUNCTION public.admin_update_subscription_plan(
  p_plan_id uuid,
  p_name text,
  p_short_description text,
  p_display_benefits jsonb,
  p_price_monthly_vnd integer,
  p_price_quarterly_vnd integer,
  p_price_yearly_vnd integer,
  p_ai_daily_limit integer,
  p_ai_monthly_limit integer,
  p_is_public boolean,
  p_is_purchasable boolean,
  p_display_order integer,
  p_change_reason text,
  p_purchasable_cycles text[] DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_before public.subscription_plans%ROWTYPE;
  v_after public.subscription_plans%ROWTYPE;
  v_next_ver integer;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF p_change_reason IS NULL OR char_length(trim(p_change_reason)) < 5 THEN
    RAISE EXCEPTION 'INVALID_REASON: Vui lòng nhập lý do thay đổi tối thiểu 5 ký tự.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_before FROM public.subscription_plans WHERE id = p_plan_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PLAN_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  IF COALESCE(p_price_monthly_vnd, 0) < 0 OR COALESCE(p_price_quarterly_vnd, 0) < 0 OR COALESCE(p_price_yearly_vnd, 0) < 0 THEN
    RAISE EXCEPTION 'INVALID_PRICE: Giá gói không được âm.' USING ERRCODE = '22023';
  END IF;
  IF v_before.code <> 'free' AND (p_price_monthly_vnd < 2000 OR p_price_quarterly_vnd < 2000 OR p_price_yearly_vnd < 2000) THEN
    RAISE EXCEPTION 'INVALID_PRICE: Gói trả phí cần mức giá tối thiểu 2.000 VND.' USING ERRCODE = '22023';
  END IF;
  IF COALESCE(p_ai_daily_limit, 0) < 0 OR COALESCE(p_ai_monthly_limit, 0) < 0 THEN
    RAISE EXCEPTION 'INVALID_QUOTA: Hạn mức AI không được âm.' USING ERRCODE = '22023';
  END IF;
  IF p_purchasable_cycles IS NOT NULL AND NOT (p_purchasable_cycles <@ ARRAY['monthly', 'quarterly', 'yearly']::text[]) THEN
    RAISE EXCEPTION 'INVALID_PURCHASABLE_CYCLES: Danh sách chu kỳ mở bán chỉ nhận monthly, quarterly, yearly.' USING ERRCODE = '22023';
  END IF;

  UPDATE public.subscription_plans
  SET name = trim(COALESCE(NULLIF(p_name, ''), name)),
      short_description = left(trim(COALESCE(p_short_description, '')), 300),
      display_benefits = COALESCE(p_display_benefits, '[]'::jsonb),
      price_monthly_vnd = CASE WHEN code = 'free' THEN 0 ELSE p_price_monthly_vnd END,
      price_quarterly_vnd = CASE WHEN code = 'free' THEN 0 ELSE p_price_quarterly_vnd END,
      price_yearly_vnd = CASE WHEN code = 'free' THEN 0 ELSE p_price_yearly_vnd END,
      ai_daily_limit = p_ai_daily_limit,
      ai_monthly_limit = p_ai_monthly_limit,
      is_public = COALESCE(p_is_public, is_public),
      is_purchasable = CASE WHEN code = 'free' THEN false ELSE COALESCE(p_is_purchasable, is_purchasable) END,
      purchasable_cycles = CASE WHEN code = 'free' THEN ARRAY[]::text[] ELSE COALESCE(p_purchasable_cycles, purchasable_cycles) END,
      display_order = COALESCE(p_display_order, display_order),
      updated_at = timezone('utc'::text, now())
  WHERE id = p_plan_id
  RETURNING * INTO v_after;

  SELECT COALESCE(max(version_number), 0) + 1 INTO v_next_ver
  FROM public.subscription_plan_versions
  WHERE plan_id = p_plan_id;

  INSERT INTO public.subscription_plan_versions (plan_id, version_number, snapshot, change_reason, changed_by)
  VALUES (p_plan_id, v_next_ver, to_jsonb(v_after), trim(p_change_reason), auth.uid());

  PERFORM public.fn_v2_log_admin_activity(
    'plans',
    'update_plan',
    'subscription_plan',
    p_plan_id::text,
    format('Cập nhật gói %s (v%s)', upper(v_after.code), v_next_ver),
    to_jsonb(v_before),
    to_jsonb(v_after),
    trim(p_change_reason)
  );

  RETURN jsonb_build_object('ok', true, 'version', v_next_ver, 'plan', to_jsonb(v_after));
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_subscription_plan(uuid, text, text, jsonb, integer, integer, integer, integer, integer, boolean, boolean, integer, text, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_subscription_plan(uuid, text, text, jsonb, integer, integer, integer, integer, integer, boolean, boolean, integer, text, text[]) TO authenticated;

-- 8. RPC quản trị `payment_test_allowlist` trên EduFlow Admin (`is_admin()` + Audit Log)
CREATE OR REPLACE FUNCTION public.admin_list_payment_allowlist()
RETURNS TABLE (
  user_id uuid,
  full_name text,
  email text,
  allowed_plan_codes text[],
  allowed_billing_cycles text[],
  max_amount_vnd integer,
  max_orders integer,
  used_orders integer,
  valid_until timestamptz,
  reason text,
  created_at timestamptz,
  is_currently_active boolean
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
    a.user_id,
    pr.full_name,
    au.email::text,
    a.allowed_plan_codes,
    a.allowed_billing_cycles,
    a.max_amount_vnd,
    a.max_orders,
    (
      SELECT count(*)::integer
      FROM public.payment_orders po
      WHERE po.user_id = a.user_id
        AND po.created_at >= a.created_at
        AND po.status IN ('pending', 'paid', 'mismatch_review')
    ) AS used_orders,
    a.valid_until,
    a.reason,
    a.created_at,
    (
      a.valid_until > v_now
      AND (
        SELECT count(*)::integer
        FROM public.payment_orders po
        WHERE po.user_id = a.user_id
          AND po.created_at >= a.created_at
          AND po.status IN ('pending', 'paid', 'mismatch_review')
      ) < a.max_orders
    ) AS is_currently_active
  FROM public.payment_test_allowlist a
  LEFT JOIN public.profiles pr ON pr.id = a.user_id
  LEFT JOIN auth.users au ON au.id = a.user_id
  ORDER BY a.valid_until DESC, a.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_payment_allowlist() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_payment_allowlist() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_upsert_payment_allowlist(
  p_user_id uuid,
  p_allowed_plan_codes text[],
  p_allowed_billing_cycles text[],
  p_max_amount_vnd integer,
  p_max_orders integer,
  p_valid_until timestamptz,
  p_reason text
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
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF p_user_id IS NULL OR NOT EXISTS (SELECT 1 FROM auth.users WHERE id = p_user_id) THEN
    RAISE EXCEPTION 'USER_NOT_FOUND: Không tìm thấy tài khoản người dùng.' USING ERRCODE = 'P0002';
  END IF;

  IF p_reason IS NULL OR char_length(trim(p_reason)) < 5 THEN
    RAISE EXCEPTION 'INVALID_REASON: Vui lòng nhập lý do cấp quyền allowlist tối thiểu 5 ký tự.' USING ERRCODE = '22023';
  END IF;

  IF COALESCE(cardinality(p_allowed_plan_codes), 0) = 0 OR NOT (p_allowed_plan_codes <@ ARRAY['basic', 'plus']::text[]) THEN
    RAISE EXCEPTION 'INVALID_PLANS: Gói allowlist chỉ gồm basic, plus.' USING ERRCODE = '22023';
  END IF;

  IF COALESCE(cardinality(p_allowed_billing_cycles), 0) = 0 OR NOT (p_allowed_billing_cycles <@ ARRAY['monthly', 'quarterly', 'yearly']::text[]) THEN
    RAISE EXCEPTION 'INVALID_CYCLES: Chu kỳ allowlist chỉ gồm monthly, quarterly, yearly.' USING ERRCODE = '22023';
  END IF;

  IF COALESCE(p_max_amount_vnd, 0) < 2000 OR COALESCE(p_max_orders, 0) < 1 OR COALESCE(p_max_orders, 0) > 100 THEN
    RAISE EXCEPTION 'INVALID_LIMITS: Hạn mức tối thiểu 2.000 VND và 1–100 đơn.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_before FROM public.payment_test_allowlist WHERE user_id = p_user_id FOR UPDATE;

  INSERT INTO public.payment_test_allowlist (
    user_id,
    allowed_plan_codes,
    allowed_billing_cycles,
    max_amount_vnd,
    max_orders,
    valid_until,
    reason,
    created_by,
    created_at
  )
  VALUES (
    p_user_id,
    p_allowed_plan_codes,
    p_allowed_billing_cycles,
    p_max_amount_vnd,
    p_max_orders,
    p_valid_until,
    trim(p_reason),
    auth.uid(),
    v_now
  )
  ON CONFLICT (user_id) DO UPDATE
  SET allowed_plan_codes = EXCLUDED.allowed_plan_codes,
      allowed_billing_cycles = EXCLUDED.allowed_billing_cycles,
      max_amount_vnd = EXCLUDED.max_amount_vnd,
      max_orders = EXCLUDED.max_orders,
      valid_until = EXCLUDED.valid_until,
      reason = EXCLUDED.reason,
      created_by = EXCLUDED.created_by,
      created_at = v_now
  RETURNING * INTO v_after;

  PERFORM public.fn_v2_log_admin_activity(
    'settings',
    'upsert_payment_allowlist',
    'payment_test_allowlist',
    p_user_id::text,
    format('Cập nhật allowlist thanh toán kiểm soát cho user %s', p_user_id),
    to_jsonb(v_before),
    to_jsonb(v_after),
    trim(p_reason)
  );

  RETURN jsonb_build_object('ok', true, 'allowlist', to_jsonb(v_after));
END;
$$;

REVOKE ALL ON FUNCTION public.admin_upsert_payment_allowlist(uuid, text[], text[], integer, integer, timestamptz, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_upsert_payment_allowlist(uuid, text[], text[], integer, integer, timestamptz, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_revoke_payment_allowlist(
  p_user_id uuid,
  p_reason text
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
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF p_reason IS NULL OR char_length(trim(p_reason)) < 5 THEN
    RAISE EXCEPTION 'INVALID_REASON: Vui lòng nhập lý do thu hồi tối thiểu 5 ký tự.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_before FROM public.payment_test_allowlist WHERE user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ALLOWLIST_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.payment_test_allowlist
  SET valid_until = v_now,
      reason = left(trim(v_before.reason) || ' [THU HỒI: ' || trim(p_reason) || ']', 500)
  WHERE user_id = p_user_id
  RETURNING * INTO v_after;

  PERFORM public.fn_v2_log_admin_activity(
    'settings',
    'revoke_payment_allowlist',
    'payment_test_allowlist',
    p_user_id::text,
    format('Thu hồi allowlist thanh toán của user %s', p_user_id),
    to_jsonb(v_before),
    to_jsonb(v_after),
    trim(p_reason)
  );

  RETURN jsonb_build_object('ok', true, 'allowlist', to_jsonb(v_after));
END;
$$;

REVOKE ALL ON FUNCTION public.admin_revoke_payment_allowlist(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_revoke_payment_allowlist(uuid, text) TO authenticated;

COMMIT;

-- ==============================================================================
-- SAFE ROLLBACK SCRIPT
-- ==============================================================================
-- BEGIN;
-- DROP FUNCTION IF EXISTS public.admin_revoke_payment_allowlist(uuid, text);
-- DROP FUNCTION IF EXISTS public.admin_upsert_payment_allowlist(uuid, text[], text[], integer, integer, timestamptz, text);
-- DROP FUNCTION IF EXISTS public.admin_list_payment_allowlist();
-- -- Khôi phục admin_update_subscription_plan 13 tham số từ Migration 13 và
-- -- fn_v2_compute_upgrade_proration, create_subscription_order từ Migration 14.
-- -- DROP FUNCTION IF EXISTS public.fn_v2_check_checkout_permission(uuid, text, text, boolean, text[], integer, timestamptz);
-- -- DROP FUNCTION IF EXISTS public.fn_v2_is_order_creation_enabled();
-- -- ALTER TABLE public.subscription_plans DROP CONSTRAINT IF EXISTS chk_subscription_plans_purchasable_cycles;
-- -- ALTER TABLE public.subscription_plans DROP COLUMN IF EXISTS purchasable_cycles;
-- COMMIT;
