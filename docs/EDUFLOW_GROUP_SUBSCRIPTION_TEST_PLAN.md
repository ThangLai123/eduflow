# EduFlow V2 – Kế hoạch & kết quả kiểm thử gói nhóm

Ký hiệu: PASS · FAIL · BLOCKED · NOT RUN · N/A

## 1. Cách chạy lại

```powershell
cd D:\ToolNhapDiem\eduflow-web; npm run test:sql
```
```powershell
cd D:\ToolNhapDiem\eduflow-web; npx tsc -b; npx vitest run; npm run build
```
```powershell
cd D:\ToolNhapDiem\eduflow-web\supabase\functions; deno test --allow-env _shared/
```
```powershell
cd D:\ToolNhapDiem\eduflow-bank-admin; npx tsc -b; npx vitest run; npm run build
```

`npm run test:sql` dựng PostgreSQL 17 (PGlite, WASM) → áp dụng migration 01→16 → Migration 17 → chạy 81 kịch bản bằng **phiên người dùng thật** (`SET ROLE authenticated` + `auth.uid()`), không dùng service role để kết luận RLS.

## 2. Ma trận (kết quả 14/12/2026)

| Nhóm | Kịch bản | Kết quả |
|---|---|---|
| A. Hồi quy | Giá & quota cá nhân không đổi; FREE→BASIC; BASIC→PLUS có khấu trừ; kích hoạt 1 lần; webhook trùng bị bỏ qua; mỗi đơn 1 phân đoạn | PASS (A1–A10) |
| B. Mua nhóm | Báo giá 139.000đ/3 chỗ; client sửa số tiền → `QUOTE_CHANGED`; tạo nhóm + chủ nhóm; snapshot đơn | PASS (B1–B6) |
| C. Lời mời & chỗ | 2 lời mời; lời mời thứ 3 bị chặn; token không lưu bản rõ; preview không lộ email; sai email bị chặn; token dùng lại bị chặn; 3/3; người thứ 4 `GROUP_FULL`; hết hạn; RLS truy cập trực tiếp bị chặn; thành viên không thấy email người khác | PASS (C1–C22) |
| D. Quota | Hết quota thành viên chỉ chặn người đó; hết quota nhóm chặn cả nhóm; idempotency; đồng thời; rate limit; "đơn vị cuối" chỉ 1 request được; rời nhóm về FREE; cooldown tham gia lại; tham gia lại không reset; xóa thành viên không reset quota nhóm; quota cá nhân 25/180 giữ nguyên | PASS (D1–D14) |
| E. Luồng thanh toán | Gia hạn nhóm nối tiếp cùng subscription, không tạo nhóm trùng; BASIC→PLUS nhóm; PLUS nhóm→BASIC nhóm bị chặn; nhóm→cá nhân bị chặn; thành viên nhóm khác không mua nhóm; BASIC cá nhân→BASIC nhóm (khấu trừ, phân đoạn tiêu thụ 1 lần); PLUS cá nhân→PLUS nhóm; PLUS cá nhân→BASIC nhóm bị chặn; hết hạn → mua lại dùng nhóm cũ; thiếu tiền → `mismatch_review`; chặn đơn mới khi đang đối soát; voucher cá nhân không áp vào nhóm | PASS (E1–E20) |
| F. Vận hành | Nhóm hết hạn → thành viên mất quyền; nhóm hết hạn không mời được; Admin tạm khóa/mở lại; nhật ký; trial giữ nguyên; RPC Admin; allowlist phạm vi nhóm | PASS (F1–F9) |
| Edge | `deno check` 6 functions; `deno test` 15 (7 cũ + 8 mới) | PASS |
| Web | `tsc -b`; vitest 60 file / 563 test (11 mới); build | PASS |
| Web lint | `oxlint`: 2 lỗi **có sẵn từ trước** (`LectureEditor.tsx` hooks) – không liên quan | FAIL (pre-existing) |
| Admin | `tsc -b`; vitest 22 file / 187 test (8 mới); build | PASS |
| UI trình duyệt | Bảng giá công khai Cá nhân/Nhóm, 1T/12T, Desktop + Mobile 375px (dữ liệu nhóm **mock** trong trình duyệt vì Production chưa có bảng) | PASS (có mock) |
| UI đăng nhập | Checkout nhóm, Nhóm của tôi, nhận lời mời, Admin Gói nhóm | NOT RUN – cần Migration 17 trên Cloud + tài khoản kiểm thử |
| Đồng thời thật | Nhiều kết nối Postgres song song (PGlite chỉ 1 kết nối) | NOT RUN – đảm bảo bằng `FOR UPDATE`/advisory lock; mô phỏng tuần tự D7, C10 PASS |
| payOS thật | Tạo link, quét QR, webhook thật | NOT RUN – cần phê duyệt giao dịch tiền thật |
| Tablet / PWA | | NOT RUN |
| Dependency audit | `npm audit`: web 9 (7 moderate, 2 high), Admin 8 (6 moderate, 2 high) – đều là thư viện bắc cầu **có sẵn** (glob, unzipper, uuid, postcss-selector-parser); dependency mới `@electric-sql/pglite` (dev) không phát sinh cảnh báo. Chưa sửa vì `audit fix --force` gây breaking change | FAIL (pre-existing) |

## 3. Kiểm thử Production đề xuất sau khi chạy Migration 17

1. `phase17_02_postcheck_readonly.sql` – so khớp mốc.
2. Đăng nhập tài khoản BASIC/PLUS hiện có → AI vẫn chạy, hạn mức không đổi.
3. Allowlist nhóm cho Chủ nhóm A → báo giá nhóm hiển thị đúng; (giao dịch thật chỉ khi được duyệt).
4. Mời A1, A2; thử người thứ 4; A1 rời nhóm → mất quyền; tham gia lại sau 24h → quota không reset.
