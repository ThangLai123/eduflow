-- ==============================================================================
-- EDUFLOW V2 – PHASE 06B – PROPOSED MIGRATION 12 (CHƯA ÁP DỤNG PRODUCTION!)
-- FILE: supabase/migrations/proposed/20261126_12_v2_phase06b_performance_indexes.sql
-- MỤC ĐÍCH: Bổ sung đúng 5 composite/partial index còn thiếu được xác nhận từ
--           audit `pg_indexes` chỉ đọc trên Production (xjwzlynfkjnzuwuwgvgt)
--           ngày 26/11/2026 để tối ưu truy vấn ở quy mô 1.000 - 10.000 giáo viên.
-- ==============================================================================
-- TRẠNG THÁI: PROPOSED – KHÔNG TỰ CHẠY TRÊN PRODUCTION KHI CHƯA ĐƯỢC CHỦ DỰ ÁN DUYỆT.
-- NGUYÊN TẮC AN TOÀN:
--   - Chỉ dùng CREATE INDEX IF NOT EXISTS (không thay đổi schema, không khóa dữ liệu lâu;
--     nếu chạy ngoài transaction block trên Production lớn có thể đổi sang CONCURRENTLY).
--   - Không trùng lặp với bất kỳ index hiện có nào trong Production.
--   - Không sửa RLS, không sửa RPC, không sửa dữ liệu subscription/payment.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- A. PREFLIGHT CHECK (Chạy chỉ đọc trước khi áp dụng)
-- ------------------------------------------------------------------------------
-- SELECT tablename, indexname
-- FROM pg_indexes
-- WHERE schemaname = 'public'
--   AND indexname IN (
--     'idx_ai_usage_status_created',
--     'idx_ai_usage_feature_created',
--     'idx_eduflow_qb_teacher_subject_grade',
--     'idx_teacher_materials_owner_type_status_updated',
--     'idx_sub_entitlement_overrides_active_expires'
--   );

BEGIN;

-- 1. Tăng tốc kiểm tra reservation AI bị treo (>10 phút) & nhật ký lỗi trên Admin System Health
CREATE INDEX IF NOT EXISTS idx_ai_usage_status_created
  ON public.ai_usage (usage_status, created_at DESC);

-- 2. Tăng tốc thống kê AI Usage theo chức năng & khoảng ngày ở quy mô >100k dòng
CREATE INDEX IF NOT EXISTS idx_ai_usage_feature_created
  ON public.ai_usage (feature_code, created_at DESC);

-- 3. Tăng tốc truy vấn ngân hàng câu hỏi cá nhân (fetchPersonalQuestions) — hiện chưa có index theo teacher_id
CREATE INDEX IF NOT EXISTS idx_eduflow_qb_teacher_subject_grade
  ON public.question_bank (teacher_id, subject, grade, created_at DESC)
  WHERE teacher_id IS NOT NULL;

-- 4. Tăng tốc lọc Kho học liệu theo (owner_user_id, material_type, status, updated_at DESC)
CREATE INDEX IF NOT EXISTS idx_teacher_materials_owner_type_status_updated
  ON public.teacher_materials (owner_user_id, material_type, status, updated_at DESC);

-- 5. Tăng tốc liệt kê quyền tạm thời đang hiệu lực trong Admin
CREATE INDEX IF NOT EXISTS idx_sub_entitlement_overrides_active_expires
  ON public.subscription_entitlement_overrides (expires_at DESC)
  WHERE revoked_at IS NULL;

COMMIT;

-- ------------------------------------------------------------------------------
-- B. VERIFICATION QUERY (Chạy chỉ đọc sau khi áp dụng)
-- ------------------------------------------------------------------------------
-- SELECT tablename, indexname, indexdef
-- FROM pg_indexes
-- WHERE schemaname = 'public'
--   AND indexname IN (
--     'idx_ai_usage_status_created',
--     'idx_ai_usage_feature_created',
--     'idx_eduflow_qb_teacher_subject_grade',
--     'idx_teacher_materials_owner_type_status_updated',
--     'idx_sub_entitlement_overrides_active_expires'
--   )
-- ORDER BY tablename, indexname;

-- ------------------------------------------------------------------------------
-- C. ROLLBACK SCRIPT (An toàn 100%, không mất dữ liệu)
-- ------------------------------------------------------------------------------
-- DROP INDEX IF EXISTS public.idx_ai_usage_status_created;
-- DROP INDEX IF EXISTS public.idx_ai_usage_feature_created;
-- DROP INDEX IF EXISTS public.idx_eduflow_qb_teacher_subject_grade;
-- DROP INDEX IF EXISTS public.idx_teacher_materials_owner_type_status_updated;
-- DROP INDEX IF EXISTS public.idx_sub_entitlement_overrides_active_expires;
