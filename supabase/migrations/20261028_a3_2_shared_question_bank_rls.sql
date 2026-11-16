-- ==============================================================================
-- EDUFLOW MIGRATION: GIAI ĐOẠN A3.2
-- KẾT NỐI NGÂN HÀNG CÂU HỎI DÙNG CHUNG VỚI ỨNG DỤNG GIÁO VIÊN
-- File: 20261028_a3_2_shared_question_bank_rls.sql
-- Ngày tạo: 2026-10-28
-- ==============================================================================
-- 1. GIẢI THÍCH LÝ DO VÀ BỐI CẢNH (RATIONALE):
--    - Theo yêu cầu Section III & IX của giai đoạn A3.2:
--      + Giáo viên EduFlow (authenticated role) CHỈ ĐƯỢC ĐỌC các câu hỏi dùng chung
--        thỏa mãn đồng thời 4 điều kiện nghiêm ngặt:
--          status = 'approved' AND is_verified = true AND is_shared = true AND is_active = true
--      + Giáo viên TUYỆT ĐỐI KHÔNG ĐƯỢC đọc các câu hỏi đang chờ duyệt (pending), bị từ chối (rejected),
--        chưa công bố (is_shared = false) hoặc đã bị thu hồi/vô hiệu hóa (is_active = false) của EduFlow Bank Admin.
--      + Giáo viên TUYỆT ĐỐI KHÔNG ĐƯỢC sửa (UPDATE) hoặc xóa (DELETE) câu hỏi dùng chung (is_shared = true).
--      + Giáo viên có toàn quyền SELECT, INSERT, UPDATE, DELETE trên các câu hỏi cá nhân của chính mình (teacher_id = auth.uid()).
--      + Quản trị viên EduFlow Bank Admin (public.is_admin() = true) giữ nguyên toàn quyền quản lý như hiện tại.
-- 2. TÍNH AN TOÀN TUYỆT ĐỐI:
--    - Migration này KHÔNG xóa dữ liệu, KHÔNG drop bảng, KHÔNG thay đổi schema các cột đã có.
--    - Chỉ chuẩn hóa các Policies RLS trên bảng public.question_bank.
--    - File này được bàn giao để kiểm tra, KHÔNG tự ý chạy trên Production.
-- ==============================================================================

BEGIN;

-- BƯỚC 1: ĐẢM BẢO RLS ĐÃ ĐƯỢC KÍCH HOẠT TRÊN BẢNG PUBLIC.QUESTION_BANK
ALTER TABLE public.question_bank ENABLE ROW LEVEL SECURITY;

-- Cấp quyền truy cập SELECT, INSERT, UPDATE, DELETE cho authenticated role qua Data API
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.question_bank TO authenticated;

-- Thu hồi mọi quyền từ anonymous/public (khách vãng lai chưa đăng nhập không thể đọc dữ liệu ngân hàng)
REVOKE ALL ON TABLE public.question_bank FROM anon, PUBLIC;

-- BƯỚC 2: CẬP NHẬT CÁC CHÍNH SÁCH BẢO MẬT RLS CHO QUESTION_BANK

-- 2.1. Quản trị viên EduFlow Bank Admin: Toàn quyền SELECT, INSERT, UPDATE, DELETE
DROP POLICY IF EXISTS "Admin toàn quyền quản lý ngân hàng câu hỏi" ON public.question_bank;
DROP POLICY IF EXISTS "question_bank_admin_all" ON public.question_bank;
CREATE POLICY "question_bank_admin_all"
  ON public.question_bank
  FOR ALL
  TO authenticated
  USING ((SELECT public.is_admin()))
  WITH CHECK ((SELECT public.is_admin()));

-- 2.2. Giáo viên ĐỌC (SELECT):
--      - Xem được câu hỏi cá nhân của chính mình (teacher_id = auth.uid())
--      - HOẶC xem được câu hỏi dùng chung ĐÃ ĐƯỢC ADMIN CÔNG BỐ (thỏa mãn cả 4 điều kiện cốt lõi A3.2)
DROP POLICY IF EXISTS "question_bank_published_read" ON public.question_bank;
DROP POLICY IF EXISTS "Giáo viên xem câu hỏi cá nhân hoặc ngân hàng chung đã duyệt" ON public.question_bank;
CREATE POLICY "question_bank_published_and_personal_read"
  ON public.question_bank
  FOR SELECT
  TO authenticated
  USING (
    -- Câu hỏi cá nhân của giáo viên
    teacher_id = (SELECT auth.uid())
    OR
    -- Câu hỏi dùng chung chuẩn hóa của EduFlow Bank Admin
    (
      is_shared = true 
      AND status = 'approved' 
      AND is_verified = true 
      AND is_active = true
    )
  );

-- 2.3. Giáo viên THÊM MỚI (INSERT):
--      Chỉ được thêm câu hỏi vào kho cá nhân của chính mình (teacher_id = auth.uid() và is_shared = false).
--      Giáo viên không thể tự ý insert câu hỏi có cờ is_shared = true vào ngân hàng chung.
DROP POLICY IF EXISTS "Giáo viên thêm câu hỏi vào ngân hàng cá nhân" ON public.question_bank;
DROP POLICY IF EXISTS "question_bank_teacher_insert" ON public.question_bank;
CREATE POLICY "question_bank_teacher_insert"
  ON public.question_bank
  FOR INSERT
  TO authenticated
  WITH CHECK (
    teacher_id = (SELECT auth.uid())
    AND is_shared = false
  );

-- 2.4. Giáo viên CẬP NHẬT (UPDATE):
--      Chỉ được cập nhật câu hỏi cá nhân của chính mình.
--      TUYỆT ĐỐI KHÔNG ĐƯỢC sửa câu hỏi dùng chung (is_shared = true) của hệ thống.
DROP POLICY IF EXISTS "Giáo viên cập nhật câu hỏi cá nhân" ON public.question_bank;
DROP POLICY IF EXISTS "question_bank_teacher_update" ON public.question_bank;
CREATE POLICY "question_bank_teacher_update"
  ON public.question_bank
  FOR UPDATE
  TO authenticated
  USING (
    teacher_id = (SELECT auth.uid())
    AND is_shared = false
  )
  WITH CHECK (
    teacher_id = (SELECT auth.uid())
    AND is_shared = false
  );

-- 2.5. Giáo viên XÓA (DELETE):
--      Chỉ được xóa câu hỏi cá nhân của chính mình.
--      TUYỆT ĐỐI KHÔNG ĐƯỢC xóa câu hỏi dùng chung của hệ thống.
DROP POLICY IF EXISTS "Giáo viên xóa câu hỏi cá nhân" ON public.question_bank;
DROP POLICY IF EXISTS "question_bank_teacher_delete" ON public.question_bank;
CREATE POLICY "question_bank_teacher_delete"
  ON public.question_bank
  FOR DELETE
  TO authenticated
  USING (
    teacher_id = (SELECT auth.uid())
    AND is_shared = false
  );

-- BƯỚC 3: CHỈ MỤC TỐI ƯU HÓA TRUY VẤN DÙNG CHUNG VÀ CÁ NHÂN
CREATE INDEX IF NOT EXISTS idx_eduflow_qb_a32_published 
  ON public.question_bank (subject, grade, question_type, level)
  WHERE is_shared = true AND status = 'approved' AND is_verified = true AND is_active = true;

CREATE INDEX IF NOT EXISTS idx_eduflow_qb_a32_teacher_personal 
  ON public.question_bank (teacher_id, created_at DESC)
  WHERE is_shared = false;

COMMIT;

-- ==============================================================================
-- KỊCH BẢN HOÀN TÁC (ROLLBACK SCRIPT):
-- Trong trường hợp cần quay lại trạng thái RLS trước khi áp dụng file này:
-- ==============================================================================
/*
BEGIN;
  DROP POLICY IF EXISTS "question_bank_published_and_personal_read" ON public.question_bank;
  DROP POLICY IF EXISTS "question_bank_teacher_insert" ON public.question_bank;
  DROP POLICY IF EXISTS "question_bank_teacher_update" ON public.question_bank;
  DROP POLICY IF EXISTS "question_bank_teacher_delete" ON public.question_bank;

  -- Khôi phục policy cũ
  CREATE POLICY "question_bank_published_read"
    ON public.question_bank FOR SELECT TO authenticated
    USING (
      is_shared = true
      AND status = 'approved'
      AND is_verified = true
      AND is_active = true
    );
COMMIT;
*/
