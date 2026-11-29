-- ==============================================================================
-- EDUFLOW V2 – PHASE 02A – MIGRATION 04 (SEED)
-- FILE: supabase/migrations/20261120_04_v2_seed_plans_and_features.sql
-- MỤC ĐÍCH: Nạp dữ liệu chuẩn cho 3 gói FREE / BASIC / PLUS và 14 mã quyền theo
--           Ma trận Phase 01 (docs/EDUFLOW_V2_PLAN_MATRIX.md).
-- ==============================================================================
-- LƯU Ý QUAN TRỌNG:
-- 1. Idempotent (ON CONFLICT DO NOTHING): Chạy lại an toàn, KHÔNG ghi đè giá
--    hoặc hạn mức nếu Admin đã cấu hình về sau.
-- 2. BASIC và PLUS để price_monthly_vnd = NULL, price_yearly_vnd = NULL,
--    is_purchasable = false (chưa chốt giá & chưa mở bán).
-- 3. Hạn mức AI (BASIC: 8/ngày, 40/tháng; PLUS: 25/ngày, 180/tháng) là cấu hình
--    thử nghiệm theo Phase 01, chưa áp khóa lên người dùng V1.
-- 4. KHÔNG tự tạo bản ghi user_subscriptions cho tài khoản cũ.
-- ==============================================================================

BEGIN;

-- ==============================================================================
-- 1. SEED 3 GÓI DỊCH VỤ (FREE / BASIC / PLUS)
-- ==============================================================================
INSERT INTO public.subscription_plans (
  code,
  name,
  description,
  tier_level,
  price_monthly_vnd,
  price_yearly_vnd,
  is_public,
  is_purchasable,
  ai_daily_limit,
  ai_monthly_limit,
  limits_json
)
VALUES
  (
    'free',
    'FREE',
    'Công cụ cơ bản: Nhập điểm nhanh, quản lý lớp học, tổng hợp và phân tích dữ liệu.',
    0,
    0,
    0,
    true,
    false,
    0,
    0,
    '{"rate_limit_per_minute": 0, "notes": "Không bao gồm chức năng gọi AI trả phí"}'::jsonb
  ),
  (
    'basic',
    'BASIC',
    'Hỗ trợ chuẩn bị bài dạy: Toàn bộ gói FREE + AI dự thảo giáo án theo tiết, kế hoạch dạy học theo tuần và kho giáo án cá nhân.',
    1,
    NULL,
    NULL,
    true,
    false,
    8,
    40,
    '{"rate_limit_per_minute": 3, "preliminary_config": true, "notes": "Cấu hình hạn mức thử nghiệm Phase 01, chưa chốt giá thương mại"}'::jsonb
  ),
  (
    'plus',
    'PLUS',
    'Trợ lý giảng dạy nâng cao: Toàn bộ gói BASIC + nội dung thuyết giảng, câu hỏi hỏi đáp nhanh, tạo đề kiểm tra nhanh và ngân hàng câu hỏi & đề thi.',
    2,
    NULL,
    NULL,
    true,
    false,
    25,
    180,
    '{"rate_limit_per_minute": 5, "preliminary_config": true, "notes": "Cấu hình hạn mức thử nghiệm Phase 01, chưa chốt giá thương mại"}'::jsonb
  )
ON CONFLICT (code) DO NOTHING;

-- ==============================================================================
-- 2. SEED 14 MÃ QUYỀN THEO ĐÚNG TẦNG GÓI GIỚI THIỆU (KẾ THỪA LŨY TIẾN KHÔNG TRÙNG)
-- ==============================================================================
-- FREE (tier_level = 0): 6 quyền cơ bản
INSERT INTO public.plan_features (plan_id, feature_code, enabled)
SELECT sp.id, f.feature_code, true
FROM public.subscription_plans sp
CROSS JOIN (
  VALUES
    ('grading.quick_entry'),
    ('grading.excel_export'),
    ('classes.manage'),
    ('analytics.view'),
    ('analytics.import'),
    ('analytics.export')
) AS f(feature_code)
WHERE sp.code = 'free'
ON CONFLICT (plan_id, feature_code) DO NOTHING;

-- BASIC (tier_level = 1): 4 quyền chuẩn bị bài dạy (kế thừa tự động toàn bộ FREE)
INSERT INTO public.plan_features (plan_id, feature_code, enabled)
SELECT sp.id, f.feature_code, true
FROM public.subscription_plans sp
CROSS JOIN (
  VALUES
    ('lesson_plan.create_period'),
    ('lesson_plan.create_weekly'),
    ('lesson_plan.edit'),
    ('lesson_plan.export')
) AS f(feature_code)
WHERE sp.code = 'basic'
ON CONFLICT (plan_id, feature_code) DO NOTHING;

-- PLUS (tier_level = 2): 4 quyền trợ lý giảng dạy & đánh giá (kế thừa tự động toàn bộ BASIC + FREE)
INSERT INTO public.plan_features (plan_id, feature_code, enabled)
SELECT sp.id, f.feature_code, true
FROM public.subscription_plans sp
CROSS JOIN (
  VALUES
    ('lecture.generate'),
    ('quick_questions.generate'),
    ('assessment.generate'),
    ('question_bank.compose')
) AS f(feature_code)
WHERE sp.code = 'plus'
ON CONFLICT (plan_id, feature_code) DO NOTHING;

COMMIT;
