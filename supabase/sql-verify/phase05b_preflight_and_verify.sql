-- ==============================================================================
-- EDUFLOW V2 – PHASE 05B – READ-ONLY PREFLIGHT & PAYOS VERIFICATION SQL
-- ==============================================================================
SELECT column_name, data_type, column_default
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'payment_orders'
  AND column_name IN (
    'provider_order_code', 'payment_link_id', 'checkout_url', 'qr_code',
    'bank_info', 'verified_at', 'activation_status', 'reconciliation_status',
    'failure_code', 'reconciliation_note'
  )
ORDER BY column_name;

SELECT routine_name, security_type
FROM information_schema.routines
WHERE routine_schema = 'public'
  AND routine_name IN (
    'rpc_next_payos_order_code',
    'rpc_record_verified_payment_event',
    'admin_add_order_reconciliation_note',
    'admin_get_payment_events_for_order'
  )
ORDER BY routine_name;

SELECT indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename IN ('payment_orders', 'payment_events')
ORDER BY tablename, indexname;
