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
- Tài liệu: `docs/EDUFLOW_GROUP_SUBSCRIPTION_*.md`, báo cáo `docs/EDUFLOW_V2_GROUP_SUBSCRIPTION_PAYMENT_FINAL_REPORT.md`. Việc tiếp theo: `docs/EDUFLOW_GROUP_SUBSCRIPTION_NEXT_ACTION.md`.

## Lệnh kiểm thử
- `npm run test:sql` – chạy migration 01→16 + 17 trên PostgreSQL 17 (PGlite) và 81 kịch bản (RLS bằng phiên `authenticated` thật).
- `npx tsc -b`, `npx vitest run`, `npm run build`, `npx oxlint` (2 lỗi cũ ở `LectureEditor.tsx` là có sẵn).
- Edge: `deno check supabase/functions/<fn>/index.ts`, `deno test --allow-env supabase/functions/_shared/`.
- Admin: `npx tsc -b`, `npx vitest run`, `npm run build` trong `eduflow-bank-admin`.

## Quy ước
- File làm việc dùng CRLF; khi sửa bằng script hãy giữ nguyên line ending.
- Giao diện: tiếng Việt ngắn gọn, ít card/banner, giữ phong cách Tailwind hiện có.
