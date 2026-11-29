# BÁO CÁO NGHIỆM THU EDUFLOW V2 – PHASE 05C
## HỆ THỐNG TỰ ĐỘNG KÍCH HOẠT SUBSCRIPTION, GIA HẠN, NÂNG CẤP VÀ QUẢN LÝ HẾT HẠN GÓI

- **Trạng thái bàn giao:** `Implementation Complete – Pending Production Integration & End-to-End UAT`
- **Ngày hoàn tất mã nguồn & kiểm thử cục bộ:** 2026-11-25
- **Website giáo viên:** `D:\ToolNhapDiem\eduflow-web` (nhánh `feature/eduflow-v2-subscriptions`)
- **Ứng dụng quản trị:** `D:\ToolNhapDiem\eduflow-bank-admin` (chạy cục bộ trên máy quản trị, không triển khai công khai)
- **Supabase Production Project Ref:** `xjwzlynfkjnzuwuwgvgt` (**CHƯA** chạy migration lên Production, **CHƯA** deploy Edge Functions, **CHƯA** bật `PAYMENTS_ENABLED`, **CHƯA** mở `is_purchasable`)

---

## Phân tách trung thực phạm vi đã kiểm chứng vs. chưa kiểm chứng

| Hạng mục | Trạng thái | Ghi chú |
|---|---|---|
| Mã nguồn Database (Migration 10), Edge Functions, Frontend & Admin | **Đã hoàn thành mã nguồn** | Tái sử dụng 100% hạ tầng V2, không tạo hệ thống Subscription song song |
| Kiểm thử đơn vị & tĩnh cục bộ (Vitest + TypeScript + Vite build + Chrome 9 viewports) | **Đã kiểm thử cục bộ PASS** | Web 45/45 files (489/489 tests), Admin 16/16 files (164/164 tests), Chrome 9/9 viewports |
| Kiểm thử `deno check` / `deno test` backend Edge Functions | **CHƯA chạy (Release Blocker)** | Máy Windows cục bộ chưa cài Deno CLI; cần xin phép chủ dự án cài Deno hoặc kiểm tra khi deploy |
| Kiểm thử transaction PostgreSQL trực tiếp trên DB thực tế | **CHƯA chạy trực tiếp** | Đã soạn sẵn kịch bản `supabase/sql-verify/phase05c_lifecycle_and_tx_tests.sql`; chờ chạy ở môi trường DB kiểm thử / UAT |
| Triển khai Production, payOS thật & Gemini thật | **CHƯA kiểm thử Production** | Thuộc Phase 05D (`docs/EDUFLOW_V2_PHASE05D_PRODUCTION_UAT_CHECKLIST.md`) |

---

## 1. Kiến trúc kích hoạt Subscription

Hệ thống chạy hoàn toàn độc lập trên Supabase PostgreSQL + Supabase Edge Functions (không phụ thuộc máy tính Admin bật hay tắt), tái sử dụng toàn bộ 8 bảng V2 hiện có và bổ sung bảng liên kết nguyên tử `public.subscription_order_activations`:

```text
payOS Webhook / Status Sync
  -> HMAC-SHA256 verify (PAYOS_CHECKSUM_KEY) + VND currency check + hardened test-webhook check
  -> rpc_record_verified_payment_event (service_role, idempotent payment_events + FOR UPDATE payment_orders)
  -> status = 'paid', reconciliation_status = 'matched', activation_status = 'pending_activation'
  -> rpc_retry_subscription_activation -> rpc_activate_paid_subscription (service_role)
     -> pg_advisory_xact_lock(user_id, 20260201)
     -> tạo/gia hạn public.user_subscriptions
     -> chèn public.subscription_order_activations (UNIQUE payment_order_id)
     -> ghi public.subscription_audit_log
     -> cập nhật payment_orders.activation_status = 'activated'
  -> Frontend PaymentResultView tự động gọi refresh() (get_my_subscription + get_my_entitlements + get_my_ai_usage)
```

---

## 2. Cơ chế chống kích hoạt trùng (Idempotency 2 lớp)

1. **Lớp Webhook/Sự kiện (Phase 05B):** `UNIQUE (provider, provider_event_id)` trên `public.payment_events` với `ON CONFLICT DO NOTHING`.
2. **Lớp Kích hoạt Quyền lợi (Phase 05C):** Bảng `public.subscription_order_activations` có ràng buộc `CONSTRAINT uq_sub_order_activations_order UNIQUE (payment_order_id)`.
3. Trước khi ghi, `rpc_activate_paid_subscription` khóa dòng `payment_orders` (`FOR UPDATE`), lấy khóa advisory theo `user_id` và kiểm tra lại `subscription_order_activations`. Nếu đơn đã kích hoạt → trả `{ ok: true, outcome: 'already_activated' }`, tuyệt đối không cộng thêm thời hạn.

---

## 3. Transaction và Concurrency

- `rpc_activate_paid_subscription` sử dụng `pg_advisory_xact_lock(hashtextextended(v_order.user_id::text, 20260201))` — **cùng khóa `20260201`** với `admin_assign_subscription` và `admin_change_subscription` từ Migration 03.
- Khi có 2 webhook đồng thời, webhook + Admin retry đồng thời, hoặc 2 đơn gia hạn khác nhau của cùng 1 giáo viên thanh toán gần nhau → PostgreSQL tuần tự hóa theo `user_id`, đảm bảo cả 2 đơn gia hạn được cộng đủ thời hạn nối tiếp mà không ghi đè lẫn nhau.
- Toàn bộ 4 thao tác (cập nhật/tạo `user_subscriptions`, chèn `subscription_order_activations`, ghi `subscription_audit_log`, cập nhật `payment_orders.activation_status = 'activated'`) nằm trong **1 transaction PostgreSQL nguyên tử**.

---

## 4. Liên kết đơn hàng với quyền lợi Subscription

- Bảng `public.subscription_order_activations`:
  - `payment_order_id` (`UNIQUE`): 1 đơn hàng chỉ tạo quyền lợi đúng 1 lần.
  - `subscription_id` (**KHÔNG** `UNIQUE`): 1 `user_subscriptions` có thể nhận nhiều đơn gia hạn liên tiếp hợp lệ.
- Cột bổ sung trên `public.payment_orders`: `activated_subscription_id`, `activated_at`, `activation_attempts`, `activation_error_code`, `activation_last_attempt_at`, `refund_status`, `refund_note`.
- Cột bổ sung trên `public.user_subscriptions`: `last_order_id`.

---

## 5. Kịch bản FREE mua BASIC

- Khi giáo viên chưa có gói hoặc đang ở FREE (`default_free`), `rpc_activate_paid_subscription` đọc gói & số tháng từ `plan_snapshot` / `duration_months` của đơn đã xác minh (`status = 'paid'`, `reconciliation_status IN ('matched', 'resolved')`, `paid_amount_vnd = amount_vnd`).
- Tạo bản ghi `user_subscriptions` với `status = 'active'`, `source = 'payment'`, `started_at = now()`, `expires_at = fn_v2_add_calendar_months_vn(started_at, duration_months)`.
- Mở đúng quyền BASIC (`lesson_plan.create_period`, `lesson_plan.create_weekly`, `lesson_plan.export`) + toàn bộ FREE; không mở quyền riêng của PLUS.

---

## 6. Kịch bản FREE mua PLUS

- Tương tự BASIC, tạo 1 bản ghi `user_subscriptions` duy nhất cho `plus` (`tier_level = 2`).
- Nhờ cơ chế kế thừa `sp.tier_level <= v_sub.tier_level` của `get_my_entitlements()` (Migration 03), PLUS tự động kế thừa toàn bộ quyền BASIC và FREE mà không tạo nhiều Subscription chồng chéo.

---

## 7. Gia hạn cùng gói & Tính thời hạn theo tháng lịch

- **Còn hạn (`expires_at > now()`):** cộng nối tiếp từ `expires_at` hiện tại bằng `fn_v2_add_calendar_months_vn(expires_at, duration_months)` (VD: `15/12/2026 + 3 tháng = 15/03/2027`).
- **Đã hết hạn (`expires_at <= now()`):** đóng bản ghi cũ sang `expired` và tính `started_at = now()`, không cộng vào mốc thời gian trong quá khứ.
- **Đang dùng thử cùng gói (`source = 'admin_grant'`):** giữ nguyên thời hạn còn lại (`action_type = 'trial_to_paid_same_plan'`), cộng nối tiếp số tháng đã mua (ghi chú chính sách chờ chủ dự án xác nhận lần cuối ở mục 28).
- **Tháng lịch thực tế theo múi giờ Việt Nam (`Asia/Ho_Chi_Minh`):** không quy đổi cứng 30/90/365 ngày; PostgreSQL `make_interval(months => N)` + `addCalendarMonthsUtc` kẹp chính xác ngày cuối tháng (`2026-01-31 + 1m → 2026-02-28`, `2028-01-31 + 1m → 2028-02-29`, `2026-11-30 + 3m → 2027-02-28`, `2028-02-29 + 12m → 2029-02-28`).

---

## 8. Nâng cấp BASIC lên PLUS (Chặn tạo đơn giữa kỳ & Đề xuất 3 phương án cho chủ dự án)

- **Chặn 2 lớp hiện tại:** Cả `create_subscription_order` ở PostgreSQL (`UPGRADE_POLICY_PENDING`) và `SubscriptionCheckoutView.tsx` ở frontend đều chặn tạo đơn nâng cấp giữa kỳ khi gói BASIC đang còn hiệu lực. Nếu có đơn nâng cấp thanh toán ngoài dự kiến → `rpc_activate_paid_subscription` giữ nguyên gói hiện tại, giữ `status = 'paid'` và đặt `activation_status = 'review_required'` để đối soát.
- **So sánh 3 phương án chờ chủ dự án phê duyệt:**

| Tiêu chí | Phương án A: Nâng cấp ngay – Quy đổi tín dụng BASIC còn lại | Phương án B: Hẹn lịch PLUS chạy sau khi BASIC hết hạn | Phương án C: Nâng cấp ngay – Cộng dồn quy đổi ngày |
|---|---|---|---|
| **Công thức** | `credit = floor(basic_paid_vnd * remaining_days / total_days)`; `due = max(0, plus_price - credit)` | Thu đủ giá PLUS, tạo `scheduled_subscription` bắt đầu tại `basic.expires_at` | Thu đủ giá PLUS kỳ mới + quy đổi thời gian BASIC còn lại theo tỷ lệ giá (`floor(remaining_days * basic_unit / plus_unit)`) |
| **Làm tròn VND** | Làm tròn xuống bội 1.000 VND cho phần `credit` (hoặc số nguyên VND) | Không cần làm tròn chênh lệch | Không làm tròn tiền, làm tròn ngày nguyên (`floor`) |
| **Chu kỳ khác nhau (1m/3m/12m)** | Tính theo giá thực trả trong `plan_snapshot` của đơn BASIC gần nhất | Độc lập hoàn toàn, dễ hiểu | Phức tạp nếu giáo viên đã gia hạn nhiều chu kỳ giá khác nhau |
| **Gói dùng thử (`admin_grant`)** | `credit = 0 VND` (vì dùng thử không thu tiền), nâng lên PLUS ngay | Bắt đầu PLUS ngay hoặc sau trial | Nâng lên PLUS ngay |
| **Tác động hạn mức AI** | Chuyển sang 25/180 ngay, bảo toàn `ai_usage` đã dùng trong ngày/tháng | Giữ 8/40 đến hết BASIC, sau đó chuyển 25/180 | Chuyển 25/180 ngay, bảo toàn `ai_usage` |
| **Khuyến nghị kỹ thuật** | Trải nghiệm tốt nhất cho giáo viên; cần chốt chính sách làm tròn & hoàn dư | Rủi ro tài chính thấp nhất, ít tranh chấp | Trung hòa nhưng khó giải thích cho giáo viên |

---

## 9. Hạ gói PLUS xuống BASIC

- Chặn ở cả backend (`DOWNGRADE_NOT_SUPPORTED` trong `create_subscription_order`) và frontend (`SubscriptionCheckoutView.tsx`).
- Giữ nguyên quyền PLUS đến hết kỳ đã thanh toán; sau khi PLUS hết hạn, giáo viên có thể đăng ký BASIC bình thường mà không mất thời gian đã mua.

---

## 10. Quản lý hết hạn tự động

- **Đánh giá thời gian thực tại Database:** `get_my_subscription()`, `get_my_entitlements()`, `get_my_ai_usage()` và `rpc_reserve_ai_quota()` đều tự kiểm tra `expires_at > now()` (và `grace_until > now()`) ở mỗi lần truy vấn — **không** phụ thuộc cron job, đăng xuất hay reload.
- Khi hết hạn: tự động trả về `FREE`, chặn tạo mới giáo án/thuyết giảng/hỏi đáp/đề AI, bảo toàn 100% tài liệu cũ (`teacher_materials`, `exam_sets`, lớp học, điểm số, lịch sử đơn hàng).
- Bổ sung `rpc_mark_expired_subscriptions()` (`service_role` only) phục vụ đồng bộ trạng thái `expired` định kỳ cho báo cáo/Admin (chưa bật lịch chạy Production).

---

## 11. Hạn mức AI sau khi kích hoạt

- Giữ nguyên cấu hình thử nghiệm chưa thay đổi: **BASIC `8/ngày – 40/tháng`**, **PLUS `25/ngày – 180/tháng`** (múi giờ `Asia/Ho_Chi_Minh`).
- Mua chu kỳ 3 tháng / 12 tháng hoặc gia hạn liên tiếp **không** nhân hạn mức tháng lên 3/12 lần, **không** xóa lịch sử `public.ai_usage`, **không** reset lượt đã dùng.
- `GREATEST(0, limit - used)` bảo đảm số lượt còn lại không bao giờ âm khi đổi gói; `pg_advisory_xact_lock(..., 20260301)` chống vượt quota qua request đồng thời.

---

## 12. Phục hồi khi kích hoạt thất bại & Rà soát Webhook Phase 05B

- `rpc_retry_subscription_activation` (`service_role` only) bọc ngoại lệ an toàn: nếu kích hoạt lỗi, **không** đổi `status = 'paid'` thành chưa thanh toán, chỉ đặt `activation_status = 'activation_failed'`, lưu mã lỗi đã lọc (`DB_<SQLSTATE>`) và tăng `activation_attempts`.
- Rà soát Phase 05B (Mục XXI):
  - Siết `isPayosTestWebhook` không còn nhận diện chỉ dựa vào `orderCode === 123` đơn lẻ (yêu cầu khớp thêm `paymentLinkId` mẫu hoặc mô tả `VQRIO123`).
  - Bổ sung `isValidPayosCurrency` kiểm tra `currency = 'VND'`.
  - Gỡ ràng buộc `PAYMENTS_ENABLED` khỏi `payment-webhook` và `payment-status`: khi tắt checkout (`PAYMENTS_ENABLED=false`), hệ thống chặn tạo giao dịch mới nhưng **vẫn** nhận webhook, đối soát và tự kích hoạt an toàn cho các đơn hàng hợp lệ đã phát sinh trước đó.

---

## 13. Giao diện sau thanh toán (`PaymentResultView.tsx`)

- Tự động gọi `subscriptionCtx.refresh()` (`get_my_subscription` + `get_my_entitlements` + `get_my_ai_usage`) ngay khi DB xác nhận `status = 'paid' && activationStatus === 'activated'` → cập nhật toàn bộ `FeatureGate` tức thì, không cần đăng xuất.
- Chỉ hiển thị **"Đăng ký gói thành công!"** khi DB xác nhận đã kích hoạt; hiển thị đầy đủ gói, chu kỳ, số tiền, ngày kích hoạt, ngày hết hạn mới, mã đơn hàng cùng 3 nút: **Bắt đầu sử dụng** (BASIC → `lesson_plans`, PLUS → `overview`), **Xem gói của tôi**, **Xem lịch sử thanh toán**.
- Khi `pending_activation`: hiển thị đúng thông điệp *"Thanh toán đã được ghi nhận. EduFlow đang hoàn tất kích hoạt gói của Thầy/Cô."* (không đòi chuyển tiền lại, không hiện thành công giả).

---

## 14. Trang Gói của tôi (`MySubscriptionPanel.tsx`)

- Hiển thị đầy đủ: Gói hiện tại, Trạng thái, Chu kỳ, Ngày kích hoạt, Ngày hết hạn, **Số ngày còn lại**, Hạn mức AI (ngày/tháng VN), Chức năng đã mở khóa, **Lịch sử đăng ký & thay đổi gói** (`get_my_subscription_history`), và **Lịch sử thanh toán** (`PaymentOrderHistory`).
- Cảnh báo sắp hết hạn **trong ứng dụng** tại mốc **≤ 7 ngày / ≤ 3 ngày / ≤ 1 ngày / Đã hết hạn** (`computeExpiryWarning`); không tự gửi email/SMS; ghi rõ EduFlow không tự động trừ tiền gia hạn.

---

## 15. EduFlow Bank Admin (`AdminBusinessManagementView.tsx`)

- **Dashboard kinh doanh:** bổ sung `Gói sắp hết hạn (≤7 ngày)`, `Đơn chờ kích hoạt`, `Đơn kích hoạt lỗi`, `Đơn cần đối soát` bên cạnh tổng giáo viên, FREE/BASIC/PLUS, tiền đã xác minh và tiền hoàn trả.
- **Quản lý đơn hàng:** thêm bộ lọc `pending_activation`, `activation_failed`; modal chi tiết hiển thị `activated_subscription_id`, `activated_at`, `activation_attempts`, `activation_error_code`, `refund_status` và nút **Thử kích hoạt lại gói** (chỉ hiện khi `status === 'paid' && activationStatus !== 'activated'`, gọi `payment-status` với `action: 'retry_activation'`).
- **Không** có nút tự đánh dấu `paid`, không sửa số tiền, không xóa Audit Log, không kích hoạt đơn chưa thanh toán.

---

## 16. Audit Log & 17. RLS

- Mọi lần kích hoạt / gia hạn tự động hay retry Admin đều ghi `public.subscription_audit_log` kèm `order_id`, `order_code`, `provider_order_code`, `amount_vnd`, `paid_amount_vnd`, `previous_expires_at`, `new_expires_at`.
- Bảng mới `public.subscription_order_activations` bật RLS, chỉ cấp `SELECT` cho chính giáo viên sở hữu hoặc Admin (`public.is_admin()`), thu hồi hoàn toàn quyền ghi từ `anon`/`authenticated`.
- Mọi RPC nội bộ (`rpc_activate_paid_subscription`, `rpc_retry_subscription_activation`, `rpc_mark_expired_subscriptions`, `rpc_record_verified_payment_event`) có `SET search_path = public, pg_temp` và **chỉ** cấp `EXECUTE` cho `service_role`.

---

## 18. Các API V1 đã rà soát & xử lý (Mục XXV – Bắt buộc)

| Đường dẫn V1 | Phân loại | Hiện trạng trước Phase 05C | Biện pháp xử lý trong Phase 05C |
|---|---|---|---|
| `supabase/functions/generate-exam/index.ts` | Tạo nội dung AI trả phí (PLUS) | Mở công khai, không kiểm JWT / gói / quota | **Đã khóa cứng:** bắt buộc JWT (`auth.getUser`), gọi `rpc_reserve_ai_quota('assessment.generate')`, hoàn trả qua `rpc_finalize_ai_usage`, thêm vào `supabase/config.toml` |
| `src/server/viteApiPlugin.ts` (`/api/generate-exam`, `/api/regenerate-question`) | Middleware dev tạo nội dung AI | Gọi trực tiếp `GEMINI_API_KEY` bỏ qua auth/subscription/quota | **Đã khóa cứng:** trả HTTP `410 GONE` (`V1_AI_API_DEPRECATED`), định tuyến toàn bộ về `ai-teaching-assistant` |
| `generateMatrixFromQuestions` (`geminiExamService.ts`) | Tính ma trận nội bộ không gọi AI | Dùng bởi bộ tạo đề từ ngân hàng | **Giữ nguyên** (không gọi Gemini, không tốn quota) |
| `examFromBankService.ts` / Kho tài liệu / Xuất Word-PDF | Ngân hàng câu hỏi & đọc/xuất tài liệu cũ | Đúng quyền hiện có | **Giữ nguyên**, không khóa quyền xem/xuất tài liệu cũ |
| `aiCommentaryGenerator.ts` / `imageOcrProcessor.ts` | Đường dẫn tùy chọn người dùng nhập API key cá nhân cục bộ (không dùng key server) | Chỉ chạy khi người dùng tự cung cấp key cá nhân | Ghi nhận rà soát: không dùng key server EduFlow; nếu sau này chuyển sang AI server phải đi qua `ai-teaching-assistant` |

---

## 19. Những file tạo mới & 20. Những file chỉnh sửa

### File tạo mới
- `D:\ToolNhapDiem\eduflow-web\supabase\migrations\20261125_10_v2_subscription_activation_and_lifecycle.sql`
- `D:\ToolNhapDiem\eduflow-web\supabase\sql-verify\phase05c_lifecycle_and_tx_tests.sql`
- `D:\ToolNhapDiem\eduflow-web\src\utils\__tests__\phase05cSubscriptionLifecycle.test.ts`
- `D:\ToolNhapDiem\eduflow-web\docs\EDUFLOW_V2_PHASE05C_REPORT.md`
- `D:\ToolNhapDiem\eduflow-web\docs\EDUFLOW_V2_PHASE05D_PRODUCTION_UAT_CHECKLIST.md`

### File chỉnh sửa (`eduflow-web`)
- `supabase/functions/_shared/payment/payosClient.ts`
- `supabase/functions/payment-webhook/index.ts`
- `supabase/functions/payment-status/index.ts`
- `supabase/functions/payment-checkout/index.ts`
- `supabase/functions/generate-exam/index.ts`
- `supabase/config.toml`
- `src/server/viteApiPlugin.ts`
- `src/types/paymentOrder.ts`
- `src/services/paymentOrderService.ts`
- `src/services/subscriptionService.ts`
- `src/hooks/useEntitlements.ts`
- `src/components/subscription/PaymentResultView.tsx`
- `src/components/MySubscriptionPanel.tsx`
- `src/components/subscription/SubscriptionCheckoutView.tsx`
- `src/components/PricingView.tsx`
- `src/App.tsx`

### File chỉnh sửa (`eduflow-bank-admin`)
- `src/services/adminCommerceService.ts`
- `src/components/views/AdminBusinessManagementView.tsx`
- `src/services/__tests__/adminCommerceService.test.ts`

---

## 21. Danh sách Migration cần triển khai (Thứ tự cho Phase 05D)

Cần kiểm tra chỉ đọc trên Production `xjwzlynfkjnzuwuwgvgt` trước, sau đó áp tuần tự các migration còn thiếu:
1. `20261120_06_v2_pricing_quarterly_and_official_prices.sql`
2. `20261124_07_v2_teacher_materials_update_hardening.sql`
3. `20261125_08_v2_subscription_commerce_and_orders.sql`
4. `20261125_09_v2_payos_payment_integration.sql`
5. `20261125_10_v2_subscription_activation_and_lifecycle.sql`

*(Kế hoạch rollback: toàn bộ Migration 08–10 đều additive-only; nếu cần tạm dừng thương mại chỉ cần giữ `PAYMENTS_ENABLED=false` và `is_purchasable=false` mà không cần xóa dữ liệu hay drop bảng.)*

---

## 22–27. Tổng hợp kết quả Kiểm thử & Build

| Hạng mục | Kết quả | So sánh với baseline Phase 05B |
|---|---|---|
| **22. Test Website giáo viên (`eduflow-web`)** | **PASS – 45/45 test files, 489/489 tests** | Tăng +1 test file (+6 tests) từ 44/44 (483) |
| **23. Test Admin (`eduflow-bank-admin`)** | **PASS – 16/16 test files, 164/164 tests** | Giữ 100% PASS + bổ sung kiểm thử `retryOrderActivationViaBackend` |
| **24. Kết quả Deno (`deno check` / `deno test`)** | **CHƯA CHẠY (Release Blocker)** | Máy cục bộ chưa cài Deno CLI; chưa cài do yêu cầu xin phép chủ dự án trước |
| **25. PostgreSQL Transaction Tests** | **CHƯA CHẠY trên DB thực tế** | Đã chuẩn bị SQL xác minh tại `phase05c_lifecycle_and_tx_tests.sql`; không dùng test frontend thay thế |
| **26. Responsive Audit (9 viewports Chrome)** | **PASS – 9/9 viewports (`overflowX: false`)** | Kiểm đủ `320x568`, `360x740`, `375x667`, `390x844`, `430x932`, `768x1024`, `1024x768`, `1366x768`, `1920x1080` |
| **27. Build Production (`tsc -b && vite build`)** | **PASS cả 2 ứng dụng (0 lỗi TS)** | `eduflow-web` `2.94s`, `eduflow-bank-admin` `2.83s` |

---

## 28. Những chính sách thương mại chưa chốt (Cần chủ dự án phê duyệt trước khi mở bán)

1. **Chính sách nâng cấp giữa kỳ BASIC → PLUS:** chọn Phương án A, B hay C (đã phân tích tại mục 8).
2. **Chính sách hủy gói & hoàn tiền (Refund Policy):** quy tắc hoàn toàn phần / một phần và tác động thu hồi gói (hiện mới dựng cột `refund_status`/`refund_note`, chưa bật hoàn tiền tự động).
3. **Cảnh báo cấu trúc giá gói năm vs. 4 × gói 3 tháng:** BASIC 899.000 vs 796.000 VND; PLUS 1.899.000 vs 1.596.000 VND.
4. **Quy tắc dùng thử (`admin_grant`) mua cùng gói trả phí:** mã nguồn hiện bảo toàn thời hạn còn lại (`trial_to_paid_same_plan`) để không thiệt thòi cho giáo viên — cần chủ dự án xác nhận chính thức.
5. **Định mức AI thương mại chính thức:** hiện giữ mức thử nghiệm BASIC 8/40 và PLUS 25/180.
6. **Bộ Điều khoản sử dụng, Chính sách quyền riêng tư, Chính sách thanh toán** chính thức thay thế bản dự thảo.

---

## 29. Các lỗi, giới hạn & rủi ro còn lại (Release Blockers trước Go-Live)

1. **Release Blocker #1 – Deno CLI chưa chạy cục bộ:** Cần xin phép cài đặt Deno (`irm https://deno.land/install.ps1 | iex`) và chạy `deno check` trên cả 5 Edge Functions trước khi deploy Production.
2. **Release Blocker #2 – Chưa chạy PostgreSQL Transaction & Concurrency Test trực tiếp trên DB:** Cần chạy xác minh khóa `pg_advisory_xact_lock`, `UNIQUE (payment_order_id)`, gia hạn nối tiếp & RLS trên môi trường DB ở bước đầu Phase 05D.
3. **Release Blocker #3 – Phiên bản Edge Function `ai-teaching-assistant` & `generate-exam` trên Production:** Cần deploy bản mới nhất ở Phase 05D để đóng hoàn toàn lỗ hổng `generate-exam` V1 trên Production.
4. **Release Blocker #4 – Chính sách thương mại & pháp lý tại mục 28 chưa phê duyệt.**

---

## 30. Kế hoạch nghiệm thu Production từng bước (Phase 05D)

Chi tiết đầy đủ 20 bước thực thi (bao gồm phương án kiểm thử giao dịch thật có giới hạn cho đúng tài khoản chủ dự án và ngân sách ≤ 2 lượt Gemini thật) được trình bày tại:
`docs/EDUFLOW_V2_PHASE05D_PRODUCTION_UAT_CHECKLIST.md`
