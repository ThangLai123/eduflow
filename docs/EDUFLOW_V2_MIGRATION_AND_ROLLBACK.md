# EDUFLOW V2 – PHASE 02A – KẾ HOẠCH MIGRATION & ROLLBACK AN TOÀN

**Tài liệu:** `docs/EDUFLOW_V2_MIGRATION_AND_ROLLBACK.md`  
**Áp dụng cho:** 4 tệp migration `supabase/migrations/20261120_01..04_*.sql`  
**Trạng thái hiện tại:** **CHƯA CHẠY TRÊN PRODUCTION.** Chỉ triển khai sau khi Chủ dự án kiểm tra & phê duyệt.

---

## 1. CHECKLIST BẮT BUỘC TRƯỚC KHI CHẠY MIGRATION

1. **Sao lưu / Snapshot:** Đảm bảo Supabase Project đang bật Daily Backup hoặc tạo Manual Point-in-Time Snapshot trước khi chạy SQL.
2. **Kiểm tra schema Production (100% chỉ đọc):**
   Chạy [20261120_v2_00_inspect_production_schema.sql](file:///d:/ToolNhapDiem/eduflow-web/supabase/sql-verify/20261120_v2_00_inspect_production_schema.sql) trong Supabase SQL Editor và xác nhận:
   - Hàm `public.is_admin()` tồn tại.
   - 8 bảng V2 (`subscription_plans`, `plan_features`, `user_subscriptions`, `subscription_audit_log`, `payment_orders`, `payment_events`, `ai_usage`, `teacher_materials`) **chưa tồn tại** (hoặc nếu đã tồn tại thì phải khớp hoàn toàn cột chuẩn).
   - Các bảng V1 (`profiles`, `teacher_classes`, `class_students`, `exam_sets`, `question_bank`, `exam_papers`, `teacher_feedback`) hoạt động bình thường.
3. **Chạy thử nghiệm trên Staging / Supabase Local trước Production:**
   Chạy toàn bộ 4 file migration + script test 18 kịch bản [20261120_v2_02_test_rls_and_entitlements.sql](file:///d:/ToolNhapDiem/eduflow-web/supabase/sql-verify/20261120_v2_02_test_rls_and_entitlements.sql) trên môi trường tách biệt cho đến khi 18/18 assert PASS.

---

## 2. THỨ TỰ TRIỂN KHAI MIGRATION (BẮT BUỘC ĐÚNG THỨ TỰ)

Chạy tuần tự từng file trong Supabase SQL Editor (mỗi file đều bọc `BEGIN; ... COMMIT;`):

| Bước | File SQL | Nội dung thực thi | Tác động lên V1 |
|:---:|:---|:---|:---|
| **1** | [20261120_01_v2_subscription_core_tables.sql](file:///d:/ToolNhapDiem/eduflow-web/supabase/migrations/20261120_01_v2_subscription_core_tables.sql) | Kiểm tra `is_admin()`, tạo 2 trigger helper riêng `fn_v2_*`, tạo 8 bảng V2, constraints & indexes. | **0% tác động** (không chạm bảng/trigger V1) |
| **2** | [20261120_02_v2_subscription_rls_and_grants.sql](file:///d:/ToolNhapDiem/eduflow-web/supabase/migrations/20261120_02_v2_subscription_rls_and_grants.sql) | Bật RLS cả 8 bảng V2, `REVOKE ALL`, `GRANT` tối thiểu và tạo toàn bộ policies Zero-Trust. | **0% tác động** (không đổi RLS V1) |
| **3** | [20261120_03_v2_subscription_rpcs.sql](file:///d:/ToolNhapDiem/eduflow-web/supabase/migrations/20261120_03_v2_subscription_rpcs.sql) | Tạo 8 RPC (`get_my_*`, `admin_*`, `rpc_*_ai_quota`), cố định `search_path`, phân quyền `EXECUTE`. | **0% tác động** (không ghi đè hàm V1) |
| **4** | [20261120_04_v2_seed_plans_and_features.sql](file:///d:/ToolNhapDiem/eduflow-web/supabase/migrations/20261120_04_v2_seed_plans_and_features.sql) | Seed 3 gói (`free`, `basic`, `plus`) và 14 mã quyền; BASIC/PLUS để giá `NULL`, `is_purchasable = false`. | **0% tác động** (không tạo dòng cho user cũ) |
| **5** | [20261120_v2_01_verify_schema_after_migration.sql](file:///d:/ToolNhapDiem/eduflow-web/supabase/sql-verify/20261120_v2_01_verify_schema_after_migration.sql) | Chạy nghiệm thu chỉ đọc: kiểm tra 8 bảng, RLS, GRANT, 8 RPC, 3 gói, 14 quyền. | Chỉ đọc |

---

## 3. HƯỚNG DẪN ROLLBACK AN TOÀN (KHÔNG TỰ ĐỘNG XÓA DỮ LIỆU PRODUCTION)

> **NGUYÊN TẮC VÀNG:** Rollback trong môi trường Production **TUYỆT ĐỐI KHÔNG** chạy tự động `DROP TABLE ... CASCADE` nếu đã phát sinh dữ liệu thật trong `payment_orders`, `payment_events`, `subscription_audit_log`, `user_subscriptions` hoặc `teacher_materials`.

### Mức 1: Rollback Tức thì (Ứng dụng & Phân quyền – 0% mất dữ liệu – KHUYẾN NGHỊ)
Khi phát hiện sự cố sau khi bật tích hợp ở Phase 02B+:
1. Tắt feature flag đọc subscription trên frontend (`eduflow-web` quay về chạy như V1).
2. Thu hồi tạm thời quyền gọi RPC V2 từ `authenticated` (dữ liệu trong DB vẫn giữ nguyên 100% để điều tra):
```sql
-- CHỈ CHẠY KHI CẦN TẠM DỪNG RPC V2 (KHÔNG MẤT DỮ LIỆU)
REVOKE EXECUTE ON FUNCTION public.get_my_subscription() FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.get_my_entitlements() FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.get_my_ai_usage()     FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.admin_assign_subscription(uuid, text, text, timestamptz, text, jsonb) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.admin_change_subscription(uuid, text, text, timestamptz, timestamptz, text, jsonb) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.admin_update_plan_limits(text, integer, integer, text) FROM authenticated;
```

### Mức 2: Rollback RPC & Policies (Giữ nguyên toàn bộ bảng & dữ liệu)
Nếu cần triển khai lại hàm RPC hoặc sửa policy mà không đụng dữ liệu:
- Chỉ chạy `DROP FUNCTION IF EXISTS` cho các hàm V2 mới tạo (`get_my_*`, `admin_*`, `rpc_*_ai_quota`), không `DROP TABLE`.

### Mức 3: Gỡ bỏ hoàn toàn Schema V2 (CHỈ DÙNG TRÊN STAGING HOẶC KHI ĐÃ XÁC NHẬN 0 BẢN GHI THẬT)
Bắt buộc chạy bước kiểm tra dữ liệu trước:
```sql
-- BƯỚC KIỂM TRA BẮT BUỘC: TẤT CẢ CÁC SỐ ĐẾM PHẢI BẰNG 0 MỚI ĐƯỢC CÂN NHẮC GỠ BẢNG
SELECT
  (SELECT count(*) FROM public.user_subscriptions)     AS cnt_user_subs,
  (SELECT count(*) FROM public.subscription_audit_log) AS cnt_audit,
  (SELECT count(*) FROM public.payment_orders)         AS cnt_orders,
  (SELECT count(*) FROM public.payment_events)         AS cnt_events,
  (SELECT count(*) FROM public.ai_usage)               AS cnt_ai_usage,
  (SELECT count(*) FROM public.teacher_materials)      AS cnt_materials;
```
Nếu **tất cả bằng 0** và Chủ dự án xác nhận gỡ bỏ hoàn toàn trên môi trường thử nghiệm:
```sql
-- KHÔNG TỰ ĐỘNG CHẠY – CHỈ DÀNH CHO MÔI TRƯỜNG CHƯA CÓ DỮ LIỆU THẬT
BEGIN;
  DROP FUNCTION IF EXISTS public.rpc_finalize_ai_usage(uuid, uuid, text, jsonb);
  DROP FUNCTION IF EXISTS public.rpc_reserve_ai_quota(uuid, text, uuid, integer, jsonb);
  DROP FUNCTION IF EXISTS public.admin_update_plan_limits(text, integer, integer, text);
  DROP FUNCTION IF EXISTS public.admin_change_subscription(uuid, text, text, timestamptz, timestamptz, text, jsonb);
  DROP FUNCTION IF EXISTS public.admin_assign_subscription(uuid, text, text, timestamptz, text, jsonb);
  DROP FUNCTION IF EXISTS public.get_my_ai_usage();
  DROP FUNCTION IF EXISTS public.get_my_entitlements();
  DROP FUNCTION IF EXISTS public.get_my_subscription();

  DROP TABLE IF EXISTS public.teacher_materials;
  DROP TABLE IF EXISTS public.ai_usage;
  DROP TABLE IF EXISTS public.payment_events;
  DROP TABLE IF EXISTS public.payment_orders;
  DROP TABLE IF EXISTS public.subscription_audit_log;
  DROP TABLE IF EXISTS public.user_subscriptions;
  DROP TABLE IF EXISTS public.plan_features;
  DROP TABLE IF EXISTS public.subscription_plans;

  DROP FUNCTION IF EXISTS public.fn_v2_prevent_owner_user_id_tamper();
  DROP FUNCTION IF EXISTS public.fn_v2_set_updated_at();
COMMIT;
```

---

## 4. TÓM TẮT ĐẢM BẢO KHÔNG ẢNH HƯỞNG EDUFLOW V1

- **Không sửa `auth.users` / `handle_new_user()`:** Đăng ký tài khoản mới hoạt động nguyên vẹn 100%, không có rủi ro lỗi trigger làm chặn đăng ký giáo viên.
- **Không sửa `public.profiles`:** Cập nhật hồ sơ cấp học & môn học không bị ảnh hưởng; giáo viên cũng không thể lợi dụng quyền `UPDATE profiles` để tự nâng gói.
- **Không sửa `teacher_classes`, `class_students`, `exam_sets`, `question_bank`, `exam_papers`, `teacher_feedback`:** Toàn bộ dữ liệu lớp học, bảng điểm, đề cá nhân, bản nháp AutoSave và góp ý không có bất kỳ thay đổi nào.
