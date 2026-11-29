# EDUFLOW V2 – BÁO CÁO NGHIỆM THU CUỐI CÙNG: TRIỂN KHAI MIGRATION 13, EDUFLOW ADMIN & ĐỒNG BỘ WEBSITE GIÁO VIÊN

**Ngày hoàn thành:** 29/11/2026 (22:30 giờ Việt Nam)  
**Supabase Production:** `xjwzlynfkjnzuwuwgvgt` (PostgreSQL `17.11`)  
**Website giáo viên:** `D:\ToolNhapDiem\eduflow-web` (`http://localhost:5175` · GitHub: `https://github.com/ThangLai123/eduflow` · Vercel hiện tại: `https://eduflow-sepia-two.vercel.app`)  
**EduFlow Admin (cục bộ, KHÔNG public):** `D:\ToolNhapDiem\eduflow-bank-admin` (`http://localhost:5174`)  
**Nguyên tắc trung thực:** Báo cáo phân biệt rõ **PASS thực tế (Production)**, **PASS cục bộ/mock (PGlite/Vitest/Deno)** và **NOT TESTED**; **KHÔNG** thay đổi bảng giá/quota thật, **KHÔNG** tạo giao dịch payOS hay gọi Gemini thật, **KHÔNG** mở bán (`PAYMENTS_ENABLED=false`, `is_purchasable=false`), **KHÔNG** merge `main` hay deploy Vercel Production, **KHÔNG** push mã nguồn Admin lên GitHub.

---

## 1. BACKUP PRODUCTION & KHẢ NĂNG PHỤC HỒI

Đã sao lưu đầy đủ trước khi áp dụng Migration 13 tại thư mục **ngoài kho Git**: `D:\EduFlow_Backups\pre_mig13_20261129\`

| Tệp sao lưu | Dung lượng | SHA-256 Checksum | Phạm vi bảo toàn |
|---|---:|---|---|
| `base_schema_public_01_11.sql` | `213.379 B` | `5B38CAB6...1507B` | Cấu trúc đầy đủ schema `public` (Migration 01–11) |
| `prod_data_snapshot_20261129.json` | `109.820 B` | `F7F45518...9E44` | Toàn bộ 20 bảng dữ liệu nghiệp vụ (`subscription_plans`, `plan_features`, `user_subscriptions`, `payment_orders`, `payment_events`, `ai_usage`, `teacher_materials`, `exam_sets`, `question_bank`, `exam_papers`, `exam_paper_files`, `teacher_feedback`, `profiles`, `admin_users`, `teacher_classes`, `class_students`, overrides, audit log) + metadata `storage.buckets` / `storage.objects` (`2` file) + `auth.users` count (`22`) |
| `prod_ddl_rls_rpc_20261129.json` | `169.339 B` | `11910858...3B574` | Toàn bộ `pg_policies` (RLS), `pg_indexes`, và `pg_get_functiondef` của mọi RPC `public` trước Migration 13 |
| `edge_functions_manifest_20261129.json` | `1.967 B` | `A23D4222...7ED96` | Danh sách phiên bản & `ezbr_sha256` Edge Functions trước khi cập nhật |
| `SHA256SUMS.txt` | `735 B` | — | Tệp đối chiếu toàn vẹn |

- **Xác minh phục hồi:** `verify_backup_restore.mjs` (PGlite) **PASS cục bộ** cho phạm vi schema + dữ liệu `public`.
- **Phạm vi Auth & Storage (trung thực):** Bản backup `public` không tự phục hồi mật khẩu `auth.users` hay 2 tệp nhị phân trong bucket private `eduflow-exam-vault` — vẫn cần bật **Supabase Pro Automated Daily Backups** và đồng bộ 2 tệp Storage trước khi mở bán đại trà.
- **Rollback an toàn (không mất giao dịch sau migration):** Khối rollback cuối [20261129_13_v2_admin_business_promotions_and_cms.sql](file:///D:/ToolNhapDiem/eduflow-web/supabase/migrations/20261129_13_v2_admin_business_promotions_and_cms.sql) chỉ gỡ các bảng/hàm additive mới; nếu có giao dịch phát sinh sau Migration 13 thì giữ nguyên cột `original_amount_vnd` / `discount_amount_vnd` trên `payment_orders` để bảo toàn đối soát.

---

## 2. TRIỂN KHAI MIGRATION 13 TRÊN SUPABASE PRODUCTION

- **File chính thức đã áp dụng:** [20261129_13_v2_admin_business_promotions_and_cms.sql](file:///D:/ToolNhapDiem/eduflow-web/supabase/migrations/20261129_13_v2_admin_business_promotions_and_cms.sql) *(đã chuyển từ `proposed/` sang `supabase/migrations/`; Migration 12 giữ nguyên ở `proposed/`, KHÔNG áp dụng ngoài phạm vi)*.
- **Kiểm tra trực tiếp Production sau migration (PASS thực tế):**
  - **RLS coverage:** **`32 / 32`** bảng `public` bật `rowsecurity = true` (`100%`).
  - **7 bảng mới đã tạo:** `admin_activity_logs`, `faq_items`, `promotion_redemptions`, `promotions`, `subscription_plan_versions`, `system_announcements`, `system_settings`.
  - **Chữ ký `create_subscription_order`:** Chỉ còn **duy nhất 1 hàm** (`p_plan_code text, p_billing_cycle text, p_idempotency_key text, p_request_type text, p_promotion_code text, p_promotion_id uuid`) — **0 overload cũ** có thể vượt kiểm tra giá/ưu đãi, tương thích ngược hoàn toàn với 4 tham số cũ.
  - **Trigger đồng bộ lượt ưu đãi:** `trg_v2_sync_promo_redemption_order_status` đang ACTIVE trên `public.payment_orders`.
  - **Hotfix thực tế phát hiện khi kiểm thử live:** Phát hiện policy `v2_faq_items_public_select` gọi `public.is_admin()` khiến `anon` nhận HTTP 401 (`permission denied for function is_admin`). Đã tách thành 2 policy riêng `v2_faq_items_anon_select` (`TO anon USING (is_visible = true)`) và `v2_faq_items_auth_select` (`TO authenticated USING (is_visible = true OR public.is_admin())`) trên Production và đồng bộ vào file Migration 13 → **xác minh HTTP 200 trực tiếp cho `anon`**.

---

## 3. PHIÊN BẢN EDGE FUNCTIONS PRODUCTION

| Edge Function | Phiên bản Production | Trạng thái | `verify_jwt` | Ghi chú bảo mật & thay đổi |
|---|---|---|---:|---|
| **`payment-checkout`** | **`v2`** (vừa triển khai) | `ACTIVE` | `false` | Tự xác thực JWT (`userClient.auth.getUser(jwt)`), trả **HTTP `401 UNAUTHENTICATED`** khi thiếu JWT (đã test live Production). Chỉ nhận `promotionCode`/`promotionId`, không tin số tiền từ client. |
| **`payment-status`** | **`v2`** (vừa triển khai) | `ACTIVE` | `false` | Tự xác thực JWT & quyền sở hữu đơn hoặc Admin, trả **HTTP `401 UNAUTHENTICATED`** khi thiếu JWT (đã test live Production). Bổ sung snapshot ưu đãi vào DTO. |
| `payment-webhook` | **`v1`** (giữ nguyên) | `ACTIVE` | `false` | Không redeploy; đối chiếu trực tiếp `paid_amount_vnd` với `payment_orders.amount_vnd` đã đóng băng trong snapshot. |
| `ai-teaching-assistant` | **`v9`** (giữ nguyên) | `ACTIVE` | `false` | Không redeploy; hoạt động ổn định. |
| `generate-exam` | *Không triển khai* | — | — | Giữ nguyên không deploy. |

---

## 4. KẾT QUẢ NGHIỆM THU EDUFLOW ADMIN (`http://localhost:5174`)

- **Cấu trúc 13 phân hệ (2 nhóm, 0 menu Ngân hàng câu hỏi):**
  - **Quản trị:** `Tổng quan` · `Giáo viên` (kèm modal Cấp quyền dùng thử) · `Gói dịch vụ` · `Ưu đãi` · `Đơn hàng` · `Doanh thu`.
  - **Vận hành:** `Sử dụng AI` · `Thông báo` · `Phản hồi` · `Câu hỏi thường gặp` · `Tình trạng hệ thống` · `Nhật ký hoạt động` · `Cài đặt`.
- **Trạng thái kiểm thử (trung thực):**
  - **PASS thực tế (UI & kết nối):** EduFlow Admin khởi động sạch tại `http://localhost:5174`, render logo EduFlow chính thức + badge `EDUFLOW ADMIN`, 9/9 viewport không tràn ngang, 0 lỗi console/page, kết nối trực tiếp Supabase Production `xjwzlynfkjnzuwuwgvgt` (đã có đủ bảng & RPC Migration 13).
  - **PASS cục bộ/tự động:** Toàn bộ 18/18 file test (173/173 tests) + PostgreSQL PGlite cho tất cả RPC quản trị (`admin_update_subscription_plan`, `admin_upsert_promotion`, `admin_set_promotion_status`, `admin_upsert_announcement`, `admin_upsert_faq_item`, `admin_delete_faq_item`, `admin_update_system_setting`).
  - **NOT TESTED (cần Chủ dự án đăng nhập Admin):** Thao tác đăng nhập trực tiếp bằng tài khoản Quản trị viên trên trình duyệt tại `http://localhost:5174` để bấm duyệt từng màn hình với dữ liệu sống (không tự vượt rào xác thực).

---

## 5. KẾT QUẢ ĐỒNG BỘ WEBSITE GIÁO VIÊN & HOẠT ĐỘNG ĐỘC LẬP KHI TẮT ADMIN

- **Kiểm tra live trên Supabase Production (`verify_prod_mig13_live.cjs` – PASS thực tế):**
  - `get_public_active_promotions()` → HTTP 200 `[]` (không có ưu đãi mẫu công khai).
  - `preview_promotion_for_checkout('basic', 'monthly', null)` → HTTP 200 `{ ok: true, applied: false, original_amount_vnd: 99000, final_amount_vnd: 99000 }`.
  - `preview_promotion_for_checkout('basic', 'monthly', 'INVALID99')` → HTTP 200 `{ ok: false, error_code: 'PROMO_NOT_FOUND' }`.
  - `get_my_active_announcements()` → HTTP 200 `[]` (không lộ dữ liệu giáo viên).
  - `system_settings` (8 khóa an toàn, `order_creation_enabled = false`) & `faq_items` → HTTP 200 cho `anon`.
  - Truy vấn trực tiếp `promotions` và `admin_activity_logs` bằng `anon` bị chặn bởi RLS/REVOKE.
- **Kiểm tra tắt máy chủ Admin (`http://localhost:5174` DOWN – Mục XII – PASS thực tế):** Khi dừng tiến trình Admin `5174`, website giáo viên `http://localhost:5175` vẫn phản hồi HTTP `200`, tải đầy đủ dữ liệu từ Supabase Production, **0 tham chiếu tới `localhost:5174`**, và hoạt động độc lập hoàn toàn. (Sau kiểm thử đã khởi động lại Admin `5174` cho Chủ dự án sử dụng.)

---

## 6. QUẢN LÝ BẢNG GIÁ & 7. QUẢN LÝ ƯU ĐÃI & 8. FAQ / THÔNG BÁO

- **Bảng giá Production giữ nguyên 100% (xác minh `--read-only`):** `FREE: 0đ (0/0 AI)` · `BASIC: 99k/199k/899k (8/40 AI)` · `PLUS: 199k/399k/1.899k (25/180 AI)` · `is_purchasable = false`. Cơ chế chỉnh sửa, xem trước, lưu nháp cục bộ, áp dụng có lý do & lưu `subscription_plan_versions` đã xác minh **PASS trên PostgreSQL PGlite** (không đổi giá thật Production).
- **Ưu đãi (PASS trên PostgreSQL PGlite + Vitest):** Kiểm thử đầy đủ `%` (kèm trần giảm tối đa), số tiền cố định, giá cố định, ưu đãi tự động, mã giảm giá, gói BASIC/PLUS, chu kỳ 1/3/12 tháng, khách hàng mới / gia hạn / GV cụ thể, chưa bắt đầu, hết hạn, mã sai, giới hạn lượt đồng thời, kết thúc ưu đãi khi đơn đang chờ thanh toán (webhook vẫn đối chiếu đúng snapshot), hủy đơn trả lượt, **và giao dịch đến muộn sau khi lượt đã trả** (`mismatch_review / cancelled_order_paid` — ghi nhận đủ tiền khách đã chuyển để đối soát, không kích hoạt trái phép và không vượt giới hạn ưu đãi).
- **FAQ, Thông báo & Liên hệ hỗ trợ:** Website giáo viên ([PublicLandingView.tsx](file:///D:/ToolNhapDiem/eduflow-web/src/components/PublicLandingView.tsx), [TeacherFeedbackView.tsx](file:///D:/ToolNhapDiem/eduflow-web/src/components/TeacherFeedbackView.tsx), [OverviewDashboard.tsx](file:///D:/ToolNhapDiem/eduflow-web/src/components/OverviewDashboard.tsx)) tự động tải dữ liệu mới từ `faq_items`, `get_my_active_announcements()` và `system_settings` mỗi lần tải trang — không cần sửa code hay redeploy Vercel khi Admin cập nhật.

---

## 9. BẢO MẬT THANH TOÁN & 10. BẢO TOÀN DỮ LIỆU PRODUCTION

- **Trạng thái khóa thanh toán giữ nguyên:** `PAYMENTS_ENABLED=false`, `is_purchasable=false`, `order_creation_enabled=false`, `active_allowlist=0`, **0 giao dịch payOS mới**, **0 lượt Gemini mới**.
- **Bảo toàn dữ liệu Production (xác minh `--read-only` sau Migration 13):**
  - `question_bank`: `10` (bảo toàn 100% cho Hybrid PLUS) · `exam_sets`: `1` · `teacher_materials`: `3` · `user_subscriptions`: `1` · `payment_orders`: `2` · `payment_events`: `1` · `ai_usage`: `5` · `subscription_audit_log`: `2`.
  - **Gói BASIC đã thanh toán (`9784506c-c05a-4181-910c-bf0c36ad9922`):** `status = active`, hết hạn **`25/12/2026`** — nguyên vẹn 100%.
  - **Quyền PLUS tạm thời (`853fe752-7ed4-47eb-ae74-2b891a7f603b`):** `expires_at = 2026-11-28T03:52:57Z`, xác minh trực tiếp **`still_active = false`** (đã tự động hết hạn đúng mốc `28/11/2026`, không tự gia hạn, không reset quota).

---

## 11. KẾT QUẢ TEST / BUILD & 12. ẢNH GIAO DIỆN THỰC TẾ

| Hạng mục | Phân loại | Kết quả |
|---|---|---|
| **EduFlow Web Unit & Integration Tests** | PASS cục bộ | **54/54 files, 526/526 tests PASS** (`13,72s`) |
| **EduFlow Web Production Build** | PASS cục bộ | **PASS (`3,49s`)**, `index = 191,29 kB` (`47,22 kB gzip`) |
| **EduFlow Admin Unit Tests & Build** | PASS cục bộ | **18/18 files, 173/173 tests PASS** (`4,52s`) · Build PASS (`2,87s`, **`669,80 kB`**) |
| **Backend Deno (`deno check` + `deno test`)** | PASS cục bộ | **5/5 check · 15/15 tests PASS** (`238ms`) |
| **PostgreSQL 19 / PGlite (6 bộ)** | PASS cục bộ | **6/6 PASS** (Migration 01–11, 12, 13, concurrent renewals, late payment after promo release, RLS, Backup/Restore) |
| **Live Production RPC, RLS, Edge Auth & Admin-Offline** | **PASS thực tế** | `LIVE_PRODUCTION_AND_ADMIN_OFFLINE_INDEPENDENCE_PASSED=1` |
| **Chrome 9-Viewport Audit (Web + Admin)** | **PASS thực tế** | **Web 9/9 PASS · Admin 9/9 PASS** (`0px` overflow, `0` console/page errors) |
| **3 lượt AI PLUS thật & Giao dịch payOS trên domain Vercel** | **NOT TESTED** | Chờ Chủ dự án thực hiện theo quy trình nghiệm thu |

- **Ảnh giao diện thực tế:**
  - EduFlow Admin (`1366×768`): [eduflow_admin_upgrade_1366x768.png](file:///C:/Users/Administrator/.gemini/antigravity/brain/28325566-43c3-4476-b7fa-4f7784ce8865/eduflow_admin_upgrade_1366x768.png)
  - EduFlow Web (`1366×768`): [eduflow_web_upgrade_1366x768.png](file:///C:/Users/Administrator/.gemini/antigravity/brain/28325566-43c3-4476-b7fa-4f7784ce8865/eduflow_web_upgrade_1366x768.png)

---

## 13. GIT COMMIT HASH & 14. NHÁNH CHUẨN BỊ PUSH (CHỈ `eduflow-web`)

- **Repository:** `https://github.com/ThangLai123/eduflow` (tuyệt đối KHÔNG chứa hay push bất kỳ mã nguồn nào của `eduflow-bank-admin`).
- **Nhánh làm việc:** `feature/eduflow-v2-subscriptions` (KHÔNG force push, KHÔNG merge vào `main`, KHÔNG deploy Vercel Production; nhánh `main` giữ nguyên tại `ae9c1aa`).
- **Commit đã tạo sạch trên `feature/eduflow-v2-subscriptions`:**
  - `241b82d` — `feat(v2): sync promotions, announcements, dynamic FAQ, settings and Migration 13` (14 files, `+963 / -22`, 0 secret, 0 backup, đã ẩn email cá nhân trong 2 báo cáo Phase 05D).
  - `cd8be4a` (+ cập nhật xác nhận trạng thái push) — `docs(v2): add EduFlow Admin Business Final acceptance report`.
- **Khác biệt so với `origin/main`:** `15 files changed, 1108 insertions(+), 22 deletions(-)`.
- **Trạng thái `git push` (Trung thực):** Phiên shell tự động không có sẵn phiên đăng nhập GitHub (`PUSH_EXIT=128: could not read Username for 'https://github.com'`). Chủ dự án chỉ cần chạy đúng 1 lệnh trên terminal VS Code đã đăng nhập GitHub:
  ```powershell
  Set-Location D:\ToolNhapDiem\eduflow-web
  git push -u origin feature/eduflow-v2-subscriptions
  ```
- **Rollback Vercel:** Sau khi merge `main`, luôn có thể khôi phục bản cũ trong `< 30 giây` qua **Vercel Dashboard → Deployments → Instant Rollback**.

---

## 15. ĐIỀU KIỆN CÒN THIẾU TRƯỚC KHI MERGE `main`

1. Chủ dự án đăng nhập `EduFlow Admin` (`http://localhost:5174`) kiểm tra nhanh 13 phân hệ với dữ liệu Production thật.
2. Mở Pull Request từ `feature/eduflow-v2-subscriptions` → `main` trên GitHub và kiểm tra **Vercel Preview Deployment** (22 mục Smoke Test trong [EDUFLOW_V2_PHASE06D_RELEASE_CHECKLIST.md](file:///D:/ToolNhapDiem/eduflow-web/docs/EDUFLOW_V2_PHASE06D_RELEASE_CHECKLIST.md), bảo vệ Preview bằng Vercel Deployment Protection).
3. Xác nhận trên Vercel Project Settings chỉ có 2 biến công khai (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`).

---

## 16. ĐIỀU KIỆN CÒN THIẾU TRƯỚC KHI MỞ BÁN CÔNG KHAI

1. Nâng cấp **Vercel Pro (`$20/th`)**, **Supabase Pro (`$25/th`, bật Daily Backups gồm cả `auth`)**, sao lưu 2 tệp Storage `eduflow-exam-vault`, và xác nhận **Gemini API Paid Tier (Cloud Billing)**.
2. Điền thông tin pháp nhân, MST, địa chỉ, email hỗ trợ, chốt điều kiện hoàn tiền, gỡ nhãn *"Bản dự thảo"* ở 6 chính sách và hoàn tất rà soát pháp lý (Luật `91/2025/QH15`, NĐ `70/2025/NĐ-CP`, NĐ `52/2013 & 85/2021`).
3. Hoàn tất 3 lượt nghiệm thu PLUS thật (`lecture.generate`, `assessment.generate`, `quick_questions.regenerate_one` — nếu cần cấp lại override 24–48h qua màn hình Giáo viên trong EduFlow Admin).
4. Sau khi `https://eduflow-sepia-two.vercel.app` chạy bản V2: cập nhật Secrets `ALLOWED_ORIGINS`, `PAYMENT_RETURN_URL`, `PAYMENT_CANCEL_URL` + Supabase Auth Site/Redirect URLs sang domain chính thức, chạy 1 giao dịch smoke test VietQR thành công rồi mới bật `PAYMENTS_ENABLED=true` & `is_purchasable=true`.

---

## 17. HƯỚNG DẪN SỬ DỤNG EDUFLOW ADMIN MỚI

1. Mở `http://localhost:5174` trên máy quản trị (không triển khai công khai) và đăng nhập tài khoản Admin.
2. **Quản trị hằng ngày:** `Tổng quan` (KPI & cảnh báo) → `Giáo viên` (lọc gói, xem chi tiết, cấp/thu hồi dùng thử tạm thời) → `Đơn hàng` (đối soát payOS / thử kích hoạt lại) → `Doanh thu` (xem tiền thu thực tế & hiệu quả ưu đãi).
3. **Điều hành cấu hình không cần sửa code:** `Gói dịch vụ` (xem trước, lưu nháp, áp dụng có lý do & lịch sử phiên bản) → `Ưu đãi` (tạo/nhân bản/lên lịch/kích hoạt/tạm dừng/kết thúc, tự đồng bộ sang website) → `Thông báo` & `Câu hỏi thường gặp` (cập nhật tức thì sang website) → `Cài đặt` (email hỗ trợ, liên hệ, bảo trì, công tắc tạo đơn).
