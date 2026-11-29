# EDUFLOW V2 – THIẾT KẾ CƠ SỞ DỮ LIỆU SUPABASE POSTGRESQL

**Tài liệu:** `docs/EDUFLOW_V2_DATABASE_DESIGN.md`  
**Phiên bản:** 2.0-phase-01 (Bản thiết kế – **CHƯA CHẠY SQL TRÊN PRODUCTION**)  
**Ngày lập:** 2026-11-20  
**Cơ sở dữ liệu dùng chung:** Supabase PostgreSQL cho `eduflow-web` và `eduflow-bank-admin`.

> **CẢNH BÁO AN TOÀN PHASE 01:** Tài liệu này chỉ mô tả thiết kế kỹ thuật và bản thảo cấu trúc dữ liệu để chủ dự án rà soát và phê duyệt. **Tuyệt đối chưa thực thi bất kỳ câu lệnh SQL nào lên Supabase Production trong Phase 01.**

---

## 1. KIỂM TOÁN SCHEMA SUPABASE HIỆN CÓ (AS-IS INVENTORY)

Qua rà soát toàn bộ mã nguồn và các tệp migration trong cả `eduflow-web/supabase/migrations` và `eduflow-bank-admin/supabase/migrations`, hệ thống hiện có các thành phần chính sau:

| Bảng / Tài nguyên | Nguồn quản lý | Chức năng hiện tại | RLS / Bảo mật hiện có | Định hướng trong V2 |
|:---|:---|:---|:---|:---|
| `auth.users` | Supabase Auth | Tài khoản đăng nhập giáo viên & admin | Supabase quản lý + trigger `on_auth_user_created` | **Giữ nguyên**, không DROP/recreate trigger |
| `public.profiles` | `eduflow-web` | Hồ sơ giáo viên (`full_name`, `school_name`, `subject`, `education_level`) | RLS: GV `SELECT/INSERT/UPDATE` dòng của chính mình (`auth.uid() = id`) | **Giữ nguyên 100%** – KHÔNG thêm cột gói vào đây vì GV có quyền `UPDATE` |
| `public.teacher_classes` | `eduflow-web` | Danh mục lớp học cá nhân + `linked_exams jsonb` | RLS theo `teacher_id = auth.uid()` + trigger `trg_prevent_teacher_id_tamper` | **Giữ nguyên 100%** (FREE) |
| `public.class_students` | `eduflow-web` | Danh sách học sinh theo lớp + `scores jsonb` + `avg_score` | RLS kiểm tra FK qua `teacher_classes.teacher_id = auth.uid()` | **Giữ nguyên 100%** (FREE) |
| `public.exam_sets` | `eduflow-web` | Bộ đề kiểm tra & bản nháp cá nhân (`questions jsonb` snapshot, `matrix jsonb`, `lesson_plan_info jsonb`) | RLS 4 quyền theo `teacher_id = auth.uid()` | **Tái sử dụng 100%** cho đề cá nhân & đề kiểm tra nhanh PLUS |
| `public.question_bank` | Dùng chung 2 app | Ngân hàng câu hỏi chung (`is_shared=true, status='approved'`) & cá nhân (`teacher_id`) | RLS: Admin toàn quyền; GV đọc chung đã duyệt + CRUD câu cá nhân; trigger chuẩn hóa MCQ | **Giữ nguyên 100%** (PLUS) |
| `public.exam_papers`, `exam_paper_files`, `exam_paper_versions`, `exam_paper_audit_log`, `exam_paper_question_links` | `eduflow-bank-admin` | Kho đề thi hoàn chỉnh lớp 1–12 kèm file gốc PDF/DOCX | RLS: Admin toàn quyền; GV chỉ đọc đề đã công bố (`is_shared=true, status='approved', is_verified=true, is_active=true`) | **Giữ nguyên 100%** (PLUS) |
| `public.admin_users` + `public.is_admin()` | `eduflow-bank-admin` | Phân quyền Quản trị viên (`admin` / `superadmin`) | `SECURITY DEFINER` kiểm tra `user_id = auth.uid()` | **Tái sử dụng 100%** cho quản trị gói & đối soát |
| `public.import_batches` | `eduflow-bank-admin` | Lịch sử import câu hỏi hàng loạt | Admin only | **Giữ nguyên 100%** |
| `public.teacher_feedback` | Dùng chung 2 app | Góp ý giáo viên & phản hồi Admin (Production dùng cột `message`, `admin_read_at`, `admin_reply`, `admin_replied_at`) | GV tạo/xem của mình; Admin xem & cập nhật phản hồi | **Giữ nguyên 100%** |
| Storage `eduflow-exam-vault` | Dùng chung 2 app | Bucket Private (50MB) lưu nguyên bản đề thi DOCX/PDF | RLS trên `storage.objects` | **Giữ nguyên 100%** |

---

## 2. ĐÁNH GIÁ TÁI SỬ DỤNG VS TẠO BẢNG MỚI (REUSE-FIRST DECISION)

| Bảng đề xuất | Quyết định | Lý do kỹ thuật |
|:---|:---:|:---|
| `public.subscription_plans` | **Tạo mới (Phase 02)** | Chưa có bảng danh mục gói, giá server-side và hạn mức cấu hình. |
| `public.plan_features` | **Tạo mới (Phase 02)** | Tách rời ma trận quyền khỏi code frontend để quản trị thống nhất giữa Web, Edge Functions và DB. |
| `public.user_subscriptions` | **Tạo mới (Phase 02)** | Bắt buộc tách khỏi `profiles` để chặn tuyệt đối giáo viên tự `UPDATE` nâng gói; lưu đầy đủ trạng thái, thời hạn, chu kỳ. |
| `public.subscription_audit_log` | **Tạo mới (Phase 02)** | Đáp ứng yêu cầu mục IX (theo dõi lịch sử thay đổi gói và bắt buộc audit log khi Admin can thiệp). |
| `public.payment_orders` | **Tạo mới (Phase 02/05)** | Lưu đơn mua/gia hạn gói độc lập với trạng thái đăng ký; phục vụ đối soát doanh thu & xử lý giao dịch lỗi. |
| `public.payment_events` | **Tạo mới (Phase 02/05)** | Lưu webhook thô + khóa `UNIQUE(provider, provider_event_id)` chống kích hoạt trùng gói (idempotency). |
| `public.ai_usage` | **Tạo mới (Phase 02)** | Theo dõi lượt AI, token, chi phí ước tính và áp trần hạn mức theo ngày/tháng trên từng tài khoản. |
| `public.teacher_materials` | **Tạo mới (Phase 02/03)** | Lưu các học liệu mới của BASIC & PLUS (giáo án theo tiết, kế hoạch tuần, nội dung thuyết giảng, câu hỏi hỏi đáp nhanh). *Không gộp `exam_sets` vào đây để không phá vỡ ứng dụng hiện có.* |
| `public.material_versions` | **Hoãn đến Phase 03** | Chỉ thật sự cần khi người dùng bắt đầu chỉnh sửa sâu nhiều phiên bản giáo án/thuyết giảng. Chưa cần tạo ở Phase 02 để tránh thừa bảng rỗng; thiết kế sẵn cấu trúc để mở rộng không phá vỡ. |

---

## 3. SƠ ĐỒ QUAN HỆ THỰC THỂ (ERD – V1 & V2)

```mermaid
erDiagram
    AUTH_USERS ||--|| PROFILES : "1-1 (V1)"
    AUTH_USERS ||--o{ TEACHER_CLASSES : "owns (V1)"
    TEACHER_CLASSES ||--o{ CLASS_STUDENTS : "contains (V1)"
    AUTH_USERS ||--o{ EXAM_SETS : "owns (V1)"
    AUTH_USERS ||--o{ QUESTION_BANK : "personal (V1)"
    AUTH_USERS ||--o| ADMIN_USERS : "role (V1)"

    SUBSCRIPTION_PLANS ||--o{ PLAN_FEATURES : "grants (V2)"
    SUBSCRIPTION_PLANS ||--o{ USER_SUBSCRIPTIONS : "assigned (V2)"
    AUTH_USERS ||--o{ USER_SUBSCRIPTIONS : "has (V2)"
    AUTH_USERS ||--o{ PAYMENT_ORDERS : "places (V2)"
    SUBSCRIPTION_PLANS ||--o{ PAYMENT_ORDERS : "for_plan (V2)"
    PAYMENT_ORDERS ||--o{ PAYMENT_EVENTS : "receives_webhooks (V2)"
    USER_SUBSCRIPTIONS ||--o{ SUBSCRIPTION_AUDIT_LOG : "audited_by (V2)"
    AUTH_USERS ||--o{ AI_USAGE : "consumes (V2)"
    AUTH_USERS ||--o{ TEACHER_MATERIALS : "owns (V2)"
    TEACHER_MATERIALS ||--o{ MATERIAL_VERSIONS : "snapshots (Phase 03)"
```

---

## 4. THIẾT KẾ CHI TIẾT CÁC BẢNG MỚI

> Quy chuẩn áp dụng cho toàn bộ bảng V2: khóa chính `uuid DEFAULT gen_random_uuid()`, khóa ngoại tường minh có `ON DELETE` phù hợp, cột thời gian `timestamptz NOT NULL DEFAULT timezone('utc', now())`, bật `ROW LEVEL SECURITY`, thu hồi toàn bộ quyền từ `anon` và `PUBLIC`.

### 4.1. `public.subscription_plans` (Danh mục 3 gói dịch vụ)
- **Các cột chính:**
  - `code text PRIMARY KEY` — CHECK `IN ('free', 'basic', 'plus')`
  - `name text NOT NULL` — Tên hiển thị (`FREE`, `BASIC`, `PLUS`)
  - `tagline text NOT NULL` — Mô tả ngắn
  - `sort_order integer NOT NULL DEFAULT 0` — Thứ tự cấp bậc (`0 = free`, `1 = basic`, `2 = plus`)
  - `price_monthly_vnd integer` — `NULL` nếu chưa chốt giá thương mại (`CHECK (price_monthly_vnd IS NULL OR price_monthly_vnd >= 0)`)
  - `price_yearly_vnd integer` — `NULL` nếu chưa chốt giá (`CHECK (price_yearly_vnd IS NULL OR price_yearly_vnd >= 0)`)
  - `currency text NOT NULL DEFAULT 'VND'`
  - `ai_monthly_limit integer NOT NULL DEFAULT 0 CHECK (ai_monthly_limit >= 0)`
  - `ai_daily_limit integer NOT NULL DEFAULT 0 CHECK (ai_daily_limit >= 0)`
  - `limits_json jsonb NOT NULL DEFAULT '{}'::jsonb` — Các giới hạn mở rộng (số tài liệu, rate limit)
  - `is_public boolean NOT NULL DEFAULT true`
  - `is_purchasable boolean NOT NULL DEFAULT false` — `false` cho đến khi Phase 05 mở thanh toán thật
  - `created_at timestamptz NOT NULL`, `updated_at timestamptz NOT NULL`

### 4.2. `public.plan_features` (Ma trận quyền theo gói)
- **Các cột chính:**
  - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
  - `plan_code text NOT NULL REFERENCES public.subscription_plans(code) ON DELETE CASCADE`
  - `feature_code text NOT NULL` — Ví dụ `grading.quick_entry`, `lesson_plan.create_period`, `lecture.generate`
  - `is_enabled boolean NOT NULL DEFAULT true`
  - `quota_override jsonb DEFAULT NULL` — Ghi đè hạn mức riêng theo tính năng nếu cần
  - `created_at timestamptz NOT NULL`, `updated_at timestamptz NOT NULL`
  - **Constraint:** `UNIQUE (plan_code, feature_code)`
- **Index:** `idx_plan_features_plan_enabled ON public.plan_features (plan_code) WHERE is_enabled = true`.

### 4.3. `public.user_subscriptions` (Gói hoạt động của từng tài khoản)
- **Các cột chính:**
  - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
  - `user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE`
  - `plan_code text NOT NULL REFERENCES public.subscription_plans(code) ON DELETE RESTRICT`
  - `billing_cycle text NOT NULL DEFAULT 'none' CHECK (billing_cycle IN ('none', 'monthly', 'yearly', 'custom'))`
  - `status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'grace_period', 'expired', 'cancelled', 'superseded'))`
  - `source text NOT NULL DEFAULT 'system_default' CHECK (source IN ('system_default', 'payment', 'admin_grant', 'migration_grandfather'))`
  - `starts_at timestamptz NOT NULL DEFAULT timezone('utc', now())`
  - `expires_at timestamptz DEFAULT NULL` — `NULL` cho gói `free` vô thời hạn
  - `grace_until timestamptz DEFAULT NULL` — Thời điểm kết thúc ân hạn nếu có
  - `last_order_id uuid DEFAULT NULL` — Liên kết tới đơn thanh toán kích hoạt gần nhất
  - `created_at timestamptz NOT NULL`, `updated_at timestamptz NOT NULL`
  - **Check:** `CHECK (expires_at IS NULL OR expires_at > starts_at)`
- **Indexes quan trọng:**
  - `uq_user_subscriptions_one_active`: `CREATE UNIQUE INDEX ON public.user_subscriptions (user_id) WHERE status IN ('active', 'grace_period')` — Đảm bảo mỗi giáo viên chỉ có **tối đa 1 gói hiệu lực** tại một thời điểm!
  - `idx_user_subscriptions_expires`: `(status, expires_at)` — Phục vụ job quét nhắc hết hạn và chuyển trạng thái.

### 4.4. `public.subscription_audit_log` (Nhật ký bất biến thay đổi gói)
- **Các cột chính:**
  - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
  - `user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE`
  - `subscription_id uuid REFERENCES public.user_subscriptions(id) ON DELETE SET NULL`
  - `actor_type text NOT NULL CHECK (actor_type IN ('system', 'payment_webhook', 'admin'))`
  - `actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL`
  - `action text NOT NULL CHECK (action IN ('init_free', 'upgrade', 'renew', 'downgrade', 'expire', 'admin_adjust', 'cancel'))`
  - `previous_plan_code text`, `new_plan_code text NOT NULL`
  - `previous_expires_at timestamptz`, `new_expires_at timestamptz`
  - `related_order_id uuid`, `reason text NOT NULL`
  - `metadata jsonb NOT NULL DEFAULT '{}'::jsonb`
  - `created_at timestamptz NOT NULL`
- **Index:** `(user_id, created_at DESC)`, `(created_at DESC)`.

### 4.5. `public.payment_orders` (Đơn đăng ký mua / gia hạn gói)
- **Các cột chính:**
  - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
  - `order_code text NOT NULL UNIQUE` — Mã đơn ngắn không đoán được (VD: `EF261120A8F3K2`) dùng cho nội dung chuyển khoản VietQR
  - `user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT` — Dùng `RESTRICT` để bảo vệ lịch sử tài chính!
  - `plan_code text NOT NULL REFERENCES public.subscription_plans(code) ON DELETE RESTRICT`
  - `billing_cycle text NOT NULL CHECK (billing_cycle IN ('monthly', 'yearly'))`
  - `amount_vnd integer NOT NULL CHECK (amount_vnd > 0)` — Giá lấy từ `subscription_plans` phía server tại thời điểm tạo đơn
  - `currency text NOT NULL DEFAULT 'VND'`
  - `provider text NOT NULL CHECK (provider IN ('payos', 'sepay', 'vnpay', 'momo', 'manual_transfer'))`
  - `provider_order_id text` — Mã tham chiếu phía cổng thanh toán
  - `status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed', 'expired', 'cancelled', 'mismatch_review', 'refunded'))`
  - `checkout_url text`, `qr_payload text`
  - `paid_amount_vnd integer`, `paid_at timestamptz`, `expires_at timestamptz NOT NULL`
  - `metadata jsonb NOT NULL DEFAULT '{}'::jsonb`
  - `created_at timestamptz NOT NULL`, `updated_at timestamptz NOT NULL`
- **Indexes:** `(user_id, created_at DESC)`, `(status, created_at DESC)`, `UNIQUE (provider, provider_order_id) WHERE provider_order_id IS NOT NULL`.

### 4.6. `public.payment_events` (Nhật ký Webhook & Chống xử lý trùng)
- **Các cột chính:**
  - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
  - `provider text NOT NULL`
  - `provider_event_id text NOT NULL` — Mã giao dịch / event duy nhất từ cổng thanh toán
  - `order_id uuid REFERENCES public.payment_orders(id) ON DELETE SET NULL`
  - `order_code text`
  - `event_type text NOT NULL`
  - `signature_valid boolean NOT NULL DEFAULT false`
  - `processing_status text NOT NULL DEFAULT 'received' CHECK (processing_status IN ('received', 'processed', 'ignored_duplicate', 'failed', 'rejected_signature'))`
  - `error_message text`
  - `raw_payload jsonb NOT NULL`
  - `received_at timestamptz NOT NULL DEFAULT timezone('utc', now())`
  - `processed_at timestamptz`
  - **Constraint chống xử lý trùng (Idempotency):** `UNIQUE (provider, provider_event_id)`.
- **Index:** `(order_id, received_at DESC)`, `(processing_status, received_at DESC)`.

### 4.7. `public.ai_usage` (Theo dõi lượt sử dụng AI & Kiểm soát chi phí)
- **Các cột chính:**
  - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
  - `user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE`
  - `plan_code text NOT NULL REFERENCES public.subscription_plans(code) ON DELETE RESTRICT`
  - `feature_code text NOT NULL` — Ví dụ `lesson_plan.create_period`, `lecture.generate`
  - `status text NOT NULL CHECK (status IN ('reserved', 'succeeded', 'failed', 'refunded'))`
  - `units_consumed integer NOT NULL DEFAULT 1 CHECK (units_consumed >= 0)` — Trọng số lượt (thường là 1; kế hoạch tuần có thể cấu hình 1–2)
  - `model_name text` — Ví dụ `gemini-2.5-flash`
  - `input_tokens integer DEFAULT 0`, `output_tokens integer DEFAULT 0`
  - `estimated_cost_usd numeric(10,6) DEFAULT 0`
  - `latency_ms integer`, `error_code text`
  - `material_id uuid DEFAULT NULL` — Tham chiếu tới bản nháp tạo ra (nếu có)
  - `usage_date date NOT NULL DEFAULT (timezone('Asia/Ho_Chi_Minh', now()))::date` — Tính hạn mức ngày theo múi giờ Việt Nam!
  - `usage_month text NOT NULL DEFAULT to_char(timezone('Asia/Ho_Chi_Minh', now()), 'YYYY-MM')` — Tính hạn mức tháng nhanh, không cần hàm scan full bảng
  - `created_at timestamptz NOT NULL DEFAULT timezone('utc', now())`
- **Indexes:**
  - `idx_ai_usage_user_month ON public.ai_usage (user_id, usage_month) WHERE status IN ('reserved', 'succeeded')`
  - `idx_ai_usage_user_date ON public.ai_usage (user_id, usage_date) WHERE status IN ('reserved', 'succeeded')`
  - `idx_ai_usage_created ON public.ai_usage (created_at DESC)` (cho báo cáo Admin).

### 4.8. `public.teacher_materials` (Học liệu cá nhân: Giáo án, Kế hoạch tuần, Thuyết giảng, Hỏi đáp nhanh)
- **Các cột chính:**
  - `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`
  - `teacher_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE`
  - `material_type text NOT NULL CHECK (material_type IN ('lesson_plan_period', 'lesson_plan_weekly', 'lecture_script', 'quick_questions'))`
  - `title text NOT NULL`
  - `education_level text CHECK (education_level IS NULL OR education_level IN ('primary', 'lower_secondary', 'upper_secondary'))`
  - `grade text NOT NULL CHECK (grade ~ '^([1-9]|1[0-2])$')`
  - `subject text NOT NULL`
  - `textbook text DEFAULT 'Chung'`
  - `week_number integer CHECK (week_number IS NULL OR (week_number >= 1 AND week_number <= 40))`
  - `period_count integer DEFAULT 1 CHECK (period_count >= 1)`
  - `status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'confirmed', 'archived'))`
  - `source_mode text NOT NULL DEFAULT 'manual' CHECK (source_mode IN ('manual', 'ai_assisted', 'duplicated'))`
  - `input_params jsonb NOT NULL DEFAULT '{}'::jsonb` — Yêu cầu đầu vào của giáo viên (YCCĐ, phương pháp, số câu...)
  - `content_json jsonb NOT NULL DEFAULT '{}'::jsonb` — Cấu trúc nội dung chuẩn hóa để chỉnh sửa & xuất Word/PDF
  - `revision integer NOT NULL DEFAULT 1 CHECK (revision >= 1)`
  - `parent_material_id uuid REFERENCES public.teacher_materials(id) ON DELETE SET NULL` — Khi sao chép giáo án
  - `confirmed_at timestamptz DEFAULT NULL` — Mốc giáo viên xác nhận sau khi rà soát nội dung AI
  - `created_at timestamptz NOT NULL`, `updated_at timestamptz NOT NULL`
- **Indexes:**
  - `idx_teacher_materials_owner_type ON public.teacher_materials (teacher_id, material_type, updated_at DESC)`
  - `idx_teacher_materials_filter ON public.teacher_materials (teacher_id, grade, subject, status)`
- **Trigger:** Tái sử dụng `public.handle_updated_at()` và `public.prevent_teacher_id_tamper()` (chống đổi `teacher_id`).

### 4.9. `public.material_versions` *(Hoãn triển khai sang Phase 03)*
- Lưu snapshot lịch sử trước mỗi lần xác nhận hoặc sửa lớn: `(id uuid, material_id uuid FK, teacher_id uuid, version_number int, snapshot_content jsonb, change_note text, created_at timestamptz)`.
- Chỉ kích hoạt khi phân hệ chỉnh sửa giáo án BASIC chính thức lên sóng.

---

## 5. THIẾT KẾ PHÂN QUYỀN RLS & BẢO MẬT POSTGRESQL

| Bảng | `anon` | `authenticated` (Giáo viên) | Admin (`public.is_admin()`) | Edge Functions (`service_role`) |
|:---|:---:|:---|:---|:---|
| `subscription_plans` | `SELECT` (chỉ dòng `is_public = true` cho trang Pricing công khai) | `SELECT` (`is_public = true`) | `SELECT` + chỉnh sửa qua RPC có audit | Toàn quyền |
| `plan_features` | `SELECT` (chỉ gói `is_public = true`) | `SELECT` | `SELECT` + chỉnh sửa qua RPC | Toàn quyền |
| `user_subscriptions` | **Cấm hoàn toàn** | **CHỈ `SELECT`** (`auth.uid() = user_id`). **CẤM `INSERT/UPDATE/DELETE`** | `SELECT` toàn bộ; điều chỉnh gói bắt buộc qua `rpc_admin_adjust_subscription` (ghi `subscription_audit_log`) | Toàn quyền kích hoạt/gia hạn |
| `subscription_audit_log` | **Cấm hoàn toàn** | **CHỈ `SELECT`** log của chính mình (tùy chọn) hoặc cấm hoàn toàn | **CHỈ `SELECT`** (bất biến – không `UPDATE/DELETE`) | `INSERT` |
| `payment_orders` | **Cấm hoàn toàn** | **CHỈ `SELECT`** (`auth.uid() = user_id`). **CẤM `INSERT/UPDATE/DELETE`** | **CHỈ `SELECT`** (cấm sửa trực tiếp!) | `INSERT` / `UPDATE` trạng thái |
| `payment_events` | **Cấm hoàn toàn** | **Cấm hoàn toàn** | **CHỈ `SELECT`** (phục vụ kiểm tra giao dịch lỗi) | `INSERT` / `UPDATE` trạng thái xử lý |
| `ai_usage` | **Cấm hoàn toàn** | **CHỈ `SELECT`** (`auth.uid() = user_id`). **CẤM `INSERT/UPDATE/DELETE`** | **CHỈ `SELECT`** (thống kê) | `INSERT` / `UPDATE` qua RPC giữ chỗ & quyết toán |
| `teacher_materials` | **Cấm hoàn toàn** | `SELECT/INSERT/UPDATE/DELETE` dòng của chính mình (`auth.uid() = teacher_id`); trigger khóa `teacher_id` | Không truy cập học liệu riêng tư của giáo viên | Hỗ trợ lưu bản nháp AI thay mặt user sau khi xác thực JWT |

### Chống lỗ hổng tự nâng gói (Anti-Tampering Guarantees)
1. Không đặt bất kỳ trường nào liên quan đến gói (`plan_code`, `is_premium`, `ai_quota`) trên bảng `public.profiles` hay `auth.users.raw_user_meta_data` (nơi người dùng có thể gọi `supabase.auth.updateUser()` hoặc `UPDATE profiles`).
2. Thu hồi tường minh `REVOKE INSERT, UPDATE, DELETE ON public.user_subscriptions, public.payment_orders, public.payment_events, public.ai_usage, public.subscription_audit_log FROM authenticated, anon, PUBLIC;`.

---

## 6. KẾ HOẠCH MIGRATION AN TOÀN & ROLLBACK (DÀNH CHO PHASE 02)

### 6.1. Nguyên tắc thi công Migration (Additive Only)
1. Toàn bộ SQL Phase 02 chỉ sử dụng `CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, `INSERT ... ON CONFLICT DO NOTHING` cho dữ liệu seed 3 gói (`free`, `basic`, `plus`).
2. **Không sửa đổi** bất kỳ cột, constraint, RLS hay dữ liệu nào của các bảng V1 (`profiles`, `teacher_classes`, `class_students`, `exam_sets`, `question_bank`, `exam_papers`, `teacher_feedback`).
3. **Không DROP/recreate** trigger `on_auth_user_created` trên `auth.users`. Nếu cần tự động gán gói `free` cho người dùng mới:
   - Cách an toàn nhất (Zero Risk cho luồng đăng ký): **Lazy fallback ở RPC/Backend** — nếu một `user_id` chưa có dòng trong `user_subscriptions`, hàm `rpc_get_my_entitlements()` và Edge Functions mặc định coi là gói `free` (hoặc tạo dòng `free` idempotent ngoài luồng đăng ký Auth). Nhờ đó **không bao giờ có nguy cơ lỗi trigger làm sập đăng ký tài khoản mới!**
4. **Backfill người dùng cũ (Phase 02):** Chạy một lệnh `INSERT INTO public.user_subscriptions (user_id, plan_code, status, source) SELECT id, 'free', 'active', 'migration_grandfather' FROM auth.users ON CONFLICT DO NOTHING;` (chỉ thực hiện sau khi chủ dự án duyệt chính sách chuyển đổi).

### 6.2. Kế hoạch Rollback An toàn
- Vì Phase 02 hoàn toàn tách biệt bằng bảng mới và không sửa cấu trúc bảng V1:
  - **Mức 1 (Rollback ứng dụng – 0 rủi ro dữ liệu):** Tắt feature flag đọc `user_subscriptions` trên frontend/Edge Functions; ứng dụng EduFlow V1 tiếp tục chạy 100% bình thường như trước migration.
  - **Mức 2 (Gỡ bỏ schema V2 khi chưa có dữ liệu thanh toán thật):** Chỉ khi kiểm tra `SELECT count(*) FROM public.payment_orders` bằng `0`, quản trị viên mới có thể gỡ policy/RPC/bảng V2 theo thứ tự ngược khóa ngoại. Khi đã có giao dịch thật, **tuyệt đối không DROP `payment_orders`, `payment_events`, `subscription_audit_log`**.

### 6.3. Đánh giá tác động lên dữ liệu đang có
- **`profiles`, `teacher_classes`, `class_students`, `exam_sets`, `question_bank`, `exam_papers`, `teacher_feedback`, `eduflow-exam-vault`:** **0% tác động** (không khóa bảng kéo dài, không ghi đè dữ liệu, không đổi tên cột, tương thích ngược hoàn toàn với bản V1 đang chạy trên Vercel).
