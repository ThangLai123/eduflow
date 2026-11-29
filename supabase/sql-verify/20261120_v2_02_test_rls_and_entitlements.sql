-- ==============================================================================
-- EDUFLOW V2 – PHASE 02A – SCRIPT KIỂM THỬ 18 KỊCH BẢN RLS, ENTITLEMENTS & RPC
-- FILE: supabase/sql-verify/20261120_v2_02_test_rls_and_entitlements.sql
-- ==============================================================================
-- CẢNH BÁO AN TOÀN:
-- - CHỈ CHẠY TRÊN SUPABASE LOCAL HOẶC STAGING. TUYỆT ĐỐI KHÔNG CHẠY TRÊN PRODUCTION.
-- - Toàn bộ script bọc trong BEGIN ... ROLLBACK nên không lưu dữ liệu thử nghiệm sau khi chạy.
-- - Mỗi kịch bản (1..18) kiểm tra đúng yêu cầu Mục XI của đặc tả Phase 02A.
--   Nếu bất kỳ assert nào thất bại -> RAISE EXCEPTION dừng ngay lập tức.
-- ==============================================================================

BEGIN;

DO $$
DECLARE
  v_teacher_a uuid := '11111111-1111-4111-8111-111111111101';
  v_teacher_b uuid := '22222222-2222-4222-8222-222222222202';
  v_admin_u   uuid := '99999999-9999-4999-8999-999999999909';

  v_plan_free  uuid;
  v_plan_basic uuid;
  v_plan_plus  uuid;

  v_ent record;
  v_sub record;
  v_cnt integer;
  v_blocked boolean;
  v_mat_b uuid;
  v_order_a uuid;
  v_audit_cnt integer;
  v_req_id uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  v_quota record;
BEGIN
  -- --------------------------------------------------------------------------
  -- KHỞI TẠO 3 TÀI KHOẢN GIẢ LẬP TRONG GIAO DỊCH (SẼ ROLLBACK KHI KẾT THÚC)
  -- --------------------------------------------------------------------------
  INSERT INTO auth.users (id, email, aud, role, created_at, updated_at)
  VALUES
    (v_teacher_a, 'test_teacher_a@eduflow.local', 'authenticated', 'authenticated', now(), now()),
    (v_teacher_b, 'test_teacher_b@eduflow.local', 'authenticated', 'authenticated', now(), now()),
    (v_admin_u,   'test_admin@eduflow.local',     'authenticated', 'authenticated', now(), now())
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.admin_users (user_id, email, role)
  VALUES (v_admin_u, 'test_admin@eduflow.local', 'admin')
  ON CONFLICT (user_id) DO NOTHING;

  SELECT id INTO v_plan_free  FROM public.subscription_plans WHERE code = 'free';
  SELECT id INTO v_plan_basic FROM public.subscription_plans WHERE code = 'basic';
  SELECT id INTO v_plan_plus  FROM public.subscription_plans WHERE code = 'plus';

  ASSERT v_plan_free IS NOT NULL AND v_plan_basic IS NOT NULL AND v_plan_plus IS NOT NULL,
    'Seed 3 gói free/basic/plus chưa sẵn sàng';

  -- ==========================================================================
  -- TEST 1 & TEST 2: Tài khoản mới chưa có subscription -> FREE, không có quyền AI
  -- ==========================================================================
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_teacher_a, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;

  SELECT * INTO v_ent FROM public.get_my_entitlements() LIMIT 1;
  ASSERT v_ent.effective_plan_code = 'free', 'Test 1 FAIL: Tài khoản mới phải mặc định FREE';
  ASSERT v_ent.is_fallback_free = true, 'Test 1 FAIL: is_fallback_free phải là true';
  ASSERT 'grading.quick_entry' = ANY(v_ent.feature_codes), 'Test 1 FAIL: FREE thiếu grading.quick_entry';
  ASSERT 'classes.manage' = ANY(v_ent.feature_codes), 'Test 1 FAIL: FREE thiếu classes.manage';
  ASSERT 'analytics.view' = ANY(v_ent.feature_codes), 'Test 1 FAIL: FREE thiếu analytics.view';
  ASSERT NOT ('lesson_plan.create_period' = ANY(v_ent.feature_codes)), 'Test 2 FAIL: FREE không được có quyền giáo án AI';
  ASSERT NOT ('lecture.generate' = ANY(v_ent.feature_codes)), 'Test 2 FAIL: FREE không được có quyền thuyết giảng AI';
  ASSERT v_ent.ai_daily_limit = 0 AND v_ent.ai_monthly_limit = 0, 'Test 2 FAIL: FREE phải có hạn mức AI = 0';

  RESET ROLE;

  -- ==========================================================================
  -- TEST 11 (phần chặn giáo viên thường) & TEST 12: Chỉ Admin mới gọi được RPC quản trị + ghi Audit Log
  -- ==========================================================================
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_teacher_a, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;

  v_blocked := false;
  BEGIN
    PERFORM public.admin_assign_subscription(v_teacher_a, 'plus', 'monthly', now() + interval '30 days', 'Tự nâng gói trái phép');
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'Test 11 FAIL: Giáo viên thường gọi được admin_assign_subscription!';

  RESET ROLE;

  -- Admin hợp lệ cấp gói BASIC cho Teacher A
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_u, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;

  SELECT * INTO v_sub FROM public.admin_assign_subscription(
    v_teacher_a, 'basic', 'monthly', now() + interval '30 days', 'Kiểm thử cấp gói BASIC cho GV A'
  );
  ASSERT v_sub.plan_id = v_plan_basic, 'Test 11 FAIL: Admin không cấp được gói BASIC';

  SELECT count(*) INTO v_audit_cnt
  FROM public.subscription_audit_log
  WHERE user_id = v_teacher_a AND action = 'assign' AND actor_user_id = v_admin_u;
  ASSERT v_audit_cnt >= 1, 'Test 12 FAIL: Thiếu bản ghi Audit Log sau khi cấp gói';

  RESET ROLE;

  -- ==========================================================================
  -- TEST 3: BASIC có toàn bộ quyền FREE + quyền tạo giáo án (chưa có quyền PLUS)
  -- ==========================================================================
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_teacher_a, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;

  SELECT * INTO v_ent FROM public.get_my_entitlements() LIMIT 1;
  ASSERT v_ent.effective_plan_code = 'basic', 'Test 3 FAIL: GV A phải ở gói BASIC';
  ASSERT 'grading.quick_entry' = ANY(v_ent.feature_codes), 'Test 3 FAIL: BASIC thiếu quyền kế thừa FREE';
  ASSERT 'lesson_plan.create_period' = ANY(v_ent.feature_codes), 'Test 3 FAIL: BASIC thiếu lesson_plan.create_period';
  ASSERT 'lesson_plan.create_weekly' = ANY(v_ent.feature_codes), 'Test 3 FAIL: BASIC thiếu lesson_plan.create_weekly';
  ASSERT 'lesson_plan.export' = ANY(v_ent.feature_codes), 'Test 3 FAIL: BASIC thiếu lesson_plan.export';
  ASSERT NOT ('lecture.generate' = ANY(v_ent.feature_codes)), 'Test 3 FAIL: BASIC không được có quyền PLUS lecture.generate';

  RESET ROLE;

  -- ==========================================================================
  -- TEST 4: PLUS có toàn bộ quyền BASIC + FREE + quyền nâng cao
  -- ==========================================================================
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin_u, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;

  PERFORM public.admin_change_subscription(
    v_teacher_a, 'plus', 'active', now() + interval '60 days', NULL, 'Nâng GV A lên gói PLUS'
  );

  RESET ROLE;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_teacher_a, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;

  SELECT * INTO v_ent FROM public.get_my_entitlements() LIMIT 1;
  ASSERT v_ent.effective_plan_code = 'plus', 'Test 4 FAIL: GV A phải ở gói PLUS';
  ASSERT 'grading.excel_export' = ANY(v_ent.feature_codes), 'Test 4 FAIL: PLUS thiếu quyền FREE';
  ASSERT 'lesson_plan.create_period' = ANY(v_ent.feature_codes), 'Test 4 FAIL: PLUS thiếu quyền BASIC';
  ASSERT 'lecture.generate' = ANY(v_ent.feature_codes), 'Test 4 FAIL: PLUS thiếu lecture.generate';
  ASSERT 'quick_questions.generate' = ANY(v_ent.feature_codes), 'Test 4 FAIL: PLUS thiếu quick_questions.generate';
  ASSERT 'assessment.generate' = ANY(v_ent.feature_codes), 'Test 4 FAIL: PLUS thiếu assessment.generate';
  ASSERT 'question_bank.compose' = ANY(v_ent.feature_codes), 'Test 4 FAIL: PLUS thiếu question_bank.compose';

  RESET ROLE;

  -- ==========================================================================
  -- TEST 5, 6, 7, 8, 9, 10: Kiểm thử bảo mật RLS chống leo thang đặc quyền của Giáo viên B
  -- ==========================================================================
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_teacher_b, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;

  -- Test 5: GV B không xem được subscription của GV A
  SELECT count(*) INTO v_cnt FROM public.user_subscriptions WHERE user_id = v_teacher_a;
  ASSERT v_cnt = 0, 'Test 5 FAIL: GV B đọc được subscription của GV A!';

  -- Test 6: GV B không thể tự INSERT cấp PLUS
  v_blocked := false;
  BEGIN
    INSERT INTO public.user_subscriptions (user_id, plan_id, status) VALUES (v_teacher_b, v_plan_plus, 'active');
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'Test 6 FAIL: GV B tự INSERT user_subscriptions thành công!';

  -- Test 7: GV B không thể tự UPDATE gia hạn subscription
  v_blocked := false;
  BEGIN
    UPDATE public.user_subscriptions SET expires_at = now() + interval '365 days' WHERE user_id = v_teacher_b;
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'Test 7 FAIL: GV B có quyền UPDATE trên user_subscriptions!';

  -- Test 8: GV B không thể tự sửa giá gói trên subscription_plans
  v_blocked := false;
  BEGIN
    UPDATE public.subscription_plans SET price_monthly_vnd = 1 WHERE code = 'plus';
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'Test 8 FAIL: GV B sửa được giá trên subscription_plans!';

  -- Test 9: GV B không thể ghi (hoặc đọc) payment_events
  v_blocked := false;
  BEGIN
    INSERT INTO public.payment_events (provider, provider_event_id, event_type)
    VALUES ('payos', 'fake-evt-001', 'payment.succeeded');
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'Test 9 FAIL: GV B ghi được payment_events!';

  -- Test 10: GV B không thể tự tạo/sửa ai_usage
  v_blocked := false;
  BEGIN
    INSERT INTO public.ai_usage (user_id, feature_code, request_id, usage_status)
    VALUES (v_teacher_b, 'lecture.generate', gen_random_uuid(), 'succeeded');
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'Test 10 FAIL: GV B tự chèn được ai_usage!';

  -- Test 10b: GV B không gọi được rpc_reserve_ai_quota trực tiếp
  v_blocked := false;
  BEGIN
    PERFORM * FROM public.rpc_reserve_ai_quota(v_teacher_b, 'lecture.generate', gen_random_uuid(), 1);
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'Test 10b FAIL: GV B gọi được rpc_reserve_ai_quota (đáng ra chỉ service_role)!';

  -- Tạo 1 tài liệu cá nhân thuộc GV B để dùng cho Test 15 & Test 16
  INSERT INTO public.teacher_materials (owner_user_id, material_type, title, content, status)
  VALUES (v_teacher_b, 'lesson_plan_period', 'Giáo án riêng của GV B', '{"sections":[]}'::jsonb, 'draft')
  RETURNING id INTO v_mat_b;

  RESET ROLE;

  -- ==========================================================================
  -- TEST 16: Giáo viên A không xem được tài liệu cá nhân của Giáo viên B
  -- ==========================================================================
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_teacher_a, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;

  SELECT count(*) INTO v_cnt FROM public.teacher_materials WHERE id = v_mat_b;
  ASSERT v_cnt = 0, 'Test 16 FAIL: GV A xem được tài liệu của GV B!';

  RESET ROLE;

  -- ==========================================================================
  -- TEST 13: Không thể tồn tại 2 subscription active mâu thuẫn cho cùng 1 user
  -- ==========================================================================
  v_blocked := false;
  BEGIN
    INSERT INTO public.user_subscriptions (user_id, plan_id, status, started_at, expires_at)
    VALUES (v_teacher_a, v_plan_basic, 'active', now(), now() + interval '15 days');
  EXCEPTION WHEN unique_violation THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'Test 13 FAIL: Partial unique index không chặn được 2 subscription active trùng user!';

  -- ==========================================================================
  -- TEST 14 & TEST 15: Hết hạn gói trả quyền về FREE nhưng KHÔNG mất tài liệu cá nhân
  -- ==========================================================================
  -- Cấp BASIC đã hết hạn cho GV B (mô phỏng qua dữ liệu test mức postgres)
  INSERT INTO public.user_subscriptions (user_id, plan_id, status, started_at, expires_at)
  VALUES (v_teacher_b, v_plan_basic, 'active', now() - interval '40 days', now() - interval '5 days');

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_teacher_b, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;

  SELECT * INTO v_ent FROM public.get_my_entitlements() LIMIT 1;
  ASSERT v_ent.effective_plan_code = 'free', 'Test 14 FAIL: Gói đã hết hạn phải tự động hạ quyền hiệu lực về FREE';
  ASSERT v_ent.is_expired = true, 'Test 14 FAIL: Cờ is_expired phải là true';
  ASSERT NOT ('lesson_plan.create_period' = ANY(v_ent.feature_codes)), 'Test 14 FAIL: Gói hết hạn vẫn còn quyền AI!';

  -- GV B vẫn đọc được nguyên vẹn tài liệu cá nhân đã tạo trước khi hết hạn
  SELECT count(*) INTO v_cnt FROM public.teacher_materials WHERE id = v_mat_b;
  ASSERT v_cnt = 1, 'Test 15 FAIL: Tài liệu cá nhân bị ẩn/mất khi gói hết hạn!';

  RESET ROLE;

  -- ==========================================================================
  -- TEST 17: Hai sự kiện thanh toán trùng (provider, provider_event_id) bị chặn tuyệt đối
  -- ==========================================================================
  INSERT INTO public.payment_orders (
    order_code, user_id, plan_id, billing_cycle, amount_vnd, provider, status, expires_at
  )
  VALUES (
    'TEST_EF_ORDER_001', v_teacher_a, v_plan_plus, 'monthly', 99000, 'payos', 'pending', now() + interval '30 minutes'
  )
  RETURNING id INTO v_order_a;

  INSERT INTO public.payment_events (payment_order_id, provider, provider_event_id, event_type, processing_status)
  VALUES (v_order_a, 'payos', 'EVT_IDEM_001', 'payment.succeeded', 'processed');

  v_blocked := false;
  BEGIN
    INSERT INTO public.payment_events (payment_order_id, provider, provider_event_id, event_type, processing_status)
    VALUES (v_order_a, 'payos', 'EVT_IDEM_001', 'payment.succeeded', 'received');
  EXCEPTION WHEN unique_violation THEN
    v_blocked := true;
  END;
  ASSERT v_blocked, 'Test 17 FAIL: Hai sự kiện thanh toán trùng provider_event_id không bị chặn!';

  -- Kiểm tra bổ sung: Quota AI nguyên tử & chống tính trùng request_id (mức service_role)
  SELECT * INTO v_quota FROM public.rpc_reserve_ai_quota(v_teacher_a, 'lecture.generate', v_req_id, 1);
  ASSERT v_quota.allowed = true AND v_quota.reason_code = 'RESERVED', 'Quota test FAIL: Không giữ chỗ được cho GV A (PLUS)';

  SELECT * INTO v_quota FROM public.rpc_reserve_ai_quota(v_teacher_a, 'lecture.generate', v_req_id, 1);
  ASSERT v_quota.reason_code = 'IDEMPOTENT_REPLAY', 'Quota test FAIL: Trùng request_id phải trả IDEMPOTENT_REPLAY';

  -- Hoàn trả lượt khi thất bại
  PERFORM public.rpc_finalize_ai_usage(v_teacher_a, v_req_id, 'failed', '{"error":"timeout"}'::jsonb);

  -- ==========================================================================
  -- TEST 18: Các bảng V1 vẫn tồn tại và truy vấn bình thường (không bị phá vỡ)
  -- ==========================================================================
  PERFORM 1 FROM public.profiles LIMIT 1;
  PERFORM 1 FROM public.teacher_classes LIMIT 1;
  PERFORM 1 FROM public.class_students LIMIT 1;
  PERFORM 1 FROM public.exam_sets LIMIT 1;
  PERFORM 1 FROM public.question_bank LIMIT 1;
  PERFORM 1 FROM public.exam_papers LIMIT 1;

  RAISE NOTICE 'ALL 18 PHASE 02A RLS & ENTITLEMENTS ASSERTIONS PASSED SUCCESSFULLY (WILL ROLLBACK NOW).';
END $$;

ROLLBACK;
