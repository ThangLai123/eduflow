# EDUFLOW V2 – PHASE 06C: BÁO CÁO HOÀN THIỆN HỆ THỐNG KINH DOANH, QUẢN LÝ KHÁCH HÀNG & CHUẨN BỊ PHÁT HÀNH

**Ngày hoàn thành:** 26/11/2026  
**Nhánh phát triển:** `feature/eduflow-v2-subscriptions`  
**Workspace Web:** `D:\ToolNhapDiem\eduflow-web` (`http://localhost:5175` – HTTP 200)  
**Workspace Admin:** `D:\ToolNhapDiem\eduflow-bank-admin` (`http://localhost:5174` – HTTP 200, nội bộ – không public)  
**Supabase Production:** `xjwzlynfkjnzuwuwgvgt` (chỉ đọc – giữ nguyên gói BASIC đã mua & không thay đổi schema)  
**Tài liệu liên quan:**
- [EDUFLOW_V2_PHASE06D_RELEASE_CHECKLIST.md](file:///D:/ToolNhapDiem/eduflow-web/docs/EDUFLOW_V2_PHASE06D_RELEASE_CHECKLIST.md)
- [EDUFLOW_V2_PHASE06B_OPTIMIZATION_REPORT.md](file:///D:/ToolNhapDiem/eduflow-web/docs/EDUFLOW_V2_PHASE06B_OPTIMIZATION_REPORT.md)
- [EDUFLOW_V2_OPERATING_COST_MODEL.md](file:///D:/ToolNhapDiem/eduflow-web/docs/EDUFLOW_V2_OPERATING_COST_MODEL.md)
- [EDUFLOW_V2_BACKUP_AND_RECOVERY_GUIDE.md](file:///D:/ToolNhapDiem/eduflow-web/docs/EDUFLOW_V2_BACKUP_AND_RECOVERY_GUIDE.md)

> **Tuyên bố trạng thái phát hành (Trung thực):** EduFlow V2 đã hoàn thiện hệ thống kinh doanh, quản lý khách hàng, chính sách dự thảo, tối ưu kỹ thuật và đóng được **4/6 Release Blockers kỹ thuật cục bộ** từ Phase 06B (Responsive 9 viewport Chrome thật, Subscription SQL Transaction, Backup/Restore cục bộ, Migration 12 `EXPLAIN` & Rollback). Tuy nhiên, **CHƯA tuyên bố Production Ready để mở bán đại trà** vì vẫn còn các Release Blockers cần Chủ dự án thực hiện/phê duyệt (chi tiết Mục 20–21).

---

## 1. TRẠNG THÁI SUBSCRIPTION & BẢO TOÀN GÓI ĐÃ THANH TOÁN

Xác minh trực tiếp bằng truy vấn chỉ đọc (`--read-only`) trên Production `xjwzlynfkjnzuwuwgvgt` ngày `26/11/2026`:
- **Gói BASIC gốc đã thanh toán (`99.000 VND`, đơn `EDF-20261125-5959BC`):**
  - `id`: `9784506c-c05a-4181-910c-bf0c36ad9922` · `status`: `active` · `billing_cycle`: `monthly` · `source`: `payment`
  - `started_at`: `2026-11-25 16:51:34.756343+00` (`25/11/2026 23:51` VN)
  - `expires_at`: `2026-12-25 16:51:34.756343+00` (**`25/12/2026 23:51` VN**)
  - `updated_at`: `2026-11-25 16:51:34.756343+00` (**nguyên vẹn 100%, không hề bị ghi đè**)
- **Quyền PLUS tạm thời kiểm thử 48 giờ (Migration 11):**
  - `id`: `853fe752-7ed4-47eb-ae74-2b891a7f603b` · `override_plan_code`: `plus` · `revoked_at`: `null`
  - `starts_at`: `2026-11-26 03:52:57+00` · `expires_at`: `2026-11-28 03:52:57+00` (**`10:52:57 ngày 28/11/2026` VN**)
- **Bảng giá & Hạn mức AI thương mại:** Giữ nguyên tuyệt đối từ Database (`FREE 0`, `BASIC 99k/199k/899k – 8/40`, `PLUS 199k/399k/1.899k – 25/180`), `is_purchasable = false`.

---

## 2. GIA HẠN, HẾT HẠN & HẠN MỨC AI

- **Mua mới (`FREE → BASIC/PLUS`):** Tự động kích hoạt sau khi `payment-webhook` / `payment-status` xác minh thanh toán `paid` từ payOS.
- **Gia hạn cùng gói (`1 tháng / 3 tháng / 12 tháng`):**
  - Còn hạn: `expires_at mới = expires_at hiện tại + số tháng lịch` (cộng nối tiếp, không mất ngày đã trả tiền).
  - Đã hết hạn: tính từ thời điểm kích hoạt mới.
  - Chống kích hoạt trùng (idempotent): bảng `subscription_order_activations` có khóa duy nhất trên `payment_order_id` — gọi lại nhiều lần không cộng trùng ngày.
- **Hết hạn tự động:** Hàm DB `fn_v2_resolve_effective_entitlement(uuid)` tự động rơi về `FREE` ngay khi `expires_at <= now()`, không phụ thuộc Admin hay thao tác đăng xuất; toàn bộ tài liệu cũ giữ nguyên để xem/xuất, chỉ chặn tạo AI mới ngoài quyền.
- **Hiển thị trên Trang Gói của tôi ([MySubscriptionPanel.tsx](file:///D:/ToolNhapDiem/eduflow-web/src/components/MySubscriptionPanel.tsx)):**
  - Bổ sung rõ thời điểm làm mới hạn mức AI (`00:00 giờ VN` cho lượt ngày, `ngày 01 hàng tháng` cho lượt tháng, `mỗi tác vụ 1 đơn vị`, không tự reset khi gia hạn).
  - Nút **Hỗ trợ** dẫn thẳng sang Trung tâm Hỗ trợ & Phản hồi, giữ nguyên cảnh báo hết hạn `7 ngày / 3 ngày / 1 ngày / đã hết hạn` và thông báo không tự động trừ tiền ngân hàng.

---

## 3. PHƯƠNG ÁN NÂNG CẤP (BASIC → PLUS) & HẠ GÓI (PLUS → BASIC) – CHỜ PHÊ DUYỆT

*Lưu ý: Chưa tự triển khai thu tiền nâng cấp giữa kỳ khi Chủ dự án chưa chọn phương án.*

### A. Nâng cấp BASIC → PLUS khi BASIC còn hạn

| Tiêu chí | Phương án 1: Nâng cấp ngay & khấu trừ giá trị BASIC còn lại (Proration) | Phương án 2: Đặt lịch PLUS bắt đầu sau khi BASIC hết hạn (Deferred Upgrade) |
|---|---|---|
| **Ví dụ thực tế** | GV mua BASIC 1 tháng (`99.000 VND`, 30 ngày). Sau 10 ngày còn 20 ngày (`20/30 × 99.000 = 66.000 VND`). Muốn lên PLUS 1 tháng (`199.000 VND`): số tiền cần bù = `199.000 - 66.000 = 133.000 VND`, hiệu lực PLUS 30 ngày ngay lập tức. | GV mua BASIC 1 tháng (`99.000 VND`), ngày hết hạn `25/12/2026`. Đăng ký PLUS 1 tháng (`199.000 VND`) thanh toán đủ `199.000 VND`; gói PLUS tự động có hiệu lực từ `25/12/2026` đến `25/01/2027`. |
| **Ưu điểm** | Giáo viên dùng được PLUS ngay lập tức; trải nghiệm mượt mà, tăng tỷ lệ chuyển đổi. | Logic thanh toán, hóa đơn và kế toán đơn giản nhất; giá đơn hàng luôn khớp bảng giá cố định; không tranh cãi làm tròn ngày lẻ. |
| **Nhược điểm** | Phức tạp khi tính proration với gói 3 tháng/12 tháng (`199k`/`899k`); cần kiểm soát biên tối thiểu (ví dụ không cho chênh lệch < 10.000 VND); phức tạp hơn khi hoàn tiền. | Giáo viên đang dùng BASIC 3 tháng/12 tháng phải chờ hết hạn mới có PLUS (kém linh hoạt). |
| **Khuyến nghị** | Triển khai ở giai đoạn sau (Phase 07) sau khi chốt công thức làm tròn đến `1.000 VND` & bảng quy đổi giá trị ngày còn lại. | **Phù hợp giai đoạn mở bán đầu tiên** (hoặc cho phép liên hệ hỗ trợ chuyển đổi thủ công có kiểm soát). |

### B. Hạ gói (PLUS → BASIC)
- **Nguyên tắc bắt buộc:** KHÔNG hạ PLUS xuống BASIC ngay lập tức khi PLUS còn thời hạn đã thanh toán để tránh làm mất quyền lợi khách hàng.
- **Hiện tại:** Hướng dẫn giáo viên tiếp tục sử dụng hết thời hạn PLUS, sau đó chủ động đăng ký chu kỳ BASIC mới khi PLUS hết hạn.

---

## 4. QUẢN LÝ KHÁCH HÀNG & QUYỀN DÙNG THỬ TRONG ADMIN

- **Nâng cấp Danh sách giáo viên & Chi tiết khách hàng ([AdminBusinessManagementView.tsx](file:///D:/ToolNhapDiem/eduflow-bank-admin/src/components/views/AdminBusinessManagementView.tsx), [adminCommerceService.ts](file:///D:/ToolNhapDiem/eduflow-bank-admin/src/services/adminCommerceService.ts)):**
  - Đầy đủ bộ lọc: gói (`FREE / BASIC / PLUS`) + trạng thái (`Đang hoạt động / Dùng thử / Sắp hết hạn ≤7 ngày / Đã hết hạn`), tìm kiếm tên/email, phân trang phía server (`admin_list_teacher_subscriptions`).
  - Bổ sung **Modal Chi tiết giáo viên (`fetchTeacherDetailForAdmin`)** hiển thị: thông tin tài khoản, gói hiệu lực, tổng tiền giao dịch đã xác minh, lịch sử Subscription, lịch sử Đơn hàng, 30 lượt AI Usage gần nhất, lịch sử Hỗ trợ (`teacher_feedback`), Audit Log và hộp quản lý **Thu hồi quyền tạm thời** có lý do bắt buộc.
  - **Bảo vệ quyền riêng tư tuyệt đối:** Đã có unit test xác minh `fetchTeacherDetailForAdmin` **KHÔNG BAO GIỜ** truy vấn `class_students`, `teacher_classes` hay nội dung `teacher_materials`, và không lộ mật khẩu/JWT/API Key.
- **Quyền dùng thử tạm thời (Migration 11):** Giữ nguyên toàn bộ giới hạn bảo mật (`<= 48 giờ`, cấm self-grant, cấm ghi đè gói đã thanh toán, không tính doanh thu, ghi Audit Log).

---

## 5. DASHBOARD KINH DOANH & ĐỐI SOÁT THANH TOÁN

- **Dashboard Kinh doanh theo kỳ (`fetchBusinessPeriodAnalytics`):**
  - Hỗ trợ đầy đủ 5 bộ lọc: **Hôm nay / 7 ngày / 30 ngày / Tháng này / Khoảng thời gian tùy chọn**.
  - Hiển thị số liệu thực tế: Tổng giáo viên, Đăng ký mới trong kỳ, Cơ cấu FREE / BASIC / PLUS / Dùng thử (kèm biểu đồ thanh Compact UI không tăng bundle JS), Đơn thành công / Chờ TT / Đã hủy / Cần đối soát, **Tiền thu thực tế đã xác minh (Cash Collected)** và **Chi phí AI ước tính trong kỳ**.
  - Phân tách minh bạch **Tiền thu thực tế** với **Doanh thu kế toán / định kỳ ước tính**; unit test xác nhận tuyệt đối không tính đơn `pending`, `cancelled`, `expired` hay gói dùng thử vào doanh thu.
- **Đối soát thanh toán:** Giữ chặt nguyên tắc không cho Admin tự đánh dấu `paid` tại frontend; hỗ trợ đối soát lại từ payOS (`payment-status` `forceSync: true`), ghi chú đối soát, xem `payment_events` đã lọc bí mật, và `Thử kích hoạt lại gói` (`retry_activation`) cho đơn `paid` bị `activation_failed`.

---

## 6. CHÍNH SÁCH DỊCH VỤ & DỰ THẢO HOÀN TIỀN (6 TÀI LIỆU)

Đã xây dựng trọn bộ 6 tài liệu dự thảo trong [PolicyCenterModal.tsx](file:///D:/ToolNhapDiem/eduflow-web/src/components/legal/PolicyCenterModal.tsx), truy cập được từ cả Footer Landing Page lẫn Trung tâm Hỗ trợ trong Dashboard:
1. **Điều khoản sử dụng**
2. **Chính sách quyền riêng tư**
3. **Chính sách thanh toán**
4. **Chính sách hủy và hoàn tiền** (phân biệt thanh toán trùng, sai số tiền, đã trả tiền nhưng không kích hoạt được, hủy tự nguyện khi chưa/đã dùng AI, sự cố hệ thống kéo dài — KHÔNG cam kết hoàn tiền vô điều kiện, để trống điều kiện cụ thể chờ Chủ dự án duyệt)
5. **Chính sách sử dụng AI**
6. **Chính sách lưu trữ và bảo vệ dữ liệu học sinh**

- **Tham chiếu pháp luật Việt Nam đối chiếu ngày 26/11/2026:**
  - **Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15** (thông qua 26/06/2025, hiệu lực **01/01/2026**, nâng cấp từ **Nghị định 13/2023/NĐ-CP**) — đặc biệt yêu cầu nghiêm ngặt đối với **dữ liệu trẻ em/học sinh dưới 16 tuổi**.
  - **Luật Bảo vệ quyền lợi người tiêu dùng số 19/2023/QH15** (hiệu lực 01/07/2024).
  - **Nghị định 52/2013/NĐ-CP & 85/2021/NĐ-CP** về Thương mại điện tử.
  - **Nghị định 123/2020/NĐ-CP, Nghị định 70/2025/NĐ-CP & 254/2026/NĐ-CP** về Hóa đơn, chứng từ điện tử.
- **Tính trung thực:** Gắn nhãn rõ **"Bản dự thảo – Chờ Chủ dự án phê duyệt"**, không bịa mã số thuế, pháp nhân, địa chỉ, số điện thoại hay email hỗ trợ; không tự tuyên bố đã tuân thủ đầy đủ pháp luật trước khi có tư vấn pháp lý.

---

## 7. CHÍNH SÁCH BẢO VỆ DỮ LIỆU HỌC SINH & GEMINI DATA TERMS

- **Dữ liệu học sinh đang lưu:** Danh sách lớp (`teacher_classes`) và họ tên/mã số/điểm số học sinh (`class_students`), cách ly tuyệt đối theo `auth.uid()` qua RLS trên `25/25` bảng `public`.
- **Dữ liệu gửi sang Google Gemini:** Xác minh toàn bộ payload Edge Function `ai-teaching-assistant` chỉ gửi thông tin chuyên môn (cấp học, lớp, môn, bộ sách, tên bài, mục tiêu sư phạm) — **TUYỆT ĐỐI KHÔNG gửi danh sách học sinh, điểm số hay PII học sinh sang Gemini**.
- **Điều khoản dữ liệu Google Gemini API (đối chiếu 26/11/2026):**
  - **Free Tier:** Google được phép dùng prompt/output để huấn luyện mô hình & có nhân sự duyệt -> **CẤM dùng cho môi trường thương mại**.
  - **Paid Tier (Google Cloud Billing):** Google cam kết **KHÔNG** dùng prompt/response để huấn luyện mô hình (chỉ lưu log mã hóa ngắn hạn phục vụ phòng chống lạm dụng).
- **Hạng mục cần tư vấn pháp lý trước khi mở bán:** Nghĩa vụ hồ sơ đánh giá tác động xử lý dữ liệu cá nhân (DPIA) & cơ chế đồng ý đối với dữ liệu học sinh dưới 16 tuổi theo Luật 91/2025/QH15, thông báo website TMĐT và quy trình xuất hóa đơn điện tử theo Nghị định 70/2025/NĐ-CP.

---

## 8. ĐĂNG KÝ, ĐĂNG NHẬP, HƯỚNG DẪN GIÁO VIÊN MỚI, LANDING PAGE, HỖ TRỢ & THÔNG BÁO

- **Xác thực ([authErrorUx.ts](file:///D:/ToolNhapDiem/eduflow-web/src/utils/authErrorUx.ts), [AuthContext.tsx](file:///D:/ToolNhapDiem/eduflow-web/src/context/AuthContext.tsx), [ProfileModal.tsx](file:///D:/ToolNhapDiem/eduflow-web/src/components/ProfileModal.tsx)):** Chuẩn hóa toàn bộ lỗi Supabase Auth sang tiếng Việt dễ hiểu; bổ sung chức năng **Đổi mật khẩu** ngay trong hồ sơ; giữ nguyên quy tắc cấp học (Tiểu học không bắt buộc 1 môn; THCS/THPT chọn môn phù hợp).
- **Hướng dẫn giáo viên mới & Thông báo trong ứng dụng ([OverviewDashboard.tsx](file:///D:/ToolNhapDiem/eduflow-web/src/components/OverviewDashboard.tsx), [inAppNotifications.ts](file:///D:/ToolNhapDiem/eduflow-web/src/utils/inAppNotifications.ts)):**
  - Checklist khởi đầu nhanh theo đúng gói (`FREE / BASIC / PLUS`) kèm nút **"Bỏ qua hướng dẫn"** lưu trong `localStorage`, không tạo dữ liệu giả.
  - Thanh thông báo gọn nhẹ chống trùng lặp (sắp hết hạn, hết hạn, AI ≥80%/hết lượt, Admin đã phản hồi hỗ trợ), có nút ẩn bền vững theo `userId`.
- **Trung tâm Hỗ trợ ([TeacherFeedbackView.tsx](file:///D:/ToolNhapDiem/eduflow-web/src/components/TeacherFeedbackView.tsx)):** Tận dụng bảng `teacher_feedback`, bổ sung khối FAQ nhanh, nút điền mẫu **Hỗ trợ thanh toán** và nút mở **Chính sách & Điều khoản**. Không cam kết 24/7, không bịa hotline.
- **Landing Page ([PublicLandingView.tsx](file:///D:/ToolNhapDiem/eduflow-web/src/components/PublicLandingView.tsx)):** Nâng cấp với huy hiệu *"EduFlow – Trợ lý số dành cho giáo viên"*, nút *"Bắt đầu miễn phí"* + *"Xem các gói dịch vụ"*, 6 thẻ chức năng (3 lõi FREE + 3 trợ lý AI BASIC/PLUS), bảng giá 1m/3m/1y lấy từ cấu hình chính thức, 7 câu hỏi FAQ dạng accordion và Footer liên kết đủ 6 tài liệu chính sách dự thảo. Không có đánh giá giả, không có số giáo viên giả, không tuyên bố AI chính xác tuyệt đối.

---

## 9. ĐÓNG CÁC RELEASE BLOCKERS KỸ THUẬT CỤC BỘ TỪ PHASE 06B

### A. Responsive Audit 9 Viewport trên Chrome độc lập (Đã ĐÓNG Blocker #1!)
- Chạy bằng Chrome Headless độc lập (`--headless=new --remote-debugging-port=9341 --user-data-dir=<temp>`) **không cần bật remote debugging trên Chrome cá nhân**.
- **Lỗi nghiêm trọng đã phát hiện & sửa triệt để nhờ chạy Chrome thật:** Phát hiện lỗi React Rules of Hooks (`useMemo` đặt sau `if (loading) return`) trong `src/App.tsx` làm phát sinh `1 console error / 1 page error`. Đã di chuyển `useMemo` lên trước `if (loading)` và chạy lại xác nhận **`0 console errors`, `0 page errors`**.
- **Kết quả đo 9/9 viewport (`320×568`, `375×667`, `390×844`, `414×896`, `768×1024`, `1024×768`, `1280×720`, `1366×768`, `1920×1080`):**
  - **EduFlow Web (`http://localhost:5175/`):** **9/9 PASS**, `overflowPx = 0` trên mọi viewport, `consoleErrors = 0`, `pageErrors = 0`, `DCL = 328 ms`, `Load = 330 ms`. Ảnh chụp thật đã kiểm tra trực quan: `phase06c_web_320x568.png`, `phase06c_web_375x667.png`, `phase06c_web_768x1024.png`, `phase06c_web_1366x768.png`, `phase06c_web_1920x1080.png`.
  - **EduFlow Bank Admin (`http://localhost:5174/`):** **9/9 PASS**, `overflowPx = 0` trên mọi viewport, `consoleErrors = 0`, `pageErrors = 0`, `DCL = 357 ms`, `Load = 358 ms`. Ảnh chụp thật: `phase06c_admin_1366x768.png`.

### B. Subscription Transaction, Migration 11, Backup/Restore & Migration 12 trên PostgreSQL cục bộ biệt lập (`PGlite / PostgreSQL 19.0`) (Đã ĐÓNG Blockers #3, #4, #5!)
1. **Subscription Lifecycle & RLS (`run_pg_tests.mjs` — `TX_EXIT=0`):** **12/12 assertions PASS** (mua mới, gia hạn nối tiếp theo tháng lịch 1/3/12 tháng, chống kích hoạt trùng idempotent, mismatch review, audit log, RLS isolation, Teacher/Admin RPCs).
2. **Temporary Overrides Migration 11 (`test_migration11.mjs` — `M11_EXIT=0`):** **6/6 kịch bản PASS** (chặn self-grant/non-admin/>48h, hết hạn tự rơi về BASIC không mất hạn gốc, rơi về FREE sạch khi cả 2 hết hạn, in-flight AI finalize an toàn).
3. **Diễn tập Backup & Restore cục bộ (`verify_backup_restore.mjs` — `RESTORE_EXIT=0`):** Phục hồi trực tiếp từ bộ dump Production (`prod_public_schema_20261126.sql` `210.708 B`, `prod_public_data_20261126.sql` `60.214 B`, `prod_public_20261126.dump` `289.723 B`) vào PostgreSQL cục bộ biệt lập, xác minh toàn vẹn 11 bảng cốt lõi (`profiles: 22`, `subscription_plans: 3`, `plan_features: 14`, `user_subscriptions: 1`, `payment_orders: 2`, `payment_events: 1`, `subscription_order_activations: 1`, ...) -> **`BACKUP_AND_RESTORE_VERIFIED_PASS=1`**.
4. **Đánh giá Proposed Migration 12 (`test_migration12_indexes.mjs` — `M12_EXIT=0`):** Áp dụng sạch trên PostgreSQL cục bộ, xác nhận đủ 5/5 index tạo thành công, chạy `EXPLAIN` xác nhận planner sử dụng cả 5 index (`usedIndex: true` 5/5), và chạy Rollback `DROP INDEX IF EXISTS` sạch (`afterRollback: 0`). **Khuyến nghị áp dụng Migration 12 ở Phase 06D** (đặc biệt `idx_eduflow_qb_teacher_subject_grade` và `idx_ai_usage_status_created`).

---

## 10. KẾT QUẢ KIỂM THỬ & BUILD TỔNG THỂ PHASE 06C

| Hạng mục | Kết quả | Chi tiết đo thực tế |
|---|---|---|
| **EduFlow Web – Vitest** | **PASS** | **52/52 files · 518/518 tests PASS** (`WEB_TEST_EXIT=0`) |
| **EduFlow Web – Production Build** | **PASS** | `tsc -b && vite build` (`4,45s`, `WEB_BUILD_EXIT=0`). Initial Boot JS: **`~669,87 kB` raw / `~184,70 kB` gzip** (**`-84,3%` raw / `-83,6%` gzip** so với baseline `4.260 kB` trước 06B) |
| **EduFlow Bank Admin – Vitest** | **PASS** | **17/17 files · 169/169 tests PASS** (`ADMIN_TEST_EXIT=0`) |
| **EduFlow Bank Admin – Production Build** | **PASS** | `tsc -b && vite build` (`2,49s`, `ADMIN_BUILD_EXIT=0`) |
| **Backend Deno Check & Tests** | **PASS** | `deno check` 5 Edge Functions (`DENO_CHECK_EXIT=0`) · **15/15 tests PASS** (`276ms`) |
| **PostgreSQL Local Drills (PGlite)** | **PASS** | 4/4 suites PASS (`TX_EXIT=0`, `M11_EXIT=0`, `RESTORE_EXIT=0`, `M12_EXIT=0`) |
| **9-Viewport Headless Chrome Audit** | **PASS** | Web 9/9 + Admin 9/9 (`0px` overflow, `0` console errors, `0` page errors) |

---

## 11. RELEASE BLOCKERS CÒN LẠI & HẠNG MỤC CHỜ CHỦ DỰ ÁN PHÊ DUYỆT

*(Chi tiết phân loại đầy đủ và các bước triển khai xem tại [EDUFLOW_V2_PHASE06D_RELEASE_CHECKLIST.md](file:///D:/ToolNhapDiem/eduflow-web/docs/EDUFLOW_V2_PHASE06D_RELEASE_CHECKLIST.md)).*

### Release Blockers chưa thể đóng trong Phase 06C (cần thao tác/phê duyệt từ Chủ dự án):
1. **3 tác vụ AI PLUS chưa nghiệm thu lượt Gemini thật trên Production:** `lecture.generate`, `assessment.generate`, `quick_questions.regenerate_one` (tuyệt đối không báo PASS từ mock; khuyến nghị chạy 3 lượt UAT thật trước `10:52:57 ngày 28/11/2026` khi quyền PLUS tạm thời còn hiệu lực).
2. **Pháp lý & thông tin pháp nhân:** Điền thông tin đơn vị vận hành, mã số thuế, địa chỉ, kênh liên hệ hỗ trợ chính thức, chốt điều kiện hoàn tiền và rà soát pháp lý dữ liệu học sinh dưới 16 tuổi (Luật 91/2025/QH15) & hóa đơn điện tử (Nghị định 70/2025/NĐ-CP) trước khi gỡ nhãn *"Bản dự thảo"*.
3. **Hạ tầng thương mại:** Nâng cấp **Supabase Pro (`$25/th`)** + **Vercel Pro (`$20/th`)** và xác nhận **Gemini API đang chạy Paid Tier (có Google Cloud Billing)**.
4. **Cấu hình thanh toán & Auth trên domain Production (`https://eduflow-sepia-two.vercel.app` hoặc domain chính thức):** Chuyển `PAYMENT_RETURN_URL`, `PAYMENT_CANCEL_URL`, `ALLOWED_ORIGINS` và Supabase Auth Redirect URLs từ `localhost:5175` sang domain chính thức, rồi thực hiện 1 smoke test thanh toán thật trên Production.

### Các tệp đã chỉnh sửa / tạo mới trong Phase 06C:
- **EduFlow Web:** `src/App.tsx` (sửa lỗi Rules of Hooks `useMemo`), `src/utils/authErrorUx.ts` *(mới)*, `src/utils/inAppNotifications.ts` *(mới)*, `src/context/AuthContext.tsx`, `src/components/ProfileModal.tsx`, `src/components/MySubscriptionPanel.tsx`, `src/components/scaffolds/SettingsView.tsx`, `src/components/legal/PolicyCenterModal.tsx` *(mới)*, `src/components/OverviewDashboard.tsx`, `src/components/TeacherFeedbackView.tsx`, `src/components/PublicLandingView.tsx`, `src/utils/__tests__/phase06cBusinessReadiness.test.ts` *(mới)*, `docs/EDUFLOW_V2_PHASE06C_BUSINESS_READINESS_REPORT.md` *(mới)*, `docs/EDUFLOW_V2_PHASE06D_RELEASE_CHECKLIST.md` *(mới)*.
- **EduFlow Bank Admin:** `src/services/adminCommerceService.ts`, `src/components/views/AdminBusinessManagementView.tsx`, `src/services/__tests__/adminCommerceService.test.ts`.
