# EDUFLOW V2 – BÁO CÁO NGHIỆM THU: THÀNH VIÊN & LỜI MỜI GÓI NHÓM

Ngày: 15/12/2026 · Website `eduflow-web` (git `main`, commit chưa push: `6c5ffe3`, `1b02769`, `c580cb3`) · Admin `eduflow-bank-admin` (cục bộ, không có git).

Ký hiệu: **PASS** = đã chạy kiểm thử và đạt · **FAIL** · **BLOCKED** = không chạy được vì phụ thuộc chưa có · **NOT RUN** = chưa chạy.

> **Tình trạng Production (kiểm tra chỉ đọc lúc 15/12/2026):** `subscription_group_plans` và `reward_ledger` đều trả 404 PGRST205.
> Nghĩa là **Migration 17 và 18 chưa chạy**, Migration 19 cũng chưa. Vì vậy trên website thật, mục Nhóm của tôi sẽ báo "chưa kích hoạt".
> Toàn bộ chức năng bên dưới đã kiểm thử trên PostgreSQL 17 (PGlite) với phiên `authenticated` thật, **chưa** kiểm thử trên Production.

---

## 1. Rà soát – phần đã có và được tái sử dụng (Migration 17)

| Thành phần | Có sẵn | Xử lý |
|---|---|---|
| `subscription_groups` (1 nhóm/chủ, seat_limit ≤ 3, CHECK) | Có | Giữ nguyên |
| `subscription_group_members` (lịch sử đầy đủ, UNIQUE 1 nhóm đang hoạt động/người) | Có | Giữ nguyên |
| `subscription_group_invitations` (chỉ lưu SHA-256 token, dùng 1 lần, có hạn) | Có | Mở rộng: trạng thái `requested`, phát hành lại |
| `subscription_group_events` (nhật ký append-only) | Có | Thêm loại sự kiện |
| Kích hoạt sau thanh toán: tạo nhóm + owner membership idempotent, gia hạn/nâng cấp giữ Group ID | Có | Giữ nguyên (kiểm thử lại G1–G2, E4) |
| `fn_v2_entitlement_core` + `rpc_reserve_ai_quota` (1 nguồn quota/request, quota nhóm + từng người, rate limit, đồng thời) | Có | Giữ nguyên |
| RPC lời mời/chấp nhận/rời/xóa, trang Nhóm của tôi | Có | Hoàn thiện (bên dưới) |
| Thông báo: bảng `trial_notifications` (chỉ dùng thử, **chưa hiển thị ở đâu**) | Có | Dùng lại cho thông báo nhóm + hiển thị thật |
| Chuông thông báo trên thanh trên cùng | Nội dung **tĩnh, không thật** | Thay bằng thông báo thật |

**Vì sao "mời thành viên chưa hoạt động" trên website thật:** Database Production chưa có Migration 17. Mã nguồn đã có sẵn, nhưng mọi RPC nhóm đều trả "chưa kích hoạt".

## 2. Phần đã hoàn thiện (Migration 19 + web + Admin)

| Hạng mục | Kết quả |
|---|---|
| Lời mời theo email (chuẩn hóa, kiểm tra trùng, không cho dò tài khoản) | Đã làm – PASS (I1–I9) |
| Lời mời hiện ngay trong ứng dụng của người nhận đã có tài khoản xác minh; chấp nhận / từ chối không cần token | Đã làm – PASS (I8–I12, S12) |
| Liên kết `/group/invite/<token>` | Đã làm – PASS (unit test + trình duyệt) |
| Liên kết chung (không gắn email) → **yêu cầu tham gia**, chủ nhóm duyệt mới cấp chỗ | Đã làm – PASS (I17–I24) |
| Bắt buộc email đã xác minh | Đã làm – PASS (I17) |
| Lời mời / yêu cầu đang chờ **giữ chỗ**; hết hạn theo giờ máy chủ, không cần Cron | Đã làm – PASS (I6, S7–S9) |
| Tạo lại liên kết (liên kết cũ mất hiệu lực, giới hạn 3 lần/ngày) | Đã làm – PASS (S10–S11) |
| Không quá 3 tài khoản; 2 người cùng nhận chỗ cuối → chỉ 1 người vào | Đã làm – PASS (S1, S5) |
| Thành viên của nhóm **đã hết hạn** được vào nhóm khác; membership cũ kết thúc (không bao giờ thuộc 2 nhóm) | Đã làm – PASS (X4) |
| Chống luân chuyển chỗ: tối đa 4 thành viên mới / nhóm / 30 ngày | Đã làm – PASS (C1) |
| Thông báo trong ứng dụng (14 loại, chống trùng) | Đã làm – PASS (I7, I14, I22, S4, S6, S8, S12, E5, X3, X7) |
| Trang Nhóm của tôi kiểu gói gia đình (ô thành viên, chỗ trống, hộp thoại mời, duyệt yêu cầu, lịch sử, thanh toán) | Đã làm – build/lint/tsc PASS; giao diện có dữ liệu thật: **BLOCKED** (cần Migration 17–19) |
| Admin: chính sách, dấu hiệu bất thường, hủy lời mời, đưa thành viên ra khỏi nhóm, lịch sử | Đã làm – 199/199 test PASS; thao tác thật: **BLOCKED** |

## 3. Database – Migration 19

File: `supabase/migrations/proposed/20261216_19_v2_group_membership_invitations.sql`. Chạy **sau** Migration 17 → teacher_feedback → 18. Toàn bộ file nằm trong 1 giao dịch.

| Thay đổi | Mô tả |
|---|---|
| `subscription_group_invitations` + `requested_by`, `requested_at`, `reissue_count`, `last_reissued_at` | Trạng thái mới `requested` (CHECK đi kèm người yêu cầu), index theo email / người yêu cầu |
| `subscription_group_events` | Thêm `invitation_expired`, `invitation_reissued`, `join_requested`, `join_approved`, `join_rejected`, `admin_policy_update` |
| `trial_notifications` + `dedupe_key` (UNIQUE theo người dùng) | Thêm 14 loại thông báo nhóm. Người dùng **không** INSERT được (chỉ SELECT và cập nhật `is_read` của mình) |
| `system_settings.group_membership_policy` | Bổ sung khóa mới, giữ giá trị Admin đã chỉnh. Hạn lời mời 72h → 168h **chỉ khi chưa ai chỉnh** |
| Hàm nội bộ (không cấp cho người dùng) | `fn_v2_group_join_core`, `fn_v2_accept_invitation_core`, `fn_v2_expire_group_invitations`, `fn_v2_notify`, `fn_v2_display_name`, trigger `trg_v2_group_event_notify` |
| RPC giáo viên | `accept_group_invitation` (viết lại), `accept_group_invitation_by_id`, `decline_group_invitation_by_id`, `preview_group_invitation` (viết lại), `create_group_invitation` (viết lại), `reissue_group_invitation`, `revoke_group_invitation` (viết lại), `respond_group_join_request`, `remove_group_member` (giới hạn chỉ tính thao tác của chủ nhóm), `get_my_group` (viết lại), `get_my_group_invitations`, `sync_my_group_notifications` |
| RPC Admin | `admin_get_group_policy`, `admin_update_group_policy` (kiểm tra miền giá trị, từ chối khóa lạ như `seat_limit`, ghi nhật ký), `admin_get_group_abuse_signals`, `admin_revoke_group_invitation`, `admin_remove_group_member` |

**RLS / quyền.** Không đổi chính sách RLS của các bảng nghiệp vụ (lớp, học sinh, điểm, tài liệu vẫn theo `teacher_id`/`owner_id`). Mọi hàm mới đều:
- là `SECURITY DEFINER`;
- cố định `search_path`;
- `REVOKE` khỏi `PUBLIC` và `anon`;
- chỉ cấp `authenticated` cho RPC giáo viên/Admin. Hàm nội bộ chỉ cấp `service_role`.

## 4. Quy trình

**Tạo nhóm.** Đi qua luồng thanh toán có sẵn:
1. Báo giá phía máy chủ → đơn payOS → webhook đã xác minh.
2. `rpc_activate_paid_subscription` tạo nhóm và gán chủ nhóm làm owner. Webhook lặp lại không tạo nhóm thứ hai (G1–G2).
3. Gia hạn / nâng cấp giữ Group ID và danh sách thành viên (E4).

**Mời thành viên.** Chủ nhóm bấm **Mời thành viên** → hộp thoại (trên điện thoại là bottom sheet), có 2 cách:
- **Tạo lời mời theo email.** Người nhận đã có tài khoản xác minh sẽ thấy lời mời trong ứng dụng và trong chuông thông báo. Chủ nhóm sao chép liên kết để gửi qua Zalo, Messenger hoặc email cá nhân. Hệ thống **không** gửi email và không ghi là đã gửi (`email_sent = false`).
- **Tạo liên kết chung.** Ai mở liên kết chỉ gửi được *yêu cầu*; chủ nhóm phải bấm Duyệt.

**Nhận lời mời.**
1. Mở liên kết: token được xóa khỏi thanh địa chỉ và lưu tạm trên thiết bị 7 ngày.
2. Nếu chưa đăng nhập: hiện thanh "Bạn được mời…" với nút Đăng nhập / Tạo tài khoản.
3. Sau khi đăng ký và xác minh email (liên kết xác minh mở tab mới vẫn giữ được lời mời), ứng dụng mở thẳng mục Nhóm của tôi với thẻ lời mời.
4. Người nhận phải bấm **Chấp nhận** rõ ràng. Không có open redirect: chỉ đổi đường dẫn về `/`.

**Chấp nhận (máy chủ).** Theo thứ tự:
1. Khóa hàng nhóm, rồi khóa hàng lời mời.
2. Kiểm tra trạng thái, hạn, thu hồi.
3. Kiểm tra nhóm còn hiệu lực.
4. Kiểm tra email đã xác minh và đúng người nhận.
5. Kiểm tra nhóm khác, giới hạn thay đổi, số chỗ.
6. Thêm membership, đánh dấu lời mời đã dùng, ghi nhật ký, tạo thông báo.

Tất cả nằm trong một giao dịch. Bấm lại lần nữa là idempotent.

**Rời / bị xóa.**
- Có hộp xác nhận. Quyền lợi nhóm mất ngay ở request kế tiếp: quyền lợi tính lại từ Database mỗi lần, không dựa vào cache hay JWT (E6).
- Tài khoản, dữ liệu, lịch sử usage và gói cá nhân còn hạn được giữ nguyên.
- Chủ nhóm không rời được. Chưa có chuyển quyền sở hữu.

## 5. Quyền lợi & hạn mức AI

- Không đổi engine. Mỗi request AI chỉ tính vào **một** nguồn (E2, E3).
- Quota nhóm đếm theo `group_id`, nên không reset khi thay thành viên (E7). Quota từng người đếm toàn bộ lượt của người đó, nên vào lại nhóm không được thêm quota.
- Hết quota nhóm chỉ chặn tác vụ AI, các chức năng khác vẫn dùng được.
- Hạn mức hiện tại:
  - BASIC nhóm: 80 lượt/tháng.
  - PLUS nhóm: 300 lượt/tháng, 50 lượt/ngày (phương án A đã duyệt).
  - Admin chỉnh riêng từng nhóm tại Admin → Gói nhóm.

## 6. Thông báo

| Sự kiện | Người nhận |
|---|---|
| Nhận lời mời / nhắc lời mời | Người được mời (nếu có tài khoản xác minh) |
| Lời mời được chấp nhận, bị từ chối, hết hạn, có yêu cầu tham gia, thành viên rời | Chủ nhóm |
| Được duyệt (tham gia nhóm) / yêu cầu bị từ chối / bị xóa khỏi nhóm | Thành viên liên quan |
| Gia hạn, nâng cấp | Tất cả thành viên |
| Sắp hết hạn (3 ngày), đã hết hạn, hạn mức ≥ 80%, hết hạn mức | Từng thành viên, tính theo giờ máy chủ khi mở ứng dụng |

Thông báo không chứa token hay dữ liệu thanh toán (SEC7) và không gửi trùng (X3).

## 7. Admin (Admin → Gói nhóm)

- Có sẵn từ trước: danh sách, tìm kiếm, lọc theo trạng thái; chi tiết thành viên, quota dùng / lỗi, đơn hàng; quota riêng; tạm khóa.
- Mới: khung **Chính sách thành viên & dấu hiệu bất thường**:
  - sửa các thông số, bắt buộc nhập lý do, có ghi nhật ký;
  - xem nhóm/tài khoản thay đổi thành viên bất thường. Hệ thống **không tự khóa** tài khoản, vì nhiều giáo viên có thể dùng chung mạng trường.
- Trong chi tiết nhóm, mới thêm:
  - danh sách lời mời kèm nút **Hủy lời mời**;
  - nút **Đưa ra khỏi nhóm**, không tính vào giới hạn của chủ nhóm;
  - nhãn lịch sử bằng tiếng Việt.
- Admin không sửa được lịch sử thanh toán, usage hay dữ liệu riêng của thành viên.

## 8. Kết quả kiểm thử

| Bộ | Kết quả |
|---|---|
| `npm run test:sql` – Migration 17 (83 kịch bản) | **PASS 83/83** |
| `npm run test:sql` – Migration 18 (66 kịch bản, chạy cả khi có Migration 19) | **PASS 66/66** |
| `npm run test:sql` – Migration 19 (74 kịch bản: G, I, S, E, C, X, SEC, A) | **PASS 74/74** |
| Pre-check / post-check Migration 19 chạy thử trên PGlite | **PASS** (đúng kỳ vọng) |
| Web: `tsc -b`, vitest 583/583, `oxlint` (0 lỗi), build | **PASS** |
| Admin: `tsc -b`, vitest 199/199, build | **PASS** |
| Trình duyệt local: mở `/group/invite/<token>` khi chưa đăng nhập (desktop + mobile 375px) | **PASS**: token bị xóa khỏi thanh địa chỉ, được giữ trên thiết bị, hiện thanh mời, nút Tạo tài khoản mở form đăng ký |
| Trang Nhóm của tôi / Admin có dữ liệu thật (desktop, tablet, PWA) | **BLOCKED**: Production chưa có Migration 17–19 |
| Thanh toán payOS thật, webhook thật, RLS trên Production với tài khoản thật | **NOT RUN** |

**Lưu ý kiểm thử.** Bộ test Migration 17 dùng liên kết chung để vào nhóm ngay. Migration 19 cố ý đổi hành vi này thành "gửi yêu cầu, chủ nhóm duyệt", nên bộ đó tiếp tục kiểm Migration 17 trên chuỗi không có Migration 19. Hành vi cuối cùng do bộ Migration 19 kiểm.

## 9. Kết quả bảo mật (PGlite, phiên `authenticated` thật – không dùng service role)

| Kiểm tra | Kết quả |
|---|---|
| Truy cập chéo nhóm; thành viên tự nâng owner, tự thêm membership, tự sửa seat limit / quota (SEC1–SEC3) | PASS |
| Đọc bảng lời mời (hash token) (SEC4); replay token đã dùng / bị thay (I9, I20, S10) | PASS |
| Đọc thông báo người khác / giả mạo thông báo (SEC5–SEC6) | PASS |
| Không lưu token gốc trong thông báo / nhật ký (SEC7) | PASS |
| Chủ nhóm không đọc / sửa được lớp học của thành viên và ngược lại (SEC8–SEC9) | PASS |
| Thành viên không thấy email, id người khác, chu kỳ thanh toán, lịch sử nhóm (SEC10) | PASS |
| `anon` không gọi được RPC lời mời (SEC11); không dò được tài khoản qua API mời (I3, I10) | PASS |
| Không có secret mới; không dùng Service Role Key ở web/Admin | Đạt (rà soát mã) |

## 10. CHÍNH SÁCH – ĐÃ DUYỆT 15/12/2026

**Chủ dự án đã duyệt toàn bộ bảng dưới đây như đề xuất (15/12/2026).** Các giá trị đã là mặc định trong Migration 19, không cần sửa code hay SQL.

| Chính sách | Giá trị đã duyệt |
|---|---|
| Hạn lời mời | **7 ngày** (168 giờ) |
| Liên kết chung | Chủ nhóm phải duyệt người vào |
| Bắt buộc email đã xác minh | Có |
| Lời mời / nhóm / 24 giờ | 10 |
| Tạo lại liên kết / 24 giờ | 3 |
| Chủ nhóm xóa thành viên / 30 ngày | 3 |
| Thành viên mới / nhóm / 30 ngày | 4 |
| Số lần một tài khoản vào nhóm / 30 ngày | 2 |
| Chờ trước khi vào lại cùng nhóm | 24 giờ |
| Báo sắp hết hạn | trước 3 ngày |
| Báo gần hết hạn mức | 80% |
| **Vừa có gói cá nhân vừa thuộc nhóm** | Dùng gói **cấp cao hơn**; cùng cấp thì dùng **gói cá nhân**. Mỗi request chỉ tính 1 nguồn quota. Không hủy, không đổi gói cá nhân. Khi nguồn đang dùng hết hạn mức thì **không** tự chuyển sang nguồn kia. (Đây là hành vi của Migration 17, test E1–E2) |

Mọi thông số đều sửa được tại Admin → Gói nhóm → Chính sách thành viên, không cần sửa code.

## 11. Email

- **Không cần cấu hình email** cho phiên bản này. Lời mời đến người nhận qua thông báo trong ứng dụng và liên kết do chủ nhóm tự gửi.
- SMTP trong Supabase (Authentication → Emails → SMTP Settings) chỉ phục vụ email xác thực, không gửi được lời mời nhóm.
- Nếu sau này muốn gửi email lời mời:
  - cần một nhà cung cấp email giao dịch (ví dụ Resend), một Edge Function gửi mail, và khai báo secret qua Dashboard → Edge Functions → Secrets (không gửi secret qua chat);
  - cần xác thực tên miền gửi (SPF/DKIM).
  - Chưa triển khai vì phát sinh chi phí và cần anh/chị đồng ý.

## 12. Edge Functions

Không có Edge Function mới hay thay đổi. Web gọi RPC bằng phiên người dùng.

## 13. CÔNG VIỆC CẦN CHỦ DỰ ÁN THỰC HIỆN

Project Reference: `xjwzlynfkjnzuwuwgvgt`. Thứ tự bắt buộc:
1. Migration 17 (`docs/EDUFLOW_GROUP_SUBSCRIPTION_NEXT_ACTION.md`)
2. Migration 18 (`docs/EDUFLOW_V2_PROMOTION_REFERRAL_AFFILIATE_REPORT.md`, mục CÔNG VIỆC CẦN CHỦ DỰ ÁN THỰC HIỆN)
3. Migration 19 (dưới đây)

**Bước 1 – Sao lưu.** Dashboard → **Database → Backups**: kiểm tra có bản sao lưu gần nhất.

**Bước 2 – Pre-check (chỉ đọc).** Dashboard → **SQL Editor → New query**, dán `supabase/sql-verify/phase19_01_preflight_readonly.sql` → Run.
- Kỳ vọng:
  - P1: `mig17 = true, mig18 = true, mig19 = false`.
  - P2: `0 | 0 | 0`.
  - P3: ghi lại số liệu.
  - P4: ghi lại chính sách hiện tại.
  - P5: **Export và lưu file** (bản sao lưu 7 hàm sẽ bị thay).
- Sai kỳ vọng nào thì dừng và gửi kết quả cho tôi.

**Bước 3 – Chạy Migration 19.** New query → dán toàn bộ `supabase/migrations/proposed/20261216_19_v2_group_membership_invitations.sql` → Run. Nếu lỗi, toàn bộ tự hoàn tác.

**Bước 4 – Post-check (chỉ đọc).** Dán `supabase/sql-verify/phase19_02_postcheck_readonly.sql` → Run. Kỳ vọng:

| Mục | Kỳ vọng |
|---|---|
| Q1 | 4 cột; `has_requested = true` |
| Q2 | `ttl = 168` (hoặc giá trị Admin đã chỉnh), `approval = true`, `churn_cap = 4` |
| Q3 | `true, false, false, false, true` |
| Q4 | `false, false, false` |
| Q5 | 1 dòng |
| Q6 | 0 dòng |
| Q7 | số liệu giống P3 |

Sau đó chuyển file migration từ `proposed/` sang `migrations/`.

**Bước 5 – Khắc phục nếu cần.**
- Chạy lại các định nghĩa hàm đã export ở P5.
- Chạy `DROP TRIGGER IF EXISTS trg_v2_group_event_notify ON public.subscription_group_events;`
- Các cột mới tương thích ngược, có thể giữ nguyên.
- Không xóa dữ liệu nhóm hay đơn hàng.

**Bước 6 – Deploy website** (khi anh/chị đồng ý):
```powershell
cd D:\ToolNhapDiem\eduflow-web; git push origin main
```

**Bước 7 – Kiểm thử thật với 3 tài khoản giáo viên.**
1. Mua BASIC nhóm bằng đơn nhỏ trong allowlist.
2. Mời bằng email và bằng liên kết; người được mời chấp nhận; chủ nhóm duyệt yêu cầu.
3. Thử người thứ tư → bị chặn.
4. Thử rời nhóm và bị xóa → quyền lợi mất ngay.
5. Gia hạn → giữ nguyên thành viên.

## 14. File đã chỉnh sửa

**Website**
- `supabase/migrations/proposed/20261216_19_v2_group_membership_invitations.sql`
- `supabase/sql-verify/phase19_01_preflight_readonly.sql`, `phase19_02_postcheck_readonly.sql`
- `scripts/sql-tests/test_m19_group_membership.mjs`, `package.json`
- `src/services/groupSubscriptionService.ts`, `src/services/notificationService.ts`
- `src/components/subscription/MyGroupView.tsx`
- `src/components/layout/NotificationBell.tsx`, `AppTopbar.tsx`, `mobile/MobileHeader.tsx`
- `src/App.tsx`
- `src/utils/__tests__/groupSubscription.test.ts`, `responsiveLayout.test.ts`
- `docs/screenshots/group-invite-signed-out-{desktop,mobile}.jpg`

**Admin**
- `src/services/adminGroupService.ts`
- `src/components/views/AdminGroupsView.tsx`
- `src/services/__tests__/adminGroupService.test.ts`

**Ảnh giao diện**
- `docs/screenshots/group-invite-signed-out-desktop.jpg`
- `docs/screenshots/group-invite-signed-out-mobile.jpg`
- Ảnh trang Nhóm của tôi / Admin có dữ liệu: BLOCKED tới khi Production có Migration 17–19.
