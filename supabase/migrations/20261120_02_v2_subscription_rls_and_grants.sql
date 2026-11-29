-- ==============================================================================
-- EDUFLOW V2 – PHASE 02A – MIGRATION 02
-- FILE: supabase/migrations/20261120_02_v2_subscription_rls_and_grants.sql
-- MỤC ĐÍCH: Bật Row Level Security (RLS), thu hồi quyền thừa và thiết lập
--           chính sách phân quyền Zero-Trust cho toàn bộ 8 bảng V2.
-- ==============================================================================
-- NGUYÊN TẮC BẢO MẬT:
-- - Không thay đổi RLS của bất kỳ bảng V1 nào.
-- - Giáo viên KHÔNG THỂ tự INSERT/UPDATE/DELETE trên:
--   subscription_plans, plan_features, user_subscriptions, subscription_audit_log,
--   payment_orders, payment_events, ai_usage.
-- - Giáo viên CHỈ xem/quản lý tài liệu thuộc owner_user_id = auth.uid() trong teacher_materials.
-- - Tài liệu trong teacher_materials KHÔNG bị khóa xem/xóa khi hết hạn gói (bảo toàn dữ liệu).
-- - payment_events hoàn toàn đóng với giáo viên (chỉ Admin xem qua public.is_admin() và service_role ghi).
-- ==============================================================================

BEGIN;

-- ==============================================================================
-- 1. BẬT ROW LEVEL SECURITY TRÊN TOÀN BỘ 8 BẢNG V2
-- ==============================================================================
ALTER TABLE public.subscription_plans     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plan_features          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_subscriptions     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_orders         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_events         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_usage               ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teacher_materials      ENABLE ROW LEVEL SECURITY;

-- ==============================================================================
-- 2. THU HỒI TOÀN BỘ QUYỀN MẶC ĐỊNH (LEAST-PRIVILEGE BASELINE)
-- ==============================================================================
REVOKE ALL ON TABLE
  public.subscription_plans,
  public.plan_features,
  public.user_subscriptions,
  public.subscription_audit_log,
  public.payment_orders,
  public.payment_events,
  public.ai_usage,
  public.teacher_materials
FROM PUBLIC, anon, authenticated;

-- ==============================================================================
-- 3. CẤP QUYỀN TỐI THIỂU THEO VAI TRÒ
-- ==============================================================================
-- Danh mục gói & quyền: cho phép đọc công khai (phục vụ trang Pricing)
GRANT SELECT ON TABLE public.subscription_plans TO anon, authenticated;
GRANT SELECT ON TABLE public.plan_features      TO anon, authenticated;

-- Gói của tôi, lịch sử gói, đơn thanh toán, lượt AI: CHỈ SELECT cho authenticated
-- Mọi thao tác ghi phải đi qua SECURITY DEFINER RPC (Admin) hoặc service_role (Edge Functions)
GRANT SELECT ON TABLE public.user_subscriptions     TO authenticated;
GRANT SELECT ON TABLE public.subscription_audit_log TO authenticated;
GRANT SELECT ON TABLE public.payment_orders         TO authenticated;
GRANT SELECT ON TABLE public.ai_usage               TO authenticated;

-- Sự kiện thanh toán (webhook): CHỈ SELECT cho authenticated (RLS sẽ giới hạn chỉ public.is_admin())
GRANT SELECT ON TABLE public.payment_events         TO authenticated;

-- Học liệu cá nhân của giáo viên: CRUD trên tài liệu của chính mình
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.teacher_materials TO authenticated;

-- ==============================================================================
-- 4. POLICIES CHO public.subscription_plans
-- ==============================================================================
DROP POLICY IF EXISTS "v2_subscription_plans_public_select" ON public.subscription_plans;
CREATE POLICY "v2_subscription_plans_public_select"
  ON public.subscription_plans
  FOR SELECT
  TO anon, authenticated
  USING (is_public = true OR (auth.uid() IS NOT NULL AND public.is_admin()));

-- ==============================================================================
-- 5. POLICIES CHO public.plan_features
-- ==============================================================================
DROP POLICY IF EXISTS "v2_plan_features_public_select" ON public.plan_features;
CREATE POLICY "v2_plan_features_public_select"
  ON public.plan_features
  FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.subscription_plans sp
      WHERE sp.id = plan_features.plan_id
        AND (sp.is_public = true OR (auth.uid() IS NOT NULL AND public.is_admin()))
    )
  );

-- ==============================================================================
-- 6. POLICIES CHO public.user_subscriptions
-- ==============================================================================
-- Giáo viên chỉ đọc subscription của chính mình; Admin đọc toàn bộ để hỗ trợ & quản trị.
-- Không tạo policy INSERT/UPDATE/DELETE cho authenticated -> chặn tuyệt đối tự nâng gói/gia hạn.
DROP POLICY IF EXISTS "v2_user_subscriptions_select_own_or_admin" ON public.user_subscriptions;
CREATE POLICY "v2_user_subscriptions_select_own_or_admin"
  ON public.user_subscriptions
  FOR SELECT
  TO authenticated
  USING (
    (SELECT auth.uid()) = user_id
    OR public.is_admin()
  );

-- ==============================================================================
-- 7. POLICIES CHO public.subscription_audit_log
-- ==============================================================================
-- Giáo viên xem được lịch sử thay đổi gói của chính mình; Admin xem toàn bộ.
-- Không có policy INSERT/UPDATE/DELETE -> bản ghi lịch sử hoàn toàn bất biến từ client.
DROP POLICY IF EXISTS "v2_subscription_audit_select_own_or_admin" ON public.subscription_audit_log;
CREATE POLICY "v2_subscription_audit_select_own_or_admin"
  ON public.subscription_audit_log
  FOR SELECT
  TO authenticated
  USING (
    (SELECT auth.uid()) = user_id
    OR public.is_admin()
  );

-- ==============================================================================
-- 8. POLICIES CHO public.payment_orders
-- ==============================================================================
-- Giáo viên chỉ đọc đơn hàng của chính mình; Admin xem toàn bộ để đối soát.
-- Không cho phép client tự tạo hoặc cập nhật trạng thái thanh toán.
DROP POLICY IF EXISTS "v2_payment_orders_select_own_or_admin" ON public.payment_orders;
CREATE POLICY "v2_payment_orders_select_own_or_admin"
  ON public.payment_orders
  FOR SELECT
  TO authenticated
  USING (
    (SELECT auth.uid()) = user_id
    OR public.is_admin()
  );

-- ==============================================================================
-- 9. POLICIES CHO public.payment_events
-- ==============================================================================
-- ĐÓNG HOÀN TOÀN với giáo viên. Chỉ Admin được xem payload đã lọc để kiểm tra giao dịch lỗi.
DROP POLICY IF EXISTS "v2_payment_events_admin_select_only" ON public.payment_events;
CREATE POLICY "v2_payment_events_admin_select_only"
  ON public.payment_events
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

-- ==============================================================================
-- 10. POLICIES CHO public.ai_usage
-- ==============================================================================
-- Giáo viên xem lịch sử / mức tiêu thụ AI của chính mình; Admin xem toàn bộ để giám sát chi phí.
-- Không cho phép client tự ghi/xóa lượt sử dụng AI.
DROP POLICY IF EXISTS "v2_ai_usage_select_own_or_admin" ON public.ai_usage;
CREATE POLICY "v2_ai_usage_select_own_or_admin"
  ON public.ai_usage
  FOR SELECT
  TO authenticated
  USING (
    (SELECT auth.uid()) = user_id
    OR public.is_admin()
  );

-- ==============================================================================
-- 11. POLICIES CHO public.teacher_materials
-- ==============================================================================
-- Cách ly tuyệt đối giữa các giáo viên theo owner_user_id = auth.uid().
-- Không kiểm tra trạng thái gói hết hạn ở RLS SELECT/DELETE để bảo toàn dữ liệu cá nhân.
DROP POLICY IF EXISTS "v2_teacher_materials_select_own" ON public.teacher_materials;
CREATE POLICY "v2_teacher_materials_select_own"
  ON public.teacher_materials
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = owner_user_id);

DROP POLICY IF EXISTS "v2_teacher_materials_insert_own" ON public.teacher_materials;
CREATE POLICY "v2_teacher_materials_insert_own"
  ON public.teacher_materials
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = owner_user_id);

DROP POLICY IF EXISTS "v2_teacher_materials_update_own" ON public.teacher_materials;
CREATE POLICY "v2_teacher_materials_update_own"
  ON public.teacher_materials
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = owner_user_id)
  WITH CHECK ((SELECT auth.uid()) = owner_user_id);

DROP POLICY IF EXISTS "v2_teacher_materials_delete_own" ON public.teacher_materials;
CREATE POLICY "v2_teacher_materials_delete_own"
  ON public.teacher_materials
  FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = owner_user_id);

COMMIT;
