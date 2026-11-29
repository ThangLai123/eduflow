# HƯỚNG DẪN CẤU HÌNH PAYOS & VIETQR CHO EDUFLOW V2 (PHASE 05B)

> **Cảnh báo bảo mật tuyệt đối:** Không bao giờ dán `PAYOS_CLIENT_ID`, `PAYOS_API_KEY`, `PAYOS_CHECKSUM_KEY` hoặc `SUPABASE_SERVICE_ROLE_KEY` vào mã nguồn frontend, file `.env` công khai (`VITE_*`), kho Git hay khung chat. Tất cả secret chỉ lưu tại **Supabase Edge Functions Secrets**.

## Tổng quan kiến trúc thanh toán

- **Cổng thanh toán:** payOS Merchant API v2 (`https://api-merchant.payos.vn`) – hỗ trợ chuyển khoản VietQR chuẩn NAPAS 247.
- **Supabase Production Project Ref:** `xjwzlynfkjnzuwuwgvgt`
- **3 Edge Functions Phase 05B:**
  1. `payment-checkout`: Khởi tạo / tái sử dụng phiên thanh toán payOS từ số tiền cố định ở DB (`public.payment_orders.amount_vnd`).
  2. `payment-webhook`: Nhận webhook payOS, xác minh chữ ký HMAC-SHA256 bằng `PAYOS_CHECKSUM_KEY` trước mọi thao tác DB.
  3. `payment-status`: Tra cứu trạng thái đơn từ DB và đối soát trực tiếp với payOS API (cho giáo viên chủ đơn & Admin).
- **Trạng thái mặc định hiện tại (Chưa mở bán):**
  - `PAYMENTS_ENABLED = false`
  - `public.subscription_plans.is_purchasable = false` đối với `basic` và `plus`.
  - Phase 05B chỉ xác minh giao dịch (`status = 'paid'`, `activation_status = 'pending_activation'`). Tự động kích hoạt Subscription thuộc **Phase 05C**.

---

## Quy trình 15 bước thiết lập payOS (Khi sẵn sàng kích hoạt)

### Bước 1: Kiểm tra tài khoản payOS và kênh thanh toán
1. Đăng nhập cổng quản trị payOS (`https://my.payos.vn`).
2. Xác nhận tài khoản ngân hàng thụ hưởng đã liên kết hoạt động bình thường với kênh thanh toán (Payment Channel) của EduFlow.

### Bước 2: Tạo Kênh thanh toán (Payment Channel) cho EduFlow V2
1. Tạo 1 kênh thanh toán riêng cho môi trường **Sandbox / Kiểm thử nội bộ** (nếu kiểm thử trước) và 1 kênh thanh toán riêng cho **Production**.
2. Kiểm tra tên chủ tài khoản, số tài khoản và ngân hàng nhận tiền hiển thị đúng tên pháp nhân / chủ dự án.

### Bước 3: Lấy 3 khóa tích hợp payOS
Tại màn hình chi tiết Kênh thanh toán trên payOS Dashboard, lấy 3 giá trị (chỉ lưu vào trình quản lý bí mật / Supabase Secrets):
- `PAYOS_CLIENT_ID`
- `PAYOS_API_KEY`
- `PAYOS_CHECKSUM_KEY`

### Bước 4: Rà soát bảng giá chính thức trong Supabase Production
Trước khi mở bán, xác nhận bảng `public.subscription_plans` giữ đúng 6 mức giá nguyên VND đã chốt:
- **FREE:** `0 VND`
- **BASIC:** 1 tháng `99.000 VND`, 3 tháng `199.000 VND`, 12 tháng `899.000 VND`
- **PLUS:** 1 tháng `199.000 VND`, 3 tháng `399.000 VND`, 12 tháng `1.899.000 VND`

> Lưu ý nghiệp vụ đã cảnh báo ở Phase Pricing: Giá gói 12 tháng hiện cao hơn 4 lần gói 3 tháng; chủ dự án cần rà soát lần cuối trước khi bật `is_purchasable = true`.

### Bước 5: Chạy preflight chỉ đọc trên Supabase Production
Mở Supabase SQL Editor trên project `xjwzlynfkjnzuwuwgvgt` và kiểm tra kết quả các migration trước (`01` → `08`), đảm bảo Migration 08 (`payment_orders`, `payment_events`, `create_subscription_order`) đã có mặt.

### Bước 6: Áp dụng Migration 09 lên Supabase Production
Chạy file:
`supabase/migrations/20261125_09_v2_payos_payment_integration.sql`

Sau khi chạy xong, chạy truy vấn xác minh chỉ đọc trong:
`supabase/sql-verify/phase05b_preflight_and_verify.sql`

Xác nhận có đủ:
- 10 cột additive mới trên `public.payment_orders`
- `public.rpc_next_payos_order_code` & `public.rpc_record_verified_payment_event` (chỉ cấp `service_role`)
- `public.admin_add_order_reconciliation_note` & `public.admin_get_payment_events_for_order`
- `get_my_payment_orders` & `admin_list_payment_orders` đã cập nhật.

### Bước 7: Nạp Supabase Edge Function Secrets (KHÔNG commit lên Git)
Chạy lệnh Supabase CLI (thay `<...>` bằng giá trị thật từ Bước 3, tuyệt đối không lưu lịch sử lệnh chứa key lên repo):

```powershell
supabase secrets set --project-ref xjwzlynfkjnzuwuwgvgt `
  PAYMENTS_ENABLED=false `
  PAYOS_CLIENT_ID=<YOUR_PAYOS_CLIENT_ID> `
  PAYOS_API_KEY=<YOUR_PAYOS_API_KEY> `
  PAYOS_CHECKSUM_KEY=<YOUR_PAYOS_CHECKSUM_KEY> `
  PAYOS_RETURN_URL=https://<DOMAIN_CHINH_THUC>/pricing `
  PAYOS_CANCEL_URL=https://<DOMAIN_CHINH_THUC>/pricing
```

> Giữ `PAYMENTS_ENABLED=false` cho tới hết Bước 13.

### Bước 8: Triển khai 3 Edge Functions Phase 05B
Triển khai với `--no-verify-jwt` khớp `supabase/config.toml` (JWT được kiểm tra trực tiếp bên trong `payment-checkout` và `payment-status`; `payment-webhook` kiểm tra chữ ký HMAC-SHA256):

```powershell
supabase functions deploy payment-checkout --project-ref xjwzlynfkjnzuwuwgvgt --no-verify-jwt
supabase functions deploy payment-status --project-ref xjwzlynfkjnzuwuwgvgt --no-verify-jwt
supabase functions deploy payment-webhook --project-ref xjwzlynfkjnzuwuwgvgt --no-verify-jwt
```

### Bước 9: Xác định Webhook URL chính thức
URL webhook của EduFlow V2 trên Supabase Production:

```text
https://xjwzlynfkjnzuwuwgvgt.supabase.co/functions/v1/payment-webhook
```

### Bước 10: Đăng ký & xác thực Webhook URL trên payOS Dashboard
1. Mở Kênh thanh toán trên `my.payos.vn` → mục **Webhook**.
2. Nhập URL ở Bước 9 và nhấn **Lưu / Xác thực (Confirm Webhook)**.
3. payOS sẽ gửi 1 request test webhook (`orderCode: 123`, `paymentLinkId: "124c33293c43417ab7879e14c8d9eb18"`).
4. `payment-webhook` sẽ xác minh chữ ký HMAC-SHA256, nhận diện test webhook và trả HTTP `200 OK` mà **không** ghi nhận doanh thu hay sửa đơn hàng thật.

### Bước 11: Kiểm tra log Edge Function `payment-webhook`
Vào Supabase Dashboard → Edge Functions → `payment-webhook` → Logs để xác nhận request kiểm thử trả mã `200`, không rò rỉ secret trong log.

### Bước 12: Kiểm thử chế độ tắt (`PAYMENTS_ENABLED=false`)
1. Gọi thử luồng thanh toán khi `PAYMENTS_ENABLED=false`: backend phải trả `503 PAYMENTS_DISABLED`, không gọi payOS và không tạo link thanh toán.
2. Thử gửi webhook giả mạo chữ ký vào `payment-webhook`: phải bị từ chối `401 INVALID_SIGNATURE` và không ghi dòng nào vào `payment_events` hay `payment_orders`.

### Bước 13: Kiểm thử UAT có kiểm soát (chỉ khi chủ dự án phê duyệt)
1. Tạm bật `PAYMENTS_ENABLED=true` trên Supabase Secrets.
2. Chỉ mở bán trên môi trường thử nghiệm hoặc khung giờ UAT được chủ dự án duyệt.
3. Kiểm tra 6 kịch bản UAT bắt buộc:
   - Tạo đơn & hiển thị đúng liên kết/VietQR payOS, đúng số tiền từ DB.
   - Bấm lại khi đơn `pending` còn hạn → tái sử dụng link cũ (không tạo 2 link trùng).
   - Chuyển khoản thành công đúng số tiền → webhook xác minh chữ ký → `status = 'paid'`, `reconciliation_status = 'matched'`, `activation_status = 'pending_activation'`.
   - Gửi lại webhook trùng → `ignored_duplicate`, không nhân đôi dữ liệu.
   - Chuyển sai số tiền hoặc sau khi hủy/hết hạn → `status = 'mismatch_review'`, KHÔNG tự kích hoạt gói.
   - Mở `eduflow-bank-admin` → tab **Đơn hàng** → kiểm tra hiển thị mã EduFlow, mã payOS, sự kiện webhook đã lọc bí mật, nút **Đối soát lại từ payOS**, và ghi chú đối soát.

### Bước 14: Hoàn tất Phase 05C trước khi mở bán đại trà
Phase 05B cố tình **không** tự động cấp gói BASIC/PLUS (`activation_status` dừng ở `pending_activation`). Trước khi bật `is_purchasable = true` cho giáo viên công khai, cần hoàn thiện Phase 05C (tự động kích hoạt/gia hạn/nâng cấp Subscription từ đơn `paid` an toàn & idempotent) và phê duyệt bộ Điều khoản / Chính sách thương mại.

### Bước 15: Bật thương mại chính thức (Go-Live – Phase 05D)
1. Đảm bảo `PAYMENTS_ENABLED=true` và các secret Production hợp lệ.
2. Cập nhật `is_purchasable = true` cho `basic` và `plus` trong `public.subscription_plans`.
3. Giám sát tab **Đơn hàng** & bộ lọc **Cần đối soát** / **Đã thanh toán – chưa kích hoạt** trên EduFlow Bank Admin trong 72 giờ đầu vận hành.
