# [EDUFLOW V2 – PHASE 05D.3] BÁO CÁO HOÀN TẤT NGHIỆM THU BASIC VÀ CẤP QUYỀN PLUS TẠM THỜI (48 GIỜ)

- **Ngày thực hiện:** 26/11/2026 (giờ Việt Nam, `Asia/Ho_Chi_Minh`)
- **Môi trường:** Supabase Production `xjwzlynfkjnzuwuwgvgt` · Website giáo viên `http://localhost:5175` · Admin `http://localhost:5174`
- **Tài khoản giáo viên kiểm thử:** `minhthang160805@gmail.com` (`Hoàng Minh Thắng`, UUID `28bfc741-c3d1-4067-93e3-db64bd8631e3`)
- **Tài khoản Quản trị viên thực hiện cấp quyền:** `phamcongbang210205@gmail.com` (UUID `f483c47c-4ef0-40db-93fc-82be97bb9913`, `is_admin = true`)
- **Nguyên tắc đánh giá:** Chỉ ghi `PASS` khi có bằng chứng thực thi thật; mọi hạng mục chưa chạy trực tiếp với Gemini PLUS đều ghi `NOT TESTED` (chờ chủ dự án nghiệm thu).

---

## 1. Xác minh Kế hoạch dạy học theo tuần (Gói BASIC thuần – 1 lượt Gemini thật)

- **Trạng thái:** **PASS**
- **Bằng chứng dữ liệu trực tiếp trên Supabase Production (`public.teacher_materials` & `public.ai_usage`):**
  - **Material ID:** `72e42570-c612-458f-8807-adfbe2905262` (`material_type = 'lesson_plan_weekly'`, `status = 'draft'`, `6.083 bytes`, tạo lúc `2026-11-26T03:32:42.926485+00:00` = `10:32:42` VN).
  - **Tiêu đề:** `Kế hoạch tuần 10 – Toán học Lớp 6` (`Kết nối tri thức với cuộc sống`, Học kỳ 1, Năm học `2025-2026`).
  - **Bản ghi Gemini (`ai_usage` ID `09c68db6-b993-4e78-b15a-f9b58f7605ac`):**
    - `feature_code`: `lesson_plan.create_weekly`
    - `request_id`: `a1d949d5-d596-4941-a0d3-cdb943c3d8ae`
    - `model_name`: `gemini-3.5-flash-lite`
    - `latency_ms`: `4.311 ms` (~4,3 giây)
    - `input_tokens`: `767` · `output_tokens`: `1.371`
    - `usage_status`: `succeeded` · `units_consumed`: `1`
  - **Hạn mức AI sau tạo kế hoạch tuần (chế độ BASIC):**
    - Ngày `2026-11-26`: **`2 / 8` lượt** (1 giáo án tiết `ce4d66c3...` + 1 kế hoạch tuần `72e42570...`).
    - Tháng `2026-11`: **`2 / 40` lượt**.
    - Bản ghi lỗi cũ ngày `2026-11-25` (`gemini-2.5-flash`, `AI_HTTP_404`): `usage_status = 'refunded'` (không trừ lượt).
    - `stale_reserved_count = 0`.
  - **Cấu trúc nội dung 4 tiết & tổng thời lượng:**
    - Đủ **3 mục tiêu chung tuần**, **3 thiết bị/học liệu**, **4 tiết × 45 phút = 180 phút**:
      1. **Tiết 1 (45p):** *Cộng hai số nguyên cùng dấu.* (2 mục tiêu, 1 YCCĐ, nội dung + HĐ GV + HĐ HS + đánh giá)
      2. **Tiết 2 (45p):** *Cộng hai số nguyên khác dấu.* (2 mục tiêu, 1 YCCĐ, đầy đủ các mục)
      3. **Tiết 3 (45p):** *Phép trừ hai số nguyên.* (2 mục tiêu, 1 YCCĐ, đầy đủ các mục)
      4. **Tiết 4 (45p):** *Luyện tập tổng hợp phép cộng và phép trừ số nguyên.* (2 mục tiêu, 1 YCCĐ, đầy đủ các mục)
  - **Kho giáo án (`teacher_materials`):** Ghi nhận đủ cả 2 tài liệu cá nhân của giáo viên (`ce4d66c3-59d6-4c98-a7c2-17137d13231c` và `72e42570-c612-458f-8807-adfbe2905262`), mở lại và chỉnh sửa độc lập không tốn lượt AI.
  - **Xuất Word (`.docx`) & PDF (`.pdf`) từ chính dữ liệu thật `72e42570-c612-458f-8807-adfbe2905262` bằng Unified Export Engine:**
    - **DOCX:** `EduFlow_KeHoachTuan_Toan_Lop6_Tuan10.docx` · `14.134 bytes` · chuẩn OOXML (`word/document.xml = true`) · `mammoth` trích xuất đầy đủ `4.415` ký tự, đủ cả 4 bài học và tổng `180` phút.
    - **PDF:** `EduFlow_KeHoachTuan_Toan_hoc_Lop6_Tuan10.pdf` · `64.778 bytes` · `3 trang` · chuẩn `%PDF-` · nhúng đầy đủ TrueType Unicode (`/FontFile2 = true`, `/CIDToGIDMap = true`).

---

## 2. Sửa các lỗi giao diện phát hiện trong Trình chỉnh sửa kế hoạch tuần

- **Trạng thái:** **PASS** (không thay đổi nội dung giáo án đã lưu trên Production)
- **Nguyên nhân gốc của lỗi "Số tiết dự kiến = 14 trong khi thực tế = 4":**
  - Trong `WeeklyLessonPlanCreatorView.tsx` và `WeeklyLessonPlanEditor.tsx`, các ô `<input type="number">` trước đây dùng `Number(e.target.value) || 1` trực tiếp trong `onChange`. Khi giáo viên xóa số mặc định `3` (chuỗi rỗng `""`), React ép ngay giá trị về `1`, sau đó gõ `4` nối chuỗi thành **`14`**.
- **Các sửa đổi đã hoàn tất:**
  1. **Sửa triệt để ô nhập số (`WeeklyLessonPlanCreatorView.tsx`, `WeeklyLessonPlanEditor.tsx`):** Dùng state chuỗi tạm (`plannedPeriodInput`, `weekNumberInput`, `defaultDurationInput`, `plannedPeriodsDraft`, `weekNumDraft`, `durationDraftByPeriod`) cho phép xóa và gõ tự nhiên, chỉ kiểm soát biên `min/max` khi `onBlur` hoặc khi có số hợp lệ.
  2. **Cảnh báo chênh lệch số tiết có nút điều chỉnh chủ động (không tự ghi đè dữ liệu):** Khi `plannedPeriodCount !== actualPeriods` (như trường hợp `14` vs `4` ở bản kế hoạch đã tạo), trình biên tập hiển thị cảnh báo gọn kèm 2 nút **Cập nhật số tiết dự kiến thành 4 tiết** và **Chỉnh thủ công** để giáo viên chủ động điều chỉnh.
  3. **Sắp xếp lại khu vực liên kết giáo án chi tiết (`WeeklyLessonPlanEditor.tsx`):** Đặt tiêu đề và mô tả ngắn full-width ở phía trên, hàng nút chức năng ở phía dưới (`flex flex-wrap gap-2`), không còn ép mô tả vào cột hẹp trên desktop/mobile.
  4. **Ẩn mã ID kỹ thuật của tiết trên giao diện giáo viên:** Đã bỏ dòng `Mã tiết ổn định: per-...` khỏi UI hiển thị, đồng thời giữ nguyên 100% `periodId` trong dữ liệu, React keys và cơ chế liên kết giáo án.
  5. **Giảm văn bản giải thích dư thừa:** Thu gọn khung tham khảo và thông điệp hướng dẫn trên thanh công cụ trình soạn tuần.
  6. **Hiển thị đúng trạng thái khóa của các chức năng thuộc gói PLUS:** Bổ sung biểu tượng `<Lock />` + nhãn `PLUS` dựa trực tiếp trên `hasFeature('lecture.generate')` và `hasFeature('quick_questions.generate')` trên đồng bộ 4 vị trí: `AppSidebar.tsx`, `WeeklyLessonPlanEditor.tsx`, `LessonPlanEditor.tsx` và `LessonMaterialLibraryView.tsx` (tự động mở khóa khi tài khoản có quyền PLUS hoặc quyền PLUS tạm thời).

---

## 3. Vô hiệu hóa Allowlist thanh toán thử (giữ lịch sử audit)

- **Trạng thái:** **PASS**
- **Bằng chứng Production (`public.payment_test_allowlist`):**
  - Không xóa bản ghi; đã cập nhật `valid_until = 2026-11-26 03:18:00.826877+00` (`is_currently_valid = false`) và bổ sung lý do vô hiệu hóa vào cột `reason`.
  - Xác minh `get_my_checkout_eligibility()` trả về: `is_allowlisted: false`, `remaining_orders: 0`, `allowed_plan_codes: []`.
  - Thanh toán công khai giữ nguyên khóa (`PAYMENTS_ENABLED = false`, `is_purchasable = false`).

---

## 4. Sao lưu Database Production & Kiểm chứng khả năng phục hồi

- **Trạng thái:** **PASS**
- **Sao lưu đầy đủ bằng `pg_dump.exe --role=postgres` từ Production `xjwzlynfkjnzuwuwgvgt` (`PG_DUMP_EXITS=0,0,0`):**
  - Schema SQL: `prod_public_schema_20261126.sql` (`213.379 bytes`)
  - Data SQL (`--inserts --column-inserts`): `prod_public_data_20261126.sql` (`63.747 bytes`)
  - Custom binary backup: `prod_public_20261126.dump` (`289.723 bytes`; `pg_restore --list` xác nhận **433 mục TOC**, 24 bảng, 24 bảng dữ liệu, 43 hàm, 45 policy RLS).
- **Kiểm chứng phục hồi thực tế trên PostgreSQL cục bộ (PGlite):**
  - Khôi phục toàn bộ 11 bảng nghiệp vụ cốt lõi (`profiles: 22`, `subscription_plans: 3`, `plan_features: 14`, `user_subscriptions: 1`, `payment_orders: 2`, `payment_events: 1`, `subscription_order_activations: 1`, `subscription_audit_log: 1`, `ai_usage: 2`, `teacher_materials: 1`, `payment_test_allowlist: 1`) và xác minh gói BASIC `9784506c-c05a-4181-910c-bf0c36ad9922` toàn vẹn: **`BACKUP_AND_RESTORE_VERIFIED_PASS=1`**.

---

## 5. Thiết kế & Kiểm thử Migration 11 (Temporary Entitlement Overrides)

- **Trạng thái:** **PASS**
- **File migration:** `supabase/migrations/20261126_11_v2_temporary_entitlement_overrides.sql` (additive-only, không `UPDATE`/`DELETE` trên `user_subscriptions` hay `payment_orders`).
- **Thành phần chính:**
  - Bảng `public.subscription_entitlement_overrides` với ràng buộc `expires_at <= starts_at + interval '48 hours'`, `UNIQUE INDEX` chống 2 override chưa thu hồi đồng thời, RLS `v2_sub_overrides_select_own_or_admin` và `REVOKE ALL` quyền ghi trực tiếp.
  - Hàm tập trung `fn_v2_resolve_effective_entitlement(uuid)` tách bạch **Base Subscription** vs **Temporary Override** vs **Effective Entitlements**.
  - Cập nhật `get_my_subscription()` (giữ nguyên chữ ký 18 cột cũ), `rpc_reserve_ai_quota(...)`, `admin_get_business_overview()`.
  - Bổ sung RPC: `get_my_active_entitlement_override()`, `admin_grant_temporary_plan_override(...)` (chặn self-grant, chặn non-admin, chặn >48h, advisory lock chống trùng, bắt buộc lý do & Audit Log), `admin_revoke_temporary_plan_override(...)`, `admin_list_active_entitlement_overrides()`.
- **Kiểm thử PostgreSQL cục bộ (PGlite – 11 migrations tuần tự + 6 kịch bản đầy đủ):**
  - **TEST 1:** BASIC thuần khi không có override (`PASS`).
  - **TEST 2:** Chặn giáo viên tự cấp, chặn Admin tự cấp cho chính mình (`SELF_GRANT_FORBIDDEN`), chặn `INSERT` trực tiếp bảng, chặn >48h (`INVALID_DURATION`) (`PASS`).
  - **TEST 3:** Override tương lai chưa hiệu lực, chặn cấp trùng đồng thời (`OVERRIDE_ALREADY_ACTIVE`), thu hồi hoạt động (`PASS`).
  - **TEST 4:** Override PLUS 48h mở đủ quyền PLUS & RLS `teacher_materials`, giữ nguyên quota cũ, ghi Audit Log, Admin tách doanh thu (`active_basic = 1`, `active_plus = 0`, `active_temporary_plus_overrides = 1`, `99.000 VND`), giáo viên khác không bị ảnh hưởng (`PASS`).
  - **TEST 5:** Request AI đang chạy (`reserved`) trước khi hết hạn vẫn `finalize` thành công sau khi override hết hạn; quay lại BASIC nguyên vẹn `25/12/2026`; quota còn lại `>= 0` (không âm); tài liệu PLUS cũ vẫn đọc được, tạo mới PLUS bị RLS chặn; cấp lại sau hết hạn & thu hồi sạch (`PASS`).
  - **TEST 6:** Khi cả BASIC lẫn override đều hết hạn → quay về `FREE` sạch sẽ (`PASS`).
  - Kết quả: **`ALL_MIGRATION_11_PGLITE_TESTS_PASSED=1`**.

---

## 6. Triển khai Migration 11 & Cấp quyền PLUS tạm thời 48 giờ trên Production

- **Trạng thái:** **PASS**
- **Triển khai Migration 11:** `MIG11_EXIT=0`; xác minh `relrowsecurity = true` và `proacl` đúng chuẩn bảo mật cho cả 8 hàm.
- **Cấp quyền PLUS tạm thời 48 giờ qua RPC `admin_grant_temporary_plan_override` (`GRANT_EXIT=0`):**
  - **Override ID:** `853fe752-7ed4-47eb-ae74-2b891a7f603b`
  - **Tài khoản nhận quyền:** `28bfc741-c3d1-4067-93e3-db64bd8631e3` (`minhthang160805@gmail.com`)
  - **Admin cấp quyền (`granted_by`):** `f483c47c-4ef0-40db-93fc-82be97bb9913` (`phamcongbang210205@gmail.com`)
  - **Thời điểm bắt đầu (`starts_at`):** `2026-11-26 03:52:57.580054+00` (**10:52:57 ngày 26/11/2026**, giờ Việt Nam)
  - **Thời điểm hết hạn quyền PLUS tạm thời (`expires_at`):** `2026-11-28 03:52:57.580054+00` (**10:52:57 ngày 28/11/2026**, giờ Việt Nam – đúng 48 giờ)
  - **Audit Log ID:** `3519470f-95b8-4dc4-addc-d9b830be3259` (`action = 'admin_adjust'`, `actor_type = 'admin'`, `metadata.override_action = 'grant'`, `metadata.base_subscription_preserved = true`).

---

## 7. Xác minh toàn vẹn gói BASIC đã thanh toán & Doanh thu

- **Trạng thái:** **PASS**
- **Bản ghi gốc `public.user_subscriptions` (100% nguyên vẹn, không bị cập nhật):**
  - `id`: `9784506c-c05a-4181-910c-bf0c36ad9922`
  - `status`: `active` · `billing_cycle`: `monthly` · `source`: `payment`
  - `last_order_id`: `af88a5a9-3289-44ca-9d50-89ab7c9a379e` (đơn `EDF-20261125-5959BC`, `99.000 VND`)
  - `started_at`: `2026-11-25 16:51:34.756343+00` (`25/11/2026 23:51` VN)
  - `expires_at`: `2026-12-25 16:51:34.756343+00` (**`25/12/2026 23:51` VN**)
  - `updated_at`: `2026-11-25 16:51:34.756343+00` (không hề bị sửa đổi)
- **Đơn hàng & doanh thu (`public.payment_orders`):**
  - Tổng số đơn: `2` (1 `paid` `EDF-20261125-5959BC` = `99.000 VND`, 1 `cancelled` `EDF-20261125-BDD32C`). Không tạo thêm đơn hàng hay doanh thu giả.
- **Audit RPC `admin_list_payment_orders` (từ tồn đọng Phase 05D.2):** Đã xác minh chạy thành công (`EXIT=0`) với đúng chữ ký `(NULL::text, 'all'::text, 10, 0)`.

---

## 8. Xác minh quyền PLUS thực tế (Backend RPC, RLS, Isolation & Admin)

- **Trạng thái:** **PASS**
- **Phía tài khoản chủ dự án (`28bfc741-c3d1-4067-93e3-db64bd8631e3`):**
  - `get_my_subscription()`: `plan_code = 'basic'` (gói đã mua), `expires_at = '2026-12-25T16:51:34.756343+00:00'`, `effective_plan_code = 'plus'`, `ai_daily_limit = 25`, `ai_monthly_limit = 180`.
  - `get_my_active_entitlement_override()`: `override_plan_code = 'plus'`, `base_plan_code = 'basic'`, `source_label = 'Quyền kiểm thử do Admin cấp'`, `expires_at = '2026-11-28T03:52:57.580054+00:00'`, `is_active = true`.
  - `get_my_entitlements()`: đủ **14/14** mã quyền, bao gồm đầy đủ 4 quyền PLUS: `lecture.generate`, `quick_questions.generate`, `assessment.generate`, `question_bank.compose`.
  - `get_my_ai_usage()`: **`2 / 25` ngày** (còn `23`), **`2 / 180` tháng** (còn `178`) — bảo toàn hoàn toàn 2 lượt BASIC đã dùng, không reset quota.
  - Hàm RLS `fn_v2_user_has_material_feature`: `lecture_content = true`, `quick_questions = true`, `ai_assessment = true` (ánh xạ đúng `assessment.generate`).
- **Cô lập tài khoản khác (`15e8bc50-9869-4312-8453-5d466b233d3e`):**
  - `effective_plan_code = 'free'`, `override_count = 0`, `can_insert_lecture_rls = false`.
- **Ứng dụng Quản trị (`admin_get_business_overview()` & `admin_list_active_entitlement_overrides()`):**
  - `total_teachers = 22`, `free_teachers = 21`, `active_basic = 1`, **`active_plus = 0`**, **`active_temporary_plus_overrides = 1`**, `paid_orders = 1`, `verified_transaction_vnd = 99000`.

---

## 9. Cập nhật giao diện Gói của tôi & Admin

- **Trạng thái:** **PASS**
- **Website giáo viên (`eduflow-web`):**
  - `src/services/subscriptionService.ts`: thêm `getMyActiveEntitlementOverride()` đọc trực tiếp từ RPC Migration 11 (không hardcode UUID).
  - `src/context/SubscriptionContext.tsx` & `src/hooks/useEntitlements.ts`: cung cấp đồng bộ `basePlanCode` và `activeOverride`.
  - `src/components/MySubscriptionPanel.tsx`: hiển thị hộp tách bạch rõ cả 5 mục: **Gói đã mua: BASIC**, **Ngày hết hạn gói đã mua: 25/12/2026**, **Quyền đang sử dụng: PLUS**, **Nguồn quyền: Quyền kiểm thử do Admin cấp**, **Hết hạn quyền kiểm thử: 10:52 28/11/2026**.
- **Ứng dụng Quản trị (`eduflow-bank-admin`):**
  - `src/services/adminCommerceService.ts` & `src/components/views/AdminBusinessManagementView.tsx`: tách rõ thẻ `BASIC / PLUS chính thức còn hạn (1 / 0)` với dòng `Quyền kiểm thử tạm thời: 1 PLUS (không tính vào doanh thu)` và gắn badge `PLUS tạm thời (Kiểm thử – đến 28/11/2026 10:52)` cạnh dòng `BASIC` của giáo viên trong danh sách.

---

## 10. Kết quả kiểm thử tự động, Deno & Production Build

| Bộ kiểm thử | Kết quả | Chi tiết |
|---|---|---|
| **Website giáo viên (`eduflow-web`) – Vitest** | **PASS** | **47/47** test files · **499/499** tests PASS (`WEB_TEST_EXIT=0`) |
| **Website giáo viên (`eduflow-web`) – Production Build** | **PASS** | `tsc -b && vite build` thành công (`WEB_BUILD_EXIT=0`) |
| **Ứng dụng Quản trị (`eduflow-bank-admin`) – Vitest** | **PASS** | **17/17** test files · **167/167** tests PASS (`ADMIN_TEST_EXIT=0`) |
| **Ứng dụng Quản trị (`eduflow-bank-admin`) – Production Build** | **PASS** | `tsc -b && vite build` thành công (`ADMIN_BUILD_EXIT=0`) |
| **Edge Functions – Deno Check & Tests** | **PASS** | `deno check` 4 hàm + **9/9** tests PASS (`DENO_CHECK_EXIT=0`, `DENO_TEST_EXIT=0`) |
| **PostgreSQL Migration 11 – PGlite Full Suite** | **PASS** | 11 migrations + 6 bộ kịch bản PASS (`ALL_MIGRATION_11_PGLITE_TESTS_PASSED=1`) |

---

## 11. Hạng mục chưa kiểm thử trực tiếp với Gemini PLUS (`NOT TESTED`)

Theo đúng chỉ đạo của chủ dự án (**chưa gọi Gemini cho các chức năng PLUS**, dừng sau khi cấp quyền để chủ dự án trực tiếp nghiệm thu):

- **Trợ lý thuyết giảng AI (`lecture.generate` – gọi Gemini thật):** `NOT TESTED` (đã mở khóa quyền & RLS, sẵn sàng nghiệm thu).
- **Trợ lý hỏi đáp nhanh (`quick_questions.generate` – gọi Gemini thật):** `NOT TESTED` (đã mở khóa quyền & RLS, sẵn sàng nghiệm thu).
- **Tạo bài kiểm tra thông minh Hybrid (`assessment.generate` – gọi Gemini thật):** `NOT TESTED` (đã mở khóa quyền & RLS, sẵn sàng nghiệm thu).
- **Kiểm tra trực quan trực tiếp trên Chrome của người dùng sau cấp quyền PLUS:** `NOT TESTED` (do Chrome Remote Debugging đang tắt; chủ dự án chỉ cần F5 tại `http://localhost:5175` và `http://localhost:5174` để kiểm tra trực tiếp).

---

## 12. Kế hoạch thu hồi sớm & Rollback an toàn

- **Tự động hết hạn:** Đúng `10:52:57 ngày 28/11/2026` (giờ VN), hệ thống tự động đưa tài khoản quay về gói **BASIC** (`25/12/2026`, `8/ngày`, `40/tháng`). Toàn bộ tài liệu PLUS đã tạo trong 48 giờ vẫn đọc/xem được bình thường.
- **Thu hồi sớm bất cứ lúc nào (nếu chủ dự án hoàn tất UAT trước 48 giờ):**
  Gọi RPC `public.admin_revoke_temporary_plan_override('28bfc741-c3d1-4067-93e3-db64bd8631e3', 'Hoàn tất UAT PLUS Phase 05D.3')` bằng phiên Admin hợp lệ.
- **Rollback cơ sở dữ liệu:** Có sẵn bản `pg_dump` đầy đủ (`prod_public_schema_20261126.sql`, `prod_public_data_20261126.sql`, `prod_public_20261126.dump`) đã kiểm chứng phục hồi trước khi triển khai Migration 11.

---

## 13. Trạng thái bàn giao cho Chủ dự án

- **Gói BASIC gốc:** Nguyên vẹn 100% (`99.000 VND`, hết hạn **`25/12/2026 23:51` VN**).
- **Quyền PLUS tạm thời:** Đang hoạt động đến **`10:52:57 ngày 28/11/2026` (giờ VN)**.
- **Thanh toán công khai / Deploy / Git:** Giữ nguyên khóa bán hàng, không deploy Vercel, không public Admin, không push GitHub.
- **Thao tác tiếp theo cho Chủ dự án:** Tải lại (`F5`) `http://localhost:5175` → kiểm tra **Cài đặt → Gói của tôi** và **Kế hoạch tuần 10** → bắt đầu nghiệm thu trực tiếp 3 chức năng PLUS (*Trợ lý thuyết giảng AI*, *Trợ lý hỏi đáp nhanh*, *Tạo bài kiểm tra thông minh Hybrid*).
