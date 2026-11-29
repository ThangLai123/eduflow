# EDUFLOW V2 – HƯỚNG DẪN SAO LƯU, KHÔI PHỤC VÀ ỨNG PHÓ SỰ CỐ (BACKUP & RECOVERY GUIDE)

**Ngày cập nhật:** 26/11/2026  
**Dự án Supabase Production:** `xjwzlynfkjnzuwuwgvgt` (EduFlow)  
**Dung lượng Database hiện tại (đo ngày 26/11/2026):** `14 MB` (`25/25` bảng `public` bật RLS)  
**Nguyên tắc bảo mật:** Tuyệt đối KHÔNG lưu API key, JWT, `service_role` key, mật khẩu DB hay payload nhạy cảm vào kho Git hoặc tài liệu công khai.

---

## I. PHẠM VI SAO LƯU ĐÃ XÁC MINH

### 1. Những gì nằm trong bản sao lưu PostgreSQL (`supabase db dump` / Automated Backup)
- **Toàn bộ Schema `public` (`25` bảng):** `profiles`, `admin_users`, `teacher_classes`, `class_students`, `question_bank`, `question_bank_audit_log`, `exam_papers`, `exam_paper_files`, `exam_paper_versions`, `exam_paper_question_links`, `exam_paper_audit_log`, `exam_sets`, `import_batches`, `teacher_feedback`, `subscription_plans`, `plan_features`, `user_subscriptions`, `subscription_audit_log`, `subscription_entitlement_overrides`, `subscription_order_activations`, `payment_orders`, `payment_events`, `payment_test_allowlist`, `ai_usage`, `teacher_materials`.
- **Toàn bộ Functions / RPCs (`SECURITY DEFINER`), Triggers, Indexes và RLS Policies.**
- **Toàn bộ dữ liệu nghiệp vụ trong schema `public`.**

### 2. Những gì KHÔNG tự động có trong dump schema `public` (PHẢI sao lưu/quản lý riêng!)
| Thành phần | Tình trạng hiện tại | Cách sao lưu & khôi phục |
|---|---|---|
| **Supabase Auth (`auth.users`, `auth.identities`)** | Quản lý bởi Supabase Auth | Bật **Supabase Pro Daily Backup / PITR** (sao lưu cả `auth` + `public` đồng bộ). Nếu dump thủ công cần dump kèm schema `auth` (chỉ lưu cục bộ mã hóa, không commit Git). |
| **Supabase Storage (`exam-papers` files)** | Lưu trên object storage | Chạy script đồng bộ định kỳ tệp đính kèm đề thi về ổ đĩa/bucket dự phòng có kiểm tra SHA-256 (`exam_paper_files.sha256_hash`). |
| **Edge Functions source code** | Lưu trong Git (`supabase/functions/`) | Quản lý phiên bản qua Git tag + `npx supabase functions list --remote=xjwzlynfkjnzuwuwgvgt` để ghi lại `version` & `ezbr_sha256`. |
| **Edge Functions Secrets** (`GEMINI_API_KEY`, `PAYOS_*`, `PAYMENTS_ENABLED`, `APP_BASE_URL`, ...) | Lưu trong Supabase Vault/Secrets | Lưu trong Password Manager ngoại tuyến (Bitwarden/1Password) của Chủ dự án; **không xuất plaintext ra file `.md` hay Git**. |
| **Cấu hình Vercel Environment Variables** (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`) | Lưu trên Vercel Project Settings | Ghi nhận danh sách tên biến (không ghi giá trị bí mật vào tài liệu công khai). |

---

## II. LỊCH SAO LƯU KHUYẾN NGHỊ THEO CẤP SUPABASE

| Giai đoạn | Gói Supabase | Chính sách sao lưu khuyến nghị | RPO / RTO mục tiêu |
|---|---|---|---|
| **Pilot / Nội bộ (< 200 GV)** | Free hoặc Pro | Chạy `supabase db dump` thủ công **trước mọi migration** và **hàng tuần** (Chủ nhật 23:00 VN), mã hóa lưu ngoài máy chủ. | RPO: 7 ngày / RTO: 2–4 giờ |
| **Mở bán thương mại (200 – 1.000 GV)** | **Supabase Pro (`$25/th`)** | Automated Daily Backups (giữ 7 ngày) + dump trước mọi release/migration. | RPO: 24 giờ / RTO: 1–2 giờ |
| **Quy mô thương mại (> 1.000 GV hoặc > 200 GV trả phí)** | **Supabase Pro + PITR (`+$100/th`)** | **Point-in-Time Recovery (PITR 7 ngày)** khôi phục theo từng phút + diễn tập restore hàng quý trên project staging. | RPO: ≤ 2 phút / RTO: 15–30 phút |

*Lưu ý kiểm tra hiện trạng ngày 26/11/2026: Chưa tìm thấy file backup cục bộ trong thư mục `D:\ToolNhapDiem` — đây là một **Release Blocker** cần thực hiện 1 bản backup sạch (kèm kiểm tra toàn vẹn) trước khi mở bán chính thức.*

---

## III. QUY TRÌNH TẠO & KIỂM TRA TOÀN VẸN BẢN SAO LƯU (INTEGRITY CHECK)

### Bước 1: Tạo backup thủ công an toàn (chỉ đọc từ Production)
```powershell
# Tạo thư mục lưu backup NGOÀI repository Git (ví dụ D:\EduFlow_Backups\20261126)
$dir = "D:\EduFlow_Backups\$(Get-Date -Format 'yyyyMMdd_HHmm')"
New-Item -ItemType Directory -Force -Path $dir | Out-Null

# 1. Dump schema (cấu trúc bảng, RLS, RPC, index)
npx supabase db dump --remote=xjwzlynfkjnzuwuwgvgt --schema public -f "$dir\schema_public.sql"

# 2. Dump dữ liệu bảng public
npx supabase db dump --remote=xjwzlynfkjnzuwuwgvgt --schema public --data-only -f "$dir\data_public.sql"

# 3. Sinh mã băm SHA-256 kiểm tra toàn vẹn
Get-FileHash "$dir\schema_public.sql", "$dir\data_public.sql" -Algorithm SHA256 |
  Format-Table -AutoSize | Out-File "$dir\SHA256SUMS.txt"
```

### Bước 2: Kiểm tra toàn vẹn bản backup (KHÔNG chạy trên Production)
1. Xác minh dung lượng file `> 0 bytes` và khớp mã băm trong `SHA256SUMS.txt`.
2. Kiểm tra trong `schema_public.sql` có đầy đủ:
   - `ENABLE ROW LEVEL SECURITY` cho đủ 25 bảng `public`.
   - Các RPC quan trọng (`rpc_get_my_entitlements`, `rpc_reserve_ai_quota`, `rpc_finalize_ai_usage`, `rpc_activate_paid_order_subscription`, `admin_get_business_overview`).
3. **Diễn tập khôi phục trên môi trường Staging / Supabase Local** (`npx supabase db reset` hoặc project thử nghiệm): nạp `schema_public.sql` + `data_public.sql`, sau đó đối chiếu số dòng thực tế giữa Production và bản khôi phục (`profiles`, `user_subscriptions`, `payment_orders`, `teacher_materials`, `ai_usage`, `question_bank`).

---

## IV. QUY TRÌNH KHÔI PHỤC (RESTORE RUNBOOK)

### Kịch bản 1: Khôi phục toàn bộ Database (Supabase Pro / PITR)
1. **Khóa ghi tạm thời:** Tắt mở bán (`subscription_plans.is_purchasable = false`) và đặt `PAYMENTS_ENABLED=false` để tránh phát sinh giao dịch mới trong lúc restore.
2. Trong **Supabase Dashboard → Database → Backups**, chọn bản Daily Backup gần nhất hoặc mốc thời gian PITR ngay trước thời điểm sự cố.
3. Thực hiện **Restore to a new project** (ưu tiên hàng đầu để kiểm tra dữ liệu trước) hoặc **Restore in-place** sau khi Chủ dự án phê duyệt.
4. Sau khôi phục, chạy truy vấn chỉ đọc xác minh:
   - Đủ `25/25` bảng có `rowsecurity = true`.
   - Khớp số lượng `user_subscriptions` còn hạn và `payment_orders` đã `paid`.
   - Xác minh không mất quyền BASIC/PLUS đã thanh toán.

### Kịch bản 2: Rollback Migration lỗi
- **Nguyên tắc:** Mọi migration mới (như Migration 12 đề xuất tại `supabase/migrations/proposed/20261126_12_v2_phase06b_performance_indexes.sql`) đều bắt buộc có sẵn khối `ROLLBACK SCRIPT`.
- Với migration chỉ thêm index: chạy `DROP INDEX IF EXISTS ...` (tuyệt đối không mất dữ liệu).
- Với migration thay đổi RPC/Function: nạp lại định nghĩa `CREATE OR REPLACE FUNCTION` từ file migration phiên bản trước trong Git (`20261125_10_*` hoặc `20261126_11_*`).
- **Tuyệt đối không chạy `DROP TABLE` hoặc `TRUNCATE` trên Production.**

### Kịch bản 3: Lỗi Deploy Frontend (Vercel) hoặc Edge Functions
1. **Frontend (Vercel):** Mở **Vercel Dashboard → Deployments** → chọn bản build ổn định liền trước → bấm **Instant Rollback** (phục hồi trong < 30 giây).
2. **Edge Functions (`ai-teaching-assistant`, `payment-*`):**
   - Kiểm tra commit Git ổn định gần nhất (`git log --oneline supabase/functions/`).
   - Checkout đúng commit ổn định và chạy lại `npx supabase functions deploy <slug> --no-verify-jwt` (lưu ý: các Edge Function của EduFlow tự xác thực JWT trong code nên luôn cần flag `--no-verify-jwt` để không bị gateway chặn preflight/custom JWT flow).

---

## V. QUY TRÌNH ỨNG PHÓ SỰ CỐ VẬN HÀNH

### 1. Sự cố Thanh toán (Giáo viên đã chuyển khoản payOS nhưng chưa kích hoạt gói)
1. **Không đánh dấu `paid` thủ công bằng tay từ frontend Admin.**
2. Mở **EduFlow Bank Admin (`http://localhost:5174`) → Quản lý kinh doanh → Đơn hàng** → lọc `paid_unactivated`, `pending_activation`, `activation_failed` hoặc `needs_review`.
3. Mở chi tiết đơn hàng → kiểm tra nhật ký `payment_events` (webhook) → bấm **"Đối soát lại từ payOS"** (gọi `payment-status` với `forceSync: true` để backend xác minh trực tiếp với payOS API).
4. Nếu đơn đã xác minh `status = 'paid'` nhưng `activation_status != 'activated'`, bấm **"Thử kích hoạt lại gói"** (gọi `payment-status` với `action: 'retry_activation'`, chạy RPC idempotent `rpc_activate_paid_order_subscription` — chống cộng dồn trùng ngày).
5. Ghi nhận đầy đủ lý do vào mục **Ghi chú xử lý đối soát**. Nếu sai lệch số tiền (`mismatch_review`), liên hệ giáo viên đối chiếu sao kê trước khi xử lý hoàn tiền.

### 2. Sự cố Google Gemini API gián đoạn / lỗi hàng loạt / tăng độ trễ
1. Kiểm tra tab **EduFlow Bank Admin → Tình trạng hệ thống** và **Hạn mức AI** (lọc **Hôm nay**) để xem mã lỗi (`AI_TIMEOUT`, `AI_PROVIDER_ERROR`, `AI_INVALID_OUTPUT`) và số `Reservation AI bị treo (>10 phút)`.
2. **Tự động bảo vệ giáo viên đã có sẵn:**
   - Khi Gemini trả lỗi HTTP/timeout/JSON sai cấu trúc, `ai-teaching-assistant` tự gọi `rpc_finalize_ai_usage(..., 'refunded')` để hoàn lại lượt AI cho giáo viên.
   - Các phân hệ **V1 (Nhập điểm, Quản lý lớp, Tổng hợp/Phân tích, Ngân hàng câu hỏi, Xuất Word/PDF, Chế độ trình chiếu, Kho học liệu đã lưu)** hoạt động **100% độc lập**, hoàn toàn không bị gián đoạn khi Gemini gặp sự cố.
3. **Ứng phó khi Gemini gặp sự cố kéo dài (> 15 phút):**
   - Kiểm tra trạng thái tại Google AI Studio / Cloud Status.
   - Nếu cần đổi model dự phòng đã kiểm thử, cập nhật secret `GEMINI_MODEL` trên Supabase Secrets sau khi kiểm tra tương thích `responseSchema`.
   - Đối với reservation treo >10 phút (nếu Edge Function bị kill đột ngột trước khi finalize): kiểm tra danh sách chỉ đọc và hoàn trả an toàn theo quy trình DB được duyệt.

### 3. Sự cố mất kết nối mạng phía giáo viên đang soạn bài
- Các trình soạn thảo (Giáo án tiết, Kế hoạch tuần, Thuyết giảng, Hỏi đáp nhanh) đều đã tích hợp **LocalStorage Bounded Draft Backup** (`src/utils/localBackupStorage.ts`, giới hạn 12 bản gần nhất/user/loại, cách ly theo `userId`).
- Khi mất mạng, autosave tự lưu bản dự phòng cục bộ và hiển thị trạng thái chưa đồng bộ máy chủ (không báo "Đã lưu server" giả). Khi có mạng lại, giáo viên bấm **Lưu** hoặc khôi phục bản nháp an toàn với cơ chế chống ghi đè lạc quan (`updated_at`).
