-- ==============================================================================
-- EDUFLOW V2 – ADMIN BUSINESS UPGRADE – PROPOSED MIGRATION 13
-- FILE: supabase/migrations/proposed/20261129_13_v2_admin_business_promotions_and_cms.sql
-- ==============================================================================
-- TRẠNG THÁI: PROPOSED – KHÔNG TỰ CHẠY TRÊN PRODUCTION KHI CHƯA ĐƯỢC CHỦ DỰ ÁN DUYỆT.
-- PHỤ THUỘC: Migration 01 -> 11 (và tương thích độc lập với Proposed Migration 12).
-- NGUYÊN TẮC AN TOÀN:
--   - Additive-only: KHÔNG xóa bảng `question_bank`, KHÔNG sửa dữ liệu học liệu/đề thi,
--     KHÔNG thay đổi giá bán hiện hành (`BASIC 99k/199k/899k`, `PLUS 199k/399k/1.899k`),
--     KHÔNG thay đổi hạn mức AI thương mại (`8/40`, `25/180`), KHÔNG bật `is_purchasable = true`,
--     KHÔNG tự kích hoạt chương trình ưu đãi mẫu trong Production.
--   - Mọi bảng mới đều bật RLS, REVOKE mặc định, kiểm tra `public.is_admin()` ở backend.
--   - KHÔNG lưu API key, service_role key, JWT hay mật khẩu trong `system_settings`.
--   - Có sẵn khối ROLLBACK SCRIPT an toàn ở cuối file.
-- ==============================================================================

BEGIN;

-- ==============================================================================
-- 1. MỞ RỘNG QUẢN LÝ GÓI DỊCH VỤ & PHIÊN BẢN BẢNG GIÁ (KHÔNG ĐỔI GIÁ HIỆN HÀNH)
-- ==============================================================================
ALTER TABLE public.subscription_plans
  ADD COLUMN IF NOT EXISTS short_description text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS display_benefits jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS display_order integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now());

-- Thiết lập display_order mặc định an toàn nếu đang bằng 0 (không đổi giá/quota)
UPDATE public.subscription_plans
SET display_order = CASE code
  WHEN 'free' THEN 1
  WHEN 'basic' THEN 2
  WHEN 'plus' THEN 3
  ELSE display_order
END
WHERE display_order = 0;

CREATE TABLE IF NOT EXISTS public.subscription_plan_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id uuid NOT NULL REFERENCES public.subscription_plans(id) ON DELETE CASCADE,
  version_number integer NOT NULL,
  snapshot jsonb NOT NULL,
  change_reason text NOT NULL,
  changed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),

  CONSTRAINT uq_sub_plan_versions_plan_ver UNIQUE (plan_id, version_number),
  CONSTRAINT chk_sub_plan_versions_reason CHECK (char_length(trim(change_reason)) >= 5)
);

CREATE INDEX IF NOT EXISTS idx_sub_plan_versions_plan_created
  ON public.subscription_plan_versions (plan_id, created_at DESC);

ALTER TABLE public.subscription_plan_versions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.subscription_plan_versions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.subscription_plan_versions TO authenticated;

DROP POLICY IF EXISTS "v2_sub_plan_versions_admin_select" ON public.subscription_plan_versions;
CREATE POLICY "v2_sub_plan_versions_admin_select"
  ON public.subscription_plan_versions
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

-- ==============================================================================
-- 2. NHẬT KÝ HOẠT ĐỘNG QUẢN TRỊ TẬP TRUNG (ADMIN ACTIVITY AUDIT LOG)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.admin_activity_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  module text NOT NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text DEFAULT NULL,
  summary text NOT NULL,
  before_state jsonb DEFAULT NULL,
  after_state jsonb DEFAULT NULL,
  reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),

  CONSTRAINT chk_admin_activity_module CHECK (
    module IN ('plans', 'promotions', 'announcements', 'faq', 'settings', 'subscriptions', 'orders', 'feedback')
  )
);

CREATE INDEX IF NOT EXISTS idx_admin_activity_logs_created
  ON public.admin_activity_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_activity_logs_module_created
  ON public.admin_activity_logs (module, created_at DESC);

ALTER TABLE public.admin_activity_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.admin_activity_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.admin_activity_logs TO authenticated;

DROP POLICY IF EXISTS "v2_admin_activity_logs_admin_select" ON public.admin_activity_logs;
CREATE POLICY "v2_admin_activity_logs_admin_select"
  ON public.admin_activity_logs
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

-- Helper nội bộ ghi nhật ký hoạt động quản trị
CREATE OR REPLACE FUNCTION public.fn_v2_log_admin_activity(
  p_module text,
  p_action text,
  p_entity_type text,
  p_entity_id text,
  p_summary text,
  p_before jsonb DEFAULT NULL,
  p_after jsonb DEFAULT NULL,
  p_reason text DEFAULT ''
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.admin_activity_logs (
    actor_user_id, module, action, entity_type, entity_id,
    summary, before_state, after_state, reason
  )
  VALUES (
    auth.uid(), p_module, p_action, p_entity_type, p_entity_id,
    left(trim(COALESCE(p_summary, '')), 500), p_before, p_after,
    left(trim(COALESCE(p_reason, '')), 500)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.fn_v2_log_admin_activity(text, text, text, text, text, jsonb, jsonb, text) FROM PUBLIC, anon, authenticated;

-- ==============================================================================
-- 3. PHÂN HỆ CHƯƠNG TRÌNH ƯU ĐÃI (PROMOTIONS & ATOMIC RESERVATIONS)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.promotions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  code text DEFAULT NULL,
  application_mode text NOT NULL DEFAULT 'code',
  applicable_plan_codes text[] NOT NULL DEFAULT ARRAY['basic', 'plus']::text[],
  applicable_billing_cycles text[] NOT NULL DEFAULT ARRAY['monthly', 'quarterly', 'yearly']::text[],
  discount_type text NOT NULL,
  discount_value integer NOT NULL,
  max_discount_vnd integer DEFAULT NULL,
  target_audience text NOT NULL DEFAULT 'all_eligible',
  target_user_ids uuid[] NOT NULL DEFAULT ARRAY[]::uuid[],
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  max_total_redemptions integer DEFAULT NULL,
  max_per_user integer NOT NULL DEFAULT 1,
  allow_stacking boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'draft',
  description text NOT NULL DEFAULT '',
  terms_text text NOT NULL DEFAULT '',
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),

  CONSTRAINT chk_promotions_name CHECK (char_length(trim(name)) >= 3 AND char_length(name) <= 140),
  CONSTRAINT chk_promotions_mode CHECK (application_mode IN ('auto', 'code')),
  CONSTRAINT chk_promotions_code_mode CHECK (
    (application_mode = 'auto' AND code IS NULL)
    OR (application_mode = 'code' AND code IS NOT NULL AND code ~ '^[A-Z0-9_-]{3,32}$')
  ),
  CONSTRAINT chk_promotions_plans CHECK (
    cardinality(applicable_plan_codes) >= 1
    AND applicable_plan_codes <@ ARRAY['basic', 'plus']::text[]
  ),
  CONSTRAINT chk_promotions_cycles CHECK (
    cardinality(applicable_billing_cycles) >= 1
    AND applicable_billing_cycles <@ ARRAY['monthly', 'quarterly', 'yearly']::text[]
  ),
  CONSTRAINT chk_promotions_discount_type CHECK (
    discount_type IN ('percentage', 'fixed_amount', 'fixed_price')
  ),
  CONSTRAINT chk_promotions_discount_value CHECK (
    (discount_type = 'percentage' AND discount_value >= 1 AND discount_value <= 95)
    OR (discount_type = 'fixed_amount' AND discount_value >= 1000)
    OR (discount_type = 'fixed_price' AND discount_value >= 2000)
  ),
  CONSTRAINT chk_promotions_max_discount CHECK (max_discount_vnd IS NULL OR max_discount_vnd >= 1000),
  CONSTRAINT chk_promotions_audience CHECK (
    target_audience IN ('all_eligible', 'new_customers', 'same_plan_renewal', 'specific_users')
  ),
  CONSTRAINT chk_promotions_dates CHECK (ends_at > starts_at),
  CONSTRAINT chk_promotions_max_total CHECK (max_total_redemptions IS NULL OR max_total_redemptions >= 1),
  CONSTRAINT chk_promotions_max_per_user CHECK (max_per_user >= 1 AND max_per_user <= 50),
  CONSTRAINT chk_promotions_status CHECK (
    status IN ('draft', 'scheduled', 'active', 'paused', 'ended')
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_promotions_code_upper
  ON public.promotions (upper(code))
  WHERE code IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_promotions_status_window
  ON public.promotions (status, starts_at, ends_at);

ALTER TABLE public.promotions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.promotions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.promotions TO authenticated;

-- Chỉ Admin đọc trực tiếp bảng promotions (để không lộ target_user_ids của specific_users).
-- Giáo viên đọc ưu đãi công khai qua RPC `get_public_active_promotions` và `preview_promotion_for_checkout`.
DROP POLICY IF EXISTS "v2_promotions_admin_select" ON public.promotions;
CREATE POLICY "v2_promotions_admin_select"
  ON public.promotions
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

-- Bảng giữ lượt & ghi nhận sử dụng ưu đãi (chống vượt giới hạn khi mua đồng thời)
CREATE TABLE IF NOT EXISTS public.promotion_redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  promotion_id uuid NOT NULL REFERENCES public.promotions(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  payment_order_id uuid NOT NULL REFERENCES public.payment_orders(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'reserved',
  original_amount_vnd integer NOT NULL,
  discount_amount_vnd integer NOT NULL,
  final_amount_vnd integer NOT NULL,
  reserved_until timestamptz NOT NULL,
  confirmed_at timestamptz DEFAULT NULL,
  released_at timestamptz DEFAULT NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),

  CONSTRAINT uq_promo_redemptions_order UNIQUE (payment_order_id),
  CONSTRAINT chk_promo_redemptions_status CHECK (status IN ('reserved', 'confirmed', 'released', 'expired')),
  CONSTRAINT chk_promo_redemptions_amounts CHECK (
    original_amount_vnd > 0
    AND discount_amount_vnd >= 0
    AND discount_amount_vnd < original_amount_vnd
    AND final_amount_vnd >= 2000
    AND final_amount_vnd = original_amount_vnd - discount_amount_vnd
  )
);

CREATE INDEX IF NOT EXISTS idx_promo_redemptions_promo_status
  ON public.promotion_redemptions (promotion_id, status, reserved_until);

CREATE INDEX IF NOT EXISTS idx_promo_redemptions_user_promo
  ON public.promotion_redemptions (user_id, promotion_id, status);

ALTER TABLE public.promotion_redemptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.promotion_redemptions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.promotion_redemptions TO authenticated;

DROP POLICY IF EXISTS "v2_promo_redemptions_select_own_or_admin" ON public.promotion_redemptions;
CREATE POLICY "v2_promo_redemptions_select_own_or_admin"
  ON public.promotion_redemptions
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id OR public.is_admin());

-- Mở rộng additive snapshot ưu đãi trên public.payment_orders
ALTER TABLE public.payment_orders
  ADD COLUMN IF NOT EXISTS original_amount_vnd integer DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS discount_amount_vnd integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS promotion_id uuid DEFAULT NULL REFERENCES public.promotions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS promotion_code text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS promotion_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_payment_orders_promotion_id
  ON public.payment_orders (promotion_id)
  WHERE promotion_id IS NOT NULL;

-- Trigger đồng bộ trạng thái promotion_redemptions khi payment_orders đổi trạng thái
-- (hoạt động tự động cho webhook payOS, payment-status sync, cancel_my_pending_order & hết hạn)
CREATE OR REPLACE FUNCTION public.fn_v2_sync_promo_redemption_on_order_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := timezone('utc'::text, now());
BEGIN
  IF NEW.status = OLD.status THEN
    RETURN NEW;
  END IF;

  IF NEW.status = 'paid' THEN
    UPDATE public.promotion_redemptions
    SET status = 'confirmed',
        confirmed_at = COALESCE(confirmed_at, v_now)
    WHERE payment_order_id = NEW.id
      AND status IN ('reserved', 'expired');
  ELSIF NEW.status = 'cancelled' THEN
    UPDATE public.promotion_redemptions
    SET status = 'released',
        released_at = COALESCE(released_at, v_now)
    WHERE payment_order_id = NEW.id
      AND status = 'reserved';
  ELSIF NEW.status = 'expired' THEN
    UPDATE public.promotion_redemptions
    SET status = 'expired',
        released_at = COALESCE(released_at, v_now)
    WHERE payment_order_id = NEW.id
      AND status = 'reserved';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_v2_sync_promo_redemption_order_status ON public.payment_orders;
CREATE TRIGGER trg_v2_sync_promo_redemption_order_status
  AFTER UPDATE OF status ON public.payment_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_v2_sync_promo_redemption_on_order_status();

-- ==============================================================================
-- 4. HÀM TÍNH GIÁ ƯU ĐÃI CHUẨN VND NGUYÊN & GIẢI PHÓNG LƯỢT GIỮ HẾT HẠN
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.fn_v2_calculate_promo_price(
  p_original_amount_vnd integer,
  p_discount_type text,
  p_discount_value integer,
  p_max_discount_vnd integer DEFAULT NULL
)
RETURNS TABLE (
  valid boolean,
  error_code text,
  original_amount_vnd integer,
  discount_amount_vnd integer,
  final_amount_vnd integer
)
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_discount integer := 0;
  v_final integer := p_original_amount_vnd;
BEGIN
  IF p_original_amount_vnd IS NULL OR p_original_amount_vnd < 2000 THEN
    RETURN QUERY SELECT false, 'INVALID_ORIGINAL_PRICE'::text, COALESCE(p_original_amount_vnd, 0), 0, COALESCE(p_original_amount_vnd, 0);
    RETURN;
  END IF;

  IF p_discount_type = 'percentage' THEN
    IF p_discount_value < 1 OR p_discount_value > 95 THEN
      RETURN QUERY SELECT false, 'INVALID_DISCOUNT_VALUE'::text, p_original_amount_vnd, 0, p_original_amount_vnd;
      RETURN;
    END IF;
    v_discount := round((p_original_amount_vnd::numeric * p_discount_value::numeric) / 100.0)::integer;
    IF p_max_discount_vnd IS NOT NULL AND p_max_discount_vnd > 0 THEN
      v_discount := LEAST(v_discount, p_max_discount_vnd);
    END IF;
    v_final := p_original_amount_vnd - v_discount;
  ELSIF p_discount_type = 'fixed_amount' THEN
    IF p_discount_value < 1000 THEN
      RETURN QUERY SELECT false, 'INVALID_DISCOUNT_VALUE'::text, p_original_amount_vnd, 0, p_original_amount_vnd;
      RETURN;
    END IF;
    v_discount := p_discount_value;
    IF p_max_discount_vnd IS NOT NULL AND p_max_discount_vnd > 0 THEN
      v_discount := LEAST(v_discount, p_max_discount_vnd);
    END IF;
    v_final := p_original_amount_vnd - v_discount;
  ELSIF p_discount_type = 'fixed_price' THEN
    IF p_discount_value < 2000 OR p_discount_value >= p_original_amount_vnd THEN
      RETURN QUERY SELECT false, 'PROMO_PRICE_NOT_LOWER'::text, p_original_amount_vnd, 0, p_original_amount_vnd;
      RETURN;
    END IF;
    v_final := p_discount_value;
    v_discount := p_original_amount_vnd - v_final;
  ELSE
    RETURN QUERY SELECT false, 'INVALID_DISCOUNT_TYPE'::text, p_original_amount_vnd, 0, p_original_amount_vnd;
    RETURN;
  END IF;

  -- Ràng buộc tuyệt đối: không giá âm, không đơn payOS 0đ (tối thiểu 2.000 VND)
  IF v_discount <= 0 OR v_final < 2000 OR v_final >= p_original_amount_vnd THEN
    RETURN QUERY SELECT false, 'PROMO_INVALID_FINAL_PRICE'::text, p_original_amount_vnd, 0, p_original_amount_vnd;
    RETURN;
  END IF;

  RETURN QUERY SELECT true, NULL::text, p_original_amount_vnd, v_discount, v_final;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_v2_calculate_promo_price(integer, text, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_v2_calculate_promo_price(integer, text, integer, integer) TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.rpc_release_expired_promo_reservations()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := timezone('utc'::text, now());
  v_released integer := 0;
BEGIN
  -- Đóng các đơn pending đã quá hạn để trigger giải phóng lượt giữ ưu đãi
  UPDATE public.payment_orders
  SET status = 'expired'
  WHERE status = 'pending'
    AND expires_at <= v_now;

  -- Giải phóng trực tiếp bất kỳ reservation nào đã quá hạn nhưng chưa cập nhật
  UPDATE public.promotion_redemptions
  SET status = 'expired',
      released_at = COALESCE(released_at, v_now)
  WHERE status = 'reserved'
    AND reserved_until <= v_now;

  GET DIAGNOSTICS v_released = ROW_COUNT;
  RETURN v_released;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_release_expired_promo_reservations() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_release_expired_promo_reservations() TO service_role;

-- ==============================================================================
-- 5. RPC GIÁO VIÊN / CÔNG KHAI: XEM ƯU ĐÃI & XEM TRƯỚC GIÁ CHECKOUT PHÍA SERVER
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.get_public_active_promotions()
RETURNS TABLE (
  id uuid,
  name text,
  code text,
  application_mode text,
  applicable_plan_codes text[],
  applicable_billing_cycles text[],
  discount_type text,
  discount_value integer,
  max_discount_vnd integer,
  target_audience text,
  starts_at timestamptz,
  ends_at timestamptz,
  max_total_redemptions integer,
  active_redemptions integer,
  description text,
  terms_text text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := timezone('utc'::text, now());
  v_uid uuid := auth.uid();
BEGIN
  RETURN QUERY
  SELECT
    p.id,
    p.name,
    p.code,
    p.application_mode,
    p.applicable_plan_codes,
    p.applicable_billing_cycles,
    p.discount_type,
    p.discount_value,
    p.max_discount_vnd,
    p.target_audience,
    p.starts_at,
    p.ends_at,
    p.max_total_redemptions,
    COALESCE((
      SELECT count(*)::integer
      FROM public.promotion_redemptions pr
      WHERE pr.promotion_id = p.id
        AND (pr.status = 'confirmed' OR (pr.status = 'reserved' AND pr.reserved_until > v_now))
    ), 0) AS active_redemptions,
    p.description,
    p.terms_text
  FROM public.promotions p
  WHERE p.status IN ('active', 'scheduled')
    AND p.starts_at <= v_now
    AND p.ends_at > v_now
    AND (
      p.target_audience <> 'specific_users'
      OR (v_uid IS NOT NULL AND v_uid = ANY(p.target_user_ids))
    )
    AND (
      p.max_total_redemptions IS NULL
      OR COALESCE((
        SELECT count(*)::integer
        FROM public.promotion_redemptions pr2
        WHERE pr2.promotion_id = p.id
          AND (pr2.status = 'confirmed' OR (pr2.status = 'reserved' AND pr2.reserved_until > v_now))
      ), 0) < p.max_total_redemptions
    )
  ORDER BY p.application_mode ASC, p.ends_at ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_active_promotions() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_active_promotions() TO anon, authenticated;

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
  END IF;

  -- Tìm chương trình theo mã nhập hoặc tự động áp dụng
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
        OR (p.target_audience = 'new_customers' AND (v_uid IS NULL OR NOT v_has_paid_before))
        OR (p.target_audience = 'same_plan_renewal' AND v_uid IS NOT NULL AND v_has_same_active_sub)
        OR (p.target_audience = 'specific_users' AND v_uid IS NOT NULL AND v_uid = ANY(p.target_user_ids))
      )
    ORDER BY p.starts_at ASC, p.created_at ASC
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

  -- Thẩm định trạng thái & khung giờ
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

  -- Thẩm định đối tượng
  IF v_promo.target_audience = 'new_customers' AND v_uid IS NOT NULL AND v_has_paid_before THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'PROMO_AUDIENCE_INELIGIBLE', 'message', 'Ưu đãi chỉ dành cho khách hàng đăng ký lần đầu.', 'original_amount_vnd', v_base_amount, 'final_amount_vnd', v_base_amount);
  END IF;
  IF v_promo.target_audience = 'same_plan_renewal' AND (v_uid IS NULL OR NOT v_has_same_active_sub) THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'PROMO_AUDIENCE_INELIGIBLE', 'message', 'Ưu đãi chỉ dành cho tài khoản đang gia hạn cùng gói.', 'original_amount_vnd', v_base_amount, 'final_amount_vnd', v_base_amount);
  END IF;
  IF v_promo.target_audience = 'specific_users' AND (v_uid IS NULL OR NOT (v_uid = ANY(v_promo.target_user_ids))) THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'PROMO_AUDIENCE_INELIGIBLE', 'message', 'Tài khoản không thuộc đối tượng áp dụng ưu đãi này.', 'original_amount_vnd', v_base_amount, 'final_amount_vnd', v_base_amount);
  END IF;

  -- Thẩm định giới hạn lượt (tính cả confirmed + reserved còn hạn)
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

REVOKE ALL ON FUNCTION public.preview_promotion_for_checkout(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.preview_promotion_for_checkout(text, text, text) TO anon, authenticated;

-- ==============================================================================
-- 6. NÂNG CẤP create_subscription_order HỖ TRỢ ƯU ĐÃI & GIỮ LƯỢT NGUYÊN TỬ
--    Tương thích ngược 100% với 4 tham số cũ; khóa dòng promotions bằng FOR UPDATE
-- ==============================================================================
DROP FUNCTION IF EXISTS public.create_subscription_order(text, text, text, text);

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
  v_curr_sub public.user_subscriptions%ROWTYPE;
  v_curr_plan public.subscription_plans%ROWTYPE;
  v_base_amount integer;
  v_discount_amount integer := 0;
  v_final_amount integer;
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
  v_norm_promo_code text := NULLIF(upper(trim(COALESCE(p_promotion_code, ''))), '');
  v_promo public.promotions%ROWTYPE;
  v_has_promo boolean := false;
  v_calc record;
  v_total_used integer := 0;
  v_user_used integer := 0;
  v_has_paid_before boolean := false;
  v_has_same_active_sub boolean := false;
  v_expires_at timestamptz := v_now + interval '24 hours';
  v_promo_snapshot jsonb := '{}'::jsonb;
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
    v_base_amount := v_plan.price_monthly_vnd;
    v_months := 1;
  ELSIF p_billing_cycle = 'quarterly' THEN
    v_base_amount := v_plan.price_quarterly_vnd;
    v_months := 3;
  ELSE
    v_base_amount := v_plan.price_yearly_vnd;
    v_months := 12;
  END IF;

  IF v_base_amount IS NULL OR v_base_amount < 2000 THEN
    RAISE EXCEPTION 'PLAN_PRICE_UNAVAILABLE: Chu kỳ đã chọn chưa có giá hợp lệ.' USING ERRCODE = '22023';
  END IF;

  v_final_amount := v_base_amount;

  -- Kiểm tra gói hiện hành để khóa nâng cấp giữa kỳ / hạ gói chưa phê duyệt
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
        v_has_same_active_sub := true;
      END IF;
    END IF;
  END IF;

  -- Idempotency check TRƯỚC khi giữ lượt ưu đãi mới
  v_payload_hash := md5(
    p_plan_code || '|' || p_billing_cycle || '|' || v_effective_request_type || '|' ||
    COALESCE(v_norm_promo_code, '') || '|' || COALESCE(p_promotion_id::text, '')
  );

  SELECT * INTO v_existing
  FROM public.payment_orders
  WHERE user_id = v_user_id AND idempotency_key = trim(p_idempotency_key)
  LIMIT 1;

  IF FOUND THEN
    IF v_existing.request_payload_hash IS DISTINCT FROM v_payload_hash THEN
      RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT: Khóa giao dịch đã dùng cho một lựa chọn gói hoặc ưu đãi khác.' USING ERRCODE = '23505';
    END IF;
    RETURN jsonb_build_object('idempotent_replay', true, 'order', to_jsonb(v_existing));
  END IF;

  -- Giải phóng các reservation ưu đãi đã hết hạn trước khi kiểm tra lượt
  UPDATE public.promotion_redemptions
  SET status = 'expired',
      released_at = COALESCE(released_at, v_now)
  WHERE status = 'reserved'
    AND reserved_until <= v_now;

  -- Xác minh và khóa dòng ưu đãi nếu có mã nhập, promotion_id, hoặc ưu đãi tự động hợp lệ
  SELECT EXISTS(
    SELECT 1 FROM public.payment_orders WHERE user_id = v_user_id AND status = 'paid'
  ) INTO v_has_paid_before;

  IF v_norm_promo_code IS NOT NULL THEN
    SELECT * INTO v_promo
    FROM public.promotions
    WHERE upper(code) = v_norm_promo_code
    FOR UPDATE
    LIMIT 1;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'PROMO_NOT_FOUND: Mã ưu đãi không tồn tại.' USING ERRCODE = '22023';
    END IF;
    v_has_promo := true;
  ELSIF p_promotion_id IS NOT NULL THEN
    SELECT * INTO v_promo
    FROM public.promotions
    WHERE id = p_promotion_id
    FOR UPDATE
    LIMIT 1;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'PROMO_NOT_FOUND: Chương trình ưu đãi không tồn tại.' USING ERRCODE = '22023';
    END IF;
    v_has_promo := true;
  ELSE
    -- Tự động áp dụng ưu đãi auto hợp lệ (không cộng dồn)
    SELECT * INTO v_promo
    FROM public.promotions p
    WHERE p.application_mode = 'auto'
      AND p.status IN ('active', 'scheduled')
      AND p.starts_at <= v_now
      AND p.ends_at > v_now
      AND p_plan_code = ANY(p.applicable_plan_codes)
      AND p_billing_cycle = ANY(p.applicable_billing_cycles)
      AND (
        p.target_audience = 'all_eligible'
        OR (p.target_audience = 'new_customers' AND NOT v_has_paid_before)
        OR (p.target_audience = 'same_plan_renewal' AND v_has_same_active_sub)
        OR (p.target_audience = 'specific_users' AND v_user_id = ANY(p.target_user_ids))
      )
    ORDER BY p.starts_at ASC, p.created_at ASC
    FOR UPDATE
    LIMIT 1;

    IF FOUND THEN
      v_has_promo := true;
    END IF;
  END IF;

  IF v_has_promo THEN
    IF v_promo.status IN ('draft', 'paused', 'ended') THEN
      RAISE EXCEPTION 'PROMO_NOT_ACTIVE: Chương trình ưu đãi không còn hiệu lực.' USING ERRCODE = '22023';
    END IF;
    IF v_promo.starts_at > v_now THEN
      RAISE EXCEPTION 'PROMO_NOT_STARTED: Chương trình ưu đãi chưa đến thời gian bắt đầu.' USING ERRCODE = '22023';
    END IF;
    IF v_promo.ends_at <= v_now THEN
      RAISE EXCEPTION 'PROMO_EXPIRED: Chương trình ưu đãi đã hết hạn.' USING ERRCODE = '22023';
    END IF;
    IF NOT (p_plan_code = ANY(v_promo.applicable_plan_codes)) THEN
      RAISE EXCEPTION 'PROMO_PLAN_MISMATCH: Ưu đãi không áp dụng cho gói dịch vụ đã chọn.' USING ERRCODE = '22023';
    END IF;
    IF NOT (p_billing_cycle = ANY(v_promo.applicable_billing_cycles)) THEN
      RAISE EXCEPTION 'PROMO_CYCLE_MISMATCH: Ưu đãi không áp dụng cho chu kỳ thanh toán đã chọn.' USING ERRCODE = '22023';
    END IF;
    IF v_promo.target_audience = 'new_customers' AND v_has_paid_before THEN
      RAISE EXCEPTION 'PROMO_AUDIENCE_INELIGIBLE: Ưu đãi chỉ dành cho khách hàng mới.' USING ERRCODE = '42501';
    END IF;
    IF v_promo.target_audience = 'same_plan_renewal' AND NOT v_has_same_active_sub THEN
      RAISE EXCEPTION 'PROMO_AUDIENCE_INELIGIBLE: Ưu đãi chỉ dành cho gia hạn cùng gói.' USING ERRCODE = '42501';
    END IF;
    IF v_promo.target_audience = 'specific_users' AND NOT (v_user_id = ANY(v_promo.target_user_ids)) THEN
      RAISE EXCEPTION 'PROMO_AUDIENCE_INELIGIBLE: Tài khoản không thuộc danh sách áp dụng ưu đãi.' USING ERRCODE = '42501';
    END IF;

    -- Đếm lượt sử dụng trong khóa FOR UPDATE của chương trình -> chống vượt trần khi mua đồng thời!
    SELECT count(*)::integer INTO v_total_used
    FROM public.promotion_redemptions
    WHERE promotion_id = v_promo.id
      AND (status = 'confirmed' OR (status = 'reserved' AND reserved_until > v_now));

    IF v_promo.max_total_redemptions IS NOT NULL AND v_total_used >= v_promo.max_total_redemptions THEN
      IF v_norm_promo_code IS NOT NULL OR p_promotion_id IS NOT NULL THEN
        RAISE EXCEPTION 'PROMO_LIMIT_REACHED: Chương trình ưu đãi đã hết lượt sử dụng.' USING ERRCODE = '54000';
      ELSE
        -- Ưu đãi auto đã hết lượt -> bỏ qua, tạo đơn giá gốc bình thường
        v_has_promo := false;
      END IF;
    END IF;
  END IF;

  IF v_has_promo THEN
    SELECT count(*)::integer INTO v_user_used
    FROM public.promotion_redemptions
    WHERE promotion_id = v_promo.id
      AND user_id = v_user_id
      AND (status = 'confirmed' OR (status = 'reserved' AND reserved_until > v_now));

    IF v_user_used >= v_promo.max_per_user THEN
      IF v_norm_promo_code IS NOT NULL OR p_promotion_id IS NOT NULL THEN
        RAISE EXCEPTION 'PROMO_USER_LIMIT_REACHED: Bạn đã dùng hết lượt ưu đãi cho chương trình này.' USING ERRCODE = '54000';
      ELSE
        v_has_promo := false;
      END IF;
    END IF;
  END IF;

  IF v_has_promo THEN
    SELECT * INTO v_calc
    FROM public.fn_v2_calculate_promo_price(
      v_base_amount, v_promo.discount_type, v_promo.discount_value, v_promo.max_discount_vnd
    );
    IF NOT v_calc.valid THEN
      RAISE EXCEPTION 'PROMO_INVALID_FINAL_PRICE: Giá sau ưu đãi không hợp lệ (tối thiểu 2.000 VND).' USING ERRCODE = '22023';
    END IF;
    v_discount_amount := v_calc.discount_amount_vnd;
    v_final_amount := v_calc.final_amount_vnd;
    v_promo_snapshot := jsonb_build_object(
      'promotion_id', v_promo.id,
      'promotion_name', v_promo.name,
      'promotion_code', v_promo.code,
      'application_mode', v_promo.application_mode,
      'discount_type', v_promo.discount_type,
      'discount_value', v_promo.discount_value,
      'max_discount_vnd', v_promo.max_discount_vnd,
      'original_amount_vnd', v_base_amount,
      'discount_amount_vnd', v_discount_amount,
      'final_amount_vnd', v_final_amount,
      'captured_at', v_now
    );
  END IF;

  -- Kiểm tra cho phép mua (is_purchasable hoặc allowlist kiểm thử)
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
    original_amount_vnd,
    discount_amount_vnd,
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
    plan_snapshot,
    metadata
  )
  VALUES (
    v_order_code,
    v_user_id,
    v_plan.id,
    p_billing_cycle,
    v_months,
    v_base_amount,
    v_discount_amount,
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
    jsonb_build_object(
      'plan_code', v_plan.code,
      'plan_name', v_plan.name,
      'billing_cycle', p_billing_cycle,
      'duration_months', v_months,
      'original_amount_vnd', v_base_amount,
      'discount_amount_vnd', v_discount_amount,
      'amount_vnd', v_final_amount,
      'currency', 'VND',
      'ai_daily_limit', v_plan.ai_daily_limit,
      'ai_monthly_limit', v_plan.ai_monthly_limit,
      'captured_at', v_now
    ),
    jsonb_build_object(
      'request_type', v_effective_request_type,
      'test_allowlist', v_used_test_allowlist,
      'has_promotion', v_has_promo
    )
  )
  RETURNING * INTO v_created;

  -- Giữ lượt ưu đãi nguyên tử trong thời hạn đơn hàng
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
      v_discount_amount,
      v_final_amount,
      v_expires_at
    );
  END IF;

  RETURN jsonb_build_object('idempotent_replay', false, 'order', to_jsonb(v_created));
END;
$$;

REVOKE ALL ON FUNCTION public.create_subscription_order(text, text, text, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_subscription_order(text, text, text, text, text, uuid) TO authenticated;

-- ==============================================================================
-- 7. THÔNG BÁO HỆ THỐNG (SYSTEM ANNOUNCEMENTS)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.system_announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  content text NOT NULL,
  announcement_type text NOT NULL DEFAULT 'important',
  target_audience text NOT NULL DEFAULT 'all',
  target_user_ids uuid[] NOT NULL DEFAULT ARRAY[]::uuid[],
  status text NOT NULL DEFAULT 'draft',
  starts_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  ends_at timestamptz DEFAULT NULL,
  cta_label text DEFAULT NULL,
  cta_tab text DEFAULT NULL,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),

  CONSTRAINT chk_sys_ann_title CHECK (char_length(trim(title)) >= 3 AND char_length(title) <= 160),
  CONSTRAINT chk_sys_ann_content CHECK (char_length(trim(content)) >= 5 AND char_length(content) <= 2000),
  CONSTRAINT chk_sys_ann_type CHECK (announcement_type IN ('promo', 'feature', 'maintenance', 'important')),
  CONSTRAINT chk_sys_ann_audience CHECK (target_audience IN ('all', 'free', 'basic', 'plus', 'specific_users')),
  CONSTRAINT chk_sys_ann_status CHECK (status IN ('draft', 'scheduled', 'published', 'archived')),
  CONSTRAINT chk_sys_ann_window CHECK (ends_at IS NULL OR ends_at > starts_at)
);

CREATE INDEX IF NOT EXISTS idx_sys_announcements_status_window
  ON public.system_announcements (status, starts_at DESC, ends_at);

ALTER TABLE public.system_announcements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.system_announcements FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.system_announcements TO authenticated;

DROP POLICY IF EXISTS "v2_sys_announcements_admin_select" ON public.system_announcements;
CREATE POLICY "v2_sys_announcements_admin_select"
  ON public.system_announcements
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

-- RPC Giáo viên đọc thông báo đang hiệu lực đúng đối tượng (không lộ target_user_ids)
CREATE OR REPLACE FUNCTION public.get_my_active_announcements()
RETURNS TABLE (
  id uuid,
  title text,
  content text,
  announcement_type text,
  starts_at timestamptz,
  ends_at timestamptz,
  cta_label text,
  cta_tab text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_now timestamptz := timezone('utc'::text, now());
  v_effective_plan text := 'free';
BEGIN
  IF v_uid IS NOT NULL THEN
    SELECT COALESCE(e.effective_plan_code, 'free') INTO v_effective_plan
    FROM public.get_my_subscription() e
    LIMIT 1;
  END IF;

  RETURN QUERY
  SELECT
    a.id,
    a.title,
    a.content,
    a.announcement_type,
    a.starts_at,
    a.ends_at,
    a.cta_label,
    a.cta_tab
  FROM public.system_announcements a
  WHERE a.status IN ('published', 'scheduled')
    AND a.starts_at <= v_now
    AND (a.ends_at IS NULL OR a.ends_at > v_now)
    AND (
      a.target_audience = 'all'
      OR (v_uid IS NOT NULL AND a.target_audience = v_effective_plan)
      OR (v_uid IS NOT NULL AND a.target_audience = 'specific_users' AND v_uid = ANY(a.target_user_ids))
    )
  ORDER BY a.starts_at DESC, a.created_at DESC
  LIMIT 10;
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_active_announcements() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_active_announcements() TO anon, authenticated;

-- ==============================================================================
-- 8. QUẢN LÝ CÂU HỎI THƯỜNG GẶP (FAQ) ĐỘNG KHÔNG CẦN REDEPLOY WEBSITE
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.faq_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category text NOT NULL,
  question text NOT NULL,
  answer text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  is_visible boolean NOT NULL DEFAULT true,
  show_on_landing boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),

  CONSTRAINT chk_faq_category CHECK (
    category IN (
      'account',
      'grading',
      'classes',
      'lesson_plan_ai',
      'teaching_assistant',
      'plans',
      'payment',
      'renewal',
      'ai_quota',
      'export',
      'data_security'
    )
  ),
  CONSTRAINT chk_faq_question CHECK (char_length(trim(question)) >= 5 AND char_length(question) <= 300),
  CONSTRAINT chk_faq_answer CHECK (char_length(trim(answer)) >= 5 AND char_length(answer) <= 3000)
);

CREATE INDEX IF NOT EXISTS idx_faq_items_visible_sort
  ON public.faq_items (is_visible, category, sort_order ASC, created_at ASC);

ALTER TABLE public.faq_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.faq_items FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.faq_items TO anon, authenticated;

DROP POLICY IF EXISTS "v2_faq_items_public_select" ON public.faq_items;
DROP POLICY IF EXISTS "v2_faq_items_anon_select" ON public.faq_items;
CREATE POLICY "v2_faq_items_anon_select"
  ON public.faq_items
  FOR SELECT
  TO anon
  USING (is_visible = true);

DROP POLICY IF EXISTS "v2_faq_items_auth_select" ON public.faq_items;
CREATE POLICY "v2_faq_items_auth_select"
  ON public.faq_items
  FOR SELECT
  TO authenticated
  USING (is_visible = true OR public.is_admin());

-- ==============================================================================
-- 9. CÀI ĐẶT HỆ THỐNG AN TOÀN (KHÔNG LƯU SECRET / API KEY / JWT / PASSWORD)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.system_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),

  CONSTRAINT chk_system_settings_safe_keys CHECK (
    key IN (
      'system_name',
      'support_email',
      'contact_info',
      'maintenance_notice',
      'maintenance_enabled',
      'short_intro',
      'plans_visibility',
      'order_creation_enabled'
    )
  )
);

ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.system_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.system_settings TO anon, authenticated;

DROP POLICY IF EXISTS "v2_system_settings_public_read" ON public.system_settings;
CREATE POLICY "v2_system_settings_public_read"
  ON public.system_settings
  FOR SELECT
  TO anon, authenticated
  USING (true);

-- Seed mặc định an toàn (KHÔNG tự bật mở bán; giữ order_creation_enabled = false)
INSERT INTO public.system_settings (key, value)
VALUES
  ('system_name', '"EduFlow"'::jsonb),
  ('support_email', '""'::jsonb),
  ('contact_info', '""'::jsonb),
  ('maintenance_notice', '""'::jsonb),
  ('maintenance_enabled', 'false'::jsonb),
  ('short_intro', '"Nền tảng hỗ trợ giáo viên Việt Nam nhập điểm nhanh, quản lý lớp học và soạn giảng thông minh."'::jsonb),
  ('plans_visibility', '{"free": true, "basic": true, "plus": true}'::jsonb),
  ('order_creation_enabled', 'false'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- ==============================================================================
-- 10. CÁC RPC QUẢN TRỊ (BẮT BUỘC `public.is_admin()` + AUDIT LOG)
-- ==============================================================================

-- 10.1 Cập nhật gói dịch vụ + lưu phiên bản bảng giá + Audit Log (không hồi tố đơn cũ)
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
  p_change_reason text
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

REVOKE ALL ON FUNCTION public.admin_update_subscription_plan(uuid, text, text, jsonb, integer, integer, integer, integer, integer, boolean, boolean, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_subscription_plan(uuid, text, text, jsonb, integer, integer, integer, integer, integer, boolean, boolean, integer, text) TO authenticated;

-- 10.2 Tạo / sửa chương trình ưu đãi (chỉ cho sửa bản nháp/scheduled/paused; không xóa chương trình đã có giao dịch)
CREATE OR REPLACE FUNCTION public.admin_upsert_promotion(
  p_id uuid,
  p_name text,
  p_code text,
  p_application_mode text,
  p_applicable_plan_codes text[],
  p_applicable_billing_cycles text[],
  p_discount_type text,
  p_discount_value integer,
  p_max_discount_vnd integer,
  p_target_audience text,
  p_target_user_ids uuid[],
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_max_total_redemptions integer,
  p_max_per_user integer,
  p_allow_stacking boolean,
  p_status text,
  p_description text,
  p_terms_text text,
  p_reason text DEFAULT 'Quản trị cấu hình ưu đãi'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_norm_code text := CASE
    WHEN p_application_mode = 'auto' THEN NULL
    ELSE NULLIF(upper(trim(COALESCE(p_code, ''))), '')
  END;
  v_before public.promotions%ROWTYPE;
  v_saved public.promotions%ROWTYPE;
  v_has_redemptions boolean := false;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.promotions (
      name, code, application_mode, applicable_plan_codes, applicable_billing_cycles,
      discount_type, discount_value, max_discount_vnd, target_audience, target_user_ids,
      starts_at, ends_at, max_total_redemptions, max_per_user, allow_stacking,
      status, description, terms_text, created_by, updated_by
    )
    VALUES (
      trim(p_name), v_norm_code, p_application_mode, p_applicable_plan_codes, p_applicable_billing_cycles,
      p_discount_type, p_discount_value, p_max_discount_vnd, p_target_audience, COALESCE(p_target_user_ids, ARRAY[]::uuid[]),
      p_starts_at, p_ends_at, p_max_total_redemptions, COALESCE(p_max_per_user, 1), COALESCE(p_allow_stacking, false),
      COALESCE(p_status, 'draft'), COALESCE(p_description, ''), COALESCE(p_terms_text, ''), auth.uid(), auth.uid()
    )
    RETURNING * INTO v_saved;

    PERFORM public.fn_v2_log_admin_activity(
      'promotions', 'create_promotion', 'promotion', v_saved.id::text,
      format('Tạo chương trình ưu đãi "%s" (%s)', v_saved.name, COALESCE(v_saved.code, 'AUTO')),
      NULL, to_jsonb(v_saved), p_reason
    );
  ELSE
    SELECT * INTO v_before FROM public.promotions WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'PROMO_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    SELECT EXISTS(SELECT 1 FROM public.promotion_redemptions WHERE promotion_id = p_id) INTO v_has_redemptions;
    IF v_has_redemptions AND (
      v_before.discount_type <> p_discount_type
      OR v_before.discount_value <> p_discount_value
      OR v_before.code IS DISTINCT FROM v_norm_code
    ) THEN
      RAISE EXCEPTION 'PROMO_LOCKED_WITH_TRANSACTIONS: Chương trình đã phát sinh giao dịch, không thể sửa mã hoặc mức giảm. Vui lòng nhân bản sang chương trình mới.'
        USING ERRCODE = '42501';
    END IF;

    UPDATE public.promotions
    SET name = trim(p_name),
        code = v_norm_code,
        application_mode = p_application_mode,
        applicable_plan_codes = p_applicable_plan_codes,
        applicable_billing_cycles = p_applicable_billing_cycles,
        discount_type = p_discount_type,
        discount_value = p_discount_value,
        max_discount_vnd = p_max_discount_vnd,
        target_audience = p_target_audience,
        target_user_ids = COALESCE(p_target_user_ids, ARRAY[]::uuid[]),
        starts_at = p_starts_at,
        ends_at = p_ends_at,
        max_total_redemptions = p_max_total_redemptions,
        max_per_user = COALESCE(p_max_per_user, 1),
        allow_stacking = COALESCE(p_allow_stacking, false),
        status = COALESCE(p_status, status),
        description = COALESCE(p_description, ''),
        terms_text = COALESCE(p_terms_text, ''),
        updated_by = auth.uid(),
        updated_at = timezone('utc'::text, now())
    WHERE id = p_id
    RETURNING * INTO v_saved;

    PERFORM public.fn_v2_log_admin_activity(
      'promotions', 'update_promotion', 'promotion', v_saved.id::text,
      format('Cập nhật chương trình ưu đãi "%s"', v_saved.name),
      to_jsonb(v_before), to_jsonb(v_saved), p_reason
    );
  END IF;

  RETURN jsonb_build_object('ok', true, 'promotion', to_jsonb(v_saved));
END;
$$;

REVOKE ALL ON FUNCTION public.admin_upsert_promotion(uuid, text, text, text, text[], text[], text, integer, integer, text, uuid[], timestamptz, timestamptz, integer, integer, boolean, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_upsert_promotion(uuid, text, text, text, text[], text[], text, integer, integer, text, uuid[], timestamptz, timestamptz, integer, integer, boolean, text, text, text, text) TO authenticated;

-- 10.3 Đổi trạng thái ưu đãi (Lên lịch / Kích hoạt / Tạm dừng / Kết thúc)
CREATE OR REPLACE FUNCTION public.admin_set_promotion_status(
  p_id uuid,
  p_status text,
  p_reason text DEFAULT 'Thay đổi trạng thái ưu đãi'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_before public.promotions%ROWTYPE;
  v_after public.promotions%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF p_status NOT IN ('draft', 'scheduled', 'active', 'paused', 'ended') THEN
    RAISE EXCEPTION 'INVALID_STATUS' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_before FROM public.promotions WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PROMO_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.promotions
  SET status = p_status,
      updated_by = auth.uid(),
      updated_at = timezone('utc'::text, now())
  WHERE id = p_id
  RETURNING * INTO v_after;

  PERFORM public.fn_v2_log_admin_activity(
    'promotions', 'set_status', 'promotion', p_id::text,
    format('Đổi trạng thái ưu đãi "%s": %s → %s', v_after.name, v_before.status, v_after.status),
    jsonb_build_object('status', v_before.status),
    jsonb_build_object('status', v_after.status),
    p_reason
  );

  RETURN jsonb_build_object('ok', true, 'promotion', to_jsonb(v_after));
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_promotion_status(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_promotion_status(uuid, text, text) TO authenticated;

-- 10.4 Quản lý Thông báo hệ thống
CREATE OR REPLACE FUNCTION public.admin_upsert_announcement(
  p_id uuid,
  p_title text,
  p_content text,
  p_announcement_type text,
  p_target_audience text,
  p_target_user_ids uuid[],
  p_status text,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_cta_label text DEFAULT NULL,
  p_cta_tab text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_before public.system_announcements%ROWTYPE;
  v_saved public.system_announcements%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.system_announcements (
      title, content, announcement_type, target_audience, target_user_ids,
      status, starts_at, ends_at, cta_label, cta_tab, created_by, updated_by
    )
    VALUES (
      trim(p_title), trim(p_content), p_announcement_type, p_target_audience, COALESCE(p_target_user_ids, ARRAY[]::uuid[]),
      COALESCE(p_status, 'draft'), COALESCE(p_starts_at, timezone('utc'::text, now())), p_ends_at,
      NULLIF(trim(COALESCE(p_cta_label, '')), ''), NULLIF(trim(COALESCE(p_cta_tab, '')), ''),
      auth.uid(), auth.uid()
    )
    RETURNING * INTO v_saved;

    PERFORM public.fn_v2_log_admin_activity(
      'announcements', 'create_announcement', 'announcement', v_saved.id::text,
      format('Tạo thông báo "%s" (%s)', v_saved.title, v_saved.status),
      NULL, to_jsonb(v_saved), ''
    );
  ELSE
    SELECT * INTO v_before FROM public.system_announcements WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'ANNOUNCEMENT_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    UPDATE public.system_announcements
    SET title = trim(p_title),
        content = trim(p_content),
        announcement_type = p_announcement_type,
        target_audience = p_target_audience,
        target_user_ids = COALESCE(p_target_user_ids, ARRAY[]::uuid[]),
        status = COALESCE(p_status, status),
        starts_at = COALESCE(p_starts_at, starts_at),
        ends_at = p_ends_at,
        cta_label = NULLIF(trim(COALESCE(p_cta_label, '')), ''),
        cta_tab = NULLIF(trim(COALESCE(p_cta_tab, '')), ''),
        updated_by = auth.uid(),
        updated_at = timezone('utc'::text, now())
    WHERE id = p_id
    RETURNING * INTO v_saved;

    PERFORM public.fn_v2_log_admin_activity(
      'announcements', 'update_announcement', 'announcement', v_saved.id::text,
      format('Cập nhật thông báo "%s" (%s)', v_saved.title, v_saved.status),
      to_jsonb(v_before), to_jsonb(v_saved), ''
    );
  END IF;

  RETURN jsonb_build_object('ok', true, 'announcement', to_jsonb(v_saved));
END;
$$;

REVOKE ALL ON FUNCTION public.admin_upsert_announcement(uuid, text, text, text, text, uuid[], text, timestamptz, timestamptz, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_upsert_announcement(uuid, text, text, text, text, uuid[], text, timestamptz, timestamptz, text, text) TO authenticated;

-- 10.5 Quản lý FAQ động
CREATE OR REPLACE FUNCTION public.admin_upsert_faq_item(
  p_id uuid,
  p_category text,
  p_question text,
  p_answer text,
  p_sort_order integer,
  p_is_visible boolean,
  p_show_on_landing boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_before public.faq_items%ROWTYPE;
  v_saved public.faq_items%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.faq_items (category, question, answer, sort_order, is_visible, show_on_landing, created_by, updated_by)
    VALUES (p_category, trim(p_question), trim(p_answer), COALESCE(p_sort_order, 0), COALESCE(p_is_visible, true), COALESCE(p_show_on_landing, false), auth.uid(), auth.uid())
    RETURNING * INTO v_saved;

    PERFORM public.fn_v2_log_admin_activity(
      'faq', 'create_faq', 'faq_item', v_saved.id::text,
      format('Thêm FAQ [%s]: %s', v_saved.category, left(v_saved.question, 80)),
      NULL, to_jsonb(v_saved), ''
    );
  ELSE
    SELECT * INTO v_before FROM public.faq_items WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'FAQ_NOT_FOUND' USING ERRCODE = 'P0002';
    END IF;

    UPDATE public.faq_items
    SET category = p_category,
        question = trim(p_question),
        answer = trim(p_answer),
        sort_order = COALESCE(p_sort_order, sort_order),
        is_visible = COALESCE(p_is_visible, is_visible),
        show_on_landing = COALESCE(p_show_on_landing, show_on_landing),
        updated_by = auth.uid(),
        updated_at = timezone('utc'::text, now())
    WHERE id = p_id
    RETURNING * INTO v_saved;

    PERFORM public.fn_v2_log_admin_activity(
      'faq', 'update_faq', 'faq_item', v_saved.id::text,
      format('Cập nhật FAQ [%s]: %s', v_saved.category, left(v_saved.question, 80)),
      to_jsonb(v_before), to_jsonb(v_saved), ''
    );
  END IF;

  RETURN jsonb_build_object('ok', true, 'faq', to_jsonb(v_saved));
END;
$$;

REVOKE ALL ON FUNCTION public.admin_upsert_faq_item(uuid, text, text, text, integer, boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_upsert_faq_item(uuid, text, text, text, integer, boolean, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_delete_faq_item(p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_before public.faq_items%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.faq_items WHERE id = p_id RETURNING * INTO v_before;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'FAQ_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  PERFORM public.fn_v2_log_admin_activity(
    'faq', 'delete_faq', 'faq_item', p_id::text,
    format('Xóa FAQ [%s]: %s', v_before.category, left(v_before.question, 80)),
    to_jsonb(v_before), NULL, ''
  );

  RETURN jsonb_build_object('ok', true, 'deleted_id', p_id);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_delete_faq_item(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_faq_item(uuid) TO authenticated;

-- 10.6 Cập nhật Cài đặt hệ thống an toàn (chỉ cho phép 8 khóa an toàn, có Audit Log)
CREATE OR REPLACE FUNCTION public.admin_update_system_setting(
  p_key text,
  p_value jsonb,
  p_reason text DEFAULT 'Cập nhật cấu hình hệ thống'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_before jsonb;
  v_saved public.system_settings%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501';
  END IF;

  SELECT value INTO v_before FROM public.system_settings WHERE key = p_key;

  INSERT INTO public.system_settings (key, value, updated_by, updated_at)
  VALUES (p_key, p_value, auth.uid(), timezone('utc'::text, now()))
  ON CONFLICT (key) DO UPDATE
  SET value = EXCLUDED.value,
      updated_by = auth.uid(),
      updated_at = timezone('utc'::text, now())
  RETURNING * INTO v_saved;

  PERFORM public.fn_v2_log_admin_activity(
    'settings', 'update_setting', 'system_setting', p_key,
    format('Cập nhật cài đặt "%s"', p_key),
    jsonb_build_object('value', v_before),
    jsonb_build_object('value', v_saved.value),
    p_reason
  );

  RETURN jsonb_build_object('ok', true, 'setting', to_jsonb(v_saved));
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_system_setting(text, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_system_setting(text, jsonb, text) TO authenticated;

COMMIT;

-- ==============================================================================
-- ROLLBACK SCRIPT (AN TOÀN – KHÔNG ĐỤNG DỮ LIỆU CŨ)
-- ==============================================================================
-- DROP TRIGGER IF EXISTS trg_v2_sync_promo_redemption_order_status ON public.payment_orders;
-- DROP FUNCTION IF EXISTS public.fn_v2_sync_promo_redemption_on_order_status();
-- DROP FUNCTION IF EXISTS public.admin_update_system_setting(text, jsonb, text);
-- DROP FUNCTION IF EXISTS public.admin_delete_faq_item(uuid);
-- DROP FUNCTION IF EXISTS public.admin_upsert_faq_item(uuid, text, text, text, integer, boolean, boolean);
-- DROP FUNCTION IF EXISTS public.admin_upsert_announcement(uuid, text, text, text, text, uuid[], text, timestamptz, timestamptz, text, text);
-- DROP FUNCTION IF EXISTS public.admin_set_promotion_status(uuid, text, text);
-- DROP FUNCTION IF EXISTS public.admin_upsert_promotion(uuid, text, text, text, text[], text[], text, integer, integer, text, uuid[], timestamptz, timestamptz, integer, integer, boolean, text, text, text, text);
-- DROP FUNCTION IF EXISTS public.admin_update_subscription_plan(uuid, text, text, jsonb, integer, integer, integer, integer, integer, boolean, boolean, integer, text);
-- DROP FUNCTION IF EXISTS public.preview_promotion_for_checkout(text, text, text);
-- DROP FUNCTION IF EXISTS public.get_public_active_promotions();
-- DROP FUNCTION IF EXISTS public.get_my_active_announcements();
-- DROP FUNCTION IF EXISTS public.rpc_release_expired_promo_reservations();
-- DROP FUNCTION IF EXISTS public.fn_v2_calculate_promo_price(integer, text, integer, integer);
-- DROP FUNCTION IF EXISTS public.fn_v2_log_admin_activity(text, text, text, text, text, jsonb, jsonb, text);
-- DROP TABLE IF EXISTS public.promotion_redemptions;
-- DROP TABLE IF EXISTS public.promotions;
-- DROP TABLE IF EXISTS public.system_announcements;
-- DROP TABLE IF EXISTS public.faq_items;
-- DROP TABLE IF EXISTS public.system_settings;
-- DROP TABLE IF EXISTS public.subscription_plan_versions;
-- DROP TABLE IF EXISTS public.admin_activity_logs;
-- ALTER TABLE public.payment_orders
--   DROP COLUMN IF EXISTS original_amount_vnd,
--   DROP COLUMN IF EXISTS discount_amount_vnd,
--   DROP COLUMN IF EXISTS promotion_id,
--   DROP COLUMN IF EXISTS promotion_code,
--   DROP COLUMN IF EXISTS promotion_snapshot;
-- ALTER TABLE public.subscription_plans
--   DROP COLUMN IF EXISTS short_description,
--   DROP COLUMN IF EXISTS display_benefits,
--   DROP COLUMN IF EXISTS display_order,
--   DROP COLUMN IF EXISTS updated_at;
-- (Khôi phục `create_subscription_order` 4 tham số từ Migration 10 nếu rollback.)
