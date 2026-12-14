# EduFlow V2 – Tiến độ gói nhóm (cập nhật 14/12/2026)

## Trạng thái tổng

Mã nguồn & SQL: **hoàn thành cục bộ, đã kiểm thử**. Production: **chưa thay đổi gì** (không chạy SQL, không deploy, không push, không mở bán).

## Commit (eduflow-web, nhánh `main`, chưa push)

| Commit | Nội dung |
|---|---|
| `cb9a120` | Migration 17 (proposed), SQL tests PGlite, Edge: quota messages, checkout theo phạm vi, phân loại lỗi |
| `b04f105` | Web: bảng giá Cá nhân/Nhóm, checkout nhóm, Nhóm của tôi, lời mời |
| (commit tài liệu) | docs + SQL kiểm tra trước/sau + chẩn đoán PLUS + ảnh giao diện |

`eduflow-bank-admin` không có git → thay đổi nằm trực tiếp trong thư mục (danh sách file trong báo cáo cuối).

## File đã tạo / sửa

**Web – DB & Edge:** `supabase/migrations/proposed/20261214_17_v2_group_subscriptions_and_shared_ai_quota.sql`; `supabase/sql-verify/phase17_00_plus_payment_diagnostics_readonly.sql`, `phase17_01_preflight_readonly.sql`, `phase17_02_postcheck_readonly.sql`; `scripts/sql-tests/harness.mjs`, `test_m17_group_subscriptions.mjs`; `supabase/functions/_shared/quota/quotaReasons(.ts|_test.ts)`; `_shared/payment/checkoutErrors(.ts|_test.ts)`; sửa `payment-checkout`, `payment-status`, `ai-teaching-assistant`, `generate-exam`; `package.json` (+`test:sql`, +devDep `@electric-sql/pglite`).

**Web – Frontend:** mới `services/groupSubscriptionService.ts`, `utils/pricingMath.ts`, `components/subscription/GroupPricingSection.tsx`, `MyGroupView.tsx`, `utils/__tests__/groupSubscription.test.ts`; sửa `PricingView.tsx`, `SubscriptionCheckoutView.tsx`, `PaymentResultView.tsx`, `paymentOrderService.ts`, `types/paymentOrder.ts`, `types.ts`, `App.tsx`, `layout/AppSidebar.tsx`, `AppTopbar.tsx`, `mobile/MobileHeader.tsx`, `__tests__/subscriptionUpgradeProration.test.ts`.

**Admin:** mới `services/adminGroupService.ts`, `components/views/AdminGroupsView.tsx`, `services/__tests__/adminGroupService.test.ts`; sửa `App.tsx`, `types/index.ts`, `layout/AdminSidebar.tsx`, `AdminTopbar.tsx`, `services/adminCommerceService.ts`, `adminBusinessOpsService.ts`, `views/AdminSettingsView.tsx`, `views/AdminBusinessManagementView.tsx`, `__tests__/adminBusinessUpgrade.test.ts`.

## Kết quả kiểm thử

SQL 81/81 · Deno 15/15 + check 6/6 · Web 563/563 + build · Admin 187/187 + build. Chi tiết: `EDUFLOW_GROUP_SUBSCRIPTION_TEST_PLAN.md`.

## Blocker

1. Không có Supabase CLI/access token trên máy → không rà soát Cloud trực tiếp; đã chuẩn bị SQL chỉ đọc để chủ dự án chạy.
2. Chạy Migration 17, deploy Edge Functions, push Vercel – cần chủ dự án.
3. Duyệt các chính sách còn lại (`NEXT_ACTION.md` Công việc 0). Quota PLUS nhóm: **đã chọn A (300/50)**.
4. Giao dịch payOS thật – cần phê duyệt.

## Bước tiếp theo cho phiên Claude sau

1. Nhận kết quả D1–D5 (chẩn đoán PLUS) → xác nhận nguyên nhân thực tế, sửa nếu khác các lỗi đã phát hiện.
2. Nhận P/Q pre/post check → xác minh schema; được phép thì chuyển migration khỏi `proposed/`.
3. Quota PLUS nhóm đã chốt phương án A (300/50) – seed hiện tại khớp, không cần sửa migration.
4. E2E đăng nhập thật (Checkout nhóm, Nhóm của tôi, Admin Gói nhóm) trên Cloud sau migration.
