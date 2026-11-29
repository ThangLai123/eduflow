# BÁO CÁO NGHIỆM THU EDUFLOW V2 – PHASE 04B
## TRỢ LÝ AI TẠO CÂU HỎI HỎI ĐÁP NHANH TRÊN LỚP (GÓI PLUS)

**Nhánh làm việc:** `feature/eduflow-v2-subscriptions`  
**Workspace:** `D:\ToolNhapDiem\eduflow-web`  
**Trạng thái:** Hoàn thành mã nguồn & kiểm thử cục bộ; **CHƯA** triển khai Production / **CHƯA** gọi Gemini API thật (hoãn sang Phase 05 theo chỉ đạo).

---

## 1. Tóm tắt kiến trúc & phạm vi đã triển khai

### 1.1. Domain Types & Helpers (`src/types/quickQuestions.ts`)
- Hỗ trợ **5 mục đích sử dụng**: `warm_up` (Khởi động đầu tiết), `review_previous` (Kiểm tra bài cũ – tách biệt bài trước với bài mới), `in_class_check` (Hỏi đáp trong bài), `consolidation` (Củng cố cuối tiết), `revision` (Ôn tập / Luyện tập).
- Hỗ trợ **5 loại câu hỏi + kết hợp**: `oral` (Hỏi đáp miệng), `mcq` (Trắc nghiệm 4 phương án A–D, đúng 1 đáp án), `true_false` (Đúng/Sai), `short_answer` (Trả lời ngắn + biến thể chấp nhận + đơn vị/điều kiện), `open_ended` (Câu hỏi mở + các ý chính cần đạt), `mixed`.
- Hỗ trợ **3 mức độ nhận thức + phân bổ chi tiết**: `recognition`, `understanding`, `application`, `mixed` với kiểm tra tổng `recognition + understanding + application === questionCount` (giới hạn thử nghiệm tối đa `30` câu/lần).
- Hỗ trợ **4 nguồn dữ liệu đầu vào** qua `extractQuickQuestionSourcePrefill(...)`:
  1. Từ giáo án theo tiết (`from_lesson_plan`)
  2. Từ các tiết chọn lọc của kế hoạch tuần (`from_weekly_plan` theo `periodId`)
  3. Từ bài thuyết giảng AI (`from_lecture`: toàn bộ bài hoặc theo `sectionId` cụ thể)
  4. Nhập thông tin bài học thủ công (`manual_input`)
- Hàm `shuffleQuickQuestionsWithCorrectMapping(...)` trộn thứ tự câu hỏi và 4 phương án MCQ đồng thời ánh xạ lại chính xác `correctOptionIndex` và `correctAnswer` (`A`/`B`/`C`/`D`).

### 1.2. Service & Autosave (`src/services/quickQuestionsService.ts`, `src/hooks/useQuickQuestionsAutosave.ts`)
- Giao tiếp với Edge Function `ai-teaching-assistant` qua 2 `taskType`: `quick_questions.generate` và `quick_questions.regenerate_one`.
- Lưu trữ trên `public.teacher_materials` (`material_type = 'quick_questions'`, `status IN ('draft', 'confirmed', 'archived')`).
- Autosave debounce `1500ms` với khóa lạc quan `updated_at` (xử lý `CONFLICT` cho phép tải bản máy chủ hoặc ghi đè), sao lưu cục bộ phân tách theo `userId` và `materialId` (`eduflow_v2_qq_backup_<userId>_<materialId>`).
- Bảo toàn dữ liệu khi hết hạn gói PLUS: vẫn xem, chỉnh sửa, xuất Word/PDF và trình chiếu bộ đã lưu; chặn tạo mới AI, đổi 1 câu AI và nhân bản (`duplicateQuickQuestionSet` trả `FEATURE_LOCKED`).

### 1.3. Backend Edge Function & Bảo mật (`supabase/functions/ai-teaching-assistant/`)
- Tạo module `tasks/quickQuestionsTask.ts` và tích hợp vào `index.ts`:
  - Xác thực JWT qua `authClient.auth.getUser(jwt)`.
  - Kiểm tra quyền sở hữu tài liệu nguồn (`owner_user_id === authUserId`) trước khi giữ chỗ quota (`SOURCE_FORBIDDEN` / `SOURCE_NOT_FOUND` / `INVALID_SOURCE_PERIOD`).
  - Làm sạch dữ liệu tham khảo chống Prompt Injection (`sanitizeUntrustedPedagogicalText`).
  - Tính `input_hash` (SHA-256) và phát hiện xung đột `requestId` khác nội dung (`409 IDEMPOTENCY_CONFLICT`).
  - Tác vụ `quick_questions.regenerate_one` chỉ trả về câu hỏi xem trước, **không** chèn bản ghi trùng vào `teacher_materials`.
  - Thẩm định nghiêm ngặt JSON đầu ra từ AI (số lượng câu, phân bổ mức độ nhận thức, đủ 4 phương án khác nhau cho MCQ, đáp án hợp lệ) — hoàn trả quota (`refunded`) nếu AI trả sai cấu trúc.

### 1.4. Migration tăng cường RLS Update (`supabase/migrations/20261124_07_v2_teacher_materials_update_hardening.sql`)
- Bổ sung trigger `BEFORE UPDATE ON public.teacher_materials` chặn người dùng `authenticated` tự sửa `owner_user_id`, `material_type`, hoặc `metadata->>'source_request_id'` / `metadata->>'ai_model'`.
- **Trạng thái:** Chỉ tạo file migration trong repo, **CHƯA chạy lên Supabase Production**.

### 1.5. Xuất Word (.docx) & PDF (.pdf) 2 chế độ (`src/utils/lessonMaterialExportModel.ts`, `lessonPlanDocxExporter.ts`, `lessonPlanPdfExporter.ts`)
- `exportVariant: 'student'` (`EduFlow_HoiDap_HocSinh_<Mon>_<Lop>_<TenBai>.docx|.pdf`): chỉ gồm đề bài và lựa chọn, **ẩn hoàn toàn** đáp án, giải thích, gợi ý và ghi chú giáo viên.
- `exportVariant: 'teacher'` (`EduFlow_HoiDap_GiaoVien_<Mon>_<Lop>_<TenBai>.docx|.pdf`): đầy đủ đáp án, đáp án chấp nhận thêm, giải thích, gợi ý và ghi chú giáo viên.

### 1.6. Giao diện, Chế độ trình chiếu & Liên kết liên phân hệ
- `QuickQuestionsView.tsx`, `QuickQuestionsLibraryView.tsx`, `QuickQuestionsEditor.tsx`, `QuickQuestionsPresenterMode.tsx`.
- **Chế độ trình chiếu (`QuickQuestionsPresenterMode`):** mặc định ẩn đáp án & giải thích, tự động ẩn lại khi chuyển câu, ẩn ghi chú giáo viên, hỗ trợ phóng to chữ (`A` / `A+` / `A++`), toàn màn hình, điều hướng phím (`ArrowLeft`, `ArrowRight`, `Space`, `Esc`), đếm ngược tùy chọn và trộn câu/phương án chính xác.
- **Liên kết liên phân hệ:** gắn nút tạo câu hỏi nhanh từ `LessonPlanEditor`, `WeeklyLessonPlanEditor`, `LessonMaterialLibraryView`, `LectureEditor`, và `LecturePresenterMode` (giữ nguyên slide thuyết giảng đang mở nhờ render CSS `block`/`hidden` trong `App.tsx`).

---

## 2. Kết quả kiểm thử đã chạy

1. **TypeScript & Production Build (`npm run build` -> `tsc -b && vite build`):**
   - **Đạt (0 lỗi biên dịch).**
2. **Unit & Integration Tests (`npm test -- --run`):**
   - **Đạt: 41/41 file test, 464/464 test pass.**
   - File test mới `src/utils/__tests__/phase04bQuickQuestions.test.ts` (9 test): kiểm tra validate đầu vào, phân bổ mức độ nhận thức, cả 4 nguồn dữ liệu, chống IDOR & Prompt Injection ở `quickQuestionsTask.ts`, trộn câu MCQ bảo toàn đáp án đúng, xuất file `.docx` thật kiểm chứng bằng `JSZip` + `mammoth`, xuất file `.pdf` thật kiểm chứng bằng `pdfjs-dist` cho cả bản Học sinh & Giáo viên, cô lập backup theo user và kiểm tra static guardrails.
3. **Kiểm tra Responsive 9 Viewport trên Chrome Headless (`320x568` → `1920x1080`):**
   - Đã chạy kiểm tra từ `320x568`, `360x800`, `375x812`, `390x844`, `430x932`, `768x1024`, `1024x768`, `1366x768`, `1920x1080`: `overflowX: false` trên cả 9 viewport.

---

## 3. Các hạng mục chưa thực hiện / Hoãn sang Phase 05

- **Chưa kiểm thử bằng Deno CLI:** Máy hiện tại chưa cài `deno`, nên runtime Deno của `supabase/functions/ai-teaching-assistant/index.ts` chưa được chạy trực tiếp bằng `deno check` / `deno test` (logic lõi trong `tasks/quickQuestionsTask.ts` đã được kiểm thử bằng Vitest).
- **Chưa chạy SQL Migration 07** lên Supabase Production.
- **Chưa deploy Edge Function** `ai-teaching-assistant` lên Supabase Production.
- **Chưa gọi Gemini API thật** và chưa nghiệm thu bằng tài khoản giáo viên Production.
- **Chưa push GitHub / chưa deploy Vercel.**
