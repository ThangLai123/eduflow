# EDUFLOW V2 – BÁO CÁO MỞ BÁN GÓI NHÓM

Ngày: 15/12/2026 · Supabase `xjwzlynfkjnzuwuwgvgt` (EduFlow, Production) · Website `https://eduflow-edu-vn.vercel.app`

Ký hiệu: **PASS** = đã kiểm thử và đạt · **FAIL** · **BLOCKED** = không thể thực hiện vì phụ thuộc chưa có · **NOT RUN** = chưa chạy.

## TRẠNG THÁI HIỆN TẠI

**GROUP SUBSCRIPTION: PUBLIC SALES NOT YET ENABLED**

Đang ở **Giai đoạn A**: chỉ tài khoản chủ dự án được mua thử gói nhóm. Mở bán công khai (Giai đoạn B) chờ một giao dịch payOS thật do chủ dự án thực hiện và tôi xác minh trên Database.

---

## 1. Nguyên nhân chưa mở bán (truy vấn Production thực tế, 15/12/2026)

| Điều kiện (tên thật trong mã nguồn) | Giá trị trên Production | Kết luận |
|---|---|---|
| `subscription_group_plans.is_purchasable` (basic, plus) | `true` (chủ dự án bật qua Admin lúc 02:05 UTC, lý do "mở bán") | Đạt |
| `subscription_group_plans.quota_status` | `approved` | Đạt |
| `subscription_group_plans.purchasable_cycles` | monthly, quarterly, yearly | Đạt |
| **`system_settings.order_creation_enabled`** | **`false`** | **Khóa tổng – chặn mọi đơn công khai** |
| `subscription_plans.is_purchasable` (gói cá nhân) | `false` | Gói cá nhân chỉ bán qua allowlist (giữ nguyên) |
| **`payment_test_allowlist`** (tài khoản chủ dự án) | phạm vi chỉ `personal` | **Chủ dự án chưa được thử gói nhóm** |
| `PAYMENTS_ENABLED` | Không tồn tại trong mã nguồn hiện tại; công tắc thực tế là `order_creation_enabled` | — |

- Kiểm tra quyền mua: `fn_v2_check_checkout_permission_v2`, gọi qua `fn_v2_compute_subscription_quote` → `get_my_upgrade_quote` / `get_my_checkout_eligibility` / `create_subscription_order`.
- Giao diện (`GroupPricingSection`) tính đúng theo cùng điều kiện với máy chủ. Nhãn "Chưa mở bán / Chưa mở thanh toán" tự biến mất khi máy chủ cho phép, không cần deploy lại.

**Lỗi thanh toán PLUS từng báo:**
- Đơn `EDF-20261214-68F915` (nâng cấp BASIC → PLUS 162.491đ) đã tạo được link payOS và QR.
- Đơn bị hủy sau 17 giây; không có giao dịch hay webhook nào.
- Theo dữ liệu, luồng tạo thanh toán PLUS hoạt động. Không có bằng chứng lỗi hệ thống.

## 2. Đã thay đổi trên Production

| Thời điểm (UTC) | Thay đổi | Cách thực hiện | Kiểm tra |
|---|---|---|---|
| 15/12 ~01:3x | Migration 17, 18, 19 | SQL Editor, so khớp mã kiểm tra từng file trước khi Run | Kiểm tra trước/sau đều PASS |
| 15/12 01:58 | Edge Functions: `ai-teaching-assistant` v12, `payment-checkout` v6, `payment-status` v5 | Supabase CLI 3.6.0, giữ `verify_jwt=false` như bản cũ | OPTIONS từ website 200; gọi không đăng nhập bị từ chối |
| 15/12 02:18 | Allowlist chủ dự án: thêm phạm vi `group`, trần 2.199.000đ, tối đa 8 đơn, hết hạn 22/12/2026 | Một giao dịch SQL + nhật ký `admin_activity_logs` | Đọc lại đúng giá trị |

- Không đổi giá, không đổi đơn cũ, không đổi subscription hay quota của khách.
- `generate-exam` không deploy: chưa từng có trên Production và website không gọi.

## 3. Bảng giá và hạn mức thực tế trên Production

| Gói | 1 tháng | 3 tháng | 12 tháng | Nhóm/ngày | Nhóm/tháng | Mỗi người/ngày | Mỗi người/tháng |
|---|---:|---:|---:|---:|---:|---:|---:|
| BASIC cá nhân | 99.000 | 199.000 | 899.000 | – | – | 8 | 40 |
| PLUS cá nhân | 199.000 | 399.000 | 1.899.000 | – | – | 25 | 180 |
| BASIC nhóm (3 chỗ) | 139.000 | 329.000 | 1.199.000 | 16 | 80 | 8 | 40 |
| PLUS nhóm (3 chỗ) | 249.000 | 599.000 | 2.199.000 | 50 | 300 | 25 | 180 |

Giới hạn tốc độ của gói nhóm: mỗi người 4 lượt/phút, cả nhóm 8 lượt/phút. Đồng thời: mỗi người 2 tác vụ, cả nhóm 3.

## 4. Kiểm thử tự động (PostgreSQL 17 / PGlite, chuỗi migration giống hệt Production)

| Bộ | Kết quả |
|---|---|
| Migration 17 (83), Migration 18 (66), Migration 19 (74) | **PASS** |
| **Mở bán gói nhóm (31 kịch bản mới, `test_launch_group_sales.mjs`)** | **PASS 31/31** |
| Web: tsc, vitest 583/583, oxlint (0 lỗi), build | **PASS** |
| Edge: `deno check` 4 function + `deno test _shared` 15/15 | **PASS** |
| Admin: tsc, vitest 199/199, build | **PASS** |

Bộ 31 kịch bản mở bán kiểm:
- Bật khóa tổng **không** mở gói cá nhân. Allowlist hoạt động khi chưa mở công khai.
- Đủ 6 tổ hợp gói × chu kỳ: đúng giá, thời hạn 1/3/12 tháng, kích hoạt, tạo nhóm, quyền lợi.
- Sửa giá phía trình duyệt bị chặn.
- Nâng cấp BASIC cá nhân → PLUS nhóm và PLUS cá nhân → PLUS nhóm, có khấu trừ theo số tiền đã trả. Đơn nâng cấp thứ hai cạnh tranh cùng khoản khấu trừ bị chặn.
- BASIC nhóm → PLUS nhóm giữ nguyên nhóm. Gia hạn PLUS nhóm 599.000đ giữ nguyên nhóm.
- Ưu đãi: WELCOME20 trên PLUS nhóm ra 199.200đ; không cộng dồn với ưu đãi tự động; chưa ghi nhận lượt dùng mã khi đơn chưa thanh toán.
- Thành viên: 3/3, người thứ 4 bị từ chối.
- Hạn mức: BASIC nhóm 8/ngày mỗi người và 16/ngày cả nhóm; 80/tháng cả nhóm. PLUS nhóm 25/ngày mỗi người và 50/ngày cả nhóm. Lịch sử dùng không bị reset.
- Tắt riêng PLUS nhóm: đơn mới bị chặn, nhóm đang dùng giữ quyền lợi, BASIC nhóm vẫn bán được.

Lưu ý: PGlite và payOS giả lập **không** phải bằng chứng Production. Các mục Production ở bảng dưới.

## 5. Kiểm thử trên Production

| Hạng mục | Kết quả |
|---|---|
| Schema, RLS, GRANT sau 3 migration (truy vấn thật) | **PASS** |
| Dữ liệu khách cũ không đổi (1 subscription BASIC còn hạn, 3 đơn, lịch sử AI) | **PASS** |
| Báo giá thật cho chủ dự án (ROLLBACK sau khi đọc): BASIC nhóm 1 tháng 104.001đ, 3 tháng 294.001đ, PLUS nhóm 1 tháng 214.001đ (khấu trừ 34.999đ) | **PASS** |
| Bundle website Production có luồng mời nhóm mới | **PASS** |
| **Thanh toán payOS thật cho gói nhóm** | **NOT RUN – cần chủ dự án thanh toán** |
| Webhook / kích hoạt / tạo nhóm thật | **NOT RUN** (sau giao dịch thật) |
| Mời thành viên thật, thành viên dùng quyền lợi thật | **NOT RUN** (cần tài khoản thứ hai) |
| RLS bằng tài khoản người dùng thật trên Production | **NOT RUN** |

## 6. Việc cần chủ dự án thực hiện (Giai đoạn A)

1. Đăng nhập website bằng tài khoản chủ dự án (tài khoản đang có BASIC cá nhân đến 25/12/2026).
2. **Bảng giá → Gói nhóm → BASIC nhóm → 1 tháng**. Thẻ phải hiện nút **Nâng cấp**, số tiền 104.001đ (có thể chênh vài đồng theo thời điểm).
3. Thanh toán bằng QR payOS. Không đóng trình duyệt trước khi chuyển tiền xong.
4. Quay lại website: mục **Nhóm của tôi** phải hiện nhóm, anh/chị là chủ nhóm, 1/3 tài khoản.
5. (Nên làm) Mời một tài khoản giáo viên thứ hai bằng email. Đăng nhập tài khoản đó, chấp nhận lời mời, kiểm tra các công cụ BASIC đã mở.
6. Báo tôi. Tôi sẽ đối chiếu trên Database: đơn đã thanh toán, webhook, kích hoạt, nhóm, khoản khấu trừ đã dùng, thông báo.

Nếu đạt, tôi bật `order_creation_enabled = true` (chỉ gói nhóm mở vì gói cá nhân vẫn `is_purchasable = false`), kiểm tra lại bằng báo giá thật, rồi cập nhật báo cáo thành **PUBLIC SALES ENABLED**.

## 7. Sao lưu và khôi phục

- Định nghĩa hàm trước Migration 17: anh/chị đã chạy P9 (11 dòng). Nên Export CSV nếu chưa lưu.
- Supabase gói FREE không có bản sao lưu theo thời điểm. Không có thay đổi dữ liệu khách nào cần khôi phục.
- **Khóa bán ngay khi cần:**
  - Admin → Cài đặt → tắt tạo đơn hàng (`order_creation_enabled = false`);
  - hoặc Admin → Gói nhóm → bỏ "Mở bán" từng gói.
  - Các nhóm đã mua giữ nguyên quyền lợi.

## 8. Git

- Web (`main`, chưa push các commit tài liệu/kiểm thử sau `086b17c`): `0ab2102` (kiểm thử mở bán), `15d8570`, `224de67`, `0e1c895`, `e44cc62`.
- Không có thay đổi mã giao diện sau bản đang chạy trên Vercel.
- Admin chạy cục bộ (không có git), cùng bản đã kiểm thử 199/199.

## 9. Chưa hoàn thành / lưu ý

- Thanh toán thật, kích hoạt thật, mời thành viên thật: chờ Giai đoạn A.
- Chi phí AI: hạn mức theo phương án A đã duyệt. Chưa có số liệu chi phí Gemini thực tế cho nhóm, sẽ theo dõi ở Admin → Gói nhóm → Sử dụng AI sau khi bán.
- Token Supabase CLI trên máy này: thu hồi tại Supabase → Account → Access Tokens nếu không dùng nữa.
