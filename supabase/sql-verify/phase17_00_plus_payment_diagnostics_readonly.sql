-- ==============================================================================
-- CHẨN ĐOÁN THANH TOÁN PLUS TRÊN PRODUCTION (CHỈ ĐỌC) – chạy TRƯỚC Migration 17
-- Mục đích: xác định lỗi PLUS thực tế dựa trên dữ liệu, không phỏng đoán.
-- ==============================================================================

-- [D1] 30 đơn gần nhất (mọi gói) kèm trạng thái thanh toán / kích hoạt / đối soát
SELECT o.order_code, o.created_at, o.plan_snapshot ->> 'plan_code' AS plan, o.billing_cycle, o.transaction_type,
       o.amount_vnd, o.paid_amount_vnd, o.status, o.activation_status, o.reconciliation_status,
       o.failure_code, o.activation_error_code, o.expires_at, o.paid_at,
       (o.paid_at > o.expires_at) AS paid_after_expiry, o.provider, (o.checkout_url IS NOT NULL) AS has_link
FROM public.payment_orders o
ORDER BY o.created_at DESC
LIMIT 30;

-- [D2] Đơn PLUS không kích hoạt được / cần đối soát
SELECT o.order_code, o.transaction_type, o.status, o.activation_status, o.reconciliation_status,
       o.activation_error_code, o.failure_code, o.source_subscription_version,
       (SELECT version FROM public.user_subscriptions s WHERE s.id = o.source_subscription_id) AS current_source_version
FROM public.payment_orders o
WHERE o.plan_snapshot ->> 'plan_code' = 'plus'
  AND (o.status IN ('mismatch_review', 'failed') OR o.activation_status IN ('activation_failed', 'review_required')
       OR o.reconciliation_status NOT IN ('none', 'matched', 'resolved'));

-- [D3] Sự kiện webhook lỗi / không khớp đơn
SELECT e.created_at, e.event_type, e.processing_status, e.error_message, o.order_code
FROM public.payment_events e LEFT JOIN public.payment_orders o ON o.id = e.payment_order_id
WHERE e.processing_status IN ('failed', 'rejected_signature') OR e.error_message IS NOT NULL
ORDER BY e.created_at DESC LIMIT 30;

-- [D4] Allowlist & số đơn đang bị tính (bao gồm đơn pending đã quá hạn chưa đánh dấu expired)
SELECT a.user_id, a.allowed_plan_codes, a.allowed_billing_cycles, a.max_amount_vnd, a.max_orders, a.valid_until,
       (SELECT count(*) FROM public.payment_orders o WHERE o.user_id = a.user_id AND o.created_at >= a.created_at
          AND o.status IN ('pending', 'paid', 'mismatch_review')) AS counted_by_mig16,
       (SELECT count(*) FROM public.payment_orders o WHERE o.user_id = a.user_id AND o.created_at >= a.created_at
          AND o.status = 'pending' AND o.expires_at <= now()) AS stale_pending_counted
FROM public.payment_test_allowlist a;

-- [D5] Đơn nâng cấp đang chờ (mỗi user tối đa 1) – nếu tồn tại sẽ chặn tạo đơn nâng cấp mới
SELECT user_id, order_code, created_at, expires_at, (expires_at <= now()) AS already_expired
FROM public.payment_orders WHERE status = 'pending' AND transaction_type = 'upgrade';
