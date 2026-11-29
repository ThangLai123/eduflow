-- ==============================================================================
-- EDUFLOW V2 – PHASE 04B – MIGRATION 07: HARDEN teacher_materials UPDATE
-- ==============================================================================
-- LƯU Ý TRIỂN KHAI:
-- - File migration bổ sung (CHƯA áp dụng lên Supabase Production ở Phase 04B).
-- - Ngăn người dùng có quyền authenticated sửa đổi trái phép `material_type`,
--   `owner_user_id` hoặc các trường dấu vết AI bất biến (`source_request_id`,
--   `ai_model`, `source_mode`) thông qua UPDATE trực tiếp từ client.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.fn_v2_protect_teacher_materials_immutable_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Chỉ áp dụng với các truy vấn đến từ người dùng authenticated (không chặn service_role nội bộ)
  IF auth.role() = 'authenticated' THEN
    IF NEW.owner_user_id IS DISTINCT FROM OLD.owner_user_id THEN
      RAISE EXCEPTION 'Không được phép thay đổi owner_user_id của tài liệu.'
        USING ERRCODE = '42501';
    END IF;

    IF NEW.material_type IS DISTINCT FROM OLD.material_type THEN
      RAISE EXCEPTION 'Không được phép thay đổi material_type sau khi tạo tài liệu.'
        USING ERRCODE = '42501';
    END IF;

    IF (OLD.metadata ->> 'source_request_id') IS NOT NULL
       AND (NEW.metadata ->> 'source_request_id') IS DISTINCT FROM (OLD.metadata ->> 'source_request_id') THEN
      RAISE EXCEPTION 'Không được phép chỉnh sửa source_request_id của tài liệu AI.'
        USING ERRCODE = '42501';
    END IF;

    IF (OLD.metadata ->> 'ai_model') IS NOT NULL
       AND (NEW.metadata ->> 'ai_model') IS DISTINCT FROM (OLD.metadata ->> 'ai_model') THEN
      RAISE EXCEPTION 'Không được phép chỉnh sửa ai_model trong metadata.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_v2_protect_teacher_materials_immutable_fields ON public.teacher_materials;

CREATE TRIGGER trg_v2_protect_teacher_materials_immutable_fields
  BEFORE UPDATE ON public.teacher_materials
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_v2_protect_teacher_materials_immutable_fields();

DROP POLICY IF EXISTS "v2_teacher_materials_update_own" ON public.teacher_materials;

CREATE POLICY "v2_teacher_materials_update_own"
  ON public.teacher_materials
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = owner_user_id)
  WITH CHECK (auth.uid() = owner_user_id);
