# EduFlow V2 – Loại bỏ dữ liệu mô phỏng (15/12/2026)

Phạm vi: Website giáo viên (`eduflow-web`) và EduFlow Admin (`eduflow-bank-admin`). Không thay đổi Database, không xóa dữ liệu Production.

## 1. Nguồn dữ liệu mẫu đã phát hiện

| # | Nơi | Dữ liệu mẫu | Hiển thị khi |
|---|---|---|---|
| 1 | `src/App.tsx` (state `gradingRows`) | 5 học sinh + điểm cứng (Nguyễn Văn An 8.5, Trần Minh Anh 10, Lê Văn Bình 0, Phạm Minh Khoa 7.5, Hoàng Thu Thảo 9.0) | Luôn luôn, khi mở Nhập điểm nhanh |
| 2 | `classStorageService.ts` `DEFAULT_SAMPLE_CLASSES` | 3 lớp "(Demo)" 6A1/9A/12A1, 17 học sinh, điểm, bài kiểm tra | Tổng quan (luôn), Nhập điểm nhanh khi lỗi tải lớp; tự ghi vào localStorage |
| 3 | `classStorageService.ts`, `ClassManagementView.tsx` | Ngày sinh giả `01/01/2014` khi thêm/nhập học sinh không có ngày sinh | Ghi thật vào Supabase |
| 4 | `GradingView.tsx` | Lưu điểm: ô không phải số bị lưu thành **0**; môn mặc định "Toán học" | Khi bấm Lưu dữ liệu |
| 5 | `examPracticeService.ts` `DEFAULT_CURATED_EXAMS` | 11 "đề mẫu" ghi nguồn Sở GD&ĐT/trường thật, gắn cờ có đáp án/barem nhưng không có | Tab "Đề mẫu tham khảo", số "Kho đề" ở Tổng quan |
| 6 | `questionBankService.ts` `DEFAULT_VERIFIED_QUESTIONS` | 12 câu Toán 6 "đã duyệt" chèn khi Supabase lỗi, rỗng hoặc chậm >1,5 giây | Số câu ngân hàng; `ExamGradingView` hiện "12+" khi 0 |
| 7 | `AuthContext.tsx` `signInAsDemo` | Tài khoản giả `demo-teacher-001` lưu localStorage | Phiên cũ còn sót có thể tự khôi phục |
| 8 | `scaffolds/SettingsView.tsx` | Tên trường giả, 2 lựa chọn không có tác dụng, huy hiệu "Đã kích hoạt" giả, báo lưu thành công kể cả khi lỗi | Cài đặt |
| 9 | `aiLessonPlanExamService.ts`, `AILessonPlanWorkflowView.tsx` | Mục tiêu/YCCĐ/kỹ năng/phạm vi soạn sẵn khi không đọc được; môn "Toán học", lớp "6" mặc định; "Độ khớp" ép 60–98%, câu tự chọn gán 90%; nhãn "AI" cho thuật toán so khớp từ khóa | Tạo đề theo giáo án |
| 10 | `PricingView.tsx` | Giá BASIC/PLUS viết cứng khi chưa đọc được giá từ Database | Bảng giá khi lỗi/rỗng |
| 11 | `QuickQuestionsEditor.tsx` | Câu hỏi thêm tay điền sẵn "Phương án A…", "Đáp án ngắn", "Ý chính 1/2" | Thêm câu hỏi |
| 12 | Nhiều nơi | Năm học `2025-2026`, học kỳ "Học kỳ I" viết cứng | Mặc định |
| 13 | `scaffolds/{ClassesStudents,LessonPlans,PaperGrading}View.tsx`, `HomeView.tsx` | Màn hình dữ liệu cứng | Không còn được import (mã chết) |
| 14 | `types/paymentOrder.ts` `DisabledPreviewPaymentAdapter` | Adapter thanh toán giả (`isMock`) | Chỉ test dùng |
| Admin 1 | `AdminSettingsView` | Lỗi tải → giữ giá trị mặc định, "Lưu cấu hình" có thể ghi đè 8 khóa `system_settings` | Lỗi mạng |
| Admin 2 | `AdminGrowthView` | Giới hạn dùng thử 3/1/{} không bao giờ được đọc; Lưu ghi đè giá trị thật | Luôn luôn |
| Admin 3 | `AdminTrialAntiAbuseView` | Lỗi tải → form mặc định vẫn cho Lưu | Lỗi mạng |
| Admin 4 | `AdminOverviewView`, `AdminRevenueView` | Lỗi RPC → KPI hiện 0 / 0 ₫ như số thật | Lỗi mạng |
| Admin 5 | `AdminTrialSubscriptionView`, `AdminTrialAntiAbuseView` | Lý do kiểm toán điền sẵn câu mẫu | Luôn luôn |
| Admin 6 | `AdminAuthContext`, `AdminTopbar`, `AdminSettingsView` | Tên admin cứng; nhãn "Trực tuyến" chỉ dựa vào biến môi trường | Luôn luôn |

Đã kiểm tra, **không** có dữ liệu giả: Nhập bằng giọng nói (Web Speech API thật, lỗi chỉ báo lỗi), OCR (Tesseract thật, lỗi chỉ báo lỗi, đánh dấu ô cần kiểm tra), Xuất Excel, Thông báo (đã thay bằng dữ liệu thật ở đợt trước), gói/quota/subscription (lấy từ RPC), `Math.random` chỉ dùng tạo ID/xáo trộn. Trang giới thiệu công khai không có số liệu thống kê giả.

## 2. Đã sửa

**Nhập điểm nhanh**
- Mở lần đầu: 1 dòng trống, Tổng số học sinh = 0, môn trống, nguồn "Nhập trực tiếp" (`src/utils/quickGradingRows.ts`).
- Tổng số học sinh đếm dòng có tên; thêm "Đã nhập điểm" trên máy tính.
- Xuất Excel bị khóa khi chưa có học sinh; không xuất dòng trống; ô trống giữ trống (không thành 0).
- Lưu vào lớp: ô trống bỏ qua; điểm không hợp lệ (ngoài 0–10, chữ) **dừng và báo tên học sinh**, không đổi thành 0.
- Danh sách lớp: trạng thái Đang tải / Lỗi + Thử lại / Chưa có lớp học; không còn dùng lớp mẫu.
- Chọn lớp chưa có học sinh: bảng về 1 dòng trống, không thêm học sinh mẫu.
- "Xóa toàn bộ" tạo lại 1 dòng trống; thông báo ngắn hơn.

**Toàn Website**
- Xóa `DEFAULT_SAMPLE_CLASSES`; tự loại 3 lớp "(Demo)" cũ còn trong localStorage (chỉ đúng id + tên "(Demo)").
- `fetchTeacherClasses` báo lỗi (`ClassLoadError`) thay vì trả cache cũ/rỗng; Quản lý lớp, Phân tích có thông báo lỗi + Thử lại; Tổng quan chỉ dùng lớp thật.
- Bỏ ngày sinh giả `01/01/2014`.
- Xóa 11 đề mẫu và tab "Đề mẫu tham khảo"; số "Kho đề" ở Tổng quan = đề phát hành trên Supabase + đề giáo viên lưu ("—" khi lỗi); lọc năm học lấy từ dữ liệu. Thông báo tải đề nói rõ chỉ lưu trên thiết bị.
- Ngân hàng câu hỏi: không còn câu mẫu; lỗi → `QuestionBankLoadError`; rỗng → rỗng; bỏ "12+". 12 câu mẫu chuyển sang fixture test.
- Xóa đăng nhập demo, khôi phục phiên demo, các kiểm tra `demo-teacher-001`.
- Cài đặt: kiểm tra kết quả lưu, bỏ tên trường giả, bỏ 2 lựa chọn không hoạt động và huy hiệu giả.
- Tạo đề theo giáo án: không tự soạn mục tiêu/YCCĐ/kỹ năng/phạm vi; không đoán môn/lớp (bắt giáo viên chọn); "Khớp từ khóa" tính thật 0–100%, câu tự chọn ghi "Tự chọn"; bỏ chữ "AI" cho phần so khớp từ khóa.
- Bảng giá: giá BASIC/PLUS chỉ lấy từ Database; chưa có giá thì hiện "chưa cấu hình".
- Câu hỏi nhanh thêm tay bắt đầu trống (có placeholder).
- Năm học/học kỳ tính theo ngày (`src/utils/schoolYear.ts`).
- Xóa 4 màn hình không dùng; chuyển adapter thanh toán giả sang fixture test.

**Admin**
- Cài đặt, Giới hạn dùng thử (đọc thật từ `trial_program_config`), Chống lạm dụng: khóa nút Lưu tới khi đọc được cấu hình thật.
- Tổng quan, Doanh thu: lỗi hiện "—" và gom thông báo lỗi; danh sách giáo viên/đơn phân biệt Đang tải / Lỗi / Trống.
- Bỏ lý do kiểm toán điền sẵn; tên admin lấy từ email; nhãn "Đã cấu hình" thay "Trực tuyến".

## 3. Các file đã sửa

Website: `src/App.tsx`, `components/{GradingView, ClassManagementView, OverviewDashboard, AnalyticsView, ExamGradingView, ExamPracticeLibraryView, PricingView, ProfileModal}.tsx`, `components/exam-creator/AILessonPlanWorkflowView.tsx`, `components/lesson-plan/WeeklyLessonPlanCreatorView.tsx`, `components/quick-questions/QuickQuestionsEditor.tsx`, `components/scaffolds/SettingsView.tsx`, `context/AuthContext.tsx`, `services/{classStorageService, examPracticeService, questionBankService, aiLessonPlanExamService, weeklyLessonPlanService}.ts`, `types/{paymentOrder, weeklyLessonPlan}.ts`, `utils/{gradeClassifier, schoolStatsCalculator}.ts`; mới: `utils/quickGradingRows.ts`, `utils/schoolYear.ts`, `utils/__tests__/noSimulatedData.test.ts`, `utils/__tests__/fixtures/*`; xóa: `components/HomeView.tsx`, `components/scaffolds/{ClassesStudentsView, LessonPlansView, PaperGradingView}.tsx`; cập nhật 6 file test.

Admin (không có git): `context/AdminAuthContext.tsx`, `components/layout/AdminTopbar.tsx`, `components/views/{AdminSettingsView, AdminGrowthView, AdminTrialAntiAbuseView, AdminTrialSubscriptionView, AdminOverviewView, AdminRevenueView, AdminBusinessManagementView}.tsx`, `services/adminGrowthService.ts` (thêm `getTrialLimits`).

## 4. Còn cần dữ liệu / API thật

- **Tải đề cá nhân lên**: hiện chỉ lưu thông tin đề trên thiết bị, tệp gốc không lên máy chủ (đã ghi rõ trên giao diện). Muốn lưu thật cần bucket Storage + bảng + RLS → migration mới, cần chủ dự án duyệt.
- **Học kỳ trong Phân tích theo lớp**: suy ra từ ngày bài kiểm tra; lớp chưa có ngày thì theo ngày hiện tại.
- **Admin – mã chết** (không có trong menu, không hiển thị): module ngân hàng câu hỏi cũ (`AdminExamBankView`, `AdminQuestionBankView`, `AdminBulkImportView`, `AdminModerationView`, `AdminCurriculumView`, `AdminImportHistoryView`, `AdminCoverageStatsView`, `demo/demoExamPapers.ts` và các service đi kèm) còn dữ liệu mẫu/fallback. Giữ nguyên vì Admin không có git (xóa khó khôi phục) và nhiều test phụ thuộc; đề xuất xóa trong một đợt riêng.
- **Admin – Sức khỏe hệ thống**: bảng Edge Functions là suy luận từ dữ liệu khác, chưa đọc log thật.

## 5. Kiểm thử

| Hạng mục | Kết quả |
|---|---|
| Website `npx tsc -b` | PASS |
| Website `npx oxlint` | PASS (exit 0, chỉ cảnh báo có sẵn) |
| Website `npx vitest run` | PASS 594/594 (62 file), gồm 12 kịch bản mới `noSimulatedData.test.ts` |
| Website `npm run build` | PASS |
| `npm run test:sql` (M17/M18/M19/launch, PGlite) | PASS (không đổi SQL) |
| Admin `tsc -b` / `vitest` / `build` | PASS / 199/199 / PASS |
| Trình duyệt (localhost) | Trang công khai tải được, Bảng giá đọc giá từ Database, không lỗi console |
| E2E | Dự án chưa cấu hình E2E (không có Playwright/Cypress) – NOT RUN |
| Nhập điểm nhanh trên giao diện đã đăng nhập | NOT RUN (cần tài khoản giáo viên đăng nhập) – đã kiểm bằng unit/static test |

Kịch bản đã phủ bằng test: mở lần đầu (1 dòng trống, 0 học sinh), điểm 0 vs ô trống, điểm không hợp lệ không thành 0, Excel bỏ dòng trống và giữ ô trống, bảng trống không xuất, không còn lớp/đề/câu hỏi mẫu, lớp demo cũ trong localStorage bị loại, Supabase lỗi → báo lỗi, Supabase rỗng → rỗng, năm học/học kỳ theo ngày.

## 6. Supabase Production (chỉ đọc, 15/12/2026)

Không có lớp "(Demo)" nào được lưu. Phát hiện dữ liệu do **script kiểm thử** `scripts/verify-b131-real-supabase.js` và `scripts/verify-b141-real-supabase.js` ghi vào Production ngày 02/11/2026:

| class_id | Tên lớp | Chủ lớp (8 ký tự đầu) | Học sinh |
|---|---|---|---|
| `ffe922d5-a84d-4333-a5c9-ca3f0b1e348e` | Lớp 6A | `cf2b6b04` | Nguyễn Văn An, Trần Thị Bình (điểm mieng/15phut/giuaky giống hệt script) |
| `68c6ec64-b8e9-43e2-8e86-0d9b5c00585a` | Lớp 6A | `f6a67a97` | như trên |
| `76456275-7125-4e92-b081-9ac2d8fb071b` | Lớp 6A - Khảo sát 3629 | `9f20fbf8` | Nguyễn Văn An, Trần Thị Bình (điểm tx1/gk như script b141) |

Ba tài khoản chủ lớp đều tạo ngày 02/11/2026. **Chưa xóa** – cần chủ dự án xác nhận. Lớp "6A" của tài khoản chủ dự án (`28bfc741`) là dữ liệu thật; học sinh "Nguyễn Văn Thân" có ngày sinh `01/01/2014` – có thể là giá trị mặc định cũ, không thể phân biệt chắc chắn nên giữ nguyên.

Không cần migration. Không thay đổi Database.

## 7. Git

Commit Website: xem `git log` (hash ghi trong tin nhắn bàn giao).
