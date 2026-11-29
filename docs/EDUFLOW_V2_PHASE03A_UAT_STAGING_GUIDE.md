# EDUFLOW V2 – PHASE 03A-UAT – HƯỚNG DẪN THIẾT LẬP STAGING & NGHIỆM THU THỰC TẾ

Tài liệu này hướng dẫn chủ dự án thực hiện toàn bộ phần kiểm thử tích hợp thực tế (**Supabase Staging + Edge Function `ai-teaching-assistant` + Gemini API + 4 tài khoản JWT**) mà **tuyệt đối không chạm vào dữ liệu hoặc cấu hình Supabase Production**.

---

## 1. Tạo Supabase Staging Project riêng (Miễn phí)
1. Đăng nhập Supabase Dashboard → chọn **New Project** (Free Tier).
2. Đặt tên: `eduflow-v2-staging`.
3. **Không** sao chép dữ liệu thật của giáo viên hoặc API key Production sang Staging.
4. Nếu có bảng `profiles` và hàm `public.is_admin()` tối thiểu từ V1, tạo schema tối thiểu hoặc chạy bản schema V1 trống trên Staging trước.

---

## 2. Chạy Migration theo đúng thứ tự trên Staging SQL Editor
Chạy tuần tự từng file trong thư mục `supabase/migrations/`:
1. `20261120_01_v2_subscription_core_tables.sql`
2. `20261120_02_v2_subscription_rls_and_grants.sql`
3. `20261120_03_v2_subscription_rpcs.sql`
4. `20261120_04_v2_seed_plans_and_features.sql`
5. `20261120_05_v2_phase03a_rls_and_quota_hardening.sql`

Sau đó chạy 2 file kiểm thử SQL:
- `supabase/sql-verify/20261120_v2_03_readonly_uat_production_check.sql` (xác minh schema, policy, index, grant)
- `supabase/sql-verify/20261120_v2_04_staging_phase03a_uat_rls_and_quota.sql` (chạy 6 bộ kiểm thử RLS & Quota trong `BEGIN ... ROLLBACK`)

---

## 3. Triển khai Edge Function `ai-teaching-assistant` & Secrets trên Staging
Cài đặt Supabase CLI (hoặc dùng `npx supabase`), đăng nhập và liên kết tới **Project Ref của Staging**:

```bash
npx supabase login
npx supabase link --project-ref <STAGING_PROJECT_REF>

# Cấu hình Secrets phía server (TUYỆT ĐỐI KHÔNG dùng VITE_GEMINI_API_KEY ở frontend)
npx supabase secrets set GEMINI_API_KEY="<YOUR_STAGING_GEMINI_API_KEY>"
npx supabase secrets set ALLOWED_ORIGINS="http://localhost:5173"

# Triển khai Edge Function lên Staging
# Lưu ý: Edge Function tự xác thực JWT nội bộ bằng authClient.auth.getUser(jwt)
# (hỗ trợ cả khóa ký ES256 mới lẫn HS256 cũ).
npx supabase functions deploy ai-teaching-assistant --no-verify-jwt
```

> **Kiểm tra nhanh không có JWT:** Gửi `POST https://<STAGING_PROJECT_REF>.supabase.co/functions/v1/ai-teaching-assistant` không kèm `Authorization` → bắt buộc nhận **HTTP 401 (`UNAUTHENTICATED`)**.

---

## 4. Tạo 4 tài khoản thử nghiệm trên Staging Auth
Tạo 4 tài khoản test độc lập trên Staging (không dùng email thật):
1. `uat-free@eduflow.test` → không gán subscription (mặc định **FREE**).
2. `uat-basic@eduflow.test` → gán **BASIC** còn hạn 30 ngày qua SQL Admin/Service role.
3. `uat-plus@eduflow.test` → gán **PLUS** còn hạn 30 ngày.
4. `uat-expired@eduflow.test` → tạo 1 bản ghi `teacher_materials` trước, sau đó gán **BASIC** có `expires_at = now() - interval '2 days'`.

---

## 5. Checklist nghiệm thu thủ công sau khi có Staging + Gemini Key
- [ ] **FREE:** đăng nhập → thấy form tham khảo + nút *Xem bảng giá*; gọi trực tiếp Edge Function bằng JWT FREE nhận **403 `FEATURE_LOCKED`**, không trừ lượt.
- [ ] **BASIC:** tạo 1 giáo án Tiểu học (CV 2345, 35p) và 1 giáo án THCS/THPT (CV 5512, 45p) → JSON đủ 6 phần, không bịa số trang SGK, Phần 6 trống, tự lưu vào `teacher_materials`, trừ đúng 1 lượt/lần.
- [ ] **Idempotency:** gửi lại đúng `requestId` đã tạo → nhận `idempotentReplay: true`, không gọi lại Gemini, không tạo bản trùng, không trừ thêm lượt.
- [ ] **PLUS:** tạo giáo án thành công với hạn mức `25/ngày`, `180/tháng`.
- [ ] **BASIC hết hạn:** gọi AI nhận **403 `FEATURE_LOCKED`**, nhưng vẫn mở, sửa và xóa giáo án cũ trong Kho giáo án cá nhân.
- [ ] **Autosave & Xung đột 2 tab:** mở cùng 1 giáo án ở 2 tab → sửa ở Tab 1 lưu xong → sửa ở Tab 2 → Tab 2 hiển thị cảnh báo xung đột (*Giữ bản hiện tại* / *Tải bản máy chủ*), không âm thầm ghi đè.
- [ ] **Chỉ sau khi Staging PASS 100%:** mới duyệt triển khai Edge Function & Secrets lên Production.
