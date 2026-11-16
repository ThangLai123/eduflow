-- ==============================================================================
-- EDUFLOW MIGRATION B1.2.1: 20261102_b1_2_safe_education_level.sql
-- TÊN MIGRATION: RÀ SOÁT VÀ CHUẨN HÓA AN TOÀN CẤP HỌC CHO BẢNG PROFILES
-- Ngày tạo: 2026-11-02
-- Tác giả: Senior Full-stack Engineer (React, TypeScript, Supabase Auth, PostgreSQL, RLS)
--
-- NGUYÊN TẮC AN TOÀN BẮT BUỘC TRƯỚC KHI CHẠY TRÊN SUPABASE PRODUCTION:
-- 1. TUYỆT ĐỐI KHÔNG tự động chạy script này từ CLI/CI/CD lên Production.
-- 2. Chỉ thực hiện khi Quản trị viên chủ động chạy trong Supabase SQL Editor.
-- 3. KHÔNG DROP/CREATE lại trigger `on_auth_user_created` trên auth.users (tránh mất quyền,
--    tránh race condition, tận dụng cơ chế CREATE OR REPLACE FUNCTION cập nhật in-place).
-- 4. BẢO VỆ CHỐNG LỖI ĐĂNG KÝ: Dữ liệu raw_user_meta_data->>'education_level' được kiểm tra
--    qua CASE/WHEN trước khi ghi; nếu giá trị không hợp lệ hoặc thiếu thì gán NULL an toàn,
--    không bao giờ để lỗi CHECK constraint làm sập phiên đăng ký tài khoản Auth của giáo viên.
-- 5. BẢO TOÀN 100% DỮ LIỆU: Cho phép NULL cho tài khoản cũ; không sửa teacher_classes,
--    không sửa class_students, không ảnh hưởng quyền quản trị của EduFlow Bank Admin.
-- 6. ROLLBACK AN TOÀN: Rollback mặc định KHÔNG DROP COLUMN để tránh mất dữ liệu thực tế.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- BƯỚC 1: BỔ SUNG CỘT education_level VÀO BẢNG public.profiles (AN TOÀN & IDEMPOTENT)
-- ------------------------------------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS education_level text;

-- ------------------------------------------------------------------------------
-- BƯỚC 2: THIẾT LẬP RÀNG BUỘC CHECK (CHỈ CHẤP NHẬN 3 MÃ CHUẨN HOẶC NULL)
-- Mã hợp lệ:
--   - 'primary': Tiểu học (Lớp 1-5)
--   - 'lower_secondary': Trung học cơ sở (Lớp 6-9)
--   - 'upper_secondary': Trung học phổ thông (Lớp 10-12)
--   - NULL: Hợp lệ đối với tài khoản cũ chưa chọn cấp học
-- ------------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint 
    WHERE conname = 'profiles_education_level_check'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_education_level_check
      CHECK (education_level IS NULL OR education_level IN ('primary', 'lower_secondary', 'upper_secondary'));
  END IF;
END $$;

-- ------------------------------------------------------------------------------
-- BƯỚC 3: MÔ TẢ Ý NGHĨA DỮ LIỆU CỦA CỘT
-- ------------------------------------------------------------------------------
COMMENT ON COLUMN public.profiles.education_level IS 
  'Cấp học đang giảng dạy chính của giáo viên: primary (Tiểu học: Lớp 1-5), lower_secondary (THCS: Lớp 6-9), upper_secondary (THPT: Lớp 10-12). Cho phép NULL đối với tài khoản cũ chưa hoàn thiện hồ sơ.';

-- ------------------------------------------------------------------------------
-- BƯỚC 4: TẠO CHỈ MỤC TỐI ƯU TRUY VẤN (INDEX)
-- ------------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_profiles_education_level 
  ON public.profiles(education_level);

-- ------------------------------------------------------------------------------
-- BƯỚC 5: CẬP NHẬT IN-PLACE TRIGGER FUNCTION public.handle_new_user()
-- LƯU Ý BẢO MẬT VÀ AN TOÀN:
-- - Giữ nguyên hàm với SECURITY DEFINER và search_path an toàn.
-- - Tự động khử lỗi metadata: Sử dụng CASE/WHEN kiểm tra raw_user_meta_data->>'education_level'.
--   Nếu metadata không thuộc 3 giá trị chuẩn thì gán NULL thay vì để ném ngoại lệ CHECK constraint.
-- - TUYỆT ĐỐI KHÔNG DROP/CREATE trigger trên bảng auth.users.
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_education_level text;
BEGIN
  -- Chuẩn hóa và làm sạch dữ liệu cấp học từ metadata người dùng
  IF new.raw_user_meta_data->>'education_level' IN ('primary', 'lower_secondary', 'upper_secondary') THEN
    v_education_level := new.raw_user_meta_data->>'education_level';
  ELSE
    -- Nếu thiếu, rỗng hoặc giá trị bất thường: Gán NULL an toàn để không chặn Auth đăng ký
    v_education_level := NULL;
  END IF;

  INSERT INTO public.profiles (
    id, 
    full_name, 
    school_name, 
    subject, 
    education_level, 
    created_at, 
    updated_at
  )
  VALUES (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    coalesce(new.raw_user_meta_data->>'school_name', ''),
    coalesce(new.raw_user_meta_data->>'subject', ''),
    v_education_level,
    now(),
    now()
  )
  ON CONFLICT (id) DO UPDATE SET
    full_name = coalesce(nullif(excluded.full_name, ''), public.profiles.full_name),
    school_name = coalesce(nullif(excluded.school_name, ''), public.profiles.school_name),
    subject = coalesce(nullif(excluded.subject, ''), public.profiles.subject),
    education_level = coalesce(excluded.education_level, public.profiles.education_level),
    updated_at = now();

  RETURN new;
END;
$$;

-- ------------------------------------------------------------------------------
-- BƯỚC 6: RÀ SOÁT VÀ THIẾT LẬP QUYỀN TRUY CẬP (GRANT & RLS)
-- ------------------------------------------------------------------------------
-- Đảm bảo RLS luôn bật trên public.profiles
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- Cấp quyền tối thiểu cần thiết cho người dùng đã xác thực (authenticated)
GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;

-- Thu hồi các quyền nguy hiểm từ người dùng thông thường
REVOKE DELETE, TRUNCATE ON public.profiles FROM authenticated;
REVOKE ALL ON public.profiles FROM anon;

-- Các policy RLS hiện hành trên public.profiles tiếp tục bảo vệ chặt chẽ:
--   - "Giáo viên có thể xem hồ sơ của chính mình": for select using (auth.uid() = id);
--   - "Giáo viên có thể cập nhật hồ sơ của chính mình": for update using (auth.uid() = id) with check (auth.uid() = id);
--   - "Giáo viên có thể tạo hồ sơ của chính mình": for insert with check (auth.uid() = id);
-- Không cấp bất kỳ quyền quản trị hay chỉnh sửa profile người khác.

-- ==============================================================================
-- BƯỚC 7: CÂU LỆNH KIỂM TRA XÁC MINH SAU KHI CHẠY TRÊN SUPABASE SQL EDITOR
-- ==============================================================================
/*
  -- 7.1. Kiểm tra cấu trúc cột education_level trong profiles:
  SELECT column_name, data_type, is_nullable
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'education_level';

  -- 7.2. Kiểm tra ràng buộc CHECK:
  SELECT conname, pg_get_constraintdef(c.oid)
  FROM pg_constraint c
  JOIN pg_namespace n ON n.oid = c.connamespace
  WHERE n.nspname = 'public' AND conname = 'profiles_education_level_check';

  -- 7.3. Kiểm tra chỉ mục đã được tạo:
  SELECT indexname, indexdef 
  FROM pg_indexes 
  WHERE schemaname = 'public' AND tablename = 'profiles' AND indexname = 'idx_profiles_education_level';

  -- 7.4. Kiểm tra mã nguồn trigger function handle_new_user có logic an toàn:
  SELECT proname, prosrc 
  FROM pg_proc 
  WHERE proname = 'handle_new_user';

  -- 7.5. Kiểm tra dữ liệu hồ sơ hiện có (không bị mất mát bất kỳ bản ghi nào):
  SELECT count(*) AS total_profiles, 
         count(education_level) AS with_education_level,
         count(*) - count(education_level) AS pending_completion
  FROM public.profiles;
*/

-- ==============================================================================
-- BƯỚC 8: HƯỚNG DẪN ROLLBACK AN TOÀN (CÁC MỨC ĐỘ)
-- ==============================================================================
/*
  -- MỨC 1: ROLLBACK NGHIỆP VỤ (KHÔNG MẤT DỮ LIỆU ĐÃ CHỌN CỦA GIÁO VIÊN - KHUYẾN NGHỊ)
  -- Nếu muốn dừng lưu cấp học từ Auth mà KHÔNG làm mất cấp học đã lưu của người dùng:
  CREATE OR REPLACE FUNCTION public.handle_new_user()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, auth, pg_temp
  AS $$
  BEGIN
    INSERT INTO public.profiles (id, full_name, school_name, subject, created_at, updated_at)
    VALUES (
      new.id,
      coalesce(new.raw_user_meta_data->>'full_name', ''),
      coalesce(new.raw_user_meta_data->>'school_name', ''),
      coalesce(new.raw_user_meta_data->>'subject', ''),
      now(),
      now()
    )
    ON CONFLICT (id) DO UPDATE SET
      full_name = coalesce(excluded.full_name, public.profiles.full_name),
      school_name = coalesce(excluded.school_name, public.profiles.school_name),
      subject = coalesce(excluded.subject, public.profiles.subject),
      updated_at = now();
    RETURN new;
  END;
  $$;

  -- MỨC 2: HỦY RÀNG BUỘC CHECK (NẾU CẦN NỚI LỎNG)
  -- ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_education_level_check;

  -- MỨC 3: HỦY HOÀN TOÀN CỘT (CHỈ DÙNG KHI CHƯA CÓ DỮ LIỆU THỰC TẾ HOẶC XÁC NHẬN HỦY BỎ TÍNH NĂNG)
  -- CẢNH BÁO: Lệnh này sẽ xóa vĩnh viễn lựa chọn cấp học của tất cả giáo viên trong bảng profiles!
  -- ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_education_level_check;
  -- DROP INDEX IF EXISTS public.idx_profiles_education_level;
  -- ALTER TABLE public.profiles DROP COLUMN IF EXISTS education_level;
*/
