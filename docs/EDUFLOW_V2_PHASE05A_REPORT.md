# BÁO CÁO BÀN GIAO EDUFLOW V2 – PHASE 05A
## HỆ THỐNG ĐĂNG KÝ MUA GÓI, QUẢN LÝ SUBSCRIPTION VÀ ĐƠN HÀNG (COMMERCE FOUNDATION)

**Website giáo viên:** `D:\ToolNhapDiem\eduflow-web` (nhánh `feature/eduflow-v2-subscriptions`)  
**Ứng dụng quản trị:** `D:\ToolNhapDiem\eduflow-bank-admin`  
**Supabase Production Ref:** `xjwzlynfkjnzuwuwgvgt` (chưa thực thi SQL ghi, chưa mở bán, chưa tạo giao dịch thật)  
**Trạng thái bàn giao:** **Implementation Complete – Pending Payment Integration & Production UAT.**

---

### 1. Hiện trạng trước triển khai
- Website giáo viên đã hoàn thiện kiến trúc V2 (Phase 01–04C) với 42 test suites (471 tests) và build sạch.
- `PricingView.tsx` và `MySubscriptionPanel.tsx` đã có hiển thị bảng giá, quyền lợi và hạn mức AI nhưng chưa có màn hình xác nhận đăng ký (Checkout), chưa khôi phục lựa chọn gói sau đăng nhập, chưa có lịch sử đơn hàng, và Admin chỉ mới có màn hình cấp gói dùng thử tối giản (`AdminTrialSubscriptionView`).

### 2. Kết quả xác minh Phase 04C
- Trước khi triển khai Phase 05A, Phase 04C đã đạt: `tsc -b && vite build` 0 lỗi, 42/42 file test (471/471 test pass), responsive 9 viewport `overflowX: false`.

### 3. Bảng giá chính thức (giữ nguyên 100%, số nguyên VND)
- **FREE:** 0 VND (miễn phí lâu dài).
- **BASIC:** 1 tháng: `99.000 VND` | 3 tháng: `199.000 VND` | 1 năm (12 tháng): `899.000 VND`.
- **PLUS:** 1 tháng: `199.000 VND` | 3 tháng: `399.000 VND` | 1 năm (12 tháng): `1.899.000 VND`.
- Không hiển thị nhãn `"Tiết kiệm nhất"` cho gói năm (do giá năm hiện cao hơn 4 lần mua gói 3 tháng). Giữ cờ `is_purchasable = false` cho BASIC và PLUS.

### 4. Trạng thái Migration 06, 07 và 08
- **Migration 06** (`20261120_06_v2_pricing_quarterly_and_official_prices.sql`): đã tạo trong repo, chờ xác minh/áp dụng trên Production.
- **Migration 07** (`20261124_07_v2_teacher_materials_update_hardening.sql`): đã tạo trong repo (Phase 04B), chờ áp dụng trên Production.
- **Migration 08** (`20261125_08_v2_subscription_commerce_and_orders.sql`): mới tạo ở Phase 05A (additive-only), **CHƯA chạy trên Production**. Đã chuẩn bị kèm script chỉ đọc `supabase/sql-verify/phase05a_preflight_and_verify.sql`.

### 5. Kiến trúc Subscription Commerce
- Backend PostgreSQL (`subscription_plans`, `payment_orders`, `payment_events`, `user_subscriptions`, `subscription_audit_log`, `ai_usage`) là nguồn dữ liệu có thẩm quyền duy nhất về giá, chu kỳ, đơn hàng và quyền sử dụng.
- Frontend chỉ gửi `planCode`, `billingCycle`, `idempotencyKey`, `requestType` thông qua `SECURITY DEFINER` RPC.

### 6. Luồng đăng ký mua gói
- **Khách chưa đăng nhập:** xem bảng giá, chọn gói/chu kỳ -> lưu `PendingCheckoutSelection` vào `sessionStorage` -> mở đăng nhập -> sau khi xác thực tự chuyển về `PricingView` và khôi phục đúng gói & chu kỳ đã chọn (`App.tsx` + `PricingView.tsx`).
- **Giáo viên đã đăng nhập (FREE / BASIC / PLUS / Hết hạn):** chọn gói/gia hạn -> mở `SubscriptionCheckoutView` xem chi tiết quyền lợi, tổng tiền, thời hạn dự kiến theo tháng lịch (`1/3/12 tháng`). Không tự kích hoạt gói khi chọn mua.

### 7. Giao diện Checkout (`SubscriptionCheckoutView.tsx`)
- Hiển thị cố định họ tên, email và gói hiệu lực hiện tại theo phiên Auth (không hỏi lại mật khẩu, không cho sửa người sở hữu đơn).
- Hiển thị rõ thời hạn dự kiến `"X tháng kể từ khi kích hoạt thành công"`, khu vực điều khoản dự thảo chờ duyệt, và trạng thái khóa `"Chưa mở thanh toán"` khi `is_purchasable = false`. Không có QR giả hay tài khoản ngân hàng ngẫu nhiên.

### 8. Cơ chế tạo đơn (`create_subscription_order` RPC)
- Xác thực `auth.uid()`, kiểm tra `is_active = true` và `is_purchasable = true` ngay tại backend (`PLAN_NOT_PURCHASABLE`), tự đọc giá từ `subscription_plans`, sinh mã đơn duy nhất `EDF-YYYYMMDD-XXXXXX`, áp dụng rate limit tối đa 5 đơn `pending` trong 60 phút.

### 9. Order Snapshot
- Mỗi đơn hàng lưu cột `plan_snapshot` JSONB (mã gói, tên gói, chu kỳ, số tháng, `amount_vnd`, hạn mức AI tại thời điểm đặt). Khi Admin đổi giá trong tương lai, đơn cũ không bị đổi số tiền.

### 10. Idempotency
- Ràng buộc `UNIQUE (user_id, idempotency_key)` + so sánh `request_payload_hash`: lặp lại cùng khóa & cùng payload trả về đơn đã tạo (`idempotent_replay = true`); cùng khóa nhưng khác payload bị từ chối bằng lỗi `IDEMPOTENCY_CONFLICT`.

### 11. Quyền truy cập đơn hàng & RLS
- `REVOKE INSERT, UPDATE, DELETE ON public.payment_orders FROM anon, authenticated`.
- `REVOKE ALL ON public.payment_events FROM anon, authenticated`.
- Giáo viên chỉ `SELECT` đơn của chính mình (`auth.uid() = user_id`), hủy đơn `pending` qua `cancel_my_payment_order` (không thể sửa đơn `paid`, không thể tự đánh dấu đã thanh toán).

### 12. Quản lý gói giáo viên (`MySubscriptionPanel.tsx` + `PaymentOrderHistory.tsx`)
- Hiển thị gói hiện tại, trạng thái, hạn mức AI ngày/tháng (lấy từ RPC), quyền lợi theo gói và danh sách lịch sử đơn hàng kèm xem chi tiết & hủy đơn `pending`.

### 13. Dashboard kinh doanh Admin (`AdminBusinessManagementView.tsx`)
- Gọi `admin_get_business_overview()` kiểm tra `public.is_admin()`.
- Hiển thị tổng giáo viên, FREE, BASIC hiệu lực, PLUS hiệu lực, hết hạn, đơn `pending`/`paid`, tổng giá trị giao dịch đã xác minh (`status = 'paid'`), tổng hoàn trả. Không tính đơn `pending` hay dùng thử vào giá trị giao dịch, không giả lập số 0 khi request lỗi.

### 14. Quản lý giáo viên (`admin_list_teacher_subscriptions`)
- Phân trang, tìm kiếm theo họ tên/email/UUID, lọc theo gói, chỉ trả trường cần thiết (không trả password hash/tokens).

### 15. Quản lý Subscription & Gói dịch vụ
- Tab Gói dịch vụ hiển thị đầy đủ 3 gói FREE/BASIC/PLUS, 3 chu kỳ giá, hạn mức AI ngày/tháng và cờ `is_purchasable`.
- Giữ nguyên luồng cấp/gia hạn thủ công qua `AdminTrialSubscriptionView` (`admin_assign_subscription`), có cảnh báo bảo vệ gói trả phí đang hiệu lực và ghi audit log bắt buộc.

### 16. Quản lý đơn hàng Admin (`admin_list_payment_orders`)
- Tìm kiếm theo mã đơn/tên/email, lọc đủ 6 trạng thái, phân trang; **không** cung cấp nút cho Admin tự bấm "Đã thanh toán" tùy ý.

### 17. Audit Log
- Tab Lịch sử thay đổi đọc từ `public.subscription_audit_log` (append-only).

### 18. AI Usage (`admin_get_ai_usage_summary`)
- Theo dõi tổng đơn vị thành công, số request thành công/thất bại/hoàn quota/treo (>10 phút) và phân bổ theo từng `feature_code` trong 7/30/90 ngày.

### 19. Rà soát lỗ hổng API V1 (Release Blockers cho Phase 05D)
1. `supabase/functions/generate-exam/index.ts`: chưa xác thực JWT và chưa kiểm tra Subscription/Quota -> **Release Blocker** cần vô hiệu hóa hoặc hợp nhất về `ai-teaching-assistant` trước khi mở bán.
2. `src/services/examClientService.ts` (`/api/generate-exam`, `/api/regenerate-question`) và `src/services/geminiExamService.ts`: cần khóa/chuyển luồng trước khi bật `is_purchasable = true`.

### 20. Các file tạo mới
- **Website giáo viên (`eduflow-web`):**
  - `supabase/migrations/20261125_08_v2_subscription_commerce_and_orders.sql`
  - `supabase/sql-verify/phase05a_preflight_and_verify.sql`
  - `src/types/paymentOrder.ts`
  - `src/services/paymentOrderService.ts`
  - `src/components/subscription/SubscriptionCheckoutView.tsx`
  - `src/components/subscription/PaymentOrderHistory.tsx`
  - `src/utils/__tests__/phase05aSubscriptionCommerce.test.ts`
  - `docs/EDUFLOW_V2_PHASE05A_REPORT.md`
- **Ứng dụng quản trị (`eduflow-bank-admin`):**
  - `src/services/adminCommerceService.ts`
  - `src/components/views/AdminBusinessManagementView.tsx`
  - `src/services/__tests__/adminCommerceService.test.ts`

### 21. Các file chỉnh sửa
- **Website giáo viên (`eduflow-web`):** `src/components/PricingView.tsx`, `src/components/MySubscriptionPanel.tsx`, `src/App.tsx`.
- **Ứng dụng quản trị (`eduflow-bank-admin`):** `src/types/index.ts`, `src/components/layout/AdminSidebar.tsx`, `src/components/layout/AdminTopbar.tsx`, `src/App.tsx`.

### 22. Migration cần triển khai (Thứ tự áp dụng khi chủ dự án duyệt)
1. Migration 06: `20261120_06_v2_pricing_quarterly_and_official_prices.sql` (nếu chưa chạy)
2. Migration 07: `20261124_07_v2_teacher_materials_update_hardening.sql`
3. Migration 08: `20261125_08_v2_subscription_commerce_and_orders.sql`

### 23. Kết quả test website giáo viên (`eduflow-web`)
- `npm test -- --run`: **43/43 file test pass, 476/476 test pass**.

### 24. Kết quả test Admin (`eduflow-bank-admin`)
- `npm test -- --run`: **16/16 file test pass, 163/163 test pass**.

### 25. Kết quả build cả hai ứng dụng
- `eduflow-web` (`tsc -b && vite build`): **Thành công (0 lỗi)**.
- `eduflow-bank-admin` (`tsc -b && vite build`): **Thành công (0 lỗi)**.

### 26. Kết quả responsive
- Kiểm tra 9 viewport (`320x568`, `360x740`, `375x667`, `390x844`, `430x932`, `768x1024`, `1024x768`, `1366x768`, `1920x1080`) bằng Chrome headless: `overflowX: false` trên tất cả 9 viewport; các bảng đơn hàng/Admin đều có container `overflow-x-auto` độc lập.

### 27. Kết quả backend Deno check
- Máy cục bộ chưa cài đặt `deno` CLI nên chưa chạy `deno check`/`deno test` trực tiếp trên `supabase/functions/ai-teaching-assistant`. Các module logic trong `tasks/` đã được kiểm chứng bằng Vitest; chủ dự án có thể cài Deno (`irm https://deno.land/install.ps1 | iex`) để chạy `deno check supabase/functions/ai-teaching-assistant/index.ts` trước khi deploy ở Phase 05D.

### 28. Các rủi ro còn lại
- Chưa xác minh schema/RLS trực tiếp trên Production `xjwzlynfkjnzuwuwgvgt` do chưa chạy migration 07/08.
- Các API tạo đề V1 cũ vẫn đang tồn tại cho đến khi thực hiện kế hoạch chuyển tiếp ở Phase 05D.

### 29. Các quyết định thương mại cần chủ dự án phê duyệt trước khi mở bán
- Phê duyệt mức giá 1 năm so với 4 lần gói 3 tháng (BASIC 899k vs 796k; PLUS 1.899k vs 1.596k).
- Phê duyệt chính sách nâng cấp BASIC → PLUS (tính chênh lệch thời gian còn lại hay áp dụng chu kỳ mới) và hạ PLUS → BASIC cuối chu kỳ.
- Phê duyệt văn bản Điều khoản sử dụng, Chính sách quyền riêng tư, Chính sách thanh toán và Chính sách hủy/hoàn tiền.
- Lựa chọn cổng thanh toán chính thức cho Phase 05B (PayOS / SePay / VNPay / MoMo).

### 30. Kiến trúc tích hợp thanh toán Phase 05B & Checklist UAT hoãn đến Phase 05D
- Đã định nghĩa sẵn `PaymentProviderAdapter` trong `src/types/paymentOrder.ts` (`createPaymentRequest`, `getTransactionStatus`, `cancelPaymentRequest`) và `DisabledPreviewPaymentAdapter` cho kiểm thử cục bộ; Phase 05B chỉ cần cài đặt Adapter thực tế + Edge Function xử lý webhook xác thực chữ ký và cập nhật `payment_events` / `payment_orders` / `user_subscriptions` trong một transaction nguyên tử.

#### Checklist tổng hợp hạng mục hoãn đến Phase 05D (Production UAT)
- [ ] Chạy SQL preflight `phase05a_preflight_and_verify.sql` trên Production `xjwzlynfkjnzuwuwgvgt`.
- [ ] Áp dụng Migration 06 (nếu chưa), Migration 07 và Migration 08.
- [ ] Cài đặt/chạy `deno check` và deploy Edge Function `ai-teaching-assistant`.
- [ ] Khóa/hợp nhất API V1 `supabase/functions/generate-exam` và `/api/generate-exam`.
- [ ] Tích hợp cổng thanh toán (Phase 05B) và hoàn thiện chính sách nâng cấp/gia hạn (Phase 05C).
- [ ] Nghiệm thu E2E bằng tài khoản giáo viên thật (FREE, BASIC, PLUS, hết hạn, Gemini AI thật, Admin đối soát) trước khi bật `is_purchasable = true`.
