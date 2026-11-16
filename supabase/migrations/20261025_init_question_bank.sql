-- ==============================================================================
-- EDUFLOW MIGRATION: BƯỚC 02 - HỆ THỐNG NGÂN HÀNG CÂU HỎI (QUESTION_BANK)
-- Ngày tạo: 2026-10-25
-- Mục đích: Lưu trữ ngân hàng câu hỏi kiểm duyệt độc lập (thay thế sinh AI ngẫu nhiên).
-- Hỗ trợ phân quyền cá nhân / dùng chung, bảo vệ an toàn với RLS.
-- ==============================================================================

-- 1. TẠO BẢNG PUBLIC.QUESTION_BANK
create table if not exists public.question_bank (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid references auth.users(id) on delete cascade,
  is_shared boolean default false not null,
  subject text not null,
  grade text not null,
  topic text not null,
  lesson text not null,
  required_outcome text,
  question_text text not null,
  question_type text not null default 'mcq', -- 'mcq' | 'essay'
  level text not null default 'recognition', -- 'recognition' | 'understanding' | 'application' | 'advanced'
  options jsonb default '[]'::jsonb not null, -- Mảng 4 phương án A, B, C, D đối với trắc nghiệm
  correct_answer text not null, -- Đáp án đúng (A/B/C/D hoặc lời giải chuẩn)
  solution_explanation text, -- Hướng dẫn giải hoặc rubric chấm điểm
  points numeric(4,2) default 1.0 not null,
  source text default 'Tài liệu giáo viên',
  status text not null default 'approved', -- 'pending' | 'approved' | 'rejected'
  is_verified boolean default false not null, -- Đã thẩm định đạt chuẩn GDPT
  version integer default 1 not null,
  image_url text,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

comment on table public.question_bank is 'Ngân hàng câu hỏi được kiểm duyệt cho giáo viên EduFlow';
comment on column public.question_bank.is_shared is 'Cờ đánh dấu câu hỏi dùng chung trong thư viện toàn trường / hệ thống';
comment on column public.question_bank.status is 'Trạng thái kiểm duyệt: pending (chờ duyệt), approved (đã duyệt), rejected (từ chối)';

-- 2. THIẾT LẬP ROW LEVEL SECURITY (RLS)
alter table public.question_bank enable row level security;

-- Drop existing policies if re-running
drop policy if exists "Giáo viên xem câu hỏi cá nhân hoặc ngân hàng chung đã duyệt" on public.question_bank;
drop policy if exists "Giáo viên thêm câu hỏi vào ngân hàng cá nhân" on public.question_bank;
drop policy if exists "Giáo viên cập nhật câu hỏi cá nhân" on public.question_bank;
drop policy if exists "Giáo viên xóa câu hỏi cá nhân" on public.question_bank;

-- Chính sách SELECT: Xem câu hỏi của chính mình HOẶC câu hỏi chia sẻ dùng chung đã được phê duyệt
create policy "Giáo viên xem câu hỏi cá nhân hoặc ngân hàng chung đã duyệt"
  on public.question_bank
  for select
  using (
    auth.uid() = teacher_id 
    or (is_shared = true and status = 'approved')
  );

-- Chính sách INSERT: Giáo viên chỉ được thêm câu hỏi vào tài khoản của chính mình
create policy "Giáo viên thêm câu hỏi vào ngân hàng cá nhân"
  on public.question_bank
  for insert
  with check (auth.uid() = teacher_id);

-- Chính sách UPDATE: Giáo viên chỉ được sửa câu hỏi của chính mình (Không được sửa câu hỏi chung)
create policy "Giáo viên cập nhật câu hỏi cá nhân"
  on public.question_bank
  for update
  using (auth.uid() = teacher_id)
  with check (auth.uid() = teacher_id);

-- Chính sách DELETE: Giáo viên chỉ được xóa câu hỏi của chính mình
create policy "Giáo viên xóa câu hỏi cá nhân"
  on public.question_bank
  for delete
  using (auth.uid() = teacher_id);

-- 3. CHỈ MỤC TỐI ƯU HÓA TRUY VẤN TÌM KIẾM VÀ LỌC CÂU HỎI
create index if not exists idx_qb_filter on public.question_bank (subject, grade, level, status);
create index if not exists idx_qb_topic_lesson on public.question_bank (subject, grade, topic, lesson);
create index if not exists idx_qb_teacher on public.question_bank (teacher_id);
create index if not exists idx_qb_created_at on public.question_bank (created_at desc);

-- 4. TRIGGER TỰ ĐỘNG CẬP NHẬT UPDATED_AT
drop trigger if exists set_question_bank_updated_at on public.question_bank;
create trigger set_question_bank_updated_at
  before update on public.question_bank
  for each row
  execute function public.handle_updated_at();

-- 5. NẠP SẴN DỮ LIỆU MẪU ĐÃ KIỂM DUYỆT (TOÁN 6 - PHÉP CỘNG VÀ TRỪ SỐ NGUYÊN)
-- Giúp hệ thống có ngay ngân hàng câu hỏi chuẩn GDPT 2018 sẵn sàng tạo đề ngay lập tức
insert into public.question_bank (
  id, is_shared, subject, grade, topic, lesson, required_outcome, question_text, question_type, level, options, correct_answer, solution_explanation, points, source, status, is_verified
) values
-- Câu 1 (Nhận biết)
(
  'a1000000-0000-0000-0000-000000000001', true, 'Toán học', '6', 'Số nguyên', 'Phép cộng và phép trừ số nguyên',
  'Nhận biết được số đối của một số nguyên',
  'Số đối của số nguyên -15 là:', 'mcq', 'recognition',
  '["A. 15", "B. -15", "C. 0", "D. 1/15"]'::jsonb,
  'A', 'Số đối của số nguyên âm -a là a. Do đó số đối của -15 là 15.', 1.0, 'SGK Toán 6 Cánh Diều', 'approved', true
),
-- Câu 2 (Nhận biết)
(
  'a1000000-0000-0000-0000-000000000002', true, 'Toán học', '6', 'Số nguyên', 'Phép cộng và phép trừ số nguyên',
  'Thực hiện được phép cộng hai số nguyên cùng dấu',
  'Kết quả của phép tính (-12) + (-8) là:', 'mcq', 'recognition',
  '["A. 20", "B. -20", "C. -4", "D. 4"]'::jsonb,
  'B', 'Cộng hai số nguyên âm: (-12) + (-8) = -(12 + 8) = -20.', 1.0, 'SGK Toán 6 Kết Nối Tri Thức', 'approved', true
),
-- Câu 3 (Nhận biết)
(
  'a1000000-0000-0000-0000-000000000003', true, 'Toán học', '6', 'Số nguyên', 'Phép cộng và phép trừ số nguyên',
  'Hiểu quy tắc cộng số nguyên với số 0',
  'Với mọi số nguyên a, khẳng định nào sau đây là ĐÚNG?', 'mcq', 'recognition',
  '["A. a + 0 = 0", "B. a + 0 = a", "C. a + (-a) = 2a", "D. a - a = a"]'::jsonb,
  'B', 'Bất kỳ số nguyên nào cộng với 0 cũng bằng chính nó: a + 0 = a.', 1.0, 'Chuẩn GDPT 2018', 'approved', true
),
-- Câu 4 (Nhận biết)
(
  'a1000000-0000-0000-0000-000000000004', true, 'Toán học', '6', 'Số nguyên', 'Phép cộng và phép trừ số nguyên',
  'Nhận biết tổng hai số nguyên đối nhau',
  'Tổng của hai số nguyên đối nhau luôn bằng:', 'mcq', 'recognition',
  '["A. 1", "B. -1", "C. 0", "D. Không xác định"]'::jsonb,
  'C', 'Tổng hai số đối nhau luôn bằng 0: a + (-a) = 0.', 1.0, 'SGK Toán 6 Chân Trời Sáng Tạo', 'approved', true
),
-- Câu 5 (Thông hiểu)
(
  'a1000000-0000-0000-0000-000000000005', true, 'Toán học', '6', 'Số nguyên', 'Phép cộng và phép trừ số nguyên',
  'Thực hiện phép cộng hai số nguyên khác dấu',
  'Kết quả của phép tính (-18) + 25 là:', 'mcq', 'understanding',
  '["A. -43", "B. 7", "C. -7", "D. 43"]'::jsonb,
  'B', 'Cộng hai số nguyên khác dấu: (-18) + 25 = 25 - 18 = 7.', 1.0, 'SGK Toán 6 Cánh Diều', 'approved', true
),
-- Câu 6 (Thông hiểu)
(
  'a1000000-0000-0000-0000-000000000006', true, 'Toán học', '6', 'Số nguyên', 'Phép cộng và phép trừ số nguyên',
  'Thực hiện phép trừ hai số nguyên',
  'Kết quả của phép tính 15 - (-9) là:', 'mcq', 'understanding',
  '["A. 6", "B. -24", "C. 24", "D. -6"]'::jsonb,
  'C', 'Trừ số nguyên: 15 - (-9) = 15 + 9 = 24.', 1.0, 'SGK Toán 6 Kết Nối Tri Thức', 'approved', true
),
-- Câu 7 (Thông hiểu)
(
  'a1000000-0000-0000-0000-000000000007', true, 'Toán học', '6', 'Số nguyên', 'Phép cộng và phép trừ số nguyên',
  'Vận dụng quy tắc dấu ngoặc khi bỏ ngoặc',
  'Bỏ dấu ngoặc trong biểu thức -(x - y + z) ta được:', 'mcq', 'understanding',
  '["A. -x - y + z", "B. -x + y - z", "C. -x + y + z", "D. x - y + z"]'::jsonb,
  'B', 'Khi bỏ dấu ngoặc có dấu trừ đằng trước, ta đổi dấu tất cả các số hạng trong ngoặc: -(x - y + z) = -x + y - z.', 1.0, 'Chuẩn GDPT 2018', 'approved', true
),
-- Câu 8 (Vận dụng)
(
  'a1000000-0000-0000-0000-000000000008', true, 'Toán học', '6', 'Số nguyên', 'Phép cộng và phép trừ số nguyên',
  'Tính toán hợp lý bằng tính chất kết hợp và giao hoán',
  'Tính hợp lý giá trị biểu thức A = (-2024) + 150 + 2024 + (-50):', 'mcq', 'application',
  '["A. 200", "B. -100", "C. 100", "D. 0"]'::jsonb,
  'C', 'A = [(-2024) + 2024] + [150 + (-50)] = 0 + 100 = 100.', 1.0, 'Đề thi Khảo sát Toán 6', 'approved', true
),
-- Câu 9 (Vận dụng)
(
  'a1000000-0000-0000-0000-000000000009', true, 'Toán học', '6', 'Số nguyên', 'Phép cộng và phép trừ số nguyên',
  'Giải quyết bài toán thực tiễn về nhiệt độ',
  'Nhiệt độ lúc 6 giờ sáng tại Sa Pa là -2°C, đến 12 giờ trưa nhiệt độ tăng thêm 5°C. Nhiệt độ lúc 12 giờ trưa là:', 'mcq', 'application',
  '["A. 7°C", "B. 3°C", "C. -7°C", "D. -3°C"]'::jsonb,
  'B', 'Nhiệt độ lúc 12 giờ trưa là: (-2) + 5 = 3°C.', 1.0, 'Bài toán thực tế GDPT', 'approved', true
),
-- Câu 10 (Vận dụng cao)
(
  'a1000000-0000-0000-0000-000000000010', true, 'Toán học', '6', 'Số nguyên', 'Phép cộng và phép trừ số nguyên',
  'Tìm giá trị nguyên x thỏa mãn đẳng thức có giá trị tuyệt đối',
  'Tìm số nguyên x thỏa mãn: 15 - |x + 2| = 10', 'mcq', 'advanced',
  '["A. x = 3", "B. x = -7", "C. x = 3 hoặc x = -7", "D. x = 5 hoặc x = -5"]'::jsonb,
  'C', 'Ta có: |x + 2| = 15 - 10 = 5. Trường hợp 1: x + 2 = 5 => x = 3. Trường hợp 2: x + 2 = -5 => x = -7.', 1.0, 'Bồi dưỡng HSG Toán 6', 'approved', true
),
-- Câu 11 (Tự luận - Vận dụng)
(
  'a1000000-0000-0000-0000-000000000011', true, 'Toán học', '6', 'Số nguyên', 'Phép cộng và phép trừ số nguyên',
  'Thực hiện phép tính biểu thức số nguyên có ngoặc',
  'Thực hiện phép tính sau một cách hợp lý: M = 215 + (-38) - (-58) + 90', 'essay', 'application',
  '[]'::jsonb,
  'M = 325', 'M = 215 + (-38) + 58 + 90 = 215 + (58 - 38) + 90 = 215 + 20 + 90 = 325. (Điểm: đổi dấu ngoặc 0.5đ, gom nhóm tính toán 0.5đ, kết quả đúng 0.5đ).', 1.5, 'SGK Toán 6 Cánh Diều', 'approved', true
),
-- Câu 12 (Tự luận - Vận dụng cao)
(
  'a1000000-0000-0000-0000-000000000012', true, 'Toán học', '6', 'Số nguyên', 'Phép cộng và phép trừ số nguyên',
  'Tính tổng dãy số nguyên có quy luật đan dấu',
  'Tính tổng: S = 1 - 2 + 3 - 4 + 5 - 6 + ... + 99 - 100', 'essay', 'advanced',
  '[]'::jsonb,
  'S = -50', 'Nhóm các cặp: S = (1 - 2) + (3 - 4) + ... + (99 - 100). Dãy có 100 số hạng, chia thành 50 cặp. Mỗi cặp có giá trị: 1 - 2 = -1. Vậy S = 50 * (-1) = -50. (Điểm: lập luận số cặp 0.5đ, tính giá trị mỗi cặp 0.5đ, kết luận 0.5đ).', 1.5, 'Đề thi chọn HSG Toán 6', 'approved', true
)
on conflict (id) do update set
  question_text = excluded.question_text,
  options = excluded.options,
  correct_answer = excluded.correct_answer,
  solution_explanation = excluded.solution_explanation,
  points = excluded.points,
  updated_at = now();
