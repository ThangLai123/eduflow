-- ==============================================================================
-- EDUFLOW – ĐỀ XUẤT MIGRATION TỐI THIỂU (CHƯA CHẠY – CẦN CHỦ DỰ ÁN DUYỆT)
-- File: supabase/migrations/proposed/20261115_exam_draft_versioning.sql
-- Mục đích: Bổ sung metadata phục vụ bản nháp cá nhân và phát hiện xung đột.
-- ==============================================================================
-- BỐI CẢNH
--   Hệ thống hiện tại đã có đủ năng lực lưu đề cá nhân trong public.exam_sets:
--     - Nội dung câu hỏi snapshot: cột jsonb `questions`  (đã có)
--     - Ma trận đề:                cột jsonb `matrix`     (đã có)
--     - Trạng thái draft/approved: cột `status`           (đã có)
--     - Khóa lạc quan:             cột `updated_at` + trigger (đã có)
--     - RLS theo teacher_id:       4 policy cho select/insert/update/delete (đã có)
--   => KHÔNG bắt buộc phải chạy migration này để tính năng hoạt động.
--      Phiên bản hiện tại lưu revision/parentExamId trong lesson_plan_info -> _eduflow.
--
--   Migration dưới đây CHỈ hữu ích nếu muốn:
--     1. Truy vấn/lọc theo revision và quan hệ bản sao bằng SQL (index, view, báo cáo).
--     2. Ràng buộc CHECK ở tầng CSDL thay vì chỉ kiểm tra phía ứng dụng.
--     3. Lưu thời điểm đồng bộ gần nhất của từng thiết bị (audit nhẹ).
--
--   AN TOÀN: chỉ ADD COLUMN IF NOT EXISTS + CREATE INDEX IF NOT EXISTS.
--   Không DROP, không UPDATE dữ liệu hiện có, không đổi kiểu cột.
-- ==============================================================================

-- BEGIN;

-- 1. Thêm cột phiên bản nội dung (mặc định 1 cho mọi bản ghi cũ)
-- ALTER TABLE public.exam_sets
--   ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1;

-- 2. Thêm cột liên kết bản sao (NULL nếu là đề gốc)
-- ALTER TABLE public.exam_sets
--   ADD COLUMN IF NOT EXISTS parent_exam_id uuid
--     REFERENCES public.exam_sets(id) ON DELETE SET NULL;

-- 3. Ràng buộc phiên bản hợp lệ
-- ALTER TABLE public.exam_sets
--   DROP CONSTRAINT IF EXISTS exam_sets_revision_check;
-- ALTER TABLE public.exam_sets
--   ADD CONSTRAINT exam_sets_revision_check CHECK (revision >= 1);

-- 4. Chỉ mục phục vụ thư viện đề cá nhân (lọc theo giáo viên + trạng thái + thời gian)
-- CREATE INDEX IF NOT EXISTS idx_exam_sets_teacher_status_updated
--   ON public.exam_sets(teacher_id, status, updated_at DESC);

-- 5. Chỉ mục phục vụ thống kê bản sao
-- CREATE INDEX IF NOT EXISTS idx_exam_sets_parent
--   ON public.exam_sets(parent_exam_id)
--   WHERE parent_exam_id IS NOT NULL;

-- COMMIT;

-- ==============================================================================
-- GHI CHÚ VỀ RLS HIỆN CÓ (đã đủ cho yêu cầu phân quyền – không cần sửa)
--   Migration 20261029_a3_3_2_init_exam_sets.sql đã tạo:
--     - exam_sets_teacher_select : USING ((SELECT auth.uid()) = teacher_id)
--     - exam_sets_teacher_insert : WITH CHECK ((SELECT auth.uid()) = teacher_id)
--     - exam_sets_teacher_update : USING + WITH CHECK teacher_id = auth.uid()
--     - exam_sets_teacher_delete : USING teacher_id = auth.uid()
--     - REVOKE ALL FROM anon, PUBLIC ; GRANT ... TO authenticated
--   => Giáo viên A không thể đọc/sửa/xóa đề của giáo viên B ở tầng CSDL,
--      không phụ thuộc vào bộ lọc phía frontend.
-- ==============================================================================

-- ==============================================================================
-- KIỂM TRA SAU KHI CHẠY (thủ công trong SQL Editor)
-- ==============================================================================
-- SELECT table_name, column_name, data_type, column_default
-- FROM information_schema.columns
-- WHERE table_schema = 'public' AND table_name = 'exam_sets'
-- ORDER BY ordinal_position;
--
-- SELECT policyname, cmd, qual, with_check
-- FROM pg_policies
-- WHERE schemaname = 'public' AND tablename = 'exam_sets';
-- ==============================================================================
