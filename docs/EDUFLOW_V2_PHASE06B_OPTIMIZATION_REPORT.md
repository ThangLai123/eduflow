# EDUFLOW V2 – PHASE 06B: BÁO CÁO TỐI ƯU HIỆU SUẤT, ĐỘ ỔN ĐỊNH AI, BẢO MẬT, CHI PHÍ & KHẢ NĂNG VẬN HÀNH

**Ngày hoàn thành:** 26/11/2026  
**Workspace Web:** `D:\ToolNhapDiem\eduflow-web` (`http://localhost:5175` – HTTP 200)  
**Workspace Admin:** `D:\ToolNhapDiem\eduflow-bank-admin` (`http://localhost:5174` – HTTP 200)  
**Supabase Production:** `xjwzlynfkjnzuwuwgvgt` (chỉ đọc – KHÔNG thay đổi dữ liệu hay schema Production)  
**Tài liệu đi kèm:**
- [EDUFLOW_V2_OPERATING_COST_MODEL.md](file:///D:/ToolNhapDiem/eduflow-web/docs/EDUFLOW_V2_OPERATING_COST_MODEL.md)
- [EDUFLOW_V2_BACKUP_AND_RECOVERY_GUIDE.md](file:///D:/ToolNhapDiem/eduflow-web/docs/EDUFLOW_V2_BACKUP_AND_RECOVERY_GUIDE.md)
- [20261126_12_v2_phase06b_performance_indexes.sql](file:///D:/ToolNhapDiem/eduflow-web/supabase/migrations/proposed/20261126_12_v2_phase06b_performance_indexes.sql) *(Proposed – CHƯA chạy trên Production)*

---

## I. TÓM TẮT ĐIỀU HÀNH (EXECUTIVE SUMMARY)

Phase 06B đã hoàn thành tối ưu nền tảng kỹ thuật EduFlow V2 mà **không phát triển thêm module mới**, **không thay đổi bảng giá/quota thương mại**, **không gọi Gemini thật**, **không tạo giao dịch thanh toán thật**, **không chỉnh sửa Production DB**, và **bảo toàn nguyên vẹn Compact UI của Phase 06A**:

| Hạng mục | Trước Phase 06B | Sau Phase 06B | Cải thiện / Kết quả |
|---|---:|---:|---|
| **Entry JS (`index-*.js`)** | `4.260,71 kB` (`1.129,11 kB gzip`) | **`160,25 kB`** (**`39,30 kB gzip`**) | **`-96,2%` entry chunk** |
| **Tổng JS tải lần đầu (Initial Boot)** | `4.260,71 kB` (`1.129,11 kB gzip`) | **`~638,26 kB`** (**`~176,27 kB gzip`**) | **`-85,0% raw` / `-84,4% gzip`** |
| **Thư viện nặng (PDF/Word/Excel/Charts/OCR)** | Đóng gói vào bundle khởi tạo | **Tách 100% thành lazy vendor chunks** | Chỉ tải khi giáo viên thực sự bấm sử dụng |
| **Web Unit & Integration Tests** | 50/50 files (509 tests) | **51/51 files (514/514 tests PASS)** | +5 tests mới về Concurrency, Export Benchmark, LocalStorage & Security |
| **Admin Unit Tests** | 17/17 files (167 tests) | **17/17 files (168/168 tests PASS)** | +1 suite kiểm thử System Health & AI Usage Analytics |
| **Backend Deno Check & Tests** | 15/15 PASS | **15/15 PASS (`deno check` = 0)** | 100% PASS |
| **Production DB RLS Coverage** | Chưa tổng kiểm tra CLI (`exit code 1`) | **25/25 bảng `public` bật `rowsecurity = true`** | Xử lý triệt để lệnh CLI với `--read-only` & `--remote` |

---

## II. HIỆN TRẠNG PRODUCTION ĐÃ XÁC MINH (CHỈ ĐỌC – 26/11/2026)

1. **Nguyên nhân các lệnh CLI trước đó trả exit code 1 và cách xử lý:**
   - `npx supabase db query --remote=xjwzlynfkjnzuwuwgvgt "..."` bị Supabase CLI v2 chặn bằng `HostedMutationConsentRequiredError` khi thiếu cờ `--read-only`. Thêm `--read-only` đã truy vấn an toàn, exit code `0`.
   - `npx supabase functions list` cần chỉ định `--remote=xjwzlynfkjnzuwuwgvgt` (hoặc `--project-ref`).
2. **Dữ liệu Production thực tế (không PII, không bí mật):**
   - **Dung lượng Database:** `14 MB`.
   - **Row Level Security:** `25/25` bảng `public` đều có `rowsecurity = true` (`100%`).
   - **Số bản ghi thực tế:** `profiles: 22`, `user_subscriptions: 1` (BASIC còn hạn đến 25/12/2026), `subscription_entitlement_overrides: 1` (PLUS kiểm thử 48h đến 28/11/2026), `payment_orders: 2` (`1 paid/activated/matched 99.000 VND`, `1 cancelled`), `payment_events: 1`, `teacher_materials: 3`, `ai_usage: 5`, `question_bank: 10`, `teacher_classes: 4`, `class_students: 8`.
   - **Edge Functions đang ACTIVE:**
     - `ai-teaching-assistant` (`v9`, `verify_jwt: false` – tự xác thực JWT trong code)
     - `payment-checkout` (`v1`), `payment-status` (`v1`), `payment-webhook` (`v1`)
     - `generate-exam` (V1 cũ): **KHÔNG triển khai trên Production**.
   - **Trạng thái bán hàng & bảng giá:** `is_purchasable = false` trên toàn bộ gói; giá giữ nguyên (`BASIC 99k/199k/899k`, `PLUS 199k/399k/1.899k`); hạn mức AI giữ nguyên (`BASIC 8/40`, `PLUS 25/180`).
   - **Thống kê `public.ai_usage` thực tế (`5` dòng):**
     - `lesson_plan.create_period`: `1` thành công (`1.393` in / `2.366` out, `8.113 ms`, `gemini-3.5-flash-lite`), `1` hoàn quota lịch sử (`AI_HTTP_404` trên `gemini-2.5-flash`).
     - `lesson_plan.create_weekly`: `1` thành công (`767` in / `1.371` out, `4.311 ms`, `gemini-3.5-flash-lite`).
     - `quick_questions.generate`: `1` thành công (`473` in / `980` out, `7.354 ms`, `gemini-3.5-flash-lite`), `1` hoàn quota lịch sử (`AI_INVALID_JSON` trước Hotfix PLUS v9).
     - `stale reserved (>10 phút)`: **`0`**.

---

## III. TỐI ƯU HIỆU SUẤT FRONTEND (TRƯỚC & SAU)

### 1. Các thay đổi kiến trúc đã triển khai (`eduflow-web`)
1. **Lazy Loading toàn bộ các phân hệ nặng kèm bảo toàn bản nháp (`src/App.tsx`):**
   - Chuyển `OverviewDashboard`, `ClassAndGradingUnifiedView`, `AnalyticsView`, `ExamGradingView`, `LessonPlanCreatorView`, `LectureAssistantView`, `QuickQuestionsView`, `TeacherFeedbackView`, `SettingsView`, `ProfileModal`, `CompleteProfileModal` sang `React.lazy` + `Suspense`.
   - Quản lý trạng thái `mountedGroups`: phân hệ chưa truy cập **không tải 1 byte nào** (giáo viên FREE không phải tải các phân hệ PLUS), nhưng **sau khi mở sẽ giữ mounted** để chuyển tab không mất bản nháp đang soạn, và tự reset sạch khi đăng xuất / đổi tài khoản.
2. **Tách hoàn toàn thư viện nặng khỏi bundle khởi tạo:**
   - [unifiedDocxEngine.ts](file:///D:/ToolNhapDiem/eduflow-web/src/utils/unifiedDocxEngine.ts): chuyển `docx` sang `await import('docx')` theo nhu cầu khi bấm Xuất Word (tương đồng với `unifiedPdfEngine.ts` đã lazy-load `pdf-lib` & `@pdf-lib/fontkit`).
   - [pdfParser.ts](file:///D:/ToolNhapDiem/eduflow-web/src/utils/pdfParser.ts): chuyển `pdfjs-dist` và `tesseract.js` sang dynamic `import()`.
   - [ImageGradingPanel.tsx](file:///D:/ToolNhapDiem/eduflow-web/src/components/ImageGradingPanel.tsx): chuyển `tesseract.js` sang dynamic `import()` bên trong `getOrCreateWorker`.
   - [vite.config.ts](file:///D:/ToolNhapDiem/eduflow-web/vite.config.ts): cấu hình `manualChunks` tách gọn các nhóm thư viện cache dài hạn (`vendor-react`, `vendor-supabase`, `vendor-icons`, `vendor-charts`, `vendor-excel`, `vendor-docx`, `vendor-pdf-export`, `vendor-pdf-reader`, `vendor-ocr`), loại bỏ hoàn toàn cảnh báo `[INEFFECTIVE_DYNAMIC_IMPORT]`.
3. **Tối ưu React rendering & giảm truy vấn Supabase trùng lặp:**
   - [AuthContext.tsx](file:///D:/ToolNhapDiem/eduflow-web/src/context/AuthContext.tsx): memoize `AuthContext.Provider` value bằng `useMemo`, dedup `fetchProfile` bằng `inFlightProfileUserIdRef` (chặn gọi trùng khi `getSession` + `onAuthStateChange` cùng kích hoạt), chỉ `select` đúng 8 cột cần thiết thay vì `select('*')`, và dọn in-memory backup cache khi `signOut()`.
   - [SubscriptionContext.tsx](file:///D:/ToolNhapDiem/eduflow-web/src/context/SubscriptionContext.tsx): memoize `SubscriptionContext.Provider` value bằng `useMemo` để ngăn re-render dây chuyền toàn bộ cây consumer `useEntitlements()`.

### 2. Bảng đối chiếu dung lượng Production Bundle (Đo trực tiếp từ `npm run build`)

| Chunk / Nhóm tệp | Trước Phase 06B | Sau Phase 06B (Raw) | Sau Phase 06B (Gzip) | Thời điểm tải |
|---|---:|---:|---:|---|
| `index-*.js` (Entry chính) | **`4.260,71 kB`** (`1.129,11 kB gzip`) | **`160,25 kB`** | **`39,30 kB`** | Tải ban đầu |
| `vendor-react` | Nằm chung trong `index.js` | `207,13 kB` | `64,96 kB` | Tải ban đầu |
| `vendor-supabase` | Nằm chung trong `index.js` | `214,39 kB` | `55,16 kB` | Tải ban đầu |
| `vendor-icons` | Nằm chung trong `index.js` | `33,86 kB` | `10,75 kB` | Tải ban đầu |
| `AuthContext` + `OverviewDashboard` | Nằm chung trong `index.js` | `22,63 kB` | `6,05 kB` | Tải ban đầu |
| **TỔNG INITIAL BOOT JS** | **`4.260,71 kB`** | **`638,26 kB`** (**`-85,0%`**) | **`176,27 kB`** (**`-84,4%`**) | **Mở trang lần đầu** |
| `vendor-pdf-export` (`pdf-lib` + `fontkit`) | Một phần lazy / một phần inline | `1.140,20 kB` | `507,69 kB` | Chỉ khi bấm Xuất PDF |
| `vendor-excel` (`exceljs`) | Nằm chung trong `index.js` | `929,40 kB` | `256,38 kB` | Chỉ khi vào Nhập điểm / Phân tích |
| `vendor-docx` (`docx`) | Nằm chung trong `index.js` | `556,00 kB` | `169,25 kB` | Chỉ khi bấm Xuất Word |
| `vendor-pdf-reader` (`pdfjs-dist`) | Nằm chung trong `index.js` | `489,15 kB` | `149,17 kB` | Chỉ khi tải file PDF lên |
| `vendor-charts` (`recharts`) | Nằm chung trong `index.js` | `367,97 kB` | `106,77 kB` | Chỉ khi mở tab Phân tích |
| `vendor-ocr` (`tesseract.js`) | Nằm chung trong `index.js` | `17,24 kB` | `7,29 kB` | Chỉ khi bấm Quét OCR |
| Các phân hệ V2 (`LessonPlan`, `Lecture`, `QuickQuestions`) | Nằm chung trong `index.js` | `161,6 + 114,2 + 65,4 kB` | `30,5 + 22,6 + 14,6 kB` | Chỉ khi mở đúng tab |

---

## IV. ĐỘ ỔN ĐỊNH AI, LOCALSTORAGE & BẢO MẬT V1/V2

1. **Bounded LocalStorage Draft Backup ([localBackupStorage.ts](file:///D:/ToolNhapDiem/eduflow-web/src/utils/localBackupStorage.ts)):**
   - Tích hợp đồng bộ vào `lessonPlanService.ts`, `weeklyLessonPlanService.ts`, `lectureService.ts`, `quickQuestionsService.ts`.
   - Giới hạn tối đa **12 bản sao lưu cục bộ gần nhất / user / loại tài liệu**, chống tràn `QuotaExceededError`, chống ghi trùng lặp khi nội dung không đổi (giảm JSON serialize thừa trong autosave), tự dọn JSON hỏng, không bao giờ xóa bản nháp mới hơn của người dùng đang soạn, và cách ly tuyệt đối theo `userId`.
2. **Chuẩn hóa UX lỗi AI ([aiErrorUx.ts](file:///D:/ToolNhapDiem/eduflow-web/src/utils/aiErrorUx.ts)):**
   - Lọc sạch mọi raw JSON, stack trace, URL nội bộ Google API, tên bảng PostgreSQL (`ai_usage`, `teacher_materials`, `service_role`, ...).
   - Chuẩn hóa lỗi mạng (`Failed to fetch` -> thông báo tiếng Việt rõ ràng), không bao giờ tự khẳng định hoàn quota nếu backend chưa xác nhận, và tuyệt đối không khẳng định Google hoàn chi phí.
3. **Rà soát đồng bộ 6 luồng AI (`ai-teaching-assistant` v9):**
   - `lesson_plan.generate_period` & `lesson_plan.generate_weekly`: có validator + timeout + idempotency + hoàn quota tự động khi lỗi; đã UAT thành công trên Production.
   - `quick_questions.generate` & `quick_questions.regenerate_one`: đã nâng cấp Structured Output `responseSchema` (v9) + NFC/alias normalization; `generate` đã UAT thành công trên Production (5 câu hỗn hợp).
   - `lecture.generate` & `assessment.generate` (Hybrid): đã xác minh code validator, timeout, quota, idempotency và Deno unit tests PASS (`15/15`), **nhưng chưa chạy lượt Gemini thật trên Production** (ghi rõ tại Mục VIII).
4. **Rà soát API V1 chống vượt gói Subscription:**
   - Grep toàn bộ codebase xác nhận **0 component UI** gọi `/api/generate-exam`, `/api/regenerate-question` hay `callGeminiToGenerateExam`.
   - [viteApiPlugin.ts](file:///D:/ToolNhapDiem/eduflow-web/src/server/viteApiPlugin.ts) trả HTTP `410 V1_AI_API_DEPRECATED`.
   - [examClientService.ts](file:///D:/ToolNhapDiem/eduflow-web/src/services/examClientService.ts) đã được khóa cứng, ném lỗi `V1_AI_API_DEPRECATED` ngay từ client để triệt tiêu mọi lời gọi kế thừa.
   - [supabase/functions/generate-exam/index.ts](file:///D:/ToolNhapDiem/eduflow-web/supabase/functions/generate-exam/index.ts) (không deploy trên Production): đã thay model cũ `gemini-2.5-flash` bằng biến môi trường `GEMINI_MODEL || 'gemini-3.5-flash-lite'` để tránh lỗi 404 nếu sau này kiểm thử cục bộ.

---

## V. NÂNG CẤP EDUFLOW BANK ADMIN (COMPACT UI)

1. **Service ([adminCommerceService.ts](file:///D:/ToolNhapDiem/eduflow-bank-admin/src/services/adminCommerceService.ts)):**
   - Bổ sung `fetchAiUsageAnalytics({ preset: 'today' | '7d' | '30d' | 'custom', startDate, endDate })`: đọc trực tiếp `public.ai_usage` qua RLS `is_admin()`, tính tổng lượt, thành công/thất bại/hoàn quota/treo >10 phút, input/output tokens, avg/max latency, phân bổ theo chức năng & gói, lỗi gần đây, và `estimateGeminiCostFromTokens` kèm cảnh báo rõ *"Chi phí ước tính tham khảo, không phải hóa đơn Google"*.
   - Bổ sung `fetchSystemHealthSnapshot()`: đo RTT kết nối Supabase chỉ đọc, thống kê rủi ro đơn hàng (`pendingActivationOrders`, `needsReviewOrders`, `paidUnactivatedOrders`), lỗi webhook 30 ngày, trạng thái 4 Edge Functions ghi nhận từ DB, và thời điểm kiểm tra. **Tuyệt đối không gửi request tới Gemini hay payOS.**
2. **Giao diện Compact UI ([AdminBusinessManagementView.tsx](file:///D:/ToolNhapDiem/eduflow-bank-admin/src/components/views/AdminBusinessManagementView.tsx)):**
   - Bổ sung sub-tab **`Tình trạng hệ thống`** gọn nhẹ, mật độ cao, không chứa dữ liệu giả.
   - Nâng cấp sub-tab **`Hạn mức AI`** với bộ lọc **Hôm nay / 7 ngày / 30 ngày / Tùy chọn**, bảng phân bổ theo tác vụ & theo gói, và thông báo miễn trừ chi phí ước tính.

---

## VI. DATABASE INDEX AUDIT & PROPOSED MIGRATION 12

- Toàn bộ `pg_indexes` trên 25 bảng Production đã được rà soát chỉ đọc.
- Soạn sẵn file [20261126_12_v2_phase06b_performance_indexes.sql](file:///D:/ToolNhapDiem/eduflow-web/supabase/migrations/proposed/20261126_12_v2_phase06b_performance_indexes.sql) (**CHƯA ÁP DỤNG PRODUCTION**), gồm đúng **5 index chưa tồn tại** kèm Preflight Check, Verification Query và Rollback Script (`DROP INDEX IF EXISTS`):
  1. `idx_ai_usage_status_created` trên `ai_usage (usage_status, created_at DESC)` — tìm reservation treo & nhật ký lỗi.
  2. `idx_ai_usage_feature_created` trên `ai_usage (feature_code, created_at DESC)` — thống kê AI theo tác vụ & khoảng ngày.
  3. `idx_eduflow_qb_teacher_subject_grade` trên `question_bank (teacher_id, subject, grade, created_at DESC) WHERE teacher_id IS NOT NULL` — loại bỏ full table scan khi truy vấn kho câu hỏi cá nhân.
  4. `idx_teacher_materials_owner_type_status_updated` trên `teacher_materials (owner_user_id, material_type, status, updated_at DESC)` — tăng tốc lọc Kho học liệu.
  5. `idx_sub_entitlement_overrides_active_expires` trên `subscription_entitlement_overrides (expires_at DESC) WHERE revoked_at IS NULL`.

---

## VII. KẾT QUẢ BENCHMARK CỤC BỘ & KIỂM THỬ TỔNG THỂ

### 1. Kết quả chạy kiểm thử tự động & Build (26/11/2026)

| Hạng mục | Lệnh chạy | Kết quả thực tế |
|---|---|---|
| **Web Unit + Integration + Security + Benchmark** | `npm test -- --run` (`eduflow-web`) | **PASS – 51/51 files, 514/514 tests** |
| **Web Production Build (`tsc -b && vite build`)** | `npm run build` (`eduflow-web`) | **PASS (`4,57s`, exit code 0)** |
| **Admin Unit + Security Tests** | `npm test -- --run` (`eduflow-bank-admin`) | **PASS – 17/17 files, 168/168 tests** |
| **Admin Production Build (`tsc -b && vite build`)** | `npm run build` (`eduflow-bank-admin`) | **PASS (`3,69s`, exit code 0)** |
| **Backend Deno Type-check** | `deno check ai-teaching-assistant & generate-exam` | **PASS (exit code 0)** |
| **Backend Deno Tests (PayOS + Gemini + Validators)** | `deno test --allow-env --allow-read supabase/functions/` | **PASS – 15/15 tests (`311ms`)** |
| **Responsive Layout & Compact UI Unit Regressions** | `responsiveLayout.test.ts` (10) + `phase06aCompactUi.test.ts` (5) | **PASS – 15/15 tests** |
| **Local Servers Health** | `http://localhost:5175` & `http://localhost:5174` | **HTTP 200 (không tiến trình Vite trùng lặp)** |

### 2. Benchmark Cục bộ (Local Mock Concurrency & Real Word/PDF Export)
*(Lưu ý trung thực: Thử nghiệm concurrency chạy hoàn toàn trên môi trường Node/Vitest cục bộ với mock state, KHÔNG tạo tải lên Supabase Production hay Gemini API — kết quả đo độ ổn định logic cách ly & throughput nội bộ, KHÔNG thay thế load test hạ tầng thực tế.)*

- **Local Concurrency Simulation (`0` lỗi, `0` rò rỉ chéo người dùng):**
  - **10 người dùng đồng thời:** `total = 0,29 ms` | `p50 = 0,07 ms` | `p95 = 0,13 ms` | `max = 0,13 ms`
  - **50 người dùng đồng thời:** `total = 0,20 ms` | `p50 = 0,09 ms` | `p95 = 0,10 ms` | `max = 0,10 ms`
  - **100 người dùng đồng thời:** `total = 0,41 ms` | `p50 = 0,20 ms` | `p95 = 0,22 ms` | `max = 0,22 ms`
- **Real Word (.docx) & PDF (.pdf) Generation Benchmark (nhị phân thật, font Noto Serif + fontkit):**
  - Giáo án tiết `.docx` (lazy-loaded `docx`): **`129,0 ms`** — `13.876 bytes` (`13,6 kB`)
  - Giáo án tiết `.pdf` (3 trang, Noto Serif Unicode): **`1.124,5 ms`** — `61.966 bytes` (`60,5 kB`)
  - Bài kiểm tra học sinh `.docx`: **`28,5 ms`** — `11.843 bytes` (`11,6 kB`)
  - Bài kiểm tra học sinh `.pdf` (1 trang): **`472,4 ms`** — `42.891 bytes` (`41,9 kB`)

---

## VIII. DANH MỤC CHƯA KIỂM THỬ THỰC TẾ (NOT TESTED / BLOCKED) – TRUNG THỰC 100%

| Hạng mục | Trạng thái | Ghi chú rõ ràng |
|---|---|---|
| **Responsive Audit 9 viewport trên Chrome sống (sau build Phase 06B)** | **BLOCKED (chưa chạy lại trên bản 06B)** | `chrome_devtools` MCP không kết nối được vì Chrome trên máy chưa bật `chrome://inspect/#remote-debugging` (`DevToolsActivePort` không tồn tại) và máy không cài gói `playwright`. *(Bản Phase 06A trước đó đã chụp kiểm tra bằng Chrome thật ở 5 viewport Web + 1 viewport Admin và `responsiveLayout.test.ts` + `phase06aCompactUi.test.ts` PASS 15/15).* |
| **Trợ lý thuyết giảng AI (`lecture.generate`) trên Production Gemini thật** | **NOT TESTED (chỉ PASS mock/unit)** | Chưa chạy lượt Gemini thật (Phase 06B cấm gọi Gemini thật). |
| **Bài kiểm tra Hybrid AI (`assessment.generate`) trên Production Gemini thật** | **NOT TESTED (chỉ PASS mock/unit)** | Chưa chạy lượt Gemini thật. |
| **Đổi 1 câu hỏi (`quick_questions.regenerate_one`) trên Production Gemini thật** | **NOT TESTED (chỉ PASS mock/unit)** | Chưa chạy lượt Gemini thật. |
| **Vòng đời Subscription nâng cao trên Production** (gia hạn cộng dồn, hết hạn rơi về FREE, thu hồi override sớm, nâng/hạ gói BASIC↔PLUS, hoàn tiền) | **NOT TESTED trên Production** | Chỉ mới xác minh qua Migration SQL & unit tests (`phase05cSubscriptionLifecycle.test.ts`). |
| **payOS Return URL / Webhook trên tên miền Vercel Production (`eduflow-sepia-two.vercel.app` hoặc domain chính thức)** | **NOT TESTED** | Trước đó chỉ xác minh payOS thanh toán thật qua môi trường local/webhook. |
| **Diễn tập Restore Database thực tế từ file backup** | **NOT TESTED** | Chưa tạo file `supabase db dump` cục bộ và chưa chạy thử restore lên staging. |

---

## IX. RELEASE BLOCKERS PHẢI XỬ LÝ TRƯỚC KHI MỞ BÁN THƯƠNG MẠI

1. **Chưa hoàn tất UAT Gemini thật cho 3 tác vụ PLUS còn lại:** Thuyết giảng AI (`lecture.generate`), Bài kiểm tra Hybrid AI (`assessment.generate`), và Đổi 1 câu hỏi (`regenerate_one`).
2. **Chưa nâng cấp hạ tầng sang gói thương mại:** Cần **Supabase Pro (`$25/th`)** (có Daily Backup) và **Vercel Pro (`$20/th`)** (Vercel Hobby cấm mục đích thương mại).
3. **Chưa có bản sao lưu sạch đã kiểm tra toàn vẹn + diễn tập restore** (chi tiết tại `docs/EDUFLOW_V2_BACKUP_AND_RECOVERY_GUIDE.md`).
4. **Chưa áp dụng Proposed Migration 12 (`5` performance indexes)** và chưa kiểm thử vòng đời gia hạn/hết hạn/nâng cấp/hoàn tiền thực tế.
5. **Chưa kiểm tra trực quan 9 viewport trên trình duyệt thật sau tối ưu Phase 06B** (đặc biệt màn hình Admin `Tình trạng hệ thống` & `Hạn mức AI` mới).
6. **Chưa cấu hình domain chính thức + `APP_BASE_URL` / payOS Return URLs / CORS** cho môi trường Production trước khi bật `PAYMENTS_ENABLED=true` và `is_purchasable=true`.

---

## X. CÁC ĐỀ XUẤT CẦN CHỦ DỰ ÁN PHÊ DUYỆT (CHƯA THỰC THI)

1. **Phê duyệt áp dụng Migration 12 (`20261126_12_v2_phase06b_performance_indexes.sql`)** lên Production sau khi chạy backup DB.
2. **Phê duyệt nâng cấp hạ tầng** lên Supabase Pro (`$25/tháng`) + Vercel Pro (`$20/tháng`) trước khi mở bán.
3. **Phê duyệt phương án hạn mức AI thương mại** (Phương án A: giữ nguyên `BASIC 8/40`, `PLUS 25/180` — khuyến nghị cho giai đoạn đầu; xem chi tiết tại `docs/EDUFLOW_V2_OPERATING_COST_MODEL.md`).
4. **Phê duyệt chạy 3 lượt UAT Gemini thật cuối cùng** (Thuyết giảng, Đề Hybrid, Đổi 1 câu) trong thời gian quyền PLUS tạm thời còn hiệu lực (`đến 10:52:57 ngày 28/11/2026`).

---

## XI. CHECKLIST CHO PHASE 06C & PHASE 06D

### Phase 06C – Tiền phát hành, Diễn tập Vận hành & UAT Cuối (Pre-Launch Readiness)
- [ ] Tạo bản sao lưu Production đầu tiên (`supabase db dump` schema + data + SHA-256) ngoài Git và diễn tập khôi phục trên project staging.
- [ ] Áp dụng Migration 12 (5 performance indexes) lên Production sau khi backup và chạy verification query.
- [ ] Hoàn tất UAT thực tế 3 tác vụ PLUS còn lại (`lecture.generate`, `assessment.generate`, `quick_questions.regenerate_one`) trước khi quyền PLUS tạm thời hết hạn; xác minh token, latency, autosave và xuất Word/PDF.
- [ ] Bật Chrome Remote Debugging và chạy kiểm tra trực quan 9 viewport + zero console error trên cả EduFlow Web (`5175`) và EduFlow Bank Admin (`5174`, gồm 2 tab mới `Tình trạng hệ thống` & `Hạn mức AI`).
- [ ] Kiểm thử hoàn chỉnh vòng đời Subscription (hết hạn override quay về BASIC đúng hạn `25/12/2026`, gia hạn, hết hạn rơi về FREE không mất học liệu).
- [ ] Chuẩn hóa trang pháp lý thương mại: Điều khoản sử dụng, Chính sách bảo mật, Chính sách thanh toán & hoàn tiền, thông tin liên hệ hỗ trợ giáo viên.

### Phase 06D – Triển khai Production & Mở bán Có kiểm soát (Soft Launch → Public Launch)
- [ ] Nâng cấp **Supabase Pro** (bật Daily Backups) và **Vercel Pro**; gắn tên miền chính thức (HTTPS).
- [ ] Đẩy mã nguồn Web lên GitHub, deploy lên Vercel Production (`eduflow-web` ONLY — **tuyệt đối không deploy `eduflow-bank-admin` công khai**).
- [ ] Cập nhật `APP_BASE_URL`, danh sách `CORS` origin và payOS Webhook/Return URL trỏ đúng domain Production.
- [ ] Thực hiện 1 giao dịch smoke test thật end-to-end trên domain Production (đăng ký → thanh toán VietQR → webhook kích hoạt → kiểm tra Admin `Tình trạng hệ thống` & `Đơn hàng`).
- [ ] Mở bán giai đoạn Soft Launch (50–100 giáo viên đầu tiên), theo dõi hàng ngày trên Admin: tỷ lệ lỗi AI, chi phí token thực tế, reservation treo, đơn `paid_unactivated` và phản hồi giáo viên.
- [ ] Đạt ngưỡng ổn định 14 ngày không sự cố nghiêm trọng → mở bán rộng rãi và kích hoạt PITR 7 ngày khi tiệm cận 500–1.000 giáo viên.

---

## XII. DANH SÁCH TỆP ĐÃ CHỈNH SỬA / TẠO MỚI TRONG PHASE 06B

### EduFlow Web (`D:\ToolNhapDiem\eduflow-web`)
- `vite.config.ts` – Thêm `manualChunks` tách gọn các thư viện vendor nặng.
- `src/App.tsx` – Lazy loading 10 phân hệ & modal với `mountedGroups` giữ bản nháp khi chuyển tab và reset khi đổi tài khoản.
- `src/utils/unifiedDocxEngine.ts` – Lazy-load `docx` qua dynamic import khi xuất Word.
- `src/utils/pdfParser.ts` – Lazy-load `pdfjs-dist` và `tesseract.js` qua dynamic import.
- `src/components/ImageGradingPanel.tsx` – Lazy-load `tesseract.js` khi khởi tạo OCR worker.
- `src/context/AuthContext.tsx` – Memoize context value, dedup `fetchProfile`, select cột tối giản, xóa in-memory cache khi đăng xuất.
- `src/context/SubscriptionContext.tsx` – Memoize context value giảm re-render.
- `src/utils/localBackupStorage.ts` *(Mới)* – Bộ lưu sao lưu LocalStorage có giới hạn (12 bản/user/scope), chống ghi trùng lặp, cách ly `userId`.
- `src/utils/aiErrorUx.ts` *(Mới)* – Chuẩn hóa thông báo lỗi AI sạch, chống rò JSON/stack/tên bảng.
- `src/services/lessonPlanService.ts`, `weeklyLessonPlanService.ts`, `lectureService.ts`, `quickQuestionsService.ts` – Tích hợp bounded LocalStorage backup & AI error UX sanitizer.
- `src/services/examClientService.ts` – Khóa cứng endpoint V1 cũ (`V1_AI_API_DEPRECATED`).
- `supabase/functions/generate-exam/index.ts` – Cập nhật model dự phòng `GEMINI_MODEL || 'gemini-3.5-flash-lite'` (không deploy Production).
- `supabase/migrations/proposed/20261126_12_v2_phase06b_performance_indexes.sql` *(Mới – Proposed)* – 5 index tối ưu kèm Preflight, Verify và Rollback.
- `src/utils/__tests__/phase06bPerformanceAndSecurity.test.ts` *(Mới)* – Suite benchmark local concurrency 10/50/100, xuất Word/PDF thật, LocalStorage & security.
- `docs/EDUFLOW_V2_PHASE06B_OPTIMIZATION_REPORT.md` *(Mới)*
- `docs/EDUFLOW_V2_OPERATING_COST_MODEL.md` *(Mới)*
- `docs/EDUFLOW_V2_BACKUP_AND_RECOVERY_GUIDE.md` *(Mới)*

### EduFlow Bank Admin (`D:\ToolNhapDiem\eduflow-bank-admin`)
- `src/services/adminCommerceService.ts` – Thêm `fetchAiUsageAnalytics`, `fetchSystemHealthSnapshot`, `estimateGeminiCostFromTokens`.
- `src/components/views/AdminBusinessManagementView.tsx` – Thêm tab Compact UI `Tình trạng hệ thống` & nâng cấp tab `Hạn mức AI` (Hôm nay / 7 ngày / 30 ngày / Tùy chọn).
- `src/services/__tests__/adminCommerceService.test.ts` – Bổ sung unit test cho `fetchAiUsageAnalytics`, `fetchSystemHealthSnapshot`, `estimateGeminiCostFromTokens`.
