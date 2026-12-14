# EDUFLOW V2 – BÁO CÁO NGHIỆM THU: GÓI NHÓM, THANH TOÁN PAYOS & HẠN MỨC AI

- **Ngày:** 14/12/2026 · **Phạm vi:** `eduflow-web` (git `main`), `eduflow-bank-admin` (không git) · **Supabase:** `xjwzlynfkjnzuwuwgvgt`
- **Kết luận trung thực:** mã nguồn, SQL và kiểm thử cục bộ **hoàn thành**; **Production chưa thay đổi** (chưa chạy Migration 17, chưa deploy, chưa push, chưa mở bán). Definition of Done về vận hành thực tế **chưa đạt** cho tới khi hoàn tất `EDUFLOW_GROUP_SUBSCRIPTION_NEXT_ACTION.md`.

## 1. Kiến trúc thương mại hiện tại (đã kiểm chứng từ mã nguồn)

`subscription_plans` (free/basic/plus) · `user_subscriptions` (1 bản ghi hiện hành/user) · `payment_orders` (snapshot, idempotency, proration) · `subscription_paid_segments` (giá trị thực trả để khấu trừ) · `payment_events` (chống webhook trùng) · `subscription_order_activations` (kích hoạt 1 lần) · `ai_usage` (reserve → succeeded/refunded) · `payment_test_allowlist`, `system_settings.order_creation_enabled`, `is_purchasable`, `purchasable_cycles`, Secret `PAYMENTS_ENABLED`. Edge: `payment-checkout`, `payment-status`, `payment-webhook` (HMAC), `ai-teaching-assistant`, `generate-exam`, `trial-claim`.

## 2. Lỗi đã phát hiện

| # | Lỗi | Mức | Xử lý |
|---|---|---|---|
| 1 | `rpc_activate_paid_subscription` (Mig 14) chứa nhầm câu `INSERT … SELECT` backfill **toàn bảng** trong thân hàm → mỗi lần kích hoạt quét toàn bộ subscription và có thể sinh phân đoạn ngoài ý muốn | Cao | Viết lại hàm (Mig 17); test A10 |
| 2 | Đơn **nâng cấp** (chỉ PLUS có luồng này) hết hạn sau 30 phút; chuyển khoản chậm → `late_payment` → `mismatch_review`, **không kích hoạt** dù khách đã trả | Cao (nghi là nguyên nhân lỗi PLUS) | Tăng lên 60 phút; cần dữ liệu D1/D5 để xác nhận |
| 3 | Allowlist đếm cả đơn `pending` đã quá hạn (chưa được đánh dấu `expired`) → báo giá trả `TEST_ALLOWLIST_LIMIT_REACHED` / "Chưa mở thanh toán" sau vài lần thử | Trung bình | Chỉ đếm pending còn hạn (Mig 17) |
| 4 | `payment-checkout`: `FREE_DOWNGRADE_NOT_SUPPORTED` không bao giờ khớp; `TEST_ALLOWLIST_LIMIT_REACHED` báo nhầm "quá nhiều đơn" | Thấp | Module `checkoutErrors.ts` + Deno test |
| 5 | Báo giá `checkout_allowed = true` dù có đơn xung đột đang chờ → nút sáng rồi tạo đơn lỗi | Thấp | `checkout_allowed` tính cả `has_pending_conflict` |
| 6 | `admin_upsert_payment_allowlist` cho phép tối đa 100 đơn nhưng bảng CHECK ≤ 10 → lỗi 23514 | Thấp | RPC + form Admin giới hạn 10 |
| 7 | Lỗi RPC thô (tên bảng/hàm) có thể hiện cho khách qua `payment-checkout` | Thấp | Chỉ trả thông điệp tiếng Việt |

## 3. Nguyên nhân lỗi thanh toán PLUS

Không thể truy vấn trực tiếp Production (máy không có Supabase CLI / access token), nên **chưa kết luận chắc chắn**. Dựa trên mã nguồn, các nguyên nhân khả dĩ chỉ ảnh hưởng PLUS: (#2) đơn nâng cấp hết hạn 30 phút, (#3) allowlist bị đếm đơn quá hạn, (#5) nút thanh toán sáng khi còn đơn nâng cấp chờ, cùng (#1) side-effect trong kích hoạt. Đã sửa cả bốn. **Cần chạy `phase17_00_plus_payment_diagnostics_readonly.sql`** để xác nhận nguyên nhân thực tế (D1 `paid_after_expiry`, D2 `activation_error_code`, D4 `stale_pending_counted`, D5).

## 4–5. Cách khắc phục & bảng giá cuối

Khắc phục: §2. Bảng giá (Database là nguồn duy nhất): FREE 0 · BASIC 99.000/199.000/899.000 · PLUS 199.000/399.000/1.899.000 (giữ nguyên) · **BASIC nhóm 139.000/329.000/1.199.000** · **PLUS nhóm 249.000/599.000/2.199.000** (giá cố định cả nhóm, tối đa 3 tài khoản).

## 6–7. Thiết kế gói nhóm & membership

Gói nhóm = subscription phạm vi `group` của chủ nhóm; thành viên hưởng quyền qua `subscription_groups.subscription_id`. Tối đa 3 tài khoản (1 chủ + 2), 1 nhóm hoạt động / tài khoản (UNIQUE). Mời bằng liên kết hoặc email EduFlow: token 244 bit, chỉ lưu SHA-256, 72 giờ, 1 lần, thu hồi được, kiểm tra email nếu có. Chống bán lại chỗ: tối đa 3 lần xóa thành viên/30 ngày/nhóm, 2 lần tham gia nhóm/30 ngày/tài khoản, chờ 24 giờ mới vào lại nhóm cũ, tối đa 10 lời mời/ngày (cấu hình `system_settings.group_membership_policy`). Không chia sẻ lớp/học sinh/tài liệu; RLS nghiệp vụ không đổi. Nhóm hết hạn: giữ dữ liệu, gia hạn dùng lại nhóm cũ.

## 8–9. Migration & RLS

`supabase/migrations/proposed/20261214_17_v2_group_subscriptions_and_shared_ai_quota.sql` – chi tiết `EDUFLOW_GROUP_SUBSCRIPTION_DATABASE.md`. 5 bảng mới RLS bật; người dùng không ghi trực tiếp; lời mời không ai đọc trực tiếp; 34 hàm mới đều `REVOKE` khỏi PUBLIC/anon. **NOT RUN trên Production; RUN trên PostgreSQL 17 (PGlite).**

## 10–12. Entitlement, AI quota, chống lạm dụng

Một bộ xác định quyền lợi (`fn_v2_entitlement_core`): cá nhân → override → thành viên nhóm (chỉ khi cấp cao hơn) → trial; hòa cấp ưu tiên cá nhân; một nguồn quota/request. Quota nhóm nhiều lớp (thành viên ngày/tháng, nhóm ngày/tháng, rate limit thành viên/nhóm, đồng thời, theo công cụ) trong transaction có khóa. Không reset khi rời/vào lại/xóa/thêm/gia hạn sớm/nâng cấp. Quota: `EDUFLOW_GROUP_SUBSCRIPTION_QUOTA_POLICY.md` – PLUS nhóm **phương án A (300/tháng, 50/ngày) do chủ dự án chọn 14/12/2026**; BASIC nhóm 80/16. Các kịch bản lạm dụng trong yêu cầu §XX đều có kiểm tra phía máy chủ (test C14–C22, D1–D12, E2, E7, E16, F3).

## 13–17. Pricing, proration, payOS, checkout, activation

Báo giá máy chủ có `quote_id`, `quote_valid_until`, `pricing_version`, phạm vi, số chỗ, khấu trừ, số tiền cuối, hạn dự kiến. Client chỉ gửi lựa chọn + số tiền đang xem để phát hiện `QUOTE_CHANGED`. Ma trận 14 luồng: `EDUFLOW_GROUP_SUBSCRIPTION_PAYMENT_POLICY.md`. Webhook & payment-status dùng chung kích hoạt idempotent. Chặn tạo đơn mới khi có giao dịch cần đối soát. Checkout hiển thị gói, phạm vi, số chỗ, chu kỳ, giá gốc, ưu đãi, khấu trừ, tổng, hạn dự kiến, QR, trạng thái; mua nhóm xong chuyển "Nhóm của tôi".

## 18–19. Group Management & Admin

Web: mục **Nhóm của tôi** (sidebar + mobile): chủ nhóm – đổi tên, mời (link sao chép), hủy lời mời, xóa thành viên có xác nhận, gia hạn/nâng cấp, quota nhóm/thành viên; thành viên – thông tin nhóm, quota của mình, rời nhóm. Admin: mục **Gói nhóm** – cấu hình giá/quota/rate limit/đồng thời/số chỗ ≤ 3/mở bán/chu kỳ/duyệt quota (có lý do + audit), danh sách nhóm (tìm kiếm, lọc), chi tiết (thành viên, usage, lời mời, lịch sử, đơn), quota riêng, tạm khóa/mở lại, usage AI tháng (token, lỗi, hoàn lượt có chi phí – ghi rõ là ước tính); Allowlist thêm phạm vi Cá nhân/Nhóm; Đơn hàng lọc Cá nhân/Nhóm + nhãn NHÓM.

## 20–24. Kiểm thử

| Hạng mục | Kết quả |
|---|---|
| Unit Web (vitest) | PASS 563/563 (60 file; +11 mới) |
| Unit Admin | PASS 187/187 (22 file; +8 mới) |
| Edge (Deno) | PASS check 6/6, test 15/15 |
| Integration SQL (PGlite, phiên `authenticated` thật) | PASS 81/81 |
| TypeScript / Build Web & Admin | PASS |
| Lint Web | FAIL – 2 lỗi có sẵn (`LectureEditor.tsx`), không do thay đổi này |
| E2E đăng nhập (Playwright/thực tế) | NOT RUN – dự án không có Playwright; cần Migration 17 trên Cloud |
| Đồng thời nhiều kết nối thật | NOT RUN (PGlite 1 kết nối); mô phỏng tuần tự "chỗ cuối"/"lượt cuối" PASS; khóa bằng `FOR UPDATE`/advisory lock |
| Bảo mật/RLS | PASS trên PGlite (C14–C22, Q7–Q9); Production NOT RUN |
| npm audit | FAIL (có sẵn): web 9, Admin 8 lỗ hổng bắc cầu |

## 25. Ảnh giao diện

`docs/screenshots/group_pricing_desktop.jpg`, `docs/screenshots/group_pricing_mobile.jpg` – bảng giá chế độ Nhóm (dữ liệu nhóm **mock trong trình duyệt** vì Production chưa có bảng; không mock thì hiển thị "Gói nhóm sắp ra mắt"). Checkout/Nhóm của tôi/Admin: NOT RUN trên trình duyệt (cần đăng nhập + Migration 17).

## 26. Ảnh hưởng khách hàng cũ

Không đổi giá/quota/thời hạn/đơn cũ/usage; subscription cũ mặc định phạm vi cá nhân; allowlist và voucher cũ chỉ áp dụng cá nhân; rate limit cá nhân tắt. Frontend & Edge mới tương thích DB trước Migration 17 cho gói cá nhân.

## 27. Chưa kiểm thử

Giao dịch payOS thật; webhook thật; E2E đăng nhập; Tablet/PWA; đồng thời nhiều kết nối; chi phí AI thực theo hóa đơn.

## 28–32. Thao tác Supabase, Edge Functions, backup, release, rollback

Toàn bộ trong `EDUFLOW_GROUP_SUBSCRIPTION_NEXT_ACTION.md`: (0) duyệt chính sách → (1) chẩn đoán PLUS → (2) backup + preflight → (3) chạy Migration 17 → (4) postcheck → (5) deploy `ai-teaching-assistant`, `generate-exam`, `payment-checkout`, `payment-status` → (6) push web, chạy Admin → (7) UAT có kiểm soát (giao dịch thật cần duyệt) → (8) đồng bộ lịch sử migration nếu cho phép → (9) mở bán. Rollback/forward-fix: `EDUFLOW_GROUP_SUBSCRIPTION_DATABASE.md` §7.

## 33. File đã tạo / chỉnh sửa

Xem `EDUFLOW_GROUP_SUBSCRIPTION_PROGRESS.md` (danh sách đầy đủ Web + Admin).

## 34. Git commit

`cb9a120` (DB/Edge/SQL tests), `b04f105` (Web), commit tài liệu kế tiếp (xem `git log`). Chưa push. Admin không có git.
