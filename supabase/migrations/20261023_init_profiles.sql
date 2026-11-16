-- ==============================================================================
-- EDUFLOW MIGRATION: BƯỚC 01 - BẢNG PROFILES & XÁC THỰC GIÁO VIÊN
-- Ngày tạo: 2026-10-23
-- Mục đích: Lưu trữ hồ sơ giáo viên độc lập, bảo mật với RLS.
-- ==============================================================================

-- 1. TẠO BẢNG HỒ SƠ GIÁO VIÊN (public.profiles)
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text,
  school_name text,
  subject text,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- Thêm bình luận mô tả bảng và cột
comment on table public.profiles is 'Bảng lưu trữ thông tin hồ sơ của giáo viên (EduFlow Teacher Profiles)';
comment on column public.profiles.id is 'Khóa chính, liên kết 1-1 với tài khoản xác thực auth.users';
comment on column public.profiles.full_name is 'Họ và tên giáo viên';
comment on column public.profiles.school_name is 'Tên trường / đơn vị công tác';
comment on column public.profiles.subject is 'Môn học giảng dạy chính';

-- 2. THIẾT LẬP ROW LEVEL SECURITY (RLS)
-- Mỗi giáo viên chỉ được phép xem, cập nhật hồ sơ của chính mình
alter table public.profiles enable row level security;

-- Drop existing policies if re-running
drop policy if exists "Giáo viên có thể xem hồ sơ của chính mình" on public.profiles;
drop policy if exists "Giáo viên có thể cập nhật hồ sơ của chính mình" on public.profiles;
drop policy if exists "Giáo viên có thể tạo hồ sơ của chính mình" on public.profiles;

-- Chính sách: Xem hồ sơ cá nhân
create policy "Giáo viên có thể xem hồ sơ của chính mình"
  on public.profiles
  for select
  using (auth.uid() = id);

-- Chính sách: Cập nhật hồ sơ cá nhân
create policy "Giáo viên có thể cập nhật hồ sơ của chính mình"
  on public.profiles
  for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- Chính sách: Thêm hồ sơ cá nhân
create policy "Giáo viên có thể tạo hồ sơ của chính mình"
  on public.profiles
  for insert
  with check (auth.uid() = id);

-- 3. TỰ ĐỘNG CẬP NHẬT TRƯỜNG updated_at KHI CÓ THAY ĐỔI
create or replace function public.handle_updated_at()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  new.updated_at = timezone('utc'::text, now());
  return new;
end;
$$;

drop trigger if exists set_profiles_updated_at on public.profiles;
create trigger set_profiles_updated_at
  before update on public.profiles
  for each row
  execute function public.handle_updated_at();

-- 4. TỰ ĐỘNG TẠO HỒ SƠ KHI CÓ USER ĐĂNG KÝ MỚI (TRIGGER TỪ auth.users)
-- Đảm bảo an toàn: SECURITY DEFINER với search_path cố định và on conflict idempotency
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
begin
  insert into public.profiles (id, full_name, school_name, subject, created_at, updated_at)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    coalesce(new.raw_user_meta_data->>'school_name', ''),
    coalesce(new.raw_user_meta_data->>'subject', ''),
    now(),
    now()
  )
  on conflict (id) do update set
    full_name = coalesce(excluded.full_name, public.profiles.full_name),
    school_name = coalesce(excluded.school_name, public.profiles.school_name),
    subject = coalesce(excluded.subject, public.profiles.subject),
    updated_at = now();
  return new;
end;
$$;

-- Gắn trigger lắng nghe sau khi tạo user trong auth.users
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ==============================================================================
-- BẢN THIẾT KẾ KIẾN TRÚC CƠ SỞ DỮ LIỆU CÁC BƯỚC TIẾP THEO (BƯỚC 02 - 05)
-- (Không tạo trước để tránh rườm rà, tuân thủ đúng yêu cầu chỉ triển khai Bước 01)
-- ==============================================================================
/*
  -- Bước 02 - 03: Phân hệ Tạo đề
  -- Table: lesson_plans (teacher_id uuid, title text, file_url text, subject text, grade text, parsed_content jsonb)
  -- Table: exam_sets (teacher_id uuid, lesson_plan_id uuid, title text, grade text, duration_minutes int, total_questions int, matrix jsonb, status text)
  -- Table: exam_variants (exam_set_id uuid, variant_code text, questions_content jsonb)
  -- Table: exam_keys (variant_id uuid, answer_key jsonb, essay_rubric jsonb)

  -- Bước 04 - 05: Phân hệ Lớp học & Chấm bài
  -- Table: classes (teacher_id uuid, class_name text, academic_year text)
  -- Table: students (class_id uuid, student_code text, full_name text, dob date, notes text)
  -- Table: submission_scans (exam_set_id uuid, class_id uuid, image_url text, detected_variant_code text, student_id uuid, confidence_score float)
  -- Table: submission_grades (scan_id uuid, student_id uuid, mcq_score float, essay_score float, final_score float, verified_by_teacher boolean)
*/
