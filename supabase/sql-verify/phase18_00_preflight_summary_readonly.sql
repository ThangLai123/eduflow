-- ==============================================================================
-- MIGRATION 18 – KIỂM TRA TRƯỚC, BẢN GỘP 1 DÒNG (CHỈ ĐỌC)
-- Dùng khi SQL Editor chỉ hiện kết quả câu cuối. Kỳ vọng:
--   mig17 = true · feedback_ok = true · mig18 = false
--   bad_setting_keys = 0 · overrides_over_48h = 0 · bad_faq_rows = 0 · bad_promo_audience = 0 · bad_log_modules = 0
--   existing_codes = NULL hoặc danh sách mã đã có (migration sẽ không tạo trùng)
-- ==============================================================================
SELECT
  to_regclass('public.subscription_group_plans') IS NOT NULL AS mig17,
  (to_regclass('public.teacher_feedback') IS NOT NULL
   AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'teacher_feedback' AND column_name = 'teacher_id')
   AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'teacher_feedback' AND column_name = 'id')) AS feedback_ok,
  to_regclass('public.reward_ledger') IS NOT NULL AS mig18,
  (SELECT count(*) FROM public.system_settings WHERE key NOT IN (
     'system_name', 'support_email', 'contact_info', 'maintenance_notice', 'maintenance_enabled', 'short_intro',
     'plans_visibility', 'order_creation_enabled', 'group_membership_policy', 'ai_personal_rate_limits', 'growth_programs')) AS bad_setting_keys,
  (SELECT count(*) FROM public.subscription_entitlement_overrides WHERE expires_at > starts_at + interval '48 hours') AS overrides_over_48h,
  (SELECT count(*) FROM public.faq_items WHERE category NOT IN (
     'account', 'grading', 'classes', 'lesson_plan_ai', 'teaching_assistant', 'plans', 'payment', 'renewal', 'ai_quota',
     'export', 'data_security', 'ocr', 'voice', 'analytics', 'exam', 'group', 'promotions', 'referral', 'affiliate')
     OR char_length(trim(answer)) < 5 OR char_length(answer) > 3000) AS bad_faq_rows,
  (SELECT count(*) FROM public.promotions WHERE target_audience NOT IN (
     'all_eligible', 'new_customers', 'same_plan_renewal', 'plan_upgrade', 'returning_expired', 'specific_users',
     'referred_first_purchase')) AS bad_promo_audience,
  (SELECT count(DISTINCT module) FROM public.admin_activity_logs WHERE module NOT IN (
     'plans', 'promotions', 'announcements', 'faq', 'settings', 'subscriptions', 'orders', 'feedback',
     'trial_anti_abuse', 'groups', 'growth')) AS bad_log_modules,
  (SELECT string_agg(code || ':' || status, ', ') FROM public.promotions
   WHERE upper(code) IN ('WELCOME20', 'GROUP10', 'UPGRADE10', 'RENEW10', 'COMEBACK15')) AS existing_codes,
  (SELECT count(*) FROM public.promotions) AS promotions,
  (SELECT count(*) FROM public.promotion_redemptions) AS redemptions,
  (SELECT count(*) FROM public.payment_orders) AS orders,
  (SELECT count(*) FROM public.user_subscriptions) AS subscriptions,
  (SELECT count(*) FROM public.faq_items) AS faq_items,
  (SELECT count(*) FROM public.teacher_feedback) AS feedback_rows;
