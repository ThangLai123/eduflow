# EduFlow V2 – Kế hoạch nâng cấp gói nhóm, thanh toán payOS & hạn mức AI

Phạm vi: `D:\ToolNhapDiem\eduflow-web` (git `main`) và `D:\ToolNhapDiem\eduflow-bank-admin` (không có git, chạy cục bộ). Supabase `xjwzlynfkjnzuwuwgvgt`. **Không** chạm `D:\TroLyAIHoTroGV`.

## Kiến trúc đã chốt

- 3 cấp quyền lợi: `free` / `basic` / `plus` (`subscription_plans`, không đổi).
- Phạm vi: `personal` / `group` (`user_subscriptions.subscription_scope`). Gói nhóm = subscription phạm vi `group` **của chủ nhóm**; thành viên nhận quyền lợi qua `subscription_groups.subscription_id`.
- Giá & quota nhóm: `subscription_group_plans` (giá cố định cả nhóm, tối đa 3 tài khoản).
- Một bộ xác định quyền lợi duy nhất: `fn_v2_entitlement_core` (cá nhân → override → thành viên nhóm → trial). `fn_v2_resolve_effective_entitlement` giữ chữ ký cũ nên mọi RPC/RLS cũ tự hiểu quyền nhóm.
- Một engine quota: `rpc_reserve_ai_quota` (cùng chữ ký) – mọi endpoint AI máy chủ đã đi qua hàm này.
- Một đường kích hoạt: webhook + payment-status → `rpc_activate_paid_subscription` (idempotent).

## Giai đoạn

| Phase | Nội dung | Trạng thái |
|---|---|---|
| 01 Audit | Workspace, git, migration 01–16, Edge Functions, quota, proration, PLUS | Xong (Cloud: chỉ đọc qua tài liệu – máy không có Supabase CLI/token) |
| 02 Database | Migration 17 + SQL kiểm tra trước/sau + chính sách | Xong (NOT RUN Production) |
| 03 Group & Entitlement | Bảng nhóm, lời mời, membership, RPC, RLS | Xong (PGlite) |
| 04 AI Quota Engine | Quota nhóm/thành viên, rate limit, đồng thời, idempotency | Xong (PGlite) |
| 05 Payment Backend | Báo giá phạm vi, đơn, kích hoạt, allowlist, voucher theo phạm vi | Xong (PGlite + Deno) |
| 06 Website | Bảng giá Cá nhân/Nhóm, Checkout, Nhóm của tôi, lời mời | Xong (build + unit test; UI công khai kiểm tra trình duyệt) |
| 07 Admin | Gói nhóm, nhóm, quota riêng, allowlist phạm vi, lọc đơn | Xong (build + unit test) |
| 08 Integration | Toàn bộ test hồi quy | Xong cục bộ; E2E đăng nhập thật: BLOCKED (cần Migration 17 trên Cloud) |
| 09 Release | SQL, hướng dẫn, thứ tự deploy | Xong tài liệu; chờ chủ dự án |

Tài liệu liên quan: `…_DATABASE.md`, `…_PAYMENT_POLICY.md`, `…_QUOTA_POLICY.md`, `…_TEST_PLAN.md`, `…_PROGRESS.md`, `…_NEXT_ACTION.md`, báo cáo cuối `EDUFLOW_V2_GROUP_SUBSCRIPTION_PAYMENT_FINAL_REPORT.md`.
