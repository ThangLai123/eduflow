-- ==============================================================================
-- EDUFLOW BANK ADMIN MIGRATION: 20261026_init_bank_admin.sql
-- Mục đích: Thiết lập nền tảng Quản trị Ngân hàng câu hỏi Lớp 1-12
-- Tương thích 100% với schema hiện có, an toàn tuyệt đối, không xóa dữ liệu cũ.
-- ==============================================================================

-- 1. BẢNG QUẢN TRỊ VIÊN (ADMIN_USERS) - BẢO MẬT PHÂN QUYỀN TRÊN SERVER/DB
create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text,
  role text default 'admin' not null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

comment on table public.admin_users is 'Danh sách tài khoản có đặc quyền quản trị viên Ngân hàng câu hỏi EduFlow';

alter table public.admin_users enable row level security;

-- Function kiểm tra xem user hiện tại có phải là admin không (Security Definer)
create or replace function public.is_admin()
returns boolean
language sql
security definer
stable
as $$
  select exists (
    select 1 from public.admin_users where user_id = auth.uid()
  );
$$;

-- RLS cho bảng admin_users: Chỉ admin mới xem được danh sách admin
drop policy if exists "Chỉ admin mới xem được danh sách admin" on public.admin_users;
create policy "Chỉ admin mới xem được danh sách admin"
  on public.admin_users
  for select
  using (public.is_admin());

-- 2. BẢNG LỊCH SỬ ĐỢT NHẬP HÀNG LOẠT (IMPORT_BATCHES)
create table if not exists public.import_batches (
  id uuid primary key default gen_random_uuid(),
  batch_code text not null unique,
  file_name text not null,
  file_type text not null, -- 'xlsx' | 'csv' | 'docx' | 'pdf' | 'text'
  file_size_bytes bigint default 0,
  total_detected integer default 0 not null,
  valid_count integer default 0 not null,
  error_count integer default 0 not null,
  duplicate_count integer default 0 not null,
  imported_count integer default 0 not null,
  published_count integer default 0 not null,
  subject text,
  grade text,
  status text default 'completed' not null, -- 'processing' | 'completed' | 'partial_error' | 'failed'
  error_log jsonb default '[]'::jsonb not null,
  imported_by uuid references auth.users(id),
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

comment on table public.import_batches is 'Lịch sử và nhật ký từng đợt import câu hỏi hàng loạt';

alter table public.import_batches enable row level security;

drop policy if exists "Chỉ admin mới thao tác trên import_batches" on public.import_batches;
create policy "Chỉ admin mới thao tác trên import_batches"
  on public.import_batches
  for all
  using (public.is_admin())
  with check (public.is_admin());

-- 3. MỞ RỘNG BẢNG QUESTION_BANK (AN TOÀN - THÊM CỘT NẾU CHƯA CÓ)
alter table public.question_bank 
  add column if not exists curriculum_standard text default 'GDPT 2018',
  add column if not exists textbook text default 'Chung',
  add column if not exists chapter text default '',
  add column if not exists sub_questions jsonb default '[]'::jsonb,
  add column if not exists answer_rubric jsonb default '{}'::jsonb,
  add column if not exists import_batch_id uuid references public.import_batches(id) on delete set null,
  add column if not exists content_hash text,
  add column if not exists rejection_reason text,
  add column if not exists reviewed_by uuid references auth.users(id),
  add column if not exists reviewed_at timestamp with time zone,
  add column if not exists is_active boolean default true not null;

comment on column public.question_bank.curriculum_standard is 'Chương trình GDPT: GDPT 2018, TT 32/2018, TT 17/2025,...';
comment on column public.question_bank.textbook is 'Bộ sách giáo khoa: Kết nối tri thức, Chân trời sáng tạo, Cánh Diều,...';
comment on column public.question_bank.sub_questions is 'Cấu trúc các ý nhỏ cho câu đúng/sai nhiều ý hoặc câu hỏi ghép nối';
comment on column public.question_bank.content_hash is 'Hash chuỗi câu hỏi chuẩn hóa để tra cứu câu trùng lặp tức thì';

-- 4. CHỈ MỤC TỐI ƯU TRUY VẤN NÂNG CAO
create index if not exists idx_qb_content_hash on public.question_bank (content_hash);
create index if not exists idx_qb_curriculum on public.question_bank (curriculum_standard, textbook);
create index if not exists idx_qb_batch on public.question_bank (import_batch_id);
create index if not exists idx_qb_active_status on public.question_bank (is_active, status);

-- 5. CẬP NHẬT RLS POLICIES ĐẢM BẢO QUYỀN ADMIN TOÀN QUYỀN TRÊN QUESTION_BANK
-- Admin có thể SELECT, INSERT, UPDATE, DELETE mọi câu hỏi trong ngân hàng chung
drop policy if exists "Admin toàn quyền quản lý ngân hàng câu hỏi" on public.question_bank;
create policy "Admin toàn quyền quản lý ngân hàng câu hỏi"
  on public.question_bank
  for all
  using (public.is_admin())
  with check (public.is_admin());
