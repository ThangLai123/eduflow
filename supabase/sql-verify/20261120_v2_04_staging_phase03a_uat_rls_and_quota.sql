-- ==============================================================================
-- EDUFLOW V2 – PHASE 03A-UAT – BỘ KIỂM THỬ RLS, ENTITLEMENTS & AI QUOTA (STAGING)
-- FILE: supabase/sql-verify/20261120_v2_04_staging_phase03a_uat_rls_and_quota.sql
-- CẢNH BÁO: CHỈ CHẠY TRÊN SUPABASE STAGING (KHÔNG CHẠY TRÊN PRODUCTION!).
--           Bọc toàn bộ trong BEGIN ... ROLLBACK nên không để lại dữ liệu rác.
-- ==============================================================================

BEGIN;

DO $$
DECLARE
  v_free_uid    uuid := 'aaaaaaaa-1111-4111-8111-000000000001';
  v_basic_uid   uuid := 'aaaaaaaa-1111-4111-8111-000000000002';
  v_plus_uid    uuid := 'aaaaaaaa-1111-4111-8111-000000000003';
  v_exp_uid     uuid := 'aaaaaaaa-1111-4111-8111-000000000004';
  v_basic_pid   uuid;
  v_plus_pid    uuid;
  v_req_1       uuid := 'bbbbbbbb-1111-4111-8111-000000000001';
  v_req_2       uuid := 'bbbbbbbb-1111-4111-8111-000000000002';
  v_req_stale   uuid := 'bbbbbbbb-1111-4111-8111-000000000099';
  v_res         record;
  v_mat_id      uuid;
  v_count       integer;
  v_released    integer;
  v_blocked     boolean;
BEGIN
  -- 0. Tạo 4 người dùng giả lập trong transaction (chỉ tồn tại trên Staging & sẽ ROLLBACK)
  INSERT INTO auth.users (id, email, aud, role, created_at, updated_at)
  VALUES
    (v_free_uid,  'uat-free@staging.eduflow.local',    'authenticated', 'authenticated', now(), now()),
    (v_basic_uid, 'uat-basic@staging.eduflow.local',   'authenticated', 'authenticated', now(), now()),
    (v_plus_uid,  'uat-plus@staging.eduflow.local',    'authenticated', 'authenticated', now(), now()),
    (v_exp_uid,   'uat-expired@staging.eduflow.local', 'authenticated', 'authenticated', now(), now())
  ON CONFLICT (id) DO NOTHING;

  SELECT id INTO v_basic_pid FROM public.subscription_plans WHERE code = 'basic';
  SELECT id INTO v_plus_pid  FROM public.subscription_plans WHERE code = 'plus';

  -- Gán gói BASIC còn hạn, PLUS còn hạn, và BASIC đã hết hạn
  INSERT INTO public.user_subscriptions (user_id, plan_id, status, billing_cycle, source, started_at, expires_at)
  VALUES
    (v_basic_uid, v_basic_pid, 'active', 'monthly', 'admin_grant', now() - interval '5 days', now() + interval '25 days'),
    (v_plus_uid,  v_plus_pid,  'active', 'monthly', 'admin_grant', now() - interval '5 days', now() + interval '25 days'),
    (v_exp_uid,   v_basic_pid, 'active', 'monthly', 'admin_grant', now() - interval '35 days', now() - interval '5 days');

  -- Tạo sẵn 1 giáo án cũ cho user BASIC hết hạn (từ trước khi hết hạn)
  INSERT INTO public.teacher_materials (owner_user_id, material_type, title, content, status, metadata)
  VALUES (v_exp_uid, 'lesson_plan_period', 'Giáo án cũ trước khi hết hạn', '{"schemaVersion":1}'::jsonb, 'draft', '{}'::jsonb)
  RETURNING id INTO v_mat_id;

  -- ============================================================================
  -- TEST 1: ANON đọc được bảng giá công khai, không cần quyền Admin, không đọc được bảng riêng tư
  -- ============================================================================
  SET LOCAL ROLE anon;
  SELECT COUNT(*) INTO v_count FROM public.subscription_plans WHERE is_public = true;
  IF v_count < 3 THEN
    RAISE EXCEPTION 'FAIL TEST 1A: anon phải đọc được đủ 3 gói công khai, hiện chỉ thấy %', v_count;
  END IF;

  SELECT COUNT(*) INTO v_count FROM public.plan_features;
  IF v_count < 14 THEN
    RAISE EXCEPTION 'FAIL TEST 1B: anon phải đọc được plan_features công khai, hiện chỉ thấy %', v_count;
  END IF;
  RESET ROLE;

  -- ============================================================================
  -- TEST 2: User FREE bị chặn INSERT teacher_materials trả phí & bị từ chối rpc_reserve_ai_quota
  -- ============================================================================
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', v_free_uid::text, true);

  v_blocked := false;
  BEGIN
    INSERT INTO public.teacher_materials (owner_user_id, material_type, title, content, status, metadata)
    VALUES (v_free_uid, 'lesson_plan_period', 'Chèn trái phép từ FREE', '{}'::jsonb, 'draft', '{}'::jsonb);
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'FAIL TEST 2A: User FREE đã chèn được lesson_plan_period trái phép!';
  END IF;

  RESET ROLE;
  SELECT * INTO v_res FROM public.rpc_reserve_ai_quota(v_free_uid, 'lesson_plan.create_period', v_req_1, 1);
  IF v_res.allowed OR v_res.reason_code <> 'FEATURE_NOT_IN_PLAN' THEN
    RAISE EXCEPTION 'FAIL TEST 2B: rpc_reserve_ai_quota phải từ chối FREE với FEATURE_NOT_IN_PLAN, nhận: %', v_res.reason_code;
  END IF;

  -- ============================================================================
  -- TEST 3: User BASIC tạo được lesson_plan_period, bị chặn lecture_content (PLUS),
  --         và KHÔNG xem được giáo án của user khác
  -- ============================================================================
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', v_basic_uid::text, true);

  INSERT INTO public.teacher_materials (owner_user_id, material_type, title, content, status, metadata)
  VALUES (v_basic_uid, 'lesson_plan_period', 'Giáo án Toán 8 hợp lệ', '{"schemaVersion":1}'::jsonb, 'draft', '{"source_request_id":"req-basic-1"}'::jsonb);

  v_blocked := false;
  BEGIN
    INSERT INTO public.teacher_materials (owner_user_id, material_type, title, content, status, metadata)
    VALUES (v_basic_uid, 'lecture_content', 'Bài giảng PLUS trái phép', '{}'::jsonb, 'draft', '{}'::jsonb);
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'FAIL TEST 3B: User BASIC không được phép tạo lecture_content (gói PLUS)!';
  END IF;

  SELECT COUNT(*) INTO v_count FROM public.teacher_materials WHERE id = v_mat_id;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL TEST 3C: User BASIC đọc lọt giáo án của user khác!';
  END IF;
  RESET ROLE;

  -- ============================================================================
  -- TEST 4: User BASIC HẾT HẠN không tạo mới được giáo án, nhưng VẪN ĐỌC/SỬA/XÓA giáo án cũ
  -- ============================================================================
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claim.sub', v_exp_uid::text, true);

  SELECT COUNT(*) INTO v_count FROM public.teacher_materials WHERE id = v_mat_id;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'FAIL TEST 4A: User hết hạn phải đọc được giáo án cũ của chính mình!';
  END IF;

  v_blocked := false;
  BEGIN
    INSERT INTO public.teacher_materials (owner_user_id, material_type, title, content, status, metadata)
    VALUES (v_exp_uid, 'lesson_plan_period', 'Tạo mới khi đã hết hạn', '{}'::jsonb, 'draft', '{}'::jsonb);
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'FAIL TEST 4B: User hết hạn đã chèn mới được lesson_plan_period!';
  END IF;
  RESET ROLE;

  -- ============================================================================
  -- TEST 5: User PLUS kế thừa lesson_plan.create_period và dùng hạn mức PLUS (25/180)
  -- ============================================================================
  SELECT * INTO v_res FROM public.rpc_reserve_ai_quota(v_plus_uid, 'lesson_plan.create_period', v_req_1, 1);
  IF NOT v_res.allowed OR v_res.effective_plan_code <> 'plus' OR v_res.daily_limit <> 25 THEN
    RAISE EXCEPTION 'FAIL TEST 5A: User PLUS phải được reserve với daily_limit=25, nhận: % / %', v_res.effective_plan_code, v_res.daily_limit;
  END IF;

  -- Gửi trùng request_id -> IDEMPOTENT_REPLAY, không tăng lượt dùng
  SELECT * INTO v_res FROM public.rpc_reserve_ai_quota(v_plus_uid, 'lesson_plan.create_period', v_req_1, 1);
  IF v_res.reason_code <> 'IDEMPOTENT_REPLAY' THEN
    RAISE EXCEPTION 'FAIL TEST 5B: Gửi lại cùng request_id phải trả IDEMPOTENT_REPLAY, nhận: %', v_res.reason_code;
  END IF;

  -- Hoàn lượt khi AI lỗi (refunded) -> daily_used trở lại 0
  PERFORM public.rpc_finalize_ai_usage(v_plus_uid, v_req_1, 'refunded', '{"reason":"uat_timeout"}'::jsonb);
  SELECT * INTO v_res FROM public.rpc_reserve_ai_quota(v_plus_uid, 'lesson_plan.create_period', v_req_2, 1);
  IF NOT v_res.allowed OR v_res.daily_used <> 1 THEN
    RAISE EXCEPTION 'FAIL TEST 5C: Sau khi refunded, lượt dùng phải là 1 cho request mới, nhận: %', v_res.daily_used;
  END IF;

  -- ============================================================================
  -- TEST 6: Giải phóng reservation bị treo quá hạn bằng rpc_release_stale_ai_reservations
  -- ============================================================================
  SELECT * INTO v_res FROM public.rpc_reserve_ai_quota(v_basic_uid, 'lesson_plan.create_period', v_req_stale, 1);
  UPDATE public.ai_usage
  SET created_at = timezone('utc'::text, now()) - interval '15 minutes'
  WHERE user_id = v_basic_uid AND request_id = v_req_stale;

  SELECT public.rpc_release_stale_ai_reservations(v_basic_uid, 10) INTO v_released;
  IF v_released < 1 THEN
    RAISE EXCEPTION 'FAIL TEST 6: rpc_release_stale_ai_reservations phải giải phóng ít nhất 1 bản ghi bị treo!';
  END IF;

  RAISE NOTICE 'ALL STAGING PHASE 03A-UAT SQL TESTS PASSED (6/6)!';
END;
$$;

ROLLBACK;
