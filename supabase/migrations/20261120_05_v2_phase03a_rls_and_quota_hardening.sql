-- ==============================================================================
-- EDUFLOW V2 – PHASE 03A – MIGRATION 05 (CHỜ DUYỆT – KHÔNG TỰ CHẠY PRODUCTION)
-- FILE: supabase/migrations/20261120_05_v2_phase03a_rls_and_quota_hardening.sql
-- MỤC ĐÍCH:
--   1. Khắc phục lỗi RLS Phase 02B cho khách chưa đăng nhập (anon) trên
--      subscription_plans & plan_features bằng cách tách riêng policy anon/authenticated
--      (TUYỆT ĐỐI KHÔNG cấp quyền EXECUTE public.is_admin() cho anon).
--   2. Khắc phục lỗ hổng phân quyền INSERT trên public.teacher_materials:
--      chỉ tài khoản có gói hiệu lực chứa đúng quyền tương ứng mới được tạo mới
--      tài liệu trả phí; tài khoản FREE / hết hạn vẫn giữ 100% quyền SELECT & DELETE
--      trên tài liệu cũ đã tạo trước đó.
--   3. Chống lưu trùng giáo án khi retry mạng bằng partial unique index theo source_request_id.
--   4. Bổ sung RPC nội bộ (service_role only) để giải phóng bản ghi ai_usage bị kẹt ở
--      trạng thái 'reserved' quá hạn (stale reservation timeout).
-- ==============================================================================
-- AN TOÀN: Additive & minimal-scope policy replacement trên bảng V2 ONLY.
--          KHÔNG chạm bất kỳ bảng V1, trigger auth.users hay hàm V1 nào.
-- ==============================================================================

BEGIN;

-- ==============================================================================
-- 1. TÁCH POLICY ANON / AUTHENTICATED CHO subscription_plans & plan_features
--    (Khắc phục 42501 permission denied for function is_admin khi anon đọc Pricing)
-- ==============================================================================
DROP POLICY IF EXISTS "v2_subscription_plans_public_select" ON public.subscription_plans;
DROP POLICY IF EXISTS "v2_subscription_plans_anon_select"   ON public.subscription_plans;
DROP POLICY IF EXISTS "v2_subscription_plans_auth_select"   ON public.subscription_plans;

CREATE POLICY "v2_subscription_plans_anon_select"
  ON public.subscription_plans
  FOR SELECT
  TO anon
  USING (is_public = true);

CREATE POLICY "v2_subscription_plans_auth_select"
  ON public.subscription_plans
  FOR SELECT
  TO authenticated
  USING (is_public = true OR public.is_admin());

DROP POLICY IF EXISTS "v2_plan_features_public_select" ON public.plan_features;
DROP POLICY IF EXISTS "v2_plan_features_anon_select"   ON public.plan_features;
DROP POLICY IF EXISTS "v2_plan_features_auth_select"   ON public.plan_features;

CREATE POLICY "v2_plan_features_anon_select"
  ON public.plan_features
  FOR SELECT
  TO anon
  USING (
    EXISTS (
      SELECT 1
      FROM public.subscription_plans sp
      WHERE sp.id = plan_features.plan_id
        AND sp.is_public = true
    )
  );

CREATE POLICY "v2_plan_features_auth_select"
  ON public.plan_features
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.subscription_plans sp
      WHERE sp.id = plan_features.plan_id
        AND (sp.is_public = true OR public.is_admin())
    )
  );

-- ==============================================================================
-- 2. KIỂM SOÁT PHÂN QUYỀN TẠO MỚI TRÊN public.teacher_materials
--    Phân biệt rõ: TẠO MỚI nội dung trả phí (yêu cầu gói hợp lệ) vs
--                  XEM LẠI / XÓA tài liệu cũ sau khi hạ gói (luôn được phép).
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.fn_v2_user_has_material_feature(p_material_type text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_required_feature text;
  v_ent record;
BEGIN
  IF v_uid IS NULL THEN
    RETURN false;
  END IF;

  v_required_feature := CASE p_material_type
    WHEN 'lesson_plan_period' THEN 'lesson_plan.create_period'
    WHEN 'lesson_plan_weekly' THEN 'lesson_plan.create_weekly'
    WHEN 'lecture_content'    THEN 'lecture.generate'
    WHEN 'quick_questions'    THEN 'quick_questions.generate'
    WHEN 'ai_assessment'      THEN 'assessment.generate'
    ELSE NULL
  END;

  IF v_required_feature IS NULL THEN
    RETURN false;
  END IF;

  SELECT * INTO v_ent FROM public.get_my_entitlements() LIMIT 1;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  RETURN v_required_feature = ANY(v_ent.feature_codes);
END;
$$;

REVOKE ALL ON FUNCTION public.fn_v2_user_has_material_feature(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_v2_user_has_material_feature(text) TO authenticated;

-- Cập nhật policy INSERT trên teacher_materials: phải là chủ sở hữu VÀ có quyền của gói
DROP POLICY IF EXISTS "v2_teacher_materials_insert_own" ON public.teacher_materials;
CREATE POLICY "v2_teacher_materials_insert_own"
  ON public.teacher_materials
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (SELECT auth.uid()) = owner_user_id
    AND public.fn_v2_user_has_material_feature(material_type)
  );

-- Lưu ý bảo toàn dữ liệu:
-- - v2_teacher_materials_select_own giữ nguyên: USING ((SELECT auth.uid()) = owner_user_id)
-- - v2_teacher_materials_delete_own giữ nguyên: USING ((SELECT auth.uid()) = owner_user_id)
-- - v2_teacher_materials_update_own giữ nguyên: cho phép giáo viên hoàn thiện/chỉnh sửa
--   bản nháp đã tạo của chính mình (hoặc giới hạn thêm ở tầng ứng dụng nếu chính sách yêu cầu).

-- ==============================================================================
-- 3. CHỐNG LƯU TRÙNG GIÁO ÁN DO RETRY MẠNG (THEO source_request_id TRONG METADATA)
-- ==============================================================================
CREATE UNIQUE INDEX IF NOT EXISTS uq_teacher_materials_owner_source_request
  ON public.teacher_materials (owner_user_id, (metadata ->> 'source_request_id'))
  WHERE (metadata ->> 'source_request_id') IS NOT NULL
    AND (metadata ->> 'source_request_id') <> '';

-- ==============================================================================
-- 4. RPC GIẢI PHÓNG LƯỢT AI BỊ KẸT Ở TRẠNG THÁI 'reserved' QUÁ HẠN (SERVICE_ROLE ONLY)
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.rpc_release_stale_ai_reservations(
  p_user_id uuid DEFAULT NULL,
  p_stale_minutes integer DEFAULT 10
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_released_count integer := 0;
  v_cutoff timestamptz := timezone('utc'::text, now()) - make_interval(mins => GREATEST(2, p_stale_minutes));
BEGIN
  UPDATE public.ai_usage
  SET usage_status = 'refunded',
      metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object(
        'release_reason', 'stale_reservation_timeout',
        'released_at', timezone('utc'::text, now())
      )
  WHERE usage_status = 'reserved'
    AND created_at < v_cutoff
    AND (p_user_id IS NULL OR user_id = p_user_id);

  GET DIAGNOSTICS v_released_count = ROW_COUNT;
  RETURN v_released_count;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_release_stale_ai_reservations(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_release_stale_ai_reservations(uuid, integer) TO service_role;

COMMIT;
