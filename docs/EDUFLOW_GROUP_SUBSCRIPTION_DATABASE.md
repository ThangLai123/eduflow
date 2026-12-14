# EduFlow V2 – Migration 17: Gói nhóm & hạn mức AI dùng chung

- **File:** `supabase/migrations/proposed/20261214_17_v2_group_subscriptions_and_shared_ai_quota.sql` (≈3.700 dòng, một transaction `BEGIN … COMMIT`).
- **Project:** `xjwzlynfkjnzuwuwgvgt` (EduFlow V2). Không dùng project EduFlow AI mới.
- **Phụ thuộc:** Migration 01 → 16 đã áp dụng (kiểm tra bằng `phase17_01_preflight_readonly.sql [P2][P3]`).
- **Trạng thái:** **NOT RUN trên Production.** Đã chạy thật trên PostgreSQL 17 (PGlite) cùng toàn bộ migration 01→16: 81/81 kịch bản PASS (`npm run test:sql`).
- Thứ tự số: local có 01–11, 13–16 (12 nằm trong `proposed/` – chỉ index hiệu năng). File mới đặt **17**. Sau khi chạy Production thành công mới chuyển từ `proposed/` sang `migrations/` (giống quy ước Migration 14–16).

## 1. Bảng mới

| Bảng | Mục đích | Khóa / ràng buộc chính |
|---|---|---|
| `subscription_group_plans` | Giá 3 chu kỳ, số chỗ (1–3), quota nhóm + thành viên, rate limit, đồng thời, mở bán, duyệt quota, `config_version` | PK `plan_id` → `subscription_plans`; CHECK giá ≥ 2.000, seat 1–3, member ≤ group, daily ≤ monthly |
| `subscription_groups` | Nhóm: chủ nhóm, tên, cấp gói, `subscription_id` hiện hành, `status` (active/suspended/archived), `quota_override` | UNIQUE 1 nhóm chưa lưu trữ / chủ nhóm |
| `subscription_group_members` | Lịch sử thành viên (owner/member, active/removed/left) | UNIQUE partial `(user_id) WHERE status='active'` → 1 nhóm hoạt động / tài khoản |
| `subscription_group_invitations` | Lời mời: **chỉ lưu SHA-256 token**, email tùy chọn, hạn, trạng thái | UNIQUE `token_hash`; CHECK email chuẩn hóa |
| `subscription_group_events` | Nhật ký bất biến nhóm/thành viên/lời mời/Admin | append-only (không cấp UPDATE/DELETE) |

## 2. Cột mới (additive, không đổi dữ liệu cũ)

| Bảng | Cột | Mặc định | Ghi chú |
|---|---|---|---|
| `user_subscriptions` | `subscription_scope`, `group_id`, `limits_snapshot` | `personal`, NULL, `{}` | CHECK `(scope='group') = (group_id IS NOT NULL)` |
| `payment_orders` | `subscription_scope`, `group_id`, `seat_limit` | `personal`, NULL, 1 | Snapshot phạm vi |
| `ai_usage` | `quota_source`, `group_id` | NULL, NULL | Dòng cũ giữ NULL → tính như trước |
| `payment_test_allowlist` | `allowed_scopes` | `{personal}` | Allowlist hiện có chỉ áp dụng cá nhân |
| `promotions` | `applicable_scopes` | `{personal}` | Voucher cũ không áp vào gói nhóm |
| `system_settings` | khóa mới `group_membership_policy`, `ai_personal_rate_limits` | seed an toàn | `ai_personal_rate_limits.enabled = false` |
| `admin_activity_logs` | CHECK module thêm `groups` | – | |

## 3. Hàm / RPC

Nội bộ (chỉ `service_role`): `fn_v2_group_state`, `fn_v2_entitlement_core` (**bộ xác định quyền lợi duy nhất**), `fn_v2_group_policy`, `fn_v2_hash_invite_token`, `fn_v2_log_group_event`, `fn_v2_check_checkout_permission_v2`, `fn_v2_compute_subscription_quote`.

Thay thế giữ nguyên chữ ký: `fn_v2_resolve_effective_entitlement` (30 cột – mọi hàm cũ tự nhận quyền nhóm), `rpc_reserve_ai_quota`, `get_my_ai_usage`, `fn_v2_compute_upgrade_proration` (wrapper phạm vi cá nhân), `get_my_checkout_eligibility`, `rpc_activate_paid_subscription` (**sửa lỗi: bỏ câu INSERT backfill toàn bảng bị dán nhầm trong thân hàm Migration 14**).

Đổi chữ ký (DROP + CREATE, tham số mới có mặc định → lời gọi cũ vẫn chạy): `get_my_upgrade_quote(+p_scope)`, `create_subscription_order(+p_scope, +p_expected_amount_vnd)`, `admin_upsert_payment_allowlist(+p_allowed_scopes)`, `admin_list_payment_allowlist` (+cột), `admin_list_payment_orders(+p_scope, +cột)`.

Giáo viên (`authenticated`, tự kiểm `auth.uid()`): `get_my_quota_status`, `get_my_group`, `rename_my_group`, `create_group_invitation`, `revoke_group_invitation`, `preview_group_invitation`, `accept_group_invitation`, `decline_group_invitation`, `remove_group_member`, `leave_my_group`.

Admin (`is_admin()` + `admin_activity_logs`): `admin_update_group_plan`, `admin_list_subscription_groups`, `admin_get_subscription_group`, `admin_set_group_quota_override`, `admin_set_group_status`, `admin_get_ai_usage_overview`.

## 4. RLS & GRANT

- 5 bảng mới bật RLS; `REVOKE ALL` khỏi `PUBLIC/anon/authenticated` (Supabase mặc định cấp quyền cho bảng/hàm mới – đã thu hồi tường minh cả 34 hàm).
- `subscription_group_plans`: SELECT công khai (giá là thông tin công khai).
- `subscription_groups`, `members`, `events`: chỉ SELECT cho Admin (policy `is_admin()`); người dùng đọc qua RPC.
- `subscription_group_invitations`: **không** cấp SELECT cho ai ngoài `service_role`.
- Người dùng không có INSERT/UPDATE/DELETE trên bất kỳ bảng mới nào. Không đổi RLS dữ liệu nghiệp vụ (lớp, học sinh, tài liệu).

## 5. Đồng thời & toàn vẹn

| Thao tác | Cơ chế |
|---|---|
| Chấp nhận lời mời / số chỗ | `SELECT … FOR UPDATE` hàng nhóm trước khi đếm thành viên; UNIQUE 1 nhóm/tài khoản |
| Giữ chỗ quota | `pg_advisory_xact_lock` theo user + theo nhóm; idempotency `(user_id, request_id)` |
| Tạo đơn | advisory lock user + idempotency key + UNIQUE 1 đơn nâng cấp pending |
| Kích hoạt | `FOR UPDATE` đơn + advisory lock user + UNIQUE activation/đơn + kiểm tra version |
| Tạo nhóm | UNIQUE 1 nhóm chưa lưu trữ / chủ nhóm, khóa hàng nhóm |

## 6. Ảnh hưởng dữ liệu hiện tại

Không UPDATE/DELETE dữ liệu khách hàng. Chỉ: thêm cột có mặc định, seed 2 dòng `subscription_group_plans`, 2 khóa `system_settings`, thay CHECK (mở rộng). Giá/quota cá nhân, đơn cũ, subscription cũ, usage cũ giữ nguyên (đã kiểm chứng trên PGlite: A1, A2, D13 + so sánh P/Q).

## 7. Backup, rollback, forward-fix

**Trước khi chạy:**
1. Supabase Dashboard → Database → Backups: xác nhận có bản backup hằng ngày gần nhất (hoặc PITR nếu gói hỗ trợ).
2. Chạy `phase17_01_preflight_readonly.sql`, **Export CSV** toàn bộ kết quả; riêng `[P9]` lưu thành file `prod_functions_before_mig17_YYYYMMDD.sql` (định nghĩa 11 hàm sẽ bị thay).

**Nếu migration lỗi giữa chừng:** toàn bộ trong 1 transaction → tự rollback, DB không đổi.

**Nếu cần tắt khẩn cấp sau khi chạy (không mất dữ liệu):**
```sql
-- Ngừng bán gói nhóm (đơn đã thanh toán vẫn được kích hoạt bình thường)
UPDATE public.subscription_group_plans SET is_purchasable = false;
```
Thu hồi allowlist nhóm: EduFlow Admin → Cài đặt → Allowlist → "Thu hồi" (có audit). Tạm khóa một nhóm: Admin → Gói nhóm → chọn nhóm → "Tạm khóa nhóm".

**Forward-fix hàm:** chạy lại `CREATE OR REPLACE` bản trong file backup `[P9]` cho hàm cần khôi phục. Không DROP bảng mới khi đã có nhóm/đơn nhóm (mất lịch sử). Rollback hoàn toàn chỉ an toàn khi `SELECT count(*) FROM subscription_groups` = 0 và không có `payment_orders.subscription_scope = 'group'`; khi đó (sau khi khôi phục 11 hàm từ backup và tạo lại 3 chữ ký RPC cũ) mới DROP các bảng/cột mới.

**Lịch sử migration:** chỉ đồng bộ sau khi `phase17_02_postcheck_readonly.sql` đạt và chủ dự án cho phép (xem `EDUFLOW_GROUP_SUBSCRIPTION_NEXT_ACTION.md`).
