# EDUFLOW V2 – BÁO CÁO: ƯU ĐÃI, GIỚI THIỆU, PHẦN THƯỞNG & CỘNG TÁC VIÊN

Ngày: 14/12/2026 · Phạm vi: `eduflow-web` (commit `9aca89f`, `b19454c`, `bb0c8d3`, chưa push) + `eduflow-bank-admin` (cục bộ, không có git).

Ký hiệu trạng thái: **PASS** = đã chạy kiểm thử và đạt · **FAIL** · **BLOCKED** = không thể thực hiện vì phụ thuộc chưa có · **NOT RUN** = chưa chạy (chủ yếu trên Production).

> Tóm tắt: toàn bộ logic nằm trong **Migration 18 (đề xuất, CHƯA chạy Production)**. Migration này phụ thuộc **Migration 17 – vẫn CHƯA chạy Production** (kiểm tra REST ngày 14/12/2026: `subscription_group_plans` trả 404 PGRST205). Mọi chương trình mới **mặc định TẮT**, mọi mã ưu đãi mới ở trạng thái **draft**. Không có giao dịch, thưởng, trial hay hoa hồng nào được tạo trên Production.

---

## 1. Hiện trạng trước khi làm (khảo sát)

| Thành phần | Trước Migration 18 | Xử lý |
|---|---|---|
| Ưu đãi `promotions` + `promotion_redemptions` (giữ chỗ/xác nhận theo trạng thái đơn) | Có, chọn 1 ưu đãi theo thứ tự cố định | **Tận dụng**, mở rộng: chọn ưu đãi giảm nhiều nhất, ngân sách, điều kiện |
| PLUS dùng thử 24 giờ (Migration 15, `trial_program_config`) | Có | **Tận dụng**, thêm giới hạn tốc độ / đồng thời / theo công cụ |
| Góp ý giáo viên `teacher_feedback` | Có trên Production | **Tận dụng**, thêm thưởng góp ý |
| FAQ `faq_items` | Có | **Tận dụng** làm Trung tâm hướng dẫn (thêm loại bài, video, ảnh) |
| Override quyền lợi | Có (Admin ≤ 48 giờ) | Thêm nguồn `reward` ≤ 7 ngày |
| Giới thiệu, sổ thưởng, cộng tác viên, thống kê tăng trưởng | Chưa có | **Xây mới** trong Migration 18 |

## 2. Promotions Engine – chọn 1 ưu đãi tốt nhất

- `fn_v2_evaluate_promotion` đánh giá từng ưu đãi (trạng thái, thời gian, gói, chu kỳ, phạm vi cá nhân/nhóm, đối tượng, số lượt, ngân sách, điều kiện).
- `fn_v2_compute_subscription_quote` tính số tiền giảm của **mọi** ưu đãi hợp lệ (mã đã nhập + ưu đãi tự động + ưu đãi giới thiệu), chọn **mức giảm cao nhất**. **Không cộng dồn.**
- Nếu mã người dùng nhập giảm ít hơn ưu đãi tự động: áp dụng ưu đãi tốt hơn, trả `promo_note = BETTER_PROMO_APPLIED` và thông báo; trang thanh toán hiển thị thông báo này.
- Mã nhập không hợp lệ → **từ chối tạo đơn** với lý do rõ ràng (không âm thầm bỏ qua).
- Các ưu đãi được xem xét lưu vào `payment_orders.promotion_selection` để đối soát.
- Thứ tự tính giá giữ nguyên: giá chu kỳ → ưu đãi → khấu trừ gói cũ (proration) → số tiền cuối (tối thiểu 2.000đ payOS). Proration không phải ưu đãi.
- Giữ chỗ lượt/ngân sách được kiểm tra lại dưới khóa khi tạo đơn; đơn hủy/hết hạn trả lại lượt.

| Kiểm thử | Trạng thái |
|---|---|
| P1–P16 (best-of, không cộng dồn, mã sai, lượt cuối, ngân sách, xác nhận 1 lần, UPGRADE10 + proration, RENEW10, COMEBACK15) – PGlite | **PASS** |
| Trên Production | **NOT RUN** |

## 3. Mã ưu đãi đề xuất (seed ở trạng thái `draft`)

| Mã | Giảm | Đối tượng / điều kiện | Phạm vi |
|---|---|---|---|
| WELCOME20 | 20% | Lần mua đầu tiên | Cá nhân & nhóm |
| GROUP10 | 10% | Gói nhóm | Nhóm |
| UPGRADE10 | 10% | Nâng cấp BASIC → PLUS (tính trên giá PLUS, sau đó trừ khấu trừ) | Cá nhân |
| RENEW10 | 10% | Gia hạn cùng gói trong **7 ngày cuối** | Cá nhân |
| COMEBACK15 | 15% | Khách cũ hết hạn **≥ 30 ngày** | Cá nhân |
| (tự động) Giới thiệu | 10% | Đơn đầu của người được giới thiệu, không cần mã | Cá nhân |

Chiến dịch theo mùa: tạo trong mục **Ưu đãi** (thời gian bắt đầu/kết thúc, số lượt, ngân sách). Nếu mã đã tồn tại trên Production, migration **không** tạo trùng (xem pre-check P2).

## 4. PLUS dùng thử 24 giờ

- Dùng lại luồng dùng thử Migration 15 (không tạo hệ thống mới, không cấp hàng loạt).
- Thêm giới hạn: lượt/phút, số tác vụ đồng thời, hạn mức theo công cụ (`feature_caps`). Admin chỉnh tại **Tăng trưởng → Chương trình** (`admin_update_trial_limits`).
- Hết 24 giờ → tự về FREE ngay tại thời điểm gọi (không cần cron).
- Kiểm thử T1–T4: **PASS** (PGlite). Production: **NOT RUN**.

## 5. Giới thiệu đồng nghiệp

- Mỗi giáo viên có mã `EDU-XXXXXX` và đường dẫn `?ref=`. Mã trên đường dẫn được giữ qua bước đăng ký / xác minh email (localStorage, chỉ mã, không dữ liệu cá nhân), được ghi nhận 1 lần phía máy chủ (`claim_referral_code`).
- Chặn: tự giới thiệu, vòng lặp, mã sai, khách đã từng mua, ghi nhận lần 2, quá hạn nhập mã sau đăng ký.
- Người được giới thiệu: tự động giảm 10% đơn đầu (nếu có ưu đãi khác tốt hơn thì dùng ưu đãi đó – WELCOME20 20% thắng, **không phải 30%**).
- Người giới thiệu: **7 ngày** khi người được giới thiệu thanh toán đơn đầu thành công; cộng vào gói trả phí cá nhân đang có (không tạo giá trị khấu trừ). Tài khoản FREE: thưởng ở trạng thái chờ, tự áp dụng khi mua gói cá nhân.
- Hoàn tiền đơn đầu: hủy ghi nhận, đánh dấu thưởng đã cấp để Admin xử lý (không tự thu hồi ngày đã dùng).
- Kiểm thử R1–R16: **PASS**. Browser: liên kết `?ref=edu-ab12cd` được chuẩn hóa và lưu thành `EDU-AB12CD` – **PASS** (local). Production: **NOT RUN**.

## 6. Thưởng góp ý hữu ích

- Admin bấm **Duyệt thưởng góp ý hữu ích** trong mục Góp ý (`admin_grant_feedback_reward`): chống cấp trùng, có thời gian chờ giữa 2 lần thưởng của cùng giáo viên.
- Giáo viên kích hoạt tại **Ưu đãi & Giới thiệu → Phần thưởng**: đang có PLUS trả phí → cộng 3 ngày; còn lại → 3 ngày PLUS (override nguồn `reward`).
- Danh sách góp ý của giáo viên hiển thị trạng thái thưởng.
- Kiểm thử F1–F7: **PASS**. Production: **NOT RUN**.

## 7. Cộng tác viên (affiliate)

- Giáo viên đăng ký; Admin duyệt / tạm dừng / từ chối, đặt tỷ lệ.
- Hoa hồng **5% trên số tiền thực thu** (sau ưu đãi và khấu trừ), lưu tỷ lệ tại thời điểm đơn. Đơn qua cộng tác viên chỉ có hoa hồng (không cộng thêm 7 ngày giới thiệu).
- Vòng đời: `pending` → (sau thời gian chờ đối soát) `approved` → `payable` → `paid`; `rejected` / `reversed`.
- **Chi trả thủ công**: Admin chuyển khoản ngoài hệ thống, sau đó ghi nhận mã giao dịch (`admin_record_affiliate_payout`). Hệ thống **không chuyển tiền**, không thể ghi nhận trả 2 lần.
- Hoàn tiền sau khi đã trả: đánh dấu cho Admin xử lý, không tự thu hồi.
- Bảng điều khiển cộng tác viên chỉ có số tổng hợp, không lộ danh tính khách hàng.
- Xuất Excel danh sách hoa hồng, cộng tác viên, giới thiệu (Admin).
- Kiểm thử A1–A9: **PASS**. Production: **NOT RUN**.

## 8. Giao diện giáo viên

| Hạng mục | Trạng thái |
|---|---|
| Mục **Ưu đãi & Giới thiệu**: Ưu đãi của tôi / Giới thiệu bạn bè / Phần thưởng / Cộng tác viên | Đã làm – `tsc`, build, lint **PASS**; dữ liệu thật **BLOCKED** (cần Migration 18) |
| Mục **Hướng dẫn**: tìm kiếm, lọc nhóm, bài thu gọn, chỉ hiện video khi có URL thật | Đã làm – hoạt động cả trước Migration 18 (đọc cột cũ) |
| Trang thanh toán: thông báo “đã áp dụng ưu đãi tốt hơn” | Đã làm |
| Trước Migration 18: các tab hiển thị “chưa áp dụng”, không lỗi trang | Đã xử lý bằng phân loại lỗi `RPC_NOT_DEPLOYED` |

## 9. Admin (tận dụng Admin hiện tại)

- Mục mới **Tăng trưởng**: Chương trình (bật/tắt + thông số + giới hạn dùng thử, bắt buộc lý do) · Ưu đãi nâng cao (phạm vi, ngân sách, điều kiện gia hạn/quay lại) · Giới thiệu · Phần thưởng (thu hồi thưởng chưa cấp) · Cộng tác viên · Hoa hồng & chi trả · Thống kê · Nhật ký.
- Góp ý: nút **Duyệt thưởng góp ý hữu ích**.
- FAQ: loại bài (FAQ/Hướng dẫn), video, ảnh (chỉ https) + 8 nhóm nội dung mới.
- Mọi RPC kiểm tra `is_admin()` phía máy chủ và ghi `admin_activity_logs` (module `growth`).
- Kiểm thử: `tsc` **PASS**, vitest **195/195 PASS**, build **PASS**. Thao tác trên Production: **NOT RUN**.

## 10. Thống kê kinh doanh

`admin_get_growth_analytics(from, to)`: tài khoản mới, trial bắt đầu/kết thúc/chuyển đổi, đơn BASIC/PLUS/nhóm, mới/gia hạn/nâng cấp, khách quay lại, giá niêm yết, tổng ưu đãi, khấu trừ, **doanh thu thực thu**, hoàn tiền, giới thiệu, ngày thưởng, hoa hồng, chi phí AI ước tính, số liệu theo ngày (xuất Excel). Kiểm thử N1–N2: **PASS**.

## 11. Chống lạm dụng & bảo mật

- Người dùng **không** đọc/ghi trực tiếp các bảng mới (RLS bật, không policy cho người dùng); chỉ qua RPC `SECURITY DEFINER` với `auth.uid()`.
- Không tự cấp thưởng/trial/hoa hồng hàng loạt; mọi thưởng có khóa duy nhất theo nguồn (`reward_ledger` UNIQUE source, `affiliate_commissions` UNIQUE order).
- Trần ngày thưởng giới thiệu / 90 ngày; thời gian chờ thưởng góp ý; hạn nhập mã sau đăng ký.
- Kiểm thử S2–S3 (không giả mạo thưởng, thống kê chỉ Admin) bằng phiên `authenticated` thật trên PGlite: **PASS**. RLS trên Production: **NOT RUN**.
- Không có secret mới, không thay đổi Edge Function (chữ ký `create_subscription_order`, `get_my_upgrade_quote` giữ nguyên).
- Không gửi email/thông báo hàng loạt.

## 12. Kết quả kiểm thử tổng hợp

| Bộ | Kết quả |
|---|---|
| `npm run test:sql` – Migration 17 (83 kịch bản) | **PASS 83/83** |
| `npm run test:sql` – Migration 18 (66 kịch bản) | **PASS 66/66** |
| Pre-check / post-check SQL Migration 18 chạy thử trên PGlite | **PASS** (không lỗi, đúng kỳ vọng) |
| Web: `tsc -b`, vitest 576/576, `oxlint`, build | **PASS** |
| Admin: `tsc -b`, vitest 195/195, build | **PASS** |
| Browser local: lưu mã `?ref=` | **PASS** |
| payOS thật, webhook thật, RLS trên Production | **NOT RUN** |
| Dữ liệu thật trong Ưu đãi / Phần thưởng / Cộng tác viên | **BLOCKED** (Migration 17 + 18 chưa chạy) |

## 13. BẢNG CHÍNH SÁCH – ĐÃ DUYỆT 14/12/2026

**Chủ dự án đã duyệt toàn bộ bảng như đề xuất (14/12/2026).** Các giá trị này đã là mặc định trong Migration 18, không cần sửa code hay SQL. Chương trình **vẫn TẮT** cho tới khi chạy Migration 17 + 18 và bật trong Admin. Admin chỉnh được tại **Tăng trưởng → Chương trình** mà không cần sửa code.

| Nhóm | Thông số | Đề xuất | Ghi chú |
|---|---|---|---|
| Dùng thử PLUS | Thời lượng | 24 giờ | Theo yêu cầu |
| | Trần toàn hệ thống | 400 lượt AI/ngày, ngân sách 200.000đ/ngày | Giữ cấu hình Migration 15 |
| | Lượt / phút | 3 | Mới |
| | Tác vụ đồng thời | 1 | Mới |
| | Hạn mức theo công cụ | Không đặt giới hạn riêng (`{}`) | Đã duyệt; chỉ áp dụng lượt/phút, đồng thời và trần hệ thống |
| Giới thiệu | Thưởng người giới thiệu | 7 ngày | Theo yêu cầu |
| | Giảm cho người được giới thiệu | 10% đơn đầu | Theo yêu cầu, không cộng dồn |
| | Hạn nhập mã sau đăng ký | 30 ngày | Đề xuất |
| | Trần ngày thưởng / 90 ngày | 28 ngày (4 người) | Đề xuất chống lạm dụng |
| | Hạn dùng thưởng đang chờ | 180 ngày | Đề xuất |
| | Áp dụng thưởng cho | Gói trả phí cá nhân | Không cộng vào gói nhóm |
| Thưởng góp ý | Số ngày PLUS | 3 ngày | Theo yêu cầu |
| | Thời gian chờ giữa 2 lần | 90 ngày | Đề xuất |
| | Hạn kích hoạt | 60 ngày | Đề xuất |
| Cộng tác viên | Hoa hồng | 5% số tiền thực thu | Theo yêu cầu |
| | Thời gian chờ đối soát | 7 ngày | Đề xuất (sau thời hạn hoàn tiền) |
| | Loại đơn tính hoa hồng | Chỉ đơn mua mới | Đề xuất; có thể bật cả gia hạn |
| | Thời hạn ghi nhận khách | 180 ngày | Đề xuất |
| | Chi trả | Thủ công, Admin ghi nhận | Hệ thống không tự chuyển tiền |
| Mã ưu đãi | RENEW10 – cửa sổ gia hạn | 7 ngày cuối | Đề xuất |
| | COMEBACK15 – thời gian hết hạn tối thiểu | 30 ngày | Đề xuất |
| | Số lượt / ngân sách / thời gian từng mã | Chưa đặt (để trống = không giới hạn) | Nên đặt khi chuyển từng mã sang `active` trong Admin |

---

## CÔNG VIỆC CẦN CHỦ DỰ ÁN THỰC HIỆN

### Bước 0 – Điều kiện bắt buộc
1. **Migration 17 phải chạy thành công trước** (hướng dẫn trong `docs/EDUFLOW_GROUP_SUBSCRIPTION_NEXT_ACTION.md`). Hiện vẫn **chưa chạy**.
2. Bảng `teacher_feedback` đã có trên Production (đã kiểm tra).
3. Sao lưu: Supabase Dashboard → Project `xjwzlynfkjnzuwuwgvgt` → **Database → Backups** → kiểm tra có bản sao lưu gần nhất (hoặc tạo bản sao lưu thủ công nếu gói hỗ trợ).

### Bước 1 – Pre-check (chỉ đọc)
Dashboard → **SQL Editor → New query** → dán `supabase/sql-verify/phase18_01_preflight_readonly.sql` → Run.

Kỳ vọng:
- P1: `mig17 = true`, `feedback = true`, `mig18 = false`.
- P2: liệt kê các mã đã có (nếu có).
- P3: ghi lại số dòng.
- P4: `0`. P5: 0 dòng.
- P6: **Export kết quả và lưu file** (bản sao lưu định nghĩa 3 hàm sẽ bị thay).

Nếu sai bất kỳ kỳ vọng nào: **dừng lại**, gửi kết quả cho tôi.

### Bước 2 – Chạy Migration 18
SQL Editor → New query → dán **toàn bộ** `supabase/migrations/proposed/20261215_18_v2_growth_promotions_referral_affiliate.sql` → Run. File chạy trong 1 giao dịch; lỗi giữa chừng sẽ tự hoàn tác toàn bộ.

### Bước 3 – Post-check (chỉ đọc)
Dán `supabase/sql-verify/phase18_02_postcheck_readonly.sql` → Run.

Kỳ vọng:
- Q1: 7 bảng, `rls = true`.
- Q2: cả 3 chương trình `false`.
- Q3: mã seed ở `draft`.
- Q4: chỉ `promotions` tăng đúng số mã seed mới; các bảng khác **không đổi** so với P3.
- Q5: `false, false, true, false`.
- Q6: 2 trigger.

Sau đó chuyển file migration từ `proposed/` sang `migrations/`.

### Bước 4 – Rollback (nếu cần)
- Cách an toàn nhất: giữ các chương trình **TẮT** và mã ở `draft` – hệ thống hoạt động như trước (ưu đãi tự động hiện có vẫn được chọn như cũ).
- Nếu cần gỡ logic mới:
  1. Chạy `DROP TRIGGER IF EXISTS trg_v2_growth_on_activation ON public.subscription_order_activations;` và `DROP TRIGGER IF EXISTS trg_v2_growth_on_refund ON public.payment_orders;`
  2. Chạy lại 3 định nghĩa hàm đã export ở P6.
  3. Các bảng mới rỗng có thể giữ nguyên.
- **Không** xóa dữ liệu đơn hàng.

### Bước 5 – Deploy
- Edge Functions: **không cần deploy lại** cho Migration 18.
- Website: khi đồng ý, chạy:
```powershell
cd D:\ToolNhapDiem\eduflow-web; git push origin main
```
Vercel tự build. Nếu push trước Migration 18, các tab Ưu đãi/Phần thưởng/Cộng tác viên sẽ báo “chưa áp dụng”, trang Hướng dẫn vẫn hoạt động.

### Bước 6 – Bật chương trình (chỉ sau khi duyệt bảng chính sách)
Admin → **Tăng trưởng → Chương trình** → bật từng chương trình, nhập lý do → Lưu. Mã ưu đãi: Admin → **Ưu đãi** → đặt số lượt / ngân sách / thời gian → chuyển `active`. Kiểm thử bằng 2 tài khoản giáo viên thật với đơn payOS giá trị nhỏ trước khi công bố.
