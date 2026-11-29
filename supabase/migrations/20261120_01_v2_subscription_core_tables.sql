-- ==============================================================================
-- EDUFLOW V2 – PHASE 02A – MIGRATION 01
-- FILE: supabase/migrations/20261120_01_v2_subscription_core_tables.sql
-- MỤC ĐÍCH: Tạo 8 bảng nền tảng cho hệ thống gói FREE / BASIC / PLUS,
--           phân quyền Entitlements, hạn mức AI, thanh toán tương lai và học liệu cá nhân.
-- ==============================================================================
-- NGUYÊN TẮC AN TOÀN BẮT BUỘC:
-- 1. TUYỆT ĐỐI KHÔNG tự chạy lên Supabase Production khi chưa được chủ dự án duyệt.
-- 2. Chỉ THÊM đối tượng mới (Additive-only): KHÔNG DROP TABLE, KHÔNG TRUNCATE,
--    KHÔNG DELETE dữ liệu cũ, KHÔNG sửa bảng V1, KHÔNG sửa trigger auth.users,
--    KHÔNG ghi đè handle_new_user() / handle_updated_at() / is_admin().
-- 3. Nếu bảng V2 đã tồn tại nhưng thiếu cột cốt lõi -> DỪNG NGAY bằng EXCEPTION,
--    không tự sửa gây phá hủy dữ liệu.
-- 4. Chưa tạo bảng public.material_versions trong Phase 02A (chỉ tạo từ Phase 03
--    khi triển khai lịch sử phiên bản giáo án/thuyết giảng).
-- ==============================================================================

BEGIN;

-- ==============================================================================
-- BƯỚC 0: KIỂM TRA ĐIỀU KIỆN TIÊN QUYẾT & PHÁT HIỆN XUNG ĐỘT SCHEMA
-- ==============================================================================
DO $$
DECLARE
  v_missing_cols text;
BEGIN
  -- 0.1. Bắt buộc tồn tại hàm public.is_admin() từ hạ tầng Admin V1
  IF to_regprocedure('public.is_admin()') IS NULL THEN
    RAISE EXCEPTION
      '[EDUFLOW V2 ABORT] Hàm public.is_admin() chưa tồn tại. Vui lòng kiểm tra schema Production trước khi chạy migration V2.';
  END IF;

  -- 0.2. Kiểm tra bảo vệ: nếu bảng V2 đã tồn tại từ trước thì phải khớp các cột cốt lõi
  IF to_regclass('public.subscription_plans') IS NOT NULL THEN
    SELECT string_agg(req_col, ', ') INTO v_missing_cols
    FROM unnest(ARRAY['id','code','name','tier_level','price_monthly_vnd','price_yearly_vnd','is_purchasable','ai_daily_limit','ai_monthly_limit']) AS req_col
    WHERE NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'subscription_plans' AND column_name = req_col
    );
    IF v_missing_cols IS NOT NULL THEN
      RAISE EXCEPTION '[EDUFLOW V2 ABORT] Bảng public.subscription_plans đã tồn tại nhưng thiếu cột: %', v_missing_cols;
    END IF;
  END IF;

  IF to_regclass('public.plan_features') IS NOT NULL THEN
    SELECT string_agg(req_col, ', ') INTO v_missing_cols
    FROM unnest(ARRAY['id','plan_id','feature_code','enabled']) AS req_col
    WHERE NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'plan_features' AND column_name = req_col
    );
    IF v_missing_cols IS NOT NULL THEN
      RAISE EXCEPTION '[EDUFLOW V2 ABORT] Bảng public.plan_features đã tồn tại nhưng thiếu cột: %', v_missing_cols;
    END IF;
  END IF;

  IF to_regclass('public.user_subscriptions') IS NOT NULL THEN
    SELECT string_agg(req_col, ', ') INTO v_missing_cols
    FROM unnest(ARRAY['id','user_id','plan_id','status','started_at','expires_at']) AS req_col
    WHERE NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'user_subscriptions' AND column_name = req_col
    );
    IF v_missing_cols IS NOT NULL THEN
      RAISE EXCEPTION '[EDUFLOW V2 ABORT] Bảng public.user_subscriptions đã tồn tại nhưng thiếu cột: %', v_missing_cols;
    END IF;
  END IF;

  IF to_regclass('public.teacher_materials') IS NOT NULL THEN
    SELECT string_agg(req_col, ', ') INTO v_missing_cols
    FROM unnest(ARRAY['id','owner_user_id','material_type','title','content','status']) AS req_col
    WHERE NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'teacher_materials' AND column_name = req_col
    );
    IF v_missing_cols IS NOT NULL THEN
      RAISE EXCEPTION '[EDUFLOW V2 ABORT] Bảng public.teacher_materials đã tồn tại nhưng thiếu cột: %', v_missing_cols;
    END IF;
  END IF;
END $$;

-- ==============================================================================
-- BƯỚC 1: HÀM TRIGGER RIÊNG CHO V2 (KHÔNG GHI ĐÈ HÀM V1 CÓ SẴN)
-- ==============================================================================
DO $$
BEGIN
  IF to_regprocedure('public.fn_v2_set_updated_at()') IS NULL THEN
    EXECUTE $fn$
      CREATE FUNCTION public.fn_v2_set_updated_at()
      RETURNS TRIGGER
      LANGUAGE plpgsql
      SET search_path = public, pg_temp
      AS $body$
      BEGIN
        NEW.updated_at = timezone('utc'::text, now());
        RETURN NEW;
      END;
      $body$;
    $fn$;
  END IF;

  IF to_regprocedure('public.fn_v2_prevent_owner_user_id_tamper()') IS NULL THEN
    EXECUTE $fn$
      CREATE FUNCTION public.fn_v2_prevent_owner_user_id_tamper()
      RETURNS TRIGGER
      LANGUAGE plpgsql
      SET search_path = public, pg_temp
      AS $body$
      BEGIN
        IF NEW.owner_user_id IS DISTINCT FROM OLD.owner_user_id THEN
          RAISE EXCEPTION 'EduFlow Security: Không được phép thay đổi owner_user_id của tài liệu cá nhân.';
        END IF;
        RETURN NEW;
      END;
      $body$;
    $fn$;
  END IF;
END $$;

-- ==============================================================================
-- BẢNG 1: public.subscription_plans (Danh mục 3 gói FREE / BASIC / PLUS)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.subscription_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  tier_level integer NOT NULL,
  price_monthly_vnd integer DEFAULT NULL,
  price_yearly_vnd integer DEFAULT NULL,
  is_public boolean NOT NULL DEFAULT true,
  is_purchasable boolean NOT NULL DEFAULT false,
  ai_daily_limit integer NOT NULL DEFAULT 0,
  ai_monthly_limit integer NOT NULL DEFAULT 0,
  limits_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),

  CONSTRAINT uq_subscription_plans_code UNIQUE (code),
  CONSTRAINT uq_subscription_plans_tier_level UNIQUE (tier_level),
  CONSTRAINT chk_subscription_plans_code CHECK (code IN ('free', 'basic', 'plus')),
  CONSTRAINT chk_subscription_plans_tier_level CHECK (tier_level >= 0),
  CONSTRAINT chk_subscription_plans_price_monthly CHECK (price_monthly_vnd IS NULL OR price_monthly_vnd >= 0),
  CONSTRAINT chk_subscription_plans_price_yearly CHECK (price_yearly_vnd IS NULL OR price_yearly_vnd >= 0),
  CONSTRAINT chk_subscription_plans_free_zero_price CHECK (
    code <> 'free' OR (price_monthly_vnd = 0 AND price_yearly_vnd = 0)
  ),
  CONSTRAINT chk_subscription_plans_purchasable_requires_price CHECK (
    is_purchasable = false
    OR code = 'free'
    OR (price_monthly_vnd IS NOT NULL AND price_monthly_vnd > 0)
    OR (price_yearly_vnd IS NOT NULL AND price_yearly_vnd > 0)
  ),
  CONSTRAINT chk_subscription_plans_ai_limits CHECK (
    ai_daily_limit >= 0
    AND ai_monthly_limit >= 0
    AND (ai_monthly_limit = 0 OR ai_daily_limit <= ai_monthly_limit)
  )
);

COMMENT ON TABLE public.subscription_plans IS 'Danh mục gói dịch vụ EduFlow V2 (FREE, BASIC, PLUS), giá VND số nguyên và hạn mức AI cấu hình từ server.';
COMMENT ON COLUMN public.subscription_plans.tier_level IS 'Thứ bậc gói để hỗ trợ kế thừa quyền lũy tiến: 0 = free, 1 = basic, 2 = plus.';
COMMENT ON COLUMN public.subscription_plans.price_monthly_vnd IS 'Giá tháng (VND số nguyên). NULL = chưa chốt giá thương mại.';
COMMENT ON COLUMN public.subscription_plans.price_yearly_vnd IS 'Giá năm (VND số nguyên). NULL = chưa chốt giá thương mại.';
COMMENT ON COLUMN public.subscription_plans.is_purchasable IS 'Cờ mở bán. Bắt buộc = false khi chưa chốt giá cho BASIC/PLUS.';

CREATE INDEX IF NOT EXISTS idx_subscription_plans_public_tier
  ON public.subscription_plans (is_public, tier_level);

DROP TRIGGER IF EXISTS trg_v2_subscription_plans_updated_at ON public.subscription_plans;
CREATE TRIGGER trg_v2_subscription_plans_updated_at
  BEFORE UPDATE ON public.subscription_plans
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_v2_set_updated_at();

-- ==============================================================================
-- BẢNG 2: public.plan_features (Ánh xạ quyền sử dụng theo gói)
-- ==============================================================================
-- Thiết kế kế thừa không trùng lặp: mỗi feature_code được gán tại đúng tầng gói
-- tối thiểu giới thiệu tính năng đó (tier_level thấp nhất). Gói cấp cao hơn tự động
-- kế thừa toàn bộ quyền enabled=true có tier_level <= gói hiện tại.
CREATE TABLE IF NOT EXISTS public.plan_features (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id uuid NOT NULL REFERENCES public.subscription_plans(id) ON DELETE CASCADE,
  feature_code text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),

  CONSTRAINT uq_plan_features_plan_feature UNIQUE (plan_id, feature_code),
  CONSTRAINT chk_plan_features_code_format CHECK (
    char_length(trim(feature_code)) >= 3
    AND feature_code ~ '^[a-z0-9_]+\.[a-z0-9_]+$'
  )
);

COMMENT ON TABLE public.plan_features IS 'Ánh xạ mã quyền chức năng (feature_code) vào từng gói trong EduFlow V2.';
COMMENT ON COLUMN public.plan_features.feature_code IS 'Mã quyền ổn định dạng domain.action (VD: grading.quick_entry, lesson_plan.create_period, lecture.generate).';

CREATE INDEX IF NOT EXISTS idx_plan_features_plan_enabled
  ON public.plan_features (plan_id) WHERE enabled = true;

CREATE INDEX IF NOT EXISTS idx_plan_features_code
  ON public.plan_features (feature_code);

-- ==============================================================================
-- BẢNG 3: public.user_subscriptions (Gói đang hoạt động của từng giáo viên)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.user_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  plan_id uuid NOT NULL REFERENCES public.subscription_plans(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'active',
  billing_cycle text NOT NULL DEFAULT 'none',
  source text NOT NULL DEFAULT 'admin_grant',
  started_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  expires_at timestamptz DEFAULT NULL,
  grace_until timestamptz DEFAULT NULL,
  cancelled_at timestamptz DEFAULT NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),

  CONSTRAINT chk_user_subscriptions_status CHECK (status IN ('active', 'grace_period', 'expired', 'cancelled')),
  CONSTRAINT chk_user_subscriptions_billing_cycle CHECK (billing_cycle IN ('none', 'monthly', 'yearly', 'custom')),
  CONSTRAINT chk_user_subscriptions_source CHECK (source IN ('system_default', 'payment', 'admin_grant', 'migration_grandfather')),
  CONSTRAINT chk_user_subscriptions_dates CHECK (expires_at IS NULL OR expires_at > started_at),
  CONSTRAINT chk_user_subscriptions_grace CHECK (grace_until IS NULL OR (expires_at IS NOT NULL AND grace_until >= expires_at)),
  CONSTRAINT chk_user_subscriptions_cancelled CHECK (cancelled_at IS NULL OR cancelled_at >= started_at)
);

COMMENT ON TABLE public.user_subscriptions IS 'Lưu gói đăng ký của từng tài khoản giáo viên. Nếu chưa có bản ghi, hệ thống mặc định trả quyền FREE.';

-- Chống mâu thuẫn: mỗi user chỉ có TỐI ĐA 1 subscription đang hiệu lực (active hoặc grace_period)
CREATE UNIQUE INDEX IF NOT EXISTS uq_user_subscriptions_one_current
  ON public.user_subscriptions (user_id)
  WHERE status IN ('active', 'grace_period');

CREATE INDEX IF NOT EXISTS idx_user_subscriptions_user_created
  ON public.user_subscriptions (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_subscriptions_status_expires
  ON public.user_subscriptions (status, expires_at)
  WHERE expires_at IS NOT NULL;

DROP TRIGGER IF EXISTS trg_v2_user_subscriptions_updated_at ON public.user_subscriptions;
CREATE TRIGGER trg_v2_user_subscriptions_updated_at
  BEFORE UPDATE ON public.user_subscriptions
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_v2_set_updated_at();

-- ==============================================================================
-- BẢNG 4: public.subscription_audit_log (Nhật ký bất biến thay đổi gói)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.subscription_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  subscription_id uuid DEFAULT NULL REFERENCES public.user_subscriptions(id) ON DELETE SET NULL,
  previous_plan_id uuid DEFAULT NULL REFERENCES public.subscription_plans(id) ON DELETE SET NULL,
  new_plan_id uuid DEFAULT NULL REFERENCES public.subscription_plans(id) ON DELETE SET NULL,
  action text NOT NULL,
  actor_type text NOT NULL,
  actor_user_id uuid DEFAULT NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  reason text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),

  CONSTRAINT chk_subscription_audit_action CHECK (
    action IN ('assign', 'upgrade', 'downgrade', 'renew', 'cancel', 'expire', 'grace_start', 'admin_adjust', 'plan_limit_update')
  ),
  CONSTRAINT chk_subscription_audit_actor_type CHECK (
    actor_type IN ('system', 'payment_webhook', 'admin')
  ),
  CONSTRAINT chk_subscription_audit_reason CHECK (char_length(trim(reason)) >= 3)
);

COMMENT ON TABLE public.subscription_audit_log IS 'Nhật ký bất biến (append-only) mọi thao tác cấp, đổi, gia hạn, hủy hoặc điều chỉnh gói.';

CREATE INDEX IF NOT EXISTS idx_subscription_audit_user_time
  ON public.subscription_audit_log (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_subscription_audit_time
  ON public.subscription_audit_log (created_at DESC);

-- ==============================================================================
-- BẢNG 5: public.payment_orders (Đơn hàng mua / gia hạn gói – chuẩn bị Phase 05)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.payment_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_code text NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  plan_id uuid NOT NULL REFERENCES public.subscription_plans(id) ON DELETE RESTRICT,
  billing_cycle text NOT NULL,
  amount_vnd integer NOT NULL,
  currency text NOT NULL DEFAULT 'VND',
  provider text NOT NULL,
  provider_transaction_id text DEFAULT NULL,
  status text NOT NULL DEFAULT 'pending',
  paid_amount_vnd integer DEFAULT NULL,
  paid_at timestamptz DEFAULT NULL,
  expires_at timestamptz NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),

  CONSTRAINT uq_payment_orders_order_code UNIQUE (order_code),
  CONSTRAINT chk_payment_orders_billing_cycle CHECK (billing_cycle IN ('monthly', 'yearly')),
  CONSTRAINT chk_payment_orders_amount CHECK (amount_vnd > 0),
  CONSTRAINT chk_payment_orders_currency CHECK (currency = 'VND'),
  CONSTRAINT chk_payment_orders_provider CHECK (provider IN ('payos', 'sepay', 'vnpay', 'momo', 'manual_transfer')),
  CONSTRAINT chk_payment_orders_status CHECK (status IN ('pending', 'paid', 'failed', 'expired', 'cancelled', 'mismatch_review', 'refunded')),
  CONSTRAINT chk_payment_orders_paid_amount CHECK (paid_amount_vnd IS NULL OR paid_amount_vnd >= 0)
);

COMMENT ON TABLE public.payment_orders IS 'Lưu đơn hàng thanh toán gói EduFlow V2. Giá luôn lấy từ server (subscription_plans), frontend không được phép ghi.';

CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_orders_provider_tx
  ON public.payment_orders (provider, provider_transaction_id)
  WHERE provider_transaction_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_payment_orders_user_created
  ON public.payment_orders (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_payment_orders_status_created
  ON public.payment_orders (status, created_at DESC);

DROP TRIGGER IF EXISTS trg_v2_payment_orders_updated_at ON public.payment_orders;
CREATE TRIGGER trg_v2_payment_orders_updated_at
  BEFORE UPDATE ON public.payment_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_v2_set_updated_at();

-- ==============================================================================
-- BẢNG 6: public.payment_events (Sự kiện webhook thanh toán & chống xử lý trùng)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.payment_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_order_id uuid DEFAULT NULL REFERENCES public.payment_orders(id) ON DELETE SET NULL,
  provider text NOT NULL,
  provider_event_id text NOT NULL,
  event_type text NOT NULL,
  sanitized_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  processing_status text NOT NULL DEFAULT 'received',
  error_message text DEFAULT NULL,
  processed_at timestamptz DEFAULT NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),

  -- Ràng buộc chống xử lý trùng webhook ở tầng CSDL (Idempotency)
  CONSTRAINT uq_payment_events_provider_event UNIQUE (provider, provider_event_id),
  CONSTRAINT chk_payment_events_provider CHECK (provider IN ('payos', 'sepay', 'vnpay', 'momo', 'manual_transfer')),
  CONSTRAINT chk_payment_events_status CHECK (
    processing_status IN ('received', 'processed', 'ignored_duplicate', 'failed', 'rejected_signature')
  )
);

COMMENT ON TABLE public.payment_events IS 'Lưu sự kiện thanh toán từ cổng webhook đã lọc bí mật. UNIQUE(provider, provider_event_id) chống kích hoạt trùng.';

CREATE INDEX IF NOT EXISTS idx_payment_events_order
  ON public.payment_events (payment_order_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_payment_events_status
  ON public.payment_events (processing_status, created_at DESC);

-- ==============================================================================
-- BẢNG 7: public.ai_usage (Theo dõi lượt sử dụng AI & chống race condition quota)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.ai_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  plan_id uuid DEFAULT NULL REFERENCES public.subscription_plans(id) ON DELETE RESTRICT,
  feature_code text NOT NULL,
  request_id uuid NOT NULL,
  usage_status text NOT NULL DEFAULT 'reserved',
  units_consumed integer NOT NULL DEFAULT 1,
  usage_date date NOT NULL DEFAULT (timezone('Asia/Ho_Chi_Minh'::text, now()))::date,
  usage_month text NOT NULL DEFAULT to_char(timezone('Asia/Ho_Chi_Minh'::text, now()), 'YYYY-MM'),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),

  -- Chống tính trùng cùng một request_id của cùng người dùng
  CONSTRAINT uq_ai_usage_user_request UNIQUE (user_id, request_id),
  CONSTRAINT chk_ai_usage_status CHECK (usage_status IN ('reserved', 'succeeded', 'failed', 'refunded')),
  CONSTRAINT chk_ai_usage_units CHECK (units_consumed >= 0 AND units_consumed <= 20),
  CONSTRAINT chk_ai_usage_month_format CHECK (usage_month ~ '^\d{4}-\d{2}$')
);

COMMENT ON TABLE public.ai_usage IS 'Theo dõi lượt gọi AI nguyên tử (reserved -> succeeded | failed | refunded). Múi giờ mặc định: Asia/Ho_Chi_Minh (cần chốt chính thức trước Phase 03).';

CREATE INDEX IF NOT EXISTS idx_ai_usage_user_date_counted
  ON public.ai_usage (user_id, usage_date)
  WHERE usage_status IN ('reserved', 'succeeded');

CREATE INDEX IF NOT EXISTS idx_ai_usage_user_month_counted
  ON public.ai_usage (user_id, usage_month)
  WHERE usage_status IN ('reserved', 'succeeded');

CREATE INDEX IF NOT EXISTS idx_ai_usage_created_at
  ON public.ai_usage (created_at DESC);

DROP TRIGGER IF EXISTS trg_v2_ai_usage_updated_at ON public.ai_usage;
CREATE TRIGGER trg_v2_ai_usage_updated_at
  BEFORE UPDATE ON public.ai_usage
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_v2_set_updated_at();

-- ==============================================================================
-- BẢNG 8: public.teacher_materials (Giáo án, Kế hoạch tuần, Thuyết giảng, Hỏi đáp, Đề AI)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.teacher_materials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  material_type text NOT NULL,
  title text NOT NULL,
  content jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'draft',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc'::text, now()),

  CONSTRAINT chk_teacher_materials_type CHECK (
    material_type IN ('lesson_plan_period', 'lesson_plan_weekly', 'lecture_content', 'quick_questions', 'ai_assessment')
  ),
  CONSTRAINT chk_teacher_materials_status CHECK (status IN ('draft', 'confirmed', 'archived')),
  CONSTRAINT chk_teacher_materials_title_len CHECK (char_length(trim(title)) >= 1 AND char_length(title) <= 300),
  -- Chống lưu tệp lớn dạng Base64 trong PostgreSQL (giới hạn 1 MB JSONB; tệp lớn dùng Supabase Storage)
  CONSTRAINT chk_teacher_materials_content_size CHECK (pg_column_size(content) <= 1048576)
);

COMMENT ON TABLE public.teacher_materials IS 'Lưu học liệu cá nhân của giáo viên (giáo án tiết, kế hoạch tuần, thuyết giảng, hỏi đáp nhanh, đề AI). Không xóa khi hết hạn gói.';
COMMENT ON COLUMN public.teacher_materials.metadata IS 'Lưu ngữ cảnh sư phạm (education_level, grade, subject, textbook, week_number, period_count, storage_refs). Không chứa Base64 file lớn.';

CREATE INDEX IF NOT EXISTS idx_teacher_materials_owner_type_updated
  ON public.teacher_materials (owner_user_id, material_type, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_teacher_materials_owner_status
  ON public.teacher_materials (owner_user_id, status, updated_at DESC);

DROP TRIGGER IF EXISTS trg_v2_teacher_materials_updated_at ON public.teacher_materials;
CREATE TRIGGER trg_v2_teacher_materials_updated_at
  BEFORE UPDATE ON public.teacher_materials
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_v2_set_updated_at();

DROP TRIGGER IF EXISTS trg_v2_teacher_materials_prevent_owner_change ON public.teacher_materials;
CREATE TRIGGER trg_v2_teacher_materials_prevent_owner_change
  BEFORE UPDATE OF owner_user_id ON public.teacher_materials
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_v2_prevent_owner_user_id_tamper();

COMMIT;
