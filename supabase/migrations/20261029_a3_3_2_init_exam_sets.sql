-- ==============================================================================
-- EDUFLOW MIGRATION: GIAI ĐOẠN A3.3.2
-- BẢNG BỘ ĐỀ KIỂM TRA (EXAM_SETS) & BẢO MẬT PHÂN QUYỀN RLS GIÁO VIÊN
-- File: 20261029_a3_3_2_init_exam_sets.sql
-- Ngày tạo: 2026-10-29
-- ==============================================================================
-- 1. MỤC TIÊU & BỐI CẢNH (RATIONALE):
--    - Khắc phục lỗi: "Could not find the table 'public.exam_sets' in the schema cache"
--      khi giáo viên nhấn "Lưu bản nháp" hoặc "Xác nhận tạo đề kiểm tra" trong ứng dụng eduflow-web.
--    - Cung cấp bảng public.exam_sets hoàn chỉnh để lưu trữ:
--      + Snapshot bất biến câu hỏi (originalQuestionId, source, snapshotCreatedAt, options, subQuestions, correctAnswer, rubric, points).
--      + Ma trận đề thi & bảng đặc tả chuẩn GDPT 2018 (matrix).
--      + Căn cứ giáo án đã bóc tách (lesson_plan_info).
--      + Trạng thái đề: 'draft' (bản nháp) hoặc 'approved' (đề kiểm tra chính thức).
-- 2. TÍNH AN TOÀN VÀ BẢO MẬT TUYỆT ĐỐI (RLS):
--    - Bật RLS: Mỗi giáo viên CHỈ CÓ QUYỀN xem, tạo, sửa, xóa bộ đề của chính mình (teacher_id = auth.uid()).
--    - Thu hồi toàn bộ quyền từ anon/PUBLIC (khách vãng lai không thể đọc hay can thiệp đề thi).
--    - Idempotent: Chạy nhiều lần an toàn, không làm mất dữ liệu hiện có nếu bảng đã tồn tại.
-- ==============================================================================

BEGIN;

-- BƯỚC 1: ĐẢM BẢO HÀM TRIGGER CẬP NHẬT THỜI GIAN ĐÃ TỒN TẠI
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at = timezone('utc'::text, now());
  RETURN NEW;
END;
$$;

-- BƯỚC 2: TẠO BẢNG PUBLIC.EXAM_SETS
CREATE TABLE IF NOT EXISTS public.exam_sets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  title text NOT NULL,
  subject text NOT NULL,
  grade text NOT NULL,
  duration_minutes integer NOT NULL DEFAULT 45 CHECK (duration_minutes > 0),
  question_format text NOT NULL DEFAULT 'mcq' CHECK (question_format IN ('mcq', 'essay', 'hybrid', 'true_false', 'short_answer')),
  total_questions integer NOT NULL DEFAULT 0 CHECK (total_questions >= 0),
  total_score numeric(5,2) NOT NULL DEFAULT 10.00 CHECK (total_score >= 0),
  variant_code text NOT NULL DEFAULT '101',
  questions jsonb NOT NULL DEFAULT '[]'::jsonb,
  matrix jsonb NOT NULL DEFAULT '[]'::jsonb,
  lesson_plan_info jsonb DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'archived')),
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

-- Thêm mô tả chi tiết cho bảng và các cột
COMMENT ON TABLE public.exam_sets IS 'Bảng lưu trữ các bộ đề kiểm tra và bản nháp do giáo viên tạo (EduFlow Exam Sets)';
COMMENT ON COLUMN public.exam_sets.id IS 'Khóa chính UUID của bộ đề (đồng bộ với ứng dụng giáo viên)';
COMMENT ON COLUMN public.exam_sets.teacher_id IS 'ID tài khoản giáo viên sở hữu đề thi, liên kết trực tiếp với auth.users(id)';
COMMENT ON COLUMN public.exam_sets.title IS 'Tiêu đề đề kiểm tra (ví dụ: Đề kiểm tra Giữa học kỳ 1 Toán 6)';
COMMENT ON COLUMN public.exam_sets.subject IS 'Môn học (ví dụ: Toán học, Ngữ văn, KHTN)';
COMMENT ON COLUMN public.exam_sets.grade IS 'Khối lớp (1 đến 12)';
COMMENT ON COLUMN public.exam_sets.duration_minutes IS 'Thời gian làm bài (phút)';
COMMENT ON COLUMN public.exam_sets.question_format IS 'Định dạng câu hỏi: mcq (trắc nghiệm), essay (tự luận), hybrid (kết hợp)';
COMMENT ON COLUMN public.exam_sets.total_questions IS 'Tổng số lượng câu hỏi trong đề';
COMMENT ON COLUMN public.exam_sets.total_score IS 'Thang điểm tổng của đề thi (mặc định 10.00đ)';
COMMENT ON COLUMN public.exam_sets.variant_code IS 'Mã đề thi (ví dụ: 101, 102)';
COMMENT ON COLUMN public.exam_sets.questions IS 'Mảng JSONB snapshot bất biến chứa toàn bộ nội dung câu hỏi, phương án, đáp án đúng, lời giải, barem rubric và ID gốc';
COMMENT ON COLUMN public.exam_sets.matrix IS 'Mảng JSONB chứa ma trận phân bố kiến thức và 4 mức độ nhận thức theo chuẩn GDPT 2018';
COMMENT ON COLUMN public.exam_sets.lesson_plan_info IS 'Đối tượng JSONB chứa thông tin giáo án căn cứ (fileName, lessonTitle, objectivesSummary)';
COMMENT ON COLUMN public.exam_sets.status IS 'Trạng thái đề: draft (bản nháp đang soạn), approved (đã duyệt chính thức), archived (lưu trữ)';
COMMENT ON COLUMN public.exam_sets.created_at IS 'Thời điểm tạo đề kiểm tra';
COMMENT ON COLUMN public.exam_sets.updated_at IS 'Thời điểm cập nhật đề kiểm tra lần cuối';

-- BƯỚC 3: PHÂN QUYỀN BẢO MẬT & THIẾT LẬP ROW LEVEL SECURITY (RLS)
ALTER TABLE public.exam_sets ENABLE ROW LEVEL SECURITY;

-- Cấp quyền thao tác cho vai trò authenticated (người dùng đã đăng nhập)
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.exam_sets TO authenticated;

-- Thu hồi toàn bộ quyền từ anon và PUBLIC (ngăn chặn rò rỉ đề thi ra ngoài)
REVOKE ALL ON TABLE public.exam_sets FROM anon, PUBLIC;

-- Xóa các chính sách cũ nếu có trước khi tạo mới
DROP POLICY IF EXISTS "Giáo viên có thể xem bộ đề của chính mình" ON public.exam_sets;
DROP POLICY IF EXISTS "Giáo viên có thể tạo bộ đề của chính mình" ON public.exam_sets;
DROP POLICY IF EXISTS "Giáo viên có thể cập nhật bộ đề của chính mình" ON public.exam_sets;
DROP POLICY IF EXISTS "Giáo viên có thể xóa bộ đề của chính mình" ON public.exam_sets;
DROP POLICY IF EXISTS "exam_sets_teacher_select" ON public.exam_sets;
DROP POLICY IF EXISTS "exam_sets_teacher_insert" ON public.exam_sets;
DROP POLICY IF EXISTS "exam_sets_teacher_update" ON public.exam_sets;
DROP POLICY IF EXISTS "exam_sets_teacher_delete" ON public.exam_sets;

-- 3.1. Chính sách SELECT: Giáo viên chỉ xem được đề thi do chính mình tạo
CREATE POLICY "exam_sets_teacher_select"
  ON public.exam_sets
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = teacher_id);

-- 3.2. Chính sách INSERT: Giáo viên chỉ thêm được đề thi gắn với ID của chính mình
CREATE POLICY "exam_sets_teacher_insert"
  ON public.exam_sets
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = teacher_id);

-- 3.3. Chính sách UPDATE: Giáo viên chỉ chỉnh sửa được đề thi thuộc sở hữu của mình
CREATE POLICY "exam_sets_teacher_update"
  ON public.exam_sets
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = teacher_id)
  WITH CHECK ((SELECT auth.uid()) = teacher_id);

-- 3.4. Chính sách DELETE: Giáo viên chỉ xóa được đề thi thuộc sở hữu của mình
CREATE POLICY "exam_sets_teacher_delete"
  ON public.exam_sets
  FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = teacher_id);

-- BƯỚC 4: TẠO CHỈ MỤC TỐI ƯU HIỆU NĂNG TRUY VẤN
CREATE INDEX IF NOT EXISTS idx_exam_sets_teacher_id ON public.exam_sets(teacher_id);
CREATE INDEX IF NOT EXISTS idx_exam_sets_status ON public.exam_sets(status);
CREATE INDEX IF NOT EXISTS idx_exam_sets_subject_grade ON public.exam_sets(subject, grade);
CREATE INDEX IF NOT EXISTS idx_exam_sets_created_at ON public.exam_sets(created_at DESC);

-- BƯỚC 5: TỰ ĐỘNG CẬP NHẬT TRƯỜNG UPDATED_AT KHI CẬP NHẬT BẢN GHI
DROP TRIGGER IF EXISTS set_exam_sets_updated_at ON public.exam_sets;
CREATE TRIGGER set_exam_sets_updated_at
  BEFORE UPDATE ON public.exam_sets
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_updated_at();

COMMIT;

-- ==============================================================================
-- LỆNH KIỂM TRA SAU KHI TRIỂN KHAI TRÊN SUPABASE:
-- SELECT table_name, column_name, data_type 
-- FROM information_schema.columns 
-- WHERE table_schema = 'public' AND table_name = 'exam_sets'
-- ORDER BY ordinal_position;
-- ==============================================================================
