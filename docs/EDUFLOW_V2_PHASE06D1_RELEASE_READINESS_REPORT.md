# EDUFLOW V2 – PHASE 06D.1: BÁO CÁO NGHIỆM THU CUỐI CÙNG & SẴN SÀNG PHÁT HÀNH PRODUCTION

**Ngày lập:** 26/11/2026 (23:52 giờ Việt Nam)  
**Nhánh phát triển:** `feature/eduflow-v2-subscriptions` (commit gốc `65ccc52`, chưa push/merge Production)  
**Website giáo viên (Local / Production hiện tại):** `http://localhost:5175` (đang chạy HTTP 200) · `https://eduflow-sepia-two.vercel.app` (hiện đang chạy V1)  
**Ứng dụng quản trị (Nội bộ – không public):** `D:\ToolNhapDiem\eduflow-bank-admin` (`http://localhost:5174`, đang chạy HTTP 200)  
**Supabase Production:** `xjwzlynfkjnzuwuwgvgt` (kiểm tra chỉ đọc `--read-only`, **KHÔNG** thay đổi dữ liệu/schema/secrets)  
**Tài liệu đi kèm:**
- [EDUFLOW_V2_PHASE06D_RELEASE_CHECKLIST.md](file:///D:/ToolNhapDiem/eduflow-web/docs/EDUFLOW_V2_PHASE06D_RELEASE_CHECKLIST.md)
- [EDUFLOW_V2_PHASE06C_BUSINESS_READINESS_REPORT.md](file:///D:/ToolNhapDiem/eduflow-web/docs/EDUFLOW_V2_PHASE06C_BUSINESS_READINESS_REPORT.md)
- [EDUFLOW_V2_PHASE06B_OPTIMIZATION_REPORT.md](file:///D:/ToolNhapDiem/eduflow-web/docs/EDUFLOW_V2_PHASE06B_OPTIMIZATION_REPORT.md)
- [EDUFLOW_V2_OPERATING_COST_MODEL.md](file:///D:/ToolNhapDiem/eduflow-web/docs/EDUFLOW_V2_OPERATING_COST_MODEL.md)
- [EDUFLOW_V2_BACKUP_AND_RECOVERY_GUIDE.md](file:///D:/ToolNhapDiem/eduflow-web/docs/EDUFLOW_V2_BACKUP_AND_RECOVERY_GUIDE.md)

> **KẾT LUẬN NHANH (TRUNG THỰC):**
> - **Về triển khai Preview / Staging mã nguồn EduFlow V2:** **SẴN SÀNG** (53/53 Web test files – 523/523 tests PASS, 17/17 Admin test files – 169/169 tests PASS, 15/15 Deno tests PASS, 5/5 PostgreSQL PGlite suites PASS, 9/9 Responsive Chrome Web + 9/9 Admin PASS, 0 secret rò rỉ, `vercel.json` & `.gitignore` & `.env.example` đã hoàn thiện).
> - **Về MỞ BÁN THƯƠNG MẠI (Public Launch – Mục XXI):** **NO-GO (CHƯA ĐẠT ĐIỀU KIỆN MỞ BÁN)** cho đến khi hoàn tất các **Release Blockers** tại Mục 14 & Danh sách duy nhất Chủ dự án cần thực hiện tại Mục 16 (gồm: 3 lượt nghiệm thu Gemini thật cuối của gói PLUS, xác nhận/nâng cấp gói thương mại Supabase/Vercel/Gemini Paid Tier, phê duyệt 6 chính sách & rà soát pháp lý dữ liệu học sinh/hóa đơn, chuyển cấu hình URL thanh toán/Auth sang Production + Smoke Test, và backup đầy đủ `public + auth + storage`).

---

## 1. KẾT QUẢ NGHIỆM THU PLUS (ĐỐI CHIẾU PRODUCTION THỰC TẾ)

### A. Xác minh trạng thái quyền & dữ liệu Production (chỉ đọc – 26/11/2026)
- **Gói BASIC gốc đã thanh toán (`9784506c-c05a-4181-910c-bf0c36ad9922`):** `status = active`, `billing_cycle = monthly`, `99.000 VND`, hết hạn **`25/12/2026 23:51` VN** (`2026-12-25T16:51:34+00:00`) — **bảo toàn 100%**.
- **Quyền PLUS tạm thời 48 giờ (`853fe752-7ed4-47eb-ae74-2b891a7f603b`):** `active = true`, `revoked_at = null`, hết hạn **`10:52:57 ngày 28/11/2026` VN** (`2026-11-28T03:52:57+00:00`) — **vẫn đang hiệu lực, KHÔNG tự thu hồi**.
- **Dữ liệu đã nghiệm thu thật trên Production (`public.ai_usage` & `public.teacher_materials`):**
  1. `lesson_plan.create_period`: **ĐÃ NGHIỆM THU THẬT PASS** (`1.393` in / `2.366` out, `8.113 ms`, đã lưu `ce4d66c3-59d6-4c98-a7c2-17137d13231c`).
  2. `lesson_plan.create_weekly`: **ĐÃ NGHIỆM THU THẬT PASS** (`767` in / `1.371` out, `4.311 ms`, đã lưu `72e42570-c612-458f-8807-adfbe2905262`).
  3. `quick_questions.generate`: **ĐÃ NGHIỆM THU THẬT PASS** (`473` in / `980` out, `7.354 ms`, đã lưu `28ee1f8c-c661-4e01-a861-011ffee56339`).
- **Dữ liệu đầu vào sẵn sàng trên Production cho 3 tác vụ còn lại:**
  - Giáo án nguồn: `ce4d66c3-59d6-4c98-a7c2-17137d13231c` (*Cộng hai số nguyên – Toán lớp 6*).
  - Bộ câu hỏi nhanh nguồn: `28ee1f8c-c661-4e01-a861-011ffee56339` (5 câu hỏi kết hợp).
  - Ngân hàng câu hỏi Production (`public.question_bank`): hiện có **`10` câu Toán lớp 6**; `public.exam_sets` mới có 1 đề cũ V1 từ `29/10/2026` (`4beae399-79fb-427a-a7a2-d86743cbeb6b`).

### B. Trạng thái 3 tác vụ PLUS còn lại (Trung thực: phân tách Kiểm thử cục bộ vs Nghiệm thu Gemini thật)

| Tác vụ PLUS | Kiểm thử tự động cục bộ / Mock / Xuất Word & PDF thật | Nghiệm thu Gemini thật trên Production | Ghi chú nguyên nhân & hướng dẫn chốt |
|---|---|---|---|
| **A. `lecture.generate`** (Trợ lý thuyết giảng) | **PASS cục bộ** (`phase04aLectureAssistant.test.ts` 11/11 tests: JSON schema, lời dẫn, ví dụ, câu hỏi tương tác, tổng kết, Presenter Mode, xuất `.docx`/`.pdf` chuẩn ISO 32000 đọc được bằng `pdfjs-dist`). | **CHƯA CHẠY (`0` dòng trong `ai_usage`)** | **Không thể gọi thay người dùng vì nguyên tắc bảo mật không vượt rào xác thực / không giả mạo JWT giáo viên** (và không có mật khẩu tài khoản chủ dự án). Cần Chủ dự án đăng nhập trực tiếp tại `http://localhost:5175` và bấm chạy **1 lượt** từ giáo án *Cộng hai số nguyên – Toán 6*. |
| **B. `assessment.generate`** (Bài kiểm tra Hybrid) | **PASS cục bộ** (`phase04cSmartAssessment.test.ts` 7/7 tests + Deno multiset test: lọc chủ đề, 0 AI khi ngân hàng đủ, chỉ gọi AI cho slot thiếu, đúng ma trận & tổng điểm, xuất 4 chế độ Word/PDF với **0 đáp án rò rỉ** trong đề học sinh). | **CHƯA CHẠY (`0` dòng trong `ai_usage`)** | Cần Chủ dự án đăng nhập `http://localhost:5175` → **Tạo đề kiểm tra Hybrid** (Toán lớp 6, chọn cấu hình >10 câu hoặc có câu chưa có trong ngân hàng 10 câu hiện tại) để nghiệm thu 1 lượt thật + xuất đủ 4 file Word/PDF. |
| **C. `quick_questions.regenerate_one`** (Đổi 1 câu hỏi AI) | **PASS cục bộ** (`phase04bQuickQuestions.test.ts` 9/9 tests + `phase05d3bQuickQuestionsHotfix.test.ts` 2/2 tests: chỉ thay đúng 1 câu, giữ nguyên mức nhận thức/dạng câu, có bản xem trước, giữ nguyên câu cũ nếu lỗi, hoàn quota đúng). | **CHƯA CHẠY (`0` dòng trong `ai_usage`)** | Cần Chủ dự án mở bộ câu hỏi nhanh đã lưu trên `http://localhost:5175` → bấm **Tạo lại 1 câu bằng AI** → xem trước → xác nhận thay thế (**1 lượt**). |

> **Tổng lượt Gemini thật đã dùng trong Phase 06D.1:** **`0 / 3`** (chưa tiêu tốn thêm bất kỳ quota hay chi phí AI nào; quyền PLUS tạm thời vẫn còn hiệu lực đến **`10:52:57 ngày 28/11/2026` VN** để Chủ dự án chạy đủ 3 lượt trên `http://localhost:5175` ngay sau báo cáo này).

---

## 2. KẾT QUẢ KIỂM THỬ VÒNG ĐỜI SUBSCRIPTION & SAU HẾT QUYỀN PLUS (POSTGRESQL CỤC BỘ)

Đã chạy toàn bộ **5 bộ kiểm thử PostgreSQL 19 (PGlite)** trên đủ **11 Migrations Production (`01` → `11`)**, gồm bộ kiểm thử mới `test_phase06d1_lifecycle_and_concurrency.mjs` và 4 bộ hiện có (`run_pg_tests.mjs`, `test_migration11.mjs`, `verify_backup_restore.mjs`, `test_migration12_indexes.mjs`) — **5/5 PASS 100%**:

- **Vòng đời cơ bản & chu kỳ 1 / 3 / 12 tháng:** `FREE → BASIC`, `FREE → PLUS`, gia hạn cùng gói khi còn hạn (cộng nối tiếp tháng lịch VN, xử lý chính xác ngày 28/29/30/31 & năm nhuận), tự động hết hạn rơi về `FREE`, gia hạn sau hết hạn (`renew_after_expiry`).
- **Kiểm thử hai giao dịch gia hạn đồng thời (Mục V):** Chạy `Promise.all` gọi đồng thời `rpc_activate_paid_subscription` cho 2 đơn đã thanh toán khác nhau (`3 tháng` + `12 tháng`) kèm 1 bản replay trùng của đơn 3 tháng:
  - Khóa `pg_advisory_xact_lock(hashtextextended(user_id::text, 20260201))` tuần tự hóa hoàn hảo.
  - Kết quả: đúng `2` `activated` + `1` `already_activated`, `subscription_order_activations = 3` (1 gốc + 2 gia hạn), `expires_at` cuối cùng bằng chính xác `expires_at gốc + 3 tháng + 12 tháng` (**0 ngày bị ghi đè mất, 0 kích hoạt trùng**).
- **Xử lý bất thường:** Kích hoạt trùng, webhook trùng (`provider_event_id` UNIQUE), đơn thanh toán muộn (`late_paid` → đối soát), sai số tiền (`PAID_AMOUNT_MISMATCH` → `review_required`, không kích hoạt), đơn đã hủy (`order_not_paid`), retry kích hoạt idempotent.
- **Khóa nâng cấp giữa kỳ (`BASIC → PLUS`):** Bị chặn ở **cả hai tầng DB** (`create_subscription_order` và `rpc_activate_paid_subscription` → `UPGRADE_POLICY_REVIEW_REQUIRED`), không tự thu chênh lệch, không làm mất ngày đã trả tiền.
- **Kiểm tra sau khi hết quyền PLUS tạm thời (`test_migration11.mjs` – 6/6 PASS):**
  - Tự động quay về `BASIC` gốc, `expires_at = 25/12/2026` nguyên vẹn 100%, không sửa `user_subscriptions`.
  - Tài liệu PLUS đã tạo vẫn xem/xuất được; tạo tài liệu PLUS mới bị chặn bởi RLS (`row-level security`); gọi AI PLUS bị chặn bởi `rpc_reserve_ai_quota` (`FEATURE_NOT_IN_PLAN`).
  - Request in-flight trước khi hết hạn vẫn finalize an toàn; `daily_remaining` dùng `GREATEST(..., 0)` không bao giờ âm; lịch sử `ai_usage` bảo toàn 100%.
- **Bảng giá & Hạn mức AI Production (xác minh `--read-only`):** Giữ nguyên tuyệt đối (`FREE 0`, `BASIC 99k/199k/899k – 8/40`, `PLUS 199k/399k/1.899k – 25/180`), `is_purchasable = false`, `active_allowlist = 0`.

---

## 3. KẾT QUẢ RÀ SOÁT BẢO MẬT & SECRET SCAN

### A. Bảo mật ứng dụng & Database (Mục X)
- **Supabase RLS:** `25/25` bảng `public` bật `rowsecurity = true` (`100%`), Storage bucket `eduflow-exam-vault` đặt `public = false`.
- **Chặn leo thang đặc quyền & xuyên tài khoản (đã kiểm thử thực trên PostgreSQL PGlite):**
  - `FREE` không thể gọi AI trả phí (`FEATURE_NOT_IN_PLAN`).
  - `BASIC` không có override không thể gọi AI PLUS (`FEATURE_NOT_IN_PLAN`).
  - Giáo viên không thể tự `INSERT/UPDATE` vào `user_subscriptions`, `payment_orders` (giá/trạng thái) hay `subscription_entitlement_overrides` (`permission denied` / RLS).
  - Giáo viên khác đọc `payment_orders`, `teacher_materials`, `subscription_entitlement_overrides` nhận `0` bản ghi.
  - Tài khoản không phải Admin bị từ chối toàn bộ RPC quản trị (`ADMIN_REQUIRED` / `FORBIDDEN_ADMIN_ONLY`); Admin cũng bị cấm tự cấp override cho chính mình (`SELF_GRANT_FORBIDDEN`).
  - Giáo viên không thể gọi RPC `service_role`-only (`rpc_activate_paid_subscription`).
- **Thanh toán & Anti-Spoofing:** Không tin query param `?payment_order=` để kích hoạt gói (chỉ kích hoạt sau xác minh chữ ký HMAC-SHA256 webhook hoặc truy vấn payOS phía máy chủ); `payment-checkout` khóa chặt chống Open Redirect (`allowedOrigins.includes(requestOrigin)`), không dùng CORS wildcard `*`.
- **API V1 cũ & Dữ liệu học sinh:** API V1 (`/api/generate-exam`) trả HTTP `410 Gone`; `generate-exam` không triển khai trên Production; không gửi danh sách/điểm số định danh học sinh sang Google Gemini; LocalStorage backup giới hạn 12 bản/user/loại và cách ly theo `userId`.

### B. Quét Secret & Lịch sử Git trên cả 2 workspace (Mục XI)
- **Công cụ quét:** `scan_secrets_06d1.cjs` rà soát toàn bộ working tree, untracked files và lịch sử `git log` của `eduflow-web` + toàn bộ thư mục `eduflow-bank-admin`.
- **Kết quả:**
  - `SECRET_HITS`: **`0`** trên cả 2 workspace (không lộ `GEMINI_API_KEY`, `PAYOS_*`, `sbp_*`, `service_role` key thật, chuỗi kết nối Postgres hay JWT thật).
  - `DUMP_FILES`: **`0`** trong cả 2 workspace; `OWNER_EMAIL_IN_CODE`: **`0`**.
  - `TRACKED_ENV_OR_DUMP`: **`0`**; `GIT_HIST_ENV_DUMP`: **`NONE`**.
  - Kiểm tra kỹ chuỗi khớp `service_role` trong commit đầu `1df65d6`: **100% là chú thích bảo mật và hàm guard phát hiện dùng nhầm `service_role` ở client** (`.env.example`, `src/lib/supabase.ts`, `scripts/verify-supabase.js`, `authAndModule1.test.ts`, comment SQL) — **KHÔNG có secret thật từng bị commit, không cần thu hồi/xoay khóa khẩn cấp do rò rỉ Git**.
- **Harden vừa hoàn tất ở Phase 06D.1:**
  - Cập nhật [eduflow-web/.gitignore](file:///D:/ToolNhapDiem/eduflow-web/.gitignore) chặn thêm `supabase/.temp/`, `backups/`, `*.dump`, `*.bak`, `*.sqlite` (`supabase/.temp/` đã biến mất khỏi `git status`).
  - Cập nhật [eduflow-bank-admin/.gitignore](file:///D:/ToolNhapDiem/eduflow-bank-admin/.gitignore) chặn `.env*`, `supabase/.temp/`, `backups/`, `*.dump`.
  - Tạo [eduflow-bank-admin/.env.example](file:///D:/ToolNhapDiem/eduflow-bank-admin/.env.example) và kiểm tra [eduflow-web/.env.example](file:///D:/ToolNhapDiem/eduflow-web/.env.example) — chỉ chứa tên biến `VITE_SUPABASE_*` và giá trị minh họa.

---

## 4. HẠ TẦNG ĐANG SỬ DỤNG & ĐỐI CHIẾU ĐIỀU KHOẢN THƯƠNG MẠI

| Dịch vụ | Thực trạng hiện tại | Quyền thương mại & giới hạn quan trọng | Sao lưu / Dữ liệu |
|---|---|---|---|
| **Supabase** (`xjwzlynfkjnzuwuwgvgt`) | Đang chạy Production (`14 MB` DB, `2` file Storage, `4` Edge Functions). *Cần Chủ dự án xác nhận gói hiện tại trong Dashboard (Free hay Pro).* | **Free (`$0`):** 500 MB DB, 5 GB Egress, 500k Edge Function calls, **tự tạm dừng nếu không hoạt động, không có Daily Backup/PITR**.<br>**Pro (`$25/th`):** 8 GB DB, 250 GB Egress, 2M Edge calls, không tạm dừng. | Daily Backup 7 ngày chỉ có từ **Pro**; **PITR 7 ngày (`+$100/th`)** cần ở quy mô lớn. |
| **Vercel** (`eduflow-sepia-two.vercel.app`) | Đang host bản V1 (`hkg1`). *Cần Chủ dự án xác nhận gói hiện tại (Hobby hay Pro).* | **Hobby (`$0`):** **Điều khoản Vercel CẤM sử dụng cho mục đích thương mại/thu phí**.<br>**Pro (`$20/th/seat`):** 1 TB transfer, 10M Edge requests, **hợp lệ thương mại**. | GitHub CI/CD + Instant Rollback (<30s). |
| **Google Gemini API** (`gemini-3.5-flash-lite`) | Đang dùng secret `GEMINI_API_KEY` (cần xác nhận đã gắn **Google Cloud Billing – Paid Tier**). | **Free Tier:** bị giới hạn RPM/RPD thấp và **Google có quyền dùng prompt/output cải thiện sản phẩm**.<br>**Paid Tier:** `$0.30/1M` in, `$2.50/1M` out — **Google KHÔNG dùng dữ liệu huấn luyện model**. | **BẮT BUỘC Paid Tier** để bảo vệ dữ liệu giáo viên & tuân thủ chính sách AI. |
| **payOS Việt Nam** | Đang cấu hình tài khoản ngân hàng đối tác + Webhook trực tiếp về Supabase. | Gói ngân hàng đối tác `0 VND` phí khởi tạo/duy trì/giao dịch khởi đầu; VietQR A2A trực tiếp vào tài khoản thụ hưởng. | Lưu lịch sử đối soát tại payOS + `payment_orders` / `payment_events`. |

---

## 5. PHÂN TÁCH CHI PHÍ BẮT BUỘC VÀ CHI PHÍ TÙY CHỌN (MỤC VIII)

*Không tự nâng cấp hay bật thanh toán bất kỳ dịch vụ nào; phân tách rõ 3 nhóm để Chủ dự án quyết định đúng mức cần thiết cho giai đoạn khởi đầu (50–500 giáo viên):*

| Phân loại | Hạng mục | Chi phí ước tính | Lý do phân loại |
|---|---|---:|---|
| **1. BẮT BUỘC trước mở bán thương mại** *(Điều khoản thương mại & Bảo vệ dữ liệu)* | **Vercel Pro (1 seat)** | `$20/tháng` (~`508.000 VND`) | Điều khoản Vercel Hobby cấm website thu phí thương mại. |
| **1. BẮT BUỘC trước mở bán thương mại** | **Google Gemini Paid Tier (Cloud Billing)** | Theo sử dụng thực tế (~`95k–215k VND/th` cho 100 GV; đặt Budget Alert `$20–$50/th`) | Bắt buộc để dữ liệu prompt không bị dùng huấn luyện mô hình & tránh chạm trần Free Tier RPM. |
| **1. BẮT BUỘC trước mở bán thương mại** | **Supabase Pro (Micro Compute)** | `$25/tháng` (~`635.000 VND`) | Đảm bảo không bị tạm dừng DB, có Automated Daily Backups 7 ngày bao gồm cả schema `auth` + `public`, đủ cho 100–500 GV. |
| **Tổng cấu hình tối thiểu mở bán (50–500 GV)** | **Vercel Pro + Supabase Pro + Gemini Paid** | **~`1.250.000 – 1.400.000 VND/tháng`** | Đã hòa vốn từ ~`16–18` giáo viên trả phí (hoặc mốc ~`100 GV` với 20% trả phí đã có lãi ròng `+524k – +644k VND/th`). |
| **2. TÙY CHỌN – Chưa cần nâng ngay khi mới mở bán** | Tên miền riêng `.vn` / `.edu.vn` | ~`400k–800k VND/năm` | Có thể giữ nguyên `https://eduflow-sepia-two.vercel.app` cho giai đoạn đầu (Mục XV). |
| **2. TÙY CHỌN – Mở rộng theo quy mô** | Supabase PITR 7 ngày (`+$100/th`) + Small Compute (`+$15/th`) | `+$115/tháng` (~`2,92 triệu VND/th`) | Chỉ nên bật khi đạt `≥ 200` giáo viên trả phí hoặc `≥ 1.000` giáo viên đăng ký. |
| **2. TÙY CHỌN – Mở rộng sau Phase 07** | Dịch vụ Email giao dịch trả phí (Resend/Postmark) | ~`0 – 500k VND/th` | Hiện đã có thông báo trong ứng dụng & email Auth Supabase; bổ sung biên lai email sau khi ổn định. |

---

## 6. CHÍNH SÁCH DỊCH VỤ & CÁC VẤN ĐỀ PHÁP LÝ CẦN PHÊ DUYỆT (MỤC IX)

6 tài liệu dự thảo đã hiển thị trong [PolicyCenterModal.tsx](file:///D:/ToolNhapDiem/eduflow-web/src/components/legal/PolicyCenterModal.tsx) (gắn rõ nhãn **"Bản dự thảo"** và **0 thông tin pháp nhân bịa đặt**):
1. Điều khoản sử dụng dịch vụ EduFlow
2. Chính sách quyền riêng tư
3. Chính sách thanh toán & kích hoạt gói
4. Chính sách hủy gói và hoàn tiền
5. Chính sách sử dụng Trợ lý AI
6. Chính sách lưu trữ & bảo vệ dữ liệu học sinh

**Các vấn đề pháp lý Việt Nam (đối chiếu 26/11/2026) cần Chủ dự án tham vấn pháp lý/kế toán trước khi gỡ nhãn "Bản dự thảo" & mở bán:**
- **Dữ liệu cá nhân & trẻ em dưới 16 tuổi:** Luật Bảo vệ dữ liệu cá nhân số `91/2025/QH15` (hiệu lực `01/01/2026`) và NĐ `13/2023/NĐ-CP` quy định nghiêm ngặt về xử lý dữ liệu trẻ em, lập hồ sơ đánh giá tác động xử lý/chuyển dữ liệu ra nước ngoài (khi máy chủ Supabase/Vercel/Gemini đặt ngoài lãnh thổ VN).
- **Nghĩa vụ thuế & hóa đơn điện tử:** Nghị định `123/2020/NĐ-CP`, `70/2025/NĐ-CP` (hiệu lực `01/06/2025`) và quy định đăng ký hộ kinh doanh / doanh nghiệp khi thu tiền định kỳ qua tài khoản ngân hàng.
- **Thương mại điện tử & Bảo vệ người tiêu dùng:** Luật `19/2023/QH15`, NĐ `52/2013/NĐ-CP` & `85/2021/NĐ-CP` (công khai thông tin chủ sở hữu, điều kiện giao dịch chung, quy trình khiếu nại & hoàn tiền trước khi người dùng thanh toán).

*(Toàn bộ mục Chủ dự án cần điền/phê duyệt được gom vào **Mục 16 – Checklist duy nhất của Chủ dự án**.)*

---

## 7. ĐÁNH GIÁ MIGRATION 12 (CHƯA ÁP DỤNG PRODUCTION)

File: [20261126_12_v2_phase06b_performance_indexes.sql](file:///D:/ToolNhapDiem/eduflow-web/supabase/migrations/proposed/20261126_12_v2_phase06b_performance_indexes.sql)
- **Kiểm tra trùng index trên Production (`--read-only`):** `mig12_existing = []` — **0/5 index bị trùng** với Production hiện tại.
- **Query Plan (`test_migration12_indexes.mjs`):** Cả **5/5 index** đều được PostgreSQL Planner chọn `Index Scan` / `Bitmap Index Scan` đúng truy vấn đích (`ai_usage` stale/analytics, `question_bank` cá nhân theo `teacher_id`, `teacher_materials` lọc theo owner/type/status, `subscription_entitlement_overrides` active).
- **Chi phí lưu trữ & tác động ghi:** Với DB hiện tại `14 MB`, 5 B-tree index (trong đó 2 partial index) chỉ tốn `< 200 kB`, tác động ghi gần như bằng `0`; ở quy mô 10.000 GV giúp tránh `Seq Scan` hàng trăm nghìn dòng.
- **Tác động Lock bảng:** Hiện bảng Production chỉ có `3–22` dòng nên `CREATE INDEX IF NOT EXISTS` hoàn tất trong `< 20 ms` (không gây nghẽn). *Lưu ý:* nếu áp dụng khi bảng đã lớn (>50.000 dòng), bỏ `BEGIN/COMMIT` và đổi sang `CREATE INDEX CONCURRENTLY IF NOT EXISTS`.
- **Rollback:** Có sẵn 5 lệnh `DROP INDEX IF EXISTS` ở cuối file, đã kiểm thử rollback sạch về `0` index trên PGlite (0 rủi ro mất dữ liệu).
- **Trạng thái:** **CHƯA chạy trên Production** — chờ Chủ dự án duyệt chạy ở Bước 2 của Runbook phát hành. **KHÔNG chạy lại Migration 01–11** (đều đã áp dụng ổn định).

---

## 8. SO SÁNH EDGE FUNCTIONS PRODUCTION VS MÃ NGUỒN HIỆN TẠI (MỤC XVII)

| Edge Function | Bản Production hiện tại | Sửa đổi cục bộ sau lần deploy gần nhất | Cần deploy lại không? | Ghi chú kiểm tra Deno / JWT / CORS |
|---|---|---|---|---|
| `ai-teaching-assistant` | `v9` (`ACTIVE`, deploy `26/11/2026 21:53:46 VN`, `verify_jwt: false`) | **KHÔNG** (file mới nhất `21:51:57 VN` trước deploy v9) | **KHÔNG CẦN** | `deno check` PASS, tự xác thực JWT qua `userClient.auth.getUser(jwt)`, không hardcode secret. |
| `payment-checkout` | `v1` (`ACTIVE`, deploy `25/11/2026 23:39:55 VN`, `verify_jwt: false`) | **KHÔNG** (sửa cuối `25/11 23:21:22 VN`) | **KHÔNG CẦN** | Chỉ cần cập nhật Secrets `ALLOWED_ORIGINS`, `PAYMENT_RETURN_URL`, `PAYMENT_CANCEL_URL` — code đọc động `Deno.env.get(...)`. |
| `payment-webhook` | `v1` (`ACTIVE`, deploy `25/11/2026 23:40:01 VN`, `verify_jwt: false`) | **KHÔNG** (sửa cuối `25/11 22:57:00 VN`) | **KHÔNG CẦN** | Xác minh HMAC-SHA256 payOS, idempotent, endpoint URL không đổi. |
| `payment-status` | `v1` (`ACTIVE`, deploy `25/11/2026 23:40:06 VN`, `verify_jwt: false`) | **KHÔNG** (sửa cuối `25/11 23:16:31 VN`) | **KHÔNG CẦN** | Tự kiểm tra quyền sở hữu đơn hoặc Admin; đọc động `ALLOWED_ORIGINS`. |
| `generate-exam` (V1 cũ) | **KHÔNG TRIỂN KHAI** | Đã cập nhật env model ở 06B (chỉ giữ tương thích mã nguồn) | **TUYỆT ĐỐI KHÔNG DEPLOY** | Chức năng tạo đề V2 đã chạy qua `ai-teaching-assistant`. |

**Kết luận Mục XVII:** **0/4 Edge Functions đang chạy cần redeploy.** Rollback sẵn sàng bằng cách checkout commit Git ổn định và chạy `npx supabase functions deploy <slug> --no-verify-jwt --remote=xjwzlynfkjnzuwuwgvgt`.

---

## 9. GIT STATUS & KẾ HOẠCH COMMIT PHÁT HÀNH (`eduflow-web`)

- **Branch hiện tại:** `feature/eduflow-v2-subscriptions` (remote `origin = https://github.com/ThangLai123/eduflow.git`, gốc `65ccc52` trên `main`).
- **Tình trạng làm việc:** Giữ nguyên toàn bộ thay đổi Phase 02 → 06D.1 chưa commit; đã thêm `supabase/.temp/` vào `.gitignore` nên không còn file tạm nào bị liệt kê; toàn bộ font tiếng Việt trong `public/fonts/noto-serif/` đi kèm giấy phép [OFL.txt](file:///D:/ToolNhapDiem/eduflow-web/public/fonts/noto-serif/OFL.txt) (SIL Open Font License 1.1 – hợp lệ thương mại).
- **Kế hoạch tạo commit sạch có cấu trúc (CHƯA chạy push/merge khi chưa được duyệt):**
  1. `chore(release): harden gitignore, env example and vercel production config` — `.gitignore`, `.env.example`, `vercel.json`, `vite.config.ts`, `package.json`, `package-lock.json`, `deno.lock`, `supabase/config.toml`.
  2. `feat(db): add EduFlow V2 migrations 01-11, proposed migration 12 and SQL verify scripts` — `supabase/migrations/`, `supabase/sql-verify/`.
  3. `feat(edge): add V2 AI gateway and payOS payment Edge Functions` — `supabase/functions/`, `scripts/deploy-payos-functions.ps1`.
  4. `feat(web): implement EduFlow V2 subscriptions, AI teaching tools, unified Word/PDF export and compact business UI` — `src/`, `public/fonts/`.
  5. `docs(v2): add Phase 02-06D.1 architecture, cost, backup and release readiness reports` — `docs/`.
- **Phương án merge an toàn:** Push `feature/eduflow-v2-subscriptions` → mở Pull Request trên GitHub vào `main` → kiểm tra **Vercel Preview Deployment** (Mục XVIII) → chỉ merge `main` (regular merge hoặc squash, **tuyệt đối không force push**) sau khi Preview PASS.

---

## 10. CẤU HÌNH VERCEL (`https://eduflow-sepia-two.vercel.app`)

- **Phát hiện thực tế khi kiểm tra HTTP live:** Website hiện tại chưa có `vercel.json`, thiếu các header bảo mật (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`).
- **Đã chuẩn bị file [vercel.json](file:///D:/ToolNhapDiem/eduflow-web/vercel.json):**
  - `framework`: `"vite"`, `buildCommand`: `"npm run build"`, `outputDirectory`: `"dist"`.
  - **SPA Rewrite:** `/((?!assets/|fonts/|.*\..*).*)` → `/index.html` (tránh lỗi 404 khi tải lại trang hoặc quay về URL thanh toán `/?payment_order=...`).
  - **Security Headers:** `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`.
  - **Caching:** `/assets/*` và `/fonts/*` cache `max-age=31536000, immutable`; `/index.html` `max-age=0, must-revalidate`.
- **Thiết lập trên Vercel Dashboard cần xác minh:**
  - Repository liên kết: `ThangLai123/eduflow` · Production Branch: `main` · Root Directory: `.` · Node.js Version: `22.x` hoặc `24.x` (local đang chạy `v24.18.0`).
  - **Environment Variables (CHỈ 2 biến công khai):** `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`. **Tuyệt đối không đặt `GEMINI_API_KEY`, `PAYOS_*` hay `SUPABASE_SERVICE_ROLE_KEY` vào Vercel.**
  - **Bảo vệ Preview Deployment:** Giữ `PAYMENTS_ENABLED=false` và `subscription_plans.is_purchasable=false` + bật **Vercel Deployment Protection** trên Preview để không người lạ nào truy cập hoặc tạo giao dịch thật trên bản Preview.

---

## 11. CẤU HÌNH URL THANH TOÁN & AUTH PRODUCTION (MỤC XVI)

- **Kiểm tra chống Open Redirect trong code:** [payment-checkout/index.ts](file:///D:/ToolNhapDiem/eduflow-web/supabase/functions/payment-checkout/index.ts) chỉ chấp nhận `Origin` nằm trong `ALLOWED_ORIGINS` hoặc fallback sang secret `PAYMENT_RETURN_URL`/`PAYMENT_CANCEL_URL` rồi tự nối `?payment_order=<uuid>`. Tuyệt đối không nhận URL redirect từ body client.
- **Webhook URL:** Giữ nguyên **`https://xjwzlynfkjnzuwuwgvgt.supabase.co/functions/v1/payment-webhook`** (không cần đổi trên payOS Dashboard).
- **Lệnh cập nhật Secrets Supabase (CHỈ CHẠY SAU KHI V2 ĐÃ DEPLOY LÊN `https://eduflow-sepia-two.vercel.app`, KHÔNG chạy khi trang đó vẫn đang là V1):**
  ```powershell
  npx supabase secrets set --remote=xjwzlynfkjnzuwuwgvgt `
    ALLOWED_ORIGINS="https://eduflow-sepia-two.vercel.app,http://localhost:5175,http://localhost:5174" `
    PAYMENT_RETURN_URL="https://eduflow-sepia-two.vercel.app/" `
    PAYMENT_CANCEL_URL="https://eduflow-sepia-two.vercel.app/"
  ```
  *(Lưu ý: sau khi phát hành ổn định, có thể bỏ `http://localhost:5175` khỏi `ALLOWED_ORIGINS` nếu không còn cần test thanh toán local; giữ `http://localhost:5174` để EduFlow Bank Admin cục bộ gọi đối soát `payment-status`.)*
- **Cấu hình Supabase Dashboard → Authentication → URL Configuration:**
  - **Site URL:** `https://eduflow-sepia-two.vercel.app`
  - **Additional Redirect URLs:** `https://eduflow-sepia-two.vercel.app/**` (và giữ `http://localhost:5175/**` cho dev local nếu cần).

---

## 12. KẾ HOẠCH BACKUP CUỐI CÙNG & ROLLBACK (MỤC XIII)

### A. Phạm vi Backup bắt buộc trước Release & Tính trung thực về diễn tập PGlite
- **Đã diễn tập thành công (`verify_backup_restore.mjs`):** Khôi phục schema + dữ liệu `public` (`210.708 B` schema, `60.214 B` data, `289.723 B` dump) trên PostgreSQL cục bộ (PGlite) — xác minh khớp 11 bảng nghiệp vụ chính & `25/25` RLS.
- **LƯU Ý TRUNG THỰC PHẠM VI (Mục XIII):** Diễn tập PGlite **KHÔNG** chứng minh được việc khôi phục **Supabase Auth (`auth.users`, `auth.identities`)**, **Supabase Storage (`eduflow-exam-vault` – hiện có `2` file private)**, hay **Edge Function Secrets / cấu hình hạ tầng**.
- **Kế hoạch Backup toàn diện trước khi chạy Migration 12 / Deploy Production:**
  1. Bật **Supabase Pro Automated Daily Backups** (sao lưu đồng bộ cả `auth` + `public`).
  2. Chạy dump cục bộ lưu **NGOÀI kho Git** (ví dụ `D:\EduFlow_Backups\pre_release_YYYYMMDD\`, phân quyền chỉ tài khoản quản trị/mã hóa):
     - `schema_public.sql` + `data_public.sql` (kèm `SHA256SUMS.txt`).
     - Tải dự phòng `2` tệp trong bucket private `eduflow-exam-vault` kèm đối chiếu `exam_paper_files.sha256_hash`.
     - Xuất danh sách Edge Functions (`npx supabase functions list --remote=xjwzlynfkjnzuwuwgvgt > functions_manifest.json`) & lưu bản sao tên/giá trị Secrets trong Password Manager ngoại tuyến (không lưu vào repo hay file `.md`).

### B. Phương án Rollback (< 5 phút, không mất dữ liệu)
1. **Khóa mở bán khẩn cấp:** Đặt `PAYMENTS_ENABLED=false` trên Supabase Secrets & `UPDATE public.subscription_plans SET is_purchasable = false` (không ảnh hưởng quyền khách hàng đã thanh toán).
2. **Rollback Frontend:** Vercel Dashboard → Deployments → **Instant Rollback** (< 30 giây).
3. **Rollback Migration 12:** Chạy khối `DROP INDEX IF EXISTS` trong file Migration 12 (0 mất dữ liệu).
4. **Rollback Edge Functions:** Checkout commit Git ổn định → `npx supabase functions deploy <slug> --no-verify-jwt --remote=xjwzlynfkjnzuwuwgvgt`.

---

## 13. KẾT QUẢ TEST, BUILD, BUNDLE & CHROME AUDIT SO VỚI BASELINE PHASE 06C (MỤC XX)

| Hạng mục kiểm thử | Baseline Phase 06C | Kết quả Phase 06D.1 | So sánh |
|---|---|---|---|
| **Web Unit & Integration Tests** | 52/52 files, 518/518 PASS | **53/53 files, 523/523 PASS** (`15,11s`) | **+5 release/security tests PASS** |
| **Web Production Build & Initial Boot JS** | `4,45s` · `669,87 kB raw` / `184,70 kB gzip` (`index = 181,95 kB`) | **`3,27s` · `669,87 kB raw` / `184,70 kB gzip`** (`index = 181,95 kB`) | **0 kB tăng thêm** (bảo toàn 100% `-84%` tối ưu 06B) |
| **Admin Unit Tests & Build** | 17/17 files, 169/169 PASS (`2,49s`) | **17/17 files, 169/169 PASS** (`5,22s`) · Build PASS (`3,15s`) | **100% PASS** |
| **Backend Deno (`deno check` + `deno test`)** | 5/5 check · 15/15 tests PASS | **5/5 check · 15/15 tests PASS** (`234ms`) | **100% PASS** |
| **PostgreSQL / PGlite Suites** | 4/4 suites PASS | **5/5 suites PASS** (bổ sung **Concurrent Renewals + Full RLS/Security**) | **+1 suite mới PASS** |
| **Chrome 9-Viewport Audit – Web (`5175`)** | 9/9 PASS (`0px` overflow, `0` errors) | **9/9 PASS** (`0px` overflow, `0` console/page errors, `DCL 371ms`, `Load 374ms`) | **100% PASS, giữ nguyên Compact UI** |
| **Chrome 9-Viewport Audit – Admin (`5174`)** | 9/9 PASS (`0px` overflow, `0` errors) | **9/9 PASS** (`0px` overflow, `0` console/page errors, `DCL 326ms`, `Load 327ms`) | **100% PASS** |
| **Secret & Git History Scan (2 workspaces)** | — | **0 secrets, 0 dumps, 0 tracked `.env`** | **PASS** |

---

## 14. CÁC RELEASE BLOCKERS CÒN LẠI TRƯỚC KHI MỞ BÁN (ĐỐI CHIẾU 12 TIÊU CHÍ MỤC XXI)

| # | Tiêu chí Mục XXI | Trạng thái | Chi tiết thực tế |
|---:|---|---|---|
| 1 | Các chức năng được quảng cáo đã nghiệm thu thực tế | **CHƯA ĐẠT (Blocker)** | Còn 3 tác vụ PLUS (`lecture.generate`, `assessment.generate`, `quick_questions.regenerate_one`) mới đạt kiểm thử cục bộ/mock, chưa chạy 3 lượt Gemini thật trên Production. |
| 2 | Không còn lỗi nghiêm trọng về bảo mật | **ĐẠT** | 25/25 RLS, 0 secret rò rỉ, anti-spoofing thanh toán, chống open redirect, khóa V1 API. |
| 3 | Không còn lỗi gây mất dữ liệu | **ĐẠT** | Autosave + LocalStorage bounded backup, bảo toàn tài liệu cũ khi hết gói, khóa nâng cấp giữa kỳ. |
| 4 | Subscription hoạt động chính xác | **ĐẠT** | Đã xác minh trên PostgreSQL PGlite cả 13 kịch bản + 2 gia hạn đồng thời + hết quyền PLUS tạm thời. |
| 5 | Thanh toán Production được xác minh | **CHƯA ĐẠT (Blocker)** | Mới xác minh thanh toán thật từ `localhost:5175`; chưa kiểm thử vòng quay `returnUrl` trên domain Production `https://eduflow-sepia-two.vercel.app`. |
| 6 | Webhook và kích hoạt tự động hoạt động | **ĐẠT** | Đã xác minh giao dịch thật `EDF-20261125-5959BC` (`99.000 VND`) kích hoạt tự động BASIC trên Production. |
| 7 | Các chính sách đã được phê duyệt | **CHƯA ĐẠT (Blocker)** | 6 tài liệu trong `PolicyCenterModal.tsx` vẫn đang mang nhãn *"Bản dự thảo"* và thiếu thông tin chủ thể kinh doanh / hoàn tiền / hóa đơn. |
| 8 | Hạ tầng phù hợp mục đích thương mại | **CHƯA ĐẠT (Blocker)** | Chờ Chủ dự án xác nhận/nâng cấp Vercel Pro, Supabase Pro và xác nhận Gemini API Paid Tier (Cloud Billing). |
| 9 | Bảo vệ dữ liệu học sinh đã được đánh giá | **CHƯA ĐẠT (Blocker)** | Đã bảo vệ về kỹ thuật (RLS, không gửi AI), nhưng chưa có rà soát pháp lý chính thức theo Luật `91/2025/QH15` về dữ liệu học sinh dưới 16 tuổi & chuyển dữ liệu ra nước ngoài. |
| 10 | Backup và phương án phục hồi đủ phạm vi | **CHƯA ĐẠT (Blocker)** | Mới diễn tập khôi phục schema `public` trên PGlite; chưa bật Daily Backup Supabase Pro (gồm `auth`) và chưa sao lưu `2` tệp Storage `eduflow-exam-vault`. |
| 11 | Có phương án rollback | **ĐẠT** | Đủ runbook rollback Frontend, Edge Functions, Migration 12 và công tắc khóa bán khẩn cấp. |
| 12 | Website Production hoạt động ổn định | **CHƯA ĐẠT (Blocker)** | `https://eduflow-sepia-two.vercel.app` hiện vẫn đang chạy bản V1; chưa deploy & Smoke Test bản V2. |

---

## 15. KẾT LUẬN GO / NO-GO

- **Phát hành lên Preview / Staging (`feature/eduflow-v2-subscriptions`):** **GO (SẴN SÀNG)** ngay khi Chủ dự án cho phép commit & push nhánh.
- **Mở bán thương mại chính thức (Public Launch):** **NO-GO** — hiện đạt **5/12 tiêu chí Mục XXI**, còn **7 tiêu chí phụ thuộc quyết định/thao tác của Chủ dự án** (Mục 14 & 16). Tuyệt đối không bật `PAYMENTS_ENABLED=true` hay `is_purchasable=true` cho đến khi cả 12/12 tiêu chí đạt PASS.

---

## 16. CHECKLIST DUY NHẤT CỦA CHỦ DỰ ÁN & TRÌNH TỰ PHÁT HÀNH CHÍNH XÁC

*Gom toàn bộ các quyết định, thông tin và thao tác Chủ dự án cần phê duyệt/thực hiện vào **một danh sách duy nhất** theo đúng thứ tự thực thi:*

### Phần A — Hoàn tất 3 lượt nghiệm thu PLUS thật (TRƯỚC `10:52:57 ngày 28/11/2026` VN)
- [ ] **A1.** Mở trình duyệt vào `http://localhost:5175` (đã chạy sẵn, **không cần chạy thêm `npm run dev`**) và đăng nhập tài khoản Chủ dự án.
- [ ] **A2. Thuyết giảng AI (1 lượt):** Vào *Trợ lý thuyết giảng* → chọn giáo án *Cộng hai số nguyên – Toán 6* → tạo 1 bài → kiểm tra nội dung, autosave, Chế độ trình chiếu và Xuất Word/PDF.
- [ ] **A3. Đề kiểm tra Hybrid (1 lượt):** Vào *Tạo đề kiểm tra* → chọn Toán lớp 6 (cấu hình cần bổ sung câu hỏi từ AI) → tạo 1 đề → lưu `exam_sets` → xuất đủ 4 file (Đề học sinh kiểm tra không lộ đáp án, Đáp án, Hướng dẫn chấm, Ma trận).
- [ ] **A4. Đổi 1 câu hỏi AI (1 lượt):** Mở bộ câu hỏi nhanh đã lưu → bấm *Tạo lại 1 câu bằng AI* → xem trước → xác nhận thay 1 câu.

### Phần B — Cung cấp thông tin & phê duyệt kinh doanh / pháp lý (1 lần duy nhất)
- [ ] **B1. Thông tin pháp nhân công khai:** Tên chủ thể kinh doanh / hộ kinh doanh, số đăng ký kinh doanh, mã số thuế (nếu có), địa chỉ liên hệ, email & hotline hỗ trợ, thời gian SLA phản hồi hỗ trợ.
- [ ] **B2. Phê duyệt 6 chính sách dịch vụ** (gỡ nhãn *"Bản dự thảo"* trong `PolicyCenterModal.tsx`): chốt điều kiện hủy/hoàn tiền khi chưa dùng AI hoặc đã dùng một phần AI, và thời gian chuyển hoàn ngân hàng (ví dụ 3–7 ngày làm việc).
- [ ] **B3. Rà soát pháp lý & thuế:** Xác nhận quy trình xuất hóa đơn điện tử (NĐ `70/2025/NĐ-CP`), thông báo TMĐT (NĐ `52/2013 & 85/2021`) và tư vấn bảo vệ dữ liệu học sinh dưới 16 tuổi (Luật `91/2025/QH15`).
- [ ] **B4. Chốt chính sách sản phẩm:** Xác nhận giữ nguyên bảng giá (`BASIC 99k/199k/899k`, `PLUS 199k/399k/1.899k`), giữ nguyên quota (`8/40`, `25/180`), và xác nhận giữ khóa nâng cấp giữa kỳ (hoặc chọn Phương án 2 Deferred Upgrade cho giai đoạn đầu).

### Phần C — Phê duyệt hạ tầng & trình tự thao tác phát hành (Release Runbook)
- [ ] **C1. Hạ tầng thương mại bắt buộc:** Nâng cấp **Vercel Pro (`$20/th`)**, nâng cấp **Supabase Pro (`$25/th`, bật Daily Backups)**, xác nhận **Gemini API key đang gắn Google Cloud Billing Paid Tier** (đặt Budget Alert `$20–$50/th`).
- [ ] **C2. Backup cuối cùng ngoài Git:** Tạo bản dump `public` mới nhất + `SHA256SUMS.txt` + tải dự phòng `2` file trong bucket `eduflow-exam-vault` + lưu bản sao Secrets trong Password Manager ngoại tuyến.
- [ ] **C3. Duyệt chạy Migration 12:** Áp dụng [20261126_12_v2_phase06b_performance_indexes.sql](file:///D:/ToolNhapDiem/eduflow-web/supabase/migrations/proposed/20261126_12_v2_phase06b_performance_indexes.sql) lên Production và chạy Verification Query xác nhận đủ 5/5 index.
- [ ] **C4. Commit, Push & Deploy Preview:** Duyệt commit 5 nhóm trên `feature/eduflow-v2-subscriptions` → push GitHub → tạo PR vào `main` → kiểm tra Vercel Preview (bảo vệ truy cập, `PAYMENTS_ENABLED=false`, chạy đủ Checklist Smoke Test 22 mục trong [EDUFLOW_V2_PHASE06D_RELEASE_CHECKLIST.md](file:///D:/ToolNhapDiem/eduflow-web/docs/EDUFLOW_V2_PHASE06D_RELEASE_CHECKLIST.md)).
- [ ] **C5. Merge `main` & Deploy Vercel Production:** Xác nhận biến `VITE_SUPABASE_URL` và `VITE_SUPABASE_ANON_KEY` trên Vercel → merge PR vào `main` → xác minh `https://eduflow-sepia-two.vercel.app` hiển thị EduFlow V2 cùng các security headers từ `vercel.json`.
- [ ] **C6. Chuyển URL Thanh toán & Auth sang Production:** Cập nhật `ALLOWED_ORIGINS`, `PAYMENT_RETURN_URL`, `PAYMENT_CANCEL_URL` trên Supabase Secrets (Mục 11) và cập nhật Supabase Auth Site URL + Redirect URLs sang `https://eduflow-sepia-two.vercel.app`. *(Giữ nguyên Webhook URL.)*
- [ ] **C7. Smoke Test thanh toán Production & Mở bán có kiểm soát (Soft Launch 50–100 GV):** Chạy 1 giao dịch smoke test VietQR trên `https://eduflow-sepia-two.vercel.app` → xác minh `returnUrl`, webhook kích hoạt gói và hiển thị trên EduFlow Bank Admin (`http://localhost:5174`) → sau khi đạt 12/12 tiêu chí Mục XXI mới bật `PAYMENTS_ENABLED=true` và `subscription_plans.is_purchasable=true`.
