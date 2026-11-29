-- ==============================================================================
-- EDUFLOW V2 – PHASE 02A – SCRIPT KIỂM TRA SCHEMA PRODUCTION (100% CHỈ ĐỌC)
-- FILE: supabase/sql-verify/20261120_v2_00_inspect_production_schema.sql
-- MỤC ĐÍCH: Dành cho Chủ dự án chạy trong Supabase SQL Editor để kiểm tra
--           chính xác hiện trạng Database Production trước khi duyệt Phase 02A.
-- AN TOÀN: Chỉ chứa các câu lệnh SELECT (không INSERT/UPDATE/DELETE/DDL).
-- ==============================================================================

-- 1. Kiểm tra danh sách bảng hiện có trong schema public (V1 và kiểm tra trùng tên V2)
SELECT
  t.table_name,
  pg_tables.rowsecurity AS rls_enabled,
  (SELECT count(*) FROM information_schema.columns c
   WHERE c.table_schema = 'public' AND c.table_name = t.table_name) AS column_count
FROM information_schema.tables t
LEFT JOIN pg_tables ON pg_tables.schemaname = t.table_schema AND pg_tables.tablename = t.table_name
WHERE t.table_schema = 'public'
  AND t.table_type = 'BASE TABLE'
ORDER BY t.table_name;

-- 2. Kiểm tra cột chi tiết của các bảng V1 trọng yếu
SELECT table_name, ordinal_position, column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN (
    'profiles', 'admin_users', 'teacher_classes', 'class_students',
    'exam_sets', 'question_bank', 'exam_papers', 'exam_paper_files', 'teacher_feedback'
  )
ORDER BY table_name, ordinal_position;

-- 3. Kiểm tra các hàm cốt lõi (is_admin, handle_new_user, handle_updated_at) và cấu hình bảo mật
SELECT
  n.nspname AS schema_name,
  p.proname AS function_name,
  pg_get_function_identity_arguments(p.oid) AS arguments,
  p.prosecdef AS is_security_definer,
  p.proconfig AS function_config
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'is_admin', 'handle_new_user', 'handle_updated_at', 'prevent_teacher_id_tamper',
    'get_my_subscription', 'get_my_entitlements', 'get_my_ai_usage',
    'admin_assign_subscription', 'admin_change_subscription', 'admin_update_plan_limits'
  )
ORDER BY p.proname;

-- 4. Kiểm tra các Trigger trên auth.users và các bảng public V1
SELECT
  event_object_schema,
  event_object_table,
  trigger_name,
  event_manipulation,
  action_timing,
  action_statement
FROM information_schema.triggers
WHERE (event_object_schema = 'auth' AND event_object_table = 'users')
   OR (event_object_schema = 'public' AND event_object_table IN (
     'profiles', 'teacher_classes', 'class_students', 'exam_sets',
     'question_bank', 'exam_papers', 'teacher_feedback'
   ))
ORDER BY event_object_schema, event_object_table, trigger_name;

-- 5. Kiểm tra toàn bộ RLS Policies hiện hành trên các bảng V1
SELECT tablename, policyname, permissive, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN (
    'profiles', 'admin_users', 'teacher_classes', 'class_students',
    'exam_sets', 'question_bank', 'exam_papers', 'exam_paper_files', 'teacher_feedback'
  )
ORDER BY tablename, cmd, policyname;

-- 6. Kiểm tra các Khóa ngoại (Foreign Keys) và Index của bảng V1
SELECT
  tc.table_name,
  tc.constraint_name,
  kcu.column_name,
  ccu.table_schema AS foreign_table_schema,
  ccu.table_name AS foreign_table_name,
  ccu.column_name AS foreign_column_name
FROM information_schema.table_constraints tc
JOIN information_schema.key_column_usage kcu
  ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
JOIN information_schema.constraint_column_usage ccu
  ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
WHERE tc.constraint_type = 'FOREIGN KEY'
  AND tc.table_schema = 'public'
ORDER BY tc.table_name, tc.constraint_name;

-- 7. Kiểm tra bảng điểm hoặc bảng tùy chỉnh khác nếu có trong schema public
SELECT tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename IN (
    'profiles', 'admin_users', 'teacher_classes', 'class_students',
    'exam_sets', 'question_bank', 'exam_papers', 'teacher_feedback'
  )
ORDER BY tablename, indexname;

-- 8. Kiểm tra Storage buckets hiện có
SELECT id, name, public, file_size_limit, allowed_mime_types
FROM storage.buckets
ORDER BY id;

-- 9. Kiểm tra quyền GRANT hiện hành cho anon / authenticated trên bảng V1
SELECT table_name, grantee, string_agg(privilege_type, ', ' ORDER BY privilege_type) AS privileges
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND grantee IN ('anon', 'authenticated', 'PUBLIC')
GROUP BY table_name, grantee
ORDER BY table_name, grantee;
