-- ==============================================================================
-- EDUFLOW V2 – MIGRATION 18: PROMOTIONS ENGINE (CHỌN 1 ƯU ĐÃI TỐT NHẤT), REFERRAL,
--                            REWARD LEDGER, THƯỞNG GÓP Ý, CỘNG TÁC VIÊN, THỐNG KÊ TĂNG TRƯỞNG
-- FILE: supabase/migrations/proposed/20261215_18_v2_growth_promotions_referral_affiliate.sql
-- PHỤ THUỘC: Migration 01 → 17 (BẮT BUỘC chạy Migration 17 trước) + bảng teacher_feedback.
-- NGUYÊN TẮC:
--   * Mở rộng bảng promotions / promotion_redemptions / trial / FAQ hiện có, KHÔNG tạo hệ thống trùng.
--   * Mỗi đơn chỉ 1 ưu đãi giảm tiền: Backend tính số tiền giảm của MỌI ưu đãi hợp lệ, chọn mức cao nhất.
--   * Thứ tự tính giá giữ nguyên: giá chu kỳ -> ưu đãi -> khấu trừ (proration) -> số tiền cuối.
--   * Mọi chương trình mới mặc định TẮT (growth_programs.*.enabled = false, mã ưu đãi seed ở 'draft').
--   * Không cấp thưởng / trial / hoa hồng hàng loạt; không chi trả tự động.
-- ==============================================================================

BEGIN;

-- ==============================================================================
-- 1. CÔNG TẮC & THAM SỐ CHƯƠNG TRÌNH (system_settings.growth_programs) – mặc định TẮT
-- ==============================================================================
ALTER TABLE public.system_settings DROP CONSTRAINT IF EXISTS chk_system_settings_safe_keys;
ALTER TABLE public.system_settings
  ADD CONSTRAINT chk_system_settings_safe_keys CHECK (
    key IN (
      'system_name', 'support_email', 'contact_info', 'maintenance_notice',
      'maintenance_enabled', 'short_intro', 'plans_visibility', 'order_creation_enabled',
      'group_membership_policy', 'ai_personal_rate_limits', 'growth_programs'
    )
  );

INSERT INTO public.system_settings (key, value)
VALUES ('growth_programs', jsonb_build_object(
  'promotions_best_of', true,
  'referral', jsonb_build_object(
    'enabled', false,
    'referrer_reward_days', 7,
    'attribution_window_days', 30,
    'max_reward_days_per_90_days', 28,
    'pending_reward_valid_days', 180
  ),
  'feedback_reward', jsonb_build_object(
    'enabled', false,
    'reward_days', 3,
    'cooldown_days', 90,
    'claim_valid_days', 60
  ),
  'affiliate', jsonb_build_object(
    'enabled', false,
    'commission_rate_bps', 500,
    'hold_days', 7,
    'eligible_transaction_types', jsonb_build_array('new'),
    'attribution_window_days', 180
  )
))
ON CONFLICT (key) DO NOTHING;

-- ==============================================================================
-- 2. MỞ RỘNG PROMOTIONS (ngân sách, điều kiện nghiệp vụ, khóa chương trình, đối tượng mới)
-- ==============================================================================
ALTER TABLE public.promotions
  ADD COLUMN IF NOT EXISTS budget_vnd integer DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS conditions jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS program_key text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS config_version integer NOT NULL DEFAULT 1;

ALTER TABLE public.promotions DROP CONSTRAINT IF EXISTS chk_promotions_budget;
ALTER TABLE public.promotions ADD CONSTRAINT chk_promotions_budget CHECK (budget_vnd IS NULL OR budget_vnd > 0);
ALTER TABLE public.promotions DROP CONSTRAINT IF EXISTS chk_promotions_conditions;
ALTER TABLE public.promotions ADD CONSTRAINT chk_promotions_conditions CHECK (jsonb_typeof(conditions) = 'object');
ALTER TABLE public.promotions DROP CONSTRAINT IF EXISTS chk_promotions_program_key;
ALTER TABLE public.promotions ADD CONSTRAINT chk_promotions_program_key CHECK (
  program_key IS NULL OR program_key IN ('welcome', 'group', 'upgrade', 'renewal', 'comeback', 'seasonal', 'referral', 'custom')
);
ALTER TABLE public.promotions DROP CONSTRAINT IF EXISTS chk_promotions_audience;
ALTER TABLE public.promotions ADD CONSTRAINT chk_promotions_audience CHECK (
  target_audience IN ('all_eligible', 'new_customers', 'same_plan_renewal', 'plan_upgrade',
                      'returning_expired', 'specific_users', 'referred_first_purchase')
);

COMMENT ON COLUMN public.promotions.conditions IS 'Điều kiện nghiệp vụ: renewal_window_days (gia hạn trong N ngày cuối), min_days_since_expiry (khách quay lại).';
COMMENT ON COLUMN public.promotions.budget_vnd IS 'Ngân sách giảm giá tối đa (tổng discount đã xác nhận + đang giữ chỗ).';

-- Seed các chương trình đề xuất ở trạng thái 'draft' (KHÔNG hoạt động cho tới khi Admin duyệt)
INSERT INTO public.promotions (name, code, application_mode, applicable_plan_codes, applicable_billing_cycles, applicable_scopes,
  discount_type, discount_value, max_discount_vnd, target_audience, starts_at, ends_at, max_total_redemptions, max_per_user,
  status, description, terms_text, program_key, conditions)
SELECT v.name, v.code, v.mode, ARRAY['basic','plus'], ARRAY['monthly','quarterly','yearly'], v.scopes,
       'percentage', v.pct, NULL, v.aud, timezone('utc'::text, now()), timezone('utc'::text, now()) + interval '365 days', NULL, 1,
       'draft', v.descr, '', v.pkey, v.cond
FROM (VALUES
  ('Chào mừng thành viên mới 20%', 'WELCOME20', 'code', ARRAY['personal','group'], 20, 'new_customers', 'Giảm 20% cho lần đầu mua BASIC/PLUS.', 'welcome', '{}'::jsonb),
  ('Ưu đãi gói nhóm 10%', 'GROUP10', 'code', ARRAY['group'], 10, 'all_eligible', 'Giảm 10% gói nhóm tối đa 3 tài khoản.', 'group', '{}'::jsonb),
  ('Nâng cấp BASIC lên PLUS 10%', 'UPGRADE10', 'code', ARRAY['personal','group'], 10, 'plan_upgrade', 'Giảm 10% giá PLUS khi nâng cấp từ BASIC trả phí.', 'upgrade', '{}'::jsonb),
  ('Gia hạn sớm 10%', 'RENEW10', 'code', ARRAY['personal','group'], 10, 'same_plan_renewal', 'Giảm 10% khi gia hạn cùng gói trong 7 ngày cuối.', 'renewal', '{"renewal_window_days": 7}'::jsonb),
  ('Khách hàng quay lại 15%', 'COMEBACK15', 'code', ARRAY['personal','group'], 15, 'returning_expired', 'Giảm 15% khi quay lại sau ít nhất 30 ngày hết hạn.', 'comeback', '{"min_days_since_expiry": 30}'::jsonb)
) AS v(name, code, mode, scopes, pct, aud, descr, pkey, cond)
WHERE NOT EXISTS (SELECT 1 FROM public.promotions p WHERE upper(p.code) = v.code);

INSERT INTO public.promotions (name, code, application_mode, applicable_plan_codes, applicable_billing_cycles, applicable_scopes,
  discount_type, discount_value, target_audience, starts_at, ends_at, max_per_user, status, description, program_key)
SELECT 'Người được giới thiệu giảm 10%', NULL, 'auto', ARRAY['basic','plus'], ARRAY['monthly','quarterly','yearly'], ARRAY['personal','group'],
       'percentage', 10, 'referred_first_purchase', timezone('utc'::text, now()), timezone('utc'::text, now()) + interval '365 days', 1,
       'draft', 'Tự động giảm 10% cho lần mua đầu của người được giới thiệu.', 'referral'
WHERE NOT EXISTS (SELECT 1 FROM public.promotions p WHERE p.program_key = 'referral');

-- ==============================================================================
-- 3. SNAPSHOT ATTRIBUTION TRÊN ĐƠN HÀNG
-- ==============================================================================
ALTER TABLE public.payment_orders
  ADD COLUMN IF NOT EXISTS attribution_id uuid DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS attribution_source text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS affiliate_user_id uuid DEFAULT NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS affiliate_commission_rate_bps integer DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS promotion_selection jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.payment_orders DROP CONSTRAINT IF EXISTS chk_payment_orders_attribution;
ALTER TABLE public.payment_orders ADD CONSTRAINT chk_payment_orders_attribution CHECK (
  (attribution_source IS NULL OR attribution_source IN ('referral', 'affiliate'))
  AND (affiliate_commission_rate_bps IS NULL OR affiliate_commission_rate_bps BETWEEN 0 AND 3000)
);

-- ==============================================================================
-- 4. REFERRAL: MÃ GIỚI THIỆU + QUAN HỆ GIỚI THIỆU (1 nguồn / người được giới thiệu)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.referral_codes (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  code text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT uq_referral_codes_code UNIQUE (code),
  CONSTRAINT chk_referral_codes_format CHECK (code ~ '^EDU-[A-Z0-9]{6}$')
);

CREATE TABLE IF NOT EXISTS public.referral_attributions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  referred_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  referrer_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  source text NOT NULL,
  code text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  first_order_id uuid DEFAULT NULL REFERENCES public.payment_orders(id) ON DELETE SET NULL,
  qualified_at timestamptz DEFAULT NULL,
  void_reason text DEFAULT NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT uq_referral_attr_referred UNIQUE (referred_user_id),
  CONSTRAINT chk_referral_attr_not_self CHECK (referred_user_id <> referrer_user_id),
  CONSTRAINT chk_referral_attr_source CHECK (source IN ('referral', 'affiliate')),
  CONSTRAINT chk_referral_attr_status CHECK (status IN ('pending', 'qualified', 'void'))
);
CREATE INDEX IF NOT EXISTS idx_referral_attr_referrer ON public.referral_attributions (referrer_user_id, status, created_at DESC);
DROP TRIGGER IF EXISTS trg_v2_referral_attr_updated_at ON public.referral_attributions;
CREATE TRIGGER trg_v2_referral_attr_updated_at BEFORE UPDATE ON public.referral_attributions
  FOR EACH ROW EXECUTE FUNCTION public.fn_v2_set_updated_at();

ALTER TABLE public.payment_orders DROP CONSTRAINT IF EXISTS fk_payment_orders_attribution;
ALTER TABLE public.payment_orders ADD CONSTRAINT fk_payment_orders_attribution
  FOREIGN KEY (attribution_id) REFERENCES public.referral_attributions(id) ON DELETE SET NULL;

-- ==============================================================================
-- 5. REWARD LEDGER (ngày thưởng – KHÔNG phải tiền, KHÔNG tạo giá trị khấu trừ)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.reward_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reward_type text NOT NULL,
  days integer NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  source_type text NOT NULL,
  source_id uuid NOT NULL,
  grant_method text DEFAULT NULL,
  subscription_id uuid DEFAULT NULL REFERENCES public.user_subscriptions(id) ON DELETE SET NULL,
  override_id uuid DEFAULT NULL REFERENCES public.subscription_entitlement_overrides(id) ON DELETE SET NULL,
  claim_deadline timestamptz DEFAULT NULL,
  note text DEFAULT NULL,
  created_by uuid DEFAULT NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  granted_at timestamptz DEFAULT NULL,
  revoked_at timestamptz DEFAULT NULL,
  revoked_by uuid DEFAULT NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT uq_reward_ledger_source UNIQUE (source_type, source_id, reward_type),
  CONSTRAINT chk_reward_type CHECK (reward_type IN ('referral_days', 'feedback_plus_days')),
  CONSTRAINT chk_reward_days CHECK (days BETWEEN 1 AND 60),
  CONSTRAINT chk_reward_status CHECK (status IN ('pending', 'granted', 'revoked', 'expired')),
  CONSTRAINT chk_reward_source CHECK (source_type IN ('referral_attribution', 'teacher_feedback')),
  CONSTRAINT chk_reward_method CHECK (grant_method IS NULL OR grant_method IN ('extend_subscription', 'plus_override'))
);
CREATE INDEX IF NOT EXISTS idx_reward_ledger_user ON public.reward_ledger (user_id, status, created_at DESC);

-- Override cấp từ phần thưởng được phép tới 7 ngày (override Admin giữ giới hạn 48 giờ)
ALTER TABLE public.subscription_entitlement_overrides
  ADD COLUMN IF NOT EXISTS grant_source text NOT NULL DEFAULT 'admin';
ALTER TABLE public.subscription_entitlement_overrides DROP CONSTRAINT IF EXISTS chk_sub_override_max_48h;
ALTER TABLE public.subscription_entitlement_overrides DROP CONSTRAINT IF EXISTS chk_sub_override_duration;
ALTER TABLE public.subscription_entitlement_overrides ADD CONSTRAINT chk_sub_override_duration CHECK (
  grant_source IN ('admin', 'reward')
  AND ((grant_source = 'admin' AND expires_at <= starts_at + interval '48 hours')
       OR (grant_source = 'reward' AND expires_at <= starts_at + interval '7 days'))
);

-- ==============================================================================
-- 6. CỘNG TÁC VIÊN (AFFILIATE) – hoa hồng tính trên tiền thực thu, đối soát & chi trả thủ công
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.affiliate_accounts (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'applied',
  commission_rate_bps integer NOT NULL DEFAULT 500,
  payout_name text DEFAULT NULL,
  payout_details text DEFAULT NULL,
  applicant_note text DEFAULT NULL,
  admin_note text DEFAULT NULL,
  applied_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  approved_at timestamptz DEFAULT NULL,
  approved_by uuid DEFAULT NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT chk_affiliate_status CHECK (status IN ('applied', 'approved', 'suspended', 'rejected')),
  CONSTRAINT chk_affiliate_rate CHECK (commission_rate_bps BETWEEN 0 AND 3000),
  CONSTRAINT chk_affiliate_payout_len CHECK (char_length(COALESCE(payout_details, '')) <= 500)
);
DROP TRIGGER IF EXISTS trg_v2_affiliate_accounts_updated_at ON public.affiliate_accounts;
CREATE TRIGGER trg_v2_affiliate_accounts_updated_at BEFORE UPDATE ON public.affiliate_accounts
  FOR EACH ROW EXECUTE FUNCTION public.fn_v2_set_updated_at();

CREATE TABLE IF NOT EXISTS public.affiliate_payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  affiliate_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  total_vnd integer NOT NULL,
  reference text NOT NULL,
  note text DEFAULT NULL,
  paid_at timestamptz NOT NULL,
  created_by uuid DEFAULT NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT chk_affiliate_payout_total CHECK (total_vnd > 0),
  CONSTRAINT chk_affiliate_payout_ref CHECK (char_length(btrim(reference)) >= 3)
);

CREATE TABLE IF NOT EXISTS public.affiliate_commissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  affiliate_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  order_id uuid NOT NULL REFERENCES public.payment_orders(id) ON DELETE RESTRICT,
  attribution_id uuid DEFAULT NULL REFERENCES public.referral_attributions(id) ON DELETE SET NULL,
  base_amount_vnd integer NOT NULL,
  rate_bps integer NOT NULL,
  commission_vnd integer NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  hold_until timestamptz NOT NULL,
  payout_id uuid DEFAULT NULL REFERENCES public.affiliate_payouts(id) ON DELETE SET NULL,
  reviewed_by uuid DEFAULT NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz DEFAULT NULL,
  note text DEFAULT NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT uq_affiliate_commission_order UNIQUE (order_id),
  CONSTRAINT chk_affiliate_commission_amounts CHECK (base_amount_vnd >= 0 AND commission_vnd >= 0 AND rate_bps BETWEEN 0 AND 3000),
  CONSTRAINT chk_affiliate_commission_status CHECK (status IN ('pending', 'approved', 'rejected', 'payable', 'paid', 'reversed'))
);
CREATE INDEX IF NOT EXISTS idx_affiliate_commissions_aff ON public.affiliate_commissions (affiliate_user_id, status, created_at DESC);

-- ==============================================================================
-- 7. NHẬT KÝ TĂNG TRƯỞNG (audit + dấu hiệu bất thường + lỗi xử lý không chặn kích hoạt)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.growth_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type text NOT NULL,
  user_id uuid DEFAULT NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  order_id uuid DEFAULT NULL REFERENCES public.payment_orders(id) ON DELETE SET NULL,
  ref_id uuid DEFAULT NULL,
  severity text NOT NULL DEFAULT 'info',
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  actor_user_id uuid DEFAULT NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT chk_growth_events_severity CHECK (severity IN ('info', 'warning', 'error'))
);
CREATE INDEX IF NOT EXISTS idx_growth_events_time ON public.growth_events (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_growth_events_type ON public.growth_events (event_type, created_at DESC);

-- ==============================================================================
-- 8. TRIAL: rate limit, tác vụ đồng thời, hạn mức theo công cụ (cấu hình từ Admin)
-- ==============================================================================
ALTER TABLE public.trial_program_config
  ADD COLUMN IF NOT EXISTS rate_limit_per_minute integer NOT NULL DEFAULT 3,
  ADD COLUMN IF NOT EXISTS max_concurrent integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS feature_caps jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.trial_program_config DROP CONSTRAINT IF EXISTS chk_trial_cfg_limits_v18;
ALTER TABLE public.trial_program_config ADD CONSTRAINT chk_trial_cfg_limits_v18 CHECK (
  rate_limit_per_minute BETWEEN 1 AND 30 AND max_concurrent BETWEEN 1 AND 5 AND jsonb_typeof(feature_caps) = 'object'
);

-- ==============================================================================
-- 9. TRUNG TÂM HƯỚNG DẪN: mở rộng faq_items (kind = guide, video/ảnh, danh mục mới)
-- ==============================================================================
ALTER TABLE public.faq_items
  ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'faq',
  ADD COLUMN IF NOT EXISTS video_url text DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS image_url text DEFAULT NULL;
ALTER TABLE public.faq_items DROP CONSTRAINT IF EXISTS chk_faq_kind;
ALTER TABLE public.faq_items ADD CONSTRAINT chk_faq_kind CHECK (kind IN ('faq', 'guide'));
ALTER TABLE public.faq_items DROP CONSTRAINT IF EXISTS chk_faq_media;
ALTER TABLE public.faq_items ADD CONSTRAINT chk_faq_media CHECK (
  (video_url IS NULL OR video_url ~ '^https://') AND (image_url IS NULL OR image_url ~ '^https://')
);
ALTER TABLE public.faq_items DROP CONSTRAINT IF EXISTS chk_faq_category;
ALTER TABLE public.faq_items ADD CONSTRAINT chk_faq_category CHECK (
  category IN ('account', 'grading', 'classes', 'lesson_plan_ai', 'teaching_assistant', 'plans', 'payment',
               'renewal', 'ai_quota', 'export', 'data_security',
               'ocr', 'voice', 'analytics', 'exam', 'group', 'promotions', 'referral', 'affiliate')
);
ALTER TABLE public.faq_items DROP CONSTRAINT IF EXISTS chk_faq_answer;
ALTER TABLE public.faq_items ADD CONSTRAINT chk_faq_answer CHECK (
  char_length(trim(answer)) >= 5 AND char_length(answer) <= CASE WHEN kind = 'guide' THEN 20000 ELSE 3000 END
);

-- admin_activity_logs: module mới
ALTER TABLE public.admin_activity_logs DROP CONSTRAINT IF EXISTS chk_admin_activity_module;
ALTER TABLE public.admin_activity_logs ADD CONSTRAINT chk_admin_activity_module CHECK (
  module IN ('plans', 'promotions', 'announcements', 'faq', 'settings', 'subscriptions', 'orders',
             'feedback', 'trial_anti_abuse', 'groups', 'growth')
);

-- ==============================================================================
-- 10. RLS & GRANT: bảng mới chỉ đọc qua RPC (người dùng không ghi trực tiếp)
-- ==============================================================================
ALTER TABLE public.referral_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referral_attributions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reward_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.affiliate_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.affiliate_commissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.affiliate_payouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.growth_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.referral_codes, public.referral_attributions, public.reward_ledger, public.affiliate_accounts,
  public.affiliate_commissions, public.affiliate_payouts, public.growth_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.referral_codes, public.referral_attributions, public.reward_ledger, public.affiliate_accounts,
  public.affiliate_commissions, public.affiliate_payouts, public.growth_events TO service_role;

-- ==============================================================================
-- 11. CẤU HÌNH TĂNG TRƯỞNG (đọc có mặc định an toàn) + ĐÁNH GIÁ 1 ƯU ĐÃI
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.fn_v2_growth_settings()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'promotions_best_of', true,
    'referral', jsonb_build_object('enabled', false, 'referrer_reward_days', 7, 'attribution_window_days', 30,
                                   'max_reward_days_per_90_days', 28, 'pending_reward_valid_days', 180),
    'feedback_reward', jsonb_build_object('enabled', false, 'reward_days', 3, 'cooldown_days', 90, 'claim_valid_days', 60),
    'affiliate', jsonb_build_object('enabled', false, 'commission_rate_bps', 500, 'hold_days', 7,
                                    'eligible_transaction_types', jsonb_build_array('new'), 'attribution_window_days', 180)
  ) || COALESCE((SELECT value FROM public.system_settings WHERE key = 'growth_programs'), '{}'::jsonb);
$$;
REVOKE ALL ON FUNCTION public.fn_v2_growth_settings() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_v2_growth_settings() TO service_role;

CREATE OR REPLACE FUNCTION public.fn_v2_log_growth_event(
  p_event_type text, p_user_id uuid, p_order_id uuid, p_ref_id uuid, p_severity text, p_detail jsonb, p_actor uuid DEFAULT NULL
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  INSERT INTO public.growth_events (event_type, user_id, order_id, ref_id, severity, detail, actor_user_id)
  VALUES (left(p_event_type, 80), p_user_id, p_order_id, p_ref_id, COALESCE(p_severity, 'info'), COALESCE(p_detail, '{}'::jsonb), p_actor);
$$;
REVOKE ALL ON FUNCTION public.fn_v2_log_growth_event(text, uuid, uuid, uuid, text, jsonb, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_v2_log_growth_event(text, uuid, uuid, uuid, text, jsonb, uuid) TO service_role;

-- Đánh giá đầy đủ một ưu đãi cho một báo giá (trạng thái, thời gian, gói, chu kỳ, phạm vi, đối tượng,
-- điều kiện nghiệp vụ, giới hạn lượt, ngân sách) và tính số tiền giảm thực tế.
CREATE OR REPLACE FUNCTION public.fn_v2_evaluate_promotion(
  p_promotion_id uuid,
  p_user_id uuid,
  p_plan_code text,
  p_billing_cycle text,
  p_scope text,
  p_action_type text,
  p_has_paid_before boolean,
  p_has_active_base boolean,
  p_is_tier_upgrade boolean,
  p_remaining_seconds numeric,
  p_base_price integer,
  p_now timestamptz
)
RETURNS TABLE (eligible boolean, error_code text, error_message text, discount_vnd integer, final_vnd integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  p public.promotions%ROWTYPE;
  v_total integer;
  v_mine integer;
  v_spent bigint;
  v_calc record;
  v_last_expiry timestamptz;
  v_days integer;
  v_settings jsonb := public.fn_v2_growth_settings();
BEGIN
  eligible := false; discount_vnd := 0; final_vnd := p_base_price;
  SELECT * INTO p FROM public.promotions WHERE id = p_promotion_id;
  IF NOT FOUND THEN
    error_code := 'PROMO_NOT_FOUND'; error_message := 'Mã ưu đãi không tồn tại.'; RETURN NEXT; RETURN;
  END IF;

  IF p.status IN ('draft', 'paused', 'ended') THEN
    error_code := 'PROMO_NOT_ACTIVE'; error_message := 'Chương trình ưu đãi không còn hiệu lực.'; RETURN NEXT; RETURN;
  ELSIF p.starts_at > p_now THEN
    error_code := 'PROMO_NOT_STARTED'; error_message := 'Chương trình ưu đãi chưa bắt đầu.'; RETURN NEXT; RETURN;
  ELSIF p.ends_at <= p_now THEN
    error_code := 'PROMO_EXPIRED'; error_message := 'Chương trình ưu đãi đã kết thúc.'; RETURN NEXT; RETURN;
  ELSIF NOT (p_plan_code = ANY(p.applicable_plan_codes)) THEN
    error_code := 'PROMO_PLAN_MISMATCH'; error_message := 'Ưu đãi không áp dụng cho gói đã chọn.'; RETURN NEXT; RETURN;
  ELSIF NOT (p_billing_cycle = ANY(p.applicable_billing_cycles)) THEN
    error_code := 'PROMO_CYCLE_MISMATCH'; error_message := 'Ưu đãi không áp dụng cho chu kỳ đã chọn.'; RETURN NEXT; RETURN;
  ELSIF NOT (p_scope = ANY(COALESCE(p.applicable_scopes, ARRAY['personal']::text[]))) THEN
    error_code := 'PROMO_SCOPE_MISMATCH'; error_message := 'Ưu đãi không áp dụng cho hình thức đã chọn.'; RETURN NEXT; RETURN;
  END IF;

  IF p.program_key = 'referral' AND NOT COALESCE((v_settings -> 'referral' ->> 'enabled')::boolean, false) THEN
    error_code := 'PROMO_NOT_ACTIVE'; error_message := 'Chương trình giới thiệu đang tạm dừng.'; RETURN NEXT; RETURN;
  END IF;

  -- Đối tượng & điều kiện nghiệp vụ
  IF p.target_audience = 'new_customers' AND (p_has_paid_before OR p_action_type <> 'new') THEN
    error_code := 'PROMO_AUDIENCE_INELIGIBLE'; error_message := 'Ưu đãi chỉ dành cho lần đầu mua gói trả phí.'; RETURN NEXT; RETURN;
  ELSIF p.target_audience = 'same_plan_renewal' THEN
    IF p_action_type <> 'renewal' THEN
      error_code := 'PROMO_AUDIENCE_INELIGIBLE'; error_message := 'Ưu đãi chỉ dành cho gia hạn cùng gói.'; RETURN NEXT; RETURN;
    END IF;
    v_days := NULLIF(p.conditions ->> 'renewal_window_days', '')::integer;
    IF v_days IS NOT NULL AND COALESCE(p_remaining_seconds, 0) > v_days * 86400 THEN
      error_code := 'PROMO_RENEWAL_TOO_EARLY'; error_message := format('Ưu đãi gia hạn áp dụng trong %s ngày cuối trước khi hết hạn.', v_days); RETURN NEXT; RETURN;
    END IF;
  ELSIF p.target_audience = 'plan_upgrade' AND NOT (p_action_type = 'upgrade' AND p_is_tier_upgrade) THEN
    error_code := 'PROMO_AUDIENCE_INELIGIBLE'; error_message := 'Ưu đãi chỉ dành cho nâng cấp BASIC lên PLUS.'; RETURN NEXT; RETURN;
  ELSIF p.target_audience = 'returning_expired' THEN
    IF NOT p_has_paid_before OR p_has_active_base THEN
      error_code := 'PROMO_RETURNING_ONLY'; error_message := 'Ưu đãi chỉ dành cho khách hàng quay lại sau khi gói hết hạn.'; RETURN NEXT; RETURN;
    END IF;
    v_days := NULLIF(p.conditions ->> 'min_days_since_expiry', '')::integer;
    IF v_days IS NOT NULL THEN
      SELECT max(expires_at) INTO v_last_expiry FROM public.user_subscriptions
      WHERE user_id = p_user_id AND source = 'payment';
      IF v_last_expiry IS NULL OR v_last_expiry > p_now - make_interval(days => v_days) THEN
        error_code := 'PROMO_RETURNING_ONLY'; error_message := format('Ưu đãi áp dụng sau %s ngày kể từ khi gói hết hạn.', v_days); RETURN NEXT; RETURN;
      END IF;
    END IF;
  ELSIF p.target_audience = 'specific_users' AND NOT (p_user_id = ANY(p.target_user_ids)) THEN
    error_code := 'PROMO_AUDIENCE_INELIGIBLE'; error_message := 'Tài khoản không thuộc đối tượng áp dụng ưu đãi này.'; RETURN NEXT; RETURN;
  ELSIF p.target_audience = 'referred_first_purchase' AND (
      p_has_paid_before
      OR NOT EXISTS (SELECT 1 FROM public.referral_attributions a WHERE a.referred_user_id = p_user_id AND a.status = 'pending')) THEN
    error_code := 'PROMO_AUDIENCE_INELIGIBLE'; error_message := 'Ưu đãi chỉ dành cho lần mua đầu của người được giới thiệu.'; RETURN NEXT; RETURN;
  END IF;

  -- Giới hạn lượt (đã xác nhận + đang giữ chỗ còn hạn)
  SELECT count(*)::integer,
         count(*) FILTER (WHERE r.user_id = p_user_id)::integer,
         COALESCE(sum(r.discount_amount_vnd), 0)
    INTO v_total, v_mine, v_spent
  FROM public.promotion_redemptions r
  WHERE r.promotion_id = p.id AND (r.status = 'confirmed' OR (r.status = 'reserved' AND r.reserved_until > p_now));

  IF p.max_total_redemptions IS NOT NULL AND v_total >= p.max_total_redemptions THEN
    error_code := 'PROMO_LIMIT_REACHED'; error_message := 'Chương trình ưu đãi đã hết lượt sử dụng.'; RETURN NEXT; RETURN;
  ELSIF v_mine >= p.max_per_user THEN
    error_code := 'PROMO_USER_LIMIT_REACHED'; error_message := 'Tài khoản đã dùng hết lượt ưu đãi này.'; RETURN NEXT; RETURN;
  END IF;

  SELECT * INTO v_calc FROM public.fn_v2_calculate_promo_price(p_base_price, p.discount_type, p.discount_value, p.max_discount_vnd);
  IF NOT COALESCE(v_calc.valid, false) THEN
    error_code := COALESCE(v_calc.error_code, 'PROMO_INVALID_FINAL_PRICE'); error_message := 'Mức ưu đãi không hợp lệ cho gói đã chọn.'; RETURN NEXT; RETURN;
  END IF;

  IF p.budget_vnd IS NOT NULL AND v_spent + v_calc.discount_amount_vnd > p.budget_vnd THEN
    error_code := 'PROMO_BUDGET_EXHAUSTED'; error_message := 'Chương trình ưu đãi đã hết ngân sách.'; RETURN NEXT; RETURN;
  END IF;

  eligible := true; error_code := NULL; error_message := NULL;
  discount_vnd := v_calc.discount_amount_vnd; final_vnd := v_calc.final_amount_vnd;
  RETURN NEXT;
END;
$$;
REVOKE ALL ON FUNCTION public.fn_v2_evaluate_promotion(uuid, uuid, text, text, text, text, boolean, boolean, boolean, numeric, integer, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_v2_evaluate_promotion(uuid, uuid, text, text, text, text, boolean, boolean, boolean, numeric, integer, timestamptz) TO service_role;

-- ==============================================================================
-- 12. BÁO GIÁ (Migration 17) + CHỌN 1 ƯU ĐÃI GIẢM NHIỀU NHẤT (Migration 18)
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.fn_v2_compute_subscription_quote(
  p_user_id uuid,
  p_target_plan_code text,
  p_scope text,
  p_billing_cycle text,
  p_promotion_code text DEFAULT NULL,
  p_promotion_id uuid DEFAULT NULL,
  p_now timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := COALESCE(p_now, timezone('utc'::text, now()));
  v_min_payos_vnd CONSTANT integer := 2000;
  v_scope text := COALESCE(NULLIF(p_scope, ''), 'personal');

  v_target_plan public.subscription_plans%ROWTYPE;
  v_gcfg public.subscription_group_plans%ROWTYPE;
  v_months integer;
  v_base_price integer;
  v_price_m integer;
  v_price_q integer;
  v_price_y integer;
  v_seat_limit integer := 1;
  v_pricing_version text;

  v_curr_sub public.user_subscriptions%ROWTYPE;
  v_curr_plan public.subscription_plans%ROWTYPE;
  v_has_active_base boolean := false;
  v_curr_scope text := 'personal';

  v_ov public.subscription_entitlement_overrides%ROWTYPE;
  v_ov_plan public.subscription_plans%ROWTYPE;
  v_has_active_override boolean := false;

  v_member_of uuid := NULL;
  v_owned_group public.subscription_groups%ROWTYPE;
  v_has_owned_group boolean := false;

  v_action_type text := 'new';
  v_eligible boolean := true;
  v_block_code text := NULL;
  v_message text := NULL;

  v_remaining_seconds numeric := 0;
  v_proration_credit_numeric numeric := 0;
  v_proration_credit_vnd integer := 0;
  v_segments_json jsonb := '[]'::jsonb;
  v_source_order_ids jsonb := '[]'::jsonb;
  v_segment_count integer := 0;
  v_seg record;
  v_seg_total_sec numeric;
  v_seg_rem_sec numeric;
  v_seg_credit_num numeric;

  v_norm_code text := NULLIF(upper(trim(COALESCE(p_promotion_code, ''))), '');
  v_promo public.promotions%ROWTYPE;
  v_has_promo boolean := false;
  v_has_paid_before boolean := false;
  v_promo_calc record;
  v_total_used integer := 0;
  v_user_used integer := 0;
  v_promo_discount_vnd integer := 0;
  v_price_after_promo_vnd integer;
  v_promo_error_code text := NULL;
  v_promo_error_msg text := NULL;

  v_raw_net_vnd integer;
  v_final_amount_vnd integer;
  v_unused_excess_credit_vnd integer := 0;
  v_suggested_cycles jsonb := '[]'::jsonb;
  v_projected_start timestamptz;
  v_projected_end timestamptz;
  v_quote_valid_until timestamptz := v_now + interval '15 minutes';
  v_has_pending_conflict boolean := false;
  v_perm record;
  v_is_tier_upgrade boolean := false;
  v_cand record;
  v_eval record;
  v_is_requested boolean;
  v_requested_seen boolean := false;
  v_best_id uuid := NULL;
  v_best_discount integer := 0;
  v_best_final integer;
  v_best_requested boolean := false;
  v_candidates jsonb := '[]'::jsonb;
  v_promo_note text := NULL;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'eligible', false, 'block_code', 'UNAUTHENTICATED', 'message', 'Vui lòng đăng nhập để xem báo giá.');
  END IF;

  IF v_scope NOT IN ('personal', 'group') THEN
    RETURN jsonb_build_object('ok', false, 'eligible', false, 'block_code', 'INVALID_SCOPE', 'message', 'Hình thức sử dụng không hợp lệ.');
  END IF;

  IF p_target_plan_code NOT IN ('basic', 'plus') THEN
    RETURN jsonb_build_object('ok', false, 'eligible', false, 'block_code', 'INVALID_PLAN_CODE', 'message', 'Gói dịch vụ không hợp lệ.');
  END IF;

  IF p_billing_cycle NOT IN ('monthly', 'quarterly', 'yearly') THEN
    RETURN jsonb_build_object('ok', false, 'eligible', false, 'block_code', 'INVALID_BILLING_CYCLE', 'message', 'Chu kỳ thanh toán không hợp lệ.');
  END IF;

  SELECT * INTO v_target_plan FROM public.subscription_plans WHERE code = p_target_plan_code AND is_public = true LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'eligible', false, 'block_code', 'PLAN_NOT_FOUND', 'message', 'Không tìm thấy gói dịch vụ.');
  END IF;

  IF v_scope = 'group' THEN
    SELECT * INTO v_gcfg FROM public.subscription_group_plans WHERE plan_id = v_target_plan.id;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('ok', false, 'eligible', false, 'block_code', 'PLAN_NOT_FOUND', 'message', 'Không tìm thấy gói nhóm.');
    END IF;
    v_price_m := v_gcfg.price_monthly_vnd;
    v_price_q := v_gcfg.price_quarterly_vnd;
    v_price_y := v_gcfg.price_yearly_vnd;
    v_seat_limit := v_gcfg.seat_limit;
    v_pricing_version := 'group:' || v_gcfg.plan_code || ':v' || v_gcfg.config_version;
  ELSE
    v_price_m := v_target_plan.price_monthly_vnd;
    v_price_q := v_target_plan.price_quarterly_vnd;
    v_price_y := v_target_plan.price_yearly_vnd;
    v_seat_limit := 1;
    v_pricing_version := 'personal:' || v_target_plan.code || ':' || to_char(v_target_plan.updated_at, 'YYYYMMDDHH24MISS');
  END IF;

  v_months := CASE p_billing_cycle WHEN 'monthly' THEN 1 WHEN 'quarterly' THEN 3 ELSE 12 END;
  v_base_price := CASE p_billing_cycle WHEN 'monthly' THEN v_price_m WHEN 'quarterly' THEN v_price_q ELSE v_price_y END;

  IF v_base_price IS NULL OR v_base_price < v_min_payos_vnd THEN
    RETURN jsonb_build_object('ok', false, 'eligible', false, 'block_code', 'PLAN_PRICE_UNAVAILABLE', 'message', 'Chu kỳ đã chọn chưa có giá hợp lệ.');
  END IF;

  SELECT * INTO v_ov FROM public.subscription_entitlement_overrides
  WHERE user_id = p_user_id AND revoked_at IS NULL AND starts_at <= v_now AND expires_at > v_now
  ORDER BY created_at DESC LIMIT 1;
  IF FOUND THEN
    SELECT * INTO v_ov_plan FROM public.subscription_plans WHERE id = v_ov.override_plan_id;
    v_has_active_override := v_ov_plan.id IS NOT NULL;
  END IF;

  SELECT * INTO v_curr_sub FROM public.user_subscriptions
  WHERE user_id = p_user_id
    AND status IN ('active', 'grace_period')
    AND (expires_at IS NULL OR expires_at > v_now OR (grace_until IS NOT NULL AND grace_until > v_now))
  ORDER BY CASE WHEN status = 'active' THEN 0 ELSE 1 END, created_at DESC
  LIMIT 1;
  IF FOUND THEN
    SELECT * INTO v_curr_plan FROM public.subscription_plans WHERE id = v_curr_sub.plan_id;
    IF v_curr_plan.id IS NOT NULL AND v_curr_plan.code <> 'free' THEN
      v_has_active_base := true;
      v_curr_scope := COALESCE(v_curr_sub.subscription_scope, 'personal');
    END IF;
  END IF;

  SELECT group_id INTO v_member_of FROM public.subscription_group_members
  WHERE user_id = p_user_id AND status = 'active' AND role = 'member' LIMIT 1;

  SELECT * INTO v_owned_group FROM public.subscription_groups
  WHERE owner_user_id = p_user_id AND status <> 'archived' LIMIT 1;
  v_has_owned_group := FOUND;

  -- A. Xác định hành động theo ma trận phạm vi
  IF v_scope = 'group' AND v_member_of IS NOT NULL THEN
    v_action_type := 'blocked';
    v_eligible := false;
    v_block_code := 'ALREADY_IN_OTHER_GROUP';
    v_message := 'Bạn đang là thành viên của một nhóm khác. Vui lòng rời nhóm trước khi mua gói nhóm.';
  ELSIF v_scope = 'group' AND v_has_owned_group AND v_owned_group.status = 'suspended' THEN
    v_action_type := 'blocked';
    v_eligible := false;
    v_block_code := 'GROUP_SUSPENDED';
    v_message := 'Nhóm đang tạm khóa. Vui lòng liên hệ hỗ trợ EduFlow.';
  ELSIF NOT v_has_active_base THEN
    v_action_type := 'new';
    v_projected_start := v_now;
    v_projected_end := public.fn_v2_add_calendar_months_vn(v_projected_start, v_months);
  ELSIF v_curr_scope = 'group' AND v_scope = 'personal' THEN
    v_action_type := 'blocked';
    v_eligible := false;
    v_block_code := 'GROUP_TO_PERSONAL_NOT_SUPPORTED';
    v_message := 'Gói nhóm đang còn hạn. Bạn có thể chuyển sang gói cá nhân sau khi gói nhóm hết hạn.';
    v_remaining_seconds := GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(v_curr_sub.expires_at, v_now) - v_now)));
  ELSIF v_curr_scope = v_scope AND v_target_plan.tier_level = v_curr_plan.tier_level THEN
    v_action_type := 'renewal';
    v_projected_start := GREATEST(COALESCE(v_curr_sub.expires_at, v_now), v_now);
    v_projected_end := public.fn_v2_add_calendar_months_vn(v_projected_start, v_months);
    v_remaining_seconds := GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(v_curr_sub.expires_at, v_now) - v_now)));
  ELSIF v_target_plan.tier_level < v_curr_plan.tier_level THEN
    IF v_curr_sub.source = 'payment' THEN
      v_action_type := 'blocked';
      v_eligible := false;
      v_block_code := 'DOWNGRADE_NOT_SUPPORTED';
      v_message := 'Bạn có thể đăng ký gói thấp hơn sau khi gói hiện tại hết hạn.';
      v_remaining_seconds := GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(v_curr_sub.expires_at, v_now) - v_now)));
    ELSE
      v_action_type := 'new';
      v_projected_start := v_now;
      v_projected_end := public.fn_v2_add_calendar_months_vn(v_projected_start, v_months);
    END IF;
  ELSE
    -- Cấp cao hơn (cùng phạm vi) hoặc cá nhân -> nhóm với cấp >= hiện tại
    v_action_type := 'upgrade';
    v_projected_start := v_now;
    v_projected_end := public.fn_v2_add_calendar_months_vn(v_projected_start, v_months);
    v_remaining_seconds := GREATEST(0, EXTRACT(EPOCH FROM (COALESCE(v_curr_sub.expires_at, v_now) - v_now)));

    IF v_curr_sub.source = 'payment' AND v_remaining_seconds > 0 THEN
      FOR v_seg IN
        SELECT s.id, s.payment_order_id, s.billing_cycle, s.paid_amount_vnd, s.segment_starts_at, s.segment_ends_at
        FROM public.subscription_paid_segments s
        WHERE s.subscription_id = v_curr_sub.id AND s.user_id = p_user_id
          AND s.status = 'active' AND s.segment_ends_at > v_now
        ORDER BY s.segment_starts_at ASC
      LOOP
        v_segment_count := v_segment_count + 1;
        v_seg_total_sec := EXTRACT(EPOCH FROM (v_seg.segment_ends_at - v_seg.segment_starts_at));
        IF v_seg.segment_starts_at >= v_now THEN
          v_seg_rem_sec := v_seg_total_sec;
        ELSE
          v_seg_rem_sec := GREATEST(0, EXTRACT(EPOCH FROM (v_seg.segment_ends_at - v_now)));
        END IF;
        IF v_seg_total_sec > 0 AND v_seg_rem_sec > 0 THEN
          v_seg_credit_num := (v_seg.paid_amount_vnd::numeric * v_seg_rem_sec) / v_seg_total_sec;
          v_proration_credit_numeric := v_proration_credit_numeric + v_seg_credit_num;
          v_source_order_ids := v_source_order_ids || to_jsonb(v_seg.payment_order_id);
          v_segments_json := v_segments_json || jsonb_build_object(
            'segment_id', v_seg.id, 'payment_order_id', v_seg.payment_order_id, 'billing_cycle', v_seg.billing_cycle,
            'paid_amount_vnd', v_seg.paid_amount_vnd, 'segment_starts_at', v_seg.segment_starts_at,
            'segment_ends_at', v_seg.segment_ends_at, 'total_seconds', round(v_seg_total_sec, 2),
            'remaining_seconds', round(v_seg_rem_sec, 2), 'unused_value_numeric', round(v_seg_credit_num, 4)
          );
        END IF;
      END LOOP;

      IF v_segment_count = 0 THEN
        v_eligible := false;
        v_block_code := 'UNRECONCILED_PAYMENT_HISTORY';
        v_message := 'Chưa đủ lịch sử thanh toán của gói hiện tại để tính khấu trừ tự động. Vui lòng liên hệ hỗ trợ EduFlow.';
      ELSE
        v_proration_credit_vnd := GREATEST(0, round(v_proration_credit_numeric)::integer);
      END IF;
    END IF;
  END IF;

  -- B. Ưu đãi (Migration 18): đánh giá MỌI ưu đãi tự động hợp lệ + mã người dùng nhập,
  --    tính số tiền giảm thực tế của từng ưu đãi và chọn DUY NHẤT 1 ưu đãi giảm nhiều nhất.
  --    Hòa giá trị: ưu tiên mã người dùng nhập -> bắt đầu sớm hơn -> tạo sớm hơn (thứ tự ổn định).
  --    Không cộng dồn; proration KHÔNG phải ưu đãi (trừ sau ưu đãi như chính sách hiện hành).
  v_price_after_promo_vnd := v_base_price;

  IF v_action_type <> 'blocked' THEN
    SELECT EXISTS(SELECT 1 FROM public.payment_orders WHERE user_id = p_user_id AND status = 'paid') INTO v_has_paid_before;
    v_is_tier_upgrade := v_has_active_base AND v_target_plan.tier_level > COALESCE(v_curr_plan.tier_level, 0);

    FOR v_cand IN
      SELECT p.id, p.code, p.name
      FROM public.promotions p
      WHERE (p.application_mode = 'auto' AND p.status IN ('active', 'scheduled'))
         OR (v_norm_code IS NOT NULL AND upper(COALESCE(p.code, '')) = v_norm_code)
         OR (p_promotion_id IS NOT NULL AND p.id = p_promotion_id)
      ORDER BY p.starts_at ASC, p.created_at ASC
    LOOP
      v_is_requested := (v_norm_code IS NOT NULL AND upper(COALESCE(v_cand.code, '')) = v_norm_code)
                        OR (p_promotion_id IS NOT NULL AND v_cand.id = p_promotion_id);
      SELECT * INTO v_eval FROM public.fn_v2_evaluate_promotion(
        v_cand.id, p_user_id, p_target_plan_code, p_billing_cycle, v_scope, v_action_type,
        v_has_paid_before, v_has_active_base, v_is_tier_upgrade, v_remaining_seconds, v_base_price, v_now);

      v_candidates := v_candidates || jsonb_build_object(
        'promotion_id', v_cand.id, 'code', v_cand.code, 'name', v_cand.name, 'requested', v_is_requested,
        'eligible', v_eval.eligible, 'discount_vnd', v_eval.discount_vnd, 'error_code', v_eval.error_code);

      IF v_is_requested THEN
        v_requested_seen := true;
        IF NOT v_eval.eligible THEN
          v_promo_error_code := v_eval.error_code;
          v_promo_error_msg := v_eval.error_message;
        END IF;
      END IF;

      IF v_eval.eligible AND (
           v_best_id IS NULL
           OR v_eval.discount_vnd > v_best_discount
           OR (v_eval.discount_vnd = v_best_discount AND v_is_requested AND NOT v_best_requested)) THEN
        v_best_id := v_cand.id;
        v_best_discount := v_eval.discount_vnd;
        v_best_final := v_eval.final_vnd;
        v_best_requested := v_is_requested;
      END IF;
    END LOOP;

    IF (v_norm_code IS NOT NULL OR p_promotion_id IS NOT NULL) AND NOT v_requested_seen THEN
      v_promo_error_code := 'PROMO_NOT_FOUND';
      v_promo_error_msg := 'Mã ưu đãi không tồn tại.';
    END IF;

    IF v_best_id IS NOT NULL THEN
      SELECT * INTO v_promo FROM public.promotions WHERE id = v_best_id;
      v_has_promo := true;
      v_promo_discount_vnd := v_best_discount;
      v_price_after_promo_vnd := v_best_final;
      IF v_requested_seen AND NOT v_best_requested AND v_promo_error_code IS NULL THEN
        v_promo_note := 'BETTER_PROMO_APPLIED';
      END IF;
    END IF;
  END IF;

  -- C. Số tiền cuối (không âm, không 0đ qua payOS, không xóa phần dư của khách)
  v_raw_net_vnd := v_price_after_promo_vnd - v_proration_credit_vnd;

  IF v_eligible AND v_action_type = 'upgrade' THEN
    IF v_raw_net_vnd <= 0 THEN
      v_eligible := false;
      v_final_amount_vnd := 0;
      v_unused_excess_credit_vnd := ABS(v_raw_net_vnd);
      v_block_code := CASE WHEN v_raw_net_vnd < 0 THEN 'CREDIT_EXCEEDS_TARGET' ELSE 'ZERO_AMOUNT_UPGRADE' END;
      IF p_billing_cycle = 'monthly' THEN
        IF COALESCE(v_price_q, 0) - v_proration_credit_vnd >= v_min_payos_vnd THEN v_suggested_cycles := v_suggested_cycles || to_jsonb('quarterly'::text); END IF;
        IF COALESCE(v_price_y, 0) - v_proration_credit_vnd >= v_min_payos_vnd THEN v_suggested_cycles := v_suggested_cycles || to_jsonb('yearly'::text); END IF;
      ELSIF p_billing_cycle = 'quarterly' THEN
        IF COALESCE(v_price_y, 0) - v_proration_credit_vnd >= v_min_payos_vnd THEN v_suggested_cycles := v_suggested_cycles || to_jsonb('yearly'::text); END IF;
      END IF;
      v_message := 'Giá trị gói hiện tại còn lại lớn hơn giá chu kỳ đã chọn. Vui lòng chọn chu kỳ dài hơn để dùng trọn giá trị đã thanh toán.';
    ELSIF v_raw_net_vnd < v_min_payos_vnd THEN
      v_eligible := false;
      v_final_amount_vnd := v_raw_net_vnd;
      v_block_code := 'BELOW_PAYOS_MIN';
      IF p_billing_cycle = 'monthly' THEN v_suggested_cycles := '["quarterly", "yearly"]'::jsonb;
      ELSIF p_billing_cycle = 'quarterly' THEN v_suggested_cycles := '["yearly"]'::jsonb; END IF;
      v_message := 'Số tiền sau khấu trừ nhỏ hơn mức tối thiểu 2.000đ của cổng thanh toán. Vui lòng chọn chu kỳ dài hơn.';
    ELSE
      v_final_amount_vnd := v_raw_net_vnd;
    END IF;
  ELSE
    v_final_amount_vnd := GREATEST(0, v_raw_net_vnd);
  END IF;

  IF v_eligible AND v_action_type IN ('upgrade', 'renewal') THEN
    SELECT EXISTS(
      SELECT 1 FROM public.payment_orders
      WHERE user_id = p_user_id AND status = 'pending' AND expires_at > v_now
        AND ((v_action_type = 'upgrade' AND transaction_type IN ('upgrade', 'renewal'))
             OR (v_action_type = 'renewal' AND transaction_type = 'upgrade'))
    ) INTO v_has_pending_conflict;
  END IF;

  SELECT * INTO v_perm FROM public.fn_v2_check_checkout_permission_v2(
    p_user_id, v_target_plan.code, v_scope, p_billing_cycle, v_final_amount_vnd, v_now
  );

  RETURN jsonb_build_object(
    'ok', true,
    'eligible', v_eligible,
    'action_type', v_action_type,
    'block_code', v_block_code,
    'message', v_message,
    'suggested_billing_cycles', v_suggested_cycles,
    'has_pending_conflict', v_has_pending_conflict,
    'subscription_scope', v_scope,
    'seat_limit', v_seat_limit,
    'group_id', CASE WHEN v_scope = 'group' AND v_has_owned_group THEN v_owned_group.id ELSE NULL END,
    'pricing_version', v_pricing_version,
    'current_plan_code', CASE WHEN v_has_active_base THEN v_curr_plan.code ELSE 'free' END,
    'current_plan_name', CASE WHEN v_has_active_base THEN v_curr_plan.name ELSE 'EduFlow FREE' END,
    'current_subscription_scope', CASE WHEN v_has_active_base THEN v_curr_scope ELSE NULL END,
    'current_subscription_id', CASE WHEN v_has_active_base THEN v_curr_sub.id ELSE NULL END,
    'current_subscription_source', CASE WHEN v_has_active_base THEN v_curr_sub.source ELSE 'default_free' END,
    'current_subscription_version', CASE WHEN v_has_active_base THEN COALESCE(v_curr_sub.version, 1) ELSE NULL END,
    'current_expires_at', CASE WHEN v_has_active_base THEN v_curr_sub.expires_at ELSE NULL END,
    'remaining_seconds', round(v_remaining_seconds, 2)
  ) || jsonb_build_object(
    'has_active_override', v_has_active_override,
    'override_plan_code', CASE WHEN v_has_active_override THEN v_ov_plan.code ELSE NULL END,
    'override_expires_at', CASE WHEN v_has_active_override THEN v_ov.expires_at ELSE NULL END,
    'target_plan_code', v_target_plan.code,
    'target_plan_name', CASE WHEN v_scope = 'group' THEN v_gcfg.name ELSE v_target_plan.name END,
    'billing_cycle', p_billing_cycle,
    'duration_months', v_months,
    'base_price_vnd', v_base_price,
    'promo_applied', v_has_promo,
    'promotion_id', CASE WHEN v_has_promo THEN v_promo.id ELSE NULL END,
    'promotion_name', CASE WHEN v_has_promo THEN v_promo.name ELSE NULL END,
    'promotion_code', CASE WHEN v_has_promo THEN v_promo.code ELSE NULL END,
    'promo_discount_vnd', v_promo_discount_vnd,
    'promo_error_code', v_promo_error_code,
    'promo_error_message', v_promo_error_msg,
    'price_after_promo_vnd', v_price_after_promo_vnd,
    'proration_credit_vnd', v_proration_credit_vnd,
    'unused_excess_credit_vnd', v_unused_excess_credit_vnd,
    'raw_net_vnd', v_raw_net_vnd,
    'final_amount_vnd', v_final_amount_vnd
  ) || jsonb_build_object(
    'projected_started_at', v_projected_start,
    'projected_expires_at', v_projected_end,
    'quoted_at', v_now,
    'quote_valid_until', v_quote_valid_until,
    'promotion_candidates', v_candidates,
    'promo_note', v_promo_note,
    'promo_note_message', CASE WHEN v_promo_note = 'BETTER_PROMO_APPLIED' THEN 'Hệ thống đã áp dụng ưu đãi có lợi hơn cho bạn.' ELSE NULL END,
    'quote_id', md5(concat_ws('|', p_user_id, v_target_plan.code, v_scope, p_billing_cycle, v_final_amount_vnd,
                              v_curr_sub.id, v_curr_sub.version, v_pricing_version, date_trunc('minute', v_now))),
    'source_order_ids', v_source_order_ids,
    'segments_breakdown', v_segments_json,
    'is_purchasable', COALESCE(v_perm.is_purchasable, false),
    'order_creation_enabled', COALESCE(v_perm.order_creation_enabled, false),
    'cycle_purchasable', COALESCE(v_perm.cycle_purchasable, false),
    'purchasable_cycles', to_jsonb(CASE WHEN v_scope = 'group' THEN v_gcfg.purchasable_cycles
                                         ELSE COALESCE(v_target_plan.purchasable_cycles, ARRAY['monthly', 'quarterly', 'yearly']::text[]) END),
    'used_allowlist', COALESCE(v_perm.used_allowlist, false),
    'checkout_block_code', v_perm.block_code,
    'checkout_block_message', v_perm.block_message,
    'checkout_allowed', (v_eligible AND COALESCE(v_perm.checkout_allowed, false) AND NOT v_has_pending_conflict)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.fn_v2_compute_subscription_quote(uuid, text, text, text, text, uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_v2_compute_subscription_quote(uuid, text, text, text, text, uuid, timestamptz) TO service_role;


-- ==============================================================================
-- 13. TẠO ĐƠN: kiểm tra ngân sách dưới khóa, snapshot ưu đãi đã chọn + attribution + tỷ lệ hoa hồng
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.create_subscription_order(
  p_plan_code text,
  p_billing_cycle text,
  p_idempotency_key text,
  p_request_type text DEFAULT 'new',
  p_promotion_code text DEFAULT NULL,
  p_promotion_id uuid DEFAULT NULL,
  p_scope text DEFAULT 'personal',
  p_expected_amount_vnd integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_now timestamptz := timezone('utc'::text, now());
  v_scope text := COALESCE(NULLIF(p_scope, ''), 'personal');
  v_plan public.subscription_plans%ROWTYPE;
  v_gcfg public.subscription_group_plans%ROWTYPE;
  v_norm_promo_code text := NULLIF(upper(trim(COALESCE(p_promotion_code, ''))), '');
  v_quote jsonb;
  v_action_type text;
  v_base_amount integer;
  v_promo_discount integer := 0;
  v_price_after_promo integer;
  v_proration_credit integer := 0;
  v_final_amount integer;
  v_months integer;
  v_payload_hash text;
  v_existing public.payment_orders%ROWTYPE;
  v_recent_pending integer;
  v_order_code text;
  v_created public.payment_orders%ROWTYPE;
  v_perm record;
  v_promo public.promotions%ROWTYPE;
  v_has_promo boolean := false;
  v_total_used integer := 0;
  v_user_used integer := 0;
  v_expires_at timestamptz := v_now + interval '24 hours';
  v_promo_snapshot jsonb := '{}'::jsonb;
  v_proration_snapshot jsonb := '{}'::jsonb;
  v_source_sub_id uuid := NULL;
  v_source_sub_ver integer := NULL;
  v_source_plan_code text := NULL;
  v_source_expires_at timestamptz := NULL;
  v_seat_limit integer := 1;
  v_group_limits jsonb := '{}'::jsonb;
  v_reconcile_pending integer := 0;
  v_attr public.referral_attributions%ROWTYPE;
  v_aff public.affiliate_accounts%ROWTYPE;
  v_attr_id uuid := NULL;
  v_attr_source text := NULL;
  v_aff_user uuid := NULL;
  v_aff_rate integer := NULL;
  v_growth jsonb := public.fn_v2_growth_settings();
  v_spent bigint := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'UNAUTHENTICATED: Vui lòng đăng nhập để tạo đơn hàng.' USING ERRCODE = '42501';
  END IF;
  IF p_plan_code NOT IN ('basic', 'plus') THEN
    RAISE EXCEPTION 'INVALID_PLAN_CODE: Chỉ hỗ trợ gói BASIC hoặc PLUS.' USING ERRCODE = '22023';
  END IF;
  IF v_scope NOT IN ('personal', 'group') THEN
    RAISE EXCEPTION 'INVALID_SCOPE: Hình thức sử dụng không hợp lệ.' USING ERRCODE = '22023';
  END IF;
  IF p_billing_cycle NOT IN ('monthly', 'quarterly', 'yearly') THEN
    RAISE EXCEPTION 'INVALID_BILLING_CYCLE: Chu kỳ thanh toán không hợp lệ.' USING ERRCODE = '22023';
  END IF;
  IF p_idempotency_key IS NULL OR char_length(trim(p_idempotency_key)) < 8 THEN
    RAISE EXCEPTION 'INVALID_IDEMPOTENCY_KEY: Thiếu khóa chống tạo trùng hợp lệ.' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(v_user_id::text, 20260201));

  UPDATE public.payment_orders SET status = 'expired'
  WHERE user_id = v_user_id AND status = 'pending' AND expires_at <= v_now;

  UPDATE public.promotion_redemptions SET status = 'expired', released_at = COALESCE(released_at, v_now)
  WHERE status = 'reserved' AND reserved_until <= v_now;

  SELECT * INTO v_existing FROM public.payment_orders
  WHERE user_id = v_user_id AND idempotency_key = trim(p_idempotency_key) LIMIT 1;
  IF FOUND THEN
    IF v_existing.plan_snapshot ->> 'plan_code' IS DISTINCT FROM p_plan_code
       OR v_existing.billing_cycle IS DISTINCT FROM p_billing_cycle
       OR COALESCE(v_existing.subscription_scope, 'personal') IS DISTINCT FROM v_scope
       OR COALESCE(v_existing.promotion_code, '') IS DISTINCT FROM COALESCE(v_norm_promo_code, '') THEN
      RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT: Khóa giao dịch đã dùng cho lựa chọn khác.' USING ERRCODE = '23505';
    END IF;
    RETURN jsonb_build_object('idempotent_replay', true, 'order', to_jsonb(v_existing));
  END IF;

  -- Không tạo đơn mới khi còn giao dịch đã trả tiền đang chờ đối soát / kích hoạt
  SELECT count(*)::integer INTO v_reconcile_pending FROM public.payment_orders
  WHERE user_id = v_user_id
    AND (status = 'mismatch_review'
         OR (status = 'paid' AND activation_status IN ('pending_activation', 'activation_failed', 'review_required')));
  IF v_reconcile_pending > 0 THEN
    RAISE EXCEPTION 'RECONCILIATION_PENDING: Bạn có giao dịch đang được kiểm tra. Vui lòng chờ EduFlow xử lý trước khi tạo đơn mới.' USING ERRCODE = '55000';
  END IF;

  v_quote := public.fn_v2_compute_subscription_quote(v_user_id, p_plan_code, v_scope, p_billing_cycle, v_norm_promo_code, p_promotion_id, v_now);

  IF COALESCE((v_quote ->> 'ok')::boolean, false) = false THEN
    RAISE EXCEPTION '%: %', COALESCE(v_quote ->> 'block_code', 'QUOTE_ERROR'), COALESCE(v_quote ->> 'message', 'Không thể tạo đơn hàng.') USING ERRCODE = '22023';
  END IF;
  -- Mã người dùng nhập không hợp lệ -> báo lỗi rõ ràng (không âm thầm bỏ qua)
  IF (v_norm_promo_code IS NOT NULL OR p_promotion_id IS NOT NULL) AND NULLIF(v_quote ->> 'promo_error_code', '') IS NOT NULL THEN
    RAISE EXCEPTION '%: %', COALESCE(v_quote ->> 'promo_error_code', 'PROMO_INVALID'), COALESCE(v_quote ->> 'promo_error_message', 'Mã ưu đãi không hợp lệ.') USING ERRCODE = '22023';
  END IF;

  v_action_type := COALESCE(v_quote ->> 'action_type', 'new');
  IF COALESCE((v_quote ->> 'eligible')::boolean, false) = false THEN
    RAISE EXCEPTION '%: %', COALESCE(v_quote ->> 'block_code', 'CHECKOUT_BLOCKED'), COALESCE(v_quote ->> 'message', 'Không đủ điều kiện tạo đơn hàng.') USING ERRCODE = '42501';
  END IF;
  IF COALESCE((v_quote ->> 'has_pending_conflict')::boolean, false) = true THEN
    RAISE EXCEPTION 'PENDING_CONFLICTING_ORDER: Bạn đang có đơn nâng cấp hoặc gia hạn chờ thanh toán. Vui lòng hoàn tất hoặc hủy đơn cũ.' USING ERRCODE = '23505';
  END IF;

  SELECT * INTO v_plan FROM public.subscription_plans WHERE code = p_plan_code AND is_public = true LIMIT 1;
  IF v_scope = 'group' THEN
    SELECT * INTO v_gcfg FROM public.subscription_group_plans WHERE plan_id = v_plan.id;
    v_seat_limit := v_gcfg.seat_limit;
    v_group_limits := jsonb_build_object(
      'group_ai_daily_limit', v_gcfg.group_ai_daily_limit, 'group_ai_monthly_limit', v_gcfg.group_ai_monthly_limit,
      'member_ai_daily_limit', v_gcfg.member_ai_daily_limit, 'member_ai_monthly_limit', v_gcfg.member_ai_monthly_limit,
      'member_rate_limit_per_minute', v_gcfg.member_rate_limit_per_minute, 'group_rate_limit_per_minute', v_gcfg.group_rate_limit_per_minute,
      'member_max_concurrent', v_gcfg.member_max_concurrent, 'group_max_concurrent', v_gcfg.group_max_concurrent,
      'config_version', v_gcfg.config_version
    );
  END IF;

  v_months := (v_quote ->> 'duration_months')::integer;
  v_base_amount := (v_quote ->> 'base_price_vnd')::integer;
  v_promo_discount := COALESCE((v_quote ->> 'promo_discount_vnd')::integer, 0);
  v_price_after_promo := (v_quote ->> 'price_after_promo_vnd')::integer;
  v_proration_credit := COALESCE((v_quote ->> 'proration_credit_vnd')::integer, 0);
  v_final_amount := (v_quote ->> 'final_amount_vnd')::integer;

  IF v_final_amount < 2000 THEN
    RAISE EXCEPTION 'BELOW_PAYOS_MIN: Số tiền thanh toán tối thiểu qua payOS là 2.000 VND.' USING ERRCODE = '22023';
  END IF;

  IF COALESCE((v_quote ->> 'promo_applied')::boolean, false) = true THEN
    SELECT * INTO v_promo FROM public.promotions WHERE id = (v_quote ->> 'promotion_id')::uuid FOR UPDATE;
    IF FOUND THEN
      SELECT count(*)::integer INTO v_total_used FROM public.promotion_redemptions
      WHERE promotion_id = v_promo.id AND (status = 'confirmed' OR (status = 'reserved' AND reserved_until > v_now));
      SELECT count(*)::integer INTO v_user_used FROM public.promotion_redemptions
      WHERE promotion_id = v_promo.id AND user_id = v_user_id AND (status = 'confirmed' OR (status = 'reserved' AND reserved_until > v_now));

      IF v_promo.max_total_redemptions IS NOT NULL AND v_total_used >= v_promo.max_total_redemptions THEN
        IF v_norm_promo_code IS NOT NULL OR p_promotion_id IS NOT NULL THEN
          RAISE EXCEPTION 'PROMO_LIMIT_REACHED: Chương trình ưu đãi vừa hết lượt sử dụng.' USING ERRCODE = '54000';
        END IF;
      ELSIF v_user_used >= v_promo.max_per_user THEN
        IF v_norm_promo_code IS NOT NULL OR p_promotion_id IS NOT NULL THEN
          RAISE EXCEPTION 'PROMO_USER_LIMIT_REACHED: Bạn đã dùng hết lượt ưu đãi này.' USING ERRCODE = '54000';
        END IF;
      ELSE
        -- Ngân sách chương trình (kiểm tra lại dưới khóa hàng ưu đãi)
        SELECT COALESCE(sum(discount_amount_vnd), 0) INTO v_spent FROM public.promotion_redemptions
        WHERE promotion_id = v_promo.id AND (status = 'confirmed' OR (status = 'reserved' AND reserved_until > v_now));
        IF v_promo.budget_vnd IS NOT NULL AND v_spent + v_promo_discount > v_promo.budget_vnd THEN
          RAISE EXCEPTION 'PROMO_BUDGET_EXHAUSTED: Chương trình ưu đãi vừa hết ngân sách. Vui lòng xem lại báo giá.' USING ERRCODE = '54000';
        END IF;
        v_has_promo := true;
        v_promo_snapshot := jsonb_build_object(
          'promotion_id', v_promo.id, 'promotion_name', v_promo.name, 'promotion_code', v_promo.code,
          'application_mode', v_promo.application_mode, 'discount_type', v_promo.discount_type,
          'discount_value', v_promo.discount_value, 'max_discount_vnd', v_promo.max_discount_vnd,
          'original_amount_vnd', v_base_amount, 'discount_amount_vnd', v_promo_discount,
          'final_amount_vnd', v_price_after_promo, 'captured_at', v_now
        );
      END IF;
    END IF;
  END IF;

  IF NOT v_has_promo AND v_promo_discount > 0 THEN
    v_promo_discount := 0;
    v_price_after_promo := v_base_amount;
    v_final_amount := v_base_amount - v_proration_credit;
    IF v_final_amount < 2000 THEN
      RAISE EXCEPTION 'BELOW_PAYOS_MIN: Số tiền thanh toán tối thiểu qua payOS là 2.000 VND.' USING ERRCODE = '22023';
    END IF;
  END IF;

  -- Báo giá người dùng đã xem khác số tiền máy chủ vừa tính -> yêu cầu xem lại (không tự thu khác giá)
  IF p_expected_amount_vnd IS NOT NULL AND p_expected_amount_vnd <> v_final_amount THEN
    RAISE EXCEPTION 'QUOTE_CHANGED: Số tiền đã thay đổi thành % VND. Vui lòng xem lại báo giá.', v_final_amount USING ERRCODE = '40001';
  END IF;

  SELECT * INTO v_perm FROM public.fn_v2_check_checkout_permission_v2(v_user_id, v_plan.code, v_scope, p_billing_cycle, v_final_amount, v_now);
  IF NOT COALESCE(v_perm.checkout_allowed, false) THEN
    IF v_perm.block_code = 'TEST_ALLOWLIST_LIMIT_REACHED' THEN
      RAISE EXCEPTION 'TEST_ALLOWLIST_LIMIT_REACHED: %', COALESCE(v_perm.block_message, 'Đã đạt giới hạn số đơn kiểm thử.') USING ERRCODE = '54000';
    END IF;
    RAISE EXCEPTION '%: %', COALESCE(v_perm.block_code, 'PLAN_NOT_PURCHASABLE'), COALESCE(v_perm.block_message, 'Gói dịch vụ chưa mở thanh toán.') USING ERRCODE = '42501';
  END IF;

  SELECT count(*) INTO v_recent_pending FROM public.payment_orders
  WHERE user_id = v_user_id AND status = 'pending' AND created_at >= v_now - interval '60 minutes';
  IF v_recent_pending >= 5 THEN
    RAISE EXCEPTION 'RATE_LIMIT_EXCEEDED: Bạn đang có quá nhiều đơn chờ thanh toán. Vui lòng hoàn tất hoặc hủy đơn cũ.' USING ERRCODE = '54000';
  END IF;

  IF v_action_type IN ('upgrade', 'renewal') THEN
    v_source_sub_id := NULLIF(v_quote ->> 'current_subscription_id', '')::uuid;
    v_source_sub_ver := NULLIF(v_quote ->> 'current_subscription_version', '')::integer;
    v_source_plan_code := v_quote ->> 'current_plan_code';
    v_source_expires_at := NULLIF(v_quote ->> 'current_expires_at', '')::timestamptz;
  END IF;

  IF v_action_type = 'upgrade' THEN
    -- Đơn nâng cấp có thời hạn 60 phút (đủ thời gian chuyển khoản; khấu trừ được khóa bằng
    -- uq_payment_orders_one_pending_upgrade_per_user + kiểm tra version khi kích hoạt)
    v_expires_at := v_now + interval '60 minutes';
    v_proration_snapshot := jsonb_build_object(
      'source_subscription_id', v_source_sub_id,
      'source_subscription_version', v_source_sub_ver,
      'source_subscription_source', v_quote ->> 'current_subscription_source',
      'source_subscription_scope', v_quote ->> 'current_subscription_scope',
      'source_plan_code', v_source_plan_code,
      'source_expires_at', v_source_expires_at,
      'source_order_ids', COALESCE(v_quote -> 'source_order_ids', '[]'::jsonb),
      'segments_breakdown', COALESCE(v_quote -> 'segments_breakdown', '[]'::jsonb),
      'target_plan_code', v_plan.code,
      'target_scope', v_scope,
      'target_billing_cycle', p_billing_cycle,
      'base_price_vnd', v_base_amount,
      'promo_discount_vnd', v_promo_discount,
      'price_after_promo_vnd', v_price_after_promo,
      'proration_credit_vnd', v_proration_credit,
      'final_amount_vnd', v_final_amount,
      'remaining_seconds', v_quote -> 'remaining_seconds',
      'quoted_at', v_now,
      'quote_id', v_quote ->> 'quote_id',
      'quote_expires_at', v_expires_at,
      'projected_expires_at', v_quote -> 'projected_expires_at'
    );
  END IF;

  SELECT * INTO v_attr FROM public.referral_attributions WHERE referred_user_id = v_user_id AND status IN ('pending', 'qualified');
  IF FOUND THEN
    IF v_attr.source = 'referral' AND v_attr.status = 'pending' THEN
      v_attr_id := v_attr.id;
      v_attr_source := 'referral';
    ELSIF v_attr.source = 'affiliate' AND COALESCE((v_growth -> 'affiliate' ->> 'enabled')::boolean, false)
          AND (v_growth -> 'affiliate' -> 'eligible_transaction_types') ? v_action_type
          AND v_attr.created_at > v_now - make_interval(days => COALESCE((v_growth -> 'affiliate' ->> 'attribution_window_days')::integer, 180)) THEN
      SELECT * INTO v_aff FROM public.affiliate_accounts WHERE user_id = v_attr.referrer_user_id AND status = 'approved';
      IF FOUND THEN
        v_attr_id := v_attr.id;
        v_attr_source := 'affiliate';
        v_aff_user := v_aff.user_id;
        v_aff_rate := v_aff.commission_rate_bps;
      END IF;
    END IF;
  END IF;

  v_payload_hash := md5(p_plan_code || '|' || v_scope || '|' || p_billing_cycle || '|' || v_action_type || '|' ||
    COALESCE(v_norm_promo_code, '') || '|' || COALESCE(p_promotion_id::text, ''));

  v_order_code := 'EDF-' || to_char(timezone('Asia/Ho_Chi_Minh', v_now), 'YYYYMMDD') || '-' ||
    upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  INSERT INTO public.payment_orders (
    order_code, user_id, plan_id, billing_cycle, duration_months, transaction_type,
    source_subscription_id, source_subscription_version, source_plan_code, source_expires_at,
    original_amount_vnd, discount_amount_vnd, proration_credit_vnd, amount_vnd,
    currency, provider, status, expires_at, idempotency_key, request_payload_hash,
    promotion_id, promotion_code, promotion_snapshot, proration_snapshot, plan_snapshot, metadata,
    subscription_scope, group_id, seat_limit,
    attribution_id, attribution_source, affiliate_user_id, affiliate_commission_rate_bps, promotion_selection
  )
  VALUES (
    v_order_code, v_user_id, v_plan.id, p_billing_cycle, v_months, v_action_type,
    v_source_sub_id, v_source_sub_ver, v_source_plan_code, v_source_expires_at,
    v_base_amount, v_promo_discount, v_proration_credit, v_final_amount,
    'VND', 'pending_selection', 'pending', v_expires_at, trim(p_idempotency_key), v_payload_hash,
    CASE WHEN v_has_promo THEN v_promo.id ELSE NULL END,
    CASE WHEN v_has_promo THEN v_promo.code ELSE NULL END,
    v_promo_snapshot, v_proration_snapshot,
    jsonb_build_object(
      'plan_code', v_plan.code,
      'plan_name', CASE WHEN v_scope = 'group' THEN v_gcfg.name ELSE v_plan.name END,
      'subscription_scope', v_scope,
      'seat_limit', v_seat_limit,
      'billing_cycle', p_billing_cycle,
      'duration_months', v_months,
      'transaction_type', v_action_type,
      'source_plan_code', v_source_plan_code,
      'original_amount_vnd', v_base_amount,
      'discount_amount_vnd', v_promo_discount,
      'proration_credit_vnd', v_proration_credit,
      'amount_vnd', v_final_amount,
      'currency', 'VND',
      'ai_daily_limit', CASE WHEN v_scope = 'group' THEN v_gcfg.member_ai_daily_limit ELSE v_plan.ai_daily_limit END,
      'ai_monthly_limit', CASE WHEN v_scope = 'group' THEN v_gcfg.member_ai_monthly_limit ELSE v_plan.ai_monthly_limit END,
      'group_limits', v_group_limits,
      'pricing_version', v_quote ->> 'pricing_version',
      'captured_at', v_now
    ),
    jsonb_build_object(
      'request_type', CASE WHEN v_action_type = 'renewal' THEN 'renew' ELSE v_action_type END,
      'transaction_type', v_action_type,
      'test_allowlist', COALESCE(v_perm.used_allowlist, false),
      'has_promotion', v_has_promo,
      'has_proration', (v_proration_credit > 0),
      'subscription_scope', v_scope
    ),
    v_scope,
    CASE WHEN v_scope = 'group' THEN NULLIF(v_quote ->> 'group_id', '')::uuid ELSE NULL END,
    v_seat_limit,
    v_attr_id, v_attr_source, v_aff_user, v_aff_rate,
    jsonb_build_object('candidates', COALESCE(v_quote -> 'promotion_candidates', '[]'::jsonb), 'note', v_quote ->> 'promo_note',
                       'selected_promotion_id', CASE WHEN v_has_promo THEN v_promo.id ELSE NULL END)
  )
  RETURNING * INTO v_created;

  IF v_has_promo THEN
    INSERT INTO public.promotion_redemptions (promotion_id, user_id, payment_order_id, status, original_amount_vnd, discount_amount_vnd, final_amount_vnd, reserved_until)
    VALUES (v_promo.id, v_user_id, v_created.id, 'reserved', v_base_amount, v_promo_discount, v_price_after_promo, v_expires_at);
  END IF;

  RETURN jsonb_build_object('idempotent_replay', false, 'order', to_jsonb(v_created));
END;
$$;
REVOKE ALL ON FUNCTION public.create_subscription_order(text, text, text, text, text, uuid, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_subscription_order(text, text, text, text, text, uuid, text, integer) TO authenticated;


-- ==============================================================================
-- 14. GIỮ CHỖ QUOTA AI: bản Migration 17 + giới hạn riêng cho PLUS dùng thử (rate, đồng thời, theo công cụ)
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
  v_existing_plan public.subscription_plans%ROWTYPE;
  v_ctx jsonb;
  v_source text;
  v_tier integer;
  v_plan_code text;
  v_plan_id uuid;
  v_has_feature boolean := false;
  v_daily_used integer := 0;
  v_monthly_used integer := 0;
  v_daily_limit integer := 0;
  v_monthly_limit integer := 0;
  v_inserted_id uuid;
  v_final_meta jsonb;

  v_group jsonb;
  v_group_id uuid;
  v_limits jsonb;
  v_g_daily_used integer := 0;
  v_g_monthly_used integer := 0;
  v_recent integer := 0;
  v_running integer := 0;
  v_feature_cap integer;
  v_feature_used integer := 0;

  v_trial public.trial_grants%ROWTYPE;
  v_cfg public.trial_program_config%ROWTYPE;
  v_trial_used integer := 0;
  v_global_trial_units_today integer := 0;
  v_global_trial_units_month integer := 0;

  v_rl jsonb;
BEGIN
  IF p_user_id IS NULL OR p_request_id IS NULL OR p_units IS NULL OR p_units < 1 OR p_units > 20 THEN
    RAISE EXCEPTION 'INVALID_INPUT: Thiếu p_user_id, p_request_id hoặc p_units không hợp lệ.' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 20260301));

  -- 1. Idempotency theo (user_id, request_id): retry KHÔNG trừ quota lần 2
  SELECT * INTO v_existing FROM public.ai_usage au WHERE au.user_id = p_user_id AND au.request_id = p_request_id LIMIT 1;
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

  -- 2. Quyền lợi tập trung (cá nhân / nhóm / override / trial) + nguồn quota duy nhất
  v_ctx := public.fn_v2_entitlement_core(p_user_id, v_now);
  v_source := v_ctx ->> 'quota_source';
  v_tier := (v_ctx ->> 'effective_tier_level')::integer;
  v_plan_code := v_ctx ->> 'effective_plan_code';
  v_plan_id := (v_ctx ->> 'effective_plan_id')::uuid;
  v_daily_limit := COALESCE((v_ctx ->> 'effective_ai_daily_limit')::integer, 0);
  v_monthly_limit := COALESCE((v_ctx ->> 'effective_ai_monthly_limit')::integer, 0);

  -- 3. Quyền feature theo cấp hiệu lực (kế thừa lũy tiến như cũ)
  SELECT EXISTS (
    SELECT 1
    FROM public.plan_features pf
    JOIN public.subscription_plans sp ON sp.id = pf.plan_id
    WHERE sp.tier_level <= v_tier
      AND pf.feature_code = p_feature_code
      AND pf.enabled = true
      AND NOT EXISTS (
        SELECT 1 FROM public.plan_features pf_deny
        JOIN public.subscription_plans sp_deny ON sp_deny.id = pf_deny.plan_id
        WHERE sp_deny.tier_level <= v_tier AND sp_deny.tier_level > sp.tier_level
          AND pf_deny.feature_code = pf.feature_code AND pf_deny.enabled = false
      )
  ) INTO v_has_feature;

  IF NOT v_has_feature THEN
    RETURN QUERY SELECT false, 'FEATURE_NOT_IN_PLAN'::text, NULL::uuid, v_plan_code, 0, v_daily_limit, 0, v_monthly_limit;
    RETURN;
  END IF;

  -- 4. NHÁNH TRIAL (giữ nguyên hành vi Migration 15)
  IF v_source = 'trial' THEN
    SELECT * INTO v_trial FROM public.trial_grants WHERE id = (v_ctx ->> 'trial_grant_id')::uuid;
    PERFORM pg_advisory_xact_lock(hashtextextended('eduflow_trial_global_budget', 20261130));
    SELECT * INTO v_cfg FROM public.trial_program_config WHERE id = 'default';

    IF COALESCE(v_cfg.emergency_stop, false) THEN
      RETURN QUERY SELECT false, 'TRIAL_BUDGET_PAUSED'::text, NULL::uuid, v_plan_code, 0, v_trial.ai_quota_limit, 0, v_trial.ai_quota_limit;
      RETURN;
    END IF;

    -- Migration 18: rate limit, tác vụ đồng thời và hạn mức theo công cụ dành riêng cho trial
    SELECT count(*)::integer INTO v_recent FROM public.ai_usage au
    WHERE au.user_id = p_user_id AND au.created_at > v_now - interval '60 seconds';
    IF v_recent >= COALESCE(v_cfg.rate_limit_per_minute, 3) THEN
      RETURN QUERY SELECT false, 'RATE_LIMITED'::text, NULL::uuid, v_plan_code, 0, v_trial.ai_quota_limit, 0, v_trial.ai_quota_limit;
      RETURN;
    END IF;
    SELECT count(*)::integer INTO v_running FROM public.ai_usage au
    WHERE au.user_id = p_user_id AND au.usage_status = 'reserved' AND au.created_at > v_now - interval '10 minutes';
    IF v_running >= COALESCE(v_cfg.max_concurrent, 1) THEN
      RETURN QUERY SELECT false, 'TOO_MANY_CONCURRENT'::text, NULL::uuid, v_plan_code, 0, v_trial.ai_quota_limit, 0, v_trial.ai_quota_limit;
      RETURN;
    END IF;
    v_feature_cap := NULLIF(COALESCE(v_cfg.feature_caps, '{}'::jsonb) ->> p_feature_code, '')::integer;
    IF v_feature_cap IS NOT NULL THEN
      SELECT COALESCE(SUM(au.units_consumed), 0)::integer INTO v_feature_used FROM public.ai_usage au
      WHERE au.user_id = p_user_id AND au.feature_code = p_feature_code AND au.usage_status IN ('reserved', 'succeeded')
        AND ((au.metadata ->> 'trial_grant_id') = v_trial.id::text
             OR (au.created_at >= v_trial.starts_at AND au.created_at <= v_trial.expires_at));
      IF (v_feature_used + p_units) > v_feature_cap THEN
        RETURN QUERY SELECT false, 'FEATURE_QUOTA_EXCEEDED'::text, NULL::uuid, v_plan_code, v_feature_used, v_feature_cap, v_feature_used, v_feature_cap;
        RETURN;
      END IF;
    END IF;

    SELECT COALESCE(SUM(au.units_consumed), 0)::integer INTO v_trial_used
    FROM public.ai_usage au
    WHERE au.user_id = p_user_id
      AND au.usage_status IN ('reserved', 'succeeded')
      AND ((au.metadata ->> 'trial_grant_id') = v_trial.id::text
           OR (au.created_at >= v_trial.starts_at AND au.created_at <= v_trial.expires_at));

    IF (v_trial_used + p_units) > v_trial.ai_quota_limit THEN
      RETURN QUERY SELECT false, 'TRIAL_QUOTA_EXCEEDED'::text, NULL::uuid, v_plan_code, v_trial_used, v_trial.ai_quota_limit, v_trial_used, v_trial.ai_quota_limit;
      RETURN;
    END IF;

    SELECT COALESCE(SUM(au.units_consumed), 0)::integer INTO v_global_trial_units_today
    FROM public.ai_usage au
    WHERE au.usage_date = v_today AND au.usage_status IN ('reserved', 'succeeded')
      AND (au.metadata ->> 'entitlement_source') = 'plus_trial';

    SELECT COALESCE(SUM(au.units_consumed), 0)::integer INTO v_global_trial_units_month
    FROM public.ai_usage au
    WHERE au.usage_month = v_month AND au.usage_status IN ('reserved', 'succeeded')
      AND (au.metadata ->> 'entitlement_source') = 'plus_trial';

    IF (v_global_trial_units_today + p_units) > COALESCE(v_cfg.max_trial_ai_units_per_day, 400)
       OR ((v_global_trial_units_today + p_units) * COALESCE(v_cfg.estimated_cost_per_ai_unit_vnd, 350)) > COALESCE(v_cfg.daily_ai_budget_vnd, 200000)
       OR ((v_global_trial_units_month + p_units) * COALESCE(v_cfg.estimated_cost_per_ai_unit_vnd, 350)) > COALESCE(v_cfg.monthly_ai_budget_vnd, 3000000)
    THEN
      RETURN QUERY SELECT false, 'TRIAL_GLOBAL_BUDGET_EXCEEDED'::text, NULL::uuid, v_plan_code, v_trial_used, v_trial.ai_quota_limit, v_trial_used, v_trial.ai_quota_limit;
      RETURN;
    END IF;

    v_final_meta := COALESCE(p_metadata, '{}'::jsonb) || jsonb_build_object(
      'entitlement_source', 'plus_trial', 'trial_grant_id', v_trial.id,
      'base_plan_code', 'free', 'effective_plan_code', v_plan_code
    );

    INSERT INTO public.ai_usage (user_id, plan_id, feature_code, request_id, usage_status, units_consumed, usage_date, usage_month, metadata, quota_source)
    VALUES (p_user_id, v_plan_id, p_feature_code, p_request_id, 'reserved', p_units, v_today, v_month, v_final_meta, 'trial')
    RETURNING id INTO v_inserted_id;

    RETURN QUERY SELECT true, 'RESERVED'::text, v_inserted_id, v_plan_code,
      (v_trial_used + p_units), v_trial.ai_quota_limit, (v_trial_used + p_units), v_trial.ai_quota_limit;
    RETURN;
  END IF;

  -- 5. Lượt đã dùng của CHÍNH người dùng (mọi nguồn) -> không reset khi đổi nguồn
  SELECT COALESCE(SUM(au.units_consumed), 0)::integer INTO v_daily_used
  FROM public.ai_usage au
  WHERE au.user_id = p_user_id AND au.usage_date = v_today AND au.usage_status IN ('reserved', 'succeeded');

  SELECT COALESCE(SUM(au.units_consumed), 0)::integer INTO v_monthly_used
  FROM public.ai_usage au
  WHERE au.user_id = p_user_id AND au.usage_month = v_month AND au.usage_status IN ('reserved', 'succeeded');

  -- 6. NHÁNH NHÓM
  IF v_source = 'group' THEN
    v_group := v_ctx -> 'group';
    v_group_id := (v_group ->> 'group_id')::uuid;
    v_limits := v_group -> 'limits';

    -- Khóa tuần tự theo nhóm: N request đồng thời của cả nhóm được xét lần lượt
    PERFORM pg_advisory_xact_lock(hashtextextended('eduflow_group_quota:' || v_group_id::text, 20261214));

    -- 6a. Rate limit (đếm mọi lượt tạo trong 60 giây, kể cả lượt lỗi -> chống spam)
    SELECT count(*)::integer INTO v_recent FROM public.ai_usage au
    WHERE au.user_id = p_user_id AND au.created_at > v_now - interval '60 seconds';
    IF v_recent >= COALESCE((v_limits ->> 'member_rate_limit_per_minute')::integer, 4) THEN
      RETURN QUERY SELECT false, 'RATE_LIMITED'::text, NULL::uuid, v_plan_code, v_daily_used, v_daily_limit, v_monthly_used, v_monthly_limit;
      RETURN;
    END IF;

    SELECT count(*)::integer INTO v_recent FROM public.ai_usage au
    WHERE au.group_id = v_group_id AND au.created_at > v_now - interval '60 seconds';
    IF v_recent >= COALESCE((v_limits ->> 'group_rate_limit_per_minute')::integer, 8) THEN
      RETURN QUERY SELECT false, 'GROUP_RATE_LIMITED'::text, NULL::uuid, v_plan_code, v_daily_used, v_daily_limit, v_monthly_used, v_monthly_limit;
      RETURN;
    END IF;

    -- 6b. Số tác vụ AI đang chạy (reserved chưa quá hạn treo 10 phút)
    SELECT count(*)::integer INTO v_running FROM public.ai_usage au
    WHERE au.user_id = p_user_id AND au.usage_status = 'reserved' AND au.created_at > v_now - interval '10 minutes';
    IF v_running >= COALESCE((v_limits ->> 'member_max_concurrent')::integer, 2) THEN
      RETURN QUERY SELECT false, 'TOO_MANY_CONCURRENT'::text, NULL::uuid, v_plan_code, v_daily_used, v_daily_limit, v_monthly_used, v_monthly_limit;
      RETURN;
    END IF;

    SELECT count(*)::integer INTO v_running FROM public.ai_usage au
    WHERE au.group_id = v_group_id AND au.usage_status = 'reserved' AND au.created_at > v_now - interval '10 minutes';
    IF v_running >= COALESCE((v_limits ->> 'group_max_concurrent')::integer, 3) THEN
      RETURN QUERY SELECT false, 'GROUP_TOO_MANY_CONCURRENT'::text, NULL::uuid, v_plan_code, v_daily_used, v_daily_limit, v_monthly_used, v_monthly_limit;
      RETURN;
    END IF;

    -- 6c. Quota từng thành viên
    IF (v_daily_used + p_units) > v_daily_limit THEN
      RETURN QUERY SELECT false, 'DAILY_QUOTA_EXCEEDED'::text, NULL::uuid, v_plan_code, v_daily_used, v_daily_limit, v_monthly_used, v_monthly_limit;
      RETURN;
    END IF;
    IF (v_monthly_used + p_units) > v_monthly_limit THEN
      RETURN QUERY SELECT false, 'MONTHLY_QUOTA_EXCEEDED'::text, NULL::uuid, v_plan_code, v_daily_used, v_daily_limit, v_monthly_used, v_monthly_limit;
      RETURN;
    END IF;

    -- 6d. Quota tổng nhóm
    SELECT COALESCE(SUM(au.units_consumed), 0)::integer INTO v_g_daily_used FROM public.ai_usage au
    WHERE au.group_id = v_group_id AND au.usage_date = v_today AND au.usage_status IN ('reserved', 'succeeded');
    SELECT COALESCE(SUM(au.units_consumed), 0)::integer INTO v_g_monthly_used FROM public.ai_usage au
    WHERE au.group_id = v_group_id AND au.usage_month = v_month AND au.usage_status IN ('reserved', 'succeeded');

    IF (v_g_daily_used + p_units) > COALESCE((v_limits ->> 'group_ai_daily_limit')::integer, 0) THEN
      RETURN QUERY SELECT false, 'GROUP_DAILY_QUOTA_EXCEEDED'::text, NULL::uuid, v_plan_code,
        v_g_daily_used, COALESCE((v_limits ->> 'group_ai_daily_limit')::integer, 0), v_g_monthly_used, COALESCE((v_limits ->> 'group_ai_monthly_limit')::integer, 0);
      RETURN;
    END IF;
    IF (v_g_monthly_used + p_units) > COALESCE((v_limits ->> 'group_ai_monthly_limit')::integer, 0) THEN
      RETURN QUERY SELECT false, 'GROUP_MONTHLY_QUOTA_EXCEEDED'::text, NULL::uuid, v_plan_code,
        v_g_daily_used, COALESCE((v_limits ->> 'group_ai_daily_limit')::integer, 0), v_g_monthly_used, COALESCE((v_limits ->> 'group_ai_monthly_limit')::integer, 0);
      RETURN;
    END IF;

    -- 6e. Giới hạn theo công cụ (nếu Admin cấu hình)
    v_feature_cap := NULLIF(v_limits -> 'feature_monthly_caps' ->> p_feature_code, '')::integer;
    IF v_feature_cap IS NOT NULL THEN
      SELECT COALESCE(SUM(au.units_consumed), 0)::integer INTO v_feature_used FROM public.ai_usage au
      WHERE au.group_id = v_group_id AND au.usage_month = v_month AND au.feature_code = p_feature_code
        AND au.usage_status IN ('reserved', 'succeeded');
      IF (v_feature_used + p_units) > v_feature_cap THEN
        RETURN QUERY SELECT false, 'FEATURE_QUOTA_EXCEEDED'::text, NULL::uuid, v_plan_code, v_feature_used, v_feature_cap, v_feature_used, v_feature_cap;
        RETURN;
      END IF;
    END IF;

    v_final_meta := COALESCE(p_metadata, '{}'::jsonb) || jsonb_build_object(
      'entitlement_source', 'group_subscription',
      'group_id', v_group_id,
      'group_role', v_ctx ->> 'group_role',
      'base_plan_code', v_ctx ->> 'base_plan_code',
      'effective_plan_code', v_plan_code
    );

    INSERT INTO public.ai_usage (user_id, plan_id, feature_code, request_id, usage_status, units_consumed, usage_date, usage_month, metadata, quota_source, group_id)
    VALUES (p_user_id, v_plan_id, p_feature_code, p_request_id, 'reserved', p_units, v_today, v_month, v_final_meta, 'group', v_group_id)
    RETURNING id INTO v_inserted_id;

    RETURN QUERY SELECT true, 'RESERVED'::text, v_inserted_id, v_plan_code,
      (v_daily_used + p_units), v_daily_limit, (v_monthly_used + p_units), v_monthly_limit;
    RETURN;
  END IF;

  -- 7. NHÁNH CÁ NHÂN / OVERRIDE (giữ nguyên quota 8/40, 25/180). Rate limit cá nhân TẮT mặc định.
  SELECT value INTO v_rl FROM public.system_settings WHERE key = 'ai_personal_rate_limits';
  IF COALESCE((v_rl ->> 'enabled')::boolean, false) THEN
    SELECT count(*)::integer INTO v_recent FROM public.ai_usage au
    WHERE au.user_id = p_user_id AND au.created_at > v_now - interval '60 seconds';
    IF v_recent >= GREATEST(1, COALESCE((v_rl ->> 'per_minute')::integer, 6)) THEN
      RETURN QUERY SELECT false, 'RATE_LIMITED'::text, NULL::uuid, v_plan_code, v_daily_used, v_daily_limit, v_monthly_used, v_monthly_limit;
      RETURN;
    END IF;
    SELECT count(*)::integer INTO v_running FROM public.ai_usage au
    WHERE au.user_id = p_user_id AND au.usage_status = 'reserved' AND au.created_at > v_now - interval '10 minutes';
    IF v_running >= GREATEST(1, COALESCE((v_rl ->> 'max_concurrent')::integer, 2)) THEN
      RETURN QUERY SELECT false, 'TOO_MANY_CONCURRENT'::text, NULL::uuid, v_plan_code, v_daily_used, v_daily_limit, v_monthly_used, v_monthly_limit;
      RETURN;
    END IF;
  END IF;

  IF (v_daily_used + p_units) > v_daily_limit THEN
    RETURN QUERY SELECT false, 'DAILY_QUOTA_EXCEEDED'::text, NULL::uuid, v_plan_code, v_daily_used, v_daily_limit, v_monthly_used, v_monthly_limit;
    RETURN;
  END IF;
  IF (v_monthly_used + p_units) > v_monthly_limit THEN
    RETURN QUERY SELECT false, 'MONTHLY_QUOTA_EXCEEDED'::text, NULL::uuid, v_plan_code, v_daily_used, v_daily_limit, v_monthly_used, v_monthly_limit;
    RETURN;
  END IF;

  v_final_meta := COALESCE(p_metadata, '{}'::jsonb) || jsonb_build_object(
    'entitlement_source', CASE WHEN v_source = 'override' THEN 'admin_override' ELSE 'paid_subscription' END,
    'base_plan_code', v_ctx ->> 'base_plan_code',
    'effective_plan_code', v_plan_code
  );
  IF v_source = 'override' THEN
    v_final_meta := v_final_meta || jsonb_build_object('entitlement_override_id', v_ctx ->> 'override_id');
  END IF;

  INSERT INTO public.ai_usage (user_id, plan_id, feature_code, request_id, usage_status, units_consumed, usage_date, usage_month, metadata, quota_source)
  VALUES (p_user_id, v_plan_id, p_feature_code, p_request_id, 'reserved', p_units, v_today, v_month, v_final_meta,
          CASE WHEN v_source IN ('personal', 'override', 'free') THEN v_source ELSE 'personal' END)
  RETURNING id INTO v_inserted_id;

  RETURN QUERY SELECT true, 'RESERVED'::text, v_inserted_id, v_plan_code,
    (v_daily_used + p_units), v_daily_limit, (v_monthly_used + p_units), v_monthly_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_reserve_ai_quota(uuid, text, uuid, integer, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_reserve_ai_quota(uuid, text, uuid, integer, jsonb) TO service_role;


-- ==============================================================================
-- 15. REFERRAL – mã giới thiệu & ghi nhận (1 nguồn / người, chống tự giới thiệu & vòng lặp)
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.fn_v2_ensure_referral_code(p_user_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_code text;
  i integer := 0;
BEGIN
  SELECT code INTO v_code FROM public.referral_codes WHERE user_id = p_user_id;
  IF FOUND THEN RETURN v_code; END IF;
  LOOP
    i := i + 1;
    v_code := 'EDU-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
    BEGIN
      INSERT INTO public.referral_codes (user_id, code) VALUES (p_user_id, v_code);
      RETURN v_code;
    EXCEPTION WHEN unique_violation THEN
      SELECT code INTO v_code FROM public.referral_codes WHERE user_id = p_user_id;
      IF FOUND THEN RETURN v_code; END IF;
      IF i > 10 THEN RAISE; END IF;
    END;
  END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION public.fn_v2_ensure_referral_code(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_v2_ensure_referral_code(uuid) TO service_role;

-- Người dùng mới gọi sau khi đăng nhập (mã lấy từ liên kết ?ref= lưu tạm ở trình duyệt).
CREATE OR REPLACE FUNCTION public.claim_referral_code(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_now timestamptz := timezone('utc'::text, now());
  v_code text := upper(btrim(COALESCE(p_code, '')));
  v_owner uuid;
  v_settings jsonb := public.fn_v2_growth_settings();
  v_is_aff boolean := false;
  v_source text;
  v_created timestamptz;
  v_window integer;
  v_recent integer;
  v_id uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000'; END IF;
  IF v_code !~ '^EDU-[A-Z0-9]{6}$' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'REFERRAL_CODE_INVALID');
  END IF;

  SELECT user_id INTO v_owner FROM public.referral_codes WHERE code = v_code;
  IF v_owner IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'REFERRAL_CODE_INVALID'); END IF;
  IF v_owner = v_uid THEN RETURN jsonb_build_object('ok', false, 'code', 'SELF_REFERRAL'); END IF;

  v_is_aff := COALESCE((v_settings -> 'affiliate' ->> 'enabled')::boolean, false)
              AND EXISTS (SELECT 1 FROM public.affiliate_accounts WHERE user_id = v_owner AND status = 'approved');
  IF v_is_aff THEN
    v_source := 'affiliate';
  ELSIF COALESCE((v_settings -> 'referral' ->> 'enabled')::boolean, false) THEN
    v_source := 'referral';
  ELSE
    RETURN jsonb_build_object('ok', false, 'code', 'PROGRAM_DISABLED');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('referral:' || v_uid::text, 20261215));

  IF EXISTS (SELECT 1 FROM public.referral_attributions WHERE referred_user_id = v_uid) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ALREADY_ATTRIBUTED');
  END IF;
  IF EXISTS (SELECT 1 FROM public.payment_orders WHERE user_id = v_uid AND status = 'paid') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ALREADY_CUSTOMER');
  END IF;
  SELECT created_at INTO v_created FROM auth.users WHERE id = v_uid;
  v_window := COALESCE((v_settings -> 'referral' ->> 'attribution_window_days')::integer, 30);
  IF v_created IS NULL OR v_created < v_now - make_interval(days => v_window) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'REFERRAL_WINDOW_EXPIRED');
  END IF;
  IF EXISTS (SELECT 1 FROM public.referral_attributions WHERE referred_user_id = v_owner AND referrer_user_id = v_uid) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'REFERRAL_LOOP');
  END IF;

  INSERT INTO public.referral_attributions (referred_user_id, referrer_user_id, source, code, status)
  VALUES (v_uid, v_owner, v_source, v_code, 'pending')
  RETURNING id INTO v_id;

  PERFORM public.fn_v2_log_growth_event('referral_attributed', v_uid, NULL, v_id, 'info',
    jsonb_build_object('referrer_user_id', v_owner, 'source', v_source));

  -- Dấu hiệu bất thường: quá nhiều đăng ký qua 1 mã trong 24 giờ (chỉ ghi nhận, không tự khóa)
  SELECT count(*)::integer INTO v_recent FROM public.referral_attributions
  WHERE referrer_user_id = v_owner AND created_at > v_now - interval '24 hours';
  IF v_recent > 10 THEN
    PERFORM public.fn_v2_log_growth_event('referral_burst', v_owner, NULL, v_id, 'warning', jsonb_build_object('count_24h', v_recent));
  END IF;

  RETURN jsonb_build_object('ok', true, 'source', v_source);
END;
$$;
REVOKE ALL ON FUNCTION public.claim_referral_code(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_referral_code(text) TO authenticated;

-- ==============================================================================
-- 16. PHẦN THƯỞNG: áp dụng ngày thưởng giới thiệu (cộng vào gói CÁ NHÂN trả phí đang hiệu lực)
--     Không cộng cho cả nhóm; không tạo phân đoạn thanh toán -> không phát sinh giá trị khấu trừ.
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.fn_v2_apply_referral_rewards(p_user_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := timezone('utc'::text, now());
  v_sub public.user_subscriptions%ROWTYPE;
  r public.reward_ledger%ROWTYPE;
  v_applied integer := 0;
BEGIN
  SELECT * INTO v_sub FROM public.user_subscriptions
  WHERE user_id = p_user_id AND status = 'active' AND source = 'payment'
    AND COALESCE(subscription_scope, 'personal') = 'personal'
    AND expires_at IS NOT NULL AND expires_at > v_now
  FOR UPDATE LIMIT 1;
  IF NOT FOUND THEN RETURN 0; END IF;

  FOR r IN
    SELECT * FROM public.reward_ledger
    WHERE user_id = p_user_id AND reward_type = 'referral_days' AND status = 'pending'
      AND (claim_deadline IS NULL OR claim_deadline > v_now)
    ORDER BY created_at
    FOR UPDATE
  LOOP
    UPDATE public.user_subscriptions SET expires_at = expires_at + make_interval(days => r.days)
    WHERE id = v_sub.id RETURNING * INTO v_sub;
    UPDATE public.reward_ledger
    SET status = 'granted', grant_method = 'extend_subscription', subscription_id = v_sub.id, granted_at = v_now
    WHERE id = r.id;
    INSERT INTO public.subscription_audit_log (user_id, subscription_id, previous_plan_id, new_plan_id, action, actor_type, reason, metadata)
    VALUES (p_user_id, v_sub.id, v_sub.plan_id, v_sub.plan_id, 'admin_adjust', 'system',
            format('Thưởng giới thiệu +%s ngày', r.days),
            jsonb_build_object('reward_id', r.id, 'new_expires_at', v_sub.expires_at, 'bonus_days', r.days));
    v_applied := v_applied + 1;
  END LOOP;
  RETURN v_applied;
END;
$$;
REVOKE ALL ON FUNCTION public.fn_v2_apply_referral_rewards(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_v2_apply_referral_rewards(uuid) TO service_role;

-- ==============================================================================
-- 17. XỬ LÝ SAU KÍCH HOẠT (trigger trên subscription_order_activations – chạy ĐÚNG 1 lần / đơn)
--     Lỗi trong phần tăng trưởng KHÔNG làm hỏng kích hoạt gói (bắt lỗi + ghi growth_events).
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.fn_v2_growth_process_activation(p_order_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := timezone('utc'::text, now());
  o public.payment_orders%ROWTYPE;
  a public.referral_attributions%ROWTYPE;
  v_settings jsonb := public.fn_v2_growth_settings();
  v_days integer;
  v_cap integer;
  v_used integer;
  v_confirmed timestamptz;
  v_reward_id uuid;
  v_hold integer;
BEGIN
  SELECT * INTO o FROM public.payment_orders WHERE id = p_order_id;
  IF NOT FOUND OR o.status <> 'paid' OR COALESCE(o.paid_amount_vnd, 0) <= 0 OR o.refund_status = 'refunded' THEN
    RETURN;
  END IF;

  IF o.attribution_id IS NOT NULL THEN
    SELECT * INTO a FROM public.referral_attributions WHERE id = o.attribution_id FOR UPDATE;
  END IF;

  -- (a) Giới thiệu đồng nghiệp: lần mua đầu hợp lệ -> 1 phần thưởng ngày cho người giới thiệu
  IF o.attribution_source = 'referral' AND a.id IS NOT NULL AND a.status = 'pending' AND a.referred_user_id = o.user_id THEN
    SELECT email_confirmed_at INTO v_confirmed FROM auth.users WHERE id = o.user_id;
    IF v_confirmed IS NULL THEN
      PERFORM public.fn_v2_log_growth_event('referral_unverified_email', o.user_id, o.id, a.id, 'warning', '{}'::jsonb);
    ELSE
      UPDATE public.referral_attributions SET status = 'qualified', first_order_id = o.id, qualified_at = v_now WHERE id = a.id;
      v_days := COALESCE((v_settings -> 'referral' ->> 'referrer_reward_days')::integer, 7);
      v_cap := COALESCE((v_settings -> 'referral' ->> 'max_reward_days_per_90_days')::integer, 28);
      SELECT COALESCE(sum(days), 0)::integer INTO v_used FROM public.reward_ledger
      WHERE user_id = a.referrer_user_id AND reward_type = 'referral_days' AND status IN ('pending', 'granted')
        AND created_at > v_now - interval '90 days';
      IF v_used + v_days > v_cap THEN
        PERFORM public.fn_v2_log_growth_event('referral_reward_capped', a.referrer_user_id, o.id, a.id, 'warning',
          jsonb_build_object('used_days_90', v_used, 'cap', v_cap));
      ELSE
        INSERT INTO public.reward_ledger (user_id, reward_type, days, status, source_type, source_id, claim_deadline, note)
        VALUES (a.referrer_user_id, 'referral_days', v_days, 'pending', 'referral_attribution', a.id,
                v_now + make_interval(days => COALESCE((v_settings -> 'referral' ->> 'pending_reward_valid_days')::integer, 180)),
                'Giới thiệu thành công')
        ON CONFLICT (source_type, source_id, reward_type) DO NOTHING
        RETURNING id INTO v_reward_id;
        IF v_reward_id IS NOT NULL THEN
          PERFORM public.fn_v2_log_growth_event('referral_reward_created', a.referrer_user_id, o.id, v_reward_id, 'info',
            jsonb_build_object('days', v_days));
          PERFORM public.fn_v2_apply_referral_rewards(a.referrer_user_id);
        END IF;
      END IF;
    END IF;
  END IF;

  -- (b) Cộng tác viên: hoa hồng trên TIỀN THỰC THU, tỷ lệ chốt trên đơn, 1 hoa hồng / đơn
  IF o.attribution_source = 'affiliate' AND o.affiliate_user_id IS NOT NULL AND o.affiliate_commission_rate_bps IS NOT NULL THEN
    v_hold := COALESCE((v_settings -> 'affiliate' ->> 'hold_days')::integer, 7);
    INSERT INTO public.affiliate_commissions (affiliate_user_id, order_id, attribution_id, base_amount_vnd, rate_bps, commission_vnd, status, hold_until)
    VALUES (o.affiliate_user_id, o.id, o.attribution_id, o.paid_amount_vnd, o.affiliate_commission_rate_bps,
            floor(o.paid_amount_vnd::numeric * o.affiliate_commission_rate_bps / 10000)::integer, 'pending',
            v_now + make_interval(days => v_hold))
    ON CONFLICT (order_id) DO NOTHING;
    IF a.id IS NOT NULL AND a.status = 'pending' THEN
      UPDATE public.referral_attributions SET status = 'qualified', first_order_id = o.id, qualified_at = v_now WHERE id = a.id;
    END IF;
  END IF;

  -- (c) Người mua có phần thưởng giới thiệu đang chờ -> áp dụng vào gói cá nhân vừa kích hoạt
  PERFORM public.fn_v2_apply_referral_rewards(o.user_id);
END;
$$;
REVOKE ALL ON FUNCTION public.fn_v2_growth_process_activation(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_v2_growth_process_activation(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.fn_v2_trg_growth_on_activation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  BEGIN
    PERFORM public.fn_v2_growth_process_activation(NEW.payment_order_id);
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.fn_v2_log_growth_event('growth_processing_failed', NEW.user_id, NEW.payment_order_id, NULL, 'error',
      jsonb_build_object('sqlstate', SQLSTATE, 'message', left(SQLERRM, 300)));
  END;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_v2_growth_on_activation ON public.subscription_order_activations;
CREATE TRIGGER trg_v2_growth_on_activation
  AFTER INSERT ON public.subscription_order_activations
  FOR EACH ROW EXECUTE FUNCTION public.fn_v2_trg_growth_on_activation();

-- Hoàn tiền: đảo hoa hồng chưa chi trả, thu hồi thưởng chưa cấp, ghi nhận để Admin xử lý phần đã chi/đã cấp
CREATE OR REPLACE FUNCTION public.fn_v2_trg_growth_on_refund()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := timezone('utc'::text, now());
  c public.affiliate_commissions%ROWTYPE;
  a public.referral_attributions%ROWTYPE;
BEGIN
  IF NOT ((NEW.refund_status = 'refunded' AND OLD.refund_status IS DISTINCT FROM 'refunded')
          OR (NEW.status = 'refunded' AND OLD.status IS DISTINCT FROM 'refunded')) THEN
    RETURN NEW;
  END IF;
  BEGIN
    SELECT * INTO c FROM public.affiliate_commissions WHERE order_id = NEW.id FOR UPDATE;
    IF FOUND THEN
      IF c.status IN ('pending', 'approved', 'payable') THEN
        UPDATE public.affiliate_commissions SET status = 'reversed', note = 'Đơn hoàn tiền', reviewed_at = v_now WHERE id = c.id;
      ELSIF c.status = 'paid' THEN
        PERFORM public.fn_v2_log_growth_event('commission_paid_order_refunded', c.affiliate_user_id, NEW.id, c.id, 'warning',
          jsonb_build_object('commission_vnd', c.commission_vnd));
      END IF;
    END IF;

    SELECT * INTO a FROM public.referral_attributions WHERE first_order_id = NEW.id FOR UPDATE;
    IF FOUND THEN
      UPDATE public.referral_attributions SET status = 'void', void_reason = 'order_refunded' WHERE id = a.id;
      UPDATE public.reward_ledger SET status = 'revoked', revoked_at = v_now, note = 'Đơn của người được giới thiệu đã hoàn tiền'
      WHERE source_type = 'referral_attribution' AND source_id = a.id AND status = 'pending';
      IF EXISTS (SELECT 1 FROM public.reward_ledger WHERE source_type = 'referral_attribution' AND source_id = a.id AND status = 'granted') THEN
        PERFORM public.fn_v2_log_growth_event('referral_reward_granted_order_refunded', a.referrer_user_id, NEW.id, a.id, 'warning', '{}'::jsonb);
      END IF;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.fn_v2_log_growth_event('growth_refund_processing_failed', NEW.user_id, NEW.id, NULL, 'error',
      jsonb_build_object('sqlstate', SQLSTATE, 'message', left(SQLERRM, 300)));
  END;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS trg_v2_growth_on_refund ON public.payment_orders;
CREATE TRIGGER trg_v2_growth_on_refund
  AFTER UPDATE OF refund_status, status ON public.payment_orders
  FOR EACH ROW EXECUTE FUNCTION public.fn_v2_trg_growth_on_refund();

-- ==============================================================================
-- 18. RPC GIÁO VIÊN: trung tâm giới thiệu, phần thưởng, cộng tác viên, ưu đãi của tôi
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.get_my_referral_center()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_settings jsonb := public.fn_v2_growth_settings();
  v_code text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000'; END IF;
  v_code := public.fn_v2_ensure_referral_code(v_uid);
  RETURN jsonb_build_object(
    'code', v_code,
    'referral_enabled', COALESCE((v_settings -> 'referral' ->> 'enabled')::boolean, false),
    'affiliate_enabled', COALESCE((v_settings -> 'affiliate' ->> 'enabled')::boolean, false),
    'referrer_reward_days', COALESCE((v_settings -> 'referral' ->> 'referrer_reward_days')::integer, 7),
    'invited_count', (SELECT count(*) FROM public.referral_attributions WHERE referrer_user_id = v_uid AND source = 'referral'),
    'qualified_count', (SELECT count(*) FROM public.referral_attributions WHERE referrer_user_id = v_uid AND source = 'referral' AND status = 'qualified'),
    'reward_days_granted', (SELECT COALESCE(sum(days), 0) FROM public.reward_ledger WHERE user_id = v_uid AND reward_type = 'referral_days' AND status = 'granted'),
    'reward_days_pending', (SELECT COALESCE(sum(days), 0) FROM public.reward_ledger WHERE user_id = v_uid AND reward_type = 'referral_days' AND status = 'pending'),
    'referred_by_status', (SELECT status FROM public.referral_attributions WHERE referred_user_id = v_uid)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.get_my_referral_center() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_referral_center() TO authenticated;

CREATE OR REPLACE FUNCTION public.get_my_rewards()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_now timestamptz := timezone('utc'::text, now());
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000'; END IF;
  UPDATE public.reward_ledger SET status = 'expired'
  WHERE user_id = v_uid AND status = 'pending' AND claim_deadline IS NOT NULL AND claim_deadline <= v_now;
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'id', r.id, 'reward_type', r.reward_type, 'days', r.days, 'status', r.status, 'grant_method', r.grant_method,
      'source_type', r.source_type, 'source_id', CASE WHEN r.source_type = 'teacher_feedback' THEN r.source_id ELSE NULL END,
      'claim_deadline', r.claim_deadline, 'granted_at', r.granted_at, 'created_at', r.created_at
    ) ORDER BY r.created_at DESC)
    FROM public.reward_ledger r WHERE r.user_id = v_uid), '[]'::jsonb);
END;
$$;
REVOKE ALL ON FUNCTION public.get_my_rewards() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_rewards() TO authenticated;

-- Kích hoạt phần thưởng góp ý (3 ngày PLUS) khi người dùng muốn dùng – chỉ cho cá nhân người nhận
CREATE OR REPLACE FUNCTION public.claim_my_reward(p_reward_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_now timestamptz := timezone('utc'::text, now());
  r public.reward_ledger%ROWTYPE;
  v_sub public.user_subscriptions%ROWTYPE;
  v_plus public.subscription_plans%ROWTYPE;
  v_ov_id uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000'; END IF;
  SELECT * INTO r FROM public.reward_ledger WHERE id = p_reward_id AND user_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'REWARD_NOT_FOUND: Không tìm thấy phần thưởng.' USING ERRCODE = 'P0002'; END IF;
  IF r.status <> 'pending' THEN RETURN jsonb_build_object('ok', true, 'status', r.status); END IF;
  IF r.claim_deadline IS NOT NULL AND r.claim_deadline <= v_now THEN
    UPDATE public.reward_ledger SET status = 'expired' WHERE id = r.id;
    RAISE EXCEPTION 'REWARD_EXPIRED: Phần thưởng đã hết hạn kích hoạt.' USING ERRCODE = '42501';
  END IF;
  IF r.reward_type <> 'feedback_plus_days' THEN
    RAISE EXCEPTION 'REWARD_AUTO_APPLIED: Phần thưởng giới thiệu tự cộng vào gói cá nhân trả phí của bạn.' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(v_uid::text, 20260201));
  SELECT * INTO v_plus FROM public.subscription_plans WHERE code = 'plus';

  -- Đang có PLUS cá nhân trả phí -> cộng thêm ngày (không tạo giá trị khấu trừ)
  SELECT * INTO v_sub FROM public.user_subscriptions
  WHERE user_id = v_uid AND status = 'active' AND source = 'payment' AND plan_id = v_plus.id
    AND COALESCE(subscription_scope, 'personal') = 'personal' AND expires_at > v_now
  FOR UPDATE LIMIT 1;
  IF FOUND THEN
    UPDATE public.user_subscriptions SET expires_at = expires_at + make_interval(days => r.days) WHERE id = v_sub.id;
    UPDATE public.reward_ledger SET status = 'granted', grant_method = 'extend_subscription', subscription_id = v_sub.id, granted_at = v_now WHERE id = r.id;
    INSERT INTO public.subscription_audit_log (user_id, subscription_id, previous_plan_id, new_plan_id, action, actor_type, reason, metadata)
    VALUES (v_uid, v_sub.id, v_sub.plan_id, v_sub.plan_id, 'admin_adjust', 'system', format('Thưởng góp ý +%s ngày PLUS', r.days),
            jsonb_build_object('reward_id', r.id));
    RETURN jsonb_build_object('ok', true, 'status', 'granted', 'method', 'extend_subscription');
  END IF;

  -- Còn lại -> quyền PLUS cá nhân có thời hạn (không áp cho cả nhóm)
  UPDATE public.subscription_entitlement_overrides
  SET revoked_at = v_now, revocation_reason = 'Tự đóng sau khi hết hạn'
  WHERE user_id = v_uid AND revoked_at IS NULL AND expires_at <= v_now;
  IF EXISTS (SELECT 1 FROM public.subscription_entitlement_overrides WHERE user_id = v_uid AND revoked_at IS NULL) THEN
    RAISE EXCEPTION 'ACTIVE_OVERRIDE_EXISTS: Bạn đang có quyền PLUS tạm thời khác. Hãy kích hoạt sau khi quyền đó kết thúc.' USING ERRCODE = '55000';
  END IF;
  INSERT INTO public.subscription_entitlement_overrides (user_id, override_plan_id, starts_at, expires_at, granted_by, reason, grant_source)
  VALUES (v_uid, v_plus.id, v_now, v_now + make_interval(days => r.days), NULL, 'Thưởng góp ý hữu ích', 'reward')
  RETURNING id INTO v_ov_id;
  UPDATE public.reward_ledger SET status = 'granted', grant_method = 'plus_override', override_id = v_ov_id, granted_at = v_now WHERE id = r.id;
  RETURN jsonb_build_object('ok', true, 'status', 'granted', 'method', 'plus_override', 'expires_at', v_now + make_interval(days => r.days));
END;
$$;
REVOKE ALL ON FUNCTION public.claim_my_reward(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_my_reward(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.apply_affiliate(p_payout_name text, p_payout_details text, p_note text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_now timestamptz := timezone('utc'::text, now());
  v_settings jsonb := public.fn_v2_growth_settings();
  v_row public.affiliate_accounts%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000'; END IF;
  IF NOT COALESCE((v_settings -> 'affiliate' ->> 'enabled')::boolean, false) THEN
    RAISE EXCEPTION 'PROGRAM_DISABLED: Chương trình cộng tác viên chưa mở.' USING ERRCODE = '42501';
  END IF;
  IF char_length(btrim(COALESCE(p_payout_name, ''))) < 2 OR char_length(COALESCE(p_payout_details, '')) > 500 THEN
    RAISE EXCEPTION 'INVALID_INPUT: Thông tin nhận hoa hồng không hợp lệ.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_row FROM public.affiliate_accounts WHERE user_id = v_uid FOR UPDATE;
  IF FOUND THEN
    IF v_row.status IN ('applied', 'approved', 'suspended') THEN
      RETURN jsonb_build_object('ok', true, 'status', v_row.status);
    END IF;
    IF v_row.applied_at > v_now - interval '30 days' THEN
      RAISE EXCEPTION 'REAPPLY_TOO_SOON: Vui lòng đăng ký lại sau 30 ngày.' USING ERRCODE = '54000';
    END IF;
    UPDATE public.affiliate_accounts
    SET status = 'applied', payout_name = btrim(p_payout_name), payout_details = p_payout_details,
        applicant_note = left(p_note, 500), applied_at = v_now, approved_at = NULL, approved_by = NULL
    WHERE user_id = v_uid;
  ELSE
    INSERT INTO public.affiliate_accounts (user_id, status, commission_rate_bps, payout_name, payout_details, applicant_note)
    VALUES (v_uid, 'applied', COALESCE((v_settings -> 'affiliate' ->> 'commission_rate_bps')::integer, 500),
            btrim(p_payout_name), p_payout_details, left(p_note, 500));
  END IF;
  PERFORM public.fn_v2_ensure_referral_code(v_uid);
  RETURN jsonb_build_object('ok', true, 'status', 'applied');
END;
$$;
REVOKE ALL ON FUNCTION public.apply_affiliate(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_affiliate(text, text, text) TO authenticated;

-- Bảng điều khiển cộng tác viên: chỉ số tổng hợp, KHÔNG lộ danh tính khách hàng
CREATE OR REPLACE FUNCTION public.get_my_affiliate_dashboard()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_acc public.affiliate_accounts%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000'; END IF;
  SELECT * INTO v_acc FROM public.affiliate_accounts WHERE user_id = v_uid;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'none'); END IF;
  RETURN jsonb_build_object(
    'status', v_acc.status,
    'commission_rate_bps', v_acc.commission_rate_bps,
    'code', (SELECT code FROM public.referral_codes WHERE user_id = v_uid),
    'signups', (SELECT count(*) FROM public.referral_attributions WHERE referrer_user_id = v_uid AND source = 'affiliate'),
    'paying_customers', (SELECT count(*) FROM public.referral_attributions WHERE referrer_user_id = v_uid AND source = 'affiliate' AND status = 'qualified'),
    'orders', (SELECT count(*) FROM public.affiliate_commissions WHERE affiliate_user_id = v_uid AND status <> 'reversed'),
    'revenue_vnd', (SELECT COALESCE(sum(base_amount_vnd), 0) FROM public.affiliate_commissions WHERE affiliate_user_id = v_uid AND status NOT IN ('reversed', 'rejected')),
    'commission_pending_vnd', (SELECT COALESCE(sum(commission_vnd), 0) FROM public.affiliate_commissions WHERE affiliate_user_id = v_uid AND status = 'pending'),
    'commission_approved_vnd', (SELECT COALESCE(sum(commission_vnd), 0) FROM public.affiliate_commissions WHERE affiliate_user_id = v_uid AND status IN ('approved', 'payable')),
    'commission_paid_vnd', (SELECT COALESCE(sum(commission_vnd), 0) FROM public.affiliate_commissions WHERE affiliate_user_id = v_uid AND status = 'paid'),
    'payouts', COALESCE((SELECT jsonb_agg(jsonb_build_object('total_vnd', p.total_vnd, 'reference', p.reference, 'paid_at', p.paid_at) ORDER BY p.paid_at DESC)
                         FROM public.affiliate_payouts p WHERE p.affiliate_user_id = v_uid), '[]'::jsonb)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.get_my_affiliate_dashboard() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_affiliate_dashboard() TO authenticated;

-- Ưu đãi phù hợp với tài khoản (chỉ chương trình đang hoạt động, không lộ mã riêng của người khác)
CREATE OR REPLACE FUNCTION public.get_my_offers()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_now timestamptz := timezone('utc'::text, now());
  v_paid boolean;
  v_active boolean;
  v_referred boolean;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'UNAUTHENTICATED' USING ERRCODE = '28000'; END IF;
  SELECT EXISTS(SELECT 1 FROM public.payment_orders WHERE user_id = v_uid AND status = 'paid') INTO v_paid;
  SELECT EXISTS(SELECT 1 FROM public.user_subscriptions WHERE user_id = v_uid AND status IN ('active', 'grace_period') AND source = 'payment'
                AND (expires_at IS NULL OR expires_at > v_now)) INTO v_active;
  SELECT EXISTS(SELECT 1 FROM public.referral_attributions WHERE referred_user_id = v_uid AND status = 'pending') INTO v_referred;

  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'id', p.id, 'name', p.name, 'code', p.code, 'application_mode', p.application_mode, 'description', p.description,
      'discount_type', p.discount_type, 'discount_value', p.discount_value, 'max_discount_vnd', p.max_discount_vnd,
      'plans', p.applicable_plan_codes, 'cycles', p.applicable_billing_cycles, 'scopes', p.applicable_scopes,
      'audience', p.target_audience, 'ends_at', p.ends_at
    ) ORDER BY p.ends_at)
    FROM public.promotions p
    WHERE p.status IN ('active', 'scheduled') AND p.starts_at <= v_now AND p.ends_at > v_now
      AND (p.program_key IS DISTINCT FROM 'referral' OR COALESCE((public.fn_v2_growth_settings() -> 'referral' ->> 'enabled')::boolean, false))
      AND (
        p.target_audience = 'all_eligible'
        OR (p.target_audience = 'new_customers' AND NOT v_paid)
        OR (p.target_audience IN ('same_plan_renewal', 'plan_upgrade') AND v_active)
        OR (p.target_audience = 'returning_expired' AND v_paid AND NOT v_active)
        OR (p.target_audience = 'specific_users' AND v_uid = ANY(p.target_user_ids))
        OR (p.target_audience = 'referred_first_purchase' AND v_referred AND NOT v_paid)
      )
      AND (SELECT count(*) FROM public.promotion_redemptions r WHERE r.promotion_id = p.id AND r.user_id = v_uid
             AND (r.status = 'confirmed' OR (r.status = 'reserved' AND r.reserved_until > v_now))) < p.max_per_user
  ), '[]'::jsonb);
END;
$$;
REVOKE ALL ON FUNCTION public.get_my_offers() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_offers() TO authenticated;

-- ==============================================================================
-- 19. RPC QUẢN TRỊ TĂNG TRƯỞNG (bắt buộc is_admin() + admin_activity_logs module 'growth')
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.admin_update_growth_settings(p_settings jsonb, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_before jsonb := public.fn_v2_growth_settings();
  v_after jsonb;
  v_rate integer;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501'; END IF;
  IF p_reason IS NULL OR char_length(btrim(p_reason)) < 5 THEN RAISE EXCEPTION 'INVALID_REASON' USING ERRCODE = '22023'; END IF;
  IF p_settings IS NULL OR jsonb_typeof(p_settings) <> 'object' THEN RAISE EXCEPTION 'INVALID_SETTINGS' USING ERRCODE = '22023'; END IF;

  v_after := v_before;
  IF p_settings ? 'referral' THEN v_after := jsonb_set(v_after, '{referral}', (v_before -> 'referral') || (p_settings -> 'referral')); END IF;
  IF p_settings ? 'feedback_reward' THEN v_after := jsonb_set(v_after, '{feedback_reward}', (v_before -> 'feedback_reward') || (p_settings -> 'feedback_reward')); END IF;
  IF p_settings ? 'affiliate' THEN v_after := jsonb_set(v_after, '{affiliate}', (v_before -> 'affiliate') || (p_settings -> 'affiliate')); END IF;

  IF (v_after -> 'referral' ->> 'referrer_reward_days')::integer NOT BETWEEN 1 AND 30
     OR (v_after -> 'referral' ->> 'max_reward_days_per_90_days')::integer NOT BETWEEN 1 AND 180
     OR (v_after -> 'referral' ->> 'attribution_window_days')::integer NOT BETWEEN 1 AND 365
     OR (v_after -> 'feedback_reward' ->> 'reward_days')::integer NOT BETWEEN 1 AND 7
     OR (v_after -> 'feedback_reward' ->> 'cooldown_days')::integer NOT BETWEEN 0 AND 365
     OR (v_after -> 'affiliate' ->> 'hold_days')::integer NOT BETWEEN 0 AND 90 THEN
    RAISE EXCEPTION 'INVALID_SETTINGS: Giá trị cấu hình nằm ngoài giới hạn cho phép.' USING ERRCODE = '22023';
  END IF;
  v_rate := (v_after -> 'affiliate' ->> 'commission_rate_bps')::integer;
  IF v_rate NOT BETWEEN 0 AND 3000 THEN RAISE EXCEPTION 'INVALID_SETTINGS: Tỷ lệ hoa hồng 0–30%%.' USING ERRCODE = '22023'; END IF;

  INSERT INTO public.system_settings (key, value, updated_by, updated_at)
  VALUES ('growth_programs', v_after, auth.uid(), timezone('utc'::text, now()))
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at;

  PERFORM public.fn_v2_log_admin_activity('growth', 'update_growth_settings', 'system_setting', 'growth_programs',
    'Cập nhật cấu hình chương trình tăng trưởng', v_before, v_after, p_reason);
  RETURN v_after;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_update_growth_settings(jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_growth_settings(jsonb, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_get_growth_settings()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501'; END IF;
  RETURN public.fn_v2_growth_settings();
END;
$$;
REVOKE ALL ON FUNCTION public.admin_get_growth_settings() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_growth_settings() TO authenticated;

-- Trường mới của ưu đãi (phạm vi, ngân sách, điều kiện, khóa chương trình) – không thay RPC upsert cũ
CREATE OR REPLACE FUNCTION public.admin_set_promotion_extras(
  p_id uuid, p_applicable_scopes text[], p_budget_vnd integer, p_conditions jsonb, p_program_key text, p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_before public.promotions%ROWTYPE;
  v_after public.promotions%ROWTYPE;
  v_key text;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501'; END IF;
  IF p_conditions IS NOT NULL THEN
    IF jsonb_typeof(p_conditions) <> 'object' THEN RAISE EXCEPTION 'INVALID_CONDITIONS' USING ERRCODE = '22023'; END IF;
    FOR v_key IN SELECT jsonb_object_keys(p_conditions) LOOP
      IF v_key NOT IN ('renewal_window_days', 'min_days_since_expiry') OR jsonb_typeof(p_conditions -> v_key) <> 'number'
         OR (p_conditions ->> v_key)::integer NOT BETWEEN 1 AND 365 THEN
        RAISE EXCEPTION 'INVALID_CONDITIONS: %', v_key USING ERRCODE = '22023';
      END IF;
    END LOOP;
  END IF;
  SELECT * INTO v_before FROM public.promotions WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PROMO_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
  UPDATE public.promotions
  SET applicable_scopes = COALESCE(p_applicable_scopes, applicable_scopes),
      budget_vnd = p_budget_vnd,
      conditions = COALESCE(p_conditions, conditions),
      program_key = p_program_key,
      config_version = config_version + 1,
      updated_by = auth.uid(), updated_at = timezone('utc'::text, now())
  WHERE id = p_id RETURNING * INTO v_after;
  PERFORM public.fn_v2_log_admin_activity('promotions', 'update_promotion_extras', 'promotion', p_id::text,
    format('Cập nhật phạm vi/ngân sách/điều kiện ưu đãi "%s"', v_after.name), to_jsonb(v_before), to_jsonb(v_after), COALESCE(p_reason, ''));
  RETURN to_jsonb(v_after);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_set_promotion_extras(uuid, text[], integer, jsonb, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_promotion_extras(uuid, text[], integer, jsonb, text, text) TO authenticated;

-- Trung tâm hướng dẫn: loại bài (faq/guide), video, ảnh (URL https, không tạo link giả)
CREATE OR REPLACE FUNCTION public.admin_set_faq_extras(p_id uuid, p_kind text, p_video_url text, p_image_url text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_after public.faq_items%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501'; END IF;
  UPDATE public.faq_items
  SET kind = COALESCE(p_kind, kind), video_url = NULLIF(btrim(COALESCE(p_video_url, '')), ''),
      image_url = NULLIF(btrim(COALESCE(p_image_url, '')), ''), updated_by = auth.uid(), updated_at = timezone('utc'::text, now())
  WHERE id = p_id RETURNING * INTO v_after;
  IF NOT FOUND THEN RAISE EXCEPTION 'FAQ_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.fn_v2_log_admin_activity('faq', 'update_faq_extras', 'faq_item', p_id::text, 'Cập nhật loại/video/ảnh hướng dẫn', NULL, to_jsonb(v_after), '');
  RETURN to_jsonb(v_after);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_set_faq_extras(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_faq_extras(uuid, text, text, text) TO authenticated;

-- Thưởng góp ý hữu ích: chỉ khi Admin duyệt; 1 phản hồi = tối đa 1 thưởng; có thời gian chờ giữa 2 lần thưởng
CREATE OR REPLACE FUNCTION public.admin_grant_feedback_reward(p_feedback_id uuid, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := timezone('utc'::text, now());
  v_settings jsonb := public.fn_v2_growth_settings();
  v_teacher uuid;
  v_cooldown integer;
  v_id uuid;
  v_existing public.reward_ledger%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501'; END IF;
  IF NOT COALESCE((v_settings -> 'feedback_reward' ->> 'enabled')::boolean, false) THEN
    RAISE EXCEPTION 'PROGRAM_DISABLED: Chương trình thưởng góp ý đang tắt.' USING ERRCODE = '42501';
  END IF;
  IF p_reason IS NULL OR char_length(btrim(p_reason)) < 5 THEN RAISE EXCEPTION 'INVALID_REASON' USING ERRCODE = '22023'; END IF;

  SELECT teacher_id INTO v_teacher FROM public.teacher_feedback WHERE id = p_feedback_id FOR UPDATE;
  IF v_teacher IS NULL THEN RAISE EXCEPTION 'FEEDBACK_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;

  SELECT * INTO v_existing FROM public.reward_ledger WHERE source_type = 'teacher_feedback' AND source_id = p_feedback_id;
  IF FOUND THEN RETURN jsonb_build_object('ok', true, 'already_rewarded', true, 'reward_id', v_existing.id); END IF;

  v_cooldown := COALESCE((v_settings -> 'feedback_reward' ->> 'cooldown_days')::integer, 90);
  IF EXISTS (SELECT 1 FROM public.reward_ledger WHERE user_id = v_teacher AND reward_type = 'feedback_plus_days'
             AND status IN ('pending', 'granted') AND created_at > v_now - make_interval(days => v_cooldown)) THEN
    RAISE EXCEPTION 'REWARD_COOLDOWN: Giáo viên đã nhận thưởng góp ý trong % ngày gần đây.', v_cooldown USING ERRCODE = '54000';
  END IF;

  INSERT INTO public.reward_ledger (user_id, reward_type, days, status, source_type, source_id, claim_deadline, note, created_by)
  VALUES (v_teacher, 'feedback_plus_days', COALESCE((v_settings -> 'feedback_reward' ->> 'reward_days')::integer, 3), 'pending',
          'teacher_feedback', p_feedback_id,
          v_now + make_interval(days => COALESCE((v_settings -> 'feedback_reward' ->> 'claim_valid_days')::integer, 60)),
          left(p_reason, 300), auth.uid())
  ON CONFLICT (source_type, source_id, reward_type) DO NOTHING
  RETURNING id INTO v_id;

  IF v_id IS NULL THEN RETURN jsonb_build_object('ok', true, 'already_rewarded', true); END IF;
  PERFORM public.fn_v2_log_admin_activity('growth', 'grant_feedback_reward', 'teacher_feedback', p_feedback_id::text,
    'Duyệt thưởng góp ý hữu ích', NULL, jsonb_build_object('reward_id', v_id, 'teacher_id', v_teacher), p_reason);
  RETURN jsonb_build_object('ok', true, 'reward_id', v_id);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_grant_feedback_reward(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_grant_feedback_reward(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_revoke_reward(p_reward_id uuid, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  r public.reward_ledger%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501'; END IF;
  IF p_reason IS NULL OR char_length(btrim(p_reason)) < 5 THEN RAISE EXCEPTION 'INVALID_REASON' USING ERRCODE = '22023'; END IF;
  SELECT * INTO r FROM public.reward_ledger WHERE id = p_reward_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'REWARD_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
  IF r.status <> 'pending' THEN
    RAISE EXCEPTION 'REWARD_NOT_PENDING: Chỉ thu hồi được phần thưởng chưa cấp.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.reward_ledger SET status = 'revoked', revoked_at = timezone('utc'::text, now()), revoked_by = auth.uid(), note = left(p_reason, 300)
  WHERE id = r.id;
  PERFORM public.fn_v2_log_admin_activity('growth', 'revoke_reward', 'reward', r.id::text, 'Thu hồi phần thưởng chưa cấp',
    to_jsonb(r), NULL, p_reason);
  RETURN jsonb_build_object('ok', true);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_revoke_reward(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_revoke_reward(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_list_growth_records(p_kind text, p_status text DEFAULT 'all', p_limit integer DEFAULT 100)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500);
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501'; END IF;
  IF p_kind = 'referrals' THEN
    RETURN COALESCE((SELECT jsonb_agg(x) FROM (
      SELECT jsonb_build_object('id', a.id, 'source', a.source, 'code', a.code, 'status', a.status, 'created_at', a.created_at,
        'qualified_at', a.qualified_at, 'void_reason', a.void_reason,
        'referrer_name', rp.full_name, 'referrer_email', ru.email::text, 'referred_name', dp.full_name, 'referred_email', du.email::text,
        'first_order_code', o.order_code, 'first_order_paid_vnd', o.paid_amount_vnd,
        'reward_status', (SELECT r.status FROM public.reward_ledger r WHERE r.source_type = 'referral_attribution' AND r.source_id = a.id)) AS x
      FROM public.referral_attributions a
      LEFT JOIN public.profiles rp ON rp.id = a.referrer_user_id LEFT JOIN auth.users ru ON ru.id = a.referrer_user_id
      LEFT JOIN public.profiles dp ON dp.id = a.referred_user_id LEFT JOIN auth.users du ON du.id = a.referred_user_id
      LEFT JOIN public.payment_orders o ON o.id = a.first_order_id
      WHERE p_status = 'all' OR a.status = p_status
      ORDER BY a.created_at DESC LIMIT v_limit) s), '[]'::jsonb);
  ELSIF p_kind = 'rewards' THEN
    RETURN COALESCE((SELECT jsonb_agg(x) FROM (
      SELECT jsonb_build_object('id', r.id, 'reward_type', r.reward_type, 'days', r.days, 'status', r.status, 'grant_method', r.grant_method,
        'source_type', r.source_type, 'source_id', r.source_id, 'created_at', r.created_at, 'granted_at', r.granted_at,
        'claim_deadline', r.claim_deadline, 'note', r.note, 'user_name', p.full_name, 'user_email', u.email::text) AS x
      FROM public.reward_ledger r LEFT JOIN public.profiles p ON p.id = r.user_id LEFT JOIN auth.users u ON u.id = r.user_id
      WHERE p_status = 'all' OR r.status = p_status
      ORDER BY r.created_at DESC LIMIT v_limit) s), '[]'::jsonb);
  ELSIF p_kind = 'affiliates' THEN
    RETURN COALESCE((SELECT jsonb_agg(x) FROM (
      SELECT jsonb_build_object('user_id', f.user_id, 'status', f.status, 'commission_rate_bps', f.commission_rate_bps,
        'payout_name', f.payout_name, 'payout_details', f.payout_details, 'applicant_note', f.applicant_note, 'admin_note', f.admin_note,
        'applied_at', f.applied_at, 'approved_at', f.approved_at, 'full_name', p.full_name, 'email', u.email::text,
        'code', (SELECT code FROM public.referral_codes c WHERE c.user_id = f.user_id),
        'commission_pending_vnd', (SELECT COALESCE(sum(commission_vnd), 0) FROM public.affiliate_commissions m WHERE m.affiliate_user_id = f.user_id AND m.status = 'pending'),
        'commission_payable_vnd', (SELECT COALESCE(sum(commission_vnd), 0) FROM public.affiliate_commissions m WHERE m.affiliate_user_id = f.user_id AND m.status IN ('approved', 'payable')),
        'commission_paid_vnd', (SELECT COALESCE(sum(commission_vnd), 0) FROM public.affiliate_commissions m WHERE m.affiliate_user_id = f.user_id AND m.status = 'paid')) AS x
      FROM public.affiliate_accounts f LEFT JOIN public.profiles p ON p.id = f.user_id LEFT JOIN auth.users u ON u.id = f.user_id
      WHERE p_status = 'all' OR f.status = p_status
      ORDER BY f.applied_at DESC LIMIT v_limit) s), '[]'::jsonb);
  ELSIF p_kind = 'commissions' THEN
    RETURN COALESCE((SELECT jsonb_agg(x) FROM (
      SELECT jsonb_build_object('id', m.id, 'status', m.status, 'base_amount_vnd', m.base_amount_vnd, 'rate_bps', m.rate_bps,
        'commission_vnd', m.commission_vnd, 'hold_until', m.hold_until, 'created_at', m.created_at, 'note', m.note,
        'order_code', o.order_code, 'order_status', o.status, 'refund_status', o.refund_status,
        'affiliate_user_id', m.affiliate_user_id, 'affiliate_name', p.full_name, 'payout_reference', y.reference) AS x
      FROM public.affiliate_commissions m JOIN public.payment_orders o ON o.id = m.order_id
      LEFT JOIN public.profiles p ON p.id = m.affiliate_user_id LEFT JOIN public.affiliate_payouts y ON y.id = m.payout_id
      WHERE p_status = 'all' OR m.status = p_status
      ORDER BY m.created_at DESC LIMIT v_limit) s), '[]'::jsonb);
  ELSIF p_kind = 'events' THEN
    RETURN COALESCE((SELECT jsonb_agg(x) FROM (
      SELECT jsonb_build_object('id', e.id, 'event_type', e.event_type, 'severity', e.severity, 'user_id', e.user_id,
        'order_id', e.order_id, 'detail', e.detail, 'created_at', e.created_at) AS x
      FROM public.growth_events e WHERE p_status = 'all' OR e.severity = p_status
      ORDER BY e.created_at DESC LIMIT v_limit) s), '[]'::jsonb);
  END IF;
  RAISE EXCEPTION 'INVALID_KIND' USING ERRCODE = '22023';
END;
$$;
REVOKE ALL ON FUNCTION public.admin_list_growth_records(text, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_growth_records(text, text, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_set_affiliate_status(p_user_id uuid, p_status text, p_rate_bps integer, p_note text, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_before public.affiliate_accounts%ROWTYPE;
  v_after public.affiliate_accounts%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501'; END IF;
  IF p_status NOT IN ('approved', 'suspended', 'rejected') THEN RAISE EXCEPTION 'INVALID_STATUS' USING ERRCODE = '22023'; END IF;
  IF p_reason IS NULL OR char_length(btrim(p_reason)) < 5 THEN RAISE EXCEPTION 'INVALID_REASON' USING ERRCODE = '22023'; END IF;
  IF p_rate_bps IS NOT NULL AND p_rate_bps NOT BETWEEN 0 AND 3000 THEN RAISE EXCEPTION 'INVALID_RATE' USING ERRCODE = '22023'; END IF;
  SELECT * INTO v_before FROM public.affiliate_accounts WHERE user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'AFFILIATE_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
  -- Đổi tỷ lệ chỉ áp dụng cho đơn TẠO SAU (đơn cũ giữ snapshot affiliate_commission_rate_bps)
  UPDATE public.affiliate_accounts
  SET status = p_status, commission_rate_bps = COALESCE(p_rate_bps, commission_rate_bps), admin_note = left(p_note, 500),
      approved_at = CASE WHEN p_status = 'approved' THEN COALESCE(approved_at, timezone('utc'::text, now())) ELSE approved_at END,
      approved_by = CASE WHEN p_status = 'approved' THEN auth.uid() ELSE approved_by END
  WHERE user_id = p_user_id RETURNING * INTO v_after;
  IF p_status = 'approved' THEN PERFORM public.fn_v2_ensure_referral_code(p_user_id); END IF;
  PERFORM public.fn_v2_log_admin_activity('growth', 'set_affiliate_status', 'affiliate', p_user_id::text,
    format('Cộng tác viên: %s -> %s', v_before.status, p_status), to_jsonb(v_before) - 'payout_details', to_jsonb(v_after) - 'payout_details', p_reason);
  RETURN jsonb_build_object('ok', true, 'status', p_status);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_set_affiliate_status(uuid, text, integer, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_affiliate_status(uuid, text, integer, text, text) TO authenticated;

-- Duyệt hoa hồng: chỉ sau thời gian chờ đối soát và khi đơn vẫn 'paid', chưa hoàn tiền
CREATE OR REPLACE FUNCTION public.admin_review_commission(p_commission_id uuid, p_action text, p_note text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  c public.affiliate_commissions%ROWTYPE;
  o public.payment_orders%ROWTYPE;
  v_next text;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501'; END IF;
  SELECT * INTO c FROM public.affiliate_commissions WHERE id = p_commission_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'COMMISSION_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO o FROM public.payment_orders WHERE id = c.order_id;

  IF p_action = 'approve' THEN
    IF c.status <> 'pending' THEN RAISE EXCEPTION 'INVALID_TRANSITION' USING ERRCODE = '22023'; END IF;
    IF c.hold_until > timezone('utc'::text, now()) THEN RAISE EXCEPTION 'HOLD_PERIOD_NOT_OVER: Chưa hết thời gian chờ đối soát.' USING ERRCODE = '22023'; END IF;
    IF o.status <> 'paid' OR o.refund_status <> 'none' THEN RAISE EXCEPTION 'ORDER_NOT_ELIGIBLE: Đơn không còn hợp lệ.' USING ERRCODE = '22023'; END IF;
    v_next := 'approved';
  ELSIF p_action = 'make_payable' THEN
    IF c.status <> 'approved' THEN RAISE EXCEPTION 'INVALID_TRANSITION' USING ERRCODE = '22023'; END IF;
    v_next := 'payable';
  ELSIF p_action = 'reject' THEN
    IF c.status NOT IN ('pending', 'approved', 'payable') THEN RAISE EXCEPTION 'INVALID_TRANSITION' USING ERRCODE = '22023'; END IF;
    v_next := 'rejected';
  ELSE
    RAISE EXCEPTION 'INVALID_ACTION' USING ERRCODE = '22023';
  END IF;

  UPDATE public.affiliate_commissions SET status = v_next, note = left(p_note, 300), reviewed_by = auth.uid(), reviewed_at = timezone('utc'::text, now())
  WHERE id = c.id;
  PERFORM public.fn_v2_log_admin_activity('growth', 'review_commission', 'affiliate_commission', c.id::text,
    format('Hoa hồng %s -> %s', c.status, v_next), to_jsonb(c), jsonb_build_object('status', v_next), COALESCE(p_note, ''));
  RETURN jsonb_build_object('ok', true, 'status', v_next);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_review_commission(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_review_commission(uuid, text, text) TO authenticated;

-- Ghi nhận đợt chi trả THỦ CÔNG (Admin đã chuyển khoản ngoài hệ thống) – không chuyển tiền tự động
CREATE OR REPLACE FUNCTION public.admin_record_affiliate_payout(
  p_affiliate_user_id uuid, p_commission_ids uuid[], p_reference text, p_note text, p_paid_at timestamptz
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_count integer;
  v_total bigint;
  v_payout uuid;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501'; END IF;
  IF p_commission_ids IS NULL OR cardinality(p_commission_ids) = 0 THEN RAISE EXCEPTION 'INVALID_INPUT' USING ERRCODE = '22023'; END IF;
  IF p_reference IS NULL OR char_length(btrim(p_reference)) < 3 THEN RAISE EXCEPTION 'INVALID_REFERENCE' USING ERRCODE = '22023'; END IF;

  PERFORM 1 FROM public.affiliate_commissions WHERE id = ANY(p_commission_ids) FOR UPDATE;
  SELECT count(*), COALESCE(sum(commission_vnd), 0) INTO v_count, v_total
  FROM public.affiliate_commissions
  WHERE id = ANY(p_commission_ids) AND affiliate_user_id = p_affiliate_user_id AND status = 'payable';
  IF v_count <> cardinality(p_commission_ids) THEN
    RAISE EXCEPTION 'COMMISSIONS_NOT_PAYABLE: Chỉ chi trả hoa hồng ở trạng thái "Có thể chi trả" của cùng một cộng tác viên.' USING ERRCODE = '22023';
  END IF;
  IF v_total <= 0 THEN RAISE EXCEPTION 'INVALID_TOTAL' USING ERRCODE = '22023'; END IF;

  INSERT INTO public.affiliate_payouts (affiliate_user_id, total_vnd, reference, note, paid_at, created_by)
  VALUES (p_affiliate_user_id, v_total, btrim(p_reference), left(p_note, 500), COALESCE(p_paid_at, timezone('utc'::text, now())), auth.uid())
  RETURNING id INTO v_payout;
  UPDATE public.affiliate_commissions SET status = 'paid', payout_id = v_payout, reviewed_by = auth.uid(), reviewed_at = timezone('utc'::text, now())
  WHERE id = ANY(p_commission_ids);
  PERFORM public.fn_v2_log_admin_activity('growth', 'record_affiliate_payout', 'affiliate_payout', v_payout::text,
    format('Ghi nhận chi trả hoa hồng %s VND (%s khoản)', v_total, v_count), NULL,
    jsonb_build_object('payout_id', v_payout, 'commission_ids', p_commission_ids, 'reference', p_reference), COALESCE(p_note, ''));
  RETURN jsonb_build_object('ok', true, 'payout_id', v_payout, 'total_vnd', v_total);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_record_affiliate_payout(uuid, uuid[], text, text, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_record_affiliate_payout(uuid, uuid[], text, text, timestamptz) TO authenticated;

-- ==============================================================================
-- 20. THỐNG KÊ KINH DOANH (dữ liệu thật; chi phí AI là ƯỚC TÍNH, không suy diễn lợi nhuận)
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.admin_get_growth_analytics(p_from timestamptz, p_to timestamptz)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_from timestamptz := COALESCE(p_from, timezone('utc'::text, now()) - interval '30 days');
  v_to timestamptz := COALESCE(p_to, timezone('utc'::text, now()));
  v_cost integer;
  v_orders jsonb;
  v_result jsonb;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501'; END IF;
  IF v_to <= v_from OR v_to - v_from > interval '400 days' THEN RAISE EXCEPTION 'INVALID_RANGE' USING ERRCODE = '22023'; END IF;
  SELECT COALESCE(estimated_cost_per_ai_unit_vnd, 350) INTO v_cost FROM public.trial_program_config WHERE id = 'default';
  v_cost := COALESCE(v_cost, 350);

  SELECT jsonb_build_object(
    'paid_orders', count(*),
    'revenue_vnd', COALESCE(sum(paid_amount_vnd), 0),
    'list_price_vnd', COALESCE(sum(COALESCE(original_amount_vnd, amount_vnd)), 0),
    'discount_vnd', COALESCE(sum(COALESCE(discount_amount_vnd, 0)), 0),
    'proration_credit_vnd', COALESCE(sum(COALESCE(proration_credit_vnd, 0)), 0),
    'refunded_vnd', COALESCE(sum(paid_amount_vnd) FILTER (WHERE refund_status = 'refunded'), 0),
    'basic_orders', count(*) FILTER (WHERE plan_snapshot ->> 'plan_code' = 'basic'),
    'plus_orders', count(*) FILTER (WHERE plan_snapshot ->> 'plan_code' = 'plus'),
    'group_orders', count(*) FILTER (WHERE subscription_scope = 'group'),
    'new_orders', count(*) FILTER (WHERE transaction_type = 'new'),
    'renewal_orders', count(*) FILTER (WHERE transaction_type = 'renewal'),
    'upgrade_orders', count(*) FILTER (WHERE transaction_type = 'upgrade'),
    'orders_with_promotion', count(*) FILTER (WHERE promotion_id IS NOT NULL)
  ) INTO v_orders
  FROM public.payment_orders WHERE status = 'paid' AND paid_at >= v_from AND paid_at < v_to;

  v_result := jsonb_build_object(
    'from', v_from, 'to', v_to,
    'new_accounts', (SELECT count(*) FROM auth.users WHERE created_at >= v_from AND created_at < v_to),
    'trials_started', (SELECT count(*) FROM public.trial_grants WHERE starts_at >= v_from AND starts_at < v_to),
    'trials_ended', (SELECT count(*) FROM public.trial_grants WHERE expires_at >= v_from AND expires_at < v_to AND expires_at <= timezone('utc'::text, now())),
    'trials_converted', (SELECT count(*) FROM public.trial_grants WHERE status = 'converted_to_paid' AND converted_at >= v_from AND converted_at < v_to),
    'returning_customers', (SELECT count(DISTINCT user_id) FROM public.subscription_order_activations
                            WHERE action_type = 'renew_after_expiry' AND activated_at >= v_from AND activated_at < v_to),
    'orders', v_orders,
    'promotion_usage', COALESCE((SELECT jsonb_agg(jsonb_build_object('promotion_id', x.promotion_id, 'name', x.name, 'code', x.code,
                                   'redemptions', x.cnt, 'discount_vnd', x.disc) ORDER BY x.disc DESC)
                                 FROM (SELECT r.promotion_id, p.name, p.code, count(*) AS cnt, sum(r.discount_amount_vnd) AS disc
                                       FROM public.promotion_redemptions r JOIN public.promotions p ON p.id = r.promotion_id
                                       WHERE r.status = 'confirmed' AND r.confirmed_at >= v_from AND r.confirmed_at < v_to
                                       GROUP BY 1, 2, 3) x), '[]'::jsonb),
    'referrals_created', (SELECT count(*) FROM public.referral_attributions WHERE source = 'referral' AND created_at >= v_from AND created_at < v_to),
    'referrals_qualified', (SELECT count(*) FROM public.referral_attributions WHERE status = 'qualified' AND qualified_at >= v_from AND qualified_at < v_to),
    'reward_days_granted', (SELECT COALESCE(sum(days), 0) FROM public.reward_ledger WHERE status = 'granted' AND granted_at >= v_from AND granted_at < v_to),
    'commission_vnd', (SELECT COALESCE(sum(commission_vnd), 0) FROM public.affiliate_commissions
                       WHERE status NOT IN ('reversed', 'rejected') AND created_at >= v_from AND created_at < v_to),
    'ai_units', (SELECT COALESCE(sum(units_consumed), 0) FROM public.ai_usage
                 WHERE usage_status IN ('reserved', 'succeeded') AND created_at >= v_from AND created_at < v_to),
    'ai_cost_per_unit_estimate_vnd', v_cost,
    'daily', COALESCE((SELECT jsonb_agg(jsonb_build_object('day', d.day, 'orders', d.cnt, 'revenue_vnd', d.rev) ORDER BY d.day)
                       FROM (SELECT (timezone('Asia/Ho_Chi_Minh', paid_at))::date AS day, count(*) AS cnt, sum(paid_amount_vnd) AS rev
                             FROM public.payment_orders WHERE status = 'paid' AND paid_at >= v_from AND paid_at < v_to GROUP BY 1) d), '[]'::jsonb)
  );
  RETURN v_result || jsonb_build_object(
    'ai_cost_estimate_vnd', (v_result ->> 'ai_units')::bigint * v_cost,
    'net_after_measured_costs_vnd', (v_orders ->> 'revenue_vnd')::bigint - (v_orders ->> 'refunded_vnd')::bigint
        - (v_result ->> 'commission_vnd')::bigint - (v_result ->> 'ai_units')::bigint * v_cost,
    'note', 'Doanh thu = tiền thực thu đơn đã thanh toán. Chi phí AI là ước tính theo đơn giá cấu hình. Chưa gồm hạ tầng, thuế, phí cổng.'
  );
END;
$$;
REVOKE ALL ON FUNCTION public.admin_get_growth_analytics(timestamptz, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_growth_analytics(timestamptz, timestamptz) TO authenticated;


CREATE OR REPLACE FUNCTION public.admin_update_trial_limits(p_rate_limit_per_minute integer, p_max_concurrent integer, p_feature_caps jsonb, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_before public.trial_program_config%ROWTYPE;
  v_after public.trial_program_config%ROWTYPE;
  v_key text;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED' USING ERRCODE = '42501'; END IF;
  IF p_reason IS NULL OR char_length(btrim(p_reason)) < 5 THEN RAISE EXCEPTION 'INVALID_REASON' USING ERRCODE = '22023'; END IF;
  IF p_feature_caps IS NULL OR jsonb_typeof(p_feature_caps) <> 'object' THEN RAISE EXCEPTION 'INVALID_FEATURE_CAPS' USING ERRCODE = '22023'; END IF;
  FOR v_key IN SELECT jsonb_object_keys(p_feature_caps) LOOP
    IF jsonb_typeof(p_feature_caps -> v_key) <> 'number' OR (p_feature_caps ->> v_key)::integer NOT BETWEEN 0 AND 100 THEN
      RAISE EXCEPTION 'INVALID_FEATURE_CAPS: %', v_key USING ERRCODE = '22023';
    END IF;
  END LOOP;
  SELECT * INTO v_before FROM public.trial_program_config WHERE id = 'default' FOR UPDATE;
  UPDATE public.trial_program_config
  SET rate_limit_per_minute = p_rate_limit_per_minute, max_concurrent = p_max_concurrent, feature_caps = p_feature_caps,
      updated_by = auth.uid(), updated_at = timezone('utc'::text, now())
  WHERE id = 'default' RETURNING * INTO v_after;
  PERFORM public.fn_v2_log_admin_activity('trial_anti_abuse', 'update_trial_limits', 'trial_program_config', 'default',
    'Cập nhật giới hạn trial (rate, đồng thời, theo công cụ)', to_jsonb(v_before), to_jsonb(v_after), p_reason);
  RETURN to_jsonb(v_after);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_update_trial_limits(integer, integer, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_trial_limits(integer, integer, jsonb, text) TO authenticated;

COMMIT;

-- ==============================================================================
-- FORWARD-FIX: tắt toàn bộ chương trình mới mà không mất dữ liệu
--   UPDATE public.system_settings SET value = jsonb_set(jsonb_set(jsonb_set(value,
--     '{referral,enabled}', 'false'), '{feedback_reward,enabled}', 'false'), '{affiliate,enabled}', 'false')
--   WHERE key = 'growth_programs';
--   UPDATE public.promotions SET status = 'paused' WHERE program_key IS NOT NULL AND status = 'active';
-- Khôi phục hàm cũ: dùng file backup pg_get_functiondef (phase18_01 [P6]).
-- ==============================================================================
