-- ==============================================================================
-- EDUFLOW V2 – PROPOSED MIGRATION 15 (CHƯA ÁP DỤNG PRODUCTION):
-- CHÍNH SÁCH DÙNG THỬ PLUS 24 GIỜ, BẢO VỆ NGÂN SÁCH AI, CHỐNG LẠM DỤNG & KHUYẾN MÃI
-- FILE: supabase/migrations/proposed/20261130_15_v2_free_trial_promotions_anti_abuse.sql
-- ==============================================================================
-- NGUYÊN TẮC AN TOÀN & TƯƠNG THÍCH NGƯỢC:
-- 1. Chạy kế tiếp ngay sau Migration 14 (`01 -> 13 + 14 + 15`), KHÔNG sửa đổi
--    file Migration 13 đã chạy Production và KHÔNG ghi đè logic Proration của Migration 14.
-- 2. Mặc định `trial_program_config.enabled = false` để KHÔNG tự bật dùng thử trên
--    Production khi chưa được chủ dự án phê duyệt.
-- 3. KHÔNG thay đổi giá gói BASIC (99k/199k/899k) và PLUS (199k/399k/1.899k),
--    KHÔNG thay đổi quota trả phí (BASIC 8/40, PLUS 25/180), KHÔNG bật `is_purchasable`.
-- 4. KHÔNG tự cấp PLUS cho tài khoản cũ (`eligible_signup_after` mặc định = thời điểm áp dụng).
-- 5. Tách bạch rõ 5 trạng thái tài khoản:
--    FREE | PLUS_TRIAL | BASIC_PAID | PLUS_PAID | ADMIN_TEMPORARY_OVERRIDE.
-- 6. KHÔNG tạo `payment_orders` 0đ giả cho dùng thử, KHÔNG ghi nhận trial thành doanh thu.
-- 7. Hạn mức AI dùng thử (mặc định 10 lượt / trọn vẹn 24 giờ) dùng chung bảng `public.ai_usage`
--    và RPC nguyên tử `rpc_reserve_ai_quota` / `rpc_finalize_ai_usage`, KHÔNG reset lúc 00:00
--    hay sang tháng mới, KHÔNG áp giới hạn trial lên khách hàng trả phí.
-- 8. Có sẵn SAFE ROLLBACK SCRIPT ở cuối tệp.
-- ==============================================================================

BEGIN;

-- ==============================================================================
-- 1. CẤU HÌNH CHƯƠNG TRÌNH DÙNG THỬ & BẢO VỆ NGÂN SÁCH AI (SINGLETON CONFIG)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.trial_program_config (
  id text PRIMARY KEY DEFAULT 'default',
  enabled boolean NOT NULL DEFAULT false,
  emergency_stop boolean NOT NULL DEFAULT false,
  eligible_signup_after timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  duration_hours integer NOT NULL DEFAULT 24,
  trial_ai_quota_limit integer NOT NULL DEFAULT 10,
  max_new_trials_per_day integer NOT NULL DEFAULT 50,
  max_trial_ai_units_per_day integer NOT NULL DEFAULT 400,
  daily_ai_budget_vnd integer NOT NULL DEFAULT 200000,
  monthly_ai_budget_vnd integer NOT NULL DEFAULT 3000000,
  estimated_cost_per_ai_unit_vnd integer NOT NULL DEFAULT 350,
  device_cooldown_days integer NOT NULL DEFAULT 180,
  ip_burst_window_minutes integer NOT NULL DEFAULT 60,
  ip_burst_max_claims integer NOT NULL DEFAULT 3,
  ip_hard_rate_limit_per_hour integer NOT NULL DEFAULT 10,
  require_turnstile boolean NOT NULL DEFAULT false,
  block_disposable_email boolean NOT NULL DEFAULT true,
  anti_abuse_retention_days integer NOT NULL DEFAULT 365,
  updated_by uuid DEFAULT NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),

  CONSTRAINT chk_trial_cfg_singleton CHECK (id = 'default'),
  CONSTRAINT chk_trial_cfg_duration CHECK (duration_hours >= 1 AND duration_hours <= 72),
  CONSTRAINT chk_trial_cfg_quota CHECK (trial_ai_quota_limit >= 1 AND trial_ai_quota_limit <= 100),
  CONSTRAINT chk_trial_cfg_max_trials CHECK (max_new_trials_per_day >= 1 AND max_new_trials_per_day <= 10000),
  CONSTRAINT chk_trial_cfg_max_units CHECK (max_trial_ai_units_per_day >= 1 AND max_trial_ai_units_per_day <= 100000),
  CONSTRAINT chk_trial_cfg_budgets CHECK (
    daily_ai_budget_vnd >= 1000
    AND monthly_ai_budget_vnd >= daily_ai_budget_vnd
    AND estimated_cost_per_ai_unit_vnd >= 1
  ),
  CONSTRAINT chk_trial_cfg_cooldown CHECK (device_cooldown_days >= 1 AND device_cooldown_days <= 730),
  CONSTRAINT chk_trial_cfg_ip_burst CHECK (
    ip_burst_window_minutes >= 5 AND ip_burst_window_minutes <= 1440
    AND ip_burst_max_claims >= 1 AND ip_burst_max_claims <= 100
    AND ip_hard_rate_limit_per_hour >= ip_burst_max_claims AND ip_hard_rate_limit_per_hour <= 500
  ),
  CONSTRAINT chk_trial_cfg_retention CHECK (anti_abuse_retention_days >= 30 AND anti_abuse_retention_days <= 1095)
);

INSERT INTO public.trial_program_config (id)
VALUES ('default')
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.trial_program_config ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.trial_program_config FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.trial_program_config TO authenticated;

DROP POLICY IF EXISTS "v2_trial_config_admin_select" ON public.trial_program_config;
CREATE POLICY "v2_trial_config_admin_select"
  ON public.trial_program_config
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

-- ==============================================================================
-- 2. DANH SÁCH TÊN MIỀN EMAIL TẠM THỜI / DÙNG MỘT LẦN (CÓ KIỂM CHỨNG)
--    KHÔNG BAO GIỜ chặn gmail.com, outlook.com, yahoo.com, icloud.com, .edu.vn
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.disposable_email_domains (
  domain text PRIMARY KEY,
  is_active boolean NOT NULL DEFAULT true,
  note text NOT NULL DEFAULT 'Seed verified disposable email provider',
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT chk_disposable_domain_fmt CHECK (
    domain = lower(trim(domain))
    AND domain ~ '^[a-z0-9.-]+\.[a-z]{2,}$'
    AND domain NOT IN ('gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com', 'yahoo.com', 'icloud.com', 'me.com', 'proton.me', 'protonmail.com')
  )
);

INSERT INTO public.disposable_email_domains (domain) VALUES
  ('10minutemail.com'),
  ('10minutemail.net'),
  ('guerrillamail.com'),
  ('guerrillamail.info'),
  ('guerrillamail.net'),
  ('guerrillamailblock.com'),
  ('mailinator.com'),
  ('maildrop.cc'),
  ('temp-mail.org'),
  ('temp-mail.io'),
  ('tempmail.com'),
  ('tempmailo.com'),
  ('throwawaymail.com'),
  ('yopmail.com'),
  ('yopmail.fr'),
  ('yopmail.net'),
  ('sharklasers.com'),
  ('trashmail.com'),
  ('getnada.com'),
  ('dispostable.com'),
  ('mohmal.com'),
  ('emailondeck.com'),
  ('fakeinbox.com'),
  ('minuteinbox.com'),
  ('mailnesia.com'),
  ('mintemail.com'),
  ('burnermail.io'),
  ('dropmail.me')
ON CONFLICT (domain) DO NOTHING;

ALTER TABLE public.disposable_email_domains ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.disposable_email_domains FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.disposable_email_domains TO authenticated;

DROP POLICY IF EXISTS "v2_disposable_domains_admin_select" ON public.disposable_email_domains;
CREATE POLICY "v2_disposable_domains_admin_select"
  ON public.disposable_email_domains
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

-- ==============================================================================
-- 3. BẢNG QUYỀN DÙNG THỬ PLUS 24 GIỜ: public.trial_grants
--    Tách biệt hoàn toàn khỏi `user_subscriptions` và `subscription_entitlement_overrides`
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.trial_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  plan_id uuid NOT NULL REFERENCES public.subscription_plans(id) ON DELETE RESTRICT,
  source text NOT NULL DEFAULT 'auto_new_user_trial',
  status text NOT NULL DEFAULT 'active',
  starts_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  expires_at timestamptz NOT NULL,
  ai_quota_limit integer NOT NULL DEFAULT 10,
  converted_subscription_id uuid DEFAULT NULL REFERENCES public.user_subscriptions(id) ON DELETE SET NULL,
  converted_plan_code text DEFAULT NULL,
  converted_at timestamptz DEFAULT NULL,
  revoked_at timestamptz DEFAULT NULL,
  revoked_by uuid DEFAULT NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  ended_reason text DEFAULT NULL,
  approved_by uuid DEFAULT NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  approval_note text DEFAULT NULL,
  notified_6h_at timestamptz DEFAULT NULL,
  notified_1h_at timestamptz DEFAULT NULL,
  notified_expired_at timestamptz DEFAULT NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),

  CONSTRAINT uq_trial_grants_one_per_user UNIQUE (user_id),
  CONSTRAINT chk_trial_grants_source CHECK (source IN ('auto_new_user_trial', 'admin_exception_approved')),
  CONSTRAINT chk_trial_grants_status CHECK (status IN ('active', 'expired', 'converted_to_paid', 'revoked')),
  CONSTRAINT chk_trial_grants_dates CHECK (expires_at > starts_at),
  CONSTRAINT chk_trial_grants_quota CHECK (ai_quota_limit >= 1 AND ai_quota_limit <= 100),
  CONSTRAINT chk_trial_grants_converted_plan CHECK (
    converted_plan_code IS NULL OR converted_plan_code IN ('basic', 'plus')
  )
);

CREATE INDEX IF NOT EXISTS idx_trial_grants_status_expires
  ON public.trial_grants (status, expires_at DESC);

CREATE INDEX IF NOT EXISTS idx_trial_grants_created
  ON public.trial_grants (created_at DESC);

ALTER TABLE public.trial_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.trial_grants FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.trial_grants TO authenticated;

DROP POLICY IF EXISTS "v2_trial_grants_select_own_or_admin" ON public.trial_grants;
CREATE POLICY "v2_trial_grants_select_own_or_admin"
  ON public.trial_grants
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id OR public.is_admin());

-- ==============================================================================
-- 4. BẢNG LỊCH SỬ ĐÁNH GIÁ & CHỐNG LẠM DỤNG: public.trial_anti_abuse_records
--    - Chỉ lưu định danh đã băm HMAC-SHA256 phía server + bản che rút gọn hiển thị Admin
--    - `user_id ON DELETE SET NULL` để ngăn xóa tài khoản rồi đăng ký lại nhận tiếp trial
--    - Tuyệt đối KHÔNG lưu mật khẩu, access_token, refresh_token hay IP thô dài hạn
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.trial_anti_abuse_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid DEFAULT NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  email_hmac text NOT NULL,
  email_domain text NOT NULL DEFAULT '',
  device_token_hash text DEFAULT NULL,
  device_mask text DEFAULT NULL,
  ip_hash text DEFAULT NULL,
  ip_mask text DEFAULT NULL,
  decision text NOT NULL,
  risk_level text NOT NULL DEFAULT 'low',
  reason_codes text[] NOT NULL DEFAULT ARRAY[]::text[],
  turnstile_verified boolean NOT NULL DEFAULT false,
  trial_grant_id uuid DEFAULT NULL REFERENCES public.trial_grants(id) ON DELETE SET NULL,
  retain_until timestamptz NOT NULL DEFAULT (timezone('utc'::text, now()) + interval '365 days'),
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),

  CONSTRAINT chk_trial_abuse_decision CHECK (decision IN ('ALLOW_TRIAL', 'DENY_TRIAL', 'REVIEW_REQUIRED')),
  CONSTRAINT chk_trial_abuse_risk CHECK (risk_level IN ('low', 'medium', 'high')),
  CONSTRAINT chk_trial_abuse_email_hmac CHECK (char_length(email_hmac) >= 32)
);

CREATE INDEX IF NOT EXISTS idx_trial_abuse_user_created
  ON public.trial_anti_abuse_records (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_trial_abuse_email_decision
  ON public.trial_anti_abuse_records (email_hmac, decision, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_trial_abuse_device_decision
  ON public.trial_anti_abuse_records (device_token_hash, decision, created_at DESC)
  WHERE device_token_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_trial_abuse_ip_created
  ON public.trial_anti_abuse_records (ip_hash, created_at DESC)
  WHERE ip_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_trial_abuse_retain
  ON public.trial_anti_abuse_records (retain_until);

ALTER TABLE public.trial_anti_abuse_records ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.trial_anti_abuse_records FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.trial_anti_abuse_records TO authenticated;

-- Tuyệt đối KHÔNG cho giáo viên hay anon đọc dữ liệu chống lạm dụng (chỉ Admin)
DROP POLICY IF EXISTS "v2_trial_abuse_admin_only" ON public.trial_anti_abuse_records;
CREATE POLICY "v2_trial_abuse_admin_only"
  ON public.trial_anti_abuse_records
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

-- ==============================================================================
-- 5. BẢNG SỰ KIỆN RATE LIMIT & PHÁT HIỆN BẤT THƯỜNG: public.trial_claim_rate_events
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.trial_claim_rate_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid DEFAULT NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  device_token_hash text DEFAULT NULL,
  ip_hash text DEFAULT NULL,
  outcome text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_trial_rate_ip_created
  ON public.trial_claim_rate_events (ip_hash, created_at DESC)
  WHERE ip_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_trial_rate_device_created
  ON public.trial_claim_rate_events (device_token_hash, created_at DESC)
  WHERE device_token_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_trial_rate_user_created
  ON public.trial_claim_rate_events (user_id, created_at DESC)
  WHERE user_id IS NOT NULL;

ALTER TABLE public.trial_claim_rate_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.trial_claim_rate_events FROM PUBLIC, anon, authenticated;

-- ==============================================================================
-- 6. BẢNG YÊU CẦU XÁC MINH NGOẠI LỆ (DÙNG CHUNG MÁY TÍNH TRƯỜNG HỌC)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.trial_exception_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  school_name text NOT NULL DEFAULT '',
  teacher_note text NOT NULL,
  original_decision text NOT NULL DEFAULT 'DENY_TRIAL',
  original_reason_codes text[] NOT NULL DEFAULT ARRAY[]::text[],
  status text NOT NULL DEFAULT 'pending',
  reviewed_by uuid DEFAULT NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz DEFAULT NULL,
  review_note text DEFAULT NULL,
  granted_trial_id uuid DEFAULT NULL REFERENCES public.trial_grants(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),

  CONSTRAINT chk_trial_exc_note CHECK (char_length(trim(teacher_note)) >= 8 AND char_length(teacher_note) <= 1000),
  CONSTRAINT chk_trial_exc_decision CHECK (original_decision IN ('DENY_TRIAL', 'REVIEW_REQUIRED')),
  CONSTRAINT chk_trial_exc_status CHECK (status IN ('pending', 'approved', 'rejected'))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_trial_exc_one_pending_per_user
  ON public.trial_exception_requests (user_id)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_trial_exc_status_created
  ON public.trial_exception_requests (status, created_at DESC);

ALTER TABLE public.trial_exception_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.trial_exception_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.trial_exception_requests TO authenticated;

DROP POLICY IF EXISTS "v2_trial_exc_select_own_or_admin" ON public.trial_exception_requests;
CREATE POLICY "v2_trial_exc_select_own_or_admin"
  ON public.trial_exception_requests
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id OR public.is_admin());

-- Bảng thông báo dùng thử trong ứng dụng (6h, 1h, hết hạn, kích hoạt — chống gửi lặp)
CREATE TABLE IF NOT EXISTS public.trial_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  notification_type text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT chk_trial_notif_type CHECK (
    notification_type IN ('trial_activated', 'trial_expiring_6h', 'trial_expiring_1h', 'trial_expired')
  )
);

CREATE INDEX IF NOT EXISTS idx_trial_notifications_user_created
  ON public.trial_notifications (user_id, created_at DESC);

ALTER TABLE public.trial_notifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.trial_notifications FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE (is_read) ON TABLE public.trial_notifications TO authenticated;

DROP POLICY IF EXISTS "v2_trial_notif_select_own" ON public.trial_notifications;
CREATE POLICY "v2_trial_notif_select_own"
  ON public.trial_notifications
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id OR public.is_admin());

DROP POLICY IF EXISTS "v2_trial_notif_update_own" ON public.trial_notifications;
CREATE POLICY "v2_trial_notif_update_own"
  ON public.trial_notifications
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

-- ==============================================================================
-- 7. MỞ RỘNG promotions.target_audience BỔ SUNG `returning_expired` (MẪU 05)
-- ==============================================================================
ALTER TABLE public.promotions DROP CONSTRAINT IF EXISTS chk_promotions_audience;
ALTER TABLE public.promotions
  ADD CONSTRAINT chk_promotions_audience CHECK (
    target_audience IN (
      'all_eligible',
      'new_customers',
      'same_plan_renewal',
      'plan_upgrade',
      'returning_expired',
      'specific_users'
    )
  );

ALTER TABLE public.admin_activity_logs DROP CONSTRAINT IF EXISTS chk_admin_activity_module;
ALTER TABLE public.admin_activity_logs
  ADD CONSTRAINT chk_admin_activity_module CHECK (
    module IN ('plans', 'promotions', 'announcements', 'faq', 'settings', 'subscriptions', 'orders', 'feedback', 'trial_anti_abuse')
  );

-- ==============================================================================
-- 8. CẬP NHẬT HÀM TẬP TRUNG QUYỀN HIỆU LỰC: fn_v2_resolve_effective_entitlement
--    Tôn trọng trọn vẹn thứ tự ưu tiên theo thời gian server UTC:
--      1. Active Paid Subscription (BASIC_PAID / PLUS_PAID) -> ưu tiên hơn PLUS_TRIAL
--      2. Admin Temporary Override (nếu cao hơn gói nền hiện tại)
--      3. Active PLUS_TRIAL (trial_grants còn hạn `starts_at <= now < expires_at`)
--      4. Fallback FREE tự động khi hết hạn (KHÔNG phụ thuộc logout/cron/Admin)
--    Giữ nguyên chữ ký 30 cột của Migration 11 để tương thích 100% các hàm phụ thuộc!
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.fn_v2_resolve_effective_entitlement(p_user_id uuid)
RETURNS TABLE (
  base_subscription_id uuid,
  user_id uuid,
  base_plan_id uuid,
  base_plan_code text,
  base_plan_name text,
  base_tier_level integer,
  base_subscription_status text,
  base_billing_cycle text,
  base_started_at timestamptz,
  base_expires_at timestamptz,
  base_grace_until timestamptz,
  base_cancelled_at timestamptz,
  base_is_fallback_free boolean,
  base_is_expired boolean,
  base_in_grace_period boolean,

  has_active_override boolean,
  override_id uuid,
  override_plan_id uuid,
  override_plan_code text,
  override_plan_name text,
  override_starts_at timestamptz,
  override_expires_at timestamptz,
  override_reason text,

  effective_plan_id uuid,
  effective_plan_code text,
  effective_plan_name text,
  effective_tier_level integer,
  effective_is_fallback_free boolean,
  effective_ai_daily_limit integer,
  effective_ai_monthly_limit integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := timezone('utc'::text, now());
  v_free public.subscription_plans%ROWTYPE;
  v_sub public.user_subscriptions%ROWTYPE;
  v_base_plan public.subscription_plans%ROWTYPE;
  v_base_eff_plan public.subscription_plans%ROWTYPE;
  v_has_sub boolean := false;

  v_base_status text := 'default_free';
  v_base_cycle text := 'none';
  v_base_fallback_free boolean := true;
  v_base_expired boolean := false;
  v_base_in_grace boolean := false;

  v_ov public.subscription_entitlement_overrides%ROWTYPE;
  v_ov_plan public.subscription_plans%ROWTYPE;
  v_use_override boolean := false;

  v_trial public.trial_grants%ROWTYPE;
  v_trial_plan public.subscription_plans%ROWTYPE;
  v_use_trial boolean := false;

  v_eff_plan public.subscription_plans%ROWTYPE;
  v_eff_daily_limit integer := 0;
  v_eff_monthly_limit integer := 0;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_INPUT: p_user_id không được rỗng.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_free
  FROM public.subscription_plans
  WHERE code = 'free'
  LIMIT 1;

  IF v_free.id IS NULL THEN
    RAISE EXCEPTION 'CONFIG_MISSING: Gói mặc định free chưa được khởi tạo.';
  END IF;

  -- A. Xác định Base Subscription (gói gốc đã mua/được gán trong user_subscriptions)
  SELECT * INTO v_sub
  FROM public.user_subscriptions us
  WHERE us.user_id = p_user_id
  ORDER BY
    CASE WHEN us.status IN ('active', 'grace_period') THEN 0 ELSE 1 END,
    us.created_at DESC
  LIMIT 1;

  v_has_sub := FOUND;

  IF NOT v_has_sub THEN
    v_base_plan := v_free;
    v_base_eff_plan := v_free;
    v_base_status := 'default_free';
    v_base_cycle := 'none';
    v_base_fallback_free := true;
    v_base_expired := false;
    v_base_in_grace := false;
  ELSE
    SELECT * INTO v_base_plan
    FROM public.subscription_plans sp
    WHERE sp.id = v_sub.plan_id;

    v_base_cycle := v_sub.billing_cycle;

    IF v_sub.status = 'active' AND (v_sub.expires_at IS NULL OR v_sub.expires_at > v_now) THEN
      v_base_eff_plan := v_base_plan;
      v_base_status := 'active';
      v_base_fallback_free := false;
      v_base_expired := false;
      v_base_in_grace := false;
    ELSIF (
      (v_sub.status = 'grace_period' AND v_sub.grace_until IS NOT NULL AND v_sub.grace_until > v_now)
      OR (v_sub.status = 'active' AND v_sub.expires_at IS NOT NULL AND v_sub.expires_at <= v_now AND v_sub.grace_until IS NOT NULL AND v_sub.grace_until > v_now)
    ) THEN
      v_base_eff_plan := v_base_plan;
      v_base_status := 'grace_period';
      v_base_fallback_free := false;
      v_base_expired := false;
      v_base_in_grace := true;
    ELSE
      v_base_eff_plan := v_free;
      v_base_status := CASE WHEN v_sub.status = 'cancelled' THEN 'cancelled' ELSE 'expired' END;
      v_base_fallback_free := true;
      v_base_expired := true;
      v_base_in_grace := false;
    END IF;
  END IF;

  -- B. Kiểm tra Admin Temporary Override đang hiệu lực
  SELECT * INTO v_ov
  FROM public.subscription_entitlement_overrides ov
  WHERE ov.user_id = p_user_id
    AND ov.revoked_at IS NULL
    AND ov.starts_at <= v_now
    AND ov.expires_at > v_now
  ORDER BY ov.created_at DESC
  LIMIT 1;

  IF FOUND THEN
    SELECT * INTO v_ov_plan
    FROM public.subscription_plans sp
    WHERE sp.id = v_ov.override_plan_id;

    IF v_ov_plan.id IS NOT NULL AND v_ov_plan.tier_level > v_base_eff_plan.tier_level THEN
      v_use_override := true;
    END IF;
  END IF;

  -- C. Kiểm tra PLUS_TRIAL đang hiệu lực (chỉ áp dụng khi KHÔNG có gói trả phí active & KHÔNG có Admin override)
  IF NOT v_use_override AND v_base_eff_plan.code = 'free' THEN
    SELECT * INTO v_trial
    FROM public.trial_grants tg
    WHERE tg.user_id = p_user_id
      AND tg.status = 'active'
      AND tg.revoked_at IS NULL
      AND tg.starts_at <= v_now
      AND tg.expires_at > v_now
    LIMIT 1;

    IF FOUND THEN
      SELECT * INTO v_trial_plan
      FROM public.subscription_plans sp
      WHERE sp.id = v_trial.plan_id;

      IF v_trial_plan.id IS NOT NULL THEN
        v_use_trial := true;
      END IF;
    END IF;
  END IF;

  -- D. Chốt Effective Entitlements & Hạn mức AI tương ứng
  IF v_use_override THEN
    v_eff_plan := v_ov_plan;
    v_eff_daily_limit := v_ov_plan.ai_daily_limit;
    v_eff_monthly_limit := v_ov_plan.ai_monthly_limit;
  ELSIF v_use_trial THEN
    v_eff_plan := v_trial_plan;
    -- Trial dùng quota riêng trọn 24h (mặc định 10 lượt), KHÔNG dùng 25/180 của PLUS trả phí
    v_eff_daily_limit := v_trial.ai_quota_limit;
    v_eff_monthly_limit := v_trial.ai_quota_limit;
  ELSE
    v_eff_plan := v_base_eff_plan;
    v_eff_daily_limit := v_base_eff_plan.ai_daily_limit;
    v_eff_monthly_limit := v_base_eff_plan.ai_monthly_limit;
  END IF;

  RETURN QUERY SELECT
    CASE WHEN v_has_sub THEN v_sub.id ELSE NULL::uuid END,
    p_user_id,
    v_base_plan.id,
    v_base_plan.code,
    v_base_plan.name,
    v_base_plan.tier_level,
    v_base_status,
    v_base_cycle,
    CASE WHEN v_has_sub THEN v_sub.started_at ELSE NULL::timestamptz END,
    CASE WHEN v_has_sub THEN v_sub.expires_at ELSE NULL::timestamptz END,
    CASE WHEN v_has_sub THEN v_sub.grace_until ELSE NULL::timestamptz END,
    CASE WHEN v_has_sub THEN v_sub.cancelled_at ELSE NULL::timestamptz END,
    v_base_fallback_free,
    v_base_expired,
    v_base_in_grace,

    v_use_override,
    CASE WHEN v_use_override THEN v_ov.id ELSE NULL::uuid END,
    CASE WHEN v_use_override THEN v_ov_plan.id ELSE NULL::uuid END,
    CASE WHEN v_use_override THEN v_ov_plan.code ELSE NULL::text END,
    CASE WHEN v_use_override THEN v_ov_plan.name ELSE NULL::text END,
    CASE WHEN v_use_override THEN v_ov.starts_at ELSE NULL::timestamptz END,
    CASE WHEN v_use_override THEN v_ov.expires_at ELSE NULL::timestamptz END,
    CASE WHEN v_use_override THEN v_ov.reason ELSE NULL::text END,

    v_eff_plan.id,
    v_eff_plan.code,
    v_eff_plan.name,
    v_eff_plan.tier_level,
    (v_eff_plan.code = 'free'),
    v_eff_daily_limit,
    v_eff_monthly_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_v2_resolve_effective_entitlement(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_v2_resolve_effective_entitlement(uuid) TO service_role;

-- ==============================================================================
-- 9. ĐỒNG BỘ get_my_ai_usage() CHO PLUS_TRIAL (KHÔNG RESET LÚC 00:00 / THÁNG MỚI)
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.get_my_ai_usage()
RETURNS TABLE (
  user_id uuid,
  effective_plan_code text,
  quota_timezone text,
  usage_date date,
  usage_month text,
  daily_limit integer,
  daily_used integer,
  daily_remaining integer,
  monthly_limit integer,
  monthly_used integer,
  monthly_remaining integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_now timestamptz := timezone('utc'::text, now());
  v_today date := (timezone('Asia/Ho_Chi_Minh'::text, v_now))::date;
  v_month text := to_char(timezone('Asia/Ho_Chi_Minh'::text, v_now), 'YYYY-MM');
  v_eff record;
  v_trial public.trial_grants%ROWTYPE;
  v_is_trial boolean := false;
  v_daily_used integer := 0;
  v_monthly_used integer := 0;
  v_trial_used integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Yêu cầu đăng nhập để xem hạn mức AI.' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_eff
  FROM public.fn_v2_resolve_effective_entitlement(v_uid)
  LIMIT 1;

  IF NOT v_eff.has_active_override AND v_eff.base_is_fallback_free AND v_eff.effective_plan_code <> 'free' THEN
    SELECT * INTO v_trial
    FROM public.trial_grants tg
    WHERE tg.user_id = v_uid
      AND tg.status = 'active'
      AND tg.revoked_at IS NULL
      AND tg.starts_at <= v_now
      AND tg.expires_at > v_now
    LIMIT 1;
    v_is_trial := FOUND;
  END IF;

  IF v_is_trial THEN
    -- Tính tổng lượt đã dùng trong toàn bộ cửa sổ trial (KHÔNG reset lúc 00:00 hay đổi tháng)
    SELECT COALESCE(SUM(au.units_consumed), 0)::integer INTO v_trial_used
    FROM public.ai_usage au
    WHERE au.user_id = v_uid
      AND au.usage_status IN ('reserved', 'succeeded')
      AND (
        (au.metadata ->> 'trial_grant_id') = v_trial.id::text
        OR (au.created_at >= v_trial.starts_at AND au.created_at <= v_trial.expires_at)
      );

    RETURN QUERY SELECT
      v_uid,
      v_eff.effective_plan_code,
      'Asia/Ho_Chi_Minh'::text,
      v_today,
      v_month,
      v_trial.ai_quota_limit,
      v_trial_used,
      GREATEST(0, v_trial.ai_quota_limit - v_trial_used),
      v_trial.ai_quota_limit,
      v_trial_used,
      GREATEST(0, v_trial.ai_quota_limit - v_trial_used);
    RETURN;
  END IF;

  -- Khách hàng trả phí / FREE / Admin override: tính theo ngày & tháng VN bình thường (không reset lịch sử)
  SELECT COALESCE(SUM(au.units_consumed), 0)::integer INTO v_daily_used
  FROM public.ai_usage au
  WHERE au.user_id = v_uid
    AND au.usage_date = v_today
    AND au.usage_status IN ('reserved', 'succeeded');

  SELECT COALESCE(SUM(au.units_consumed), 0)::integer INTO v_monthly_used
  FROM public.ai_usage au
  WHERE au.user_id = v_uid
    AND au.usage_month = v_month
    AND au.usage_status IN ('reserved', 'succeeded');

  RETURN QUERY SELECT
    v_uid,
    v_eff.effective_plan_code,
    'Asia/Ho_Chi_Minh'::text,
    v_today,
    v_month,
    v_eff.effective_ai_daily_limit,
    v_daily_used,
    GREATEST(0, v_eff.effective_ai_daily_limit - v_daily_used),
    v_eff.effective_ai_monthly_limit,
    v_monthly_used,
    GREATEST(0, v_eff.effective_ai_monthly_limit - v_monthly_used);
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_ai_usage() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_ai_usage() TO authenticated;

-- ==============================================================================
-- 10. ĐỒNG BỘ rpc_reserve_ai_quota(...) VỚI QUOTA TRIAL RIÊNG & BẢO VỆ NGÂN SÁCH AI
--     - Kiểm tra nguyên tử (advisory lock theo user + lock ngân sách trial toàn hệ thống)
--     - KHÔNG reset quota trial qua 00:00 hay sang tháng mới
--     - KHÔNG áp giới hạn trial / emergency_stop lên khách hàng BASIC / PLUS trả phí
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.rpc_reserve_ai_quota(
  p_user_id uuid,
  p_feature_code text,
  p_request_id uuid,
  p_units integer DEFAULT 1,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS TABLE (
  allowed boolean,
  reason_code text,
  usage_id uuid,
  effective_plan_code text,
  daily_used integer,
  daily_limit integer,
  monthly_used integer,
  monthly_limit integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := timezone('utc'::text, now());
  v_today date := (timezone('Asia/Ho_Chi_Minh'::text, v_now))::date;
  v_month text := to_char(timezone('Asia/Ho_Chi_Minh'::text, v_now), 'YYYY-MM');
  v_existing public.ai_usage%ROWTYPE;
  v_eff record;
  v_existing_plan public.subscription_plans%ROWTYPE;
  v_has_feature boolean := false;
  v_daily_used integer := 0;
  v_monthly_used integer := 0;
  v_inserted_id uuid;
  v_final_meta jsonb;

  v_trial public.trial_grants%ROWTYPE;
  v_is_trial boolean := false;
  v_cfg public.trial_program_config%ROWTYPE;
  v_trial_used integer := 0;
  v_global_trial_units_today integer := 0;
  v_global_trial_units_month integer := 0;
BEGIN
  IF p_user_id IS NULL OR p_request_id IS NULL OR p_units < 1 THEN
    RAISE EXCEPTION 'INVALID_INPUT: Thiếu p_user_id, p_request_id hoặc p_units không hợp lệ.' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 20260301));

  -- 1. Idempotency theo (user_id, request_id)
  SELECT * INTO v_existing
  FROM public.ai_usage au
  WHERE au.user_id = p_user_id AND au.request_id = p_request_id
  LIMIT 1;

  IF FOUND THEN
    SELECT * INTO v_existing_plan FROM public.subscription_plans WHERE id = v_existing.plan_id;
    RETURN QUERY SELECT
      (v_existing.usage_status IN ('reserved', 'succeeded')),
      'IDEMPOTENT_REPLAY'::text,
      v_existing.id,
      COALESCE(v_existing_plan.code, 'free'),
      0, COALESCE(v_existing_plan.ai_daily_limit, 0),
      0, COALESCE(v_existing_plan.ai_monthly_limit, 0);
    RETURN;
  END IF;

  -- 2. Xác định quyền hiệu lực tập trung (Base Subscription + Override + PLUS_TRIAL)
  SELECT * INTO v_eff
  FROM public.fn_v2_resolve_effective_entitlement(p_user_id)
  LIMIT 1;

  -- 3. Kiểm tra feature_code theo tier_level hiệu lực
  SELECT EXISTS (
    SELECT 1
    FROM public.plan_features pf
    JOIN public.subscription_plans sp ON sp.id = pf.plan_id
    WHERE sp.tier_level <= v_eff.effective_tier_level
      AND pf.feature_code = p_feature_code
      AND pf.enabled = true
      AND NOT EXISTS (
        SELECT 1
        FROM public.plan_features pf_deny
        JOIN public.subscription_plans sp_deny ON sp_deny.id = pf_deny.plan_id
        WHERE sp_deny.tier_level <= v_eff.effective_tier_level
          AND sp_deny.tier_level > sp.tier_level
          AND pf_deny.feature_code = pf.feature_code
          AND pf_deny.enabled = false
      )
  ) INTO v_has_feature;

  IF NOT v_has_feature THEN
    RETURN QUERY SELECT
      false, 'FEATURE_NOT_IN_PLAN'::text, NULL::uuid, v_eff.effective_plan_code,
      0, v_eff.effective_ai_daily_limit, 0, v_eff.effective_ai_monthly_limit;
    RETURN;
  END IF;

  -- 4. Kiểm tra xem tài khoản có đang chạy trên quyền PLUS_TRIAL không
  IF NOT v_eff.has_active_override AND v_eff.base_is_fallback_free AND v_eff.effective_plan_code <> 'free' THEN
    SELECT * INTO v_trial
    FROM public.trial_grants tg
    WHERE tg.user_id = p_user_id
      AND tg.status = 'active'
      AND tg.revoked_at IS NULL
      AND tg.starts_at <= v_now
      AND tg.expires_at > v_now
    LIMIT 1;
    v_is_trial := FOUND;
  END IF;

  IF v_is_trial THEN
    -- Khóa tuần tự kiểm tra ngân sách trial toàn hệ thống để chống vượt giới hạn khi gọi đồng thời
    PERFORM pg_advisory_xact_lock(hashtextextended('eduflow_trial_global_budget', 20261130));

    SELECT * INTO v_cfg FROM public.trial_program_config WHERE id = 'default';

    -- 4a. Công tắc bảo vệ khẩn cấp ngân sách AI trial (CHỈ ảnh hưởng tài khoản trial, không ảnh hưởng trả phí)
    IF COALESCE(v_cfg.emergency_stop, false) THEN
      RETURN QUERY SELECT
        false, 'TRIAL_BUDGET_PAUSED'::text, NULL::uuid, v_eff.effective_plan_code,
        0, v_trial.ai_quota_limit, 0, v_trial.ai_quota_limit;
      RETURN;
    END IF;

    -- 4b. Tổng lượt AI đã dùng trong suốt 24h trial (KHÔNG reset lúc 00:00 hay tháng mới)
    SELECT COALESCE(SUM(au.units_consumed), 0)::integer INTO v_trial_used
    FROM public.ai_usage au
    WHERE au.user_id = p_user_id
      AND au.usage_status IN ('reserved', 'succeeded')
      AND (
        (au.metadata ->> 'trial_grant_id') = v_trial.id::text
        OR (au.created_at >= v_trial.starts_at AND au.created_at <= v_trial.expires_at)
      );

    IF (v_trial_used + p_units) > v_trial.ai_quota_limit THEN
      RETURN QUERY SELECT
        false, 'TRIAL_QUOTA_EXCEEDED'::text, NULL::uuid, v_eff.effective_plan_code,
        v_trial_used, v_trial.ai_quota_limit, v_trial_used, v_trial.ai_quota_limit;
      RETURN;
    END IF;

    -- 4c. Tổng lượt & ngân sách AI trial toàn hệ thống theo ngày và tháng
    SELECT COALESCE(SUM(au.units_consumed), 0)::integer INTO v_global_trial_units_today
    FROM public.ai_usage au
    WHERE au.usage_date = v_today
      AND au.usage_status IN ('reserved', 'succeeded')
      AND (au.metadata ->> 'entitlement_source') = 'plus_trial';

    SELECT COALESCE(SUM(au.units_consumed), 0)::integer INTO v_global_trial_units_month
    FROM public.ai_usage au
    WHERE au.usage_month = v_month
      AND au.usage_status IN ('reserved', 'succeeded')
      AND (au.metadata ->> 'entitlement_source') = 'plus_trial';

    IF (v_global_trial_units_today + p_units) > COALESCE(v_cfg.max_trial_ai_units_per_day, 400)
       OR ((v_global_trial_units_today + p_units) * COALESCE(v_cfg.estimated_cost_per_ai_unit_vnd, 350)) > COALESCE(v_cfg.daily_ai_budget_vnd, 200000)
       OR ((v_global_trial_units_month + p_units) * COALESCE(v_cfg.estimated_cost_per_ai_unit_vnd, 350)) > COALESCE(v_cfg.monthly_ai_budget_vnd, 3000000)
    THEN
      RETURN QUERY SELECT
        false, 'TRIAL_GLOBAL_BUDGET_EXCEEDED'::text, NULL::uuid, v_eff.effective_plan_code,
        v_trial_used, v_trial.ai_quota_limit, v_trial_used, v_trial.ai_quota_limit;
      RETURN;
    END IF;

    v_final_meta := COALESCE(p_metadata, '{}'::jsonb) || jsonb_build_object(
      'entitlement_source', 'plus_trial',
      'trial_grant_id', v_trial.id,
      'base_plan_code', 'free',
      'effective_plan_code', v_eff.effective_plan_code
    );

    INSERT INTO public.ai_usage (
      user_id, plan_id, feature_code, request_id, usage_status,
      units_consumed, usage_date, usage_month, metadata
    )
    VALUES (
      p_user_id, v_eff.effective_plan_id, p_feature_code, p_request_id, 'reserved',
      p_units, v_today, v_month, v_final_meta
    )
    RETURNING id INTO v_inserted_id;

    RETURN QUERY SELECT
      true, 'RESERVED'::text, v_inserted_id, v_eff.effective_plan_code,
      (v_trial_used + p_units), v_trial.ai_quota_limit,
      (v_trial_used + p_units), v_trial.ai_quota_limit;
    RETURN;
  END IF;

  -- 5. Luồng khách hàng trả phí (BASIC / PLUS) hoặc Admin Override:
  --    KHÔNG áp giới hạn trial; KHÔNG reset lượt đã dùng từ ngày/tháng trước đó
  SELECT COALESCE(SUM(au.units_consumed), 0)::integer INTO v_daily_used
  FROM public.ai_usage au
  WHERE au.user_id = p_user_id
    AND au.usage_date = v_today
    AND au.usage_status IN ('reserved', 'succeeded');

  SELECT COALESCE(SUM(au.units_consumed), 0)::integer INTO v_monthly_used
  FROM public.ai_usage au
  WHERE au.user_id = p_user_id
    AND au.usage_month = v_month
    AND au.usage_status IN ('reserved', 'succeeded');

  IF (v_daily_used + p_units) > v_eff.effective_ai_daily_limit THEN
    RETURN QUERY SELECT
      false, 'DAILY_QUOTA_EXCEEDED'::text, NULL::uuid, v_eff.effective_plan_code,
      v_daily_used, v_eff.effective_ai_daily_limit, v_monthly_used, v_eff.effective_ai_monthly_limit;
    RETURN;
  END IF;

  IF (v_monthly_used + p_units) > v_eff.effective_ai_monthly_limit THEN
    RETURN QUERY SELECT
      false, 'MONTHLY_QUOTA_EXCEEDED'::text, NULL::uuid, v_eff.effective_plan_code,
      v_daily_used, v_eff.effective_ai_daily_limit, v_monthly_used, v_eff.effective_ai_monthly_limit;
    RETURN;
  END IF;

  v_final_meta := COALESCE(p_metadata, '{}'::jsonb) || jsonb_build_object(
    'entitlement_source', CASE WHEN v_eff.has_active_override THEN 'admin_override' ELSE 'paid_subscription' END,
    'base_plan_code', v_eff.base_plan_code,
    'effective_plan_code', v_eff.effective_plan_code
  );
  IF v_eff.has_active_override THEN
    v_final_meta := v_final_meta || jsonb_build_object('entitlement_override_id', v_eff.override_id);
  END IF;

  INSERT INTO public.ai_usage (
    user_id, plan_id, feature_code, request_id, usage_status,
    units_consumed, usage_date, usage_month, metadata
  )
  VALUES (
    p_user_id, v_eff.effective_plan_id, p_feature_code, p_request_id, 'reserved',
    p_units, v_today, v_month, v_final_meta
  )
  RETURNING id INTO v_inserted_id;

  RETURN QUERY SELECT
    true, 'RESERVED'::text, v_inserted_id, v_eff.effective_plan_code,
    (v_daily_used + p_units), v_eff.effective_ai_daily_limit,
    (v_monthly_used + p_units), v_eff.effective_ai_monthly_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_reserve_ai_quota(uuid, text, uuid, integer, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_reserve_ai_quota(uuid, text, uuid, integer, jsonb) TO service_role;

-- ==============================================================================
-- 11. TRIGGER TỰ ĐỘNG KẾT THÚC QUYỀN TRIAL KHI KÍCH HOẠT GÓI TRẢ PHÍ THÀNH CÔNG
--     - Không cần sửa lại ruột `rpc_activate_paid_subscription` của Migration 14!
--     - Chạy nguyên tử trong cùng transaction khi `user_subscriptions` được kích hoạt
--       từ `payment_order` (BASIC hoặc PLUS).
--     - Không xóa lịch sử AI usage, không để hết hạn trial ghi đè gói trả phí!
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.fn_v2_end_trial_on_paid_subscription()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := timezone('utc'::text, now());
  v_plan_code text;
BEGIN
  IF NEW.status = 'active' AND NEW.source IN ('payment', 'payment_order') THEN
    SELECT code INTO v_plan_code FROM public.subscription_plans WHERE id = NEW.plan_id LIMIT 1;
    IF v_plan_code IN ('basic', 'plus') THEN
      UPDATE public.trial_grants
      SET status = 'converted_to_paid',
          converted_subscription_id = NEW.id,
          converted_plan_code = v_plan_code,
          converted_at = v_now,
          ended_reason = 'converted_to_paid_plan',
          updated_at = v_now
      WHERE user_id = NEW.user_id
        AND status IN ('active', 'expired')
        AND converted_subscription_id IS NULL;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_v2_end_trial_on_paid_sub ON public.user_subscriptions;
CREATE TRIGGER trg_v2_end_trial_on_paid_sub
  AFTER INSERT OR UPDATE OF status, plan_id, expires_at
  ON public.user_subscriptions
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_v2_end_trial_on_paid_subscription();

-- ==============================================================================
-- 12. CẬP NHẬT preview_promotion_for_checkout & fn_v2_compute_upgrade_proration
--     HỖ TRỢ ĐỐI TƯỢNG `returning_expired` (MẪU 05) VÀ ĐẢM BẢO PLUS_TRIAL VẪN
--     ĐƯỢC HƯỞNG ƯU ĐÃI `new_customers` KHI MUA GÓI TRẢ PHÍ LẦN ĐẦU
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.fn_v2_user_matches_promo_audience(
  p_user_id uuid,
  p_target_audience text,
  p_target_user_ids uuid[],
  p_target_plan_id uuid,
  p_target_tier_level integer,
  p_now timestamptz DEFAULT timezone('utc'::text, now())
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_has_paid_before boolean := false;
  v_has_any_active_paid boolean := false;
  v_has_same_active_sub boolean := false;
  v_is_upgrade_context boolean := false;
BEGIN
  IF p_target_audience = 'all_eligible' THEN
    RETURN true;
  END IF;

  IF p_user_id IS NULL THEN
    -- Khách chưa đăng nhập: chỉ hiển thị preview cho `all_eligible` và `new_customers`
    RETURN p_target_audience IN ('all_eligible', 'new_customers');
  END IF;

  -- Lưu ý: `trial_grants` KHÔNG có bản ghi trong `payment_orders` -> người dùng PLUS_TRIAL
  -- chưa từng thanh toán vẫn có `v_has_paid_before = false` (đủ điều kiện `new_customers`!).
  SELECT EXISTS(
    SELECT 1 FROM public.payment_orders WHERE user_id = p_user_id AND status = 'paid'
  ) INTO v_has_paid_before;

  SELECT EXISTS(
    SELECT 1
    FROM public.user_subscriptions s
    JOIN public.subscription_plans sp ON sp.id = s.plan_id
    WHERE s.user_id = p_user_id
      AND s.status IN ('active', 'grace_period')
      AND (s.expires_at IS NULL OR s.expires_at > p_now)
      AND sp.code <> 'free'
  ) INTO v_has_any_active_paid;

  SELECT EXISTS(
    SELECT 1
    FROM public.user_subscriptions s
    WHERE s.user_id = p_user_id
      AND s.plan_id = p_target_plan_id
      AND s.status IN ('active', 'grace_period')
      AND (s.expires_at IS NULL OR s.expires_at > p_now)
  ) INTO v_has_same_active_sub;

  SELECT EXISTS(
    SELECT 1
    FROM public.user_subscriptions s
    JOIN public.subscription_plans sp ON sp.id = s.plan_id
    WHERE s.user_id = p_user_id
      AND s.status IN ('active', 'grace_period')
      AND (s.expires_at IS NULL OR s.expires_at > p_now)
      AND sp.code <> 'free'
      AND p_target_tier_level > sp.tier_level
  ) INTO v_is_upgrade_context;

  IF p_target_audience = 'new_customers' THEN
    RETURN (NOT v_has_paid_before) AND (NOT v_is_upgrade_context);
  ELSIF p_target_audience = 'same_plan_renewal' THEN
    RETURN v_has_same_active_sub;
  ELSIF p_target_audience = 'plan_upgrade' THEN
    RETURN v_is_upgrade_context;
  ELSIF p_target_audience = 'returning_expired' THEN
    RETURN v_has_paid_before AND (NOT v_has_any_active_paid);
  ELSIF p_target_audience = 'specific_users' THEN
    RETURN p_user_id = ANY(COALESCE(p_target_user_ids, ARRAY[]::uuid[]));
  END IF;

  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_v2_user_matches_promo_audience(uuid, text, uuid[], uuid, integer, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_v2_user_matches_promo_audience(uuid, text, uuid[], uuid, integer, timestamptz) TO service_role;

CREATE OR REPLACE FUNCTION public.preview_promotion_for_checkout(
  p_plan_code text,
  p_billing_cycle text,
  p_promotion_code text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := timezone('utc'::text, now());
  v_uid uuid := auth.uid();
  v_plan public.subscription_plans%ROWTYPE;
  v_base_amount integer;
  v_norm_code text := NULLIF(upper(trim(COALESCE(p_promotion_code, ''))), '');
  v_promo public.promotions%ROWTYPE;
  v_calc record;
  v_total_used integer := 0;
  v_user_used integer := 0;
  v_is_upgrade_context boolean := false;
BEGIN
  IF p_plan_code NOT IN ('basic', 'plus') THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'INVALID_PLAN_CODE', 'message', 'Gói dịch vụ không hợp lệ.');
  END IF;
  IF p_billing_cycle NOT IN ('monthly', 'quarterly', 'yearly') THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'INVALID_BILLING_CYCLE', 'message', 'Chu kỳ không hợp lệ.');
  END IF;

  SELECT * INTO v_plan FROM public.subscription_plans WHERE code = p_plan_code AND is_public = true LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'PLAN_NOT_FOUND', 'message', 'Không tìm thấy gói dịch vụ.');
  END IF;

  v_base_amount := CASE p_billing_cycle
    WHEN 'monthly' THEN v_plan.price_monthly_vnd
    WHEN 'quarterly' THEN v_plan.price_quarterly_vnd
    ELSE v_plan.price_yearly_vnd
  END;

  IF v_base_amount IS NULL OR v_base_amount < 2000 THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'PLAN_PRICE_UNAVAILABLE', 'message', 'Chưa có giá hợp lệ cho chu kỳ này.');
  END IF;

  IF v_uid IS NOT NULL THEN
    SELECT EXISTS(
      SELECT 1
      FROM public.user_subscriptions s
      JOIN public.subscription_plans sp ON sp.id = s.plan_id
      WHERE s.user_id = v_uid
        AND s.status IN ('active', 'grace_period')
        AND (s.expires_at IS NULL OR s.expires_at > v_now)
        AND sp.code <> 'free'
        AND v_plan.tier_level > sp.tier_level
    ) INTO v_is_upgrade_context;
  END IF;

  IF v_norm_code IS NOT NULL THEN
    SELECT * INTO v_promo FROM public.promotions WHERE upper(code) = v_norm_code LIMIT 1;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('ok', false, 'error_code', 'PROMO_NOT_FOUND', 'message', 'Mã ưu đãi không tồn tại.', 'original_amount_vnd', v_base_amount, 'final_amount_vnd', v_base_amount);
    END IF;
  ELSE
    SELECT p.* INTO v_promo
    FROM public.promotions p
    WHERE p.application_mode = 'auto'
      AND p.status IN ('active', 'scheduled')
      AND p.starts_at <= v_now
      AND p.ends_at > v_now
      AND p_plan_code = ANY(p.applicable_plan_codes)
      AND p_billing_cycle = ANY(p.applicable_billing_cycles)
      AND public.fn_v2_user_matches_promo_audience(
        v_uid, p.target_audience, p.target_user_ids, v_plan.id, v_plan.tier_level, v_now
      )
    ORDER BY
      CASE WHEN p.target_audience = 'plan_upgrade' AND v_is_upgrade_context THEN 0 ELSE 1 END,
      p.starts_at ASC,
      p.created_at ASC
    LIMIT 1;

    IF NOT FOUND THEN
      RETURN jsonb_build_object(
        'ok', true,
        'applied', false,
        'original_amount_vnd', v_base_amount,
        'discount_amount_vnd', 0,
        'final_amount_vnd', v_base_amount
      );
    END IF;
  END IF;

  IF v_promo.status IN ('draft', 'paused', 'ended') THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'PROMO_NOT_ACTIVE', 'message', 'Chương trình ưu đãi hiện không hoạt động.', 'original_amount_vnd', v_base_amount, 'final_amount_vnd', v_base_amount);
  END IF;
  IF v_promo.starts_at > v_now THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'PROMO_NOT_STARTED', 'message', 'Chương trình ưu đãi chưa đến thời gian bắt đầu.', 'original_amount_vnd', v_base_amount, 'final_amount_vnd', v_base_amount);
  END IF;
  IF v_promo.ends_at <= v_now THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'PROMO_EXPIRED', 'message', 'Chương trình ưu đãi đã hết hạn.', 'original_amount_vnd', v_base_amount, 'final_amount_vnd', v_base_amount);
  END IF;
  IF NOT (p_plan_code = ANY(v_promo.applicable_plan_codes)) THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'PROMO_PLAN_MISMATCH', 'message', 'Ưu đãi này không áp dụng cho gói đã chọn.', 'original_amount_vnd', v_base_amount, 'final_amount_vnd', v_base_amount);
  END IF;
  IF NOT (p_billing_cycle = ANY(v_promo.applicable_billing_cycles)) THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'PROMO_CYCLE_MISMATCH', 'message', 'Ưu đãi này không áp dụng cho chu kỳ đã chọn.', 'original_amount_vnd', v_base_amount, 'final_amount_vnd', v_base_amount);
  END IF;

  IF NOT public.fn_v2_user_matches_promo_audience(
    v_uid, v_promo.target_audience, v_promo.target_user_ids, v_plan.id, v_plan.tier_level, v_now
  ) THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', CASE v_promo.target_audience
        WHEN 'new_customers' THEN 'PROMO_NEW_CUSTOMERS_ONLY'
        WHEN 'same_plan_renewal' THEN 'PROMO_RENEWAL_ONLY'
        WHEN 'plan_upgrade' THEN 'PROMO_UPGRADE_ONLY'
        WHEN 'returning_expired' THEN 'PROMO_RETURNING_ONLY'
        ELSE 'PROMO_AUDIENCE_MISMATCH'
      END,
      'message', CASE v_promo.target_audience
        WHEN 'new_customers' THEN 'Ưu đãi chỉ dành cho khách hàng đăng ký gói trả phí lần đầu.'
        WHEN 'same_plan_renewal' THEN 'Ưu đãi chỉ dành cho khách hàng gia hạn cùng gói.'
        WHEN 'plan_upgrade' THEN 'Ưu đãi chỉ dành cho khách hàng nâng cấp từ gói BASIC lên PLUS.'
        WHEN 'returning_expired' THEN 'Ưu đãi chỉ dành cho khách hàng từng mua gói và đã hết hạn quay lại.'
        ELSE 'Tài khoản không nằm trong danh sách áp dụng ưu đãi.'
      END,
      'original_amount_vnd', v_base_amount,
      'final_amount_vnd', v_base_amount
    );
  END IF;

  IF v_promo.max_total_redemptions IS NOT NULL THEN
    SELECT COUNT(*)::integer INTO v_total_used
    FROM public.promotion_redemptions r
    WHERE r.promotion_id = v_promo.id
      AND (r.status = 'confirmed' OR (r.status = 'reserved' AND r.reserved_until > v_now));
    IF v_total_used >= v_promo.max_total_redemptions THEN
      RETURN jsonb_build_object('ok', false, 'error_code', 'PROMO_EXHAUSTED', 'message', 'Chương trình ưu đãi đã hết lượt sử dụng.', 'original_amount_vnd', v_base_amount, 'final_amount_vnd', v_base_amount);
    END IF;
  END IF;

  IF v_uid IS NOT NULL THEN
    SELECT COUNT(*)::integer INTO v_user_used
    FROM public.promotion_redemptions r
    WHERE r.promotion_id = v_promo.id
      AND r.user_id = v_uid
      AND (r.status = 'confirmed' OR (r.status = 'reserved' AND r.reserved_until > v_now));
    IF v_user_used >= v_promo.max_per_user THEN
      RETURN jsonb_build_object('ok', false, 'error_code', 'PROMO_USER_LIMIT_REACHED', 'message', 'Bạn đã sử dụng hết lượt áp dụng ưu đãi này.', 'original_amount_vnd', v_base_amount, 'final_amount_vnd', v_base_amount);
    END IF;
  END IF;

  SELECT * INTO v_calc
  FROM public.fn_v2_calculate_promo_price(v_base_amount, v_promo.discount_type, v_promo.discount_value, v_promo.max_discount_vnd);

  IF NOT v_calc.valid OR v_calc.discount_amount_vnd <= 0 THEN
    RETURN jsonb_build_object('ok', false, 'error_code', COALESCE(v_calc.error_code, 'PROMO_NO_DISCOUNT'), 'message', 'Ưu đãi không tạo ra mức giảm hợp lệ cho chu kỳ này.', 'original_amount_vnd', v_base_amount, 'final_amount_vnd', v_base_amount);
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'applied', true,
    'promotion_id', v_promo.id,
    'promotion_name', v_promo.name,
    'promotion_code', v_promo.code,
    'name', v_promo.name,
    'code', v_promo.code,
    'application_mode', v_promo.application_mode,
    'target_audience', v_promo.target_audience,
    'discount_type', v_promo.discount_type,
    'discount_value', v_promo.discount_value,
    'max_discount_vnd', v_promo.max_discount_vnd,
    'ends_at', v_promo.ends_at,
    'terms_text', v_promo.terms_text,
    'original_amount_vnd', v_calc.original_amount_vnd,
    'discount_amount_vnd', v_calc.discount_amount_vnd,
    'final_amount_vnd', v_calc.final_amount_vnd
  );
END;
$$;

REVOKE ALL ON FUNCTION public.preview_promotion_for_checkout(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.preview_promotion_for_checkout(text, text, text) TO anon, authenticated;

-- Chặn mọi nỗ lực áp mã `returning_expired` sai đối tượng ngay cả khi đi qua create_subscription_order của Migration 14
CREATE OR REPLACE FUNCTION public.fn_v2_guard_returning_expired_promo()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := timezone('utc'::text, now());
  v_audience text;
  v_has_paid_before boolean := false;
  v_has_active_paid boolean := false;
BEGIN
  SELECT target_audience INTO v_audience FROM public.promotions WHERE id = NEW.promotion_id;
  IF v_audience = 'returning_expired' THEN
    SELECT EXISTS(
      SELECT 1 FROM public.payment_orders WHERE user_id = NEW.user_id AND status = 'paid' AND id <> NEW.payment_order_id
    ) INTO v_has_paid_before;
    SELECT EXISTS(
      SELECT 1
      FROM public.user_subscriptions s
      JOIN public.subscription_plans sp ON sp.id = s.plan_id
      WHERE s.user_id = NEW.user_id
        AND s.status IN ('active', 'grace_period')
        AND (s.expires_at IS NULL OR s.expires_at > v_now)
        AND sp.code <> 'free'
    ) INTO v_has_active_paid;
    IF NOT v_has_paid_before OR v_has_active_paid THEN
      RAISE EXCEPTION 'PROMO_RETURNING_ONLY: Ưu đãi chỉ dành cho khách hàng từng mua gói và đã hết hạn.' USING ERRCODE = '22023';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_v2_guard_returning_expired_promo ON public.promotion_redemptions;
CREATE TRIGGER trg_v2_guard_returning_expired_promo
  BEFORE INSERT ON public.promotion_redemptions
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_v2_guard_returning_expired_promo();

-- ==============================================================================
-- 13. RPC NỘI BỘ (SERVICE_ROLE ONLY): ĐÁNH GIÁ & CẤP QUYỀN DÙNG THỬ PLUS 24H
--     - Tuyệt đối KHÔNG cấp quyền EXECUTE cho `anon` hoặc `authenticated`!
--     - Chỉ Edge Function `trial-claim` gọi sau khi xác thực JWT, email_confirmed_at,
--       Turnstile, Server-Signed Device Token và băm HMAC-SHA256.
--     - Khóa giao dịch nguyên tử (user + email_hmac + device_token_hash + global cap)
--       để 2 tài khoản cùng thiết bị gọi đồng thời KHÔNG BAO GIỜ cùng nhận trial!
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.rpc_evaluate_and_claim_plus_trial(
  p_user_id uuid,
  p_user_created_at timestamptz,
  p_email_confirmed_at timestamptz,
  p_email_hmac text,
  p_email_domain text,
  p_device_token_hash text DEFAULT NULL,
  p_device_mask text DEFAULT NULL,
  p_ip_hash text DEFAULT NULL,
  p_ip_mask text DEFAULT NULL,
  p_turnstile_verified boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := timezone('utc'::text, now());
  v_today_start timestamptz := date_trunc('day', timezone('Asia/Ho_Chi_Minh'::text, v_now)) AT TIME ZONE 'Asia/Ho_Chi_Minh';
  v_cfg public.trial_program_config%ROWTYPE;
  v_plus_plan public.subscription_plans%ROWTYPE;
  v_existing_grant public.trial_grants%ROWTYPE;
  v_new_grant public.trial_grants%ROWTYPE;

  v_decision text := 'ALLOW_TRIAL';
  v_risk_level text := 'low';
  v_reasons text[] := ARRAY[]::text[];
  v_has_paid boolean := false;
  v_email_claimed_before boolean := false;
  v_is_disposable boolean := false;
  v_device_claimed_recently boolean := false;
  v_ip_recent_claims integer := 0;
  v_ip_recent_attempts integer := 0;
  v_daily_trials_granted integer := 0;
  v_retain_until timestamptz;
BEGIN
  IF p_user_id IS NULL OR char_length(COALESCE(p_email_hmac, '')) < 32 THEN
    RAISE EXCEPTION 'INVALID_INPUT: Thiếu định danh tài khoản hoặc email_hmac hợp lệ.' USING ERRCODE = '22023';
  END IF;

  -- Khóa theo thứ tự xác định để chống deadlock & chống race condition 2 tài khoản cùng thiết bị
  PERFORM pg_advisory_xact_lock(hashtextextended('trial_global_claim_gate', 20261130));
  PERFORM pg_advisory_xact_lock(hashtextextended('trial_user:' || p_user_id::text, 20261130));
  PERFORM pg_advisory_xact_lock(hashtextextended('trial_email:' || p_email_hmac, 20261130));
  IF p_device_token_hash IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('trial_device:' || p_device_token_hash, 20261130));
  END IF;

  SELECT * INTO v_cfg FROM public.trial_program_config WHERE id = 'default';
  v_retain_until := v_now + make_interval(days => COALESCE(v_cfg.anti_abuse_retention_days, 365));

  -- 1. Kiểm tra nếu tài khoản ĐÃ từng có bản ghi trial_grants (idempotent — không cấp lại!)
  SELECT * INTO v_existing_grant FROM public.trial_grants WHERE user_id = p_user_id LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'ok', true,
      'idempotent_replay', true,
      'decision', CASE WHEN v_existing_grant.status = 'active' AND v_existing_grant.expires_at > v_now THEN 'ALLOW_TRIAL' ELSE 'DENY_TRIAL' END,
      'reason_code', 'ALREADY_CLAIMED_ACCOUNT',
      'trial_grant', jsonb_build_object(
        'id', v_existing_grant.id,
        'status', CASE WHEN v_existing_grant.status = 'active' AND v_existing_grant.expires_at <= v_now THEN 'expired' ELSE v_existing_grant.status END,
        'starts_at', v_existing_grant.starts_at,
        'expires_at', v_existing_grant.expires_at,
        'ai_quota_limit', v_existing_grant.ai_quota_limit
      )
    );
  END IF;

  -- 2. Chương trình đang tắt hoặc bật dừng khẩn cấp -> không cấp trial mới
  IF NOT COALESCE(v_cfg.enabled, false) OR COALESCE(v_cfg.emergency_stop, false) THEN
    RETURN jsonb_build_object(
      'ok', true,
      'decision', 'DENY_TRIAL',
      'reason_code', CASE WHEN COALESCE(v_cfg.emergency_stop, false) THEN 'TRIAL_EMERGENCY_PAUSED' ELSE 'TRIAL_PROGRAM_DISABLED' END
    );
  END IF;

  -- 3. Bắt buộc xác minh email phía server (Supabase Auth)
  IF p_email_confirmed_at IS NULL THEN
    INSERT INTO public.trial_claim_rate_events (user_id, device_token_hash, ip_hash, outcome)
    VALUES (p_user_id, p_device_token_hash, p_ip_hash, 'EMAIL_NOT_VERIFIED');
    RETURN jsonb_build_object(
      'ok', false,
      'decision', 'DENY_TRIAL',
      'reason_code', 'EMAIL_NOT_VERIFIED'
    );
  END IF;

  -- 4. Bắt buộc Turnstile nếu cấu hình bật
  IF COALESCE(v_cfg.require_turnstile, false) AND NOT COALESCE(p_turnstile_verified, false) THEN
    INSERT INTO public.trial_claim_rate_events (user_id, device_token_hash, ip_hash, outcome)
    VALUES (p_user_id, p_device_token_hash, p_ip_hash, 'CAPTCHA_REQUIRED');
    RETURN jsonb_build_object(
      'ok', false,
      'decision', 'DENY_TRIAL',
      'reason_code', 'CAPTCHA_INVALID'
    );
  END IF;

  -- 5. Kiểm tra rate-limit cứng theo IP (chống đăng ký hàng loạt / spam endpoint)
  IF p_ip_hash IS NOT NULL THEN
    SELECT COUNT(*)::integer INTO v_ip_recent_attempts
    FROM public.trial_claim_rate_events
    WHERE ip_hash = p_ip_hash
      AND created_at >= (v_now - interval '1 hour');

    IF v_ip_recent_attempts >= COALESCE(v_cfg.ip_hard_rate_limit_per_hour, 10) THEN
      INSERT INTO public.trial_claim_rate_events (user_id, device_token_hash, ip_hash, outcome)
      VALUES (p_user_id, p_device_token_hash, p_ip_hash, 'RATE_LIMITED');
      INSERT INTO public.trial_anti_abuse_records (
        user_id, email_hmac, email_domain, device_token_hash, device_mask,
        ip_hash, ip_mask, decision, risk_level, reason_codes, turnstile_verified, retain_until
      ) VALUES (
        p_user_id, p_email_hmac, lower(COALESCE(p_email_domain, '')), p_device_token_hash, p_device_mask,
        p_ip_hash, p_ip_mask, 'REVIEW_REQUIRED', 'high', ARRAY['IP_RATE_LIMIT_BURST']::text[],
        p_turnstile_verified, v_retain_until
      );
      RETURN jsonb_build_object(
        'ok', true,
        'decision', 'REVIEW_REQUIRED',
        'reason_code', 'REVIEW_REQUIRED'
      );
    END IF;
  END IF;

  -- 6. Không tự cấp trial cho tài khoản cũ (đăng ký trước ngày bật chính sách)
  IF p_user_created_at IS NOT NULL AND p_user_created_at < v_cfg.eligible_signup_after THEN
    v_decision := 'DENY_TRIAL';
    v_risk_level := 'low';
    v_reasons := array_append(v_reasons, 'ACCOUNT_CREATED_BEFORE_POLICY');
  END IF;

  -- 7. Không cấp trial cho tài khoản đã từng thanh toán gói trả phí
  SELECT EXISTS (
    SELECT 1 FROM public.payment_orders WHERE user_id = p_user_id AND status = 'paid'
  ) INTO v_has_paid;
  IF v_has_paid THEN
    v_decision := 'DENY_TRIAL';
    v_reasons := array_append(v_reasons, 'EXISTING_PAID_CUSTOMER');
  END IF;

  -- 8. Chống xóa tài khoản rồi đăng ký lại bằng cùng email chuẩn hóa (HMAC)
  SELECT EXISTS (
    SELECT 1
    FROM public.trial_anti_abuse_records r
    WHERE r.email_hmac = p_email_hmac
      AND r.decision = 'ALLOW_TRIAL'
  ) INTO v_email_claimed_before;
  IF v_email_claimed_before THEN
    v_decision := 'DENY_TRIAL';
    v_risk_level := 'high';
    v_reasons := array_append(v_reasons, 'EMAIL_HISTORY_ALREADY_CLAIMED');
  END IF;

  -- 9. Kiểm tra email tạm thời / dùng một lần (không chặn Gmail/Outlook/.edu.vn)
  IF COALESCE(v_cfg.block_disposable_email, true) AND p_email_domain IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.disposable_email_domains
      WHERE domain = lower(trim(p_email_domain)) AND is_active = true
    ) INTO v_is_disposable;
    IF v_is_disposable THEN
      v_decision := 'DENY_TRIAL';
      v_risk_level := 'high';
      v_reasons := array_append(v_reasons, 'DISPOSABLE_EMAIL_DOMAIN');
    END IF;
  END IF;

  -- 10. Kiểm tra thiết bị đã nhận trial trong vòng device_cooldown_days (mặc định 180 ngày)
  IF p_device_token_hash IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.trial_anti_abuse_records r
      WHERE r.device_token_hash = p_device_token_hash
        AND r.decision = 'ALLOW_TRIAL'
        AND r.created_at >= (v_now - make_interval(days => COALESCE(v_cfg.device_cooldown_days, 180)))
    ) INTO v_device_claimed_recently;
    IF v_device_claimed_recently THEN
      v_decision := 'DENY_TRIAL';
      v_risk_level := 'high';
      v_reasons := array_append(v_reasons, 'DEVICE_COOLDOWN_ACTIVE');
    END IF;
  END IF;

  -- 11. Kiểm tra bất thường dồn dập cùng IP (trường học dùng chung Wi-Fi -> REVIEW_REQUIRED, KHÔNG khóa tài khoản!)
  IF v_decision = 'ALLOW_TRIAL' AND p_ip_hash IS NOT NULL THEN
    SELECT COUNT(*)::integer INTO v_ip_recent_claims
    FROM public.trial_anti_abuse_records r
    WHERE r.ip_hash = p_ip_hash
      AND r.decision = 'ALLOW_TRIAL'
      AND r.created_at >= (v_now - make_interval(mins => COALESCE(v_cfg.ip_burst_window_minutes, 60)));

    IF v_ip_recent_claims >= COALESCE(v_cfg.ip_burst_max_claims, 3) THEN
      v_decision := 'REVIEW_REQUIRED';
      v_risk_level := 'medium';
      v_reasons := array_append(v_reasons, 'IP_SHARED_BURST_REVIEW');
    END IF;
  END IF;

  -- 12. Kiểm tra giới hạn số tài khoản trial tối đa trong ngày (bảo vệ ngân sách hệ thống)
  IF v_decision = 'ALLOW_TRIAL' THEN
    SELECT COUNT(*)::integer INTO v_daily_trials_granted
    FROM public.trial_grants tg
    WHERE tg.created_at >= v_today_start;

    IF v_daily_trials_granted >= COALESCE(v_cfg.max_new_trials_per_day, 50) THEN
      v_decision := 'REVIEW_REQUIRED';
      v_risk_level := 'low';
      v_reasons := array_append(v_reasons, 'DAILY_TRIAL_CAP_REACHED');
    END IF;
  END IF;

  -- 13. Cấp PLUS_TRIAL nếu ALLOW_TRIAL
  IF v_decision = 'ALLOW_TRIAL' THEN
    SELECT * INTO v_plus_plan FROM public.subscription_plans WHERE code = 'plus' LIMIT 1;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'CONFIG_MISSING: Không tìm thấy gói PLUS trong subscription_plans.';
    END IF;

    INSERT INTO public.trial_grants (
      user_id, plan_id, source, status, starts_at, expires_at, ai_quota_limit
    )
    VALUES (
      p_user_id,
      v_plus_plan.id,
      'auto_new_user_trial',
      'active',
      v_now,
      v_now + make_interval(hours => COALESCE(v_cfg.duration_hours, 24)),
      COALESCE(v_cfg.trial_ai_quota_limit, 10)
    )
    RETURNING * INTO v_new_grant;

    INSERT INTO public.trial_anti_abuse_records (
      user_id, email_hmac, email_domain, device_token_hash, device_mask,
      ip_hash, ip_mask, decision, risk_level, reason_codes,
      turnstile_verified, trial_grant_id, retain_until
    )
    VALUES (
      p_user_id, p_email_hmac, lower(COALESCE(p_email_domain, '')), p_device_token_hash, p_device_mask,
      p_ip_hash, p_ip_mask, 'ALLOW_TRIAL', 'low', ARRAY['ELIGIBLE_NEW_TEACHER']::text[],
      p_turnstile_verified, v_new_grant.id, v_retain_until
    );

    INSERT INTO public.trial_claim_rate_events (user_id, device_token_hash, ip_hash, outcome)
    VALUES (p_user_id, p_device_token_hash, p_ip_hash, 'ALLOW_TRIAL');

    -- Tạo thông báo trong ứng dụng chào mừng trải nghiệm PLUS 24h
    INSERT INTO public.trial_notifications (user_id, notification_type, title, body, metadata)
    VALUES (
      p_user_id,
      'trial_activated',
      'Bạn đã được trải nghiệm EduFlow PLUS miễn phí trong 24 giờ',
      format(
        'Tài khoản của bạn đã kích hoạt PLUS dùng thử với %s lượt AI trong %s giờ liên tục. Không cần thanh toán trước và không tự động gia hạn.',
        v_new_grant.ai_quota_limit,
        COALESCE(v_cfg.duration_hours, 24)
      ),
      jsonb_build_object(
        'trial_grant_id', v_new_grant.id,
        'expires_at', v_new_grant.expires_at,
        'ai_quota_limit', v_new_grant.ai_quota_limit
      )
    );

    RETURN jsonb_build_object(
      'ok', true,
      'idempotent_replay', false,
      'decision', 'ALLOW_TRIAL',
      'reason_code', 'TRIAL_GRANTED',
      'trial_grant', jsonb_build_object(
        'id', v_new_grant.id,
        'status', v_new_grant.status,
        'starts_at', v_new_grant.starts_at,
        'expires_at', v_new_grant.expires_at,
        'ai_quota_limit', v_new_grant.ai_quota_limit
      )
    );
  END IF;

  -- 14. Ghi nhận DENY_TRIAL hoặc REVIEW_REQUIRED (KHÔNG trả chi tiết kỹ thuật ra client)
  INSERT INTO public.trial_anti_abuse_records (
    user_id, email_hmac, email_domain, device_token_hash, device_mask,
    ip_hash, ip_mask, decision, risk_level, reason_codes,
    turnstile_verified, trial_grant_id, retain_until
  )
  VALUES (
    p_user_id, p_email_hmac, lower(COALESCE(p_email_domain, '')), p_device_token_hash, p_device_mask,
    p_ip_hash, p_ip_mask, v_decision, v_risk_level, v_reasons,
    p_turnstile_verified, NULL, v_retain_until
  );

  INSERT INTO public.trial_claim_rate_events (user_id, device_token_hash, ip_hash, outcome)
  VALUES (p_user_id, p_device_token_hash, p_ip_hash, v_decision);

  RETURN jsonb_build_object(
    'ok', true,
    'idempotent_replay', false,
    'decision', v_decision,
    'reason_code', v_decision
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_evaluate_and_claim_plus_trial(uuid, timestamptz, timestamptz, text, text, text, text, text, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_evaluate_and_claim_plus_trial(uuid, timestamptz, timestamptz, text, text, text, text, text, text, boolean) TO service_role;

-- ==============================================================================
-- 14. RPC GIÁO VIÊN & CÔNG KHAI (READ-ONLY AN TOÀN, KHÔNG LỘ QUY TẮC CHỐNG LẠM DỤNG)
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.get_public_trial_offer()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_cfg public.trial_program_config%ROWTYPE;
BEGIN
  SELECT * INTO v_cfg FROM public.trial_program_config WHERE id = 'default';
  RETURN jsonb_build_object(
    'enabled', COALESCE(v_cfg.enabled, false) AND NOT COALESCE(v_cfg.emergency_stop, false),
    'duration_hours', COALESCE(v_cfg.duration_hours, 24),
    'ai_quota_limit', COALESCE(v_cfg.trial_ai_quota_limit, 10),
    'require_turnstile', COALESCE(v_cfg.require_turnstile, false)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_trial_offer() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_trial_offer() TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_my_trial_status()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_now timestamptz := timezone('utc'::text, now());
  v_cfg public.trial_program_config%ROWTYPE;
  v_eff record;
  v_grant public.trial_grants%ROWTYPE;
  v_has_grant boolean := false;
  v_trial_used integer := 0;
  v_last_decision text := NULL;
  v_exc public.trial_exception_requests%ROWTYPE;
  v_has_exc boolean := false;
  v_account_tier_state text := 'FREE';
  v_effective_trial_status text := 'none';
  v_remaining_seconds integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Yêu cầu đăng nhập.' USING ERRCODE = '28000';
  END IF;

  SELECT * INTO v_cfg FROM public.trial_program_config WHERE id = 'default';
  SELECT * INTO v_eff FROM public.fn_v2_resolve_effective_entitlement(v_uid) LIMIT 1;

  SELECT * INTO v_grant FROM public.trial_grants WHERE user_id = v_uid LIMIT 1;
  v_has_grant := FOUND;

  IF v_has_grant THEN
    IF v_grant.status = 'active' AND v_grant.expires_at > v_now AND v_grant.revoked_at IS NULL THEN
      v_effective_trial_status := 'active';
      v_remaining_seconds := GREATEST(0, floor(EXTRACT(EPOCH FROM (v_grant.expires_at - v_now)))::integer);
    ELSIF v_grant.status = 'active' AND v_grant.expires_at <= v_now THEN
      v_effective_trial_status := 'expired';
      v_remaining_seconds := 0;
    ELSE
      v_effective_trial_status := v_grant.status;
      v_remaining_seconds := 0;
    END IF;

    SELECT COALESCE(SUM(au.units_consumed), 0)::integer INTO v_trial_used
    FROM public.ai_usage au
    WHERE au.user_id = v_uid
      AND au.usage_status IN ('reserved', 'succeeded')
      AND (
        (au.metadata ->> 'trial_grant_id') = v_grant.id::text
        OR (au.created_at >= v_grant.starts_at AND au.created_at <= v_grant.expires_at)
      );
  END IF;

  -- Phân biệt rõ 5 trạng thái tài khoản theo Mục V
  IF v_eff.has_active_override THEN
    v_account_tier_state := 'ADMIN_TEMPORARY_OVERRIDE';
  ELSIF NOT v_eff.base_is_fallback_free AND v_eff.base_plan_code = 'plus' THEN
    v_account_tier_state := 'PLUS_PAID';
  ELSIF NOT v_eff.base_is_fallback_free AND v_eff.base_plan_code = 'basic' THEN
    v_account_tier_state := 'BASIC_PAID';
  ELSIF v_effective_trial_status = 'active' THEN
    v_account_tier_state := 'PLUS_TRIAL';
  ELSE
    v_account_tier_state := 'FREE';
  END IF;

  SELECT r.decision INTO v_last_decision
  FROM public.trial_anti_abuse_records r
  WHERE r.user_id = v_uid
  ORDER BY r.created_at DESC
  LIMIT 1;

  SELECT * INTO v_exc
  FROM public.trial_exception_requests
  WHERE user_id = v_uid
  ORDER BY created_at DESC
  LIMIT 1;
  v_has_exc := FOUND;

  RETURN jsonb_build_object(
    'server_now', v_now,
    'account_tier_state', v_account_tier_state,
    'program_enabled', COALESCE(v_cfg.enabled, false) AND NOT COALESCE(v_cfg.emergency_stop, false),
    'configured_duration_hours', COALESCE(v_cfg.duration_hours, 24),
    'configured_ai_quota_limit', COALESCE(v_cfg.trial_ai_quota_limit, 10),
    'has_trial_grant', v_has_grant,
    'trial_status', v_effective_trial_status,
    'trial_id', CASE WHEN v_has_grant THEN v_grant.id ELSE NULL END,
    'trial_source', CASE WHEN v_has_grant THEN v_grant.source ELSE NULL END,
    'trial_starts_at', CASE WHEN v_has_grant THEN v_grant.starts_at ELSE NULL END,
    'trial_expires_at', CASE WHEN v_has_grant THEN v_grant.expires_at ELSE NULL END,
    'remaining_seconds', v_remaining_seconds,
    'trial_ai_limit', CASE WHEN v_has_grant THEN v_grant.ai_quota_limit ELSE 0 END,
    'trial_ai_used', v_trial_used,
    'trial_ai_remaining', CASE WHEN v_has_grant THEN GREATEST(0, v_grant.ai_quota_limit - v_trial_used) ELSE 0 END,
    'last_decision', v_last_decision,
    'can_request_exception', (
      NOT v_has_grant
      AND v_last_decision IN ('DENY_TRIAL', 'REVIEW_REQUIRED')
      AND (NOT v_has_exc OR v_exc.status <> 'pending')
    ),
    'exception_status', CASE WHEN v_has_exc THEN v_exc.status ELSE NULL END,
    'exception_review_note', CASE WHEN v_has_exc THEN v_exc.review_note ELSE NULL END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_trial_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_trial_status() TO authenticated;

-- Giáo viên bị từ chối / cần xác minh (do dùng chung máy tính trường học) gửi yêu cầu hỗ trợ Admin
CREATE OR REPLACE FUNCTION public.submit_trial_exception_request(
  p_school_name text DEFAULT '',
  p_teacher_note text DEFAULT ''
)
RETURNS public.trial_exception_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_last public.trial_anti_abuse_records%ROWTYPE;
  v_row public.trial_exception_requests%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Yêu cầu đăng nhập.' USING ERRCODE = '28000';
  END IF;

  IF char_length(trim(COALESCE(p_teacher_note, ''))) < 8 THEN
    RAISE EXCEPTION 'INVALID_INPUT: Vui lòng mô tả ngắn gọn tình huống (tối thiểu 8 ký tự).' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (SELECT 1 FROM public.trial_grants WHERE user_id = v_uid) THEN
    RAISE EXCEPTION 'TRIAL_ALREADY_GRANTED: Tài khoản đã nhận quyền dùng thử trước đó.' USING ERRCODE = '23505';
  END IF;

  IF EXISTS (SELECT 1 FROM public.trial_exception_requests WHERE user_id = v_uid AND status = 'pending') THEN
    RAISE EXCEPTION 'EXCEPTION_ALREADY_PENDING: Yêu cầu hỗ trợ của bạn đang chờ quản trị viên xem xét.' USING ERRCODE = '23505';
  END IF;

  SELECT * INTO v_last
  FROM public.trial_anti_abuse_records
  WHERE user_id = v_uid AND decision IN ('DENY_TRIAL', 'REVIEW_REQUIRED')
  ORDER BY created_at DESC
  LIMIT 1;

  INSERT INTO public.trial_exception_requests (
    user_id, school_name, teacher_note, original_decision, original_reason_codes, status
  )
  VALUES (
    v_uid,
    left(trim(COALESCE(p_school_name, '')), 200),
    left(trim(p_teacher_note), 1000),
    COALESCE(v_last.decision, 'DENY_TRIAL'),
    COALESCE(v_last.reason_codes, ARRAY[]::text[]),
    'pending'
  )
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_trial_exception_request(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_trial_exception_request(text, text) TO authenticated;

-- Đồng bộ nhắc nhở sắp hết hạn (6 giờ, 1 giờ) và đã hết hạn (idempotent, KHÔNG gửi lặp!)
CREATE OR REPLACE FUNCTION public.sync_my_trial_notifications()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_now timestamptz := timezone('utc'::text, now());
  v_grant public.trial_grants%ROWTYPE;
  v_rem_sec numeric;
  v_sent text := 'none';
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false);
  END IF;

  SELECT * INTO v_grant FROM public.trial_grants WHERE user_id = v_uid FOR UPDATE;
  IF NOT FOUND OR v_grant.status IN ('converted_to_paid', 'revoked') THEN
    RETURN jsonb_build_object('ok', true, 'sent', 'none');
  END IF;

  v_rem_sec := EXTRACT(EPOCH FROM (v_grant.expires_at - v_now));

  IF v_rem_sec <= 0 THEN
    IF v_grant.status = 'active' THEN
      UPDATE public.trial_grants
      SET status = 'expired',
          ended_reason = COALESCE(ended_reason, 'expired_after_24h'),
          notified_expired_at = COALESCE(notified_expired_at, v_now),
          updated_at = v_now
      WHERE id = v_grant.id;
    END IF;
    IF v_grant.notified_expired_at IS NULL THEN
      UPDATE public.trial_grants SET notified_expired_at = v_now, updated_at = v_now WHERE id = v_grant.id;
      INSERT INTO public.trial_notifications (user_id, notification_type, title, body, metadata)
      VALUES (
        v_uid,
        'trial_expired',
        'Thời gian trải nghiệm PLUS đã kết thúc',
        'Thời gian trải nghiệm PLUS đã kết thúc. Bạn đang sử dụng gói FREE. Bạn có thể đăng ký BASIC hoặc PLUS để tiếp tục sử dụng AI.',
        jsonb_build_object('trial_grant_id', v_grant.id)
      );
      v_sent := 'expired';
    END IF;
  ELSIF v_rem_sec <= 3600 AND v_grant.notified_1h_at IS NULL THEN
    UPDATE public.trial_grants SET notified_1h_at = v_now, updated_at = v_now WHERE id = v_grant.id;
    INSERT INTO public.trial_notifications (user_id, notification_type, title, body, metadata)
    VALUES (
      v_uid,
      'trial_expiring_1h',
      'Trải nghiệm PLUS còn dưới 1 giờ',
      'Quyền dùng thử EduFlow PLUS sắp kết thúc trong chưa đầy 1 giờ. Các tài liệu bạn đã tạo vẫn được giữ nguyên sau khi hết hạn.',
      jsonb_build_object('trial_grant_id', v_grant.id, 'expires_at', v_grant.expires_at)
    );
    v_sent := 'expiring_1h';
  ELSIF v_rem_sec <= 21600 AND v_grant.notified_6h_at IS NULL THEN
    UPDATE public.trial_grants SET notified_6h_at = v_now, updated_at = v_now WHERE id = v_grant.id;
    INSERT INTO public.trial_notifications (user_id, notification_type, title, body, metadata)
    VALUES (
      v_uid,
      'trial_expiring_6h',
      'Trải nghiệm PLUS còn dưới 6 giờ',
      'Bạn còn chưa đầy 6 giờ sử dụng miễn phí EduFlow PLUS. Bạn có thể nâng cấp BASIC hoặc PLUS bất cứ lúc nào để không gián đoạn.',
      jsonb_build_object('trial_grant_id', v_grant.id, 'expires_at', v_grant.expires_at)
    );
    v_sent := 'expiring_6h';
  END IF;

  RETURN jsonb_build_object('ok', true, 'sent', v_sent);
END;
$$;

REVOKE ALL ON FUNCTION public.sync_my_trial_notifications() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_my_trial_notifications() TO authenticated;

-- Cron/maintenance đồng bộ trạng thái hết hạn & dọn dữ liệu chống lạm dụng quá thời hạn lưu giữ
CREATE OR REPLACE FUNCTION public.rpc_sync_expired_trials_and_retention()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := timezone('utc'::text, now());
  v_expired_count integer := 0;
  v_pruned_rate integer := 0;
  v_pruned_abuse integer := 0;
BEGIN
  UPDATE public.trial_grants
  SET status = 'expired',
      ended_reason = COALESCE(ended_reason, 'expired_after_duration'),
      updated_at = v_now
  WHERE status = 'active' AND expires_at <= v_now;
  GET DIAGNOSTICS v_expired_count = ROW_COUNT;

  DELETE FROM public.trial_claim_rate_events WHERE created_at < (v_now - interval '30 days');
  GET DIAGNOSTICS v_pruned_rate = ROW_COUNT;

  DELETE FROM public.trial_anti_abuse_records WHERE retain_until < v_now;
  GET DIAGNOSTICS v_pruned_abuse = ROW_COUNT;

  RETURN jsonb_build_object(
    'expired_synced', v_expired_count,
    'rate_events_pruned', v_pruned_rate,
    'abuse_records_pruned', v_pruned_abuse
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_sync_expired_trials_and_retention() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_sync_expired_trials_and_retention() TO service_role;

-- ==============================================================================
-- 15. CÁC RPC QUẢN TRỊ EDUFLOW ADMIN (KIỂM TRA is_admin() + AUDIT LOG ĐẦY ĐỦ)
-- ==============================================================================

-- 15a. Tổng quan Dùng thử & Chống lạm dụng (Mục XIV.1)
CREATE OR REPLACE FUNCTION public.admin_get_trial_overview()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := timezone('utc'::text, now());
  v_today date := (timezone('Asia/Ho_Chi_Minh'::text, v_now))::date;
  v_today_start timestamptz := date_trunc('day', timezone('Asia/Ho_Chi_Minh'::text, v_now)) AT TIME ZONE 'Asia/Ho_Chi_Minh';
  v_month text := to_char(timezone('Asia/Ho_Chi_Minh'::text, v_now), 'YYYY-MM');
  v_cfg public.trial_program_config%ROWTYPE;

  v_total_registered integer := 0;
  v_total_granted integer := 0;
  v_active_trials integer := 0;
  v_expired_trials integer := 0;
  v_denied_claims integer := 0;
  v_review_required integer := 0;
  v_pending_exceptions integer := 0;
  v_total_trial_ai_units integer := 0;
  v_today_trial_ai_units integer := 0;
  v_month_trial_ai_units integer := 0;
  v_today_new_trials integer := 0;
  v_converted_basic integer := 0;
  v_converted_plus integer := 0;
  v_conversion_rate numeric := 0;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN_ADMIN_ONLY: Chỉ Quản trị viên EduFlow mới được xem tổng quan dùng thử.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_cfg FROM public.trial_program_config WHERE id = 'default';

  SELECT COUNT(*)::integer INTO v_total_registered FROM public.profiles;
  SELECT COUNT(*)::integer INTO v_total_granted FROM public.trial_grants;
  SELECT COUNT(*)::integer INTO v_active_trials
  FROM public.trial_grants WHERE status = 'active' AND revoked_at IS NULL AND expires_at > v_now;
  SELECT COUNT(*)::integer INTO v_expired_trials
  FROM public.trial_grants WHERE status = 'expired' OR (status = 'active' AND expires_at <= v_now);

  SELECT COUNT(*)::integer INTO v_denied_claims
  FROM public.trial_anti_abuse_records WHERE decision = 'DENY_TRIAL';
  SELECT COUNT(*)::integer INTO v_review_required
  FROM public.trial_anti_abuse_records WHERE decision = 'REVIEW_REQUIRED';
  SELECT COUNT(*)::integer INTO v_pending_exceptions
  FROM public.trial_exception_requests WHERE status = 'pending';

  SELECT COUNT(*)::integer INTO v_today_new_trials
  FROM public.trial_grants WHERE created_at >= v_today_start;

  SELECT COALESCE(SUM(au.units_consumed), 0)::integer INTO v_total_trial_ai_units
  FROM public.ai_usage au
  WHERE au.usage_status IN ('reserved', 'succeeded')
    AND (au.metadata ->> 'entitlement_source') = 'plus_trial';

  SELECT COALESCE(SUM(au.units_consumed), 0)::integer INTO v_today_trial_ai_units
  FROM public.ai_usage au
  WHERE au.usage_date = v_today
    AND au.usage_status IN ('reserved', 'succeeded')
    AND (au.metadata ->> 'entitlement_source') = 'plus_trial';

  SELECT COALESCE(SUM(au.units_consumed), 0)::integer INTO v_month_trial_ai_units
  FROM public.ai_usage au
  WHERE au.usage_month = v_month
    AND au.usage_status IN ('reserved', 'succeeded')
    AND (au.metadata ->> 'entitlement_source') = 'plus_trial';

  SELECT COUNT(*)::integer INTO v_converted_basic
  FROM public.trial_grants WHERE converted_plan_code = 'basic';
  SELECT COUNT(*)::integer INTO v_converted_plus
  FROM public.trial_grants WHERE converted_plan_code = 'plus';

  IF v_total_granted > 0 THEN
    v_conversion_rate := round(((v_converted_basic + v_converted_plus)::numeric / v_total_granted::numeric) * 100, 1);
  END IF;

  RETURN jsonb_build_object(
    'total_registered_accounts', v_total_registered,
    'total_trials_granted', v_total_granted,
    'active_trials', v_active_trials,
    'expired_trials', v_expired_trials,
    'denied_claims', v_denied_claims,
    'review_required_claims', v_review_required,
    'pending_exception_requests', v_pending_exceptions,
    'today_new_trials', v_today_new_trials,
    'total_trial_ai_units', v_total_trial_ai_units,
    'today_trial_ai_units', v_today_trial_ai_units,
    'month_trial_ai_units', v_month_trial_ai_units,
    'estimated_total_trial_ai_cost_vnd', v_total_trial_ai_units * COALESCE(v_cfg.estimated_cost_per_ai_unit_vnd, 350),
    'estimated_today_trial_ai_cost_vnd', v_today_trial_ai_units * COALESCE(v_cfg.estimated_cost_per_ai_unit_vnd, 350),
    'estimated_month_trial_ai_cost_vnd', v_month_trial_ai_units * COALESCE(v_cfg.estimated_cost_per_ai_unit_vnd, 350),
    'converted_to_basic', v_converted_basic,
    'converted_to_plus', v_converted_plus,
    'conversion_rate_percent', v_conversion_rate,
    'cost_disclaimer', 'Chi phí AI ước tính theo đơn giá cấu hình nội bộ, không phải hóa đơn thực tế.',
    'config', to_jsonb(v_cfg)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_trial_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_trial_overview() TO authenticated;

-- 15b. Danh sách tài khoản dùng thử & quyết định chống lạm dụng (che thiết bị & IP)
CREATE OR REPLACE FUNCTION public.admin_list_trial_accounts(
  p_filter_status text DEFAULT 'all',
  p_search text DEFAULT '',
  p_limit integer DEFAULT 50,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  record_id uuid,
  user_id uuid,
  teacher_name text,
  teacher_email text,
  registered_at timestamptz,
  trial_id uuid,
  trial_status text,
  trial_source text,
  trial_starts_at timestamptz,
  trial_expires_at timestamptz,
  ai_quota_used integer,
  ai_quota_limit integer,
  decision text,
  risk_level text,
  reason_codes text[],
  device_mask text,
  ip_mask text,
  current_paid_plan_code text,
  exception_request_id uuid,
  exception_status text,
  exception_school_name text,
  exception_teacher_note text,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := timezone('utc'::text, now());
  v_q text := lower(trim(COALESCE(p_search, '')));
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN_ADMIN_ONLY: Chỉ Quản trị viên EduFlow mới được xem danh sách dùng thử.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH latest_abuse AS (
    SELECT DISTINCT ON (COALESCE(r.user_id::text, r.id::text))
      r.*
    FROM public.trial_anti_abuse_records r
    ORDER BY COALESCE(r.user_id::text, r.id::text), r.created_at DESC
  ),
  combined AS (
    SELECT
      COALESCE(la.id, tg.id) AS rec_id,
      COALESCE(tg.user_id, la.user_id) AS uid,
      tg.id AS t_id,
      CASE
        WHEN tg.id IS NULL THEN 'none'
        WHEN tg.status = 'active' AND tg.expires_at <= v_now THEN 'expired'
        ELSE tg.status
      END AS t_status,
      tg.source AS t_source,
      tg.starts_at AS t_starts,
      tg.expires_at AS t_expires,
      COALESCE(tg.ai_quota_limit, 0) AS t_limit,
      COALESCE(la.decision, CASE WHEN tg.id IS NOT NULL THEN 'ALLOW_TRIAL' ELSE 'DENY_TRIAL' END) AS dec,
      COALESCE(la.risk_level, 'low') AS r_level,
      COALESCE(la.reason_codes, ARRAY[]::text[]) AS r_codes,
      la.device_mask AS d_mask,
      la.ip_mask AS i_mask,
      COALESCE(tg.created_at, la.created_at) AS c_at
    FROM public.trial_grants tg
    FULL OUTER JOIN latest_abuse la ON la.user_id = tg.user_id
  )
  SELECT
    c.rec_id,
    c.uid,
    COALESCE(p.full_name, 'Tài khoản đã xóa'),
    COALESCE(p.email, u.email, '—'),
    COALESCE(u.created_at, p.created_at),
    c.t_id,
    c.t_status,
    c.t_source,
    c.t_starts,
    c.t_expires,
    COALESCE((
      SELECT SUM(au.units_consumed)::integer
      FROM public.ai_usage au
      WHERE c.t_id IS NOT NULL
        AND au.user_id = c.uid
        AND au.usage_status IN ('reserved', 'succeeded')
        AND ((au.metadata ->> 'trial_grant_id') = c.t_id::text OR (au.created_at >= c.t_starts AND au.created_at <= c.t_expires))
    ), 0),
    c.t_limit,
    c.dec,
    c.r_level,
    c.r_codes,
    c.d_mask,
    c.i_mask,
    (
      SELECT sp.code
      FROM public.user_subscriptions us
      JOIN public.subscription_plans sp ON sp.id = us.plan_id
      WHERE us.user_id = c.uid
        AND us.status IN ('active', 'grace_period')
        AND (us.expires_at IS NULL OR us.expires_at > v_now)
        AND sp.code <> 'free'
      ORDER BY us.created_at DESC
      LIMIT 1
    ),
    exc.id,
    exc.status,
    exc.school_name,
    exc.teacher_note,
    c.c_at
  FROM combined c
  LEFT JOIN public.profiles p ON p.id = c.uid
  LEFT JOIN auth.users u ON u.id = c.uid
  LEFT JOIN LATERAL (
    SELECT e.id, e.status, e.school_name, e.teacher_note
    FROM public.trial_exception_requests e
    WHERE e.user_id = c.uid
    ORDER BY e.created_at DESC
    LIMIT 1
  ) exc ON true
  WHERE (
    p_filter_status = 'all'
    OR (p_filter_status = 'active' AND c.t_status = 'active')
    OR (p_filter_status = 'expired' AND c.t_status = 'expired')
    OR (p_filter_status = 'converted' AND c.t_status = 'converted_to_paid')
    OR (p_filter_status = 'denied' AND c.dec = 'DENY_TRIAL' AND c.t_id IS NULL)
    OR (p_filter_status = 'review' AND (c.dec = 'REVIEW_REQUIRED' OR exc.status = 'pending'))
  )
  AND (
    v_q = ''
    OR lower(COALESCE(p.full_name, '')) LIKE '%' || v_q || '%'
    OR lower(COALESCE(p.email, u.email, '')) LIKE '%' || v_q || '%'
    OR lower(COALESCE(exc.school_name, '')) LIKE '%' || v_q || '%'
  )
  ORDER BY
    CASE WHEN exc.status = 'pending' THEN 0 ELSE 1 END,
    c.c_at DESC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200)
  OFFSET GREATEST(COALESCE(p_offset, 0), 0);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_trial_accounts(text, text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_trial_accounts(text, text, integer, integer) TO authenticated;

-- 15c. Cập nhật cấu hình dùng thử & ngân sách AI (Audit Log đầy đủ, không hồi tố trial đang chạy)
CREATE OR REPLACE FUNCTION public.admin_update_trial_config(
  p_enabled boolean DEFAULT NULL,
  p_emergency_stop boolean DEFAULT NULL,
  p_duration_hours integer DEFAULT NULL,
  p_trial_ai_quota_limit integer DEFAULT NULL,
  p_max_new_trials_per_day integer DEFAULT NULL,
  p_max_trial_ai_units_per_day integer DEFAULT NULL,
  p_daily_ai_budget_vnd integer DEFAULT NULL,
  p_monthly_ai_budget_vnd integer DEFAULT NULL,
  p_estimated_cost_per_ai_unit_vnd integer DEFAULT NULL,
  p_device_cooldown_days integer DEFAULT NULL,
  p_ip_burst_max_claims integer DEFAULT NULL,
  p_require_turnstile boolean DEFAULT NULL,
  p_block_disposable_email boolean DEFAULT NULL,
  p_reason text DEFAULT ''
)
RETURNS public.trial_program_config
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_admin_id uuid := auth.uid();
  v_now timestamptz := timezone('utc'::text, now());
  v_before public.trial_program_config%ROWTYPE;
  v_after public.trial_program_config%ROWTYPE;
BEGIN
  IF v_admin_id IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN_ADMIN_ONLY: Chỉ Quản trị viên EduFlow mới được sửa cấu hình dùng thử.' USING ERRCODE = '42501';
  END IF;

  IF char_length(trim(COALESCE(p_reason, ''))) < 3 THEN
    RAISE EXCEPTION 'AUDIT_REASON_REQUIRED: Vui lòng nhập lý do cập nhật cấu hình.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_before FROM public.trial_program_config WHERE id = 'default' FOR UPDATE;

  UPDATE public.trial_program_config
  SET enabled = COALESCE(p_enabled, enabled),
      emergency_stop = COALESCE(p_emergency_stop, emergency_stop),
      duration_hours = COALESCE(p_duration_hours, duration_hours),
      trial_ai_quota_limit = COALESCE(p_trial_ai_quota_limit, trial_ai_quota_limit),
      max_new_trials_per_day = COALESCE(p_max_new_trials_per_day, max_new_trials_per_day),
      max_trial_ai_units_per_day = COALESCE(p_max_trial_ai_units_per_day, max_trial_ai_units_per_day),
      daily_ai_budget_vnd = COALESCE(p_daily_ai_budget_vnd, daily_ai_budget_vnd),
      monthly_ai_budget_vnd = COALESCE(p_monthly_ai_budget_vnd, monthly_ai_budget_vnd),
      estimated_cost_per_ai_unit_vnd = COALESCE(p_estimated_cost_per_ai_unit_vnd, estimated_cost_per_ai_unit_vnd),
      device_cooldown_days = COALESCE(p_device_cooldown_days, device_cooldown_days),
      ip_burst_max_claims = COALESCE(p_ip_burst_max_claims, ip_burst_max_claims),
      require_turnstile = COALESCE(p_require_turnstile, require_turnstile),
      block_disposable_email = COALESCE(p_block_disposable_email, block_disposable_email),
      updated_by = v_admin_id,
      updated_at = v_now
  WHERE id = 'default'
  RETURNING * INTO v_after;

  PERFORM public.fn_v2_log_admin_activity(
    'trial_anti_abuse', 'trial_config_updated', 'trial_program_config', 'default',
    format('Cập nhật cấu hình dùng thử (enabled=%s, emergency_stop=%s, %sh, %s lượt AI)',
      v_after.enabled, v_after.emergency_stop, v_after.duration_hours, v_after.trial_ai_quota_limit),
    to_jsonb(v_before), to_jsonb(v_after), trim(p_reason)
  );

  RETURN v_after;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_trial_config(boolean, boolean, integer, integer, integer, integer, integer, integer, integer, integer, integer, boolean, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_trial_config(boolean, boolean, integer, integer, integer, integer, integer, integer, integer, integer, integer, boolean, boolean, text) TO authenticated;

-- 15d. Admin phê duyệt hoặc từ chối yêu cầu ngoại lệ (thiết bị dùng chung trường học)
--      KHÔNG tự động xóa lịch sử chống lạm dụng!
CREATE OR REPLACE FUNCTION public.admin_review_trial_exception(
  p_request_id uuid,
  p_action text,
  p_duration_hours integer DEFAULT 24,
  p_ai_quota_limit integer DEFAULT 10,
  p_review_note text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_admin_id uuid := auth.uid();
  v_now timestamptz := timezone('utc'::text, now());
  v_req public.trial_exception_requests%ROWTYPE;
  v_plus_plan public.subscription_plans%ROWTYPE;
  v_grant public.trial_grants%ROWTYPE;
BEGIN
  IF v_admin_id IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN_ADMIN_ONLY: Chỉ Quản trị viên EduFlow mới được phê duyệt ngoại lệ.' USING ERRCODE = '42501';
  END IF;

  IF p_action NOT IN ('approve', 'reject') THEN
    RAISE EXCEPTION 'INVALID_ACTION: Hành động phải là approve hoặc reject.' USING ERRCODE = '22023';
  END IF;

  IF char_length(trim(COALESCE(p_review_note, ''))) < 5 THEN
    RAISE EXCEPTION 'AUDIT_REASON_REQUIRED: Bắt buộc ghi rõ lý do xử lý (tối thiểu 5 ký tự).' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_req FROM public.trial_exception_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'REQUEST_NOT_FOUND: Không tìm thấy yêu cầu ngoại lệ.' USING ERRCODE = 'P0002';
  END IF;

  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'REQUEST_ALREADY_REVIEWED: Yêu cầu này đã được xử lý trước đó.' USING ERRCODE = '22023';
  END IF;

  IF p_action = 'reject' THEN
    UPDATE public.trial_exception_requests
    SET status = 'rejected',
        reviewed_by = v_admin_id,
        reviewed_at = v_now,
        review_note = trim(p_review_note),
        updated_at = v_now
    WHERE id = p_request_id;

    PERFORM public.fn_v2_log_admin_activity(
      'trial_anti_abuse', 'trial_exception_rejected', 'trial_exception_request', p_request_id::text,
      format('Từ chối yêu cầu ngoại lệ dùng thử của user %s', v_req.user_id),
      to_jsonb(v_req), jsonb_build_object('status', 'rejected', 'review_note', trim(p_review_note)), trim(p_review_note)
    );

    RETURN jsonb_build_object('ok', true, 'status', 'rejected');
  END IF;

  -- Approve: cấp PLUS_TRIAL ngoại lệ có thời hạn & quota rõ ràng, giữ nguyên lịch sử anti-abuse!
  IF p_duration_hours < 1 OR p_duration_hours > 72 OR p_ai_quota_limit < 1 OR p_ai_quota_limit > 100 THEN
    RAISE EXCEPTION 'INVALID_LIMITS: Thời lượng (1–72h) hoặc quota (1–100 lượt) không hợp lệ.' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (SELECT 1 FROM public.trial_grants WHERE user_id = v_req.user_id) THEN
    RAISE EXCEPTION 'TRIAL_ALREADY_GRANTED: Tài khoản này đã có bản ghi dùng thử.' USING ERRCODE = '23505';
  END IF;

  SELECT * INTO v_plus_plan FROM public.subscription_plans WHERE code = 'plus' LIMIT 1;

  INSERT INTO public.trial_grants (
    user_id, plan_id, source, status, starts_at, expires_at, ai_quota_limit,
    approved_by, approval_note
  )
  VALUES (
    v_req.user_id, v_plus_plan.id, 'admin_exception_approved', 'active',
    v_now, v_now + make_interval(hours => p_duration_hours), p_ai_quota_limit,
    v_admin_id, trim(p_review_note)
  )
  RETURNING * INTO v_grant;

  UPDATE public.trial_exception_requests
  SET status = 'approved',
      reviewed_by = v_admin_id,
      reviewed_at = v_now,
      review_note = trim(p_review_note),
      granted_trial_id = v_grant.id,
      updated_at = v_now
  WHERE id = p_request_id;

  INSERT INTO public.trial_notifications (user_id, notification_type, title, body, metadata)
  VALUES (
    v_req.user_id,
    'trial_activated',
    'Yêu cầu trải nghiệm PLUS 24 giờ đã được phê duyệt',
    format('Quản trị viên đã xác minh và kích hoạt PLUS dùng thử (%s giờ, %s lượt AI) cho tài khoản của bạn.', p_duration_hours, p_ai_quota_limit),
    jsonb_build_object('trial_grant_id', v_grant.id, 'expires_at', v_grant.expires_at)
  );

  PERFORM public.fn_v2_log_admin_activity(
    'trial_anti_abuse', 'trial_exception_approved', 'trial_exception_request', p_request_id::text,
    format('Phê duyệt ngoại lệ dùng thử cho user %s (%sh, %s lượt AI)', v_req.user_id, p_duration_hours, p_ai_quota_limit),
    to_jsonb(v_req), to_jsonb(v_grant), trim(p_review_note)
  );

  RETURN jsonb_build_object('ok', true, 'status', 'approved', 'trial_grant_id', v_grant.id);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_review_trial_exception(uuid, text, integer, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_review_trial_exception(uuid, text, integer, integer, text) TO authenticated;

-- 15e. Admin thu hồi quyền dùng thử đang hoạt động nếu phát hiện lạm dụng rõ ràng
CREATE OR REPLACE FUNCTION public.admin_revoke_trial_grant(
  p_trial_id uuid,
  p_reason text DEFAULT ''
)
RETURNS public.trial_grants
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_admin_id uuid := auth.uid();
  v_now timestamptz := timezone('utc'::text, now());
  v_before public.trial_grants%ROWTYPE;
  v_after public.trial_grants%ROWTYPE;
BEGIN
  IF v_admin_id IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN_ADMIN_ONLY: Chỉ Quản trị viên EduFlow mới được thu hồi quyền dùng thử.' USING ERRCODE = '42501';
  END IF;

  IF char_length(trim(COALESCE(p_reason, ''))) < 5 THEN
    RAISE EXCEPTION 'AUDIT_REASON_REQUIRED: Bắt buộc nhập lý do thu hồi tối thiểu 5 ký tự.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_before FROM public.trial_grants WHERE id = p_trial_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'TRIAL_NOT_FOUND: Không tìm thấy bản ghi dùng thử.' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.trial_grants
  SET status = 'revoked',
      revoked_at = v_now,
      revoked_by = v_admin_id,
      ended_reason = trim(p_reason),
      updated_at = v_now
  WHERE id = p_trial_id
  RETURNING * INTO v_after;

  PERFORM public.fn_v2_log_admin_activity(
    'trial_anti_abuse', 'trial_grant_revoked', 'trial_grant', p_trial_id::text,
    format('Thu hồi quyền dùng thử của user %s', v_before.user_id),
    to_jsonb(v_before), to_jsonb(v_after), trim(p_reason)
  );

  RETURN v_after;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_revoke_trial_grant(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_revoke_trial_grant(uuid, text) TO authenticated;

-- 15f. Thống kê hiệu quả từng chương trình khuyến mãi (Mục XIV.4)
CREATE OR REPLACE FUNCTION public.admin_get_promotion_analytics()
RETURNS TABLE (
  promotion_id uuid,
  confirmed_redemptions integer,
  reserved_redemptions integer,
  total_discount_vnd bigint,
  total_cash_collected_vnd bigint,
  new_customer_orders integer,
  renewal_orders integer,
  upgrade_orders integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := timezone('utc'::text, now());
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN_ADMIN_ONLY: Chỉ Quản trị viên EduFlow mới được xem thống kê ưu đãi.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    p.id AS promotion_id,
    COUNT(r.id) FILTER (WHERE r.status = 'confirmed')::integer AS confirmed_redemptions,
    COUNT(r.id) FILTER (WHERE r.status = 'reserved' AND r.reserved_until > v_now)::integer AS reserved_redemptions,
    COALESCE(SUM(r.discount_amount_vnd) FILTER (WHERE r.status = 'confirmed'), 0)::bigint AS total_discount_vnd,
    -- Doanh thu thực thu từ các đơn đã thanh toán áp dụng ưu đãi (KHÔNG cộng proration_credit_vnd!)
    COALESCE(SUM(po.amount_vnd) FILTER (WHERE r.status = 'confirmed' AND po.status = 'paid'), 0)::bigint AS total_cash_collected_vnd,
    COUNT(po.id) FILTER (WHERE r.status = 'confirmed' AND po.status = 'paid' AND COALESCE(po.transaction_type, 'new') = 'new')::integer AS new_customer_orders,
    COUNT(po.id) FILTER (WHERE r.status = 'confirmed' AND po.status = 'paid' AND po.transaction_type = 'renewal')::integer AS renewal_orders,
    COUNT(po.id) FILTER (WHERE r.status = 'confirmed' AND po.status = 'paid' AND po.transaction_type = 'upgrade')::integer AS upgrade_orders
  FROM public.promotions p
  LEFT JOIN public.promotion_redemptions r ON r.promotion_id = p.id
  LEFT JOIN public.payment_orders po ON po.id = r.payment_order_id
  GROUP BY p.id;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_promotion_analytics() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_promotion_analytics() TO authenticated;

COMMIT;

-- ==============================================================================
-- SAFE ROLLBACK SCRIPT (CHỈ CHẠY THỦ CÔNG NẾU CẦN GỠ BỎ MIGRATION 15)
-- ==============================================================================
-- BEGIN;
-- DROP TRIGGER IF EXISTS trg_v2_end_trial_on_paid_sub ON public.user_subscriptions;
-- DROP FUNCTION IF EXISTS public.fn_v2_end_trial_on_paid_subscription();
-- DROP FUNCTION IF EXISTS public.admin_get_promotion_analytics();
-- DROP FUNCTION IF EXISTS public.admin_revoke_trial_grant(uuid, text);
-- DROP FUNCTION IF EXISTS public.admin_review_trial_exception(uuid, text, integer, integer, text);
-- DROP FUNCTION IF EXISTS public.admin_update_trial_config(boolean, boolean, integer, integer, integer, integer, integer, integer, integer, integer, integer, boolean, boolean, text);
-- DROP FUNCTION IF EXISTS public.admin_list_trial_accounts(text, text, integer, integer);
-- DROP FUNCTION IF EXISTS public.admin_get_trial_overview();
-- DROP FUNCTION IF EXISTS public.rpc_sync_expired_trials_and_retention();
-- DROP FUNCTION IF EXISTS public.sync_my_trial_notifications();
-- DROP FUNCTION IF EXISTS public.submit_trial_exception_request(text, text);
-- DROP FUNCTION IF EXISTS public.get_my_trial_status();
-- DROP FUNCTION IF EXISTS public.get_public_trial_offer();
-- DROP FUNCTION IF EXISTS public.rpc_evaluate_and_claim_plus_trial(uuid, timestamptz, timestamptz, text, text, text, text, text, text, boolean);
-- DROP FUNCTION IF EXISTS public.fn_v2_user_matches_promo_audience(uuid, text, uuid[], uuid, integer, timestamptz);
-- DROP TABLE IF EXISTS public.trial_exception_requests;
-- DROP TABLE IF EXISTS public.trial_claim_rate_events;
-- DROP TABLE IF EXISTS public.trial_anti_abuse_records;
-- DROP TABLE IF EXISTS public.trial_grants;
-- DROP TABLE IF EXISTS public.disposable_email_domains;
-- DROP TABLE IF EXISTS public.trial_program_config;
-- -- Sau đó khôi phục fn_v2_resolve_effective_entitlement, get_my_ai_usage, rpc_reserve_ai_quota từ Migration 11
-- -- và preview_promotion_for_checkout từ Migration 14.
-- -- Toàn bộ user_subscriptions, payment_orders, subscription_paid_segments, teacher_materials, ai_usage còn nguyên vẹn 100%.
-- COMMIT;
