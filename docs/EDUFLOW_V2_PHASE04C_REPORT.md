# BÁO CÁO BÀN GIAO EDUFLOW V2 – PHASE 04C
## HỆ THỐNG TẠO BÀI KIỂM TRA THÔNG MINH HYBRID CHO GÓI PLUS

**Workspace:** `D:\ToolNhapDiem\eduflow-web`  
**Nhánh:** `feature/eduflow-v2-subscriptions`  
**Trạng thái:** Hoàn thành mã nguồn & kiểm thử cục bộ; **Pending Integration Testing** (chưa gọi Gemini thật, chưa chạy SQL Production, chưa deploy Edge Function / Vercel / GitHub).

---

### 1. Hiện trạng hệ thống ra đề V1
- Giao diện trung tâm tại `src/components/ExamGradingView.tsx` chia 3 khu vực (`practice_bank`, `create_manual`, `ai_lesson_plan`), kèm `SavedExamsLibrary.tsx`, `QuestionBankManager.tsx`, `ManualQuestionPickerView.tsx`, `AILessonPlanWorkflowView.tsx` và `FinalizeExamUnifiedView.tsx`.
- Lưu trữ đề cá nhân trên bảng `public.exam_sets` (`src/services/examStorageService.ts`) với `teacher_id = auth.uid()`, snapshot câu hỏi trong cột JSONB `questions`, khóa lạc quan `updated_at`, sao lưu cục bộ theo scope giáo viên.
- Truy vấn ngân hàng dùng chung & cá nhân tại `src/services/sharedQuestionBankService.ts` (lọc 4 điều kiện `status = 'approved'`, `is_verified = true`, `is_shared = true`, `is_active = true`).

### 2. Kết quả kiểm tra Phase 04B (Baseline trước Phase 04C)
- `tsc -b && vite build`: Đạt (0 lỗi).
- `npm test -- --run`: Đạt **41/41 file test, 464/464 test pass** (bao gồm `phase04bQuickQuestions.test.ts`).
- `quickQuestionsTask.ts` và liên kết hai chiều với Giáo án / Thuyết giảng đã được xác minh qua test và build.

### 3. Những chức năng được tái sử dụng
- Bảng `public.exam_sets` & `examStorageService.ts` (snapshot, optimistic lock, local backup).
- `sharedQuestionBankService.ts` (`fetchSharedQuestions`, `fetchPersonalQuestions`).
- `FinalizeExamUnifiedView.tsx`, `SavedExamsLibrary.tsx`, `QuestionBankManager.tsx`, `ExamPracticeLibraryView.tsx`.
- `examPdfExporter.ts` (`generateExamPdfBinary`), `docx` v9 (`Packer.toArrayBuffer`), `ai-teaching-assistant/index.ts`, `rpc_reserve_ai_quota`, `rpc_finalize_ai_usage`.

### 4. Những chức năng xây dựng mới
- Bộ tạo bài kiểm tra thông minh 3 phương thức (`hybrid`, `bank_only`, `ai_only`) và 9 loại bài kiểm tra (`ASSESSMENT_TYPE_META`).
- Thiết lập ma trận theo **số câu**, **tỷ lệ %** (thuật toán Largest Remainder Method), hoặc **theo từng chủ đề**.
- Dự báo trực tiếp độ phủ ngân hàng câu hỏi và báo thiếu chính xác theo mức độ/dạng câu.
- AI bổ sung chỉ phần còn thiếu (`assessment.generate`) và tạo lại 1 câu hỏi có xem trước (`assessment.regenerate_question`).
- Xáo trộn mã đề an toàn (`createShuffledExamVariant`) giữ nguyên đáp án chính xác.
- Xuất 4 loại tài liệu Word (`.docx` OOXML) & PDF (`.pdf` ISO 32000): Đề học sinh, Đáp án, Hướng dẫn chấm, Ma trận đề.

### 5. Các file tạo mới
- `src/types/assessment.ts`
- `src/utils/assessmentMatrix.ts`
- `src/utils/assessmentValidator.ts`
- `src/services/smartAssessmentService.ts`
- `src/utils/assessmentExportService.ts`
- `src/components/exam-creator/SmartAssessmentView.tsx`
- `supabase/functions/ai-teaching-assistant/tasks/assessmentTask.ts`
- `src/utils/__tests__/phase04cSmartAssessment.test.ts`
- `docs/EDUFLOW_V2_PHASE04C_REPORT.md`

### 6. Các file chỉnh sửa
- `supabase/functions/ai-teaching-assistant/index.ts` (thêm `assessment.generate`, `assessment.regenerate_question`)
- `src/components/ExamGradingView.tsx` (tích hợp `SmartAssessmentView` vào Khu vực C cùng nút chuyển đổi V1)
- `src/App.tsx` (thêm `incomingAssessmentSource` & `handlePrepareAssessmentFromSource`)
- `src/components/OverviewDashboard.tsx` (nút mở nhanh `Tạo bài kiểm tra thông minh`)
- `src/components/quick-questions/QuickQuestionsView.tsx` & `QuickQuestionsEditor.tsx` (nút liên kết `Tạo bài kiểm tra`)

### 7. Kiến trúc Hybrid
1. Phân tích cấu hình & chuẩn hóa danh sách ô ma trận (`buildMatrixSlotRequirements`).
2. Truy vấn câu hỏi hợp lệ từ `shared_bank` (bắt buộc `approved + isVerified + isActive + isShared`) và `personal_bank`.
3. Xếp câu vào từng ô ma trận, chống trùng `id`, tạo `missingSlots` cho phần còn thiếu.
4. Nếu `missingSlots.length === 0` -> **không gọi AI**, **không trừ quota**.
5. Nếu có `missingSlots` -> gửi đúng `missingSlots` + `excludePrompts` lên `ai-teaching-assistant` (`assessment.generate`).
6. Ghép câu ngân hàng + câu AI (`source = 'ai_generated'`), chia điểm khớp tổng điểm và tính lại ma trận thực tế. Nếu AI lỗi, giữ nguyên `partialBankQuestions`.

### 8. Thuật toán chọn câu từ ngân hàng
- Lọc cứng theo môn (`isMatchingSubject`), khối lớp, quyền duyệt; ưu tiên khớp chủ đề/bài học; không chọn trùng ID; tách biệt hoàn toàn số lượng thiếu theo từng mức độ (`missingByLevel`).

### 9. Cơ chế AI bổ sung
- Module `supabase/functions/ai-teaching-assistant/tasks/assessmentTask.ts`: xác thực JWT, kiểm tra `owner_user_id` nguồn trước khi giữ quota, chống Prompt Injection (`sanitizeAssessmentText`), kiểm tra `input_hash` chống `IDEMPOTENCY_CONFLICT`, ép đúng `type` và `level` cho từng ô ma trận thiếu.

### 10. Ma trận đề
- Hỗ trợ 3 chế độ (`by_count`, `by_percentage`, `by_topic`). Thuật toán `allocateCountsByPercentage` dùng Largest Remainder Method bảo toàn tổng số câu. `computeActualExamMatrix` luôn tính lại từ câu hỏi thực tế sau chỉnh sửa.

### 11. Logic điểm số
- Tính toán theo đơn vị nguyên `cents` (`Math.round(pts * 100)`) tránh lỗi dấu phẩy động (`9.999999` / `10.000001`). `validateExamQuestionsAndScores` kiểm tra tổng điểm thực tế khớp tổng điểm đề và tổng điểm `answerRubric.steps` khớp điểm câu tự luận.

### 12. Các dạng câu hỏi
- Hỗ trợ đầy đủ 4 dạng V1/V2: `mcq` (4 phương án khác nhau, 1 đáp án đúng), `true_false` (nhận định đơn hoặc nhiều `subQuestions`), `short_answer` (đáp án + biến thể/đơn vị), `essay` (`solutionExplanation` + `answerRubric.steps`).

### 13. Cơ chế snapshot
- Mọi câu hỏi ngân hàng khi đưa vào đề đều gọi `createSnapshotFromBankQuestion` lưu bản sao độc lập (`originalQuestionId`, `source`, `snapshotCreatedAt`) vào `exam_sets.questions`. Chỉnh sửa trong đề không làm thay đổi `public.question_bank`.

### 14. Quyết định lưu đề trong `exam_sets`
- **Quyết định:** Giữ `public.exam_sets` là **nguồn dữ liệu chính thống duy nhất** cho toàn bộ đề kiểm tra cá nhân (`GeneratedExam`). Không tạo hai bản nội dung đề song song giữa `exam_sets` và `teacher_materials (ai_assessment)` để tránh lệch dữ liệu khi giáo viên chỉnh sửa ở `FinalizeExamUnifiedView` hoặc `SavedExamsLibrary`.

### 15. Cơ chế liên kết giáo án
- Hỗ trợ lấy dữ liệu từ Giáo án tiết, Kế hoạch tuần (`periodId`), Bài thuyết giảng (`sectionId`), Bộ câu hỏi nhanh (`convertQuickQuestionsToExamSnapshots`, bỏ qua `oral` và sinh rubric cho `open_ended`). Chọn nguồn **không** tự gọi AI.

### 16. Cơ chế lưu và autosave
- Tái sử dụng `saveExamToStorage` (`examStorageService.ts`) với `updated_at` optimistic lock, phân tách theo `teacherScopeId`, sao lưu cục bộ khi offline/demo.

### 17. Phân quyền
- Feature Codes: `assessment.generate` và `question_bank.compose` (Gói PLUS).
- `bank_only` và Hybrid khi ngân hàng đã đủ 100% không gọi AI; khi hết hạn PLUS vẫn xem/sửa/xuất đề cũ, chặn tạo đề AI / đổi câu AI.

### 18. RLS
- Kiểm tra RLS trên `teacher_materials` (kết hợp Migration 07 chống đổi `material_type` / `owner_user_id` qua `UPDATE`), `exam_sets` (`teacher_id = auth.uid()`), `question_bank`, `ai_usage`.

### 19. Các API V1 còn nguy cơ vượt quyền (Cần xử lý đồng bộ ở Phase 05)
1. `supabase/functions/generate-exam/index.ts`: chưa xác thực JWT và chưa kiểm tra Subscription/Quota -> cần khóa hoặc hợp nhất về `ai-teaching-assistant` trước khi mở bán.
2. `src/services/examClientService.ts` (`/api/generate-exam`, `/api/regenerate-question`) và `src/services/geminiExamService.ts`: đường dẫn V1 cũ, cần gắn entitlement/proxy qua AI Gateway hoặc vô hiệu hóa endpoint V1 không có auth khi lên Production ở Phase 05.

### 20. Kết quả Word/PDF
- Kiểm chứng trực tiếp trong `phase04cSmartAssessment.test.ts` bằng `JSZip` + `mammoth` (Word `.docx` OOXML) và `pdfjs-dist` (PDF `.pdf` ISO 32000): `student_exam` chứa đầy đủ câu hỏi và **không rò rỉ** đáp án/rubric/giải thích; `grading_guide` và `matrix` đầy đủ nội dung và tổng điểm chính xác.

### 21. Kết quả responsive
- Kiểm tra 9 viewport trên Chrome headless (`320x568`, `360x740`, `375x667`, `390x844`, `430x932`, `768x1024`, `1024x768`, `1366x768`, `1920x1080`): `overflowX: false` trên cả 9 viewport. Bảng ma trận có container cuộn ngang riêng (`overflow-x-auto`).

### 22. Kết quả unit tests
- `npm test -- --run`: **42/42 file test pass, 471/471 test pass** (bao gồm 7 test mới của Phase 04C và toàn bộ regression Phase 01–04B + V1).

### 23. Kết quả backend type/runtime check
- Logic trong `supabase/functions/ai-teaching-assistant/tasks/assessmentTask.ts` đã được kiểm chứng qua Vitest (`phase04cSmartAssessment.test.ts`).
- **Chưa xác minh runtime Deno:** Máy cục bộ chưa cài đặt `deno` CLI nên chưa chạy `deno check` / `deno test` trực tiếp trên Edge Function.

### 24. Kết quả build
- `npm run build` (`tsc -b && vite build`): **Thành công (0 lỗi)**.

### 25. Các migration cần triển khai ở Phase 05
- Không phát sinh thêm migration mới ở Phase 04C (sử dụng `public.exam_sets` hiện có và `ai_usage` + `plan_features` từ Phase 02A).
- Vẫn còn Migration 07 (`supabase/migrations/20261124_07_v2_teacher_materials_update_hardening.sql`) từ Phase 04B chờ áp dụng lên Production cùng đợt Phase 05.

### 26. Những lỗi / hạn chế chưa xử lý
- Chưa chạy nghiệm thu Gemini API thật và tài khoản giáo viên Production (hoãn sang Phase 05).
- Các đường dẫn AI V1 cũ (`supabase/functions/generate-exam`, `/api/generate-exam`) vẫn được giữ nguyên để tương thích chuyển tiếp và cần khóa ở Phase 05.

### 27. Checklist UAT cho Phase 05 (Tổng hợp Phase 02 → 04C)
- [ ] Áp dụng Migration 07 lên Supabase Production.
- [ ] Deploy Edge Function `ai-teaching-assistant` (bao gồm `periodLessonTask`, `weeklyLessonTask`, `lectureTask`, `quickQuestionsTask`, `assessmentTask`).
- [ ] Vô hiệu hóa hoặc bọc JWT + Entitlement cho `supabase/functions/generate-exam` và `/api/generate-exam`.
- [ ] Kiểm thử end-to-end với tài khoản giáo viên thật gói FREE, BASIC, PLUS, PLUS hết hạn và Gemini API thật.

### 28. Các yêu cầu cần chốt trước khi mở bán
- Chốt bảng giá chu kỳ 1 năm so với 4 lần gói 3 tháng (đã ghi nhận cảnh báo ở phase Pricing).
- Chốt trọng số tiêu thụ quota cho các tác vụ dài (`WEEKLY_PLAN_QUOTA_UNITS`, `LECTURE_QUOTA_UNITS`, `QUICK_QUESTIONS_QUOTA_UNITS`, `ASSESSMENT_BASE_QUOTA_UNITS`).
- Kích hoạt cổng thanh toán và luồng gia hạn/nâng cấp tự động.
