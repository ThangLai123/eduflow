-- ==============================================================================
-- EDUFLOW V2 – PHASE 05C – PREFLIGHT, VERIFICATION & TRANSACTION TEST SUITE
-- FILE: supabase/sql-verify/phase05c_lifecycle_and_tx_tests.sql
-- ==============================================================================
-- HƯỚNG DẪN:
-- - Phần A: Truy vấn CHỈ ĐỌC (preflight & kiểm tra sau khi áp Migration 10).
-- - Phần B: Kịch bản kiểm thử Transaction nguyên tử (chạy trong ROLLBACK block trên
--   môi trường kiểm thử có quyền PostgreSQL; KHÔNG làm thay đổi dữ liệu thật).
-- ==============================================================================

-- === PHẦN A: CHỈ ĐỌC – KIỂM TRA SCHEMA & PHÂN QUYỀN ===
SELECT column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'payment_orders'
  AND column_name IN (
    'activated_subscription_id', 'activated_at', 'activation_attempts',
    'activation_error_code', 'activation_last_attempt_at', 'refund_status', 'refund_note'
  )
ORDER BY column_name;

SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public' AND table_name = 'subscription_order_activations';

SELECT routine_name, security_type
FROM information_schema.routines
WHERE routine_schema = 'public'
  AND routine_name IN (
    'fn_v2_add_calendar_months_vn',
    'rpc_activate_paid_subscription',
    'rpc_retry_subscription_activation',
    'rpc_mark_expired_subscriptions',
    'get_my_subscription_history'
  )
ORDER BY routine_name;

-- Kiểm tra tính tháng lịch tại DB (ngày cuối tháng, tháng 2, năm nhuận)
SELECT
  public.fn_v2_add_calendar_months_vn('2026-01-31T10:00:00+07:00'::timestamptz, 1) AS jan31_plus_1m_2026,
  public.fn_v2_add_calendar_months_vn('2028-01-31T10:00:00+07:00'::timestamptz, 1) AS jan31_plus_1m_leap2028,
  public.fn_v2_add_calendar_months_vn('2026-11-30T10:00:00+07:00'::timestamptz, 3) AS nov30_plus_3m_2027,
  public.fn_v2_add_calendar_months_vn('2028-02-29T10:00:00+07:00'::timestamptz, 12) AS leap_feb29_plus_12m;

-- Kiểm tra tuyệt đối KHÔNG cấp quyền kích hoạt cho anon / authenticated
SELECT routine_name, grantee, privilege_type
FROM information_schema.routine_privileges
WHERE routine_schema = 'public'
  AND routine_name IN (
    'rpc_activate_paid_subscription',
    'rpc_retry_subscription_activation',
    'rpc_mark_expired_subscriptions',
    'rpc_record_verified_payment_event'
  )
ORDER BY routine_name, grantee;
