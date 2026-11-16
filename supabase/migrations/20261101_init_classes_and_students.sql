-- ==============================================================================
-- [BÃI BỎ / DEPRECATED] EDUFLOW MIGRATION: BẢN THẢO CŨ LỚP HỌC & HỌC SINH
-- File: 20261101_init_classes_and_students.sql
-- Trạng thái: ĐÃ BỊ THAY THẾ HOÀN TOÀN BỞI 20261101_b1_1_final_teacher_classes.sql
-- CẢNH BÁO: KHÔNG CHẠY FILE NÀY!
-- LÝ DO:
--   1. Bản này định nghĩa bảng public.classes và public.students, gây trùng lặp
--      nghiệp vụ với bảng chuẩn hóa public.teacher_classes và public.class_students.
--   2. Không khớp với schema mà classStorageService.ts và frontend đang truy vấn.
--   3. Thiếu trigger chống sửa đổi chủ sở hữu lớp (prevent_teacher_id_tamper)
--      và thiếu unique index chống trùng mã học sinh theo lớp.
-- Toàn bộ nội dung chính thức được quy tụ tại: 20261101_b1_1_final_teacher_classes.sql
-- ==============================================================================

BEGIN;

-- BƯỚC 1: BẢNG LỚP HỌC (PUBLIC.CLASSES)
CREATE TABLE IF NOT EXISTS public.classes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  name text NOT NULL,
  grade text NOT NULL CHECK (grade ~ '^([1-9]|1[0-2])$'),
  school_year text NOT NULL DEFAULT '2025-2026',
  subject text NOT NULL DEFAULT 'Toán học',
  teacher_name text DEFAULT 'Giáo viên bộ môn',
  student_count integer NOT NULL DEFAULT 0 CHECK (student_count >= 0),
  linked_exams jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

COMMENT ON TABLE public.classes IS 'Bảng quản lý lớp học của giáo viên EduFlow';
COMMENT ON COLUMN public.classes.id IS 'Khóa chính UUID của lớp học';
COMMENT ON COLUMN public.classes.teacher_id IS 'ID tài khoản giáo viên sở hữu lớp, liên kết auth.users(id)';
COMMENT ON COLUMN public.classes.name IS 'Tên lớp học (ví dụ: Lớp 6A1, 9A, 12A1)';
COMMENT ON COLUMN public.classes.grade IS 'Khối lớp (1 đến 12)';
COMMENT ON COLUMN public.classes.linked_exams IS 'Danh sách bài kiểm tra đã liên kết với lớp dạng JSONB';

-- BƯỚC 2: BẢNG HỌC SINH (PUBLIC.STUDENTS)
CREATE TABLE IF NOT EXISTS public.students (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id uuid REFERENCES public.classes(id) ON DELETE CASCADE NOT NULL,
  teacher_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  stt integer NOT NULL CHECK (stt > 0),
  student_code text,
  name text NOT NULL,
  gender text NOT NULL DEFAULT 'Nam' CHECK (gender IN ('Nam', 'Nữ')),
  dob text,
  avg_score numeric(4,2) DEFAULT NULL,
  scores jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'Đang học',
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  UNIQUE (class_id, stt)
);

COMMENT ON TABLE public.students IS 'Danh sách học sinh theo lớp và điểm số các kỳ kiểm tra';
COMMENT ON COLUMN public.students.scores IS 'Bản đồ JSONB lưu trữ điểm số theo từng examId { examId: score }';

-- BƯỚC 3: THIẾT LẬP CHỈ MỤC (INDEXES)
CREATE INDEX IF NOT EXISTS idx_classes_teacher ON public.classes(teacher_id);
CREATE INDEX IF NOT EXISTS idx_classes_grade ON public.classes(grade, school_year);
CREATE INDEX IF NOT EXISTS idx_students_class ON public.students(class_id, stt);
CREATE INDEX IF NOT EXISTS idx_students_teacher ON public.students(teacher_id);

-- BƯỚC 4: THIẾT LẬP BẢO MẬT ROW LEVEL SECURITY (RLS)
ALTER TABLE public.classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;

-- Thu hồi quyền từ anon và PUBLIC
REVOKE ALL ON TABLE public.classes, public.students FROM anon, PUBLIC;

-- Cấp quyền cho authenticated (người dùng đã xác thực)
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.classes, public.students TO authenticated;

-- Chính sách RLS cho classes
DROP POLICY IF EXISTS "classes_teacher_all" ON public.classes;
CREATE POLICY "classes_teacher_all"
  ON public.classes FOR ALL
  TO authenticated
  USING ((SELECT auth.uid()) = teacher_id)
  WITH CHECK ((SELECT auth.uid()) = teacher_id);

-- Chính sách RLS cho students
DROP POLICY IF EXISTS "students_teacher_all" ON public.students;
CREATE POLICY "students_teacher_all"
  ON public.students FOR ALL
  TO authenticated
  USING ((SELECT auth.uid()) = teacher_id)
  WITH CHECK ((SELECT auth.uid()) = teacher_id);

COMMIT;
