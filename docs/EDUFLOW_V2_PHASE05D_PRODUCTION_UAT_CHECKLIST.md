# CHECKLIST NGHIỆM THU PRODUCTION EDUFLOW V2 – PHASE 05D
## QUY TRÌNH 20 BƯỚC NGHIỆM THU TRỰC TIẾP TRÊN SUPABASE PRODUCTION (CHƯA THỰC THI Ở PHASE 05C)

- **Supabase Production Project Ref:** `xjwzlynfkjnzuwuwgvgt`
- **Nguyên tắc chủ dự án đã chốt:**
  - **KHÔNG** tạo Supabase Staging mới.
  - Ưu tiên dùng **chính tài khoản EduFlow thật của chủ dự án** (xác định bằng UUID, không thử nghiệm trên tài khoản giáo viên khác).
  - Giữ trạng thái khóa mở bán công khai: `PAYMENTS_ENABLED=false` và `is_purchasable=false` cho đến Bước 20 khi chủ dự án phê duyệt.
  - Giữ giới hạn tối đa **2 lượt gọi Gemini thật** đã được phê duyệt trước đó (nếu cần thêm lượt để nghiệm thu đủ 5 tác vụ AI: Giáo án tiết, Kế hoạch tuần, Thuyết giảng, Hỏi đáp nhanh, Bài kiểm tra Hybrid → phải báo trước số lượt dự kiến và xin phê duyệt bổ sung).
  - **Không** triển khai `eduflow-bank-admin` công khai.

---

## Phần A: Phương án kiểm thử giao dịch thật có giới hạn (Chưa bật mở bán đại trà)

Để kiểm thử giao dịch payOS thật cho duy nhất tài khoản chủ dự án mà không mở bán cho toàn bộ giáo viên:
1. Chỉ thực hiện trong khung giờ UAT đã lên lịch, bật tạm `PAYMENTS_ENABLED=true` trên Supabase Edge Function Secrets và mở `is_purchasable=true` trong đúng thời gian UAT (hoặc bổ sung bảng allowlist chỉ backend đọc theo `user_id` UUID + giới hạn số tiền/thời gian + ghi `subscription_audit_log`).
2. **Tuyệt đối không** cấp quyền miễn thanh toán thông qua allowlist; **không** cho frontend bật test mode; **không** cho mock provider xác nhận tiền thật.
3. Ngay sau khi kết thúc phiên UAT, đặt lại `PAYMENTS_ENABLED=false` và `is_purchasable=false` nếu chủ dự án chưa phê duyệt Go-Live chính thức.

---

## Phần B: Quy trình 20 bước nghiệm thu Production (Phase 05D)

- [ ] **Bước 1 – Kiểm tra Git status và toàn bộ migration:**
  - Rà soát `git status` trên `eduflow-web` (nhánh `feature/eduflow-v2-subscriptions`) và mã nguồn `eduflow-bank-admin`.
  - Xác nhận đủ 10 file migration V2 (`20261120_01` → `20261125_10`) không sửa các migration đã chạy trước đó.
- [ ] **Bước 2 – Kiểm tra schema Production bằng truy vấn chỉ đọc:**
  - Chạy truy vấn chỉ đọc trên `xjwzlynfkjnzuwuwgvgt` kiểm tra bảng V2, cột hiện có, RPC hiện có và kiểm tra bảng giá (`0 / 99k-199k-899k / 199k-399k-1.899k`).
- [ ] **Bước 3 – Sao lưu (Backup) và xác minh khả năng phục hồi:**
  - Tạo bản sao lưu DB trước khi áp migration mới và xác nhận kế hoạch rollback additive (không xóa dữ liệu V1/V2).
- [ ] **Bước 4 – Xác định migration còn thiếu trên Production:**
  - Đối chiếu danh sách đã áp thực tế (thường `01` → `05` đã áp ở Phase 03A) để xác định chính xác tập migration cần chạy tiếp (`06`, `07`, `08`, `09`, `10`).
- [ ] **Bước 5 – Chạy các migration còn thiếu theo đúng thứ tự:**
  1. `20261120_06_v2_pricing_quarterly_and_official_prices.sql`
  2. `20261124_07_v2_teacher_materials_update_hardening.sql`
  3. `20261125_08_v2_subscription_commerce_and_orders.sql`
  4. `20261125_09_v2_payos_payment_integration.sql`
  5. `20261125_10_v2_subscription_activation_and_lifecycle.sql`
  - Chạy truy vấn xác minh chỉ đọc trong `supabase/sql-verify/phase05b_preflight_and_verify.sql` và `supabase/sql-verify/phase05c_lifecycle_and_tx_tests.sql`.
  - Xác nhận `rpc_activate_paid_subscription`, `rpc_retry_subscription_activation`, `rpc_record_verified_payment_event` **chỉ** cấp `EXECUTE` cho `service_role`.
- [ ] **Bước 6 – Cài đặt & chạy Deno CLI kiểm tra backend Edge Functions (Giải quyết Release Blocker):**
  - Sau khi được chủ dự án đồng ý cài Deno trên Windows (`irm https://deno.land/install.ps1 | iex`), chạy:
    ```powershell
    deno check supabase/functions/ai-teaching-assistant/index.ts
    deno check supabase/functions/generate-exam/index.ts
    deno check supabase/functions/payment-checkout/index.ts
    deno check supabase/functions/payment-webhook/index.ts
    deno check supabase/functions/payment-status/index.ts
    ```
- [ ] **Bước 7 – Triển khai toàn bộ 5 Edge Functions lên Production:**
  - `ai-teaching-assistant` (phiên bản mới nhất có đủ 5 tác vụ AI)
  - `generate-exam` (phiên bản đã khóa JWT + PLUS entitlement + AI quota ở Phase 05C)
  - `payment-checkout`
  - `payment-webhook`
  - `payment-status`
  - Dùng `--no-verify-jwt` khớp `supabase/config.toml` (JWT & HMAC kiểm tra nội bộ).
- [ ] **Bước 8 – Cấu hình payOS Secrets trên Supabase Production:**
  - Thực hiện theo `docs/EDUFLOW_V2_PAYOS_SETUP_GUIDE.md` Bước 7 (`PAYMENTS_ENABLED`, `PAYOS_CLIENT_ID`, `PAYOS_API_KEY`, `PAYOS_CHECKSUM_KEY`, `PAYOS_RETURN_URL`, `PAYOS_CANCEL_URL`).
  - Kiểm tra `GEMINI_API_KEY` đã tồn tại và còn hiệu lực trên Supabase Secrets.
- [ ] **Bước 9 – Xác nhận Webhook URL chính thức trên payOS Dashboard:**
  - Cấu hình `https://xjwzlynfkjnzuwuwgvgt.supabase.co/functions/v1/payment-webhook`.
  - Xác nhận test webhook của payOS trả `200 OK` và **không** tạo đơn/doanh thu giả.
  - Gửi thử request giả mạo chữ ký → xác nhận bị chặn `401 INVALID_SIGNATURE`.
- [ ] **Bước 10 – Kiểm tra quyền FREE:**
  - Tài khoản FREE sử dụng bình thường Nhập điểm nhanh, Quản lý lớp, Tổng hợp & Phân tích.
  - Gọi trực tiếp `ai-teaching-assistant` hoặc `generate-exam` bằng JWT của tài khoản FREE → bị từ chối `403 FEATURE_NOT_IN_PLAN`.
- [ ] **Bước 11 – Kiểm tra quyền BASIC:**
  - Mở được Giáo án theo tiết, Kế hoạch tuần, Kho giáo án, Xuất Word/PDF; hạn mức `8/ngày`, `40/tháng`.
  - Bị chặn ở các chức năng riêng của PLUS (`lecture.generate`, `quick_questions.generate`, `assessment.generate`).
- [ ] **Bước 12 – Kiểm tra quyền PLUS:**
  - Kế thừa đủ FREE + BASIC và mở thêm Thuyết giảng AI, Hỏi đáp nhanh, Tạo đề Hybrid; hạn mức `25/ngày`, `180/tháng`.
- [ ] **Bước 13 – Kiểm tra tài khoản hết hạn:**
  - Entitlements tự trả về FREE ngay khi `expires_at <= now()` không cần đăng xuất hay chạy cron.
  - Toàn bộ giáo án, kế hoạch tuần, bài thuyết giảng, bộ câu hỏi, đề thi, dữ liệu lớp học vẫn đọc/xuất được bình thường, không bị xóa.
- [ ] **Bước 14 – Kiểm tra giao dịch thật & tự động kích hoạt gói (tài khoản chủ dự án):**
  - Tạo đơn → mở VietQR payOS → thanh toán đúng số tiền → webhook xác minh chữ ký → `status = 'paid'`, `activation_status = 'activated'`, `subscription_order_activations` có đúng 1 bản ghi, `subscription_audit_log` có dấu vết.
  - Kiểm tra màn hình `PaymentResultView` hiện **"Đăng ký gói thành công!"** và `FeatureGate` mở quyền ngay không cần đăng xuất.
  - Gửi lại webhook trùng → `ignored_duplicate`, không cộng hạn lần 2.
- [ ] **Bước 15 – Kiểm tra Gemini thật (Tuân thủ ngân sách ≤ 2 lượt):**
  - Thực hiện tối đa **2 lượt Gemini thật** trên tài khoản chủ dự án (hoặc xin duyệt thêm nếu muốn kiểm thử đủ 5 tác vụ).
  - Xác nhận trừ đúng hạn mức trong `public.ai_usage` (`reserved` → `succeeded`), lưu vào `public.teacher_materials`, xuất `.docx`/`.pdf` chuẩn tiếng Việt.
- [ ] **Bước 16 – Kiểm tra bảo mật & đối soát:**
  - Thử giả mạo `?payment_order=<uuid>&status=PAID` trên URL → trình duyệt không tự mở khóa gói.
  - Thử gọi `rpc_activate_paid_subscription` bằng JWT giáo viên → PostgreSQL trả `42501 permission denied`.
  - Kiểm tra tắt `PAYMENTS_ENABLED=false` chặn tạo đơn mới nhưng vẫn cho phép `payment-webhook` & `payment-status` đối soát đơn cũ.
- [ ] **Bước 17 – Kiểm tra toàn bộ giao diện `eduflow-web`:**
  - Kiểm tra trang `Gói của tôi` (ngày kích hoạt, ngày hết hạn, số ngày còn lại, chu kỳ, cảnh báo hết hạn, lịch sử đăng ký, lịch sử thanh toán, hạn mức AI) trên desktop & mobile.
- [ ] **Bước 18 – Kiểm tra `eduflow-bank-admin`:**
  - Xác nhận Dashboard kinh doanh hiển thị đúng số liệu thật (không tính `pending` hay `admin_grant` vào doanh thu), lọc `pending_activation` / `activation_failed` / `needs_review`, xem sự kiện `payment_events` đã lọc bí mật, nút **Đối soát lại từ payOS** và **Thử kích hoạt lại gói** hoạt động đúng quyền Admin.
- [ ] **Bước 19 – Xác nhận chốt toàn bộ Release Blockers trước Go-Live:**
  1. Đã chạy `deno check` & deploy đầy đủ 5 Edge Functions.
  2. Đã chạy PostgreSQL transaction tests (concurrency/idempotency) trên môi trường kiểm thử hoặc UAT.
  3. Chủ dự án đã chốt cảnh báo giá năm vs. 4 × giá 3 tháng (BASIC 899k vs 796k; PLUS 1.899k vs 1.596k).
  4. Chủ dự án đã chốt chính sách nâng cấp giữa kỳ (Phương án A / B / C) và chính sách hủy/hoàn tiền + bộ Điều khoản thương mại.
  5. Chủ dự án đã chốt định mức AI thương mại chính thức (hiện giữ tạm 8/40 và 25/180).
- [ ] **Bước 20 – Xin phê duyệt mở bán chính thức (Go-Live):**
  - Chỉ sau khi chủ dự án duyệt bằng văn bản: bật `PAYMENTS_ENABLED=true`, cập nhật `is_purchasable=true` cho `basic` và `plus`, triển khai frontend lên Vercel và giám sát 72 giờ đầu.
