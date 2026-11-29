# EDUFLOW V2 – PHASE 02A – BÁO CÁO RỦI RO & CÁC QUYẾT ĐỊNH CÒN MỞ

**Tài liệu:** `docs/EDUFLOW_V2_PHASE02A_RISKS_AND_DECISIONS.md`  
**Ngày lập:** 2026-11-20  
**Mục đích:** Tổng hợp minh bạch phạm vi kiểm tra thực tế, các rủi ro kỹ thuật/nghiệp vụ và danh mục quyết định cần Chủ dự án xác nhận trước khi chạy SQL lên Supabase Production hoặc bước sang Phase 02B.

---

## 1. PHẠM VI KIỂM TRA SCHEMA PRODUCTION THỰC TẾ

### Đã xác minh trực tiếp (kết nối chỉ đọc qua PostgREST với `anon` key)
- **11 bảng V1 đã tồn tại trên Production và đã khóa truy cập `anon` (`HTTP 401 / 42501 permission denied`):**
  `profiles`, `admin_users`, `teacher_classes`, `class_students`, `exam_sets`, `question_bank`, `exam_papers`, `exam_paper_files`, `teacher_feedback`, `import_batches`, `exam_paper_audit_log`.
- **Hàm `public.is_admin()` đã tồn tại trên Production** (cũng đã khóa gọi từ `anon`, `HTTP 401 / 42501`).
- **8 bảng V2 chưa tồn tại trên Production (`HTTP 404 / PGRST205`):**
  `subscription_plans`, `plan_features`, `user_subscriptions`, `subscription_audit_log`, `payment_orders`, `payment_events`, `ai_usage`, `teacher_materials`.

### Chưa thể kiểm tra trực tiếp từ máy hiện tại (do không có `service_role` key & không có DB local đang chạy)
- Cấu trúc cột chi tiết, ràng buộc `CHECK`, danh sách `pg_policies`, `pg_triggers` trên `auth.users` và nội dung hàm `public.is_admin()` thực tế trên Production.
- **Cách khắc phục an toàn:** Chủ dự án chạy tệp chỉ đọc [20261120_v2_00_inspect_production_schema.sql](file:///d:/ToolNhapDiem/eduflow-web/supabase/sql-verify/20261120_v2_00_inspect_production_schema.sql) trong Supabase SQL Editor và gửi lại kết quả trước khi chạy 4 file migration.
- **Trạng thái kiểm thử SQL runtime (18 kịch bản):** Do máy hiện tại không cài `supabase` CLI/`psql` và Docker Engine không chạy, script [20261120_v2_02_test_rls_and_entitlements.sql](file:///d:/ToolNhapDiem/eduflow-web/supabase/sql-verify/20261120_v2_02_test_rls_and_entitlements.sql) **CHƯA ĐƯỢC CHẠY THỰC TẾ TRÊN POSTGRESQL** — tuyệt đối không báo PASS runtime; cần chạy trên môi trường Staging/Local trước khi áp lên Production.

---

## 2. ĐÁNH GIÁ RỦI RO & BIỆN PHÁP KIỂM SOÁT

| Mã rủi ro | Mô tả rủi ro | Mức độ | Biện pháp phòng ngừa đã tích hợp trong Phase 02A |
|:---:|:---|:---:|:---|
| **R-01** | **Gián đoạn đăng ký tài khoản V1** nếu sửa trigger `on_auth_user_created` trên `auth.users` | Cao | **Không động chạm** `auth.users` và `handle_new_user()`. Tài khoản chưa có bản ghi trong `user_subscriptions` tự động nhận quyền `free` thông qua `get_my_subscription()` & `get_my_entitlements()`. |
| **R-02** | **Giáo viên tự leo thang đặc quyền (tự cấp PLUS / gia hạn / sửa giá)** | Nghiêm trọng | Tách hoàn toàn khỏi `profiles`; `REVOKE INSERT/UPDATE/DELETE` từ `authenticated` trên cả 7 bảng gói/thanh toán/AI usage; RPC giáo viên không nhận `user_id`; RPC Admin kiểm tra cứng `public.is_admin()`. |
| **R-03** | **Race condition vượt hạn mức AI** khi giáo viên mở nhiều tab hoặc bấm liên tiếp | Cao | Không đếm `COUNT` từ frontend; dùng `rpc_reserve_ai_quota` (`service_role` only) với khóa `pg_advisory_xact_lock` theo `user_id` + ràng buộc `UNIQUE(user_id, request_id)`. |
| **R-04** | **Xung đột 2 gói đang active** hoặc gia hạn làm lỗi ràng buộc | Trung bình | Dùng Partial Unique Index `uq_user_subscriptions_one_current` trên `WHERE status IN ('active', 'grace_period')` kết hợp `pg_advisory_xact_lock` trong `admin_assign_subscription` để đóng gói cũ trước khi cấp mới. |
| **R-05** | **Xử lý trùng Webhook thanh toán** gây cộng dồn hạn gói 2 lần | Cao | Ràng buộc `UNIQUE(provider, provider_event_id)` trên `payment_events` và `UNIQUE(provider, provider_transaction_id)` trên `payment_orders`. |
| **R-06** | **Phình dung lượng PostgreSQL** nếu frontend nhét file ảnh/Word dạng Base64 vào `teacher_materials` | Trung bình | Bổ sung `CHECK (pg_column_size(content) <= 1048576)` (giới hạn 1 MB JSONB); file đính kèm lớn bắt buộc lưu Supabase Storage và chỉ lưu đường dẫn tham chiếu trong `metadata`. |
| **R-07** | **Lệch chữ ký `public.is_admin()` trên Production** (VD: `is_admin()` chưa cấp `EXECUTE` cho `authenticated` hoặc đặt sai `search_path`) | Trung bình | Migration 01 kiểm tra sự tồn tại của `public.is_admin()`; tuy nhiên cần chạy script chỉ đọc `v2_00_inspect_production_schema.sql` để kiểm tra `prosecdef` & quyền `EXECUTE` trước khi chạy trên Production. |
| **R-08** | **Xung đột tên cột nếu bảng V2 đã được tạo thử nghiệm trước đó** | Thấp | Migration 01 có khối `DO $$` kiểm tra cột cốt lõi và dừng an toàn bằng `RAISE EXCEPTION` nếu bảng tồn tại nhưng lệch schema. |

---

## 3. CÁC QUYẾT ĐỊNH CÒN MỞ CẦN CHỦ DỰ ÁN CHỐT TRƯỚC KHI ÁP PRODUCTION

1. **Múi giờ & Quy tắc reset hạn mức AI (`ai_usage`):**
   - Hiện tại SQL thiết kế mặc định theo **lịch dương Việt Nam (`Asia/Ho_Chi_Minh`)**: reset ngày lúc 00:00 giờ VN, reset tháng theo `YYYY-MM` (ngày mùng 1 hàng tháng).
   - *Cần chốt:* Giữ theo tháng dương lịch (`YYYY-MM`) hay tính theo **chu kỳ 30 ngày tính từ `started_at` của gói đăng ký**?
2. **Hạn mức AI chính thức cho BASIC và PLUS:**
   - Hiện seed thử nghiệm `BASIC: 8/ngày – 40/tháng`, `PLUS: 25/ngày – 180/tháng` (và `is_purchasable = false`).
   - *Cần chốt:* Mức giới hạn thương mại chính thức và trọng số `units_consumed` cho từng tác vụ (VD: Giáo án 1 tiết = 1 lượt, Kế hoạch cả tuần = 2 lượt?).
3. **Giá thương mại (VND) & Chu kỳ thanh toán:**
   - Hiện `price_monthly_vnd = NULL`, `price_yearly_vnd = NULL`, `is_purchasable = false` cho BASIC và PLUS.
   - *Cần chốt:* Giá chính thức tháng/năm khi bước sang giai đoạn mở bán (Phase 05).
4. **Cổng thanh toán Việt Nam ưu tiên:**
   - Schema `payment_orders.provider` hiện hỗ trợ sẵn `'payos'`, `'sepay'`, `'vnpay'`, `'momo'`, `'manual_transfer'`.
   - *Cần chốt:* Chọn cổng thanh toán chính (khuyến nghị **PayOS** hoặc **SePay VietQR**) trước Phase 05.
5. **Chính sách Ân hạn (`grace_period`) & Nâng gói giữa kỳ (`BASIC → PLUS`):**
   - Schema đã sẵn sàng cột `grace_until`, nhưng cần chốt số ngày ân hạn (đề xuất 3 ngày) và công thức quy đổi ngày dư khi nâng cấp giữa chu kỳ.
6. **Chính sách Chuyển tiếp (Grandfathering) cho tài khoản V1 cũ:**
   - Hiện tại không tự tạo bản ghi `user_subscriptions` cho user cũ và không khóa bất kỳ chức năng V1 nào.
   - *Cần chốt:* Khi go-live thương mại ở Phase 05, có tặng 30 ngày dùng thử `PLUS` cho tài khoản V1 đã đăng ký trước ngày cắt chuyển hay mặc định `FREE` (giữ quyền xem/xuất đề cũ)?
7. **Quyền xem `subscription_audit_log` của Giáo viên:**
   - Hiện tại RLS cho phép giáo viên `SELECT` lịch sử thay đổi gói của chính mình (`auth.uid() = user_id`), Admin xem toàn bộ.
   - *Cần chốt:* Nếu Admin muốn ghi chú nội bộ nhạy cảm trong cột `reason`, nên giữ nguyên quyền xem của giáo viên hay thu hẹp `subscription_audit_log` thành **chỉ Admin được xem** (và tách ghi chú hiển thị cho giáo viên)?
