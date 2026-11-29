# EDUFLOW V2 – MA TRẬN GÓI DỊCH VỤ, QUYỀN SỬ DỤNG & HẠN MỨC (FREE – BASIC – PLUS)

**Tài liệu:** `docs/EDUFLOW_V2_PLAN_MATRIX.md`  
**Phiên bản:** 2.0-phase-01 (Bản thiết kế chuẩn hóa – Chờ chốt giá & hạn mức trước Phase 02)  
**Ngày lập:** 2026-11-20

---

## 1. TRIẾT LÝ PHÂN TẦNG 3 GÓI

EduFlow V2 tổ chức giá trị theo đúng chu trình công việc của giáo viên Tiểu học – THCS – THPT:

1. **FREE – Công cụ cơ bản:** Giải quyết trọn vẹn bài toán hành chính điểm số, quản lý lớp học và thống kê kết quả học tập — miễn phí lâu dài để giáo viên làm quen và sử dụng hằng ngày. **Không chứa các tác vụ gọi AI trả phí.**
2. **BASIC – Hỗ trợ chuẩn bị bài dạy:** Bao gồm toàn bộ FREE, bổ sung trợ lý AI soạn thảo **giáo án theo tiết**, **kế hoạch dạy học theo tuần** và **kho quản lý giáo án cá nhân** (tự động lưu nháp, sao chép, xuất Word/PDF).
3. **PLUS – Trợ lý giảng dạy nâng cao:** Bao gồm toàn bộ BASIC, mở khóa đầy đủ năng lực giảng dạy trên lớp và kiểm tra đánh giá: **nội dung thuyết giảng**, **câu hỏi hỏi đáp nhanh**, **tạo đề kiểm tra nhanh theo mức độ nhận thức** và **khai thác đầy đủ Ngân hàng câu hỏi & Đề thi**.

Nguyên tắc kế thừa bắt buộc: `FREE ⊂ BASIC ⊂ PLUS`.

---

## 2. DANH MỤC MÃ QUYỀN CHUẨN HÓA (FEATURE ENTITLEMENTS)

Mọi kiểm tra quyền trên cả Frontend (`useEntitlements`) và Backend (Edge Functions / PostgreSQL) bắt buộc sử dụng các mã quyền cố định dưới đây, tuyệt đối không so sánh theo chuỗi tên hiển thị.

### 2.1. Nhóm quyền FREE (Cơ bản – Không tiêu tốn AI trả phí)

| Mã quyền (`feature_code`) | Tên chức năng | Đối chiếu mã nguồn V1 hiện có | Trạng thái |
|:---|:---|:---|:---:|
| `grading.quick_entry` | Nhập điểm nhanh (Bàn phím, Giọng nói, Ảnh OCR), chỉnh sửa trực tiếp, không bắt buộc tạo lớp, không tự tính ĐTB/hệ số | `GradingView.tsx`, `VoiceGradingPanel.tsx`, `ImageGradingPanel.tsx` | Đã có (V1) |
| `grading.excel_export` | Xuất bảng điểm `.xlsx` giữ nguyên chuỗi điểm giáo viên nhập | `excelExporter.ts` | Đã có (V1) |
| `classes.manage` | Tạo lớp, quản lý danh sách học sinh, import danh sách, liên kết bảng điểm với lớp | `ClassManagementView.tsx`, `classStorageService.ts` | Đã có (V1) |
| `analytics.view` | Xem phân tích phổ điểm, thống kê Lớp/Khối/Trường, nhận xét quy tắc cục bộ | `AnalyticsView.tsx`, `schoolStatsCalculator.ts`, `aiCommentaryGenerator.ts` | Đã có (V1) |
| `analytics.import` | Nhập nhiều tệp Excel/PDF bảng điểm & báo cáo thống kê | `multiExcelParser.ts`, `pdfParser.ts` | Đã có (V1) |
| `analytics.export` | Xuất báo cáo tổng hợp Excel từ phân hệ phân tích | `multiExcelExporter.ts`, `pdfExporter.ts` | Đã có (V1) |

### 2.2. Nhóm quyền BASIC (Hỗ trợ chuẩn bị bài dạy – Kế thừa toàn bộ FREE)

| Mã quyền (`feature_code`) | Tên chức năng | Đối chiếu mã nguồn hiện có | Trạng thái |
|:---|:---|:---|:---:|
| `lesson_plan.create_period` | Tạo dự thảo giáo án theo tiết (cấp học, khối lớp, môn, tên bài, bộ sách, YCCĐ, thời lượng, phương pháp dạy học) | Mới (thay thế scaffold `LessonPlansView.tsx`) | Cần xây mới (Phase 03) |
| `lesson_plan.create_weekly` | Lập kế hoạch dạy học theo tuần (tuần học, lớp/môn, số tiết, danh sách bài học, mục tiêu & dự thảo từng tiết) | Mới | Cần xây mới (Phase 03) |
| `lesson_plan.edit` | Quản lý giáo án cá nhân: lưu theo tài khoản, auto-save bản nháp, mở lại chỉnh sửa, sao chép không ghi đè bản gốc | Mới (tái sử dụng pattern `useExamDraftAutosave`) | Cần xây mới (Phase 03) |
| `lesson_plan.export` | Xuất giáo án cá nhân ra tệp Word (`.docx`) / PDF (`.pdf`) | Mới (tái sử dụng nền tảng xuất file của `examDocxExporter` / `examPdfExporter`) | Cần xây mới (Phase 03) |

### 2.3. Nhóm quyền PLUS (Trợ lý giảng dạy nâng cao – Kế thừa toàn bộ BASIC)

| Mã quyền (`feature_code`) | Tên chức năng | Đối chiếu mã nguồn hiện có | Trạng thái |
|:---|:---|:---|:---:|
| `lecture.generate` | Hỗ trợ tạo nội dung thuyết giảng (dàn ý, nội dung trình bày từng phần, ví dụ minh họa, hoạt động tương tác, kịch bản lời giảng; chỉnh sửa & lưu) | Mới | Cần xây mới (Phase 04) |
| `quick_questions.generate` | Tạo câu hỏi hỏi đáp nhanh (khởi động, kiểm tra bài cũ, sau nội dung vừa học, củng cố, ôn tập) kèm đáp án gợi ý/giải thích ngắn | Mới | Cần xây mới (Phase 04) |
| `assessment.generate` | Tạo đề kiểm tra nhanh theo lớp, môn, nội dung đã học, số câu, thời gian, cấu hình số câu theo mức độ (Nhận biết, Thông hiểu, Vận dụng, tùy chọn Vận dụng cao) | Nâng cấp từ `AILessonPlanWorkflowView.tsx` + Edge Function AI mới | Nâng cấp + Xây mới (Phase 04) |
| `question_bank.compose` | Khai thác Ngân hàng câu hỏi (dùng chung & cá nhân), chọn/sửa câu hỏi độc lập trên bản nháp cá nhân, lưu bản nháp, xuất Word/PDF, tải đề thi gốc từ kho đề có sẵn | `ManualQuestionPickerView.tsx`, `FinalizeExamUnifiedView.tsx`, `SavedExamsLibrary.tsx`, `QuestionBankManager.tsx`, `ExamPracticeLibraryView.tsx` | Đã có (V1) – Cần phân loại lại khi go-live |

### 2.4. Các hạng mục đánh giá riêng (KHÔNG gộp ảo vào PLUS giai đoạn đầu)

| Hạng mục | Trạng thái | Ghi chú sản phẩm |
|:---|:---:|:---|
| Xuất bài thuyết giảng sang PowerPoint (`.pptx`) | Đánh giá riêng (Backlog) | Cần thư viện dựng slide layout đẹp, tránh xuất slide thô kém chất lượng; chỉ công bố khi hoàn thiện thực sự. |
| Tạo Audio đọc kịch bản thuyết giảng (TTS) | Đánh giá riêng (Backlog) | Chi phí TTS tính theo ký tự cao, cần cơ chế hạn mức riêng hoặc add-on. |

---

## 3. BẢNG SO SÁNH CHI TIẾT 3 GÓI (FREE – BASIC – PLUS)

| Nhóm chức năng | Chức năng cụ thể | Mã quyền | FREE | BASIC | PLUS |
|:---|:---|:---|:---:|:---:|:---:|
| **Nhập điểm & Lớp học** | Nhập điểm nhanh 2 cột (Bàn phím, Giọng nói, OCR), xuất Excel | `grading.quick_entry`, `grading.excel_export` | Có | Có | Có |
| **Nhập điểm & Lớp học** | Tạo lớp, quản lý danh sách HS, import HS, liên kết sổ điểm | `classes.manage` | Có | Có | Có |
| **Tổng hợp & Phân tích** | Nhập file Excel/PDF, xem thống kê & nhận xét quy tắc, xuất báo cáo | `analytics.view`, `analytics.import`, `analytics.export` | Có | Có | Có |
| **Chuẩn bị bài dạy** | AI dự thảo giáo án theo tiết (bám sát cấp học, bộ sách, YCCĐ) | `lesson_plan.create_period` | — | Có | Có |
| **Chuẩn bị bài dạy** | Lập kế hoạch dạy học theo tuần & dự thảo từng tiết | `lesson_plan.create_weekly` | — | Có | Có |
| **Chuẩn bị bài dạy** | Lưu giáo án cá nhân, auto-save, sao chép, xuất Word/PDF | `lesson_plan.edit`, `lesson_plan.export` | — | Có | Có |
| **Trợ lý giảng dạy** | Tạo nội dung thuyết giảng (dàn ý, ví dụ, tương tác, kịch bản lời giảng) | `lecture.generate` | — | — | Có |
| **Trợ lý giảng dạy** | Tạo câu hỏi hỏi đáp nhanh (5 tình huống lớp học + đáp án gợi ý) | `quick_questions.generate` | — | — | Có |
| **Kiểm tra & Đánh giá** | Tạo đề kiểm tra nhanh theo mức độ nhận thức (NB / TH / VD / VDC) | `assessment.generate` | — | — | Có |
| **Ngân hàng câu hỏi & Đề** | Soạn đề cá nhân từ ngân hàng, auto-save, xuất Word/PDF, kho đề thi gốc | `question_bank.compose` | Xem/xuất đề cũ đã tạo* | Xem/xuất đề cũ đã tạo* | Toàn quyền |

*\*Lưu ý chuyển đổi V1 → V2: Trong Phase 01 và Phase 02, toàn bộ tính năng V1 hiện có vẫn mở bình thường, KHÔNG khóa trước khi chốt chính sách chuyển đổi và có cơ chế thanh toán.*

---

## 4. PHÂN LOẠI LẠI CÁC CHỨC NĂNG V1 HIỆN CÓ

| Chức năng V1 hiện có | Vị trí V2 đề xuất | Hành động kỹ thuật | Chính sách bảo vệ người dùng cũ (Grandfathering) |
|:---|:---|:---|:---|
| Nhập điểm nhanh (Bàn phím, Giọng nói, OCR) + Xuất Excel | **FREE** | Giữ nguyên 100%, không giới hạn nhân tạo | Không ảnh hưởng |
| Quản lý lớp & Danh sách học sinh (`teacher_classes`, `class_students`) | **FREE** | Giữ nguyên 100% | Không ảnh hưởng |
| Tổng hợp & Phân tích Excel/PDF + Nhận xét quy tắc cục bộ | **FREE** | Giữ nguyên 100% (do chạy rule-based, 0đ chi phí AI) | Không ảnh hưởng |
| Góp ý & Phản hồi giáo viên (`teacher_feedback`) | **FREE (Tất cả gói)** | Giữ nguyên 100% | Không ảnh hưởng |
| Thư viện Đề thi có sẵn (`ExamPracticeLibraryView`, tải file gốc Storage) | **PLUS** *(Cần chủ dự án chốt: có cho FREE tải giới hạn 2–3 đề/tháng làm trải nghiệm không?)* | Giữ nguyên Storage bucket `eduflow-exam-vault` và bảng `exam_papers` | Không xóa dữ liệu; chỉ áp giới hạn ở Phase 05 |
| Tự tạo đề từ Ngân hàng câu hỏi (`ManualQuestionPickerView` + `FinalizeExamUnifiedView` + `QuestionBankManager`) | **PLUS** | Giữ nguyên bảng `question_bank` & `exam_sets`; sửa đề cá nhân luôn là snapshot độc lập | **Bắt buộc bảo toàn:** Mọi đề cá nhân giáo viên đã lưu trong `exam_sets` ở V1 luôn được **xem lại, xuất Word/PDF và xóa** ngay cả khi ở gói FREE |
| AI tạo đề từ giáo án (`AILessonPlanWorkflowView`) | **PLUS** (Hợp nhất vào `assessment.generate`) | Nâng cấp backend gọi qua Edge Function `ai-teaching-assistant` có kiểm tra quota | Chưa khóa trong Phase 01–04 |

---

## 5. CÁC HẠN MỨC & GIÁ CẦN CHỐT TRƯỚC PHASE 02

### 5.1. Chính sách Giá (Chưa chốt trong Phase 01)
- **FREE:** `0 đ` (Miễn phí).
- **BASIC:** *Chưa chốt giá* — thiết kế cấu hình động trên bảng `subscription_plans` (hỗ trợ cả chu kỳ Tháng và Năm). Không hiển thị giá giả hay khuyến mại ảo trên UI.
- **PLUS:** *Chưa chốt giá* — tương tự BASIC, hỗ trợ cấu hình giá từ server.

### 5.2. Đề xuất Hạn mức AI tham khảo (Cần chủ dự án phê duyệt)

Để kiểm soát chi phí vận hành LLM (`gemini-2.5-flash` ~50–150 VNĐ/lượt tùy độ dài ngữ cảnh) và chống lạm dụng tài khoản chia sẻ:

| Chỉ số hạn mức | FREE | BASIC (Đề xuất) | PLUS (Đề xuất) |
|:---|:---:|:---:|:---:|
| Lượt tạo AI / tháng (`ai_monthly_limit`) | `0` | `40` lượt / tháng | `180` lượt / tháng |
| Lượt tạo AI / ngày (`ai_daily_limit`) | `0` | `8` lượt / ngày | `25` lượt / ngày |
| Tần suất chống spam (Rate limit) | — | Tối đa `3` yêu cầu / phút | Tối đa `5` yêu cầu / phút |
| Số tài liệu cá nhân lưu trữ (`teacher_materials`) | Chỉ xem dữ liệu cũ | `100` giáo án / kế hoạch | `500` tài liệu (giáo án + thuyết giảng + bộ câu hỏi) |
| Số lớp & học sinh (`teacher_classes`) | Không giới hạn hợp lý (VD: tối đa 30 lớp) | Không giới hạn hợp lý | Không giới hạn hợp lý |

> **Ghi chú:** Các con số trên chỉ là **đề xuất kỹ thuật ban đầu**, toàn bộ sẽ lưu dưới dạng cột cấu hình (`limits_json jsonb`) trong bảng `public.subscription_plans` để điều chỉnh linh hoạt mà không cần sửa code.

---

## 6. QUY TẮC VÒNG ĐỜI GÓI (HẾT HẠN, GIA HẠN, NÂNG & HẠ GÓI)

### 6.1. Chuyển đổi trạng thái gói (`user_subscriptions.status`)
- `active`: Gói đang trong thời hạn (`now() < expires_at`, hoặc gói `free` có `expires_at IS NULL`).
- `grace_period`: Hết hạn nhưng đang trong thời gian ân hạn (đề xuất **3 ngày**) để giáo viên gia hạn không bị gián đoạn giữa tuần dạy.
- `expired`: Đã hết thời gian ân hạn → hệ thống coi quyền hiệu lực tương đương `free`.
- `cancelled`: Người dùng hủy tự động gia hạn (vẫn dùng hết chu kỳ đã trả tiền đến `expires_at`).

### 6.2. Quy tắc Nâng gói (Upgrade)
- `FREE → BASIC` hoặc `FREE → PLUS`: Kích hoạt ngay lập tức sau khi webhook thanh toán xác nhận thành công (`starts_at = now()`, `expires_at = now() + duration`).
- `BASIC → PLUS` khi BASIC còn hạn: Cần chủ dự án chốt 1 trong 2 chính sách đơn giản cho V2:
  - *Phương án A (Khuyến nghị – Đơn giản, minh bạch):* Quy đổi phần ngày còn lại của BASIC thành giá trị khấu trừ hoặc cộng thêm số ngày tương ứng khi mua PLUS.
  - *Phương án B:* Tính full chu kỳ PLUS mới và cộng dồn một phần ngày dư theo tỷ lệ giá.

### 6.3. Quy tắc Hết hạn & Hạ gói (Downgrade – Bảo toàn Dữ liệu)
1. **Tuyệt đối không xóa dữ liệu cá nhân:** Khi hạ từ PLUS/BASIC về FREE, mọi giáo án (`teacher_materials`), đề cá nhân (`exam_sets`), lớp học (`teacher_classes`), điểm số (`class_students`) vẫn nằm an toàn trong tài khoản giáo viên.
2. **Quyền Đọc & Xuất file được giữ nguyên (Read & Export Safe):** Giáo viên vẫn mở xem lại, tải xuống Word/PDF các giáo án và đề kiểm tra đã tạo trước đó.
3. **Chỉ khóa tạo mới & gọi AI trả phí:** Các nút *Tạo giáo án AI mới*, *Tạo nội dung thuyết giảng*, *Tạo câu hỏi hỏi đáp nhanh*, *Tạo đề kiểm tra nhanh AI* sẽ hiển thị thông báo hết hạn gói kèm nút gia hạn rõ ràng.
4. **Hạn mức AI không cộng dồn vô hạn:** Hạn mức tháng reset theo chu kỳ 30 ngày hoặc ngày mùng 1 hàng tháng (cần chốt quy tắc reset cố định trước Phase 02).
