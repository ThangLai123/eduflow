# EduFlow V2 – Gói nhóm: việc chủ dự án cần thực hiện

**Cập nhật 15/12/2026:** Migration 17, 18, 19 ĐÃ chạy trên Production qua SQL Editor; mọi kiểm tra trước/sau đều đạt (bản gộp 1 dòng `phase17_03`, `phase18_00/03`, `phase19_00/03`). Công việc 5 ĐÃ xong 15/12/2026: ai-teaching-assistant v12, payment-checkout v6, payment-status v5 (Supabase CLI 3.6.0, verify_jwt=false giữ nguyên; OPTIONS từ website = 200, gọi không đăng nhập bị từ chối đúng). `generate-exam` KHÔNG deploy: chưa từng có trên Production và website không gọi (endpoint V1 đã ngừng). Còn lại: Công việc 7–9.

> Sau Migration 17: chạy Migration 18 (`docs/EDUFLOW_V2_PROMOTION_REFERRAL_AFFILIATE_REPORT.md`), rồi Migration 19 – thành viên & lời mời nhóm (`docs/EDUFLOW_GROUP_MEMBERSHIP_INVITATION_REPORT.md`, mục 13). Website sau khi push cần cả 3 migration để mục Nhóm của tôi hoạt động đầy đủ.

---

## CÔNG VIỆC 0 – Duyệt chính sách (trả lời trong chat)

1. ~~Quota PLUS nhóm~~ – **đã chọn phương án A (300/50), 14/12/2026**. BASIC nhóm 80/16 theo đề xuất (báo lại nếu muốn khác).
2. Ma trận nâng cấp/gia hạn (`EDUFLOW_GROUP_SUBSCRIPTION_PAYMENT_POLICY.md` §2), đặc biệt: chặn nhóm → cá nhân khi còn hạn; hòa cấp ưu tiên quota cá nhân.
3. Có tính lượt khi nhà cung cấp AI đã phát sinh chi phí nhưng đầu ra lỗi hay không (hiện: hoàn lượt).
4. Xác nhận mức tối thiểu payOS 2.000đ vẫn đúng với tài khoản payOS hiện tại.

---

## CÔNG VIỆC 1 – Chẩn đoán thanh toán PLUS (chỉ đọc)

- **Hệ thống:** Supabase · **Project:** `xjwzlynfkjnzuwuwgvgt`
- **Đường dẫn:** https://supabase.com/dashboard/project/xjwzlynfkjnzuwuwgvgt/sql/new
- **Các bước:** mở file `supabase/sql-verify/phase17_00_plus_payment_diagnostics_readonly.sql`, chạy từng khối `[D1]`…`[D5]`.
- **Kết quả mong muốn:** thấy rõ đơn PLUS lỗi ở bước nào (`status`, `activation_status`, `activation_error_code`, `paid_after_expiry`, `stale_pending_counted`).
- **Gửi lại:** kết quả D1, D2, D4, D5 (có thể che email). **Không gửi secret.**

## CÔNG VIỆC 2 – Backup & kiểm tra trước migration (chỉ đọc)

- **Đường dẫn backup:** https://supabase.com/dashboard/project/xjwzlynfkjnzuwuwgvgt/database/backups → xác nhận có backup trong 24 giờ.
- **SQL:** `supabase/sql-verify/phase17_01_preflight_readonly.sql` – chạy từng khối, Export CSV.
- **Kết quả mong muốn:**
  - `[P2]`: `mig16_function = true`, `mig16_cycles_column = true`, `mig17_groups_table = false`, `mig17_scope_column = false`.
  - `[P3]`: tất cả `true`.
  - `[P5]`: BASIC 99.000/199.000/899.000 – 8/40; PLUS 199.000/399.000/1.899.000 – 25/180 (nếu khác → báo lại, **không chạy tiếp**).
  - `[P8]`: 0 dòng.
  - `[P9]`: lưu kết quả thành file `prod_functions_before_mig17_YYYYMMDD.sql` (dùng để khôi phục hàm).
- **Gửi lại:** P2, P3, P4, P5, P8 và xác nhận đã lưu P9.

## CÔNG VIỆC 3 – Chạy Migration 17 (sau khi Công việc 0–2 đạt)

- **Đường dẫn:** https://supabase.com/dashboard/project/xjwzlynfkjnzuwuwgvgt/sql/new
- **Các bước:**
  1. Mở `supabase/migrations/proposed/20261214_17_v2_group_subscriptions_and_shared_ai_quota.sql`, sao chép **toàn bộ** (từ dòng đầu đến `COMMIT;` và phần chú thích cuối).
  2. Dán vào SQL Editor → Run **một lần**.
  3. Nếu báo lỗi: toàn bộ tự rollback; chụp thông báo lỗi gửi lại, **không chạy lần hai**.
- **Kết quả mong muốn:** `Success. No rows returned`.
- **Lưu ý:** seed trong file đã đúng phương án A (PLUS nhóm 300/50, BASIC nhóm 80/16) – không cần chỉnh.

## CÔNG VIỆC 4 – Kiểm tra sau migration (chỉ đọc)

- **SQL:** `supabase/sql-verify/phase17_02_postcheck_readonly.sql`.
- **Kết quả mong muốn:** Q1 5 bảng `rls = true`; Q2 đúng giá nhóm, `is_purchasable = false`, `pending_approval`; Q3 = P5; Q4 = P4 (và `subscription_groups = 0`); Q5 từng dòng = P6; Q6 = P7; Q7/Q8 đúng như chú thích; Q9 mỗi RPC `n = 1`.
- **Gửi lại:** toàn bộ kết quả Q1–Q10.

## CÔNG VIỆC 5 – Deploy Edge Functions (sau Công việc 4 đạt)

Thứ tự: `ai-teaching-assistant` và `generate-exam` (mã quota mới) → `payment-checkout` → `payment-status`. `payment-webhook` và `trial-claim` **không đổi**, không cần deploy.

```powershell
npx supabase functions deploy ai-teaching-assistant --project-ref xjwzlynfkjnzuwuwgvgt --no-verify-jwt
```
```powershell
npx supabase functions deploy generate-exam --project-ref xjwzlynfkjnzuwuwgvgt --no-verify-jwt
```
```powershell
npx supabase functions deploy payment-checkout --project-ref xjwzlynfkjnzuwuwgvgt --no-verify-jwt
```
```powershell
npx supabase functions deploy payment-status --project-ref xjwzlynfkjnzuwuwgvgt --no-verify-jwt
```

Chạy trong thư mục `D:\ToolNhapDiem\eduflow-web` (máy hiện chưa cài Supabase CLI; `npx` sẽ tải CLI, cần `npx supabase login` trước). Không cần secret mới.

**Kiểm tra:** Dashboard → Edge Functions: 4 hàm `ACTIVE`, version tăng 1. `OPTIONS` từ `https://eduflow-edu-vn.vercel.app` vẫn 200.

> Edge Functions mới tương thích ngược: gói cá nhân chạy được cả trước lẫn sau Migration 17. Tuy vậy, **không** deploy `payment-checkout` bản mới trước Migration 17 nếu muốn tránh rủi ro – thứ tự trên là an toàn nhất.

## CÔNG VIỆC 6 – Website & Admin

- **Website:** cần `git push` nhánh `main` để Vercel build (tôi không tự push). Frontend mới tương thích DB trước Migration 17 (gói nhóm hiển thị "sắp ra mắt").
- **Admin:** chạy cục bộ như hiện tại (`npm run dev` trong `eduflow-bank-admin`), mục mới **Gói nhóm**.

## CÔNG VIỆC 7 – Kiểm thử thực tế có kiểm soát (cần phê duyệt riêng)

Tài khoản kiểm thử đề xuất (6 tài khoản, mỗi người 1 email riêng): Chủ nhóm A, Thành viên A1, A2, Tài khoản ngoài nhóm, Chủ nhóm B, Admin kiểm thử (đã có). Tạo bằng đăng ký thường trên website; không cấp quyền Admin cho tài khoản mới.

1. Admin → Cài đặt → Allowlist: cấp cho Chủ nhóm A gói `basic`, chu kỳ `monthly`, hình thức **Nhóm**, tối đa 139.000đ, 1 đơn, 7 ngày.
2. Chủ nhóm A mua BASIC nhóm 1 tháng (**139.000đ tiền thật – cần bạn đồng ý trước**), mời A1/A2 bằng liên kết, thử AI.
3. Dọn dẹp: thu hồi allowlist; nhóm và đơn giữ lại làm lịch sử (không xóa).

## CÔNG VIỆC 8 – Đồng bộ lịch sử migration (chỉ khi bạn cho phép)

Sau Công việc 4 đạt: chuyển file từ `proposed/` sang `supabase/migrations/` (tôi làm trong repo), và nếu muốn ghi lịch sử trên Cloud:
```powershell
npx supabase migration repair 20261214 --status applied --project-ref xjwzlynfkjnzuwuwgvgt
```
(Không bắt buộc – Production trước đây cũng chưa ghi lịch sử cho 01–13.)

## CÔNG VIỆC 9 – Mở bán gói nhóm (sau kiểm thử thực tế đạt)

Admin → Gói nhóm: chọn quota "Đã duyệt" → tick "Mở bán công khai" + chu kỳ → lý do → Lưu. Cần `order_creation_enabled = true` và `PAYMENTS_ENABLED = true` như gói cá nhân.
