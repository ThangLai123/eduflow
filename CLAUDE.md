# EduFlow V2 – hướng dẫn cho Claude Code

## Phạm vi & an toàn
- Website giáo viên: `D:\ToolNhapDiem\eduflow-web` (git `main`). Admin: `D:\ToolNhapDiem\eduflow-bank-admin` (KHÔNG có git, chỉ chạy cục bộ).
- Supabase Production: `xjwzlynfkjnzuwuwgvgt`. Không đụng dự án EduFlow AI mới `D:\TroLyAIHoTroGV`.
- KHÔNG tự chạy migration, đổi cấu hình Dashboard, deploy Edge Functions/Vercel, `git push`, bật mở bán, tạo giao dịch tiền thật. Đưa SQL/lệnh đầy đủ cho chủ dự án (mẫu "CÔNG VIỆC CẦN CHỦ DỰ ÁN THỰC HIỆN").
- Không in/commit secret. Không dùng Service Role Key ở frontend/Admin.
- Không sửa migration đã áp dụng Production. Migration mới đặt ở `supabase/migrations/proposed/` cho tới khi chủ dự án chạy thành công.

## Thương mại (sau nâng cấp gói nhóm)
- 3 cấp `free/basic/plus` + phạm vi `personal/group`. Giá nhóm ở `subscription_group_plans`; giá cá nhân ở `subscription_plans`. Frontend không hardcode giá.
- Quyền lợi: duy nhất `fn_v2_entitlement_core` (wrapper `fn_v2_resolve_effective_entitlement` giữ chữ ký 30 cột).
- Quota AI: duy nhất `rpc_reserve_ai_quota` (mọi endpoint AI máy chủ phải đi qua). Quota thành viên/cá nhân đếm toàn bộ lượt của người dùng; quota nhóm đếm theo `group_id`.
- Báo giá/đơn/kích hoạt: `fn_v2_compute_subscription_quote` → `create_subscription_order` → `rpc_activate_paid_subscription` (webhook & payment-status dùng chung).
- Ưu đãi (Migration 18, đề xuất): báo giá tính mọi ưu đãi hợp lệ và chọn 1 ưu đãi giảm nhiều nhất (không cộng dồn) qua `fn_v2_evaluate_promotion`. Giới thiệu/thưởng/cộng tác viên dùng `referral_*`, `reward_ledger`, `affiliate_*`; xử lý sau kích hoạt bằng trigger `trg_v2_growth_on_activation`. Cấu hình ở `system_settings.growth_programs` (mặc định TẮT). Báo cáo: `docs/EDUFLOW_V2_PROMOTION_REFERRAL_AFFILIATE_REPORT.md`.
- Thành viên/lời mời nhóm (Migration 19, đề xuất, chạy SAU 18): liên kết chung → yêu cầu, chủ nhóm duyệt; lời mời gắn email cần email đã xác minh, chấp nhận trong ứng dụng; lời mời/yêu cầu đang chờ giữ chỗ; hết hạn theo giờ máy chủ. Thông báo trong ứng dụng dùng `trial_notifications` (+`dedupe_key`), tạo bởi trigger trên `subscription_group_events`. Liên kết `/group/invite/<token>`. Báo cáo: `docs/EDUFLOW_GROUP_MEMBERSHIP_INVITATION_REPORT.md`.
- Tài liệu: `docs/EDUFLOW_GROUP_SUBSCRIPTION_*.md`, báo cáo `docs/EDUFLOW_V2_GROUP_SUBSCRIPTION_PAYMENT_FINAL_REPORT.md`. Việc tiếp theo: `docs/EDUFLOW_GROUP_SUBSCRIPTION_NEXT_ACTION.md`.

## Lệnh kiểm thử
- `npm run test:sql` – chạy migration 01→16 + 17 + teacher_feedback + 18 trên PostgreSQL 17 (PGlite): 83 kịch bản M17 + 66 kịch bản M18 + 74 kịch bản M19 (bộ M17 chạy trên chuỗi không có M19 vì M19 cố ý đổi hành vi liên kết chung) (RLS bằng phiên `authenticated` thật).
- `npx tsc -b`, `npx vitest run`, `npm run build`, `npx oxlint` .
- Edge: `deno check supabase/functions/<fn>/index.ts`, `deno test --allow-env supabase/functions/_shared/`.
- Admin: `npx tsc -b`, `npx vitest run`, `npm run build` trong `eduflow-bank-admin`.

## Quy ước
- File làm việc dùng CRLF; khi sửa bằng script hãy giữ nguyên line ending.
- Giao diện: tiếng Việt ngắn gọn, ít card/banner, giữ phong cách Tailwind hiện có.
