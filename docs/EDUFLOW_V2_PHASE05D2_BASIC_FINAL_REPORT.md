# [EDUFLOW V2 – PHASE 05D.2 FINAL] BÁO CÁO NGHIỆM THU GÓI BASIC & PHƯƠNG ÁN KIỂM THỬ PLUS

- **Ngày lập báo cáo:** 26/11/2026 (giờ Việt Nam, `Asia/Ho_Chi_Minh`)
- **Dự án Supabase Production:** `xjwzlynfkjnzuwuwgvgt` (`EduFlow`)
- **Workspace Teacher Web:** `D:\ToolNhapDiem\eduflow-web` (nhánh `feature/eduflow-v2-subscriptions`, đang chạy tại `http://localhost:5175`)
- **Workspace Bank Admin:** `D:\ToolNhapDiem\eduflow-bank-admin` (đang chạy tại `http://localhost:5174`)
- **Tài khoản giáo viên kiểm thử thật:** `minhthang160805@gmail.com` (`UUID: 28bfc741-c3d1-4067-93e3-db64bd8631e3`, cấp THCS – Toán học)
- **Tài khoản Admin:** `phamcongbang210205@gmail.com` (`UUID: f483c47c-4ef0-40db-93fc-82be97bb9913`)

> **Nguyên tắc nghiệm thu trung thực:** Báo cáo phân biệt rõ **`PASS`** (đã xác minh trực tiếp trên Production hoặc test tự động thật), **`FAIL`** (phát hiện lỗi), và **`NOT TESTED`** (chưa chạy thao tác thật vì cần xác nhận từ chủ dự án hoặc cần thao tác trực tiếp bằng phiên trình duyệt giáo viên). Không thay đổi Subscription, giá gói, payOS, không mở bán đại trà, không chạy migration Production mới và không gọi thêm Gemini ngoài phê duyệt.

---

## Tóm tắt tổng quan trạng thái

| Hạng mục | Trạng thái | Ghi chú ngắn gọn |
|---|---|---|
| 1. Trạng thái Subscription BASIC thực tế (payOS 99.000đ) | **PASS** | `active`, `25/11/2026 -> 25/12/2026`, `source = 'payment'`, đơn `EDF-20261125-5959BC` |
| 2. Tạo giáo án theo tiết thật bằng Gemini AI (`gemini-3.5-flash-lite`) | **PASS** | Tạo thành công bài `"Cộng hai số nguyên"` (`7,119 bytes`, `8.1s`) |
| 3. Tạo kế hoạch dạy học theo tuần (1 lượt Gemini thật) | **NOT TESTED (Live AI)** / **PASS (Code, Backend & Mock)** | Backend `version 8` + Entitlement + UI + Mock + Export đều **PASS**; **chưa gọi 1 request Gemini thật** theo yêu cầu chờ chủ dự án xác nhận |
| 4. Lưu trữ trên Supabase (`public.teacher_materials`) | **PASS** | Bản ghi `ce4d66c3...` tồn tại thật trên Production DB (không chỉ LocalStorage) |
| 5. Autosave & chỉnh sửa giáo án | **PASS (Period Live + Unit)** / **NOT TESTED (Weekly Live UI)** | Giáo án tiết có `updated_at` cập nhật sau `created_at` 35s trên DB thật; Weekly editor đã kiểm thử unit test (thêm/xóa/đổi thứ tự/cảnh báo thời lượng/autosave) |
| 6. Xuất Word (.docx) & PDF (.pdf) sau Hotfix Export | **PASS (Period thật + 8 loại fixture)** / **NOT TESTED (Weekly thật từ Gemini)** | PDF nhúng `Noto Serif` + `Noto Sans Math` (`/FontFile2`, `/CIDToGIDMap`), đã kiểm tra trực quan 6/6 trang PNG sắc nét; Word OOXML `Times New Roman`, lề 30-20-20-20mm |
| 7. AI Quota & chống treo reservation | **PASS** | `1/8` lượt ngày, `1/40` lượt tháng (`Asia/Ho_Chi_Minh`), `0` reservation bị treo |
| 8. Phân quyền BASIC & chặn PLUS (Frontend + Backend + V1) | **PASS** | BASIC đủ 10 quyền; 3 quyền PLUS bị chặn ở cả UI & `rpc_reserve_ai_quota` (`FEATURE_NOT_IN_PLAN`); API V1 trả `404`/`410` |
| 9. EduFlow Bank Admin & đối soát giao dịch | **PASS** | Doanh thu xác minh `99.000đ`, đơn hủy không cộng doanh thu, Audit Log & AI Usage khớp; `16/16` test files (`164/164` tests) & build **PASS** |
| 10. Kiểm tra sẵn sàng 4 tác vụ AI gói PLUS (Source + Prod `v8`) | **PASS (Static & Mock)** | Đủ 4 task trong `ai-teaching-assistant` `version 8`, chưa gọi Gemini thật |
| 11. Unit tests & Build (Web + Admin) | **PASS** | Web: `46/46` files (`494/494` tests), build PASS; Admin: `16/16` files (`164/164` tests), build PASS |
| 12. Phương án kiểm thử PLUS không làm mất BASIC | **READY FOR APPROVAL** | Thiết kế bảng `subscription_entitlement_overrides` có thời hạn, không hủy/không ghi đè BASIC |

---

## 1. Trạng thái BASIC thực tế (Xác minh chỉ đọc trên Production) — **PASS**

- **Bảng `public.user_subscriptions` & RPC `get_my_subscription()`:**
  - `subscription_id`: `9784506c-c05a-4181-910c-bf0c36ad9922`
  - `plan_code` / `effective_plan_code`: **`basic`** (`tier_level = 1`)
  - `subscription_status`: **`active`** (`is_expired = false`, `is_fallback_free = false`, `in_grace_period = false`)
  - `billing_cycle`: `monthly` (1 tháng lịch)
  - `source`: **`payment`** (`last_order_id = af88a5a9-3289-44ca-9d50-89ab7c9a379e`, mã đơn `EDF-20261125-5959BC`)
  - **Ngày bắt đầu (`started_at`):** `2026-11-25 16:51:34.756343+00` (`23:51:34` ngày `25/11/2026` giờ VN)
  - **Ngày hết hạn (`expires_at`):** `2026-12-25 16:51:34.756343+00` (`23:51:34` ngày `25/12/2026` giờ VN)
  - **Hạn mức AI gói BASIC:** `8 lượt / ngày`, `40 lượt / tháng` (`Asia/Ho_Chi_Minh`).
- **Allowlist thử thanh toán (`payment_test_allowlist` & `get_my_checkout_eligibility()`):**
  - `used_orders = 1`, `max_orders = 1`, `remaining_orders = 0`, **`is_allowlisted = false`**. Quyền thanh toán thử đã hết lượt tự động.
  - `PAYMENTS_ENABLED = false` và `subscription_plans.is_purchasable = false` (vẫn khóa bán đại trà cho giáo viên khác).

---

## 2. Kết quả tạo giáo án theo tiết (Live Production Gemini AI) — **PASS**

- **Bản ghi `public.ai_usage`:** `id = 7548313c-1d25-4119-bdfd-a0791491b87f`, `request_id = f80eb841-c567-403d-8770-879c7bbd4ef7`
- **Thời điểm:** `2026-11-26 01:05:59+00` (`08:05:59` giờ VN)
- **Trạng thái:** `usage_status = 'succeeded'`, `units_consumed = 1`
- **Model thực tế:** `gemini-3.5-flash-lite` (qua Edge Function `ai-teaching-assistant` `version 8`)
- **Hiệu năng & chi phí token:** `input_tokens = 1,393`, `output_tokens = 2,366`, `latency_ms = 8,113 ms` (~8.1 giây).
- **Nội dung giáo án sinh ra:** `"Cộng hai số nguyên"` (THCS – Lớp 6 – Toán học – Kết nối tri thức với cuộc sống – 1 tiết 45 phút, khung CV 5512), đầy đủ mục tiêu, thiết bị, 4 hoạt động đúng tổng 45 phút (`5 + 15 + 15 + 10`), câu hỏi củng cố, tiêu chí đánh giá, `postLessonReflection = ""` (không giả lập sau dạy), không bịa số trang SGK.

---

## 3. Kết quả tạo Kế hoạch dạy học theo tuần — **PASS (Backend/UI/Mock) | NOT TESTED (1 request Gemini thật)**

- **Kiểm tra sẵn sàng toàn bộ luồng kỹ thuật (PASS):**
  - **Edge Function Production `ai-teaching-assistant` (`version 8`, `ACTIVE`):** đã bundle đầy đủ `tasks/weeklyLessonTask.ts`, đăng ký `TASK_GENERATE_WEEKLY = 'lesson_plan.generate_weekly'`, gắn `FEATURE_CODE_WEEKLY_LESSON_PLAN = 'lesson_plan.create_weekly'`, `AI_WEEKLY_MAX_OUTPUT_TOKENS = 8192`, model `gemini-3.5-flash-lite`, timeout `45s`, không auto-retry.
  - **Quyền BASIC thực tế trên Production (ROLLBACK check):** `rpc_reserve_ai_quota(user, 'lesson_plan.create_weekly', ...)` trả `allowed: true`, `reason_code: 'RESERVED'`.
  - **UI biểu mẫu & trình chỉnh sửa:** [WeeklyLessonPlanCreatorView.tsx](file:///d:/ToolNhapDiem/eduflow-web/src/components/lesson-plan/WeeklyLessonPlanCreatorView.tsx), [WeeklyLessonPlanEditor.tsx](file:///d:/ToolNhapDiem/eduflow-web/src/components/lesson-plan/WeeklyLessonPlanEditor.tsx), [LessonMaterialLibraryView.tsx](file:///d:/ToolNhapDiem/eduflow-web/src/components/lesson-plan/LessonMaterialLibraryView.tsx) đầy đủ validate đầu vào, thêm/xóa/đổi thứ tự tiết, cảnh báo lệch thời lượng (`evaluateWeeklyPlanTiming`), autosave (`useWeeklyLessonPlanAutosave`), và liên kết **"Soạn giáo án chi tiết cho tiết này"** (`buildPeriodPrefillFromWeeklyPeriod` chỉ đổ dữ liệu sang biểu mẫu, **không tự gọi AI**).
  - **Kiểm thử tự động (Mock + Deno + Export):** `phase03bWeeklyAndExport.test.ts` (10/10 PASS) và `geminiConfig_test.ts` (6/6 PASS).
- **Trạng thái gọi 1 request Gemini thật (NOT TESTED – Chờ xác nhận chủ dự án):**
  - Hiện chưa có bản ghi `lesson_plan_weekly` trong `public.teacher_materials` trên Production.
  - Đúng theo Mục IV (*"Chỉ được thực hiện tối đa 1 request Gemini thật bổ sung sau khi chủ dự án xác nhận"*), không tự ý gọi Gemini. Khi chủ dự án xác nhận, Thầy/Cô có thể nhập đúng bộ dữ liệu kiểm thử **Toán 6 – Kết nối tri thức – 4 tiết × 45 phút = 180 phút** (Tiết 1: *Cộng hai số nguyên cùng dấu*; Tiết 2: *Cộng hai số nguyên khác dấu*; Tiết 3: *Phép trừ hai số nguyên*; Tiết 4: *Luyện tập tổng hợp*) ngay trên `http://localhost:5175`, sau đó tôi sẽ kiểm tra trực tiếp DB, chất lượng sư phạm, trình chỉnh sửa, Kho giáo án và xuất PDF/Word cho kế hoạch tuần thật đó.

---

## 4. Kết quả lưu Supabase (`public.teacher_materials`) — **PASS**

- Xác minh trực tiếp trên Production (không phải chỉ LocalStorage):
  - `id`: `ce4d66c3-59d6-4c98-a7c2-17137d13231c`
  - `owner_user_id`: `28bfc741-c3d1-4067-93e3-db64bd8631e3`
  - `material_type`: `lesson_plan_period`
  - `title`: `Cộng hai số nguyên`
  - `status`: `draft`
  - `content_bytes`: `7,119 bytes`
  - `created_at`: `2026-11-26 01:06:07.67779+00`
  - `updated_at`: `2026-11-26 01:06:42.381086+00`
- RLS `teacher_materials` bảo đảm tách biệt tuyệt đối theo `owner_user_id = auth.uid()` (không lẫn dữ liệu giữa các tài khoản).

---

## 5. Kết quả Autosave & Trình chỉnh sửa — **PASS (Period thật + Unit) | NOT TESTED (Weekly UI trực tiếp)**

- **Giáo án theo tiết (Production thực tế):** `updated_at` (`01:06:42Z`) lớn hơn `created_at` (`01:06:07Z`) 35 giây chứng minh luồng lưu cập nhật từ trình chỉnh sửa lên Supabase đã hoạt động thật mà không gọi lại Gemini (`ai_usage` vẫn chỉ có đúng 1 bản ghi `succeeded`).
- **Kế hoạch tuần (Unit & Integration Mock — PASS):** `phase03bWeeklyAndExport.test.ts` xác nhận đủ thao tác thêm tiết, xóa tiết, đổi thứ tự, sửa thời lượng, cảnh báo lệch tổng thời lượng, khóa lạc quan `updated_at`, autosave, và chuyển dữ liệu từ tiết tuần sang biểu mẫu giáo án tiết không tự gọi AI.
- **Thao tác chỉnh sửa thủ công trực tiếp trên trình duyệt đối với Kế hoạch tuần mới:** `NOT TESTED` (chờ sau khi tạo kế hoạch tuần thật).

---

## 6. Kết quả xuất Word (.docx) & PDF (.pdf) sau Hotfix — **PASS (Giáo án thật + 8 loại tài liệu)**

- **Kiến trúc thống nhất đang hoạt động:**
  - Theme tập trung: [documentExportTheme.ts](file:///d:/ToolNhapDiem/eduflow-web/src/utils/documentExportTheme.ts) (A4 dọc, lề Trái `30mm`, Phải/Trên/Dưới `20mm`, nội dung `13pt`, mục lớn `14pt`, tiêu đề `16pt`, giãn dòng `1.25`, chữ đen dễ in đen trắng).
  - PDF Engine: [unifiedPdfEngine.ts](file:///d:/ToolNhapDiem/eduflow-web/src/utils/unifiedPdfEngine.ts) + [pdfFontLoader.ts](file:///d:/ToolNhapDiem/eduflow-web/src/utils/pdfFontLoader.ts) dùng `pdf-lib` + `@pdf-lib/fontkit` (lazy chunk), nhúng trực tiếp font tĩnh **`Noto Serif`** (`Regular`, `Bold`, `Italic`, `BoldItalic`, giấy phép OFL 1.1) + fallback **`Noto Sans Math`** cho ký hiệu `≠, ≤, ≥, ≈, √, ∈, →, ⇔, ○, □`.
  - Word Engine: [unifiedDocxEngine.ts](file:///d:/ToolNhapDiem/eduflow-web/src/utils/unifiedDocxEngine.ts) dùng `docx` tạo OOXML `.docx` thực thụ (`Times New Roman`, lề đồng bộ 30-20-20-20mm, `<w:tblHeader>`).
- **Kết quả xuất từ chính giáo án thật `"Cộng hai số nguyên"` (không gọi Gemini):**
  - **PDF:** `78,105 bytes`, `6 trang` A4, `/FontFile2 = true`, `/CIDToGIDMap = true`, `NotoSerif = true`, `/BaseFont /Arial = false`. Đã render toàn bộ `6/6` trang PNG và kiểm tra trực quan: chữ tiếng Việt sắc nét, không dính chữ, không ô vuông tofu, không header bảng mồ côi, không tràn lề, không trang trắng.
  - **Word (.docx):** `15,789 bytes`, chữ ký `PK` (OOXML thật), `Times New Roman`, lề trái `w:left="1701"` (`30mm`), `mammoth` trích xuất đủ `6,698` ký tự tiếng Việt chuẩn.
- **Regression 8 loại tài liệu (PDF + DOCX):** Giáo án tiết (gồm bản dài 10 hoạt động đa trang), Kế hoạch tuần (10 tiết đa trang), Thuyết giảng (5 mục đa trang), Hỏi đáp nhanh (bản Học sinh ẩn đáp án & bản Giáo viên), Đề kiểm tra học sinh (không lộ đáp án), Đáp án, Hướng dẫn chấm (Rubric), Ma trận đề 7 cột → **Tất cả PASS** trong `unifiedDocumentExport.test.ts` + các suite Phase 03B–04C.
- **Xuất từ Kế hoạch tuần thật sau khi sinh bằng Gemini:** `NOT TESTED` (chờ sau khi tạo kế hoạch tuần thật).

---

## 7. Kết quả Quota AI — **PASS**

Kiểm tra trực tiếp qua `get_my_ai_usage()` và `public.ai_usage` trên Production:

- **Lượt ngày (`2026-11-26`, `Asia/Ho_Chi_Minh`):** **`1 / 8`** (còn lại **`7`** lượt).
- **Lượt tháng (`2026-11`):** **`1 / 40`** (còn lại **`39`** lượt).
- **Bản ghi `reserved` bị treo (`stale_reserved_count`):** **`0`**.
- **Hoàn lượt khi lỗi:** Lượt lỗi `AI_HTTP_404` trước hotfix (`d2c064e6...`, ngày `25/11/2026`) có `usage_status = 'refunded'`, xác nhận **không bị trừ vào quota tháng**.

---

## 8. Kết quả Phân quyền BASIC & Chặn PLUS — **PASS**

- **Danh sách 10 quyền BASIC trả về từ `get_my_entitlements()`:**
  `analytics.export`, `analytics.import`, `analytics.view`, `classes.manage`, `grading.excel_export`, `grading.quick_entry`, `lesson_plan.create_period`, `lesson_plan.create_weekly`, `lesson_plan.edit`, `lesson_plan.export`.
- **Kiểm tra chặn PLUS phía Backend (`rpc_reserve_ai_quota` trong transaction `ROLLBACK`, không gọi Gemini):**
  - `lesson_plan.create_period` → `allowed: true (RESERVED)`
  - `lesson_plan.create_weekly` → `allowed: true (RESERVED)`
  - `lecture.generate` → **`allowed: false (FEATURE_NOT_IN_PLAN)`**
  - `quick_questions.generate` → **`allowed: false (FEATURE_NOT_IN_PLAN)`**
  - `assessment.generate` → **`allowed: false (FEATURE_NOT_IN_PLAN)`**
- **Kiểm tra API V1 chống vượt entitlement:**
  - `POST https://xjwzlynfkjnzuwuwgvgt.supabase.co/functions/v1/generate-exam` → **HTTP `404`** (không tồn tại trên Production).
  - `POST http://localhost:5175/api/generate-exam` → **HTTP `410 V1_AI_API_DEPRECATED`**.
  - `POST http://localhost:5175/api/regenerate-question` → **HTTP `410 V1_AI_API_DEPRECATED`**.

---

## 9. Kết quả Kiểm tra EduFlow Bank Admin — **PASS**

Kiểm tra qua Admin RPCs trên Production (với tài khoản Admin `f483c47c...` trong `ROLLBACK`) và ứng dụng Admin chạy tại `http://localhost:5174` (HTTP `200`):

- **`admin_get_business_overview()`:**
  - `total_teachers = 22`, `free_teachers = 21`, **`active_basic = 1`**, `active_plus = 0`
  - `paid_orders = 1`, `pending_orders = 0`, `paid_unactivated_orders = 0`, `needs_review_orders = 0`, `activation_failed_orders = 0`
  - **`verified_transaction_vnd = 99000`** (đơn hủy `EDF-20261125-BDD32C` **không** tính vào doanh thu)
- **`admin_get_ai_usage_summary(30)`:**
  - `succeeded_count = 1`, `total_units_succeeded = 1`, `refunded_count = 1`, `failed_count = 0`, `stale_reserved_count = 0`
  - `by_feature = { "lesson_plan.create_period": 1 }`
- **Audit Log (`public.subscription_audit_log`):** có đầy đủ bản ghi `f92a71fb...` (`action = 'assign'`, `actor_type = 'payment_webhook'`, lý do ghi rõ đơn `EDF-20261125-5959BC`).
- **Allowlist thử thanh toán:** đã hết lượt (`remaining_orders = 0`, `is_allowlisted = false`).
- **Kiểm thử & Build ứng dụng Admin:** `16/16` test files (**`164/164` tests PASS**), `npm run build` **PASS** (`1.56s`).

---

## 10. Kiểm tra sẵn sàng 4 tác vụ AI gói PLUS trước Phase PLUS (Mục XII) — **PASS (Static & Mock)**

Xác minh trực tiếp trên source và bản `ai-teaching-assistant` **`version 8`** đang `ACTIVE` trên Production (chưa gọi Gemini thật cho PLUS):

| Task Type | Feature Code | Module trong `version 8` | Kiểm tra sở hữu nguồn | Quota / Idempotency | Model & Max Tokens | Unit/Mock Tests |
|---|---|---|---|---|---|---|
| `lecture.generate` | `lecture.generate` | `tasks/lectureTask.ts` | `verifyAndExtractLectureSource` (`owner_user_id === authUserId`) | `rpc_reserve_ai_quota` + `requestId` UUID | `gemini-3.5-flash-lite` (`6144`) | `phase04aLectureAssistant.test.ts` (**PASS**) |
| `quick_questions.generate` & `quick_questions.regenerate_one` | `quick_questions.generate` | `tasks/quickQuestionsTask.ts` | `verifyAndExtractQuickQuestionSource` (`owner_user_id === authUserId`) | `rpc_reserve_ai_quota` + `input_hash` SHA-256 (`IDEMPOTENCY_CONFLICT`) | `gemini-3.5-flash-lite` (`6144` / `1536`) | `phase04bQuickQuestions.test.ts` (**PASS**) |
| `assessment.generate` | `assessment.generate` | `tasks/assessmentTask.ts` | `verifyAndExtractAssessmentSource` (`owner_user_id === authUserId`) | `rpc_reserve_ai_quota` + `input_hash` SHA-256 + `computedAssessmentUnits` | `gemini-3.5-flash-lite` (`6144`) | `phase04cSmartAssessment.test.ts` (**PASS**) |
| `assessment.regenerate_question` | `assessment.generate` | `tasks/assessmentTask.ts` | Validate payload & question object | `rpc_reserve_ai_quota` + `input_hash` SHA-256 | `gemini-3.5-flash-lite` (`1536`) | `phase04cSmartAssessment.test.ts` (**PASS**) |

---

## 11. Kết quả Unit Tests & Build (Regression — Mục XIII) — **PASS**

| Workspace | Unit Tests (`npm test -- --run`) | Production Build (`npm run build`) | Trạng thái Server cục bộ |
|---|---|---|---|
| `D:\ToolNhapDiem\eduflow-web` | **46/46 files – 494/494 tests PASS** | **PASS** (`3.60s`, `pdf-lib` & `fontkit` lazy chunk, 5 font `.ttf` tại `dist/fonts/noto-serif/`) | `http://localhost:5175` **HTTP 200** (đang chạy sẵn) |
| `D:\ToolNhapDiem\eduflow-bank-admin` | **16/16 files – 164/164 tests PASS** | **PASS** (`1.56s`) | `http://localhost:5174` **HTTP 200** (đang chạy sẵn) |
| Deno Edge Function Tests | **9/9 tests PASS** (`geminiConfig_test.ts` + `payosClient_test.ts`) | `deno check` **PASS** (8/8 files) | Production `ai-teaching-assistant` **`version 8 ACTIVE`** |

---

## 12. Các lỗi / điểm cần lưu ý còn tồn tại

1. **Năm học mặc định trên biểu mẫu Kế hoạch tuần:** Trong [WeeklyLessonPlanCreatorView.tsx](file:///d:/ToolNhapDiem/eduflow-web/src/components/lesson-plan/WeeklyLessonPlanCreatorView.tsx#L85) dòng 85, giá trị mặc định `academicYear` hiện để `'2025-2026'` (giáo viên vẫn sửa được sang `'2026-2027'` ngay trên form, nhưng nên tự tính theo năm hiện tại khi nâng cấp UI sau này).
2. **Dòng `payment_test_allowlist` đã hết lượt:** Bản ghi của tài khoản chủ dự án đã tự vô hiệu (`remaining_orders = 0`, `is_allowlisted = false`), nhưng vẫn nằm trong bảng đến `26/11/2026 23:40` (có thể `DELETE` dọn sạch sau khi chủ dự án duyệt).
3. **Kế hoạch tuần thật bằng Gemini AI chưa chạy:** Đang ở trạng thái `NOT TESTED` theo đúng quy định chờ chủ dự án xác nhận trước khi thực hiện tối đa 1 request Gemini thật bổ sung.
4. **Kiểm tra mở file Word trên Microsoft Word desktop & in giấy A4 thật:** Cần chủ dự án xác nhận trực quan trực tiếp trên máy cá nhân với file `.pdf` và `.docx` vừa xuất.

---

## 13. Phương án kiểm thử PLUS an toàn KHÔNG làm mất BASIC (Mục XI)

### Phân tích rủi ro cơ chế hiện có
Kiểm tra trực tiếp [20261120_03_v2_subscription_rpcs.sql](file:///d:/ToolNhapDiem/eduflow-web/supabase/migrations/20261120_03_v2_subscription_rpcs.sql):
- **`admin_assign_subscription` (dòng 370–376):** **SẼ HỦY gói BASIC hiện tại** (`UPDATE user_subscriptions SET status = 'cancelled', cancelled_at = now()`) → **TUYỆT ĐỐI KHÔNG SỬ DỤNG!**
- **`admin_change_subscription` (dòng 518–525):** **SẼ GHI ĐÈ trực tiếp** `plan_id` và `expires_at` của bản ghi BASIC đã mua → **TUYỆT ĐỐI KHÔNG SỬ DỤNG!**

### Phương án đề xuất: Migration 11 (Additive) – `public.subscription_entitlement_overrides` có thời hạn

Thiết kế một lớp **quyền nâng tạm có thời hạn (time-boxed entitlement override)** nằm ở bảng riêng, **tuyệt đối không chạm vào `public.user_subscriptions` hay `public.payment_orders`**:

1. **Bảng mới `public.subscription_entitlement_overrides`:**
   - Các cột: `id`, `user_id`, `override_plan_id` (FK → `subscription_plans`), `starts_at`, `expires_at` (bắt buộc có hạn, VD 24–72 giờ), `revoked_at` (cho phép thu hồi ngay lập tức), `granted_by` (Admin UUID), `reason` (bắt buộc ≥ 5 ký tự), `ai_daily_limit_cap` (tùy chọn giới hạn trần an toàn khi UAT), `created_at`.
   - Bảo mật RLS: chỉ `service_role` / `public.is_admin()` được thao tác qua RPC; giáo viên chỉ xem bản ghi của chính mình.
2. **Cách hoạt động tại tầng đọc quyền (`get_my_subscription`, `get_my_entitlements`, `get_my_ai_usage`, `rpc_reserve_ai_quota`, `fn_v2_user_has_material_feature`):**
   - Bản ghi BASIC đã thanh toán (`9784506c-c05a-4181-910c-bf0c36ad9922`, `25/11/2026 -> 25/12/2026`) được **GIỮ NGUYÊN 100%** (không đổi `status`, không đổi `plan_id`, không đổi `expires_at`).
   - Khi tài khoản có dòng `override` đang hiệu lực (`revoked_at IS NULL AND starts_at <= now() AND expires_at > now()`) với `tier_level` cao hơn gói nền hiện tại:
     - `effective_plan_code` tạm thời nâng lên `'plus'` (`tier_level = 2`), mở đủ 14 mã quyền (bao gồm Thuyết giảng AI, Hỏi đáp nhanh, Đề kiểm tra Hybrid) cho cả Frontend và Backend (`rpc_reserve_ai_quota`).
     - Các RPC thống kê doanh thu/đơn hàng (`admin_get_business_overview`, `payment_orders`) **hoàn toàn không bị ảnh hưởng**: doanh thu xác minh vẫn đúng `99.000đ`, không tạo đơn giả, không tính nhầm thành gói PLUS trả phí.
   - **Tự động hoàn nguyên về BASIC:** Ngay khi `expires_at` kết thúc hoặc Admin gọi `admin_revoke_temporary_plan_override`, tài khoản **tự động trở về `effective_plan_code = 'basic'` với nguyên vẹn thời hạn gốc `25/12/2026`** mà không mất dù 1 giây thời hạn đã mua.
3. **2 RPC quản trị chuyên biệt (yêu cầu `public.is_admin()` + bắt buộc ghi `subscription_audit_log`):**
   - `public.admin_grant_temporary_plan_override(p_target_user_id, p_plan_code, p_duration_hours, p_reason)`
   - `public.admin_revoke_temporary_plan_override(p_target_user_id, p_reason)`
   - Ghi Audit Log đầy đủ cả lúc cấp và lúc thu hồi (`actor_type = 'admin'`, `metadata.override_type = 'temporary_uat_override'`).
4. **Không reset quota `ai_usage`:** Toàn bộ lịch sử `ai_usage` vẫn ghi nhận trung thực trên Production.

---

## 14. Các hạng mục cần Chủ dự án phê duyệt trước khi thực hiện tiếp

1. **[Nghiệm thu nốt BASIC – Tùy chọn 1 lượt Gemini thật]:** Phê duyệt chạy **đúng 1 request Gemini thật** tạo Kế hoạch dạy học theo tuần (Toán 6 – Kết nối tri thức – 4 tiết × 45 phút = 180 phút) tại `http://localhost:5175`, sau đó kiểm tra DB, trình chỉnh sửa, Kho giáo án và xuất Word/PDF kế hoạch tuần thật.
2. **[Dọn sạch allowlist thanh toán thử]:** Phê duyệt chạy `DELETE FROM public.payment_test_allowlist WHERE user_id = '28bfc741-c3d1-4067-93e3-db64bd8631e3'` (dọn dòng đã hết lượt, không ảnh hưởng Subscription BASIC).
3. **[Chuẩn bị Phase kiểm thử PLUS không mất BASIC]:** Phê duyệt thiết kế & triển khai **Migration 11 (`subscription_entitlement_overrides`)** (kiểm thử PostgreSQL cục bộ bằng PGlite trước → chạy trên Production → cấp override PLUS tạm thời VD 48 giờ cho riêng UUID `28bfc741-c3d1-4067-93e3-db64bd8631e3` với Audit Log đầy đủ, giữ nguyên 100% gói BASIC `25/11/2026 -> 25/12/2026`).
