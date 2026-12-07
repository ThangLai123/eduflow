# BÁO CÁO BÀN GIAO – HOÀN THIỆN NÂNG CẤP BASIC LÊN PLUS (EDUFLOW V2)

- **Ngày lập báo cáo:** 07/12/2026
- **Website giáo viên:** `D:\ToolNhapDiem\eduflow-web` (`https://eduflow-edu-vn.vercel.app`, nhánh `main` đã đồng bộ từ `feature/eduflow-v2-subscriptions`)
- **Ứng dụng quản trị:** `D:\ToolNhapDiem\eduflow-bank-admin` (chỉ vận hành cục bộ, không thuộc kho Git, tuyệt đối không push GitHub / không deploy công khai)
- **Supabase Production:** `xjwzlynfkjnzuwuwgvgt` (chỉ kiểm tra **read-only**, **KHÔNG** xóa dữ liệu, **KHÔNG** tự ý bật `PAYMENTS_ENABLED`, `is_purchasable` hay `order_creation_enabled`)

---

## 1. Nguyên nhân chính xác của lỗi hiện tại

Qua đối chiếu đồng thời mã nguồn Frontend/Backend, Edge Functions, bundle Vercel đang chạy và kiểm tra **read-only** trên Supabase Production (`xjwzlynfkjnzuwuwgvgt`), lỗi giao diện nâng cấp `BASIC → PLUS` chưa hiển thị giá trị BASIC được khấu trừ bắt nguồn từ **hai nguyên nhân kết hợp** (KHÔNG phải chỉ là lỗi giao diện):

1. **Nguyên nhân gốc phía Supabase Production (Database & Edge Functions chưa áp dụng bản nâng cấp):**
   - Kiểm tra trực tiếp REST/PostgREST và CLI Production (`xjwzlynfkjnzuwuwgvgt`):
     - Bảng `public.subscription_paid_segments` trả **HTTP 404 (`PGRST205`)** → **Proposed Migration 14 (`20261130_14_v2_subscription_upgrade_proration.sql`) chưa được áp dụng lên Production** (vẫn đang nằm trong thư mục `supabase/migrations/proposed/`).
     - Các RPC `public.get_my_upgrade_quote` và `public.fn_v2_compute_upgrade_proration` trả **HTTP 404 (`PGRST202`)** → không tồn tại trên Production.
     - `public.admin_list_payment_orders` chỉ tồn tại chữ ký 4 tham số cũ (bản 5 tham số có `p_transaction_type` trả `PGRST202`); các cột mở rộng nâng cấp (`transaction_type`, `proration_credit_vnd`, `proration_snapshot`, `upgraded_to_subscription_id`) chưa có trên Production.
     - Hàm `create_subscription_order` và `rpc_activate_paid_subscription` trên Production đang chạy theo phiên bản Migration 10/13 (cố tạo đơn nâng cấp sẽ bị chặn bởi `UPGRADE_POLICY_PENDING`).
     - Các Edge Functions trên Production vẫn ở phiên bản cũ (`payment-checkout` v2, `payment-status` v2, `payment-webhook` v1); kiểm tra `OPTIONS` với `Origin: https://eduflow-edu-vn.vercel.app` trả `Access-Control-Allow-Origin: https://eduflow-sepia-two.vercel.app` (chưa cập nhật `_shared/payment/cors.ts` mới và DTO proration mới).
     - Ghi nhận thêm: Proposed Migration 15 (`trial_grants`, `trial_program_config`, `get_my_trial_status`) và `trial-claim` cũng chưa triển khai Production (HTTP 404).
   - Trong khi đó, Website Production trên Vercel (`https://eduflow-edu-vn.vercel.app`, bundle `assets/index-OOgoM2ZY.js`) đã được cập nhật giao diện mới có nút `"Nâng cấp lên PLUS"` và gọi `get_my_upgrade_quote`.

2. **Nguyên nhân thứ hai phía Frontend (`SubscriptionCheckoutView.tsx` — đã sửa hoàn chỉnh trong đợt này):**
   - Trước khi sửa, khi `getMyUpgradeQuote` thất bại (nhận lỗi `404 PGRST202` từ Production hoặc lỗi mạng), hàm `loadServerQuote` gán `setServerQuote(null)` nhưng **bỏ qua lỗi im lặng**, khiến:
     - `effectiveProrationCreditVnd` rơi về `0` và ẩn hoàn toàn dòng khấu trừ BASIC.
     - `effectiveFinalAmountVnd` rơi về `resolvedAmountVnd` (**hiển thị nguyên giá PLUS 199.000 VND** như thể đó là số tiền nâng cấp chính thức).
     - Nút thanh toán không bị khóa khi báo giá lỗi.
   - Ngoài ra, `SubscriptionCheckoutView.tsx` trước đó thiếu bộ đếm chống race condition (`quoteSeqRef`) khi người dùng bấm đổi chu kỳ liên tục, thiếu nút xóa mã ưu đãi để tính lại báo giá ngay, và còn lặp lại họ tên/email không cần thiết.

---

## 2. Danh sách mã nguồn đã sửa

### 2.1. Website giáo viên (`D:\ToolNhapDiem\eduflow-web`)
1. [SubscriptionCheckoutView.tsx](file:///D:/ToolNhapDiem/eduflow-web/src/components/subscription/SubscriptionCheckoutView.tsx): Thiết kế lại toàn bộ giao diện nâng cấp `BASIC → PLUS` chuẩn Minimal Compact UI (tiêu đề `Nâng cấp lên EduFlow PLUS`, mô tả ngắn `Khấu trừ giá trị BASIC chưa sử dụng.`, khối thông tin gói hiện tại 4 ô không lặp tên/email, 3 chu kỳ, 5 quyền lợi PLUS ngắn gọn, nút `Xóa mã` ưu đãi, `quoteSeqRef` chống response cũ ghi đè response mới, khóa nút & hiển thị `"Chưa thể tính chi phí nâng cấp. Vui lòng thử lại."` khi báo giá lỗi — tuyệt đối không hiện nguyên giá PLUS khi lỗi, nút `Thanh toán nâng cấp` / `Đang tạo thanh toán...` / `Chưa mở thanh toán`).
2. [PricingView.tsx](file:///D:/ToolNhapDiem/eduflow-web/src/components/PricingView.tsx): Chuẩn hóa mô tả nút nâng cấp (`Khấu trừ giá trị BASIC chưa sử dụng.`), giữ nguyên cơ chế phân tách `purchasedBasePlanCode` vs quyền dùng thử / cấp tạm và chặn hạ gói `PLUS → BASIC` giữa kỳ.
3. [MySubscriptionPanel.tsx](file:///D:/ToolNhapDiem/eduflow-web/src/components/MySubscriptionPanel.tsx): Loại bỏ câu thông báo lỗi thời `(Nâng cấp giữa kỳ & hạ gói tự động: Đang phát triển.)`, cập nhật chính xác quy tắc nâng cấp `BASIC → PLUS` bất kỳ lúc nào và khấu trừ giá trị BASIC chưa sử dụng.
4. [PaymentResultView.tsx](file:///D:/ToolNhapDiem/eduflow-web/src/components/subscription/PaymentResultView.tsx): Hiển thị rõ `Khấu trừ BASIC đã áp dụng` và `Mã ưu đãi` trên màn hình kết quả thanh toán xác thực từ máy chủ.
5. [paymentOrderService.ts](file:///D:/ToolNhapDiem/eduflow-web/src/services/paymentOrderService.ts): Làm sạch thông điệp lỗi phía khách hàng (không lộ từ ngữ kỹ thuật `Migration`/`RPC`), bổ sung xử lý `CHECKOUT_IN_PROGRESS`.
6. [payment-checkout/index.ts](file:///D:/ToolNhapDiem/eduflow-web/supabase/functions/payment-checkout/index.ts): Bổ sung ánh xạ mã lỗi `PROMO_RETURNING_ONLY` an toàn bên cạnh đầy đủ mã lỗi proration/upgrade.
7. [20261130_14_v2_subscription_upgrade_proration.sql](file:///D:/ToolNhapDiem/eduflow-web/supabase/migrations/proposed/20261130_14_v2_subscription_upgrade_proration.sql): Bổ sung backfill idempotent qua `user_subscriptions.last_order_id` (ngoài `subscription_order_activations`), thêm `ORDER BY` xác định khi đọc subscription hiện hành, đồng bộ kiểm tra đối tượng `returning_expired` với Migration 15 và trả thêm cột `promotion_code` trong `admin_list_payment_orders`.
8. Kiểm thử cập nhật: [subscriptionUpgradeProration.test.ts](file:///D:/ToolNhapDiem/eduflow-web/src/utils/__tests__/subscriptionUpgradeProration.test.ts), [subscriptionPhase02b.test.ts](file:///D:/ToolNhapDiem/eduflow-web/src/utils/__tests__/subscriptionPhase02b.test.ts).

### 2.2. EduFlow Admin cục bộ (`D:\ToolNhapDiem\eduflow-bank-admin`)
1. [adminCommerceService.ts](file:///D:/ToolNhapDiem/eduflow-bank-admin/src/services/adminCommerceService.ts): Bổ sung trường `promotionCode` cho `AdminPaymentOrderRow` (tương thích ngược an toàn nếu DB chưa áp Migration 14).
2. [AdminBusinessManagementView.tsx](file:///D:/ToolNhapDiem/eduflow-bank-admin/src/components/views/AdminBusinessManagementView.tsx): Hiển thị đầy đủ ngay trên bảng đơn hàng & modal chi tiết: `Khách hàng`, `Gói cũ → Gói mới`, `Chu kỳ`, `Giá niêm yết`, `Khấu trừ BASIC`, `Khuyến mãi (kèm mã)`, `Cần thu / Thực thu xác minh`, `Trạng thái thanh toán`, `Trạng thái kích hoạt` và `Thời gian giao dịch`.
3. Kiểm thử Admin cập nhật: [adminUpgradeSync.test.ts](file:///D:/ToolNhapDiem/eduflow-bank-admin/src/services/__tests__/adminUpgradeSync.test.ts).

---

## 3. Trạng thái Database và RPC

| Thành phần | Trạng thái trên Production (`xjwzlynfkjnzuwuwgvgt`) | Trạng thái trong mã nguồn & PGlite cục bộ | Ghi chú |
| :--- | :--- | :--- | :--- |
| Migrations `01 → 13` | Đã áp dụng (`PASS read-only`) | Đã áp dụng & test hồi quy | Giữ nguyên giá `99k/199k/899k` (BASIC) và `199k/399k/1.899k` (PLUS), quota `8/40` & `25/180`, `is_purchasable = false`. |
| `subscription_paid_segments` | **Chưa có trên Production** (`HTTP 404 PGRST205`) | Có trong Proposed Migration 14 + RLS + backfill 2 lớp | Đợi Chủ dự án áp dụng Migration 14. |
| `get_my_upgrade_quote`, `fn_v2_compute_upgrade_proration` | **Chưa có trên Production** (`HTTP 404 PGRST202`) | Có trong Proposed Migration 14 (`PASS PGlite`) | Tính proration & promo 100% phía máy chủ. |
| `create_subscription_order` (proration) & `rpc_activate_paid_subscription` (upgrade) | Bản cũ Migration 10/13 (`UPGRADE_POLICY_PENDING`) | Bản nâng cấp trong Proposed Migration 14 (`PASS PGlite`) | Khóa advisory `pg_advisory_xact_lock`, partial unique index, không xóa lịch sử BASIC, giữ nguyên `ai_usage`. |
| `admin_list_payment_orders` (5 tham số + `promotion_code`) | Bản 4 tham số cũ | Có trong Proposed Migration 14 (`PASS PGlite`) | Admin cục bộ có cơ chế fallback an toàn nên không văng lỗi khi Production chưa chạy Migration 14. |
| `trial_grants`, `trial_program_config`, `trial-claim` | **Chưa có trên Production** (`HTTP 404`) | Có trong Proposed Migration 15 (`PASS PGlite`) | Mặc định tắt `enabled = false` khi triển khai. |
| Edge Functions (`payment-checkout`, `payment-status`, `payment-webhook`) | Đang chạy bản cũ (CORS chưa có `eduflow-edu-vn.vercel.app`) | Đã hoàn chỉnh & `deno check` / `deno test` PASS | Cần redeploy bằng `scripts/deploy-payos-functions.ps1` sau khi chạy Migration 14. |
| Cờ mở bán thương mại (`PAYMENTS_ENABLED`, `is_purchasable`, `order_creation_enabled`) | Đều đang **TẮT (`false`)** | Giữ nguyên trạng thái tắt | Tuân thủ Mục XII, không tự ý bật. |

---

## 4. Công thức tính tiền nâng cấp

1. **Giá trị BASIC còn lại (tính theo thời gian thực UTC phía PostgreSQL cho từng phân đoạn đã thực thanh toán trong `subscription_paid_segments`):**
   - Đoạn đang sử dụng ($S_i < T < E_i$): $\text{Credit}_i = \text{paid\_amount\_vnd}_i \times \frac{E_i - T}{E_i - S_i}$.
   - Đoạn gia hạn nối tiếp chưa bắt đầu ($S_i \ge T$): $\text{Credit}_i = \text{paid\_amount\_vnd}_i$ (bảo toàn 100%).
   - Đoạn đã hết hạn ($E_i \le T$), gói FREE, `trial_grants` 24h, `subscription_entitlement_overrides` tạm thời, đơn chưa thanh toán/hủy/hoàn tiền hoặc `admin_grant` `0đ`: $\text{Credit}_i = 0$.
   - Làm tròn thống nhất sau bước cộng tổng: `proration_credit_vnd = ROUND(SUM(Credit_i))::integer`.
2. **Thứ tự tính tổng thanh toán nâng cấp:**
   - Giá gói PLUS sau khuyến mãi hợp lệ (tính trên giá niêm yết PLUS): `price_after_promo_vnd = MAX(0, base_price_plus_vnd - promo_discount_vnd)`.
   - Số tiền nâng cấp phải trả: `raw_net_vnd = price_after_promo_vnd - proration_credit_vnd`.
3. **Ngưỡng bảo vệ payOS & bảo toàn phần dư:**
   - Nếu `raw_net_vnd <= 0` → chặn (`CREDIT_EXCEEDS_TARGET` / `ZERO_AMOUNT_UPGRADE`), không tạo đơn âm hoặc đơn `0đ` sang payOS, không xóa phần BASIC dư, gợi ý chu kỳ PLUS dài hơn (`3 tháng` hoặc `1 năm`).
   - Nếu `0 < raw_net_vnd < 2.000 VND` → chặn (`BELOW_PAYOS_MIN`), gợi ý chu kỳ PLUS dài hơn.
   - Chỉ tạo đơn khi `final_amount_vnd >= 2.000 VND`; đơn nâng cấp đóng băng báo giá & ưu đãi trong `30 phút`.

---

## 5. Kết quả đối chiếu báo giá trên dữ liệu thật và dữ liệu kiểm thử

| Môi trường / Nguồn đối chiếu | Kịch bản kiểm chứng | Kết quả thực tế | Trạng thái |
| :--- | :--- | :--- | :--- |
| **Supabase Production (`xjwzlynfkjnzuwuwgvgt`) – Read-only** | Kiểm tra bảng giá `subscription_plans` công khai | FREE (`0đ`, `0/0`), BASIC (`99.000 / 199.000 / 899.000 VND`, `8/40`, `is_purchasable = false`), PLUS (`199.000 / 399.000 / 1.899.000 VND`, `25/180`, `is_purchasable = false`) | **PASS thực tế** |
| **Supabase Production – Read-only** | Kiểm tra sự tồn tại bảng/RPC nâng cấp | `subscription_paid_segments`, `get_my_upgrade_quote`, `fn_v2_compute_upgrade_proration` trả `HTTP 404` (`PGRST205`/`PGRST202`) → khẳng định chính xác lý do trên Production chưa có khấu trừ | **PASS thực tế (chẩn đoán)** |
| **Vercel Production (`https://eduflow-edu-vn.vercel.app`) – Read-only** | Kiểm tra bundle JS đang phục vụ | `HTTP 200`, `index-OOgoM2ZY.js` đã gọi `get_my_upgrade_quote` và render `"Nâng cấp lên PLUS"` (nhưng cần bản build mới để khóa nút + hiện thông báo lỗi chuẩn khi API chưa sẵn sàng) | **PASS thực tế (chẩn đoán)** |
| **PostgreSQL PGlite (`01 → 13 + Proposed 14`)** | BASIC 1m (`99k`, còn `15/30` ngày) → PLUS 1m / 3m / 12m | Khấu trừ `49.500đ` → Thực trả `149.500đ` (1m), `349.500đ` (3m), `1.849.500đ` (12m) | **PASS kiểm thử cục bộ** |
| **PostgreSQL PGlite** | BASIC mua bằng mã `BASIC20` (`79.200đ`, còn 50%) + gia hạn `BASIC 1m` (`99.000đ` chưa dùng) → PLUS 3m (`399k`) kèm mã `UPG10` (`-10%`) | Khấu trừ đúng `39.600 + 99.000 = 138.600đ`; giảm PLUS 10% còn `359.100đ`; thực trả `220.500đ` | **PASS kiểm thử cục bộ** |
| **PostgreSQL PGlite** | BASIC 1 năm (`899k`) còn hạn → PLUS 1m (`199k`) vs PLUS 12m (`1.899k`); và BASIC còn ~1 giờ (`1.249đ`) → PLUS 1m | Chặn `CREDIT_EXCEEDS_TARGET` cho PLUS 1m & gợi ý `yearly`; cho phép PLUS 12m; còn 1 giờ khấu trừ đúng theo giây | **PASS kiểm thử cục bộ** |
| **PostgreSQL PGlite** | Giao dịch payOS tiền thật trên Production | Không chạy giao dịch tiền thật | **NOT TESTED** |

---

## 6. Kết quả kiểm thử

| Hạng mục kiểm thử | Môi trường | Kết quả chi tiết | Phân loại |
| :--- | :--- | :--- | :--- |
| **PostgreSQL Migration 14 (`01 → 13 + 14`)** | PGlite cục bộ (`test_migration14_upgrade_proration.mjs`) | **28/28 kịch bản nghiệp vụ, bảo mật, RLS, race condition, webhook trùng, giữ nguyên AI quota/giáo án PASS 100%** (bao gồm PLUS 1m/3m/12m & BASIC gần hết hạn) | **PASS kiểm thử cục bộ** |
| **Hồi quy Migration 13 & Migration 15 (`01 → 13 + 14 + 15`)** | PGlite cục bộ (`test_migration13_admin_business.mjs`, `test_migration15_trial_anti_abuse.mjs`) | **PASS 100%** (xác nhận tương thích trọn vẹn giữa nâng cấp, khuyến mãi `returning_expired` và dùng thử PLUS 24h) | **PASS kiểm thử cục bộ** |
| **Supabase Edge Functions (Deno)** | `deno check` + `deno test` cục bộ | **5/5 functions check PASS; 19/19 Deno unit tests PASS** (`payosClient_test`, `antiAbuse_test`, `geminiConfig_test`, `quickQuestionsTask_test`) | **PASS kiểm thử cục bộ** |
| **Website giáo viên (`eduflow-web`)** | Vitest + `tsc -b && vite build` | **58/58 test files, 549/549 tests PASS** (`15.76s`); **Production build PASS** (`4.06s`, bundle chính `index` ~`255.93 kB`) | **PASS kiểm thử cục bộ** |
| **EduFlow Admin (`eduflow-bank-admin`)** | Vitest + `tsc -b && vite build` | **20/20 test files, 178/178 tests PASS** (`18.16s`); **Production build PASS** (`2.02s`) | **PASS kiểm thử cục bộ** |
| **Giao diện Responsive 8 kích thước & luồng tương tác** | Headless Chrome CDP (`320×568`, `375×667`, `390×844`, `430×932`, `768×1024`, `1024×768`, `1366×768`, `1920×1080`) trên bản build thật | **8/8 viewports `overflowPx = 0`**, áp dụng/xóa mã `UPG10` (`129.600 VND` ↔ `149.500 VND`), báo giá lỗi (`404 PGRST202`) khóa nút & không hiển thị nguyên giá PLUS, Admin hiển thị đủ cột nâng cấp, **0 lỗi console / 0 page error** | **MOCK** (giả lập phản hồi Supabase qua Chrome Fetch interception trên build `dist` thật) |
| **Thanh toán VietQR payOS thực tế & Safari/Chrome trên iPhone/iPad thật** | Thiết bị thật & cổng payOS Production | Chưa thực hiện vì Migration 14 chưa áp Production, `PAYMENTS_ENABLED = false` và tuân thủ không phát sinh giao dịch tiền thật | **NOT TESTED** |

---

## 7. Ảnh giao diện Desktop, Mobile và Tablet

*(Các ảnh chụp xuất từ bản build production thật `eduflow-web/dist` và `eduflow-bank-admin/dist` qua Chrome DevTools giả lập thiết bị kèm dữ liệu Supabase mock hợp lệ)*:

- **Desktop `1366×768` – Nâng cấp `BASIC → PLUS` (hai cột, khấu trừ `-49.500 VND`, nút `Thanh toán nâng cấp`):**
  [upgrade_v2_checkout_desktop_1366x768.png](file:///C:/Users/Administrator/.gemini/antigravity/brain/28325566-43c3-4476-b7fa-4f7784ce8865/upgrade_v2_checkout_desktop_1366x768.png)
- **Tablet `768×1024` – Giao diện Tablet kèm Navigation Rail 68px (`0px` tràn ngang):**
  [upgrade_v2_checkout_tablet_768x1024.png](file:///C:/Users/Administrator/.gemini/antigravity/brain/28325566-43c3-4476-b7fa-4f7784ce8865/upgrade_v2_checkout_tablet_768x1024.png)
- **Mobile `390×844` – Phần đầu & thông tin gói BASIC / 3 chu kỳ / quyền lợi PLUS:**
  [upgrade_v2_checkout_mobile_390x844.png](file:///C:/Users/Administrator/.gemini/antigravity/brain/28325566-43c3-4476-b7fa-4f7784ce8865/upgrade_v2_checkout_mobile_390x844.png)
- **Mobile `390×844` – Tóm tắt thanh toán (`149.500 VND`) & nút `Thanh toán nâng cấp`:**
  [upgrade_v2_checkout_mobile_bottom_390x844.png](file:///C:/Users/Administrator/.gemini/antigravity/brain/28325566-43c3-4476-b7fa-4f7784ce8865/upgrade_v2_checkout_mobile_bottom_390x844.png)
- **Trạng thái an toàn khi báo giá lỗi (`404 PGRST202` — không hiển thị nguyên giá PLUS, khóa nút thanh toán):**
  [upgrade_v2_quote_error_1366x768.png](file:///C:/Users/Administrator/.gemini/antigravity/brain/28325566-43c3-4476-b7fa-4f7784ce8865/upgrade_v2_quote_error_1366x768.png)
- **EduFlow Admin `1366×768` – Danh sách đơn hàng nâng cấp `BASIC → PLUS` có Giá niêm yết, Khấu trừ BASIC, Khuyến mãi & Thực thu xác minh:**
  [upgrade_v2_admin_orders_1366x768.png](file:///C:/Users/Administrator/.gemini/antigravity/brain/28325566-43c3-4476-b7fa-4f7784ce8865/upgrade_v2_admin_orders_1366x768.png)

---

## 8. Các thay đổi trên Admin

- Bảng **Đơn hàng thanh toán** (`AdminBusinessManagementView.tsx`) và dịch vụ `adminCommerceService.ts` đã hiển thị trọn vẹn cho mỗi đơn nâng cấp:
  - Khách hàng (họ tên, email/UUID), tuyến chuyển gói (`BASIC → PLUS`), chu kỳ (`monthly / quarterly / yearly`).
  - **Giá niêm yết**, **Khấu trừ BASIC**, **Khuyến mãi (kèm `promotionCode`)**, **Cần thu** & **Thực thu đã xác minh**.
  - Trạng thái thanh toán (`status`), trạng thái kích hoạt (`activationStatus`), đối soát (`reconciliationStatus`) và thời gian giao dịch (`createdAt`).
- **Nguyên tắc doanh thu giữ vững:** Doanh thu thực tế (`verified_transaction_vnd`) chỉ tính `COALESCE(paid_amount_vnd, amount_vnd)` của đơn `status = 'paid'`; không cộng `proration_credit_vnd` thành doanh thu mới và không tính gói dùng thử miễn phí thành doanh thu.
- **Website giáo viên vẫn hoạt động độc lập 100%** ngay cả khi ứng dụng Admin cục bộ tắt; ngược lại Admin có cơ chế fallback an toàn nếu Production chưa áp Migration 14.

---

## 9. Trạng thái sẵn sàng triển khai

- **Mã nguồn Website giáo viên (`eduflow-web`) & Admin (`eduflow-bank-admin`):** **Sẵn sàng** (build sạch, toàn bộ test SQL/Deno/Vitest cục bộ PASS 100%).
- **Môi trường Production hiện tại:** **CHƯA hoạt động nâng cấp khấu trừ thật trên `https://eduflow-edu-vn.vercel.app`** cho đến khi hoàn tất triển khai **Proposed Migration 14**, redeploy 3 Edge Functions thanh toán và push/deploy bản `eduflow-web` mới lên Vercel.
- Sau khi deploy bản `eduflow-web` mới (ngay cả trước khi chạy Migration 14), giao diện sẽ **không còn hiển thị nhầm nguyên giá PLUS 199.000đ** mà tự khóa an toàn với thông báo `"Chưa thể tính chi phí nâng cấp. Vui lòng thử lại."` cho tới khi backend hoàn tất đồng bộ.

---

## 10. Các bước chủ dự án cần thực hiện tiếp theo

*(Tuân thủ Mục XII: hệ thống chưa tự đẩy GitHub, chưa deploy Vercel và chưa chạy SQL ghi lên Production để chờ Chủ dự án xác nhận)*:

1. **Sao lưu Production (`xjwzlynfkjnzuwuwgvgt`):** Chụp snapshot/backup database trên Supabase Dashboard trước khi chạy migration mới.
2. **Áp dụng Migration 14 lên Supabase Production:**
   - Di chuyển [20261130_14_v2_subscription_upgrade_proration.sql](file:///D:/ToolNhapDiem/eduflow-web/supabase/migrations/proposed/20261130_14_v2_subscription_upgrade_proration.sql) vào `supabase/migrations/` (và thực thi tuần tự trên Supabase Production SQL Editor hoặc `supabase db push` sau khi kiểm tra).
   - Xác minh đọc bảng `subscription_paid_segments` đã backfill đầy đủ các đơn BASIC trước đó và bảng giá/cờ `is_purchasable = false` vẫn giữ nguyên.
3. **Cập nhật 3 Edge Functions thanh toán lên Supabase Production:**
   - Đảm bảo Secret `ALLOWED_ORIGINS` trên Supabase có `https://eduflow-edu-vn.vercel.app,https://eduflow-sepia-two.vercel.app`.
   - Chạy [deploy-payos-functions.ps1](file:///D:/ToolNhapDiem/eduflow-web/scripts/deploy-payos-functions.ps1) để triển khai `payment-checkout`, `payment-status`, `payment-webhook` kèm `_shared/payment/cors.ts` mới.
4. **Cập nhật Website giáo viên lên GitHub & Vercel (`https://eduflow-edu-vn.vercel.app`):**
   - Chỉ commit và push `D:\ToolNhapDiem\eduflow-web` lên GitHub (`eduflow-bank-admin` không nằm trong Git và giữ nguyên cục bộ).
   - Chờ Vercel build hoàn tất và kiểm tra bằng tài khoản có gói BASIC đang hoạt động (trên Allowlist kiểm thử trước khi mở bán đại trà).
5. **Bật mở bán có kiểm soát (khi Chủ dự án sẵn sàng):**
   - Kiểm thử luồng `BASIC → PLUS` với tài khoản Allowlist trên Production (chọn `PAYMENTS_ENABLED` hoặc Allowlist theo quy trình nội bộ) và kiểm tra đối chiếu trên EduFlow Admin cục bộ trước khi bật `is_purchasable = true` và `order_creation_enabled = true`.
