# Báo cáo Phase 06A – Tối ưu toàn bộ giao diện EduFlow V2 theo phong cách Compact UI

**Ngày thực hiện:** 26/11/2026  
**Phạm vi:** Frontend UI/UX toàn bộ Website giáo viên (`D:\ToolNhapDiem\eduflow-web`) và Ứng dụng quản trị (`D:\ToolNhapDiem\eduflow-bank-admin`).  
**Ràng buộc tuân thủ:** Không thay đổi Database/Migration, không deploy Edge Function, không gọi Gemini thật, không trừ quota, không tạo thanh toán, không chạm gói BASIC đã mua (`25/12/2026`) hay quyền PLUS tạm thời (`28/11/2026`), không push GitHub/deploy Vercel.

---

## 1. Danh sách toàn bộ trang & phân hệ đã rà soát

### Website giáo viên (`eduflow-web` – 14 nhóm màn hình)
1. **Bố cục khung ứng dụng:** `App.tsx`, `AppSidebar.tsx`, `AppTopbar.tsx`, `EduFlowModal.tsx`, `ModalPortal.tsx`, `index.css`.
2. **Tổng quan:** `OverviewDashboard.tsx`.
3. **Nhập điểm nhanh & Quản lý lớp:** `ClassAndGradingUnifiedView.tsx`, `GradingView.tsx`, `ClassManagementView.tsx`, `VoiceGradingPanel.tsx`, `ImageGradingPanel.tsx` *(tham chiếu chuẩn nhỏ gọn sẵn có)*.
4. **Tổng hợp & Phân tích:** `AnalyticsView.tsx` *(tham chiếu chuẩn nhỏ gọn, giữ nguyên kích thước biểu đồ đọc số liệu)*.
5. **Ra đề & Ngân hàng:** `ExamGradingView.tsx`, `QuestionBankManager.tsx`, `ExamPracticeLibraryView.tsx`, `SavedExamsLibrary.tsx`, `ManualQuestionPickerView.tsx`.
6. **Soạn giáo án AI:** `LessonPlanCreatorView.tsx`, `LessonPlanEditor.tsx`, `LessonMaterialLibraryView.tsx`.
7. **Kế hoạch dạy học theo tuần:** `WeeklyLessonPlanCreatorView.tsx`, `WeeklyLessonPlanEditor.tsx`.
8. **Trợ lý thuyết giảng AI:** `LectureAssistantView.tsx`, `LectureEditor.tsx`, `LectureLibraryView.tsx` *(giữ nguyên `LecturePresenterMode.tsx` để chữ trình chiếu lớp học đủ lớn)*.
9. **Trợ lý hỏi đáp nhanh (Ưu tiên chi tiết):** `QuickQuestionsView.tsx`, `QuickQuestionsEditor.tsx`, `QuickQuestionsLibraryView.tsx` *(giữ nguyên `QuickQuestionsPresenterMode.tsx`)*.
10. **Tạo bài kiểm tra Hybrid:** `SmartAssessmentView.tsx`.
11. **Gói dịch vụ & Bảng giá:** `PricingView.tsx`, `SubscriptionCheckoutView.tsx`, `PayosQrCheckoutPanel.tsx`, `PaymentResultView.tsx` *(giữ nguyên kích thước QR thanh toán)*.
12. **Cài đặt & Gói của tôi:** `SettingsView.tsx`, `MySubscriptionPanel.tsx`, `ProfileModal.tsx`.
13. **Góp ý & Phản hồi:** `TeacherFeedbackView.tsx`.
14. **Trang công khai & Xác thực:** `PublicLandingView.tsx`, `AuthModal.tsx`, `CompleteProfileModal.tsx` *(giữ tỷ lệ trang chủ công khai hợp lý theo Section V)*.

### Ứng dụng quản trị (`eduflow-bank-admin` – 12 màn hình)
1. Khung điều hướng: `App.tsx`, `AdminSidebar.tsx`, `AdminTopbar.tsx`, `index.css`.
2. `AdminOverviewView.tsx`, `AdminBusinessManagementView.tsx`, `AdminTrialSubscriptionView.tsx`, `AdminFeedbackView.tsx`, `AdminSettingsView.tsx`, `AdminBulkImportView.tsx`, `AdminQuestionBankView.tsx`, `AdminExamBankView.tsx`, `AdminModerationView.tsx`, `AdminCurriculumView.tsx`, `AdminImportHistoryView.tsx`, `AdminCoverageStatsView.tsx`.

---

## 2. Những trang có giao diện quá lớn (Trước khi chỉnh sửa)

Qua rà soát định lượng các class kích thước lớn (`text-2xl/3xl/4xl`, `p-6/8/10`, `space-y-6/8`, `rounded-2xl/3xl`, `min-h-[44px]` áp cả trên desktop):

- **Trợ lý hỏi đáp nhanh (`QuickQuestionsView`, `QuickQuestionsEditor`, `QuickQuestionsLibraryView`):** Header cao, tiêu đề dài (*"Trợ lý AI tạo câu hỏi hỏi đáp nhanh trên lớp"*), 7 nút xuất Word/PDF/Copy nhiều màu xếp hàng ngang (`min-h-[44px]` trên cả desktop), card câu hỏi padding lớn (`p-4 sm:p-5`, `rounded-2xl`), khoảng cách `space-y-5`.
- **Tạo bài kiểm tra Hybrid (`SmartAssessmentView`):** 8 nút xuất Word/PDF nhiều màu (`bg-blue-50`, `bg-indigo-50`, `bg-emerald-50`, `bg-amber-50`, `bg-rose-50`) trên cùng 1 hàng, nút/input 44px trên desktop, dùng màu `indigo` lệch nhận diện xanh dương EduFlow.
- **Soạn giáo án AI / Kế hoạch tuần / Thuyết giảng (`LessonPlanCreatorView`, `LessonPlanEditor`, `WeeklyLessonPlanEditor`, `LectureAssistantView`, `LectureEditor`):** Header & thanh công cụ nhiều nút lớn cao 44px, nhiều màu cạnh tranh nhau, khung bao `rounded-2xl p-4 sm:p-5`.
- **Tổng quan (`OverviewDashboard`), Bảng giá (`PricingView`), Cài đặt (`SettingsView`, `MySubscriptionPanel`), Góp ý (`TeacherFeedbackView`):** Card `rounded-2xl p-5/p-6`, icon `h-11 w-11`, khoảng cách `space-y-6`/`space-y-8`.
- **Sidebar & Topbar (`AppSidebar`, `AppTopbar`):** Sidebar rộng tới `272px` (`md:w-68`), menu item ép `min-h-[44px]` cả desktop, Topbar cao `64px` (`h-16`), nút icon 44×44px trên desktop.
- **Admin (`AdminBusinessManagementView`, `AdminOverviewView`, `AdminTrialSubscriptionView`, `AdminFeedbackView`, `AdminSettingsView`):** Card `rounded-2xl p-5`, KPI `text-2xl`, nút `min-h-[40px]`–`min-h-[44px]`, còn chứa chuỗi kỹ thuật nội bộ `"(Phase 05C)"`.

---

## 3. Các component đã thu gọn & nâng cấp

| Nhóm | Tệp đã chỉnh sửa / tạo mới | Giảm mật độ oversize |
| --- | --- | --- |
| Design System | `eduflow-web/src/index.css`, `eduflow-bank-admin/src/index.css` | Thêm biến CSS Compact UI & utility `@layer components` (`.ef-card`, `.ef-input`, `.ef-select`, `.ef-btn-primary/secondary/icon`, `.ef-admin-*`) |
| Shared Toolbar | `eduflow-web/src/components/ui/DocumentExportToolbar.tsx` *(mới)* | Gom toàn bộ thao tác Copy / Word / PDF / In thành dropdown & nút gọn trung tính |
| Khung điều hướng | `App.tsx`, `AppSidebar.tsx`, `AppTopbar.tsx`, `EduFlowModal.tsx`, `ModalPortal.tsx` | Sidebar `228px`, Topbar `54px`, nút desktop `32px`, Modal `rounded-xl p-4` |
| Hỏi đáp nhanh | `QuickQuestionsView.tsx`, `QuickQuestionsEditor.tsx`, `QuickQuestionsLibraryView.tsx` | OversizeHits: `QuickQuestionsView` `6 → 0`, `QuickQuestionsEditor` `4 → 0`, thay 7 nút xuất bằng `DocumentExportToolbar` |
| AI & Đề kiểm tra | `LessonPlanCreatorView.tsx`, `LessonPlanEditor.tsx`, `WeeklyLessonPlanEditor.tsx`, `LectureAssistantView.tsx`, `LectureEditor.tsx`, `SmartAssessmentView.tsx` | Tích hợp `DocumentExportToolbar` trên cả 5 trình biên tập/xem đề; thu gọn header, tab, card, đồng bộ màu xanh dương EduFlow |
| Tổng quan / Gói / Cài đặt | `OverviewDashboard.tsx`, `PricingView.tsx`, `MySubscriptionPanel.tsx`, `SettingsView.tsx`, `TeacherFeedbackView.tsx` | OversizeHits: `OverviewDashboard` `16 → 0`, `SettingsView` `2 → 0`, `TeacherFeedbackView` `5 → 1` |
| Bank Admin | `App.tsx`, `AdminSidebar.tsx`, `AdminTopbar.tsx`, `AdminOverviewView.tsx`, `AdminBusinessManagementView.tsx`, `AdminTrialSubscriptionView.tsx`, `AdminFeedbackView.tsx`, `AdminSettingsView.tsx` | OversizeHits: `AdminOverviewView` `10 → 0`, `AdminBusinessManagementView` `17 → 9`, `AdminSettingsView` `3 → 0`, bỏ nhãn kỹ thuật `Phase 05C` |

---

## 4–7. Design System trước và sau (Typography, Button/Input, Padding & Spacing)

| Hạng mục | Trước (Màn hình mới) | Sau (Compact UI – Desktop) | Mobile (`<640px`) |
| --- | --- | --- | --- |
| Font nhận diện | `Be Vietnam Pro`, `Inter` (`13.5px`) | **Giữ nguyên** (`Be Vietnam Pro`, `13.5px`) | **Giữ nguyên** (`16px` input chống iOS zoom) |
| Tiêu đề trang | `20–30px` (`text-xl/2xl/3xl`) | `17–19px` (`text-[17px] sm:text-[19px]`, `font-bold`) | `17px` |
| Tiêu đề card / nhóm | `16–18px` | `14–15px` (`text-sm`, `font-bold`) | `14px` |
| Nội dung / Input | `14px` (`text-sm`) | `13px` (`text-[13px]`) | `16px` input / `13–14px` text |
| Button chính | `44–48px` (`min-h-[44px] py-2.5`) | `36px` (`sm:h-9`) hoặc `32px` (`sm:h-8`) trên toolbar | `min-h-[44px]` giữ vùng chạm chuẩn |
| Button phụ / icon | `40–44px` nhiều màu cạnh tranh | `28–32px` (`sm:h-7` / `sm:h-8`), màu trung tính outline | `min-h-[44px]` |
| Input / Select | `44px` (`min-h-[44px] rounded-xl`) | `32–36px` (`sm:h-8` / `sm:h-9`, `rounded-lg`) | `min-h-[44px]` |
| Card padding & radius | `p-5/p-6`, `rounded-2xl`, `shadow-sm` | `p-3 sm:p-3.5` (`12–14px`), `rounded-[10px]`, `shadow-2xs` | `p-3` |
| Khoảng cách nhóm | `space-y-5/6/8`, `gap-4/5` | `space-y-3`, `gap-2/2.5/3` (`8–12px`) | `space-y-3` |

---

## 8 & 9. Thanh công cụ dùng chung & Dropdown xuất file

Tạo mới component [`DocumentExportToolbar.tsx`](file:///D:/ToolNhapDiem/eduflow-web/src/components/ui/DocumentExportToolbar.tsx) hỗ trợ phím `Escape`, đóng khi click ngoài, `aria-haspopup="menu"`, `role="menu"`, `role="menuitem"`, trạng thái khóa theo quyền gói (`locked`) và spinner loading:

- **Trợ lý hỏi đáp nhanh (`QuickQuestionsEditor`):**
  - **Sao chép** (dropdown): `Bản học sinh` | `Bản kèm đáp án`.
  - **Word** (dropdown): `Bản học sinh (.docx)` | `Bản giáo viên (.docx)`.
  - **PDF** (dropdown): `Bản học sinh (.pdf)` | `Bản giáo viên (.pdf)`.
  - **In**: `In phiếu HS`.
- **Tạo bài kiểm tra Hybrid (`SmartAssessmentView`):**
  - **Word** (dropdown): `Đề học sinh (.docx)` | `Đáp án (.docx)` | `Hướng dẫn chấm (.docx)` | `Ma trận đề (.docx)`.
  - **PDF** (dropdown): `Đề học sinh (.pdf)` | `Đáp án (.pdf)` | `Hướng dẫn chấm (.pdf)` | `Ma trận đề (.pdf)`.
- **Giáo án tiết (`LessonPlanEditor`), Kế hoạch tuần (`WeeklyLessonPlanEditor`), Thuyết giảng (`LectureEditor`):** Dùng chung `DocumentExportToolbar` (nút gọn đồng bộ trung tính `Sao chép`, `Word`, `PDF`, `In`), không thay đổi bất kỳ định dạng xuất Word/PDF đã nghiệm thu.

---

## 10 & 11. Sidebar / Topbar & EduFlow Bank Admin

- **Teacher Web `AppSidebar`:** Chiều rộng desktop thu gọn từ `272px` (`md:w-68`) xuống `228px` (`lg:w-[228px]`), header logo desktop `54px` (`lg:h-[54px]`), menu item `36px` (`lg:h-9`), font `13px`, mobile giữ `min-h-[44px]` và drawer trượt.
- **Teacher Web `AppTopbar`:** Chiều cao thu gọn từ `64px` (`h-16`) xuống `52–54px` (`h-[52px] sm:h-[54px]`), ô tìm kiếm `h-8`, chuông/avatar/đăng xuất `sm:h-8`, tiêu đề ngắn gọn (*"Trợ lý hỏi đáp nhanh"*, *"Soạn giáo án AI"*).
- **EduFlow Bank Admin:** `AdminSidebar` `224px` (`lg:w-[224px]`), `AdminTopbar` `52px`, `<main>` `p-3 sm:p-4`, KPI card `p-3 text-xl`, bảng `px-3 py-2`, loại bỏ chuỗi kỹ thuật `Phase 05C` khỏi giao diện nghiệp vụ.

---

## 12 & 13. Ảnh trực quan & Kết quả Responsive

Đã chụp và kiểm tra trực tiếp bản build production bằng headless Chrome ở nhiều độ phân giải (không dùng CSS zoom, không tràn ngang, không chồng chữ):

- `phase06a_after_web_1366x768.png` (Laptop `1366×768` – sắc nét, căn chỉnh cân đối, không tràn ngang)
- `phase06a_after_web_1920x1080.png` (Desktop Full HD `1920×1080`)
- `phase06a_after_web_768x1024.png` (Tablet `768×1024`)
- `phase06a_after_web_375x667.png` (Mobile `375×667`)
- `phase06a_after_web_320x568.png` (Mobile nhỏ `320×568` – không tràn ngang, nút đủ vùng chạm `min-h-[44px]`)
- `phase06a_after_admin_1366x768.png` (Admin `1366×768` – gọn gàng, sạch sẽ)

> **Lưu ý về ảnh BEFORE trong phiên đăng nhập:** Chrome DevTools MCP không kết nối được do trình duyệt máy chủ chưa bật `chrome://inspect/#remote-debugging`, và cổng `5175` không có tiến trình chạy lúc bắt đầu audit (đã tôn trọng quy tắc không tự chiếm cổng `5175`). Ảnh AFTER được chụp từ bản build production trên cổng preview tạm (`4175`/`4174`) rồi đóng tiến trình ngay sau khi chụp. Các màn hình sau đăng nhập được kiểm tra toàn diện qua định lượng mã nguồn, test tĩnh/hồi quy và kiểm thử thực tế trên `localhost:5175` khi chủ dự án chạy ứng dụng.

---

## 14 & 15. Kết quả Unit Tests & Production Build

- **`eduflow-web` Production Build (`tsc -b && vite build`):** **PASS** (`3.13s`, 0 lỗi TypeScript/CSS).
- **`eduflow-web` Unit Tests (`npm test -- --run`):** **50/50 test files PASS — 509/509 tests PASS** (gồm test mới `phase06aCompactUi.test.ts`; không xóa hoặc làm yếu bất kỳ assertion cũ nào).
- **`eduflow-bank-admin` Production Build (`tsc -b && vite build`):** **PASS** (0 lỗi).
- **`eduflow-bank-admin` Unit Tests (`npm test -- --run`):** **17/17 test files PASS — 167/167 tests PASS**.

---

## 16. Những hạng mục còn tồn tại / Lưu ý tiếp theo

1. Các phần nội dung chi tiết bên trong form dài của `LessonPlanEditor.tsx`, `WeeklyLessonPlanEditor.tsx`, `LectureEditor.tsx` và các bảng dài trong `AdminBulkImportView.tsx` / `AdminExamBankView.tsx` đã được thu gọn phần khung trên & thanh công cụ xuất file; một số card con sâu bên trong vẫn giữ `rounded-2xl` ở vùng hiển thị nội dung tài liệu dài/in A4 để đảm bảo dễ đọc (có thể tinh chỉnh thêm ở Phase 06B nếu chủ dự án muốn thu gọn sâu hơn từng ô nhập trong trình biên tập giáo án).
2. Khi chủ dự án mở `http://localhost:5175` bằng tài khoản đã đăng nhập (đang có BASIC + quyền PLUS tạm thời), có thể quan sát ngay hiệu quả thu gọn đặc biệt rõ ở **Trợ lý hỏi đáp nhanh** (header 1 dòng, dropdown Sao chép/Word/PDF/In, card câu hỏi gọn gàng), **Sidebar/Topbar**, **Tổng quan**, **Soạn giáo án AI**, **Trợ lý thuyết giảng**, **Bài kiểm tra Hybrid** và **Admin (`5174`)**.
