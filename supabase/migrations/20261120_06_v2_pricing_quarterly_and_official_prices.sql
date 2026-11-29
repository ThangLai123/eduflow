-- ==============================================================================
-- EDUFLOW V2 – PRICING UPDATE – MIGRATION 06 (CHỜ DUYỆT – KHÔNG TỰ CHẠY PRODUCTION)
-- FILE: supabase/migrations/20261120_06_v2_pricing_quarterly_and_official_prices.sql
-- MỤC ĐÍCH:
--   1. Bổ sung cột `price_quarterly_vnd INTEGER` vào `public.subscription_plans`.
--   2. Chuẩn hóa `billing_cycle` hỗ trợ đủ 3 chu kỳ: `monthly`, `quarterly`, `yearly`
--      trên `public.user_subscriptions` và `public.payment_orders` (bảo toàn 100%
--      bản ghi cũ đã tồn tại).
--   3. Cập nhật bảng giá chính thức (số nguyên VND) theo mã gói (`code`):
--        - FREE : 0 / 0 / 0
--        - BASIC: 99.000 (1 tháng) | 199.000 (3 tháng) | 899.000 (12 tháng)
--        - PLUS : 199.000 (1 tháng) | 399.000 (3 tháng) | 1.899.000 (12 tháng)
--      Giữ nguyên `is_purchasable = false` cho BASIC và PLUS vì chưa tích hợp
--      cổng thanh toán (Phase Payment).
--   4. Bổ sung hàm tiện ích tính ngày hết hạn theo tháng lịch thực tế
--      (1 / 3 / 12 tháng, xử lý đúng cuối tháng, tháng 2 và năm nhuận) và quy tắc
--      gia hạn không làm mất thời gian còn lại.
-- ==============================================================================
-- LƯU Ý NGHIỆP VỤ:
--   Giá năm hiện cao hơn 4 lần giá 3 tháng cho cả BASIC (899.000 vs 796.000) và
--   PLUS (1.899.000 vs 1.596.000). Chủ dự án cần rà soát trước khi bật mở bán.
-- AN TOÀN:
--   - Additive / constraint-widening only. KHÔNG DROP TABLE, KHÔNG TRUNCATE,
--     KHÔNG DELETE dữ liệu cũ, KHÔNG sửa bảng V1, KHÔNG sửa RLS/grants hiện hữu.
-- ==============================================================================

BEGIN;

-- ==============================================================================
-- 1. BỔ SUNG CỘT price_quarterly_vnd & CẬP NHẬT CHECK CONSTRAINTS TRÊN subscription_plans
-- ==============================================================================
ALTER TABLE public.subscription_plans
  ADD COLUMN IF NOT EXISTS price_quarterly_vnd integer DEFAULT NULL;

COMMENT ON COLUMN public.subscription_plans.price_monthly_vnd
  IS 'Giá chu kỳ 1 tháng (VND số nguyên).';
COMMENT ON COLUMN public.subscription_plans.price_quarterly_vnd
  IS 'Giá chu kỳ 3 tháng (VND số nguyên).';
COMMENT ON COLUMN public.subscription_plans.price_yearly_vnd
  IS 'Giá chu kỳ 12 tháng / 1 năm (VND số nguyên).';

-- Bảo đảm gói free có price_quarterly_vnd = 0 trước khi đặt lại CHECK constraint
UPDATE public.subscription_plans
SET price_monthly_vnd = 0,
    price_quarterly_vnd = 0,
    price_yearly_vnd = 0
WHERE code = 'free';

ALTER TABLE public.subscription_plans
  DROP CONSTRAINT IF EXISTS chk_subscription_plans_price_quarterly;
ALTER TABLE public.subscription_plans
  ADD CONSTRAINT chk_subscription_plans_price_quarterly
  CHECK (price_quarterly_vnd IS NULL OR price_quarterly_vnd >= 0);

ALTER TABLE public.subscription_plans
  DROP CONSTRAINT IF EXISTS chk_subscription_plans_free_zero_price;
ALTER TABLE public.subscription_plans
  ADD CONSTRAINT chk_subscription_plans_free_zero_price
  CHECK (
    code <> 'free'
    OR (price_monthly_vnd = 0 AND price_quarterly_vnd = 0 AND price_yearly_vnd = 0)
  );

ALTER TABLE public.subscription_plans
  DROP CONSTRAINT IF EXISTS chk_subscription_plans_purchasable_requires_price;
ALTER TABLE public.subscription_plans
  ADD CONSTRAINT chk_subscription_plans_purchasable_requires_price
  CHECK (
    is_purchasable = false
    OR code = 'free'
    OR (price_monthly_vnd IS NOT NULL AND price_monthly_vnd > 0)
    OR (price_quarterly_vnd IS NOT NULL AND price_quarterly_vnd > 0)
    OR (price_yearly_vnd IS NOT NULL AND price_yearly_vnd > 0)
  );

-- ==============================================================================
-- 2. MỞ RỘNG CHECK CONSTRAINT billing_cycle HỖ TRỢ 'quarterly' (BẢO TOÀN DỮ LIỆU CŨ)
-- ==============================================================================
ALTER TABLE public.user_subscriptions
  DROP CONSTRAINT IF EXISTS chk_user_subscriptions_billing_cycle;
ALTER TABLE public.user_subscriptions
  ADD CONSTRAINT chk_user_subscriptions_billing_cycle
  CHECK (billing_cycle IN ('none', 'monthly', 'quarterly', 'yearly', 'custom'));

ALTER TABLE public.payment_orders
  DROP CONSTRAINT IF EXISTS chk_payment_orders_billing_cycle;
ALTER TABLE public.payment_orders
  ADD CONSTRAINT chk_payment_orders_billing_cycle
  CHECK (billing_cycle IN ('monthly', 'quarterly', 'yearly'));

-- ==============================================================================
-- 3. CẬP NHẬT / UPSERT BẢNG GIÁ CHÍNH THỨC THEO `code` (KHÔNG TẠO TRÙNG, CHƯA MỞ BÁN)
-- ==============================================================================
INSERT INTO public.subscription_plans (
  code,
  name,
  description,
  tier_level,
  price_monthly_vnd,
  price_quarterly_vnd,
  price_yearly_vnd,
  is_public,
  is_purchasable,
  ai_daily_limit,
  ai_monthly_limit
)
VALUES
  (
    'free',
    'FREE',
    'Công cụ cơ bản: Nhập điểm nhanh, quản lý lớp học, tổng hợp và phân tích dữ liệu.',
    0,
    0,
    0,
    0,
    true,
    false,
    0,
    0
  ),
  (
    'basic',
    'BASIC',
    'Hỗ trợ chuẩn bị bài dạy: Toàn bộ gói FREE + AI dự thảo giáo án theo tiết, kế hoạch dạy học theo tuần và kho giáo án cá nhân.',
    1,
    99000,
    199000,
    899000,
    true,
    false,
    8,
    40
  ),
  (
    'plus',
    'PLUS',
    'Trợ lý giảng dạy nâng cao: Toàn bộ gói BASIC + nội dung thuyết giảng, câu hỏi hỏi đáp nhanh, tạo đề kiểm tra nhanh và ngân hàng câu hỏi & đề thi.',
    2,
    199000,
    399000,
    1899000,
    true,
    false,
    25,
    180
  )
ON CONFLICT (code) DO UPDATE
SET
  price_monthly_vnd   = EXCLUDED.price_monthly_vnd,
  price_quarterly_vnd = EXCLUDED.price_quarterly_vnd,
  price_yearly_vnd    = EXCLUDED.price_yearly_vnd,
  is_purchasable      = false;

-- ==============================================================================
-- 4. HÀM TÍNH THỜI HẠN THEO THÁNG LỊCH THỰC TẾ (1 / 3 / 12 THÁNG) & QUY TẮC GIA HẠN
--    PostgreSQL `timestamptz + interval 'N months'` tự động xử lý cuối tháng,
--    tháng 2 và năm nhuận (VD: 2026-01-31 + 1 month = 2026-02-28;
--    2028-01-31 + 1 month = 2028-02-29).
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.fn_v2_calculate_subscription_expiry(
  p_effective_start timestamptz,
  p_billing_cycle text
)
RETURNS timestamptz
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_start timestamptz := COALESCE(p_effective_start, timezone('utc'::text, now()));
BEGIN
  CASE p_billing_cycle
    WHEN 'monthly' THEN
      RETURN v_start + interval '1 month';
    WHEN 'quarterly' THEN
      RETURN v_start + interval '3 months';
    WHEN 'yearly' THEN
      RETURN v_start + interval '12 months';
    ELSE
      RAISE EXCEPTION 'INVALID_BILLING_CYCLE: Chu kỳ % không hỗ trợ tính thời hạn tự động.', p_billing_cycle
        USING ERRCODE = '22023';
  END CASE;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_v2_calculate_renewal_expiry(
  p_current_expires_at timestamptz,
  p_billing_cycle text,
  p_now timestamptz DEFAULT timezone('utc'::text, now())
)
RETURNS timestamptz
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := COALESCE(p_now, timezone('utc'::text, now()));
  v_base timestamptz;
BEGIN
  -- Gia hạn khi còn hạn: cộng nối tiếp từ current_expires_at để không mất thời gian còn lại.
  -- Gia hạn khi đã hết hạn hoặc mua mới: tính từ thời điểm hiệu lực hiện tại (v_now).
  IF p_current_expires_at IS NOT NULL AND p_current_expires_at > v_now THEN
    v_base := p_current_expires_at;
  ELSE
    v_base := v_now;
  END IF;

  RETURN public.fn_v2_calculate_subscription_expiry(v_base, p_billing_cycle);
END;
$$;

REVOKE ALL ON FUNCTION public.fn_v2_calculate_subscription_expiry(timestamptz, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_v2_calculate_subscription_expiry(timestamptz, text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.fn_v2_calculate_renewal_expiry(timestamptz, text, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_v2_calculate_renewal_expiry(timestamptz, text, timestamptz) TO authenticated, service_role;

COMMIT;
