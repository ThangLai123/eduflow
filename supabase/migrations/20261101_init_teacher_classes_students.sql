-- ==============================================================================
-- [BÃI BỎ / DEPRECATED] EDUFLOW MIGRATION: BẢN THẢO B1.1.1
-- File: 20261101_init_teacher_classes_students.sql
-- Trạng thái: ĐÃ ĐƯỢC CHUẨN HÓA VÀ THAY THẾ BỞI 20261101_b1_1_final_teacher_classes.sql
-- CẢNH BÁO: Vui lòng sử dụng file chính thức 20261101_b1_1_final_teacher_classes.sql
-- ==============================================================================
-- 1. MỤC TIÊU THIẾT KẾ (RATIONALE):
--    - Lưu trữ danh mục lớp học độc lập theo từng tài khoản giáo viên đăng nhập.
--    - Lưu trữ danh sách học sinh theo từng lớp học với khóa ngoại ràng buộc chặt chẽ.
--    - Chống trùng lặp tên lớp trong cùng năm học của giáo viên (UNIQUE: teacher_id, class_name, academic_year).
--    - Chống trùng mã học sinh trong cùng một lớp học (UNIQUE: class_id, student_code).
--    - Sĩ số học sinh phản ánh chính xác dữ liệu thực tế từ bảng class_students.
-- 2. BẢO MẬT ROW LEVEL SECURITY (RLS):
--    - Bật RLS trên cả 2 bảng.
--    - Giáo viên CHỈ có quyền SELECT, INSERT, UPDATE, DELETE các lớp học của chính mình (teacher_id = auth.uid()).
--    - Giáo viên CHỈ có quyền SELECT, INSERT, UPDATE, DELETE học sinh thuộc các lớp do chính mình sở hữu.
--    - Không tài khoản nào có thể chiếm quyền hoặc can thiệp học sinh của giáo viên khác.
--    - Thu hồi toàn bộ quyền từ anon / PUBLIC. Cấp quyền tối thiểu cho authenticated.
-- 3. TÍNH AN TOÀN & KHÔI PHỤC:
--    - Không xóa hoặc thay đổi bất kỳ bảng nào đang có (profiles, question_bank, exam_sets).
--    - Idempotent (sử dụng IF NOT EXISTS, DROP POLICY IF EXISTS).
--    - Không tạo bất kỳ dữ liệu mẫu (mock/demo) nào trên CSDL Production.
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

-- BƯỚC 2: TẠO BẢNG QUẢN LÝ LỚP HỌC (PUBLIC.TEACHER_CLASSES)
CREATE TABLE IF NOT EXISTS public.teacher_classes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  class_name text NOT NULL,
  grade text NOT NULL CHECK (grade ~ '^([1-9]|1[0-2])$'),
  subject text NOT NULL DEFAULT 'Toán học',
  academic_year text NOT NULL DEFAULT '2025-2026',
  teacher_name text DEFAULT 'Giáo viên bộ môn',
  linked_exams jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT uq_teacher_class_year UNIQUE (teacher_id, class_name, academic_year)
);

COMMENT ON TABLE public.teacher_classes IS 'Bảng quản lý lớp học độc lập theo từng giáo viên (EduFlow Teacher Classes)';
COMMENT ON COLUMN public.teacher_classes.id IS 'Khóa chính UUID của lớp học';
COMMENT ON COLUMN public.teacher_classes.teacher_id IS 'ID tài khoản giáo viên sở hữu lớp, liên kết trực tiếp auth.users(id)';
COMMENT ON COLUMN public.teacher_classes.class_name IS 'Tên lớp học (ví dụ: Lớp 6A, 9A, 12A1)';
COMMENT ON COLUMN public.teacher_classes.grade IS 'Khối lớp (từ 1 đến 12)';
COMMENT ON COLUMN public.teacher_classes.subject IS 'Môn học giảng dạy chính của lớp';
COMMENT ON COLUMN public.teacher_classes.academic_year IS 'Năm học (ví dụ: 2025-2026)';
COMMENT ON COLUMN public.teacher_classes.teacher_name IS 'Tên giáo viên phụ trách / bộ môn';
COMMENT ON COLUMN public.teacher_classes.linked_exams IS 'Mảng JSONB lưu danh sách bài kiểm tra đã liên kết với lớp';

-- BƯỚC 3: TẠO BẢNG DANH SÁCH HỌC SINH (PUBLIC.CLASS_STUDENTS)
CREATE TABLE IF NOT EXISTS public.class_students (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id uuid REFERENCES public.teacher_classes(id) ON DELETE CASCADE NOT NULL,
  stt integer NOT NULL DEFAULT 1 CHECK (stt > 0),
  student_code text,
  full_name text NOT NULL,
  date_of_birth text,
  gender text NOT NULL DEFAULT 'Nam' CHECK (gender IN ('Nam', 'Nữ')),
  status text NOT NULL DEFAULT 'Đang học',
  avg_score numeric(4,2) DEFAULT NULL,
  scores jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

COMMENT ON TABLE public.class_students IS 'Danh sách học sinh theo từng lớp học của giáo viên (EduFlow Class Students)';
COMMENT ON COLUMN public.class_students.id IS 'Khóa chính UUID của học sinh';
COMMENT ON COLUMN public.class_students.class_id IS 'Khóa ngoại liên kết với bảng teacher_classes(id), tự động xóa khi xóa lớp';
COMMENT ON COLUMN public.class_students.stt IS 'Số thứ tự học sinh trong danh sách lớp';
COMMENT ON COLUMN public.class_students.student_code IS 'Mã số học sinh (duy nhất trong phạm vi từng lớp)';
COMMENT ON COLUMN public.class_students.full_name IS 'Họ và tên đầy đủ của học sinh';
COMMENT ON COLUMN public.class_students.date_of_birth IS 'Ngày tháng năm sinh (định dạng dd/mm/yyyy hoặc chuỗi chuẩn)';
COMMENT ON COLUMN public.class_students.gender IS 'Giới tính: Nam hoặc Nữ';
COMMENT ON COLUMN public.class_students.status IS 'Trạng thái học sinh: Đang học, Chuyển trường, v.v.';
COMMENT ON COLUMN public.class_students.avg_score IS 'Điểm trung bình các bài kiểm tra đã chấm';
COMMENT ON COLUMN public.class_students.scores IS 'Bản đồ JSONB lưu trữ điểm số theo mã đề thi { examId: score }';

-- BƯỚC 4: THIẾT LẬP CHỈ MỤC (INDEXES) TỐI ƯU TRUY VẤN
CREATE INDEX IF NOT EXISTS idx_teacher_classes_teacher ON public.teacher_classes(teacher_id);
CREATE INDEX IF NOT EXISTS idx_teacher_classes_grade_year ON public.teacher_classes(grade, academic_year);
CREATE INDEX IF NOT EXISTS idx_class_students_class ON public.class_students(class_id);
CREATE INDEX IF NOT EXISTS idx_class_students_stt ON public.class_students(class_id, stt);

-- Ràng buộc duy nhất: Không trùng mã học sinh trong cùng 1 lớp (khi mã được nhập)
CREATE UNIQUE INDEX IF NOT EXISTS idx_class_students_unique_code 
  ON public.class_students (class_id, student_code) 
  WHERE student_code IS NOT NULL AND student_code <> '';

-- BƯỚC 5: TỰ ĐỘNG CẬP NHẬT TRƯỜNG UPDATED_AT
DROP TRIGGER IF EXISTS trg_teacher_classes_updated_at ON public.teacher_classes;
CREATE TRIGGER trg_teacher_classes_updated_at
  BEFORE UPDATE ON public.teacher_classes
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_updated_at();

DROP TRIGGER IF EXISTS trg_class_students_updated_at ON public.class_students;
CREATE TRIGGER trg_class_students_updated_at
  BEFORE UPDATE ON public.class_students
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_updated_at();

-- BƯỚC 6: BẢO MẬT ROW LEVEL SECURITY (RLS)
ALTER TABLE public.teacher_classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.class_students ENABLE ROW LEVEL SECURITY;

-- Thu hồi toàn bộ quyền từ anon / PUBLIC
REVOKE ALL ON TABLE public.teacher_classes, public.class_students FROM anon, PUBLIC;

-- Cấp quyền tối thiểu cho authenticated (giáo viên đã đăng nhập)
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.teacher_classes, public.class_students TO authenticated;

-- CHÍNH SÁCH BẢO MẬT CHO BẢNG TEACHER_CLASSES:
DROP POLICY IF EXISTS "teacher_classes_select_own" ON public.teacher_classes;
CREATE POLICY "teacher_classes_select_own"
  ON public.teacher_classes FOR SELECT
  TO authenticated
  USING (auth.uid() = teacher_id);

DROP POLICY IF EXISTS "teacher_classes_insert_own" ON public.teacher_classes;
CREATE POLICY "teacher_classes_insert_own"
  ON public.teacher_classes FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = teacher_id);

DROP POLICY IF EXISTS "teacher_classes_update_own" ON public.teacher_classes;
CREATE POLICY "teacher_classes_update_own"
  ON public.teacher_classes FOR UPDATE
  TO authenticated
  USING (auth.uid() = teacher_id)
  WITH CHECK (auth.uid() = teacher_id);

DROP POLICY IF EXISTS "teacher_classes_delete_own" ON public.teacher_classes;
CREATE POLICY "teacher_classes_delete_own"
  ON public.teacher_classes FOR DELETE
  TO authenticated
  USING (auth.uid() = teacher_id);

-- CHÍNH SÁCH BẢO MẬT CHO BẢNG CLASS_STUDENTS:
-- Học sinh được bảo vệ thông qua lớp học sở hữu bởi chính giáo viên đó
DROP POLICY IF EXISTS "class_students_select_own" ON public.class_students;
CREATE POLICY "class_students_select_own"
  ON public.class_students FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.teacher_classes
      WHERE teacher_classes.id = class_students.class_id
        AND teacher_classes.teacher_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "class_students_insert_own" ON public.class_students;
CREATE POLICY "class_students_insert_own"
  ON public.class_students FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.teacher_classes
      WHERE teacher_classes.id = class_students.class_id
        AND teacher_classes.teacher_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "class_students_update_own" ON public.class_students;
CREATE POLICY "class_students_update_own"
  ON public.class_students FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.teacher_classes
      WHERE teacher_classes.id = class_students.class_id
        AND teacher_classes.teacher_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.teacher_classes
      WHERE teacher_classes.id = class_students.class_id
        AND teacher_classes.teacher_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "class_students_delete_own" ON public.class_students;
CREATE POLICY "class_students_delete_own"
  ON public.class_students FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.teacher_classes
      WHERE teacher_classes.id = class_students.class_id
        AND teacher_classes.teacher_id = auth.uid()
    )
  );

COMMIT;

-- ==============================================================================
-- KỊCH BẢN ROLLBACK (NẾU CẦN KHÔI PHỤC TOÀN DIỆN VỀ TRẠNG THÁI CŨ)
-- ==============================================================================
-- BEGIN;
-- DROP TABLE IF EXISTS public.class_students CASCADE;
-- DROP TABLE IF EXISTS public.teacher_classes CASCADE;
-- COMMIT;
