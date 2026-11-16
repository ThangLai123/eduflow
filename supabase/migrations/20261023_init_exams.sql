-- ==============================================================================
-- EDUFLOW MIGRATION: BƯỚC 02 - BẢNG BỘ ĐỀ KIỂM TRA (EXAM_SETS) & BẢO MẬT RLS
-- Ngày tạo: 2026-10-23
-- Mục đích: Lưu trữ bộ đề thi, đáp án, lời giải, ma trận và thông tin giáo án bám sát GDPT.
-- ==============================================================================

-- 1. TẠO BẢNG PUBLIC.EXAM_SETS
create table if not exists public.exam_sets (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid references auth.users(id) on delete cascade not null,
  title text not null,
  subject text not null,
  grade text not null,
  duration_minutes integer not null default 45,
  question_format text not null default 'mcq',
  total_questions integer not null,
  total_score numeric(4,2) not null default 10.0,
  variant_code text not null default '101',
  questions jsonb not null default '[]'::jsonb,
  matrix jsonb not null default '[]'::jsonb,
  lesson_plan_info jsonb default '{}'::jsonb,
  status text not null default 'approved',
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

comment on table public.exam_sets is 'Bảng lưu trữ các bộ đề kiểm tra do giáo viên tạo và duyệt (EduFlow Exam Sets)';
comment on column public.exam_sets.teacher_id is 'ID giáo viên sở hữu bộ đề, liên kết 1-1 với auth.users(id)';
comment on column public.exam_sets.questions is 'Mảng JSON chứa danh sách câu hỏi, phương án, đáp án đúng, lời giải và căn cứ giáo án';
comment on column public.exam_sets.matrix is 'Ma trận phân bố kiến thức và 4 mức độ nhận thức của đề thi';

-- 2. THIẾT LẬP ROW LEVEL SECURITY (RLS)
alter table public.exam_sets enable row level security;

-- Drop existing policies if re-running
drop policy if exists "Giáo viên có thể xem bộ đề của chính mình" on public.exam_sets;
drop policy if exists "Giáo viên có thể tạo bộ đề của chính mình" on public.exam_sets;
drop policy if exists "Giáo viên có thể cập nhật bộ đề của chính mình" on public.exam_sets;
drop policy if exists "Giáo viên có thể xóa bộ đề của chính mình" on public.exam_sets;

-- Chính sách: Xem bộ đề cá nhân
create policy "Giáo viên có thể xem bộ đề của chính mình"
  on public.exam_sets
  for select
  using (auth.uid() = teacher_id);

-- Chính sách: Thêm bộ đề cá nhân
create policy "Giáo viên có thể tạo bộ đề của chính mình"
  on public.exam_sets
  for insert
  with check (auth.uid() = teacher_id);

-- Chính sách: Cập nhật bộ đề cá nhân
create policy "Giáo viên có thể cập nhật bộ đề của chính mình"
  on public.exam_sets
  for update
  using (auth.uid() = teacher_id)
  with check (auth.uid() = teacher_id);

-- Chính sách: Xóa bộ đề cá nhân
create policy "Giáo viên có thể xóa bộ đề của chính mình"
  on public.exam_sets
  for delete
  using (auth.uid() = teacher_id);

-- 3. CHỈ MỤC TỐI ƯU TRUY VẤN
create index if not exists idx_exam_sets_teacher_id on public.exam_sets(teacher_id);
create index if not exists idx_exam_sets_created_at on public.exam_sets(created_at desc);

-- 4. TỰ ĐỘNG CẬP NHẬT TRƯỜNG UPDATED_AT
drop trigger if exists set_exam_sets_updated_at on public.exam_sets;
create trigger set_exam_sets_updated_at
  before update on public.exam_sets
  for each row
  execute function public.handle_updated_at();
