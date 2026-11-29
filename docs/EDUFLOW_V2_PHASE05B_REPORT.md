# BÁO CÁO NGHIỆM THU EDUFLOW V2 – PHASE 05B
## TÍCH HỢP THANH TOÁN PAYOS, VIETQR, WEBHOOK VÀ ĐỐI SOÁT GIAO DỊCH TỰ ĐỘNG

- **Trạng thái bàn giao:** `Implementation Complete – Pending Payment Activation & Production UAT`
- **Ngày hoàn tất mã nguồn & kiểm thử cục bộ:** 2026-11-25
- **Workspace giáo viên:** `D:\ToolNhapDiem\eduflow-web` (nhánh `feature/eduflow-v2-subscriptions`)
- **Workspace Admin:** `D:\ToolNhapDiem\eduflow-bank-admin`
- **Supabase Production Project Ref:** `xjwzlynfkjnzuwuwgvgt` (CHỈ kiểm tra/chuẩn bị mã nguồn; **CHƯA** áp dụng SQL lên Production, **CHƯA** triển khai Edge Functions, **CHƯA** bật `PAYMENTS_ENABLED`, **CHƯA** mở `is_purchasable`)

---

## 1. Tóm tắt điều hành (Executive Summary)

Phase 05B đã hoàn thiện đầy đủ lớp tích hợp thanh toán trực tuyến **payOS + VietQR** cho EduFlow V2 bao gồm:
- Migration 09 additive mở rộng `public.payment_orders`, sequence cấp mã `provider_order_code`, RPC nguyên tử chống trùng `rpc_record_verified_payment_event` (chỉ cấp `service_role`), và bộ RPC đối soát cho Admin.
- Module chuẩn payOS Merchant API v2 (`supabase/functions/_shared/payment/payosClient.ts`) dùng chuẩn Web Crypto HMAC-SHA256, đối chiếu khớp 100% vector kiểm thử chính thức từ tài liệu payOS (`412e915d2871504ed31be63c8f62a149a4410d34c4c42affc9006ef9917eaa03`).
- 3 Supabase Edge Functions: `payment-checkout`, `payment-webhook`, `payment-status`.
- Giao diện VietQR checkout, theo dõi/kiểm tra trạng thái phía máy chủ & màn hình kết quả 3 trạng thái trên `eduflow-web`.
- Giao diện đối soát đơn hàng, nhật ký sự kiện webhook đã lọc bí mật, ghi chú đối soát & nút kích hoạt đối soát lại từ payOS trên `eduflow-bank-admin`.
- Tài liệu hướng dẫn cấu hình 15 bước `docs/EDUFLOW_V2_PAYOS_SETUP_GUIDE.md`.

**Tất cả ràng buộc an toàn đều được giữ nguyên:** `PAYMENTS_ENABLED=false`, `is_purchasable=false`, giữ nguyên 6 mức giá VND + FREE 0 VND, không tạo QR giả, không tự kích hoạt BASIC/PLUS ở Phase 05B (`activation_status = 'pending_activation'` chờ Phase 05C).

---

## 2. Phạm vi đã hoàn thành vs. Phạm vi chờ kích hoạt

| Hạng mục | Trạng thái | Ghi chú |
|---|---|---|
| Kiểm chứng đặc tả chính thức payOS v2 & chữ ký webhook | Hoàn thành | Xác minh endpoint `https://api-merchant.payos.vn/v2/payment-requests` & thuật toán HMAC-SHA256 |
| Migration 09 & SQL verification | Hoàn thành (chưa chạy Production) | Additive-only, không sửa phá vỡ dữ liệu cũ |
| `payosClient.ts` (Web Crypto HMAC-SHA256 + REST client) | Hoàn thành & Unit Test PASS | Chạy tương thích cả Deno và Node 22 / Vitest |
| 3 Edge Functions (`payment-checkout`, `payment-webhook`, `payment-status`) | Hoàn thành mã nguồn (chưa deploy) | `supabase/config.toml` đã khai báo đầy đủ |
| Giao diện VietQR & Result View (`eduflow-web`) | Hoàn thành & Build/Test/Responsive PASS | Không tin query param `status=PAID` trên URL |
| Giao diện đối soát đơn hàng (`eduflow-bank-admin`) | Hoàn thành & Build/Test PASS | Không có nút tự đánh dấu "paid" từ frontend |
| Triển khai DB/Edge Functions lên Production & UAT tiền thật | **CHƯA thực hiện (đúng phạm vi)** | Chờ chủ dự án nạp Secrets & phê duyệt kích hoạt |
| Tự động kích hoạt Subscription từ đơn `paid` | **Thuộc Phase 05C** | `activation_status` dừng ở `pending_activation` |

---

## 3. Xác minh đặc tả chính thức payOS v2

- **Base URL:** `https://api-merchant.payos.vn`
- **Headers xác thực:** `x-client-id`, `x-api-key`
- **Tạo Payment Link (`POST /v2/payment-requests`):**
  - Chuỗi ký HMAC-SHA256 theo thứ tự alphabet cố định:
    `amount=${amount}&cancelUrl=${cancelUrl}&description=${description}&orderCode=${orderCode}&returnUrl=${returnUrl}`
  - Khóa ký: `PAYOS_CHECKSUM_KEY` (server secret).
- **Xác minh Webhook (`POST /functions/v1/payment-webhook`):**
  - Chuẩn hóa `body.data` bằng cách sắp xếp key theo alphabet, nối `key=value` bằng `&` (`null`/`undefined` → chuỗi rỗng).
  - Tính HMAC-SHA256 hex lowercase bằng `PAYOS_CHECKSUM_KEY` và so sánh hằng số thời gian (`constantTimeEqualHex`) với `body.signature`.
  - Nhận diện payOS test webhook (`orderCode === 123` hoặc `paymentLinkId === '124c33293c43417ab7879e14c8d9eb18'`) → trả HTTP `200` không làm bẩn bảng đơn hàng/doanh thu.

---

## 4. Thiết kế cơ sở dữ liệu (Migration 09)

- **File migration:** `supabase/migrations/20261125_09_v2_payos_payment_integration.sql`
- **File xác minh chỉ đọc:** `supabase/sql-verify/phase05b_preflight_and_verify.sql`
- **Thành phần bổ sung (additive-only):**
  1. Sequence `public.seq_v2_payos_order_code` + RPC `public.rpc_next_payos_order_code()` (chỉ cấp `service_role`) sinh mã số nguyên an toàn 12 chữ số (`YYMMDD` + 6 số sequence << `Number.MAX_SAFE_INTEGER`).
  2. 10 cột mới trên `public.payment_orders`: `provider_order_code`, `payment_link_id`, `checkout_url`, `qr_code`, `bank_info`, `verified_at`, `activation_status`, `reconciliation_status`, `failure_code`, `reconciliation_note` kèm CHECK constraints và unique/lookup indexes.
  3. RPC nguyên tử `public.rpc_record_verified_payment_event(...)` (chỉ cấp `service_role`, `SECURITY DEFINER`):
     - Chèn `public.payment_events` với `ON CONFLICT (provider, provider_event_id) DO NOTHING` chống trùng.
     - Khóa dòng `public.payment_orders` bằng `SELECT ... FOR UPDATE` chống race condition.
     - Bảo vệ đơn đã `paid`, phát hiện lệch `payment_link_id`, phát hiện đơn `cancelled` có tiền vào (`cancelled_order_paid`), thanh toán trễ hạn (`late_payment`), lệch số tiền (`amount_mismatch`) → chuyển `status = 'mismatch_review'`, KHÔNG kích hoạt.
     - Khi khớp hoàn toàn → `status = 'paid'`, `reconciliation_status = 'matched'`, `activation_status = 'pending_activation'`.
  4. RPC Admin (`public.is_admin()` guarded):
     - `public.admin_add_order_reconciliation_note(p_order_id, p_note)`
     - `public.admin_get_payment_events_for_order(p_order_id)`
     - Cập nhật `public.admin_get_business_overview()` bổ sung `needs_review_vnd`, `paid_unactivated_orders`.
     - Cập nhật `public.get_my_payment_orders(...)` và `public.admin_list_payment_orders(...)` (hỗ trợ tìm theo `provider_order_code`, lọc `paid_unactivated`, `needs_review`, `mismatch_review`).

---

## 5. Kiến trúc Backend & 3 Edge Functions

- **Module dùng chung:** `supabase/functions/_shared/payment/payosClient.ts`
- **Cấu hình:** `supabase/config.toml` đã thêm `[functions.payment-checkout]`, `[functions.payment-status]`, `[functions.payment-webhook]` với `verify_jwt = false` (JWT được xác thực tường minh bên trong `payment-checkout` và `payment-status`; webhook xác thực HMAC-SHA256).
- **1. `supabase/functions/payment-checkout/index.ts`:**
  - Kiểm tra `PAYMENTS_ENABLED === 'true'` trước tiên (nếu tắt → trả `503 PAYMENTS_DISABLED`).
  - Xác thực JWT giáo viên, chỉ tạo/tái sử dụng đơn của chính `user.id`.
  - Số tiền luôn lấy từ `public.payment_orders.amount_vnd` ở DB (không bao giờ đọc số tiền từ frontend).
  - Nếu đơn `pending` còn hạn đã có `checkout_url` + `qr_code` + `payment_link_id` → tái sử dụng ngay, không gọi payOS tạo link trùng.
  - Lưu `provider_order_code` trước khi gọi payOS để luôn có khả năng phục hồi/đối soát nếu bước ghi DB sau khi gọi payOS gặp lỗi mạng.
- **2. `supabase/functions/payment-webhook/index.ts`:**
  - Giới hạn `POST` và dung lượng tối đa 32KB.
  - Bắt buộc gọi `verifyPayosWebhookSignature` bằng `PAYOS_CHECKSUM_KEY` trước mọi thao tác DB (sai chữ ký → `401 INVALID_SIGNATURE`).
  - Xử lý test webhook của payOS trả `200` an toàn.
  - Chuẩn hóa giờ VN (`UTC+7`) sang ISO UTC, lọc toàn bộ trường nhạy cảm (`sanitizePayosPayload`), gọi `rpc_record_verified_payment_event`.
- **3. `supabase/functions/payment-status/index.ts`:**
  - Xác thực JWT; cho phép giáo viên xem đơn của chính mình hoặc Admin đối soát bất kỳ đơn nào (`public.is_admin()`).
  - Khi `forceSync = true` và `PAYMENTS_ENABLED === 'true'` → gọi `PayosHttpClient.getPaymentLinkInfo`, nếu payOS trả `PAID` thì ghi nhận idempotent qua `rpc_record_verified_payment_event`.

---

## 6. Giao diện Website Giáo viên (`eduflow-web`)

- **Mở rộng kiểu & dịch vụ:**
  - `src/types/paymentOrder.ts`: thêm `PaymentActivationStatus`, `PaymentReconciliationStatus`, `PaymentBankInfo`, `isTerminalPaymentStatus`, metadata nhãn tiếng Việt.
  - `src/services/paymentOrderService.ts`: thêm `initiatePayosCheckout`, `fetchPaymentOrderStatus`, `readPaymentOrderIdFromUrl` (chỉ đọc UUID `payment_order`, bỏ qua hoàn toàn `status=PAID`/`code=00` giả mạo trên URL).
- **Thành phần mới:**
  - `src/components/subscription/PayosQrCheckoutPanel.tsx`: hiển thị thông tin thanh toán thật từ payOS (mã đơn EduFlow, mã payOS, số tiền cố định, nội dung chuyển khoản, số tài khoản, nút sao chép, nút mở trang VietQR chính thức của payOS, polling có backoff tự dừng khi kết thúc/unmount, nút kiểm tra trạng thái & hủy đơn). Tuyệt đối không vẽ QR giả.
  - `src/components/subscription/PaymentResultView.tsx`: hiển thị 3 trạng thái xác thực phía máy chủ (Đã xác minh thanh toán – phân biệt rõ `status='paid'` vs `activation_status='pending_activation'`; Đang chờ xác minh/đối soát; Đã hủy/hết hạn/thất bại).
- **Tích hợp vào luồng hiện có:**
  - `src/components/subscription/SubscriptionCheckoutView.tsx`
  - `src/components/subscription/PaymentOrderHistory.tsx`
  - `src/components/PricingView.tsx`

---

## 7. Giao diện Quản trị & Đối soát (`eduflow-bank-admin`)

- **Dịch vụ:** `src/services/adminCommerceService.ts`
  - Mở rộng `AdminBusinessOverview` (`needsReviewVnd`, `paidUnactivatedOrders`) và `AdminPaymentOrderRow` (`providerOrderCode`, `paymentLinkId`, `paidAmountVnd`, `activationStatus`, `reconciliationStatus`, `failureCode`, `reconciliationNote`, `verifiedAt`).
  - Thêm `fetchPaymentEventsForOrder`, `addOrderReconciliationNote`, `reconcilePaymentOrderViaBackend` (gọi Edge Function `payment-status` bằng phiên Admin xác thực).
- **Giao diện:** `src/components/views/AdminBusinessManagementView.tsx`
  - Tab **Tổng quan:** hiển thị thêm số tiền cần đối soát (`needsReviewVnd`) và cảnh báo đơn `paid` đang chờ kích hoạt (`paidUnactivatedOrders`).
  - Tab **Đơn hàng:** thêm bộ lọc `paid_unactivated`, `needs_review`, `mismatch_review`; hiển thị song song mã đơn EduFlow, mã payOS, số tiền cần thu vs. số tiền đã xác minh, trạng thái thanh toán/kích hoạt/đối soát.
  - **Modal Chi tiết & Đối soát:** hiển thị bảng sự kiện `payment_events` đã lọc bí mật, form lưu ghi chú đối soát, nút **Đối soát lại từ payOS** qua backend. **Không** có nút tự đánh dấu `paid` từ frontend.

---

## 8. Kết quả Build & Kiểm thử tự động (Mock / Unit)

| Kho mã nguồn | Lệnh kiểm tra | Kết quả | Chi tiết |
|---|---|---|---|
| `eduflow-web` | `npm run build` (`tsc -b && vite build`) | **PASS** | 0 lỗi TypeScript, build hoàn tất `6.92s` |
| `eduflow-web` | `npm test` (`vitest run`) | **PASS** | **44/44 test files, 483/483 tests PASS** (gồm 7 test mới Phase 05B trong `phase05bPayosIntegration.test.ts`) |
| `eduflow-bank-admin` | `npm run build` (`tsc -b && vite build`) | **PASS** | 0 lỗi TypeScript, build hoàn tất `7.94s` |
| `eduflow-bank-admin` | `npm test -- --run` (`vitest run`) | **PASS** | **16/16 test files, 164/164 tests PASS** (gồm test mới Phase 05B trong `adminCommerceService.test.ts`) |

### Kịch bản kiểm thử trọng tâm đã PASS (Mock/Unit)
1. Vector HMAC-SHA256 chính thức của payOS (`orderCode: 123` → `412e915d2871504ed31be63c8f62a149a4410d34c4c42affc9006ef9917eaa03`): **PASS**.
2. Sửa 1 VND trong payload webhook hoặc thiếu chữ ký → từ chối ngay (`SIGNATURE_MISMATCH`): **PASS**.
3. Nhận diện payOS test webhook (`isPayosTestWebhook`): **PASS**.
4. Tạo chữ ký `POST /v2/payment-requests` & gọi mock HTTP tới `https://api-merchant.payos.vn/v2/payment-requests`: **PASS**.
5. Sinh `providerEventId` chống trùng, chuẩn hóa giờ VN sang UTC ISO, redaction mọi key nhạy cảm (`signature`, `apiKey`): **PASS**.
6. `readPaymentOrderIdFromUrl` bỏ qua mọi tham số giả mạo `status=PAID&code=00`: **PASS**.
7. `initiatePayosCheckout` không gửi `amount`/`user_id`, map chuẩn lỗi `PAYMENTS_DISABLED`: **PASS**.
8. Admin `fetchPaymentEventsForOrder`, `addOrderReconciliationNote`, `reconcilePaymentOrderViaBackend`: **PASS**.

---

## 9. Kiểm thử Responsive 9 kích thước màn hình (Headless Chrome)

Kiểm tra bản build chính thức (`vite preview`) của `eduflow-web` trên trang Bảng giá / Gói dịch vụ với 9 kích thước từ `320x568` đến `1920x1080`:

| Viewport | `scrollWidth` | `innerWidth` | `overflowX` | Kết quả |
|---|---:|---:|---|---|
| `320x568` | 320 | 320 | `false` | PASS (có ảnh chụp) |
| `360x640` | 360 | 360 | `false` | PASS |
| `375x667` | 375 | 375 | `false` | PASS |
| `390x844` | 390 | 390 | `false` | PASS |
| `414x896` | 414 | 414 | `false` | PASS |
| `768x1024` | 763 | 768 | `false` | PASS (có ảnh chụp) |
| `1024x768` | 1019 | 1024 | `false` | PASS |
| `1366x768` | 1361 | 1366 | `false` | PASS (có ảnh chụp) |
| `1920x1080` | 1915 | 1920 | `false` | PASS |

---

## 10. Hạng mục CHƯA kiểm chứng trên Production / Môi trường cục bộ (Trung thực kỹ thuật)

Các hạng mục dưới đây **chưa được thực thi** (do ràng buộc bảo vệ Production của Phase 05B và giới hạn công cụ cục bộ) và **cần xác minh ở bước kích hoạt/UAT**:
1. **Deno CLI runtime check:** Máy phát triển cục bộ không cài đặt `deno` CLI nên chưa chạy `deno check` trực tiếp trên 3 file `index.ts` của Edge Functions (logic cốt lõi trong `payosClient.ts` đã được kiểm thử bằng Vitest trên Node 22 Web Crypto; cần xác nhận lại khi `supabase functions deploy`).
2. **Áp dụng Migration 09 lên Supabase Production:** Chưa thực thi SQL trên `xjwzlynfkjnzuwuwgvgt`.
3. **Triển khai 3 Edge Functions & nạp payOS Secrets:** Chưa deploy và chưa nạp secret thật.
4. **payOS Dashboard Webhook Confirmation & Giao dịch VietQR thật:** Chưa gọi payOS API thật hay chuyển tiền thật.
5. **Tự động kích hoạt gói BASIC/PLUS từ đơn `paid`:** Chưa triển khai (thuộc **Phase 05C**).

---

## 11. Ma trận bảo mật & Rủi ro còn lại

| Rủi ro | Biện pháp đã triển khai |
|---|---|
| Giả mạo webhook payOS | Xác minh HMAC-SHA256 trước mọi truy vấn/ghi DB; so sánh hằng số thời gian; không lộ chữ ký kỳ vọng |
| Xử lý trùng webhook / race condition | `UNIQUE (provider, provider_event_id)` + `ON CONFLICT DO NOTHING` + `SELECT ... FOR UPDATE` trong `rpc_record_verified_payment_event` |
| Giả mạo số tiền từ frontend hoặc chuyển sai tiền | Frontend không gửi số tiền; DB đối chiếu `paid_amount_vnd <> amount_vnd` → `mismatch_review`, không kích hoạt |
| Giả mạo `?status=PAID` trên Return URL | Frontend chỉ lấy UUID `payment_order` và luôn hỏi Edge Function `payment-status` |
| Lộ secret ra client / log / DB | Zero secret ở frontend; `sanitizePayosPayload` thay bằng `[REDACTED]` trước khi lưu `payment_events` |
| Vô tình mở bán sớm | Giữ `PAYMENTS_ENABLED=false` và `is_purchasable=false`; dừng kích hoạt gói ở `pending_activation` |

---

## 12. Danh sách tệp tạo mới / cập nhật trong Phase 05B

### `D:\ToolNhapDiem\eduflow-web`
- `supabase/migrations/20261125_09_v2_payos_payment_integration.sql` (mới)
- `supabase/sql-verify/phase05b_preflight_and_verify.sql` (mới)
- `supabase/config.toml` (cập nhật)
- `supabase/functions/_shared/payment/payosClient.ts` (mới)
- `supabase/functions/payment-checkout/index.ts` (mới)
- `supabase/functions/payment-webhook/index.ts` (mới)
- `supabase/functions/payment-status/index.ts` (mới)
- `src/types/paymentOrder.ts` (cập nhật)
- `src/services/paymentOrderService.ts` (cập nhật)
- `src/components/subscription/PayosQrCheckoutPanel.tsx` (mới)
- `src/components/subscription/PaymentResultView.tsx` (mới)
- `src/components/subscription/SubscriptionCheckoutView.tsx` (cập nhật)
- `src/components/subscription/PaymentOrderHistory.tsx` (cập nhật)
- `src/components/PricingView.tsx` (cập nhật)
- `src/utils/__tests__/phase05bPayosIntegration.test.ts` (mới)
- `docs/EDUFLOW_V2_PAYOS_SETUP_GUIDE.md` (mới)
- `docs/EDUFLOW_V2_PHASE05B_REPORT.md` (mới)

### `D:\ToolNhapDiem\eduflow-bank-admin`
- `src/services/adminCommerceService.ts` (cập nhật)
- `src/components/views/AdminBusinessManagementView.tsx` (cập nhật)
- `src/services/__tests__/adminCommerceService.test.ts` (cập nhật)

---

## 13. Khuyến nghị bước tiếp theo (Phase 05C)

1. Triển khai **Phase 05C** để xây dựng động cơ kích hoạt / gia hạn / nâng cấp Subscription tự động từ đơn hàng `status = 'paid'` & `activation_status = 'pending_activation'` (idempotent, ghi `subscription_audit_log`, xử lý chính sách nâng cấp BASIC → PLUS còn hạn).
2. Sau khi hoàn tất Phase 05C, thực hiện quy trình 15 bước trong `docs/EDUFLOW_V2_PAYOS_SETUP_GUIDE.md` để UAT có kiểm soát trước khi Go-Live ở Phase 05D.
