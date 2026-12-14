# EDUFLOW V2 – BÁO CÁO HOÀN THIỆN HỆ THỐNG (14/12/2026)

Trạng thái: PASS · FAIL · BLOCKED · NOT RUN. **Kết luận:** mã nguồn Web/Admin/Edge/SQL hoàn thiện và kiểm thử cục bộ; **gói nhóm chưa chạy được trên Production vì Migration 17 chưa được áp dụng** (bằng chứng §1). Hệ thống **chưa** đạt tiêu chí hoàn thành cuối cùng cho tới khi chủ dự án thực hiện §8.

> Ảnh giao diện chủ dự án nhắc tới **không có trong tin nhắn** (không nhận được tệp đính kèm) – nội dung được đối chiếu theo mô tả chữ.

## 1. Nguyên nhân "Gói nhóm sắp ra mắt" (có bằng chứng)

Request chỉ đọc bằng khóa công khai, đúng request website gửi (14/12/2026):

| Kiểm tra | Kết quả Production | Ý nghĩa |
|---|---|---|
| `GET /rest/v1/subscription_group_plans` | **HTTP 404 `PGRST205`** – không tìm thấy bảng | Migration 17 **chưa áp dụng** |
| `POST /rest/v1/rpc/get_my_group` | **`PGRST202`** – không tìm thấy hàm | RPC nhóm chưa tồn tại |
| `GET /rest/v1/subscription_plans` | 200 – BASIC 99k/199k/899k (8/40), PLUS 199k/399k/1.899k (25/180), `is_purchasable=false` | Giá cá nhân khớp bảng mục tiêu, không đổi |
| `system_settings.order_creation_enabled` | `false` | Mở bán đại trà đang khóa (đúng thiết kế) |
| Git push `de4c244..f75b896` | thành công (terminal của chủ dự án) | Vercel đang chạy bản có chế độ Nhóm |

Kết luận: thuộc trường hợp **"Gói nhóm đã có mã nguồn nhưng Database Production chưa có migration"** – không phải lỗi frontend, cache, RLS hay Edge Function. Code cũ gộp mọi lỗi thành "Gói nhóm sắp ra mắt"; nay đã tách:

| Trạng thái | Hiển thị |
|---|---|
| Máy chủ chưa có gói nhóm (404 PGRST205) | "Gói nhóm chưa được mở trên hệ thống. Vui lòng quay lại sau." |
| Lỗi mạng / 5xx | "Không tải được bảng giá nhóm…" + nút **Thử lại** |
| Bảng tồn tại nhưng rỗng | "Chưa có cấu hình gói nhóm." |
| Đã cấu hình, chưa mở bán | Hiện đủ 2 thẻ giá + nhãn **Chưa mở bán**, nút "Chưa mở thanh toán" |
| Đang dùng / đã hết hạn | Nhãn **Đang dùng** / **Đã hết hạn**; nút **Gia hạn nhóm**, **Nâng cấp nhóm**, **Chuyển lên gói nhóm** hoặc bị chặn có lý do |

## 2. Lỗi đã khắc phục trong đợt này

| Lỗi | Trạng thái |
|---|---|
| Mọi lỗi tải bảng giá nhóm gộp thành "sắp ra mắt" | PASS (đã tách, kiểm tra trình duyệt 3 trạng thái) |
| Nút gói nhóm không phản ánh tình trạng tài khoản | PASS (`resolveGroupCardAction`, 7 unit test) |
| Chế độ Cá nhân coi quyền từ nhóm là "gói cá nhân hiện tại"; chủ nhóm thấy nút nâng cấp cá nhân bị máy chủ chặn | PASS |
| 7 mục "Đang phát triển" sai (giáo án tiết, kế hoạch tuần, quản lý & tự lưu, xuất Word/PDF, thuyết giảng, hỏi đáp nhanh, đề kiểm tra AI) – đều đã có UI, Edge task AI, xuất file, autosave, bộ test riêng | PASS (cập nhật cấu hình; tạo nội dung AI thật trên Production: NOT RUN) |
| Bảng so sánh dài | PASS (thu gọn theo nhóm chức năng, giá & nút ở trên cùng) |
| `LectureEditor.tsx` gọi `useMemo` sau `return` (vi phạm thứ tự Hook, có thể crash) | PASS (lint 0 lỗi) |
| Nhóm của tôi thiếu ngày bắt đầu | PASS |

Các lỗi đợt trước (backfill trong hàm kích hoạt, đơn nâng cấp hết hạn 30 phút, allowlist đếm đơn quá hạn, phân loại lỗi checkout…): xem `EDUFLOW_V2_GROUP_SUBSCRIPTION_PAYMENT_FINAL_REPORT.md` §2 – nằm trong Migration 17 + Edge Functions **chưa deploy**.

## 3. Bảng giá cuối (Database là nguồn duy nhất)

| Gói | 1 tháng | 3 tháng | 12 tháng |
|---|---:|---:|---:|
| FREE | 0 | 0 | 0 |
| BASIC cá nhân | 99.000 | 199.000 | 899.000 |
| BASIC nhóm (≤ 3 tài khoản) | 139.000 | 329.000 | 1.199.000 |
| PLUS cá nhân | 199.000 | 399.000 | 1.899.000 |
| PLUS nhóm (≤ 3 tài khoản) | 249.000 | 599.000 | 2.199.000 |

## 4. Quota

Cá nhân giữ nguyên: BASIC 8/ngày – 40/tháng; PLUS 25/ngày – 180/tháng (lịch VN, đếm `ai_usage` reserved+succeeded). Nhóm: BASIC 80/tháng – 16/ngày, mỗi người 40/8; PLUS **phương án A đã chọn** 300/tháng – 50/ngày, mỗi người 180/25; rate limit 4/phút/người, 8/phút/nhóm; 2 tác vụ đồng thời/người, 3/nhóm. Cấu hình được trong Admin → Gói nhóm. Chi tiết & phân tích chi phí: `EDUFLOW_GROUP_SUBSCRIPTION_QUOTA_POLICY.md`.

## 5. Kết quả kiểm thử

| Hạng mục | Kết quả |
|---|---|
| SQL tích hợp PostgreSQL 17 (PGlite) – nhóm, lời mời, seat, quota, 14 luồng thanh toán, webhook trùng, sai số tiền, RLS bằng phiên `authenticated` thật | **PASS 83/83** (`npm run test:sql`) |
| Thành viên PLUS nhóm mở khóa công cụ PLUS (nguồn của Sidebar `hasFeature`) và quota tính vào nhóm | PASS (E4b, E4c) |
| Web: TypeScript / vitest / build / lint | PASS – 0 lỗi / **570/570** / OK / 0 lỗi |
| Admin: TypeScript / vitest / build | PASS – 0 lỗi / 187/187 / OK (không đổi đợt này) |
| Edge: `deno check` 6 hàm, `deno test` | PASS 6/6, 15/15 |
| Trình duyệt (bảng giá công khai): Desktop, Tablet 768, Mobile 375 – 3 trạng thái nhóm, bảng thu gọn | PASS (dữ liệu nhóm **mock trong trình duyệt** cho trạng thái "đã cấu hình") |
| Checkout nhóm, Nhóm của tôi, nhận lời mời, Admin Gói nhóm trên trình duyệt đăng nhập | **BLOCKED** – cần Migration 17 trên Production + tài khoản kiểm thử |
| Toàn bộ phân hệ nghiệp vụ trên Production (đăng nhập, tạo AI thật) | NOT RUN – chỉ kiểm thử tự động cục bộ |
| Hai request đồng thời thật trên nhiều kết nối Postgres | NOT RUN (PGlite 1 kết nối; khóa `FOR UPDATE`/advisory lock; mô phỏng tuần tự PASS) |
| payOS thật (QR, webhook thật) | NOT RUN – cần phê duyệt tiền thật |
| PWA | NOT RUN |
| Playwright E2E | NOT RUN – dự án chưa có Playwright; đã dùng trình duyệt nhúng |
| `npm audit` | FAIL (có sẵn từ trước): web 9, Admin 8 cảnh báo thư viện bắc cầu |

## 6. Ảnh giao diện

`docs/screenshots/`: `group_pricing_not_deployed_desktop.jpg` (trạng thái Production hiện tại), `group_pricing_configured_not_open_{desktop,tablet,mobile}.jpg`, `comparison_table_collapsible.jpg`, `group_pricing_desktop.jpg`, `group_pricing_mobile.jpg`.

## 7. File & commit

Đợt này (commit `069b56b`): `src/components/PricingView.tsx`, `subscription/GroupPricingSection.tsx`, `subscription/MyGroupView.tsx`, `config/subscriptionPlans.ts`, `lecture/LectureEditor.tsx`, `utils/__tests__/groupSubscription.test.ts`, `scripts/sql-tests/test_m17_group_subscriptions.mjs`, ảnh. Trước đó: `cb9a120`, `b04f105`, `94859ac`, `480f03b`, `f75b896` (đã push). Commit `069b56b` + báo cáo này **chưa push**. Admin không có git.

## 8. CÔNG VIỆC CẦN CHỦ DỰ ÁN THỰC HIỆN (theo thứ tự)

Chi tiết từng bước, SQL đầy đủ, kết quả mong muốn: `docs/EDUFLOW_GROUP_SUBSCRIPTION_NEXT_ACTION.md`.

| # | Công việc | Hệ thống | File / lệnh |
|---|---|---|---|
| 1 | Chẩn đoán PLUS (chỉ đọc) – gửi lại D1, D2, D4, D5 | Supabase SQL Editor `xjwzlynfkjnzuwuwgvgt` | `supabase/sql-verify/phase17_00_plus_payment_diagnostics_readonly.sql` |
| 2 | Xác nhận backup + chạy kiểm tra trước, lưu kết quả P9 | Supabase | `supabase/sql-verify/phase17_01_preflight_readonly.sql` |
| 3 | Chạy **Migration 17** (một lần, toàn bộ file) – NOT RUN trên Production, RUN trên PostgreSQL 17 cục bộ | Supabase | `supabase/migrations/proposed/20261214_17_v2_group_subscriptions_and_shared_ai_quota.sql` |
| 4 | Kiểm tra sau – gửi lại Q1–Q10 | Supabase | `supabase/sql-verify/phase17_02_postcheck_readonly.sql` |
| 5 | Deploy Edge Functions: `ai-teaching-assistant` → `generate-exam` → `payment-checkout` → `payment-status` (không cần secret mới) | Supabase | `npx supabase functions deploy <tên> --project-ref xjwzlynfkjnzuwuwgvgt --no-verify-jwt` |
| 6 | Push web: `git -C D:\ToolNhapDiem\eduflow-web push origin main`; chạy Admin cục bộ | GitHub/Vercel | |
| 7 | Allowlist **Nhóm** cho tài khoản kiểm thử (Admin → Cài đặt) và thử mua BASIC nhóm 139.000đ – **cần bạn đồng ý tiền thật** | Admin / payOS | 6 tài khoản kiểm thử: Chủ nhóm A, A1, A2, ngoài nhóm, Chủ nhóm B, Admin |
| 8 | Duyệt mở bán: Admin → Gói nhóm → quota "Đã duyệt" → "Mở bán công khai" + chu kỳ | Admin | cần `order_creation_enabled` + `PAYMENTS_ENABLED` |

Sau bước 3 website **tự hiển thị** bảng giá BASIC/PLUS nhóm (trạng thái "Chưa mở bán") mà không cần deploy lại frontend. Sau bước 4 gửi kết quả để tôi xác minh schema, GRANT, RLS và RPC thực tế.

Còn chờ quyết định: tính hay hoàn lượt AI khi nhà cung cấp đã tính phí nhưng đầu ra lỗi (hiện hoàn lượt); xác nhận mức tối thiểu 2.000đ của payOS.
