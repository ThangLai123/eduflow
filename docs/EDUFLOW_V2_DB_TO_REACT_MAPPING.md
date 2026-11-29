# EDUFLOW V2 – PHASE 02A – MAPPING DATABASE SUPABASE VỚI REACT FRONTEND

**Tài liệu:** `docs/EDUFLOW_V2_DB_TO_REACT_MAPPING.md`  
**Phạm vi:** Đối chiếu giữa 8 bảng & 8 RPC SQL Phase 02A với mã nguồn React (`eduflow-web` & `eduflow-bank-admin`).  
**Lưu ý Phase 02A:** Chưa sửa code React để gọi DB hay khóa quyền; tài liệu này là hợp đồng chuẩn bị sẵn cho Phase 02B, 03, 04, 05.

---

## 1. ĐỐI CHIẾU `subscription_plans` & `plan_features` ↔ `src/config/subscriptionPlans.ts`

| Cột PostgreSQL | Trường TypeScript (`PlanDefinition` / Phase 02B) | Ghi chú ánh xạ |
|:---|:---|:---|
| `subscription_plans.code` | `PlanDefinition.code` (`'free' \| 'basic' \| 'plus'`) | Khớp 1-1 tuyệt đối |
| `subscription_plans.name` | `PlanDefinition.name` (`'FREE' \| 'BASIC' \| 'PLUS'`) | Khớp 1-1 |
| `subscription_plans.description` | `PlanDefinition.description` | Có thể hiển thị từ DB hoặc fallback config tĩnh |
| `subscription_plans.tier_level` | `PlanDefinition.sortOrder` (`0`, `1`, `2`) | Dùng để kế thừa lũy tiến `FREE ⊂ BASIC ⊂ PLUS` |
| `subscription_plans.price_monthly_vnd` | `PlanDefinition.priceMonthlyVnd` (`number \| null`) | `0` cho FREE; `null` cho BASIC/PLUS khi chưa chốt giá |
| `subscription_plans.price_yearly_vnd` | `PlanDefinition.priceYearlyVnd` (`number \| null`) | `0` cho FREE; `null` cho BASIC/PLUS khi chưa chốt giá |
| `subscription_plans.is_purchasable` | `availabilityStatus` (`true -> 'active'`, `false -> 'coming_soon'`) | Chặn hiển thị nút thanh toán khi `is_purchasable = false` |
| `subscription_plans.ai_daily_limit` | `MyEntitlementsRpcRow.ai_daily_limit` | Hiển thị trên Dashboard V2 & kiểm soát ở Edge Function |
| `subscription_plans.ai_monthly_limit` | `MyEntitlementsRpcRow.ai_monthly_limit` | Hiển thị trên Dashboard V2 & kiểm soát ở Edge Function |
| `plan_features.feature_code` | `FeatureCode` union trong `src/config/subscriptionPlans.ts` | Khớp 14/14 mã quyền đã kiểm thử tự động |

### Đối chiếu 14 mã quyền (100% đồng nhất giữa SQL Seed và TypeScript)

| Tầng gói | Mã quyền (`feature_code`) | Phân hệ React tương ứng |
|:---:|:---|:---|
| `free` (`tier_level=0`) | `grading.quick_entry` | `GradingView.tsx`, `VoiceGradingPanel.tsx`, `ImageGradingPanel.tsx` |
| `free` (`tier_level=0`) | `grading.excel_export` | `utils/excelExporter.ts` |
| `free` (`tier_level=0`) | `classes.manage` | `ClassManagementView.tsx`, `ClassAndGradingUnifiedView.tsx` |
| `free` (`tier_level=0`) | `analytics.view` | `AnalyticsView.tsx`, `schoolStatsCalculator.ts`, `aiCommentaryGenerator.ts` |
| `free` (`tier_level=0`) | `analytics.import` | `multiExcelParser.ts`, `pdfParser.ts` |
| `free` (`tier_level=0`) | `analytics.export` | `multiExcelExporter.ts`, `pdfExporter.ts` |
| `basic` (`tier_level=1`) | `lesson_plan.create_period` | Phase 03: Tạo giáo án theo tiết (thay thế scaffold `LessonPlansView.tsx`) |
| `basic` (`tier_level=1`) | `lesson_plan.create_weekly` | Phase 03: Lập kế hoạch dạy học theo tuần |
| `basic` (`tier_level=1`) | `lesson_plan.edit` | Phase 03: Quản lý & auto-save giáo án cá nhân (`teacher_materials`) |
| `basic` (`tier_level=1`) | `lesson_plan.export` | Phase 03: Xuất giáo án Word/PDF |
| `plus` (`tier_level=2`) | `lecture.generate` | Phase 04: Trợ lý tạo nội dung thuyết giảng (`teacher_materials`) |
| `plus` (`tier_level=2`) | `quick_questions.generate` | Phase 04: Tạo câu hỏi hỏi đáp nhanh (`teacher_materials`) |
| `plus` (`tier_level=2`) | `assessment.generate` | Phase 04: Tạo đề kiểm tra nhanh theo mức độ nhận thức (`exam_sets` / `teacher_materials`) |
| `plus` (`tier_level=2`) | `question_bank.compose` | `ExamGradingView.tsx`, `ManualQuestionPickerView.tsx`, `ExamPracticeLibraryView.tsx` |

---

## 2. KIẾN TRÚC TÍCH HỢP REACT CHO PHASE 02B (READ-ONLY ENTITLEMENTS)

Ở Phase 02B (chỉ triển khai sau khi Phase 02A được duyệt và chạy DB), `eduflow-web` sẽ bổ sung lớp service mỏng không phá vỡ giao diện hiện tại:

1. **`src/services/subscriptionService.ts` (Dự kiến Phase 02B):**
   - `fetchPublicSubscriptionPlans()`: `supabase.from('subscription_plans').select('*, plan_features(feature_code, enabled)').eq('is_public', true).order('tier_level')` — fallback an toàn về `SUBSCRIPTION_PLANS` tĩnh nếu offline/chưa chạy migration.
   - `fetchMyEntitlements()`: `supabase.rpc('get_my_entitlements')` — trả về gói hiệu lực và danh sách `feature_codes`.
   - `fetchMyAiUsage()`: `supabase.rpc('get_my_ai_usage')` — trả về hạn mức ngày/tháng.
2. **`src/context/EntitlementContext.tsx` (Dự kiến Phase 02B):**
   - Bọc bên trong `AuthProvider`; tự động tải `get_my_entitlements()` khi có `user` (UUID thật, bỏ qua `demo-teacher-001`).
   - Cung cấp hook `useEntitlements()` với `effectivePlanCode`, `hasFeature(code)`, `isExpired`, `expiresAt`, `aiUsage`, `refreshEntitlements()`.
   - Truyền `currentPlanCode={effectivePlanCode}` vào `PricingView.tsx` thay cho giá trị tĩnh `'free'` ở Phase 01.
   - **Quan trọng:** Trong Phase 02B chỉ hiển thị thông tin gói & trạng thái trung thực, **chưa khóa các phân hệ V1**.
3. **Quản lý học liệu mới (`src/services/teacherMaterialsService.ts` – Phase 03/04):**
   - Gắn trực tiếp bảng `public.teacher_materials` với khóa lạc quan `updated_at` (tương tự cơ chế đã chứng minh ổn định của `examStorageService.ts`).
   - File đính kèm lớn (nếu có) tải lên Supabase Storage private bucket và chỉ lưu tham chiếu đường dẫn (`storage_bucket`, `storage_path`, `file_name`, `size_bytes`) vào cột `metadata jsonb` — không lưu Base64 vào `content`.

---

## 3. ĐỐI CHIẾU CHO `eduflow-bank-admin` (PHASE 04)

| View Admin dự kiến | Bảng / RPC sử dụng | Quyền yêu cầu |
|:---|:---|:---|
| `AdminPlansView` | `SELECT subscription_plans, plan_features` + `rpc('admin_update_plan_limits')` | `public.is_admin() = true` |
| `AdminSubscriptionsView` | `SELECT user_subscriptions, profiles, subscription_audit_log` + `rpc('admin_assign_subscription')` / `rpc('admin_change_subscription')` | `public.is_admin() = true` |
| `AdminPaymentsView` | `SELECT payment_orders, payment_events` (chỉ đọc, không sửa trực tiếp) | `public.is_admin() = true` |
| `AdminAiUsageView` | `SELECT ai_usage` (thống kê theo ngày/tháng/tính năng) | `public.is_admin() = true` |
