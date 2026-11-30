# BÁO CÁO NGHIỆM THU HOÀN THIỆN CHÍNH SÁCH NÂNG CẤP GÓI DỊCH VỤ & KHẤU TRỪ (PRORATION) – EDUFLOW V2

- **Ngày lập báo cáo:** 30/11/2026
- **Nhánh phát triển (`eduflow-web`):** `feature/eduflow-v2-subscriptions`
- **Website giáo viên (chính thức):** `https://eduflow-edu-vn.vercel.app` (duy trì tương thích domain cũ `https://eduflow-sepia-two.vercel.app`)
- **Ứng dụng quản trị:** `D:\ToolNhapDiem\eduflow-bank-admin` (chạy cục bộ riêng, không push GitHub / không deploy công khai)
- **Supabase Production:** `xjwzlynfkjnzuwuwgvgt` (**CHƯA** áp dụng Migration 14, **CHƯA** deploy Edge Functions, **CHƯA** thay đổi bảng giá/hạn mức hay dữ liệu khách hàng thật)
- **Trạng thái kiểm thử:** **29/29 kịch bản PASS 100%** (28 kịch bản PostgreSQL PGlite thực thi Migration `01 → 13 + Proposed 14` + 537/537 Vitest `eduflow-web` + 175/175 Vitest `eduflow-bank-admin` + 4/4 Deno type-check & 3/3 Deno test + kiểm chứng giao diện thực tế Desktop `1366×768` & Mobile `390×844` với `0px` tràn ngang).

---

## 1. Chính sách chuyển đổi gói dịch vụ (FREE / BASIC / PLUS)

Hệ thống thiết lập thứ tự cấp bậc thống nhất: `FREE (tier 0) → BASIC (tier 1) → PLUS (tier 2)`.

| Trạng thái hiện tại (Gói gốc thực mua) | Đích chọn | Chính sách xử lý | Ghi chú kỹ thuật |
| :--- | :--- | :--- | :--- |
| `FREE` (hoặc gói trả phí đã `expired`) | `BASIC` / `PLUS` | **Cho phép (`new`)** | Tính theo giá niêm yết từ DB trừ ưu đãi hợp lệ (nếu có). |
| `BASIC` đang còn hạn (`active`) | `BASIC` | **Cho phép gia hạn (`renewal`)** | Cộng nối tiếp thời hạn vào `expires_at` hiện tại. |
| `BASIC` đang còn hạn (`active`) | `PLUS` | **Cho phép nâng cấp giữa kỳ bất kỳ lúc nào (`upgrade`)** | Áp dụng khấu trừ giá trị BASIC chưa sử dụng (Proration tính 100% phía máy chủ). |
| `PLUS` đang còn hạn (`active`, trả phí) | `PLUS` | **Cho phép gia hạn (`renewal`)** | Cộng nối tiếp thời hạn vào `expires_at` hiện tại. |
| `PLUS` đang còn hạn (`active`, trả phí) | `BASIC` | **Chặn giữa kỳ (`DOWNGRADE_NOT_ALLOWED`)** | Hiển thị thông báo: *"Bạn có thể đăng ký BASIC sau khi gói PLUS hết hạn."* kèm ngày hết hạn hiện tại. Sau khi hết hạn PLUS, giáo viên đăng ký lại BASIC bình thường. |
| `BASIC` / `PLUS` đang còn hạn | `FREE` | **Không cho hạ giữa kỳ (`FREE_DOWNGRADE_NOT_SUPPORTED`)** | EduFlow không tự động trừ tiền; khi hết hạn gói trả phí, tài khoản tự động trở về `FREE`. |
| Đang hưởng **quyền dùng thử / cấp tạm (`subscription_entitlement_overrides`)** hoặc gói cấp miễn phí không thanh toán (`admin_grant`, `0đ`) | `BASIC` / `PLUS` | **Cho phép mua bình thường (`new`) với khấu trừ = `0đ`** | Tách bạch hoàn toàn `base subscription` (gói trả phí thật) với `entitlement override`. Khi quyền dùng thử/tạm thời hết hạn, gói trả phí giáo viên đã mua **không bao giờ bị ghi đè hay mất quyền**. |

> **Báo cáo rà soát cơ chế dùng thử PLUS 1 ngày cho tài khoản mới (Mục IV):**
> Sau khi kiểm tra toàn bộ migrations `01 → 13` và luồng đăng ký tài khoản trên Production, hệ thống **hiện chưa có trigger tự động tặng 1 ngày dùng thử PLUS khi giáo viên mới đăng ký** (chỉ có cơ chế Admin cấp quyền tạm thời `subscription_entitlement_overrides` tối đa 48 giờ từ Migration 11 và `admin_grant`). Tuân thủ nguyên tắc không tự ý tạo mới cơ chế ngoài phạm vi, bản nâng cấp này đã đảm bảo tương thích trọn vẹn với cả `subscription_entitlement_overrides` lẫn gói cấp không thu tiền (`0đ` khấu trừ, không chặn mua BASIC/PLUS); đề xuất triển khai cơ chế tặng 1 ngày dùng thử PLUS tự động được đưa vào **Mục 16** để chủ dự án phê duyệt riêng.

---

## 2. Công thức tính giá nâng cấp (Server-side Proration)

Toàn bộ công thức tính chênh lệch được tập trung thành một **Single Source of Truth duy nhất phía PostgreSQL** trong hàm nội bộ `public.fn_v2_compute_upgrade_proration` (gọi qua RPC `public.get_my_upgrade_quote` và `public.create_subscription_order`). Frontend tuyệt đối không tự tính và không gửi số tiền thanh toán.

### 2.1. Công thức chuẩn

1. **Giá trị còn lại của từng đoạn chu kỳ BASIC đã trả tiền (`subscription_paid_segments`):**
   - Với mỗi đoạn chu kỳ `i` có `paid_amount_vnd > 0`, thời gian bắt đầu `S_i`, kết thúc `E_i`, tại thời điểm tính giá `T = now()` (UTC):
     - Nếu `E_i <= T`: đoạn đã dùng hết → giá trị còn lại = `0`.
     - Nếu `S_i >= T`: đoạn gia hạn nối tiếp chưa bắt đầu → tỷ lệ còn lại = `100%`, giá trị còn lại = `paid_amount_vnd`.
     - Nếu `S_i < T < E_i`: tỷ lệ còn lại theo giây chính xác `EXTRACT(EPOCH FROM (E_i - T)) / EXTRACT(EPOCH FROM (E_i - S_i))`, giá trị còn lại = `paid_amount_vnd * tỷ_lệ_còn_lại`.
2. **Tổng khấu trừ BASIC (làm tròn 1 lần thống nhất ở bước tổng):**
   - `proration_credit_vnd = ROUND(SUM(giá_trị_còn_lại_i))::integer` (kẹp trong khoảng `[0, tổng_tiền_thực_trả_BASIC]`).
   - Trường hợp nâng cấp từ `admin_grant` / `override` / đơn `0đ`: `proration_credit_vnd = 0`.
3. **Giá gói PLUS sau ưu đãi và số tiền cần thanh toán:**
   - `price_after_promo_vnd = MAX(0, base_price_plus_vnd - promo_discount_vnd)`
   - `raw_net_vnd = price_after_promo_vnd - proration_credit_vnd`
   - `final_amount_vnd = raw_net_vnd` (chỉ tạo đơn payOS khi `final_amount_vnd >= 2.000 VND`).

### 2.2. Ví dụ kiểm chứng chuẩn

- Giáo viên mua `BASIC 1 tháng` thực trả `99.000 VND`, đã sử dụng đúng 15/30 ngày → còn 15/30 ngày (`50%`):
  - `proration_credit_vnd = ROUND(99.000 × 0.5) = 49.500 VND`.
  - Chọn nâng cấp lên `PLUS 1 tháng` (`199.000 VND`, không mã ưu đãi):
    - `final_amount_vnd = 199.000 - 49.500 = 149.500 VND`.
  - Nếu có mã ưu đãi nâng cấp `UPG10` giảm `10%` trên giá PLUS (`19.900 VND`):
    - `price_after_promo_vnd = 199.000 - 19.900 = 179.100 VND`
    - `final_amount_vnd = 179.100 - 49.500 = 129.600 VND`.

### 2.3. Xử lý trường hợp khấu trừ lớn hơn / bằng giá PLUS hoặc dưới mức tối thiểu payOS (`2.000 VND`)

Ví dụ: Giáo viên đang có `BASIC 1 năm` (`899.000 VND`, còn 330 ngày → khấu trừ ~`812.795 VND`) nhưng chọn nâng cấp `PLUS 1 tháng` (`199.000 VND`) hoặc `PLUS 3 tháng` (`399.000 VND`):

- Hệ thống **TUYỆT ĐỐI KHÔNG** tạo đơn âm, **KHÔNG** tạo đơn `0đ` đẩy sang payOS và **KHÔNG** xóa mất phần giá trị BASIC dư của khách hàng.
- Trả mã chặn an toàn:
  - `CREDIT_EXCEEDS_TARGET` (nếu `raw_net_vnd < 0`)
  - `ZERO_AMOUNT_UPGRADE` (nếu `raw_net_vnd = 0`)
  - `BELOW_PAYOS_MIN` (nếu `0 < raw_net_vnd < 2.000 VND`)
- Kèm danh sách `suggested_billing_cycles` (ví dụ gợi ý chọn `PLUS 1 năm` — khi đó `1.899.000 - 812.795 = 1.086.205 VND`, bảo toàn 100% giá trị BASIC đã trả).

---

## 3. Xử lý các chu kỳ đã gia hạn nhiều lần (`subscription_paid_segments`)

- **Bảng mới `public.subscription_paid_segments`** (bật RLS, chỉ owner đọc được dòng của mình, không cho client tự ghi):
  - Mỗi đơn `payment_orders` đã thanh toán & kích hoạt tương ứng đúng 1 bản ghi (`UNIQUE (payment_order_id)`) lưu rõ `segment_starts_at`, `segment_ends_at`, `paid_amount_vnd` (số tiền thực thu đã trừ ưu đãi trước đó), `billing_cycle`, `status` (`active | consumed_by_upgrade | expired`).
  - Khi giáo viên mua `BASIC 1 tháng` (ví dụ có mã giảm 20% thực trả `79.200đ`), sau đó gia hạn thêm `BASIC 3 tháng` (`199.000đ`), bảng lưu đủ 2 đoạn độc lập:
    - Đoạn 1 tính theo tỷ lệ thời gian còn lại trên `79.200đ`.
    - Đoạn 2 chưa bắt đầu nên giữ nguyên `100%` giá trị `199.000đ`.
    - Tổng khấu trừ là tổng chính xác của cả 2 đoạn, không dùng giá niêm yết hiện tại thay cho số tiền khách đã thực trả.
- **Backfill dữ liệu hiện hữu an toàn & không đoán bừa:**
  - Migration 14 backfill idempotent các đoạn đã kích hoạt từ `subscription_order_activations JOIN payment_orders`.
  - Nếu phát hiện tài khoản có gói BASIC trả phí (`source = 'payment_order'`) đang hoạt động nhưng thiếu lịch sử đối soát `subscription_paid_segments`, hệ thống trả mã `UNRECONCILED_PAYMENT_HISTORY` để Admin kiểm tra thay vì tự suy đoán số tiền khấu trừ.

---

## 4. Tích hợp chương trình ưu đãi (Promotions)

- Mở rộng `promotions.target_audience` (trên DB, Teacher Web và EduFlow Admin) bổ sung giá trị **`plan_upgrade`** (*Khách nâng cấp gói*).
- **Quy tắc kết hợp ưu đãi khi nâng cấp:**
  1. Ưu đãi dành riêng cho khách mới (`new_customers`) **không áp dụng** cho giao dịch `upgrade` (hoặc `renewal`).
  2. Ưu đãi `plan_upgrade` chỉ áp dụng khi giao dịch là `upgrade` hợp lệ (`BASIC → PLUS`).
  3. Ưu đãi giảm giá luôn tính trên **giá gốc của gói PLUS** (`promo_discount_vnd`), sau đó mới trừ `proration_credit_vnd` (không áp % ưu đãi lên tiền khấu trừ và không tính chồng nhiều mã).
  4. **Đóng băng snapshot ưu đãi (`promotion_snapshot`) và khấu trừ (`proration_snapshot`)** ngay lúc tạo đơn hàng; nếu Admin tắt/đổi chương trình ưu đãi trong lúc khách đang thanh toán đơn hợp lệ, đơn đang thanh toán vẫn giữ đúng số tiền đã chốt.
  5. **Tách biệt hạch toán:** `promotion_redemptions.discount_amount_vnd` chỉ ghi phần chi phí ưu đãi, tuyệt đối không gộp `proration_credit_vnd` vào ngân sách khuyến mãi.

---

## 5. Database Migration 14 (Proposed – Chưa chạy Production)

- **File migration đề xuất:** [20261130_14_v2_subscription_upgrade_proration.sql](file:///D:/ToolNhapDiem/eduflow-web/supabase/migrations/proposed/20261130_14_v2_subscription_upgrade_proration.sql)
- **Nguyên tắc an toàn:** Không chỉnh sửa Migration 13 hay bất kỳ migration `01 → 13` nào đã áp dụng; mọi thay đổi đều mang tính mở rộng (additive) và có script Rollback an toàn đi kèm ở cuối file.
- **Các hạng mục chính trong Migration 14:**
  1. `user_subscriptions`: thêm cột `upgraded_to_subscription_id`, `upgraded_at`, `version` (`INTEGER NOT NULL DEFAULT 1`), mở rộng `status` thêm `'upgraded'`, trigger `trg_v2_user_subscriptions_bump_version` tự tăng version mỗi khi thay đổi gói/hạn.
  2. Bảng mới `public.subscription_paid_segments` + RLS + index + backfill idempotent từ `subscription_order_activations`.
  3. `payment_orders`: thêm cột `transaction_type` (`new | renewal | upgrade`), `source_subscription_id`, `source_subscription_version`, `source_plan_code`, `source_expires_at`, `proration_credit_vnd`, `proration_snapshot` + partial unique index `uq_payment_orders_one_pending_upgrade_per_user`.
  4. `promotions`: cập nhật constraint `target_audience` thêm `'plan_upgrade'`.
  5. Các hàm & RPC: `fn_v2_compute_upgrade_proration`, `get_my_upgrade_quote`, `preview_promotion_for_checkout`, `create_subscription_order`, `rpc_activate_paid_subscription`, `get_my_payment_orders`, `admin_list_payment_orders` (thêm tham số lọc `p_transaction_type DEFAULT 'all'`), `admin_get_business_overview`.
  6. Giữ nguyên `subscription_plans` (giá BASIC `99k/199k/899k`, PLUS `199k/399k/1.899k`, quota `8/40` & `25/180`, và không tự bật `is_purchasable`).

---

## 6. RPC và Edge Functions

- **CORS & Domain Production:** Cập nhật [cors.ts](file:///D:/ToolNhapDiem/eduflow-web/supabase/functions/_shared/payment/cors.ts) bổ sung `https://eduflow-edu-vn.vercel.app` song song với `https://eduflow-sepia-two.vercel.app`.
- **`payment-checkout` ([index.ts](file:///D:/ToolNhapDiem/eduflow-web/supabase/functions/payment-checkout/index.ts)):**
  - Chuyển tiếp `requestType` (`new | renewal | upgrade`), không nhận số tiền từ client.
  - Chuẩn hóa mã lỗi mới: `CREDIT_EXCEEDS_TARGET`, `ZERO_AMOUNT_UPGRADE`, `BELOW_PAYOS_MIN`, `PENDING_CONFLICTING_ORDER`, `UNRECONCILED_PAYMENT_HISTORY`, `FREE_DOWNGRADE_NOT_SUPPORTED`, `DOWNGRADE_NOT_ALLOWED`.
  - Trả về đầy đủ DTO đơn hàng gồm `transaction_type`, `source_plan_code`, `source_expires_at`, `proration_credit_vnd`, `proration_snapshot`.
- **`payment-status` ([index.ts](file:///D:/ToolNhapDiem/eduflow-web/supabase/functions/payment-status/index.ts)):**
  - Đồng bộ trạng thái thanh toán từ payOS và kích hoạt gói PLUS tự động kèm trả đầy đủ thông tin nâng cấp/khấu trừ trong DTO.
- **Kiểm thử Deno:** `deno check` 4/4 Edge Functions (`payment-checkout`, `payment-status`, `payment-webhook`, `ai-gateway`) và `deno test` **PASS 100% (exit code 0)**.

---

## 7. Kích hoạt Subscription khi nâng cấp thành công

Trong `rpc_activate_paid_subscription`:
1. Khóa giao dịch theo `user_id` (`pg_advisory_xact_lock`) và khóa dòng `payment_orders` (`FOR UPDATE`).
2. Kiểm tra tính idempotent (`subscription_order_activations`) — webhook gọi lặp nhiều lần không kích hoạt trùng, không cộng dồn thời hạn sai.
3. Đối chiếu `source_subscription_id`, `source_subscription_version` và trạng thái các `subscription_paid_segments` nguồn:
   - Nếu hợp lệ: đánh dấu các đoạn BASIC nguồn thành `consumed_by_upgrade`, chuyển bản ghi `user_subscriptions` BASIC sang `status = 'upgraded'` (lưu `upgraded_to_subscription_id`, `upgraded_at` — **không xóa lịch sử BASIC**), tạo bản ghi `user_subscriptions` PLUS `status = 'active'` với `started_at = now()`, `expires_at = now() + chu_kỳ_mới`, đồng thời tạo đoạn `subscription_paid_segments` mới cho PLUS.
   - Ghi nhận thông báo hệ thống & audit log.

---

## 8. Chống giao dịch trùng, xung đột và thanh toán trễ

| Tình huống rủi ro | Cơ chế bảo vệ đã cài đặt |
| :--- | :--- |
| Mở 2 tab bấm nâng cấp `BASIC → PLUS` cùng lúc | `pg_advisory_xact_lock` + partial unique index `uq_payment_orders_one_pending_upgrade_per_user` + kiểm tra đơn pending xung đột (`PENDING_CONFLICTING_ORDER`). |
| Vừa có đơn gia hạn BASIC `pending`, vừa tạo đơn nâng cấp PLUS | Chặn tạo đơn xung đột (`PENDING_CONFLICTING_ORDER`), yêu cầu thanh toán hoặc hủy đơn pending cũ trước. |
| Gửi lại `idempotency_key` với gói/chu kỳ khác | Phát hiện xung đột khóa và từ chối (`IDEMPOTENCY_KEY_CONFLICT`). |
| Admin sửa giá gói hoặc sửa ưu đãi sau khi khách đã tạo đơn | Đơn đã tạo giữ nguyên snapshot giá, ưu đãi & khấu trừ đã đóng băng trong thời hạn hiệu lực báo giá (`30 phút`). |
| Admin thay đổi subscription của khách hoặc gói BASIC bị đổi trong lúc khách đang thanh toán đơn nâng cấp | `rpc_activate_paid_subscription` phát hiện lệch `version` / segment đã tiêu thụ → không kích hoạt bừa, chuyển trạng thái `UPGRADE_SOURCE_CHANGED_REVIEW` / `PRORATION_CREDIT_ALREADY_CONSUMED` vào hàng đợi đối soát Admin (vẫn bảo toàn tiền đã thu). |
| Webhook payOS trả sai số tiền (`amount` bị sửa) | `rpc_record_payment_settlement` đánh dấu `needs_reconciliation` (`AMOUNT_MISMATCH`), không kích hoạt gói. |
| Thanh toán sau khi đơn đã `expired` / `cancelled` | Ghi nhận đối soát thanh toán trễ (`LATE_PAYMENT_NEEDS_RECONCILIATION`), không tự ý kích hoạt sai giá/sai hạn mức. |

---

## 9. Quản lý Quota AI và dữ liệu giáo viên sau nâng cấp

- **Quota AI nâng ngay lập tức lên PLUS (`25 lượt/ngày`, `180 lượt/tháng`), KHÔNG reset số lượt đã dùng trong ngày/tháng:**
  - Ví dụ kiểm chứng trên PostgreSQL: giáo viên đã dùng `5` lượt AI ở gói BASIC (`5/8 ngày`, `5/40 tháng`), sau khi nâng cấp PLUS ngay trong ngày → `get_my_ai_usage()` trả về `daily_limit = 25`, `daily_used = 5`, `daily_remaining = 20`, `monthly_limit = 180`, `monthly_used = 5`, `monthly_remaining = 175`.
- **Toàn bộ dữ liệu giáo viên được bảo toàn 100%:** lớp học, bảng điểm, giáo án (`teacher_materials`), đề thi, bài thuyết giảng, câu hỏi cá nhân và lịch sử thanh toán cũ không bị ảnh hưởng.

---

## 10. Giao diện giáo viên (Web + Mobile App + PWA)

- **Các tệp đã cập nhật:**
  - [PricingView.tsx](file:///D:/ToolNhapDiem/eduflow-web/src/components/PricingView.tsx)
  - [SubscriptionCheckoutView.tsx](file:///D:/ToolNhapDiem/eduflow-web/src/components/subscription/SubscriptionCheckoutView.tsx)
  - [PaymentOrderHistory.tsx](file:///D:/ToolNhapDiem/eduflow-web/src/components/subscription/PaymentOrderHistory.tsx)
  - [PolicyCenterModal.tsx](file:///D:/ToolNhapDiem/eduflow-web/src/components/legal/PolicyCenterModal.tsx)
  - [paymentOrderService.ts](file:///D:/ToolNhapDiem/eduflow-web/src/services/paymentOrderService.ts)
  - [promotionAndCmsService.ts](file:///D:/ToolNhapDiem/eduflow-web/src/services/promotionAndCmsService.ts)
  - [paymentOrder.ts](file:///D:/ToolNhapDiem/eduflow-web/src/types/paymentOrder.ts)
- **Thay đổi trọng tâm:**
  - Xóa hoàn toàn các thông báo cũ lỗi thời: *"Chưa hỗ trợ đổi gói giữa kỳ"*, *"Chính sách tính chênh lệch sẽ được chốt ở Phase 05C"*, *"Phase 05B"*.
  - Đang dùng BASIC → nút trên thẻ PLUS hiển thị **`Nâng cấp lên PLUS`** (mở thanh toán khi gói `is_purchasable` hoặc tài khoản thuộc allowlist).
  - Màn hình Checkout nâng cấp gọi trực tiếp `get_my_upgrade_quote` từ máy chủ và hiển thị tinh gọn, rõ ràng: **Gói hiện tại**, **Gói nâng cấp**, **Chu kỳ mới**, **Giá gói PLUS**, **Ưu đãi** (nếu có), **Khấu trừ BASIC còn lại**, **Tổng thanh toán**, **Thời hạn dự kiến** và chú thích *"Giá trị còn lại của gói BASIC được khấu trừ vào chi phí nâng cấp PLUS."*
  - Đang dùng PLUS trả phí → thẻ BASIC hiển thị thông báo: *"Bạn có thể đăng ký BASIC sau khi gói PLUS hết hạn."* kèm ngày hết hạn.
  - Khi khấu trừ dư / dưới `2.000đ` → hiển thị giải thích rõ ràng và nút chọn nhanh chu kỳ dài hơn (`3 tháng` / `1 năm`) thay vì để lỗi mờ hồ.
  - Cập nhật nội dung **Bản dự thảo** chính sách nâng cấp trong `PolicyCenterModal.tsx` (giữ nguyên nhãn `(Bản dự thảo)`).
  - Lịch sử đơn hàng hiển thị badge **Nâng cấp / Gia hạn / Đăng ký mới** kèm dòng khấu trừ BASIC.

---

## 11. Giao diện EduFlow Admin (Đồng bộ cục bộ)

- **Các tệp đã cập nhật trong `D:\ToolNhapDiem\eduflow-bank-admin`:**
  - [adminCommerceService.ts](file:///D:/ToolNhapDiem/eduflow-bank-admin/src/services/adminCommerceService.ts) (tự động fallback gọi RPC 4 tham số khi Production chưa áp Migration 14 để không gây lỗi Admin hiện tại)
  - [adminBusinessOpsService.ts](file:///D:/ToolNhapDiem/eduflow-bank-admin/src/services/adminBusinessOpsService.ts)
  - [AdminBusinessManagementView.tsx](file:///D:/ToolNhapDiem/eduflow-bank-admin/src/components/views/AdminBusinessManagementView.tsx)
  - [AdminRevenueView.tsx](file:///D:/ToolNhapDiem/eduflow-bank-admin/src/components/views/AdminRevenueView.tsx)
  - [AdminPromotionsView.tsx](file:///D:/ToolNhapDiem/eduflow-bank-admin/src/components/views/AdminPromotionsView.tsx)
- **Năng lực quản trị mới:**
  - Bộ lọc loại giao dịch trong quản lý Đơn hàng: **Tất cả / Đăng ký mới (`new`) / Gia hạn (`renewal`) / Nâng cấp (`upgrade`)**.
  - Cột và modal chi tiết đơn hàng hiển thị đầy đủ: `Gói cũ → Gói mới`, `Hạn gói cũ`, `Giá gốc`, `Ưu đãi`, `Khấu trừ BASIC`, `Thực thu`.
  - Hỗ trợ tạo/sửa chương trình ưu đãi cho nhóm đối tượng **`plan_upgrade` (Khách nâng cấp gói)**.

---

## 12. Thống kê doanh thu và nguyên tắc kế toán

- **Nguyên tắc bất biến trong `admin_get_business_overview` và `AdminRevenueView.tsx`:**
  - Tổng doanh thu chỉ cộng từ **`payment_orders.amount_vnd`** (số tiền thực thu qua payOS của đơn `status = 'paid'`).
  - **Không cộng** `proration_credit_vnd` (giá trị BASIC đã thu ở kỳ trước) vào doanh thu mới → tránh ghi nhận trùng doanh thu.
  - **Không cộng** ưu đãi, gói dùng thử / override hay `admin_grant` vào doanh thu thực thu.
- **Chỉ số bổ sung trên màn hình Doanh thu Admin:**
  - Số đơn nâng cấp thành công (`upgrade_paid_orders`)
  - Tiền thực thu từ nâng cấp (`upgrade_cash_collected_vnd`)
  - Tổng giá trị BASIC đã khấu trừ (`upgrade_proration_credit_vnd`) hiển thị riêng để đối chiếu kế toán minh bạch.

---

## 13. Kết quả kiểm thử đầy đủ (29/29 kịch bản PASS)

| Nhóm kiểm thử | Công cụ / Môi trường | Kết quả |
| :--- | :--- | :--- |
| **PostgreSQL Migration 14 (28 kịch bản nghiệp vụ & bảo mật)** | PGlite (PostgreSQL 16 WASM) chạy trọn chuỗi `01 → 13 + Proposed 14` ([test_migration14_upgrade_proration.mjs](file:///C:/Users/Administrator/.gemini/antigravity/brain/28325566-43c3-4476-b7fa-4f7784ce8865/scratch/pgtest/test_migration14_upgrade_proration.mjs)) | **28/28 PASS** |
| **Hồi quy Migration 13** | PGlite (`test_migration13_admin_business.mjs`) | **PASS 100%** |
| **EduFlow Web Unit/Integration & Build** | Vitest + `tsc -b && vite build` ([subscriptionUpgradeProration.test.ts](file:///D:/ToolNhapDiem/eduflow-web/src/utils/__tests__/subscriptionUpgradeProration.test.ts)) | **56/56 files, 537/537 tests PASS; Build 5.82s** |
| **EduFlow Admin Unit & Build** | Vitest + `tsc -b && vite build` ([adminUpgradeSync.test.ts](file:///D:/ToolNhapDiem/eduflow-bank-admin/src/services/__tests__/adminUpgradeSync.test.ts)) | **19/19 files, 175/175 tests PASS; Build 5.56s** |
| **Supabase Edge Functions** | `deno check` (4 functions) + `deno test` | **4/4 check PASS; 3/3 tests PASS** |
| **Giao diện Responsive thực tế (Kịch bản 29)** | Headless Chrome CDP (`1366×768` & `390×844`) trên bản build thật | **PASS (`0px` overflow, 0 chữ cũ lỗi thời)** |

<details>
<summary>Bảng chi tiết đối chiếu 29/29 kịch bản bắt buộc (Mục XVIII)</summary>

1. `FREE → BASIC`: PASS (đơn `99.000đ`, `transaction_type = 'new'`, kích hoạt BASIC)
2. `FREE → PLUS`: PASS (đơn `199.000đ`, kích hoạt PLUS)
3. `BASIC → PLUS` giữa kỳ (`15/30` ngày): PASS (khấu trừ `49.500đ`, thực thu `149.500đ`)
4. `BASIC → BASIC` gia hạn nhiều chu kỳ: PASS (tạo đủ từng `subscription_paid_segments`)
5. `PLUS → PLUS` gia hạn: PASS (cộng nối tiếp thời hạn vào `expires_at`)
6. `PLUS → BASIC` / `FREE` khi còn hạn: PASS (chặn `DOWNGRADE_NOT_ALLOWED` / `FREE_DOWNGRADE_NOT_SUPPORTED`)
7. `PLUS` hết hạn → đăng ký `BASIC`: PASS (cho phép đăng ký mới `99.000đ`)
8. Dùng thử / Override `PLUS` → mua `BASIC`: PASS (`proration_credit_vnd = 0`, giữ nguyên BASIC sau khi override hết hạn)
9. `BASIC` mua có ưu đãi (`BASIC20`, trả `79.200đ`) → nâng cấp `PLUS`: PASS (tính khấu trừ theo `79.200đ` thực trả, không theo `99.000đ`)
10. `BASIC` gia hạn 2 lần (`monthly + quarterly`) → nâng cấp `PLUS`: PASS (cộng chính xác cả đoạn hiện tại + `100%` đoạn tương lai)
11. `BASIC → PLUS` kèm mã ưu đãi `UPG10` (`target_audience = 'plan_upgrade'`): PASS (giảm 10% giá PLUS trước, trừ khấu trừ BASIC sau; chặn mã `NEW30` khách mới)
12. Đổi giá gói PLUS trên Admin sau khi tạo đơn nâng cấp: PASS (đơn đang thanh toán giữ đúng giá đóng băng)
13. Khấu trừ BASIC lớn hơn giá PLUS 1 tháng (`CREDIT_EXCEEDS_TARGET`): PASS (chặn an toàn, gợi ý chu kỳ dài hơn, không xóa credit)
14. Chênh lệch đúng `0đ` (`ZERO_AMOUNT_UPGRADE`): PASS (không tạo đơn 0đ sang payOS, không mất credit)
15. Chênh lệch nhỏ hơn `2.000đ` (`BELOW_PAYOS_MIN`): PASS (chặn an toàn, gợi ý chu kỳ dài hơn)
16. Hủy đơn nâng cấp pending: PASS (nhả slot ưu đãi, giữ nguyên BASIC hiện tại)
17. Thanh toán lệch số tiền (`AMOUNT_MISMATCH`): PASS (`needs_reconciliation`, không kích hoạt)
18. Đơn nâng cấp hết hạn + thanh toán trễ: PASS (`LATE_PAYMENT_NEEDS_RECONCILIATION`)
19. Admin đổi subscription giữa lúc khách đang thanh toán nâng cấp: PASS (`UPGRADE_SOURCE_CHANGED_REVIEW`)
20. Webhook thanh toán lặp lại (idempotency): PASS (không kích hoạt trùng, không tạo thêm segment)
21. Bấm nâng cấp 2 tab / song song với gia hạn BASIC: PASS (chặn `PENDING_CONFLICTING_ORDER` + partial unique index)
22. Khấu trừ chính xác làm tròn thống nhất (`49.500đ → 149.500đ`): PASS
23. Admin kết thúc ưu đãi sau khi khách đã tạo đơn: PASS (snapshot ưu đãi giữ nguyên)
24. Quota AI sau khi nâng cấp: PASS (`5/8` BASIC → `5/25` PLUS, còn `20` lượt, không reset lượt đã dùng)
25. Dữ liệu giáo án & lịch sử thanh toán sau nâng cấp: PASS (giữ nguyên `teacher_materials`, giữ bản ghi BASIC ở trạng thái `upgraded`)
26. Thống kê doanh thu & lọc Admin (`new / renewal / upgrade`): PASS (doanh thu chỉ tính tiền thực thu, không cộng khấu trừ)
27. Phân quyền RLS giữa 2 giáo viên: PASS (GV khác không đọc/sửa được `subscription_paid_segments` hay đơn hàng của người khác)
28. Tài khoản thiếu lịch sử đối soát (`UNRECONCILED_PAYMENT_HISTORY`): PASS (từ chối đoán bừa, yêu cầu Admin đối soát)
29. Giao diện thực tế Desktop `1366×768` & Mobile `390×844`: PASS (`0px` tràn ngang, hiển thị rõ khấu trừ & chặn hạ gói)

</details>

---

## 14. Ảnh giao diện thực tế (Desktop `1366×768` & Mobile `390×844`)

Tất cả ảnh chụp được xuất từ bản build production thật (`eduflow-web/dist`), đo `scrollWidth === innerWidth` (`overflowPx = 0`):

- **Bảng giá giáo viên đang dùng BASIC (Desktop `1366×768`):** [upgrade_pricing_basic_1366x768.png](file:///C:/Users/Administrator/.gemini/antigravity/brain/28325566-43c3-4476-b7fa-4f7784ce8865/upgrade_pricing_basic_1366x768.png)
- **Màn hình thanh toán nâng cấp `BASIC → PLUS` có khấu trừ `-49.500 VND → 149.500 VND` (Desktop `1366×768`):** [upgrade_checkout_plus_1366x768.png](file:///C:/Users/Administrator/.gemini/antigravity/brain/28325566-43c3-4476-b7fa-4f7784ce8865/upgrade_checkout_plus_1366x768.png)
- **Màn hình thanh toán nâng cấp `BASIC → PLUS` giao diện Mobile App (`390×844`):** [upgrade_checkout_plus_390x844.png](file:///C:/Users/Administrator/.gemini/antigravity/brain/28325566-43c3-4476-b7fa-4f7784ce8865/upgrade_checkout_plus_390x844.png)
- **Chặn hạ gói giữa kỳ `PLUS → BASIC` (Desktop `1366×768`):** [upgrade_pricing_plus_blocked_1366x768.png](file:///C:/Users/Administrator/.gemini/antigravity/brain/28325566-43c3-4476-b7fa-4f7784ce8865/upgrade_pricing_plus_blocked_1366x768.png)
- **Bảng giá trên điện thoại khi đang dùng PLUS (`390×844`):** [upgrade_pricing_plus_blocked_390x844.png](file:///C:/Users/Administrator/.gemini/antigravity/brain/28325566-43c3-4476-b7fa-4f7784ce8865/upgrade_pricing_plus_blocked_390x844.png)

---

## 15. Phương án triển khai Production an toàn (Khi chủ dự án phê duyệt)

Thực hiện đúng trình tự 6 bước, **chỉ triển khai `eduflow-web`** (tuyệt đối giữ `eduflow-bank-admin` cục bộ):

1. **Backup Supabase Production (`xjwzlynfkjnzuwuwgvgt`):** Chụp snapshot schema & dữ liệu các bảng `subscription_plans`, `user_subscriptions`, `payment_orders`, `subscription_order_activations`, `promotions`, `promotion_redemptions`.
2. **Áp dụng Migration 14:** Chuyển `proposed/20261130_14_v2_subscription_upgrade_proration.sql` vào thư mục chính và thực thi trên Production; xác minh backfill `subscription_paid_segments` và giữ nguyên giá/quota/cờ `is_purchasable`.
3. **Cập nhật Secrets & Deploy Edge Functions:**
   - Kiểm tra biến môi trường Supabase Edge Functions (`ALLOWED_ORIGINS`, `PAYMENT_RETURN_URL`, `PAYMENT_CANCEL_URL`) đã bổ sung domain chính thức `https://eduflow-edu-vn.vercel.app`.
   - Deploy `payment-checkout` và `payment-status` (kèm `_shared/payment/cors.ts`).
4. **Đẩy code `eduflow-web` lên GitHub & Deploy Vercel Production:** Chỉ đẩy `eduflow-web` lên nhánh đã duyệt; xác minh build Vercel xanh trên `https://eduflow-edu-vn.vercel.app`.
5. **UAT nội bộ có kiểm soát (Allowlist):** Dùng tài khoản test nội bộ kiểm tra `get_my_upgrade_quote`, hiển thị khấu trừ, tạo đơn thử nghiệm, kiểm tra hiển thị trên EduFlow Admin cục bộ.
6. **Rollback (nếu có sự cố):** Chạy khối **SAFE ROLLBACK SCRIPT** ở cuối file Migration 14 và redeploy Edge Functions bản trước (dữ liệu gốc trên `user_subscriptions` và `payment_orders` hoàn toàn không bị mất).

---

## 16. Các chính sách còn cần chủ dự án phê duyệt trước khi mở bán rộng rãi

1. **Chính sách xử lý phần giá trị BASIC dư / nâng cấp `0đ` (khi khấu trừ ≥ giá chu kỳ PLUS chọn):**
   - *Hiện tại (An toàn mặc định):* Chặn tạo đơn `0đ`/âm và gợi ý chọn chu kỳ PLUS dài hơn (`3 tháng` / `1 năm`) để bảo toàn 100% giá trị.
   - *Đề xuất lựa chọn:* (A) Giữ nguyên cơ chế yêu cầu chọn chu kỳ PLUS có giá sau ưu đãi lớn hơn khấu trừ ≥ `2.000đ`; hoặc (B) Thiết kế thêm ví tín dụng nội bộ (`credit_wallet`) ở phase sau nếu muốn hỗ trợ đổi thẳng `BASIC 1 năm → PLUS 1 tháng` không thu thêm tiền.
2. **Cơ chế tặng dùng thử `PLUS 1 ngày` cho tài khoản mới đăng ký:**
   - Xác nhận xem có muốn bổ sung trigger tự động cấp `subscription_entitlement_overrides` 24 giờ cho giáo viên đăng ký mới (kèm điều kiện chống tạo nhiều tài khoản ảo) hay tiếp tục cấp thử theo yêu cầu từ Admin.
3. **Phê duyệt văn bản chính thức Điều khoản sử dụng & Chính sách nâng cấp/hoàn tiền:**
   - Thay thế nhãn `(Bản dự thảo)` trong `PolicyCenterModal.tsx` sau khi chủ dự án rà soát câu chữ pháp lý cuối cùng.
4. **Thời điểm bật thanh toán công khai:**
   - Xác nhận thời điểm bật `is_purchasable = true` trên `subscription_plans` và `PAYMENTS_ENABLED = true` trên Production (cùng hạn mức hoặc mở toàn bộ giáo viên).
