# EDUFLOW V2 – BÁO CÁO NÂNG CẤP HỆ THỐNG QUẢN TRỊ KINH DOANH (EDUFLOW ADMIN)

**Ngày hoàn thành:** 29/11/2026  
**Workspace Website giáo viên:** `D:\ToolNhapDiem\eduflow-web` (`http://localhost:5175`)  
**Workspace Ứng dụng quản trị (nội bộ, KHÔNG công khai):** `D:\ToolNhapDiem\eduflow-bank-admin` (`http://localhost:5174`)  
**Supabase Production:** `xjwzlynfkjnzuwuwgvgt` (**KHÔNG** chạy migration, **KHÔNG** sửa bảng giá/quota thật, **KHÔNG** tạo ưu đãi thật, **KHÔNG** tạo giao dịch payOS hay gọi Gemini thật)  
**Migration đề xuất mới:** [20261129_13_v2_admin_business_promotions_and_cms.sql](file:///D:/ToolNhapDiem/eduflow-web/supabase/migrations/proposed/20261129_13_v2_admin_business_promotions_and_cms.sql) *(PROPOSED – đã kiểm thử thực tế trên PostgreSQL 19 / PGlite, CHƯA áp dụng Production)*

---

## 1. CẤU TRÚC EDUFLOW ADMIN MỚI & NHẬN DIỆN THƯƠNG HIỆU

- **Đổi nhận diện:** Toàn bộ ứng dụng đã chuyển từ `EduFlow Bank Admin` → **`EduFlow Admin`**, sử dụng logo chính thức hình sách mở + mũ tốt nghiệp (`/branding/eduflow-logo-2026.png` & `/branding/eduflow-icon-2026.png`, trùng khớp byte-for-byte với `eduflow-web/public/branding/eduflow-logo.png`).
- **Cập nhật đồng bộ:**
  - Tiêu đề trình duyệt ([index.html](file:///D:/ToolNhapDiem/eduflow-bank-admin/index.html)): `EduFlow Admin – Quản trị Kinh doanh & Vận hành`.
  - Trang đăng nhập ([AdminLoginView.tsx](file:///D:/ToolNhapDiem/eduflow-bank-admin/src/components/AdminLoginView.tsx)): logo EduFlow chính thức + badge `EDUFLOW ADMIN` + form Minimal Compact.
  - Topbar ([AdminTopbar.tsx](file:///D:/ToolNhapDiem/eduflow-bank-admin/src/components/layout/AdminTopbar.tsx)): Breadcrumb 1 hàng (`EduFlow Admin / Quản trị / Tổng quan`), trạng thái CSDL & quyền Admin.
  - Sidebar 2 nhóm ([AdminSidebar.tsx](file:///D:/ToolNhapDiem/eduflow-bank-admin/src/components/layout/AdminSidebar.tsx)), không trùng lặp menu:
    - **Nhóm Quản trị (6 mục):** `Tổng quan` · `Giáo viên` · `Gói dịch vụ` · `Ưu đãi` · `Đơn hàng` · `Doanh thu`.
    - **Nhóm Vận hành (7 mục):** `Sử dụng AI` · `Thông báo` · `Phản hồi` · `Câu hỏi thường gặp` · `Tình trạng hệ thống` · `Nhật ký hoạt động` · `Cài đặt`.
- **Phong cách giao diện:** Minimal Compact UI — tiêu đề ngắn, chữ 13–14px, nút 32–36px trên desktop, bộ lọc 1 hàng, không đoạn giới thiệu thừa, không hiển thị UUID kỹ thuật, responsive 9/9 viewport.

---

## 2. CÁC MODULE NGÂN HÀNG CÂU HỎI ĐÃ LOẠI BỎ KHỎI GIAO DIỆN ADMIN

Đã gỡ hoàn toàn 7 menu và màn hình quản trị ngân hàng câu hỏi khỏi `AdminSidebar.tsx`, `AdminTopbar.tsx`, `App.tsx` và `AdminOverviewView.tsx`:
1. Nhập câu hỏi hàng loạt (`bulk_import` / `AdminBulkImportView`)
2. Ngân hàng câu hỏi (`question_bank` / `AdminQuestionBankView`)
3. Ngân hàng đề thi (`exam_bank` / `AdminExamBankView`)
4. Kiểm duyệt câu hỏi (`moderation` / `AdminModerationView`)
5. Chương trình & SGK (`curriculum` / `AdminCurriculumView`)
6. Lịch sử nhập (`import_history` / `AdminImportHistoryView`)
7. Thống kê độ phủ (`coverage_stats` / `AdminCoverageStatsView`)

- **Lợi ích hiệu suất trực tiếp:** Dung lượng production bundle của Admin giảm mạnh từ **`1.905,56 kB` (`509,26 kB gzip`)** xuống còn **`669,80 kB` (`173,91 kB gzip`)** (**`-64,8%` raw / `-65,8%` gzip**).

---

## 3. CÁC DEPENDENCY NGÂN HÀNG ĐƯỢC BẢO TOÀN TUYỆT ĐỐI

- **Database Production (`public.question_bank`, `public.exam_papers`, `public.exam_paper_files`, `public.exam_sets`):** Giữ nguyên 100%, không xóa bảng, không xóa bất kỳ câu hỏi hay đề thi nào.
- **Website giáo viên (`eduflow-web`):** `smartAssessmentService.ts` + `sharedQuestionBankService.ts` giữ nguyên hoàn toàn để tính năng **Tạo bài kiểm tra Hybrid của gói PLUS** tiếp tục lọc ngân hàng câu hỏi và chỉ gọi AI cho phần thiếu (không biến thành AI-only).
- **Admin services & unit tests hiện có:** Các module dịch vụ cũ không được import vào `App.tsx` (Vite tree-shake hoàn toàn khỏi bundle), nhưng vẫn giữ nguyên 100% tương thích để toàn bộ kiểm thử cũ (`169` tests trước đó) không bị vỡ.
- *Nếu về sau Chủ dự án muốn gỡ hoàn toàn ngân hàng câu hỏi khỏi cả hệ thống, sẽ lập phương án di trú riêng cho Hybrid Assessment sau khi phê duyệt.*

---

## 4. QUẢN LÝ BẢNG GIÁ & GÓI DỊCH VỤ (`AdminPlansView.tsx`)

- File: [AdminPlansView.tsx](file:///D:/ToolNhapDiem/eduflow-bank-admin/src/components/views/AdminPlansView.tsx) + RPC `public.admin_update_subscription_plan`.
- Giữ nguyên tuyệt đối bảng giá hiện hành (`FREE: 0đ`; `BASIC: 99.000đ / 199.000đ / 899.000đ – 8/40 AI`; `PLUS: 199.000đ / 399.000đ / 1.899.000đ – 25/180 AI`; `is_purchasable = false`).
- Chức năng quản trị: chỉnh sửa tên gói, mô tả ngắn, quyền lợi hiển thị, giá 1/3/12 tháng, hạn mức AI ngày/tháng, bật/tắt hiển thị & cho phép đăng ký, thứ tự hiển thị; đầy đủ nút **Chỉnh sửa**, **Xem trước**, **Lưu bản nháp** (local), **Áp dụng thay đổi** (xác nhận 2 bước + lý do bắt buộc ≥ 5 ký tự).
- **Lịch sử phiên bản & bảo vệ khách hàng:** Mọi thay đổi lưu snapshot vào `public.subscription_plan_versions` và `public.admin_activity_logs`; tuyệt đối không hồi tố đơn đã tạo và không làm thay đổi cam kết với khách đang sử dụng gói.

---

## 5. QUẢN LÝ CHƯƠNG TRÌNH ƯU ĐÃI (`AdminPromotionsView.tsx`)

- File: [AdminPromotionsView.tsx](file:///D:/ToolNhapDiem/eduflow-bank-admin/src/components/views/AdminPromotionsView.tsx) + [adminBusinessOpsService.ts](file:///D:/ToolNhapDiem/eduflow-bank-admin/src/services/adminBusinessOpsService.ts).
- **Danh sách & 5 trạng thái:** Bản nháp (`draft`), Sắp diễn ra (`scheduled`), Đang diễn ra (`active`), Tạm dừng (`paused`), Đã kết thúc (`ended`) — hiển thị đủ tên, mã/tự động, gói/chu kỳ, mức giảm, thời gian, lượt đã dùng (+ đang giữ) / giới hạn.
- **Tạo & Cấu hình đầy đủ:**
  - Gói: `BASIC`, `PLUS`, hoặc cả hai; Chu kỳ: `1 tháng`, `3 tháng`, `12 tháng`, hoặc tất cả.
  - 3 hình thức: Giảm `%` (1–95%), Giảm số tiền cố định (VND), Giá ưu đãi cố định (VND) + trần giảm tối đa.
  - 4 nhóm đối tượng: Tất cả GV đủ điều kiện, Khách hàng mới, Khách hàng gia hạn cùng gói, Danh sách GV cụ thể.
  - Kiểm soát thời gian bắt đầu/kết thúc, tổng lượt tối đa, lượt tối đa mỗi tài khoản, tự động áp dụng hoặc nhập mã, cờ cộng dồn mặc định `false`.
- **Xem trước giá trực tiếp:** Tính toán cho từng cặp gói × chu kỳ, tự chặn giá âm, chặn đơn payOS 0đ (tối thiểu `2.000 VND`), chặn giảm 100% (tặng miễn phí phải dùng cơ chế Cấp quyền tạm thời có Audit Log, không tạo doanh thu giả).
- **Bảo toàn lịch sử giao dịch:** Chương trình đã phát sinh giao dịch bị khóa sửa mã/mức giảm ở DB (`PROMO_LOCKED_WITH_TRANSACTIONS`), hỗ trợ nút **Nhân bản** sang chương trình mới; không tự tạo chương trình mẫu trên Production.

---

## 6. ĐỒNG BỘ ƯU ĐÃI SANG WEBSITE GIÁO VIÊN (`eduflow-web`)

- Service đồng bộ: [promotionAndCmsService.ts](file:///D:/ToolNhapDiem/eduflow-web/src/services/promotionAndCmsService.ts).
- **4 điểm hiển thị:**
  1. **Landing Page** & **Bảng giá** ([PricingView.tsx](file:///D:/ToolNhapDiem/eduflow-web/src/components/PricingView.tsx)): tự động hiển thị giá gốc gạch ngang, giá ưu đãi, `%` tiết kiệm, mã (nếu có), ngày kết thúc thật và điều kiện áp dụng khi có chương trình hợp lệ; tự động quay về giá gốc ngay khi hết hạn.
  2. **Gói của tôi** ([MySubscriptionPanel.tsx](file:///D:/ToolNhapDiem/eduflow-web/src/components/MySubscriptionPanel.tsx)): hiển thị dải thông báo ưu đãi gọn khi có chương trình mở.
  3. **Trang Checkout** ([SubscriptionCheckoutView.tsx](file:///D:/ToolNhapDiem/eduflow-web/src/components/subscription/SubscriptionCheckoutView.tsx)): ô nhập mã ưu đãi + nút **Áp dụng** gọi RPC `preview_promotion_for_checkout` để backend thẩm định giá gốc, mức giảm và giá thanh toán cuối cùng.
- **Trải nghiệm sạch:** Không popup quảng cáo, không đồng hồ đếm ngược giả, không hiển thị ưu đãi sai đối tượng.

---

## 7. TÍCH HỢP ƯU ĐÃI VỚI PAYOS & CHỐNG GIAN LẬN GIÁ

- Edge Functions đã cập nhật cục bộ (CHƯA deploy Production):
  - [payment-checkout/index.ts](file:///D:/ToolNhapDiem/eduflow-web/supabase/functions/payment-checkout/index.ts): chỉ tiếp nhận `promotionCode` / `promotionId` từ client, **tuyệt đối không tin số tiền hay mức giảm gửi từ frontend**; trả về `original_amount_vnd`, `discount_amount_vnd`, `promotion_code`, `promotion_snapshot`.
  - [payment-status/index.ts](file:///D:/ToolNhapDiem/eduflow-web/supabase/functions/payment-status/index.ts): bổ sung snapshot ưu đãi vào DTO đơn hàng.
- **Luồng bảo vệ nguyên tử ở PostgreSQL (Migration 13):**
  1. `create_subscription_order` khóa dòng `promotions` bằng `SELECT ... FOR UPDATE`, giải phóng các lượt `reserved` hết hạn, xác minh điều kiện/giới hạn tổng & mỗi tài khoản, tính giá VND nguyên ≥ `2.000đ`, ghi snapshot bất biến vào `payment_orders` và chèn bản ghi `promotion_redemptions (status = 'reserved')`.
  2. Trigger `trg_v2_sync_promo_redemption_order_status` tự động chuyển `reserved → confirmed` khi đơn `paid`, và `reserved → released/expired` khi đơn hủy hoặc hết hạn — giải phóng ngay lượt ưu đãi cho giáo viên khác.
  3. Webhook payOS (`rpc_record_verified_payment_event`) luôn đối chiếu `paid_amount_vnd` với `payment_orders.amount_vnd` đã đóng băng trong đơn — **không bị lệch nếu Admin sửa hoặc kết thúc ưu đãi khi đơn đang chờ thanh toán**.

---

## 8. QUẢN LÝ KHÁCH HÀNG / GIÁO VIÊN (`teachers`)

- Tận dụng `AdminBusinessManagementView` với `forcedSubTab="teachers"` kết hợp modal **Cấp quyền dùng thử** (`AdminTrialSubscriptionView`) ngay trong màn hình Giáo viên (xóa menu trùng lặp).
- Đầy đủ thông tin: họ tên, email, cấp học, môn, ngày đăng ký, gói hiệu lực, ngày hết hạn, bộ lọc `FREE / BASIC / PLUS / Dùng thử / Sắp hết hạn / Đã hết hạn`, và Modal Chi tiết khách hàng (lịch sử gói, đơn hàng, AI, phản hồi, audit log, thu hồi override).
- Không ghi đè gói đã thanh toán, không xem mật khẩu hay dữ liệu học sinh không cần thiết.

---

## 9. DASHBOARD KINH DOANH & DOANH THU (`AdminOverviewView.tsx` & `AdminRevenueView.tsx`)

- **Tổng quan ([AdminOverviewView.tsx](file:///D:/ToolNhapDiem/eduflow-bank-admin/src/components/views/AdminOverviewView.tsx)):** KPI tổng giáo viên, giáo viên mới, cơ cấu FREE/BASIC/PLUS, đang dùng thử, sắp hết hạn, tiền thu thực tế, tổng tiền giảm giá, lượt ưu đãi, chi phí AI ước tính + thanh phân bố gói + lối tắt vận hành.
- **Doanh thu ([AdminRevenueView.tsx](file:///D:/ToolNhapDiem/eduflow-bank-admin/src/components/views/AdminRevenueView.tsx)):** Bộ lọc thời gian (`Hôm nay / 7 ngày / 30 ngày / Tháng này / Tùy chọn`), biểu đồ tiền thu thực tế theo ngày, bảng hiệu quả từng chương trình ưu đãi.
- **Minh bạch tài chính:** Không tính đơn chờ thanh toán, đơn hủy hoặc quyền dùng thử thành doanh thu; tách bạch **Tiền thu thực tế (Cash Collected)** với **Chi phí AI ước tính (tham khảo)**.

---

## 10. QUẢN LÝ THÔNG BÁO (`AdminAnnouncementsView.tsx`)

- File: [AdminAnnouncementsView.tsx](file:///D:/ToolNhapDiem/eduflow-bank-admin/src/components/views/AdminAnnouncementsView.tsx) đồng bộ sang [OverviewDashboard.tsx](file:///D:/ToolNhapDiem/eduflow-web/src/components/OverviewDashboard.tsx).
- Hỗ trợ 4 loại (`Ưu đãi`, `Tính năng mới`, `Bảo trì`, `Quan trọng`), 5 nhóm đối tượng (`Tất cả`, `FREE`, `BASIC`, `PLUS`, `Giáo viên cụ thể`), khung thời gian hiển thị, **Lưu nháp / Xem trước / Phát hành**, chống trùng lặp & cho giáo viên đóng từng thông báo theo tài khoản. Không gắn SMS/email trả phí.

---

## 11. QUẢN LÝ CÂU HỎI THƯỜNG GẶP – FAQ (`AdminFaqView.tsx`)

- File: [AdminFaqView.tsx](file:///D:/ToolNhapDiem/eduflow-bank-admin/src/components/views/AdminFaqView.tsx), đồng bộ trực tiếp sang [PublicLandingView.tsx](file:///D:/ToolNhapDiem/eduflow-web/src/components/PublicLandingView.tsx) và [TeacherFeedbackView.tsx](file:///D:/ToolNhapDiem/eduflow-web/src/components/TeacherFeedbackView.tsx) **không cần deploy lại website**.
- Đủ **11 nhóm nội dung**: Tài khoản, Nhập điểm, Quản lý lớp, Giáo án AI, Trợ lý giảng dạy, Gói dịch vụ, Thanh toán, Gia hạn, Hạn mức AI, Xuất tài liệu, Bảo mật dữ liệu; hỗ trợ thêm, sửa, xóa, thứ tự sắp xếp, ẩn/hiện, chọn hiển thị Landing và tìm kiếm.

---

## 12. QUẢN LÝ PHẢN HỒI (`AdminFeedbackView.tsx`) & AI / TÌNH TRẠNG HỆ THỐNG / NHẬT KÝ

- **Phản hồi:** Tận dụng bảng `teacher_feedback` và [AdminFeedbackView.tsx](file:///D:/ToolNhapDiem/eduflow-bank-admin/src/components/views/AdminFeedbackView.tsx) (danh sách, đếm chưa đọc, lọc loại & trạng thái, trả lời giáo viên).
- **Sử dụng AI & Tình trạng hệ thống:** Tận dụng phân hệ Phase 06B/06C gắn trực tiếp vào menu `Sử dụng AI` & `Tình trạng hệ thống` (lượt ngày/tháng, thành công/thất bại/hoàn quota, tokens, chi phí ước tính có ghi chú tham khảo, cảnh báo reservation bị treo).
- **Nhật ký hoạt động ([AdminAuditLogsView.tsx](file:///D:/ToolNhapDiem/eduflow-bank-admin/src/components/views/AdminAuditLogsView.tsx)):** Hợp nhất `admin_activity_logs` (gói, ưu đãi, thông báo, FAQ, cài đặt) với `subscription_audit_log`, lọc theo phân hệ.
- **Cài đặt hệ thống ([AdminSettingsView.tsx](file:///D:/ToolNhapDiem/eduflow-bank-admin/src/components/views/AdminSettingsView.tsx)):** Chỉ cho phép chỉnh đúng 8 khóa cấu hình an toàn, có bước xác nhận + Audit Log, tuyệt đối không hiển thị/chỉnh API Key, `service_role`, JWT hay mật khẩu.

---

## 13. DATABASE MIGRATION ĐỀ XUẤT (MIGRATION 13)

- File: [20261129_13_v2_admin_business_promotions_and_cms.sql](file:///D:/ToolNhapDiem/eduflow-web/supabase/migrations/proposed/20261129_13_v2_admin_business_promotions_and_cms.sql) *(CHƯA chạy Production)*.
- **Tận dụng bảng cũ:** `subscription_plans`, `plan_features`, `user_subscriptions`, `payment_orders`, `payment_events`, `ai_usage`, `subscription_audit_log`, `subscription_entitlement_overrides`, `teacher_feedback`.
- **Chỉ thêm các bảng tối thiểu cần thiết:** `subscription_plan_versions`, `admin_activity_logs`, `promotions`, `promotion_redemptions`, `system_announcements`, `faq_items`, `system_settings`.
- **Bổ sung cột additive trên `payment_orders`:** `original_amount_vnd`, `discount_amount_vnd`, `promotion_id`, `promotion_code`, `promotion_snapshot` + Trigger tự động đồng bộ `promotion_redemptions`.
- **Rollback:** Đầy đủ khối `ROLLBACK SCRIPT` an toàn ở cuối file migration.

---

## 14. BẢO MẬT & PHÂN QUYỀN

- **RLS 100%** trên toàn bộ 7 bảng mới; `REVOKE ALL` mặc định từ `PUBLIC/anon/authenticated`.
- Mọi RPC quản trị (`admin_update_subscription_plan`, `admin_upsert_promotion`, `admin_set_promotion_status`, `admin_upsert_announcement`, `admin_upsert_faq_item`, `admin_delete_faq_item`, `admin_update_system_setting`) đều là `SECURITY DEFINER`, `SET search_path = public, pg_temp`, kiểm tra `public.is_admin()` ở dòng đầu tiên và ghi `admin_activity_logs`.
- Giáo viên thường đọc bảng `promotions` nhận `0` dòng (không lộ danh sách `target_user_ids`), chỉ nhận ưu đãi hợp lệ qua RPC `get_public_active_promotions` và `preview_promotion_for_checkout`.
- `system_settings` khóa bằng `CHECK` constraint chỉ chấp nhận 8 khóa an toàn (từ chối mọi khóa dạng `GEMINI_API_KEY` / secret).
- Quét secret 2 workspace: **`0` secret thật**, không dùng `service_role` trong frontend Admin.

---

## 15. ẢNH GIAO DIỆN THỰC TẾ (CHROME HEADLESS 9-VIEWPORT)

Đã chạy kiểm thử Chrome thực tế tại `http://localhost:5174` (EduFlow Admin) và `http://localhost:5175` (EduFlow Web) trên đầy đủ 9 kích thước màn hình (`320×568` → `1920×1080`):
- **EduFlow Admin (1366×768):** [eduflow_admin_upgrade_1366x768.png](file:///C:/Users/Administrator/.gemini/antigravity/brain/28325566-43c3-4476-b7fa-4f7784ce8865/eduflow_admin_upgrade_1366x768.png) — logo sách mở & mũ tốt nghiệp + nhãn `EDUFLOW ADMIN`, `0px` tràn ngang, `0` lỗi console/page.
- **EduFlow Web (1366×768):** [eduflow_web_upgrade_1366x768.png](file:///C:/Users/Administrator/.gemini/antigravity/brain/28325566-43c3-4476-b7fa-4f7784ce8865/eduflow_web_upgrade_1366x768.png) — `0px` tràn ngang, `0` lỗi console/page.

---

## 16. KẾT QUẢ KIỂM THỬ & BUILD

| Hạng mục kiểm thử | Kết quả | Ghi chú |
|---|---|---|
| **PostgreSQL 19 / PGlite – Migration 13** | **PASS 100%** (`ALL_MIGRATION_13_PGLITE_TESTS_PASSED=1`) | Kiểm thử đầy đủ giá/cap, chưa bắt đầu, hết hạn, mã sai, giới hạn lượt, kết thúc ưu đãi khi đơn đang pending, webhook trùng, hủy đơn trả lượt, thông báo, FAQ, cài đặt an toàn, RLS & Audit Log |
| **EduFlow Admin Unit Tests** | **18/18 files, 173/173 tests PASS** (`8,83s`) | Thêm suite `adminBusinessUpgrade.test.ts` (4 tests); bảo toàn 100% 169 tests cũ |
| **EduFlow Admin Production Build** | **PASS (`2,98s`)** | Bundle giảm từ `1.905,56 kB` xuống **`669,80 kB`** (`173,91 kB gzip`, **`-64,8%`**) |
| **EduFlow Web Unit & Integration Tests** | **54/54 files, 526/526 tests PASS** | Thêm suite `adminBusinessWebSync.test.ts` (3 tests); bảo toàn toàn bộ 523 tests trước đó |
| **EduFlow Web Production Build** | **PASS** | Bảo toàn tối ưu lazy-loading & Initial Boot JS |
| **Backend Deno (`deno check` + `deno test`)** | **5/5 check · 15/15 tests PASS** (`379ms`) | Kiểm tra `payment-checkout`, `payment-status`, `payment-webhook`, `ai-teaching-assistant`, `generate-exam` |
| **Chrome 9-Viewport Audit (Web + Admin)** | **Web 9/9 PASS · Admin 9/9 PASS** | `0px` overflow, `0` console/page errors |
| **Secret Scan (2 workspaces)** | **0 secrets** | An toàn tuyệt đối |

---

## 17. CÁC HẠNG MỤC CHỜ CHỦ DỰ ÁN PHÊ DUYỆT TRƯỚC KHI TRIỂN KHAI PRODUCTION

1. **Duyệt áp dụng Migration 13** ([20261129_13_v2_admin_business_promotions_and_cms.sql](file:///D:/ToolNhapDiem/eduflow-web/supabase/migrations/proposed/20261129_13_v2_admin_business_promotions_and_cms.sql)) lên Supabase Production (sau khi sao lưu DB).
2. **Duyệt redeploy 2 Edge Functions** (`payment-checkout` và `payment-status` với `--no-verify-jwt`) để bật tiếp nhận `promotionCode` / `promotionId` từ Checkout.
3. **Duyệt nội dung FAQ, Thông báo và 8 cấu hình Cài đặt hệ thống** (email hỗ trợ, thông tin liên hệ) trực tiếp trên giao diện `EduFlow Admin` sau khi áp dụng Migration 13.
4. **Duyệt chính sách mở bán & các hạng mục pháp lý / hạ tầng** trong Checklist tổng hợp Phase 06D.1 ([EDUFLOW_V2_PHASE06D1_RELEASE_READINESS_REPORT.md](file:///D:/ToolNhapDiem/eduflow-web/docs/EDUFLOW_V2_PHASE06D1_RELEASE_READINESS_REPORT.md)).

---

## 18. HƯỚNG DẪN SỬ DỤNG EDUFLOW ADMIN MỚI

1. **Khởi động cục bộ (chỉ chạy trên máy quản trị):** mở `http://localhost:5174` và đăng nhập tài khoản quản trị viên.
2. **Theo dõi vận hành hằng ngày:** mở **Tổng quan** (xem KPI + cảnh báo đơn đối soát) → **Đơn hàng** (xử lý đối soát payOS / thử kích hoạt lại nếu cần) → **Sử dụng AI** & **Tình trạng hệ thống** (theo dõi token, lỗi, reservation treo).
3. **Cập nhật bảng giá / quyền lợi:** vào **Gói dịch vụ** → bấm **Chỉnh sửa** → dùng **Xem trước** hoặc **Lưu bản nháp** → nhập lý do thay đổi và xác nhận **Áp dụng thay đổi**.
4. **Tạo & vận hành chương trình ưu đãi:** vào **Ưu đãi** → **Tạo ưu đãi** → chọn gói, chu kỳ, hình thức giảm, đối tượng, giới hạn lượt và kiểm tra bảng **Xem trước giá** → lưu **Bản nháp**, **Lên lịch** hoặc **Kích hoạt** (hệ thống tự đồng bộ sang Landing, Bảng giá, Gói của tôi và Checkout).
5. **Cập nhật hỗ trợ không cần sửa code:** dùng **Thông báo** (phát thông báo theo gói/đối tượng), **Câu hỏi thường gặp** (thêm/sửa 11 nhóm FAQ đồng bộ tức thì sang website), **Phản hồi** (trả lời giáo viên), và **Cài đặt** (cập nhật email hỗ trợ / chế độ bảo trì / khóa tạo đơn).
