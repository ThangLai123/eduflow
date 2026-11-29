# EDUFLOW V2 – KIẾN TRÚC TỔNG THỂ NỀN TẢNG TRỢ LÝ GIẢNG DẠY THEO GÓI (FREE – BASIC – PLUS)

**Tài liệu:** `docs/EDUFLOW_V2_ARCHITECTURE.md`  
**Phiên bản:** 2.0-phase-01 (Bản thiết kế kiến trúc – Chờ phê duyệt trước Phase 02)  
**Ngày lập:** 2026-11-20  
**Phạm vi:** Ứng dụng Giáo viên (`eduflow-web`), Ứng dụng Quản trị (`eduflow-bank-admin`), Supabase Backend (Auth, PostgreSQL, Storage, Edge Functions), Cổng thanh toán Việt Nam, AI Gateway.

---

## 1. TỔNG QUAN & ĐỊNH HƯỚNG SẢN PHẨM V2

### 1.1. Tầm nhìn mới
Chuyển đổi **EduFlow** từ bộ công cụ V1 gồm 3 phân hệ rời rạc (*Nhập điểm & Quản lý lớp*, *Tổng hợp & Phân tích*, *Ra đề & Ngân hàng*) thành:

> **EduFlow – Nền tảng trợ lý giảng dạy thông minh dành cho giáo viên từ Tiểu học đến THPT**, vận hành theo mô hình SaaS đăng ký sử dụng gồm 3 gói lũy tiến: **FREE – BASIC – PLUS**.

### 1.2. Nguyên tắc kiến trúc bất biến
1. **Bảo toàn 100% dữ liệu & công việc hiện có của giáo viên V1:** Không xóa tài khoản, hồ sơ, lớp học, danh sách học sinh, bảng điểm, ngân hàng câu hỏi, kho đề thi hay bản nháp đề cá nhân.
2. **Tái sử dụng tối đa hạ tầng đang chạy ổn định:** Dùng chung một dự án Supabase cho cả `eduflow-web` và `eduflow-bank-admin`; kế thừa cơ chế `auth.users`, `profiles`, `teacher_classes`, `class_students`, `exam_sets`, `question_bank`, `exam_papers`, `admin_users` + `public.is_admin()`.
3. **Kế thừa quyền lũy tiến (`FREE ⊂ BASIC ⊂ PLUS`):** Gói cao hơn tự động bao gồm toàn bộ quyền của gói thấp hơn.
4. **Zero-Trust ở Frontend:** Ẩn nút trên UI chỉ là trải nghiệm (UX); mọi kiểm soát quyền trả phí, hạn mức AI, giá tiền và kích hoạt gói bắt buộc thực thi ở **Server / Database (Edge Functions + PostgreSQL RLS/RPC)**.
5. **Chính xác sư phạm (Human-in-the-Loop):** Mọi nội dung do AI tạo ra (giáo án, kế hoạch tuần, nội dung thuyết giảng, câu hỏi nhanh, đề kiểm tra) đều bắt buộc ở trạng thái bản nháp (`draft`) để giáo viên rà soát, chỉnh sửa và xác nhận trước khi sử dụng; tuyệt đối không ghi đè dữ liệu gốc trong ngân hàng dùng chung hoặc bản đã lưu.

---

## 2. KẾT QUẢ AUDIT HIỆN TRẠNG EDUFLOW V1

### 2.1. Ứng dụng Giáo viên (`D:\ToolNhapDiem\eduflow-web`)
- **Stack:** React 19.2, TypeScript 6, Vite 8.3, Tailwind CSS 3.4, Supabase JS v2.118, Vitest 5.0 (hiện có 34 test suites / 400 tests pass).
- **Xác thực & Hồ sơ (`src/context/AuthContext.tsx`):**
  - Kết nối Supabase Auth thật + bảng `public.profiles` (có `education_level`: `primary` | `lower_secondary` | `upper_secondary`, `subject` chuẩn hóa theo cấp học).
  - Trigger `on_auth_user_created` tự khởi tạo bản ghi `profiles`.
  - *Điểm cần lưu ý:* Còn hàm `signInAsDemo` lưu phiên giả vào `localStorage` (`demo-teacher-001`, không phải UUID). Trong V2 cần tách rõ: tài khoản demo/local không được gọi API AI hay thanh toán.
- **Các phân hệ nghiệp vụ đang hoạt động ổn định:**
  1. **Nhập điểm nhanh & Quản lý lớp (`ClassAndGradingUnifiedView`, `GradingView`, `ClassManagementView`, `VoiceGradingPanel`, `ImageGradingPanel`):** Nhập 2 cột (Họ tên, Điểm) giữ nguyên chuỗi điểm, hỗ trợ bàn phím/giọng nói/OCR Tesseract.js, xuất Excel chuẩn `.xlsx` (`excelExporter.ts`), quản lý lớp/học sinh trên `teacher_classes` & `class_students`.
  2. **Tổng hợp & Phân tích (`AnalyticsView`, `multiExcelParser`, `pdfParser`, `schoolStatsCalculator`, `aiCommentaryGenerator`):** Đọc nhiều file Excel/PDF, thống kê theo Trường/Khối/Lớp, nhận xét tự động bằng bộ quy tắc thống kê (`generateRuleBasedCommentary` — chạy cục bộ 100%, không gọi LLM trả phí), xuất báo cáo Excel.
  3. **Ra đề & Ngân hàng (`ExamGradingView`, `ExamPracticeLibraryView`, `ManualQuestionPickerView`, `FinalizeExamUnifiedView`, `SavedExamsLibrary`, `QuestionBankManager`, `AILessonPlanWorkflowView`):** Tải file gốc đề thi từ Storage `eduflow-exam-vault`, tự tạo đề cá nhân từ ngân hàng câu hỏi (tự động lưu nháp qua `useExamDraftAutosave`, khóa lạc quan `updated_at`, snapshot câu hỏi bất biến trong `exam_sets`), xuất Word/PDF.
  4. **Góp ý & Phản hồi (`TeacherFeedbackView` + `teacherFeedbackService.ts`):** Đã kết nối bảng `public.teacher_feedback`.
- **Các thành phần còn thiếu hoặc đang ở mức khung (Scaffold):**
  - `src/components/scaffolds/LessonPlansView.tsx`: Hiện mới là màn hình khung tĩnh với 3 giáo án mẫu cứng, chưa gắn vào điều hướng chính và chưa có backend/DB lưu giáo án.
  - Chưa có chức năng tạo giáo án AI theo tiết, lập kế hoạch tuần, tạo nội dung thuyết giảng, tạo câu hỏi hỏi đáp nhanh, tạo đề kiểm tra nhanh theo chủ đề.
  - Chưa có mô hình Subscription, Entitlements, AI Quota, Pricing UI và Thanh toán.

### 2.2. Ứng dụng Quản trị (`D:\ToolNhapDiem\eduflow-bank-admin`)
- **Stack:** React + TypeScript + Vite + Tailwind CSS + Supabase JS (chạy độc lập trên máy quản trị, cổng `5174`).
- **Xác thực (`src/context/AdminAuthContext.tsx`):** Xác minh quyền chặt chẽ qua bảng `public.admin_users` bằng `auth.uid()`, tuyệt đối không tin `user_metadata.role`.
- **10 phân hệ hiện có:** Tổng quan, Nhập câu hỏi hàng loạt, Ngân hàng câu hỏi, Ngân hàng đề thi, Kiểm duyệt, Chương trình & SGK, Lịch sử nhập, Thống kê độ phủ, Quản lý góp ý, Cài đặt.
- **Thiếu cho V2:** Chưa có phân hệ quản lý gói đăng ký, theo dõi giáo viên theo gói, kiểm tra đơn hàng/giao dịch lỗi, theo dõi hạn mức AI (`ai_usage`) và lịch sử thay đổi gói.

### 2.3. Audit Bảo mật & Hạ tầng Backend AI Hiện tại (Phát hiện Trọng yếu)
1. **Điểm tốt:** Kiểm tra toàn bộ mã nguồn `eduflow-web/src` xác nhận **KHÔNG có biến `VITE_*` nào chứa AI API Key**; chỉ sử dụng `VITE_SUPABASE_URL` và `VITE_SUPABASE_ANON_KEY`.
2. **Lỗ hổng kiến trúc cần khắc phục trước Phase 03:**
   - `src/server/viteApiPlugin.ts` cung cấp `/api/generate-exam` và `/api/regenerate-question` **chỉ chạy trong Vite Dev Server**, không tồn tại khi triển khai static build lên Vercel Production (chưa có thư mục `api/` hay gọi trực tiếp Edge Functions).
   - `supabase/functions/generate-exam/index.ts` hiện có 4 thiếu sót nghiêm trọng:
     1. Không xác thực JWT người dùng (`supabase.auth.getUser()`).
     2. Không kiểm tra gói cước (`user_subscriptions` / `plan_features`).
     3. Không kiểm tra và ghi nhận hạn mức sử dụng (`ai_usage`).
     4. Chuyển nguyên `JSON.stringify(body)` vào Gemini mà chưa kiểm soát kích thước/cấu trúc prompt và đặt `Access-Control-Allow-Origin: "*"`.
   - `aiLessonPlanExamService.ts` hiện phân tích giáo án bằng heuristic/regex phía client và lọc câu hỏi từ ngân hàng câu hỏi (`sharedQuestionBankService`), chưa gọi AI sinh nội dung mới qua Edge Function chuẩn hóa.

---

## 3. KIẾN TRÚC TỔNG THỂ EDUFLOW V2

```mermaid
flowchart TD
    subgraph Client["Tầng Giao diện (Vercel / Local Admin)"]
        Web["eduflow-web (React + TS + Tailwind)\n- Landing + Pricing UI\n- Dashboard V2 & Feature Gates (UX)\n- FREE: Chấm điểm, Lớp, Phân tích\n- BASIC: Giáo án tiết & Kế hoạch tuần\n- PLUS: Thuyết giảng, Hỏi đáp, Đề nhanh, Ngân hàng"]
        Admin["eduflow-bank-admin (Máy quản trị)\n- Ngân hàng Câu hỏi & Đề thi\n- Quản trị Gói, Đơn hàng, AI Usage, Audit"]
    end

    subgraph Edge["Tầng Backend Bảo mật (Supabase Edge Functions)"]
        EntAPI["get-my-entitlements\n(Trả gói, quyền, quota thực tế)"]
        AIGW["ai-teaching-assistant\n(Auth -> Entitlement -> Quota -> Prompt -> LLM -> Log)"]
        PayCreate["create-payment-order\n(Đọc giá từ DB -> Tạo đơn -> QR/Link)"]
        PayHook["payment-webhook\n(Verify HMAC -> Idempotency -> Kích hoạt gói)"]
    end

    subgraph Data["Tầng Dữ liệu (Supabase Platform)"]
        Auth["Supabase Auth (auth.users)"]
        DB["Supabase PostgreSQL (RLS + RPC)\n- V1: profiles, teacher_classes, class_students,\n  exam_sets, question_bank, exam_papers, admin_users\n- V2: subscription_plans, plan_features, user_subscriptions,\n  payment_orders, payment_events, ai_usage,\n  teacher_materials, subscription_audit_log"]
        Storage["Supabase Storage\n- eduflow-exam-vault (Private)"]
    end

    subgraph External["Dịch vụ Bên ngoài (Server-to-Server Only)"]
        LLM["Gemini / LLM API\n(API Key trong Edge Secrets)"]
        PGW["Cổng thanh toán VN\n(PayOS / SePay VietQR / VNPay)"]
    end

    Web -->|JWT + RLS| Auth
    Web -->|Read/Write Own Data| DB
    Web -->|Signed URL| Storage
    Web -->|JWT Bearer| EntAPI
    Web -->|JWT Bearer| AIGW
    Web -->|JWT Bearer| PayCreate

    Admin -->|Admin JWT + is_admin()| DB
    Admin -->|Admin JWT| Storage

    EntAPI --> DB
    AIGW -->|Verify JWT, Plan, Quota| DB
    AIGW -->|Server Secret| LLM
    PayCreate -->|Read Server Price| DB
    PayCreate -->|API Secret| PGW
    PGW -->|Signed Webhook| PayHook
    PayHook -->|Atomic RPC + Audit| DB
```

---

## 4. TÁI CẤU TRÚC PHÂN HỆ & DASHBOARD V2

### 4.1. Cấu trúc điều hướng mới (Sidebar V2)
Tổ chức theo quy trình giảng dạy thực tế của giáo viên, hiển thị minh bạch nhóm tính năng theo gói mà không làm rối giao diện:

| Nhóm / Mục điều hướng | Phạm vi gói | Thành phần chức năng | Trạng thái Phase 01 |
|:---|:---:|:---|:---|
| **1. Tổng quan (Dashboard V2)** | Tất cả | Tóm tắt công cụ đang dùng, thẻ gói hiện tại, hạn mức AI (khi mở), tài liệu cá nhân gần đây, lối tắt nhanh. | Đang hoạt động (V1) – Lộ trình nâng cấp UI ở Phase 02/03 |
| **2. Nhập điểm & Quản lý lớp** | `FREE` | Nhập điểm nhanh (Bàn phím, Giọng nói, OCR), xuất Excel không ràng buộc lớp; Quản lý lớp, danh sách HS, import, liên kết sổ điểm. | **Đang hoạt động đầy đủ** |
| **3. Tổng hợp & Phân tích** | `FREE` | Nhập Excel/PDF, thống kê Trường/Khối/Lớp, nhận xét quy tắc, xuất báo cáo Excel. | **Đang hoạt động đầy đủ** |
| **4. Kế hoạch dạy học & Giáo án** | `BASIC` | Tạo giáo án theo tiết (AI dự thảo), Lập kế hoạch dạy học theo tuần, Kho giáo án cá nhân (auto-save, sửa, sao chép, xuất Word/PDF). | **Xây dựng mới ở Phase 03** (chưa hiện nút thao tác giả) |
| **5. Trợ lý Giảng dạy & Đánh giá** | `PLUS` | (A) Nội dung thuyết giảng; (B) Câu hỏi hỏi đáp nhanh; (C) Tạo đề kiểm tra nhanh theo mức độ nhận thức; (D) Ngân hàng câu hỏi & Đề thi có sẵn. | **Mục (D) & Ra đề đang hoạt động**; (A, B, C mới) xây ở Phase 04 |
| **6. Gói dịch vụ & Bảng giá** | Tất cả | Giới thiệu 3 gói FREE – BASIC – PLUS, ma trận quyền lợi, trạng thái gói hiện tại. | **Đã dựng Pricing UI tĩnh ở Phase 01** |
| **7. Góp ý & Cài đặt** | Tất cả | Góp ý giáo viên (`teacher_feedback`), cài đặt cấp học & môn giảng dạy. | **Đang hoạt động đầy đủ** |

### 4.2. Nguyên tắc thiết kế Dashboard V2
- **Đơn giản, sư phạm:** Dùng ngôn ngữ gần gũi với giáo viên (*Gói hiện tại*, *Công cụ đã mở khóa*, *Tính năng nâng cấp*, *Lượt trợ lý AI còn lại trong tháng*).
- **Tuyệt đối không lộ chi tiết kỹ thuật:** Không hiển thị tên bảng Database (`user_subscriptions`, `ai_usage`, `teacher_materials`), mã lỗi SQL hay JSON kỹ thuật lên giao diện giáo viên.
- **Trung thực trạng thái:** Tính năng chưa triển khai trong Phase 01 không được tạo nút bấm giả hay form không hoạt động; chỉ hiển thị rõ trạng thái lộ trình tại trang Bảng giá.

---

## 5. HỆ THỐNG PHÂN QUYỀN CHỨC NĂNG (FEATURE ENTITLEMENTS)

### 5.1. Kiến trúc 2 tầng dùng chung
Thay vì kiểm tra rời rạc kiểu `if (planName === 'PLUS')` tại từng component, toàn hệ thống dùng chung danh mục **Feature Code** cố định:

1. **Tầng Định nghĩa Cấu hình (`src/config/subscriptionPlans.ts`):**
   - Khai báo tập trung `SubscriptionPlanCode` (`'free' | 'basic' | 'plus'`), `FeatureCode`, cây kế thừa gói và hàm `planIncludesFeature(planCode, featureCode)`.
   - Phase 01: Chỉ dùng để hiển thị Pricing UI và làm nền tảng kiểm thử; **CHƯA khóa bất kỳ tính năng V1 nào**.
2. **Tầng Thực thi (Phase 02+):**
   - **Frontend Context (`EntitlementContext` / `useEntitlements`):** Tải snapshot quyền từ hàm RPC `public.rpc_get_my_entitlements()` sau khi đăng nhập. Cung cấp API thống nhất: `hasFeature(code)`, `currentPlan`, `expiresAt`, `aiQuotaRemaining`.
   - **Backend Enforcement (Edge Functions + DB RPC):** Mọi API tiêu tốn AI hoặc truy xuất tài nguyên trả phí đều gọi `public.fn_assert_feature_access(auth.uid(), 'feature_code')` ở tầng PostgreSQL trước khi xử lý.

### 5.2. Quy tắc bảo vệ tài khoản cũ & nâng/hạ gói
- Tài khoản đăng ký mới mặc định được gán gói `free` (thông qua thiết kế Phase 02, không cần chỉnh sửa trực tiếp dữ liệu cũ trong Phase 01).
- Khi gói hết hạn, tài khoản hạ về `free` nhưng **dữ liệu đã tạo (giáo án, thuyết giảng, đề cá nhân, câu hỏi riêng) luôn được giữ nguyên ở chế độ xem & xuất file**; chỉ tạm dừng quyền tạo mới nội dung thuộc gói cao hơn.

---

## 6. KIẾN TRÚC BACKEND AI BẢO MẬT

### 6.1. Nguyên tắc triển khai
- **Hạ tầng đề xuất:** **Supabase Edge Functions (Deno TypeScript)** cho toàn bộ tác vụ AI và thanh toán. Lý do: nằm cùng hệ sinh thái Supabase Auth/PostgreSQL, chia sẻ trực tiếp `SUPABASE_SERVICE_ROLE_KEY` và `GEMINI_API_KEY` trong Supabase Secrets, loại bỏ hoàn toàn phụ thuộc vào `viteApiPlugin.ts` (vốn không chạy trên Vercel Production), độ trễ thấp tại region Singapore.
- **Tuyệt đối không dùng `VITE_` cho khóa bí mật AI.**

### 6.2. Chuỗi xử lý chuẩn 9 bước cho mọi yêu cầu AI

```mermaid
sequenceDiagram
    actor GV as Giáo viên (eduflow-web)
    participant EF as Supabase Edge Function (ai-assistant)
    participant DB as PostgreSQL (RLS + RPC)
    participant LLM as Gemini API (Server Secret)

    GV->>EF: POST /functions/v1/ai-assistant (Bearer JWT + action + payload)
    EF->>DB: 1. Verify JWT -> lấy user_id (auth.uid)
    EF->>DB: 2. Kiểm tra gói active & feature_code tương ứng
    alt Không có quyền
        EF-->>GV: 403 FEATURE_LOCKED (Gợi ý nâng gói)
    end
    EF->>DB: 3. Kiểm tra & giữ chỗ hạn mức (rpc_reserve_ai_quota)
    alt Hết hạn mức ngày/tháng
        EF-->>GV: 429 QUOTA_EXCEEDED
    end
    EF->>EF: 4. Validate & sanitize input (độ dài, cấp học, môn học)
    EF->>LLM: 5. Gọi LLM với System Prompt GDPT 2018 + JSON Schema + Timeout 45s (retry tối đa 1 lần cho 5xx)
    alt Lỗi LLM / Timeout
        EF->>DB: Hoàn trả hạn mức đã giữ chỗ + ghi log status='failed'
        EF-->>GV: 502 AI_PROVIDER_ERROR (Thông báo thân thiện)
    end
    EF->>EF: 6. Validate cấu trúc JSON đầu ra
    EF->>DB: 7. Ghi nhận ai_usage (tokens, cost_estimate, status='succeeded') + Lưu bản nháp teacher_materials (nếu yêu cầu)
    EF-->>GV: 200 OK (Draft có cấu trúc + quota còn lại)
```

### 6.3. Kiểm soát chi phí & An toàn nội dung
- **Giới hạn độ dài đầu vào:** Cắt/kiểm tra `max_input_chars` theo từng tác vụ (ví dụ: tên bài <= 200 ký tự, yêu cầu cần đạt <= 2.000 ký tự, nội dung bài học tham chiếu <= 12.000 ký tự).
- **Giới hạn đầu ra (`maxOutputTokens`):** Đặt trần cứng theo tác vụ (Câu hỏi hỏi đáp nhanh: 1.500 tokens; Giáo án 1 tiết: 3.500 tokens; Kế hoạch tuần: 4.500 tokens; Thuyết giảng: 4.000 tokens).
- **Chọn model tối ưu chi phí:** Ưu tiên `gemini-2.5-flash` (hoặc model flash tương đương) cho phần lớn tác vụ sư phạm để kiểm soát chi phí/lượt ở mức thấp, dễ cân đối giá bán BASIC/PLUS tại thị trường Việt Nam.
- **Phạm vi PLUS – Thuyết giảng:** Giai đoạn đầu tập trung sinh nội dung thuyết giảng có cấu trúc (dàn ý, nội dung từng phần, ví dụ minh họa, hoạt động tương tác, kịch bản lời giảng) và cho phép chỉnh sửa/lưu. Xuất **PowerPoint (`.pptx`)** và **tạo Audio đọc lời giảng (TTS)** được tách thành hạng mục đánh giá riêng (Phase sau) để tránh phình chi phí và đảm bảo chất lượng thực tế.

---

## 7. KIẾN TRÚC THANH TOÁN ĐỘC LẬP (THỊ TRƯỜNG VIỆT NAM)

### 7.1. Đánh giá phương án cổng thanh toán phù hợp tại Việt Nam

| Cổng thanh toán | Điểm mạnh cho tệp Giáo viên VN | Hạn chế cần lưu ý | Khuyến nghị triển khai |
|:---|:---|:---|:---|
| **PayOS (VietQR tự động)** | Giáo viên quét mã VietQR bằng mọi app ngân hàng VN trong 5 giây; đối soát webhook tức thì; phí rất thấp; đăng ký cá nhân/hộ kinh doanh/doanh nghiệp đều linh hoạt; có SDK/HMAC chuẩn. | Không hỗ trợ thẻ Visa/Mastercard quốc tế. | **Ưu tiên số 1 cho giai đoạn đầu** |
| **SePay (VietQR Banking)** | Tích hợp trực tiếp tài khoản ngân hàng thực, webhook nhanh, chi phí cố định thấp, dễ đối soát. | Cần cấu hình nội dung chuyển khoản chính xác theo mã đơn; không hỗ trợ ví/thẻ quốc tế. | **Phương án thay thế ngang hàng PayOS** |
| **VNPay / MoMo** | Độ tin cậy thương hiệu cao, hỗ trợ ATM nội địa, ví MoMo, thẻ quốc tế. | Thủ tục pháp nhân doanh nghiệp chặt chẽ hơn, phí giao dịch ~1.1%–2.5%, thời gian xét duyệt lâu hơn. | **Bổ sung giai đoạn mở rộng quy mô** |

### 7.2. Luồng thanh toán bảo mật (Payment State Machine)

```mermaid
sequenceDiagram
    actor GV as Giáo viên (Frontend)
    participant CreateFn as Edge Function: create-payment-order
    participant DB as PostgreSQL (payment_orders / events / subscriptions)
    participant Gateway as Cổng thanh toán (PayOS / VNPay)
    participant HookFn as Edge Function: payment-webhook

    GV->>CreateFn: Chọn plan_code + billing_cycle (KHÔNG gửi giá)
    CreateFn->>DB: Đọc giá chính thức từ subscription_plans (is_active=true)
    CreateFn->>DB: Tạo payment_orders (status='pending', order_code unique, amount_vnd)
    CreateFn->>Gateway: Tạo link/QR thanh toán kèm order_code & amount_vnd
    CreateFn-->>GV: Trả checkout_url / qr_data + order_code

    GV->>Gateway: Quét VietQR / Thanh toán
    Gateway-->>GV: Redirect về ?order=EF2026... (CHỈ hiển thị "Đang xác nhận giao dịch")

    Gateway->>HookFn: POST Webhook + Chữ ký HMAC
    HookFn->>HookFn: 1. Kiểm tra chữ ký HMAC (reject 401 nếu sai)
    HookFn->>DB: 2. Ghi payment_events với UNIQUE(provider, provider_event_id)
    alt Sự kiện đã xử lý (Duplicate Webhook)
        HookFn-->>Gateway: 200 OK (Idempotent no-op)
    end
    HookFn->>DB: 3. Gọi RPC rpc_complete_payment_order(order_code, paid_amount, event_id)
    Note over DB: Kiểm tra order.status='pending' AND paid_amount = order.amount_vnd<br/>-> Cập nhật order='paid'<br/>-> Kích hoạt/cộng dồn user_subscriptions<br/>-> Ghi subscription_audit_log
    HookFn-->>Gateway: 200 OK

    GV->>DB: Poll / Realtime thấy order='paid' -> Refresh entitlements -> Mở khóa gói!
```

### 7.3. Quy tắc bảo mật thanh toán bắt buộc
1. **Server-derived pricing:** Giá luôn lấy từ bảng `public.subscription_plans` phía server; bỏ qua mọi giá trị tiền do client gửi lên.
2. **Webhook Verification & Idempotency:** Xác thực chữ ký mật mã (HMAC-SHA256) bằng secret lưu trong Supabase Edge Secrets; chống xử lý lặp bằng ràng buộc `UNIQUE(provider, provider_event_id)` trên bảng `payment_events`.
3. **Amount & Order Matching:** Chỉ kích hoạt gói khi `paid_amount === payment_orders.amount_vnd` và đơn đang ở trạng thái `pending`. Nếu lệch tiền → chuyển đơn sang `mismatch_review` để Admin kiểm tra, không kích hoạt tự động.
4. **No Return-URL Activation:** Trang return URL chỉ dùng để hiển thị trạng thái chờ đối soát và gọi API kiểm tra trạng thái đơn từ DB, tuyệt đối không đổi trạng thái thanh toán từ frontend.

---

## 8. TÍCH HỢP QUẢN LÝ GÓI VÀO EDUFLOW BANK ADMIN

Ứng dụng `eduflow-bank-admin` sẽ được mở rộng thêm một nhóm menu **Quản trị Gói & Doanh thu** (triển khai từ Phase 03/04, chưa dựng UI trong Phase 01), giữ nguyên cơ chế xác thực `public.admin_users`:

1. **Quản lý Gói dịch vụ (`AdminPlansView`):** Xem cấu hình 3 gói, chỉnh sửa mô tả/hạn mức/trạng thái mở bán qua RPC có audit log.
2. **Giáo viên & Gói đang dùng (`AdminSubscriptionsView`):** Lọc tài khoản theo gói (`free` / `basic` / `plus`), trạng thái (`active` / `expired` / `grace`), ngày hết hạn; cho phép Admin cấp/gia hạn/điều chỉnh gói thủ công (VD: tài trợ trường học, xử lý sự cố) thông qua RPC bắt buộc nhập **lý do** và ghi `subscription_audit_log`.
3. **Đơn hàng & Đối soát Thanh toán (`AdminPaymentsView`):** Xem danh sách `payment_orders`, lọc giao dịch lỗi (`failed`, `mismatch_review`), xem nhật ký webhook `payment_events`. **Cấm tuyệt đối** nút sửa trực tiếp số tiền/trạng thái trên bảng thanh toán; mọi xử lý bù trừ phải tạo bản ghi đối soát kèm audit log.
4. **Theo dõi Hạn mức AI (`AdminAiUsageView`):** Thống kê tổng lượt AI theo ngày/tháng, top tác vụ tiêu tốn token, tỷ lệ lỗi LLM, cảnh báo chi phí vượt ngưỡng.

---

## 9. LỘ TRÌNH CHUYỂN ĐỔI AN TOÀN TỪ V1 SANG V2

| Giai đoạn | Mục tiêu chính | Thay đổi DB Production? | Khóa chức năng V1? | Điều kiện qua bước tiếp theo |
|:---|:---|:---:|:---:|:---|
| **Phase 01 (Hiện tại)** | Audit mã nguồn, thiết kế Kiến trúc, Ma trận gói, Thiết kế DB, dựng Pricing UI tĩnh (không thanh toán). | **KHÔNG** | **KHÔNG** | Chủ dự án duyệt 3 tài liệu thiết kế & Pricing UI, chốt giá/hạn mức AI. |
| **Phase 02 (Nền tảng DB & Entitlements)** | Chạy migration additive tạo bảng gói/quyền/AI usage/tài liệu; backfill an toàn user cũ sang `free` (hoặc gói chuyển tiếp); triển khai `useEntitlements` ở chế độ đọc (chưa khóa cứng). | Có (chỉ CREATE TABLE / ADD, không DROP) | **KHÔNG** | Xác minh RLS & 0 lỗi hồi quy trên toàn bộ tính năng V1. |
| **Phase 03 (Backend AI Gateway + Gói BASIC)** | Xây Edge Function `ai-teaching-assistant` có auth+quota; xây phân hệ **Giáo án theo tiết**, **Kế hoạch dạy học theo tuần**, **Quản lý giáo án cá nhân** (auto-save, Word/PDF). | Có (nếu bổ sung `material_versions`) | Chỉ áp kiểm soát cho tính năng BASIC mới | Kiểm thử đầu-cuối AI Gateway + xuất Word/PDF giáo án. |
| **Phase 04 (Gói PLUS + Admin Subscriptions)** | Xây **Nội dung thuyết giảng**, **Câu hỏi hỏi đáp nhanh**, **Tạo đề kiểm tra nhanh**; tích hợp quản trị gói/AI usage vào `eduflow-bank-admin`. | Nhỏ (thêm feature codes nếu cần) | Bật feature gate cho tính năng PLUS mới | Kiểm thử tải & chi phí token AI. |
| **Phase 05 (Thanh toán thật & Go-Live Thương mại)** | Tích hợp PayOS/SePay VietQR webhook thật; bật chuyển đổi chính thức các tính năng V1 thuộc nhóm PLUS theo chính sách Grandfathering đã thông báo trước cho giáo viên. | Không thay đổi cấu trúc lớn | Bật khóa chính thức theo gói (vẫn giữ Read/Export dữ liệu cũ) | Kiểm thử sandbox thanh toán, idempotency webhook, rollback drill. |
