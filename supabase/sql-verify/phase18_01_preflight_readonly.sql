-- ==============================================================================
-- MIGRATION 18 – KIỂM TRA TRƯỚC KHI CHẠY (CHỈ ĐỌC). Project: xjwzlynfkjnzuwuwgvgt
-- ==============================================================================

-- [P1] Phụ thuộc: Migration 17 ĐÃ chạy, bảng teacher_feedback tồn tại, Migration 18 CHƯA chạy
-- Kỳ vọng: mig17 = true, feedback = true, mig18 = false
SELECT
  to_regclass('public.subscription_group_plans') IS NOT NULL AS mig17,
  to_regclass('public.teacher_feedback') IS NOT NULL AS feedback,
  to_regclass('public.reward_ledger') IS NOT NULL AS mig18;

-- [P2] Mã ưu đãi đề xuất đã tồn tại chưa (nếu có, migration sẽ KHÔNG tạo trùng)
SELECT code, status, discount_type, discount_value FROM public.promotions
WHERE upper(code) IN ('WELCOME20', 'GROUP10', 'UPGRADE10', 'RENEW10', 'COMEBACK15');

-- [P3] Mốc: số liệu không được thay đổi sau migration
SELECT 'promotions' t, count(*) FROM public.promotions
UNION ALL SELECT 'promotion_redemptions', count(*) FROM public.promotion_redemptions
UNION ALL SELECT 'payment_orders', count(*) FROM public.payment_orders
UNION ALL SELECT 'user_subscriptions', count(*) FROM public.user_subscriptions
UNION ALL SELECT 'subscription_entitlement_overrides', count(*) FROM public.subscription_entitlement_overrides
UNION ALL SELECT 'faq_items', count(*) FROM public.faq_items
UNION ALL SELECT 'teacher_feedback', count(*) FROM public.teacher_feedback;

-- [P4] Không có override Admin vượt 48 giờ (ràng buộc mới giữ nguyên giới hạn này)
-- Kỳ vọng: 0
SELECT count(*) FROM public.subscription_entitlement_overrides WHERE expires_at > starts_at + interval '48 hours';

-- [P5] Không có module nhật ký Admin ngoài danh sách mới. Kỳ vọng: 0 dòng
SELECT DISTINCT module FROM public.admin_activity_logs
WHERE module NOT IN ('plans','promotions','announcements','faq','settings','subscriptions','orders','feedback','trial_anti_abuse','groups','growth');

-- [P6] BACKUP định nghĩa hàm sẽ bị thay (Export & lưu file)
SELECT p.oid::regprocedure AS signature, pg_get_functiondef(p.oid) AS definition
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname IN ('fn_v2_compute_subscription_quote', 'create_subscription_order', 'rpc_reserve_ai_quota')
ORDER BY 1;
