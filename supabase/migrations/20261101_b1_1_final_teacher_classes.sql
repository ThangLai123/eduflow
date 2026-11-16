-- ==============================================================================
-- EDUFLOW MIGRATION: B1.1.3 CHÍNH THỨC
-- BẢNG QUẢN LÝ LỚP HỌC (TEACHER_CLASSES) VÀ DANH SÁCH HỌC SINH (CLASS_STUDENTS)
-- File: 20261101_b1_1_final_teacher_classes.sql
-- Ngày chuẩn hóa: 2026-11-01
-- Trạng thái: FILE MIGRATION CHÍNH THỨC DUY NHẤT (CHỜ QUẢN TRỊ VIÊN DUYỆT - KHÔNG TỰ CHẠY)
-- ==============================================================================
-- 1. NGUYÊN TẮC THIẾT KẾ & TÍNH NHẤT QUÁN:
--    - Bảng chính thức: public.teacher_classes và public.class_students.
--    - Tương thích 100% với mã nguồn classStorageService.ts, ClassManagementView.tsx,
--      ClassAndGradingUnifiedView.tsx và GradingView.tsx.
--    - Bãi bỏ hoàn toàn các bản thảo cũ (public.classes, public.students), không tạo 2 bộ bảng.
--    - Không DROP TABLE đã có dữ liệu. Không xóa hoặc sửa cấu trúc bảng hệ thống khác.
--    - Sĩ số lớp học được phản ánh trực tiếp từ số lượng học sinh thực tế trong class_students.
--
-- 2. BẢO MẬT & PHÂN QUYỀN (ROW LEVEL SECURITY & GRANTS):
--    - Bật RLS nghiêm ngặt trên cả 2 bảng.
--    - Giáo viên A tuyệt đối KHÔNG thể xem, tạo, sửa, xóa lớp học hay học sinh của Giáo viên B.
--    - Trigger prevent_teacher_id_tamper ngăn chặn hoàn toàn hành vi sửa đổi tài khoản chủ sở hữu lớp.
--    - RLS trên class_students kiểm tra khóa ngoại: teacher_classes.teacher_id = auth.uid().
--    - Thu hồi toàn bộ quyền từ anon / PUBLIC. Cấp quyền tối thiểu cho authenticated.
--    - Không dùng service_role trong frontend, không sửa hàm public.is_admin().
--
-- 3. TÍNH AN TOÀN KHI THI CÔNG (IDEMPOTENT & NON-DESTRUCTIVE):
--    - Sử dụng CREATE TABLE IF NOT EXISTS, CREATE INDEX IF NOT EXISTS, DROP TRIGGER/POLICY IF EXISTS.
--    - Không dùng CREATE OR REPLACE để ghi đè hàm chung handle_updated_at() nếu hàm đã tồn tại.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- BƯỚC 1: KHỞI TẠO HÀM HANDLE_UPDATED_AT AN TOÀN (CHỈ TẠO NẾU CHƯA TỒN TẠI)
-- ------------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p 
    JOIN pg_namespace n ON p.pronamespace = n.oid 
    WHERE p.proname = 'handle_updated_at' AND n.nspname = 'public'
  ) THEN
    EXECUTE '
      CREATE FUNCTION public.handle_updated_at()
      RETURNS TRIGGER
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path = public, pg_temp
      AS $func$
      BEGIN
        NEW.updated_at = timezone(''utc''::text, now());
        RETURN NEW;
      END;
      $func$;
    ';
  END IF;
END $$;

-- ------------------------------------------------------------------------------
-- BƯỚC 2: TẠO BẢNG QUẢN LÝ LỚP HỌC (PUBLIC.TEACHER_CLASSES)
-- ------------------------------------------------------------------------------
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

COMMENT ON TABLE public.teacher_classes IS 'Bảng quản lý lớp học độc lập theo từng tài khoản giáo viên (EduFlow Teacher Classes)';
COMMENT ON COLUMN public.teacher_classes.id IS 'Khóa chính UUID của lớp học';
COMMENT ON COLUMN public.teacher_classes.teacher_id IS 'ID tài khoản giáo viên sở hữu lớp, liên kết trực tiếp auth.users(id)';
COMMENT ON COLUMN public.teacher_classes.class_name IS 'Tên lớp học (ví dụ: Lớp 6A, 9A, 12A1)';
COMMENT ON COLUMN public.teacher_classes.grade IS 'Khối lớp (từ 1 đến 12)';
COMMENT ON COLUMN public.teacher_classes.subject IS 'Môn học giảng dạy chính của lớp';
COMMENT ON COLUMN public.teacher_classes.academic_year IS 'Năm học (ví dụ: 2025-2026)';
COMMENT ON COLUMN public.teacher_classes.teacher_name IS 'Họ tên giáo viên phụ trách / giáo viên chủ nhiệm';
COMMENT ON COLUMN public.teacher_classes.linked_exams IS 'Danh sách bài kiểm tra đã liên kết với lớp và trạng thái chấm điểm (JSONB)';

-- ------------------------------------------------------------------------------
-- BƯỚC 3: TẠO BẢNG DANH SÁCH HỌC SINH THEO LỚP (PUBLIC.CLASS_STUDENTS)
-- ------------------------------------------------------------------------------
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
COMMENT ON COLUMN public.class_students.student_code IS 'Mã số học sinh (duy nhất trong phạm vi từng lớp nếu có nhập)';
COMMENT ON COLUMN public.class_students.full_name IS 'Họ và tên đầy đủ của học sinh';
COMMENT ON COLUMN public.class_students.date_of_birth IS 'Ngày tháng năm sinh (định dạng dd/mm/yyyy hoặc chuỗi chuẩn)';
COMMENT ON COLUMN public.class_students.gender IS 'Giới tính: Nam hoặc Nữ';
COMMENT ON COLUMN public.class_students.status IS 'Trạng thái học tập: Đang học, Nghỉ học, Chuyển trường';
COMMENT ON COLUMN public.class_students.avg_score IS 'Điểm trung bình các bài kiểm tra đã hoàn thành';
COMMENT ON COLUMN public.class_students.scores IS 'Bản đồ JSONB lưu trữ điểm số theo từng mã bài thi { examId: score }';

-- ------------------------------------------------------------------------------
-- BƯỚC 4: THIẾT LẬP CHỈ MỤC (INDEXES) TỐI ƯU HIỆU NĂNG TRUY VẤN
-- ------------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_teacher_classes_teacher ON public.teacher_classes(teacher_id);
CREATE INDEX IF NOT EXISTS idx_teacher_classes_grade_year ON public.teacher_classes(grade, academic_year);
CREATE INDEX IF NOT EXISTS idx_class_students_class ON public.class_students(class_id);
CREATE INDEX IF NOT EXISTS idx_class_students_stt ON public.class_students(class_id, stt);

-- Ràng buộc duy nhất: Không cho phép trùng mã học sinh trong cùng 1 lớp (khi mã tồn tại)
CREATE UNIQUE INDEX IF NOT EXISTS idx_class_students_unique_code 
  ON public.class_students (class_id, student_code) 
  WHERE student_code IS NOT NULL AND student_code <> '';

-- ------------------------------------------------------------------------------
-- BƯỚC 5: BẢO VỆ CHỦ SỞ HỮU LỚP HỌC (CHỐNG SỬA TEACHER_ID TRÁI PHÉP)
-- ------------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p 
    JOIN pg_namespace n ON p.pronamespace = n.oid 
    WHERE p.proname = 'prevent_teacher_id_tamper' AND n.nspname = 'public'
  ) THEN
    EXECUTE '
      CREATE FUNCTION public.prevent_teacher_id_tamper()
      RETURNS TRIGGER
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path = public, pg_temp
      AS $func$
      BEGIN
        IF NEW.teacher_id <> OLD.teacher_id THEN
          RAISE EXCEPTION ''Bảo mật EduFlow: Không được phép thay đổi tài khoản chủ sở hữu lớp học (teacher_id)!'';
        END IF;
        RETURN NEW;
      END;
      $func$;
    ';
  END IF;
END $$;

DROP TRIGGER IF EXISTS trg_prevent_teacher_id_tamper ON public.teacher_classes;
CREATE TRIGGER trg_prevent_teacher_id_tamper
  BEFORE UPDATE OF teacher_id ON public.teacher_classes
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_teacher_id_tamper();

-- ------------------------------------------------------------------------------
-- BƯỚC 6: TỰ ĐỘNG CẬP NHẬT CỘT UPDATED_AT
-- ------------------------------------------------------------------------------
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

-- ------------------------------------------------------------------------------
-- BƯỚC 7: THIẾT LẬP BẢO MẬT ROW LEVEL SECURITY (RLS) VÀ CẤP QUYỀN (GRANTS)
-- ------------------------------------------------------------------------------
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
-- Học sinh được bảo vệ nghiêm ngặt dựa theo lớp học thuộc quyền sở hữu của giáo viên đó
DROP POLICY IF EXISTS "class_students_select_own" ON public.class_students;
CREATE POLICY "class_students_select_own"
  ON public.class_students FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.teacher_classes tc
      WHERE tc.id = class_students.class_id
        AND tc.teacher_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "class_students_insert_own" ON public.class_students;
CREATE POLICY "class_students_insert_own"
  ON public.class_students FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.teacher_classes tc
      WHERE tc.id = class_students.class_id
        AND tc.teacher_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "class_students_update_own" ON public.class_students;
CREATE POLICY "class_students_update_own"
  ON public.class_students FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.teacher_classes tc
      WHERE tc.id = class_students.class_id
        AND tc.teacher_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.teacher_classes tc
      WHERE tc.id = class_students.class_id
        AND tc.teacher_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "class_students_delete_own" ON public.class_students;
CREATE POLICY "class_students_delete_own"
  ON public.class_students FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.teacher_classes tc
      WHERE tc.id = class_students.class_id
        AND tc.teacher_id = auth.uid()
    )
  );

COMMIT;

-- ==============================================================================
-- BƯỚC 8: CÂU LỆNH KIỂM TRA NGHIỆM THU SAU MIGRATION (VERIFICATION COMMANDS)
-- Thầy/Cô hoặc Quản trị viên có thể chạy các câu lệnh dưới đây trong Supabase SQL Editor
-- để nghiệm thu sau khi chạy file migration:
-- ==============================================================================

-- 1. Kiểm tra 2 bảng đã được tạo thành công trong schema public
SELECT table_name, table_type 
FROM information_schema.tables 
WHERE table_schema = 'public' 
  AND table_name IN ('teacher_classes', 'class_students');

-- 2. Kiểm tra RLS đã được bật (rowsecurity = true)
SELECT tablename, rowsecurity 
FROM pg_tables 
WHERE schemaname = 'public' 
  AND tablename IN ('teacher_classes', 'class_students');

-- 3. Kiểm tra các Policies RLS đã được kích hoạt đầy đủ (8 policies)
SELECT tablename, policyname, permissive, roles, cmd, qual, with_check 
FROM pg_policies 
WHERE schemaname = 'public' 
  AND tablename IN ('teacher_classes', 'class_students')
ORDER BY tablename, cmd;

-- 4. Kiểm tra các Trigger bảo mật và cập nhật thời gian
SELECT trigger_name, event_manipulation, event_object_table, action_statement 
FROM information_schema.triggers 
WHERE event_object_schema = 'public' 
  AND event_object_table IN ('teacher_classes', 'class_students');

-- 5. Kiểm tra các Index và Unique Constraint
SELECT indexname, indexdef 
FROM pg_indexes 
WHERE schemaname = 'public' 
  AND tablename IN ('teacher_classes', 'class_students');

-- ==============================================================================
-- HƯỚNG DẪN ROLLBACK AN TOÀN (SAFE ROLLBACK GUIDE)
-- CẢNH BÁO: Chỉ thực hiện khi cần hoàn tác toàn bộ migration trong trường hợp có lỗi.
-- Lệnh dưới đây KHÔNG tự động thực thi.
-- ==============================================================================
-- BEGIN;
-- -- 1. Gỡ bỏ các chính sách RLS
-- DROP POLICY IF EXISTS "class_students_select_own" ON public.class_students;
-- DROP POLICY IF EXISTS "class_students_insert_own" ON public.class_students;
-- DROP POLICY IF EXISTS "class_students_update_own" ON public.class_students;
-- DROP POLICY IF EXISTS "class_students_delete_own" ON public.class_students;
-- DROP POLICY IF EXISTS "teacher_classes_select_own" ON public.teacher_classes;
-- DROP POLICY IF EXISTS "teacher_classes_insert_own" ON public.teacher_classes;
-- DROP POLICY IF EXISTS "teacher_classes_update_own" ON public.teacher_classes;
-- DROP POLICY IF EXISTS "teacher_classes_delete_own" ON public.teacher_classes;
--
-- -- 2. Gỡ bỏ Trigger
-- DROP TRIGGER IF EXISTS trg_prevent_teacher_id_tamper ON public.teacher_classes;
-- DROP TRIGGER IF EXISTS trg_teacher_classes_updated_at ON public.teacher_classes;
-- DROP TRIGGER IF EXISTS trg_class_students_updated_at ON public.class_students;
--
-- -- 3. Xóa các bảng theo thứ tự khóa ngoại (chỉ thực hiện nếu chưa có dữ liệu quan trọng)
-- -- DROP TABLE IF EXISTS public.class_students CASCADE;
-- -- DROP TABLE IF EXISTS public.teacher_classes CASCADE;
-- COMMIT;
