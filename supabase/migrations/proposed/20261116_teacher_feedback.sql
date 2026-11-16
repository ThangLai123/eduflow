-- ==============================================================================
-- CẢNH BÁO: BẢN NHÁP KHÔNG KHỚP SCHEMA PRODUCTION HIỆN TẠI. KHÔNG CHẠY TRÊN PRODUCTION.
-- Production đã có public.teacher_feedback với message/admin_read_at/admin_reply.
-- Không được CREATE/ALTER/TRIGGER lại bảng nếu chưa đối chiếu và duyệt migration riêng.
-- EDUFLOW MIGRATION: 20261116_teacher_feedback.sql
-- Mục đích: Xây dựng hệ thống Góp ý & Phản hồi giáo viên (Teacher Feedback System)
-- Ứng dụng: EduFlow Web (Giáo viên) & EduFlow Bank Admin (Quản trị viên)
-- Nguyên tắc: Bảo mật tuyệt đối qua RLS, bảo toàn dữ liệu, tương thích 100% schema hiện có.
-- ==============================================================================

-- 1. BẢNG GÓP Ý & PHẢN HỒI GIÁO VIÊN (public.teacher_feedback)
CREATE TABLE IF NOT EXISTS public.teacher_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  
  -- Thông tin người gửi (Giáo viên)
  teacher_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  teacher_name text,
  teacher_email text,
  education_level text, -- 'primary' | 'lower_secondary' | 'upper_secondary' | null
  
  -- Nội dung góp ý
  category text NOT NULL,
  title text NOT NULL,
  content text NOT NULL,
  
  -- Trạng thái xử lý
  status text NOT NULL DEFAULT 'new',
  
  -- Nhật ký thời gian
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  
  -- Phản hồi và tiếp nhận từ Quản trị viên (Admin)
  read_at timestamptz,
  admin_response text,
  admin_response_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  admin_responded_at timestamptz,

  -- Ràng buộc danh mục hợp lệ
  CONSTRAINT teacher_feedback_category_check CHECK (
    category IN (
      'ui',              -- Giao diện
      'grading_class',   -- Nhập điểm & Quản lý lớp
      'analytics',       -- Tổng hợp & Phân tích
      'exam_bank',       -- Ra đề & Ngân hàng
      'bug',             -- Báo lỗi hệ thống
      'feature_request', -- Đề xuất tính năng mới
      'other'            -- Khác
    )
  ),

  -- Ràng buộc trạng thái hợp lệ
  CONSTRAINT teacher_feedback_status_check CHECK (
    status IN ('new', 'reviewing', 'resolved', 'closed')
  ),

  -- Ràng buộc độ dài ký tự
  CONSTRAINT teacher_feedback_title_len_check CHECK (
    char_length(trim(title)) >= 5 AND char_length(title) <= 150
  ),
  CONSTRAINT teacher_feedback_content_len_check CHECK (
    char_length(trim(content)) >= 10 AND char_length(content) <= 5000
  )
);

-- Thêm bình luận mô tả bảng và cột
COMMENT ON TABLE public.teacher_feedback IS 'Bảng lưu trữ góp ý từ giáo viên và phản hồi từ quản trị viên EduFlow';
COMMENT ON COLUMN public.teacher_feedback.teacher_id IS 'ID tài khoản giáo viên gửi góp ý (auth.users)';
COMMENT ON COLUMN public.teacher_feedback.category IS 'Phân loại góp ý: ui, grading_class, analytics, exam_bank, bug, feature_request, other';
COMMENT ON COLUMN public.teacher_feedback.status IS 'Trạng thái xử lý: new (mới gửi), reviewing (đang xử lý), resolved (đã giải quyết), closed (đã đóng)';
COMMENT ON COLUMN public.teacher_feedback.read_at IS 'Thời điểm Admin mở xem góp ý lần đầu';
COMMENT ON COLUMN public.teacher_feedback.admin_response IS 'Nội dung phản hồi từ Quản trị viên';
COMMENT ON COLUMN public.teacher_feedback.admin_response_by IS 'ID tài khoản Quản trị viên phản hồi';
COMMENT ON COLUMN public.teacher_feedback.admin_responded_at IS 'Thời điểm Quản trị viên gửi phản hồi';

-- 2. TẠO CHỈ MỤC TỐI ƯU TRUY VẤN
CREATE INDEX IF NOT EXISTS idx_teacher_feedback_teacher_id ON public.teacher_feedback (teacher_id);
CREATE INDEX IF NOT EXISTS idx_teacher_feedback_status ON public.teacher_feedback (status);
CREATE INDEX IF NOT EXISTS idx_teacher_feedback_category ON public.teacher_feedback (category);
CREATE INDEX IF NOT EXISTS idx_teacher_feedback_created_at ON public.teacher_feedback (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_teacher_feedback_read_at ON public.teacher_feedback (read_at);

-- 3. TỰ ĐỘNG CẬP NHẬT TRƯỜNG updated_at
DROP TRIGGER IF EXISTS set_teacher_feedback_updated_at ON public.teacher_feedback;
CREATE TRIGGER set_teacher_feedback_updated_at
  BEFORE UPDATE ON public.teacher_feedback
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_updated_at();

-- 4. BẢO MẬT BẰNG ROW LEVEL SECURITY (RLS)
ALTER TABLE public.teacher_feedback ENABLE ROW LEVEL SECURITY;

-- 4.1. CHÍNH SÁCH XEM (SELECT):
-- - Giáo viên: Chỉ xem các góp ý do chính tài khoản mình gửi
-- - Admin: Xem được toàn bộ góp ý của tất cả giáo viên qua hàm public.is_admin()
DROP POLICY IF EXISTS "Teacher view own feedback or Admin view all" ON public.teacher_feedback;
CREATE POLICY "Teacher view own feedback or Admin view all"
  ON public.teacher_feedback
  FOR SELECT
  USING (
    auth.uid() = teacher_id 
    OR public.is_admin()
  );

-- 4.2. CHÍNH SÁCH THÊM MỚI (INSERT):
-- - Giáo viên chỉ được tạo góp ý cho chính mình (auth.uid() = teacher_id)
-- - Ngăn chặn giáo viên tự gán trạng thái khác 'new' hoặc tự chèn phản hồi Admin
DROP POLICY IF EXISTS "Teacher insert own feedback" ON public.teacher_feedback;
CREATE POLICY "Teacher insert own feedback"
  ON public.teacher_feedback
  FOR INSERT
  WITH CHECK (
    auth.uid() = teacher_id
    AND (status IS NULL OR status = 'new')
    AND read_at IS NULL
    AND admin_response IS NULL
    AND admin_response_by IS NULL
    AND admin_responded_at IS NULL
  );

-- 4.3. CHÍNH SÁCH CẬP NHẬT (UPDATE):
-- - Chỉ Admin (public.is_admin() = true) mới có quyền cập nhật:
--   đánh dấu đã đọc, đổi trạng thái (reviewing/resolved/closed), và nhập nội dung phản hồi.
-- - Giáo viên hoàn toàn KHÔNG có quyền UPDATE bảng này (chống giả mạo phản hồi).
DROP POLICY IF EXISTS "Only admin can update feedback status and reply" ON public.teacher_feedback;
CREATE POLICY "Only admin can update feedback status and reply"
  ON public.teacher_feedback
  FOR UPDATE
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- 4.4. CHÍNH SÁCH XÓA (DELETE):
-- - Mặc định KHÔNG cho phép xóa góp ý (không cấp quyền DELETE cho bất kỳ ai)
-- - Đảm bảo lịch sử góp ý luôn được lưu trữ bền vững để đội ngũ phát triển tham khảo.
