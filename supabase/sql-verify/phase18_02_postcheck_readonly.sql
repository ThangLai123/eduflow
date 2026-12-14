-- ==============================================================================
-- MIGRATION 18 – KIỂM TRA SAU KHI CHẠY (CHỈ ĐỌC)
-- ==============================================================================

-- [Q1] 7 bảng mới, RLS bật. Kỳ vọng: 7 dòng rls = true
SELECT c.relname, c.relrowsecurity AS rls FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relname IN ('referral_codes','referral_attributions','reward_ledger','affiliate_accounts',
  'affiliate_commissions','affiliate_payouts','growth_events') ORDER BY 1;

-- [Q2] Mọi chương trình mới đang TẮT. Kỳ vọng: referral=false, feedback=false, affiliate=false
SELECT value -> 'referral' ->> 'enabled' AS referral, value -> 'feedback_reward' ->> 'enabled' AS feedback,
       value -> 'affiliate' ->> 'enabled' AS affiliate
FROM public.system_settings WHERE key = 'growth_programs';

-- [Q3] Mã đề xuất ở trạng thái draft. Kỳ vọng: 6 dòng status = 'draft' (trừ mã đã có từ trước – xem P2)
SELECT code, program_key, status, discount_value, applicable_scopes, conditions
FROM public.promotions WHERE program_key IS NOT NULL ORDER BY program_key;

-- [Q4] Số liệu mốc (so với P3): chỉ promotions tăng thêm đúng số mã seed mới
SELECT 'promotions' t, count(*) FROM public.promotions
UNION ALL SELECT 'promotion_redemptions', count(*) FROM public.promotion_redemptions
UNION ALL SELECT 'payment_orders', count(*) FROM public.payment_orders
UNION ALL SELECT 'user_subscriptions', count(*) FROM public.user_subscriptions
UNION ALL SELECT 'faq_items', count(*) FROM public.faq_items;

-- [Q5] Quyền: người dùng không đọc trực tiếp bảng mới; RPC giáo viên/Admin đúng vai trò
-- Kỳ vọng: auth_select_reward=false, anon_offers=false, auth_offers=true, auth_process=false
SELECT
  has_table_privilege('authenticated', 'public.reward_ledger', 'SELECT') AS auth_select_reward,
  has_function_privilege('anon', 'public.get_my_offers()', 'EXECUTE') AS anon_offers,
  has_function_privilege('authenticated', 'public.get_my_offers()', 'EXECUTE') AS auth_offers,
  has_function_privilege('authenticated', 'public.fn_v2_growth_process_activation(uuid)', 'EXECUTE') AS auth_process;

-- [Q6] Trigger tăng trưởng đã gắn. Kỳ vọng: 2 dòng
SELECT tgname FROM pg_trigger WHERE tgname IN ('trg_v2_growth_on_activation', 'trg_v2_growth_on_refund');

-- [Q7] Báo giá cá nhân vẫn hoạt động & chưa có ưu đãi active mới (chạy với 1 tài khoản Admin đăng nhập trong ứng dụng,
--      hoặc bỏ qua): SELECT public.get_my_upgrade_quote('basic','monthly',NULL,'personal');
