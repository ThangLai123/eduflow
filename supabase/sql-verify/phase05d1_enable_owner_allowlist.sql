-- ==============================================================================
-- EDUFLOW V2 – PHASE 05D.1 – CẤP ALLOWLIST KIỂM THỬ THANH TOÁN THẬT GIỚI HẠN
-- FILE: supabase/sql-verify/phase05d1_enable_owner_allowlist.sql
-- ==============================================================================
-- HƯỚNG DẪN:
-- 1. Chạy Bước 1 để tìm chính xác UUID tài khoản giáo viên thật của chủ dự án
--    và xác nhận tài khoản đang ở trạng thái FREE (không ghi đè gói trả phí đang có).
-- 2. Thay <OWNER_USER_UUID> ở Bước 2 rồi chạy để mở duy nhất 1 đơn thử
--    BASIC 1 tháng (99.000 VND) trong 24 giờ.
--    Toàn bộ giáo viên khác vẫn bị khóa (`is_purchasable = false`, `PAYMENTS_ENABLED = false`).
-- ==============================================================================

-- BƯỚC 1: Tra cứu UUID & kiểm tra trạng thái gói hiện tại (CHỈ ĐỌC)
SELECT
  au.id AS user_id,
  au.email,
  pr.full_name,
  (
    SELECT p.code || ' (' || s.status || ', hết hạn: ' || COALESCE(s.expires_at::text, 'không') || ')'
    FROM public.user_subscriptions s
    JOIN public.subscription_plans p ON p.id = s.plan_id
    WHERE s.user_id = au.id
    ORDER BY s.created_at DESC
    LIMIT 1
  ) AS latest_subscription
FROM auth.users au
LEFT JOIN public.profiles pr ON pr.id = au.id
ORDER BY au.created_at DESC
LIMIT 20;

-- BƯỚC 2: (Bỏ comment và thay đúng UUID của chủ dự án rồi chạy)
/*
INSERT INTO public.payment_test_allowlist (
  user_id,
  allowed_plan_codes,
  allowed_billing_cycles,
  max_amount_vnd,
  max_orders,
  valid_until,
  reason
)
VALUES (
  '<OWNER_USER_UUID>'::uuid,
  ARRAY['basic']::text[],
  ARRAY['monthly']::text[],
  99000,
  1,
  timezone('utc'::text, now()) + interval '24 hours',
  'Phase 05D.1 UAT: 1 đơn thử BASIC 1 tháng (99.000 VND) cho tài khoản chủ dự án'
)
ON CONFLICT (user_id) DO UPDATE
SET allowed_plan_codes     = EXCLUDED.allowed_plan_codes,
    allowed_billing_cycles = EXCLUDED.allowed_billing_cycles,
    max_amount_vnd         = EXCLUDED.max_amount_vnd,
    max_orders             = EXCLUDED.max_orders,
    valid_until            = EXCLUDED.valid_until,
    reason                 = EXCLUDED.reason,
    created_at             = timezone('utc'::text, now());
*/

-- BƯỚC 3: Sau khi nghiệm thu xong, chạy lệnh này để thu hồi allowlist:
-- DELETE FROM public.payment_test_allowlist WHERE user_id = '<OWNER_USER_UUID>'::uuid;
