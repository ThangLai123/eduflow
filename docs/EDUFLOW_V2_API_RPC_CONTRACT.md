# EDUFLOW V2 – PHASE 02A – API & DATABASE RPC CONTRACT

**Tài liệu:** `docs/EDUFLOW_V2_API_RPC_CONTRACT.md`  
**Nguồn SQL:** [20261120_03_v2_subscription_rpcs.sql](file:///d:/ToolNhapDiem/eduflow-web/supabase/migrations/20261120_03_v2_subscription_rpcs.sql)  
**Trạng thái:** Đặc tả hợp đồng chuẩn cho Phase 02B (Frontend Read-only Integration), Phase 03–04 (AI & Admin) và Phase 05 (Payment).

---

## 1. QUY TẮC BẢO MẬT CHUNG CHO MỌI RPC

- Mọi hàm `SECURITY DEFINER` đều cố định `SET search_path = public, pg_temp` và tham chiếu đầy đủ `public.<table_name>`.
- Mọi hàm đều thu hồi quyền `EXECUTE` khỏi `PUBLIC` và `anon` trước khi cấp có chọn lọc.
- **RPC dành cho giáo viên** tuyệt đối **không nhận tham số `user_id`** — định danh luôn lấy từ `auth.uid()` do Supabase JWT xác thực.
- **RPC dành cho quản trị viên** kiểm tra cứng `auth.uid() IS NOT NULL AND public.is_admin()` (từ bảng `public.admin_users`), tuyệt đối không dựa vào email hay `user_metadata`.
- **RPC giữ chỗ/quyết toán AI quota** chỉ cấp `EXECUTE` cho `service_role` (Supabase Edge Functions).

---

## 2. NHÓM RPC GIÁO VIÊN (`authenticated`)

### 2.1. `public.get_my_subscription()`
- **Cách gọi từ `supabase-js` (Phase 02B+):** `supabase.rpc('get_my_subscription')`
- **Tham số:** Không nhận tham số.
- **Hành vi:**
  - Nếu user chưa có bản ghi trong `user_subscriptions` → trả về gói `free`, `subscription_status = 'default_free'`, `is_fallback_free = true`.
  - Nếu đang `active` và còn hạn → trả đúng gói đó.
  - Nếu trong `grace_period` và chưa qua `grace_until` → giữ gói hiện tại kèm `in_grace_period = true`.
  - Nếu đã quá `expires_at` (và hết `grace_until` nếu có) → trả `effective_plan_code = 'free'`, `is_expired = true`.
- **Kiểu trả về (1 dòng):**
```ts
export interface MySubscriptionRpcRow {
  subscription_id: string | null;
  user_id: string;
  plan_id: string;
  plan_code: 'free' | 'basic' | 'plus';
  plan_name: string;
  tier_level: number;
  subscription_status: 'default_free' | 'active' | 'grace_period' | 'expired' | 'cancelled';
  effective_plan_code: 'free' | 'basic' | 'plus';
  billing_cycle: 'none' | 'monthly' | 'yearly' | 'custom';
  started_at: string | null;
  expires_at: string | null;
  grace_until: string | null;
  cancelled_at: string | null;
  is_fallback_free: boolean;
  is_expired: boolean;
  in_grace_period: boolean;
  ai_daily_limit: number;
  ai_monthly_limit: number;
}
```
- **Mã lỗi có thể gặp:** `28000` (`UNAUTHENTICATED` khi gọi không có JWT).

### 2.2. `public.get_my_entitlements()`
- **Cách gọi:** `supabase.rpc('get_my_entitlements')`
- **Tham số:** Không nhận tham số.
- **Hành vi:** Giải quyết gói hiệu lực (tái sử dụng `get_my_subscription()`) và trả mảng `feature_codes text[]` theo kế thừa lũy tiến (`tier_level <= effective_tier_level`, loại trừ quyền nào bị tắt tường minh ở tầng cao hơn).
- **Kiểu trả về (1 dòng):**
```ts
export interface MyEntitlementsRpcRow {
  user_id: string;
  effective_plan_code: 'free' | 'basic' | 'plus';
  effective_plan_name: string;
  tier_level: number;
  subscription_status: string;
  expires_at: string | null;
  is_fallback_free: boolean;
  is_expired: boolean;
  in_grace_period: boolean;
  ai_daily_limit: number;
  ai_monthly_limit: number;
  feature_codes: string[];
}
```

### 2.3. `public.get_my_ai_usage()`
- **Cách gọi:** `supabase.rpc('get_my_ai_usage')`
- **Tham số:** Không nhận tham số.
- **Hành vi:** Tính tổng `units_consumed` trong ngày (`usage_date`) và tháng (`usage_month`) theo múi giờ `Asia/Ho_Chi_Minh` cho các bản ghi `usage_status IN ('reserved', 'succeeded')`.
- **Kiểu trả về (1 dòng):**
```ts
export interface MyAiUsageRpcRow {
  user_id: string;
  effective_plan_code: 'free' | 'basic' | 'plus';
  quota_timezone: string; // 'Asia/Ho_Chi_Minh'
  usage_date: string;     // YYYY-MM-DD
  usage_month: string;    // YYYY-MM
  daily_limit: number;
  daily_used: number;
  daily_remaining: number;
  monthly_limit: number;
  monthly_used: number;
  monthly_remaining: number;
}
```

---

## 3. NHÓM RPC QUẢN TRỊ (`authenticated` + `public.is_admin()`)

### 3.1. `public.admin_assign_subscription(...)`
- **Signature:**
  ```sql
  public.admin_assign_subscription(
    p_target_user_id uuid,
    p_plan_code text,
    p_billing_cycle text DEFAULT 'custom',
    p_expires_at timestamptz DEFAULT NULL,
    p_reason text DEFAULT '',
    p_metadata jsonb DEFAULT '{}'::jsonb
  ) RETURNS public.user_subscriptions
  ```
- **Bảo vệ:** Kiểm tra `public.is_admin()`, bắt buộc `char_length(trim(p_reason)) >= 3`, dùng `pg_advisory_xact_lock` theo `p_target_user_id`, chuyển subscription `active`/`grace_period` cũ sang `cancelled` trước khi tạo mới, và ghi bắt buộc 1 dòng vào `public.subscription_audit_log`.
- **Mã lỗi:** `42501` (`FORBIDDEN_ADMIN_ONLY`), `P0002` (`USER_NOT_FOUND`), `22023` (`INVALID_PLAN` / `INVALID_EXPIRY` / `AUDIT_REASON_REQUIRED`).

### 3.2. `public.admin_change_subscription(...)`
- **Signature:**
  ```sql
  public.admin_change_subscription(
    p_target_user_id uuid,
    p_new_plan_code text DEFAULT NULL,
    p_new_status text DEFAULT NULL,
    p_new_expires_at timestamptz DEFAULT NULL,
    p_new_grace_until timestamptz DEFAULT NULL,
    p_reason text DEFAULT '',
    p_metadata jsonb DEFAULT '{}'::jsonb
  ) RETURNS public.user_subscriptions
  ```
- **Hành vi:** Nâng/hạ gói, gia hạn `expires_at`, bật `grace_period`, đánh dấu `expired` hoặc `cancelled`; tự động xác định `action` (`upgrade`, `downgrade`, `renew`, `grace_start`, `expire`, `cancel`, `admin_adjust`) và ghi `subscription_audit_log`.

### 3.3. `public.admin_update_plan_limits(...)`
- **Signature:**
  ```sql
  public.admin_update_plan_limits(
    p_plan_code text,
    p_ai_daily_limit integer,
    p_ai_monthly_limit integer,
    p_reason text
  ) RETURNS public.subscription_plans
  ```
- **Hành vi:** Cho phép Admin thay đổi hạn mức AI ngày/tháng trên DB mà không cần sửa code, có ghi `subscription_audit_log` với `action = 'plan_limit_update'`.

---

## 4. NHÓM RPC NỘI BỘ EDGE FUNCTIONS (`service_role` ONLY)

### 4.1. `public.rpc_reserve_ai_quota(...)`
- **Signature:** `(p_user_id uuid, p_feature_code text, p_request_id uuid, p_units integer DEFAULT 1, p_metadata jsonb DEFAULT '{}'::jsonb)`
- **Cơ chế chống Race Condition & Trùng Request:**
  1. Giữ khóa `pg_advisory_xact_lock(hashtextextended(p_user_id::text, 20260301))` trong suốt giao dịch.
  2. Kiểm tra `(p_user_id, p_request_id)` — nếu đã tồn tại, trả `reason_code = 'IDEMPOTENT_REPLAY'`, không trừ lượt lần 2.
  3. Xác định gói hiệu lực + kiểm tra `p_feature_code` thuộc gói.
  4. Đối chiếu `daily_used + p_units <= ai_daily_limit` và `monthly_used + p_units <= ai_monthly_limit`.
  5. Chèn bản ghi `usage_status = 'reserved'` và trả `allowed = true, reason_code = 'RESERVED'`.
- **Các giá trị `reason_code`:** `RESERVED`, `IDEMPOTENT_REPLAY`, `FEATURE_NOT_IN_PLAN`, `DAILY_QUOTA_EXCEEDED`, `MONTHLY_QUOTA_EXCEEDED`.

### 4.2. `public.rpc_finalize_ai_usage(...)`
- **Signature:** `(p_user_id uuid, p_request_id uuid, p_final_status text, p_metadata jsonb DEFAULT '{}'::jsonb)`
- **Hành vi:** Cập nhật `usage_status` từ `'reserved'` sang `'succeeded'` (tính lượt chính thức), `'failed'` hoặc `'refunded'` (tự động hoàn trả lượt vì tổng quota chỉ cộng `'reserved'` và `'succeeded'`).

---

## 5. TRUY VẤN REST TRỰC TIẾP QUA RLS (CHỈ CÁC BẢNG ĐƯỢC PHÉP)

| Bảng | Frontend Giáo viên (`authenticated`) | Frontend Công khai (`anon`) | Admin (`eduflow-bank-admin`) |
|:---|:---|:---|:---|
| `subscription_plans` | `SELECT` (`is_public = true`) | `SELECT` (`is_public = true`) | `SELECT` toàn bộ + cập nhật qua RPC |
| `plan_features` | `SELECT` | `SELECT` | `SELECT` toàn bộ |
| `user_subscriptions` | `SELECT` của mình (hoặc gọi `get_my_subscription`) | Không được phép | `SELECT` toàn bộ + sửa qua Admin RPC |
| `subscription_audit_log` | `SELECT` của mình | Không được phép | `SELECT` toàn bộ (chỉ đọc) |
| `payment_orders` | `SELECT` của mình | Không được phép | `SELECT` toàn bộ (chỉ đọc) |
| `payment_events` | **KHÔNG ĐƯỢC PHÉP** | Không được phép | `SELECT` toàn bộ (chỉ đọc) |
| `ai_usage` | `SELECT` của mình (hoặc gọi `get_my_ai_usage`) | Không được phép | `SELECT` toàn bộ (chỉ đọc) |
| `teacher_materials` | `SELECT / INSERT / UPDATE / DELETE` tài liệu của mình (`owner_user_id = auth.uid()`) | Không được phép | Không truy cập tài liệu riêng giáo viên |
