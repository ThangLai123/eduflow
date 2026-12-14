# EduFlow V2 – Chính sách thanh toán, nâng cấp, gia hạn (cá nhân & nhóm)

## 1. Bảng giá (VNĐ) – Database là nguồn giá duy nhất

| Gói | 1 tháng | 3 tháng | 12 tháng | Nguồn |
|---|---:|---:|---:|---|
| FREE | 0 | 0 | 0 | `subscription_plans` |
| BASIC cá nhân | 99.000 | 199.000 | 899.000 | `subscription_plans` (giữ nguyên) |
| PLUS cá nhân | 199.000 | 399.000 | 1.899.000 | `subscription_plans` (giữ nguyên) |
| BASIC nhóm | 139.000 | 329.000 | 1.199.000 | `subscription_group_plans` (mới) |
| PLUS nhóm | 249.000 | 599.000 | 2.199.000 | `subscription_group_plans` (mới) |

- Giá nhóm cố định cho cả nhóm (1, 2 hay 3 tài khoản cùng giá). Không thu tiền từng thành viên, không hoàn tiền khi thành viên rời.
- Giá cá nhân thực tế trên Production cần xác nhận lại bằng `phase17_01_preflight_readonly.sql [P5]` (báo cáo 08/12/2026 khớp bảng trên).
- Frontend chỉ hiển thị; số tiền đơn hàng luôn do `create_subscription_order` tính lại. `p_expected_amount_vnd` từ client **chỉ** để phát hiện báo giá đổi (`QUOTE_CHANGED`).

## 2. Ma trận hành động (máy chủ quyết định – `fn_v2_compute_subscription_quote`)

| # | Hiện tại → Mục tiêu | Hành động | Khấu trừ |
|---|---|---|---|
| 1–4 | FREE → BASIC/PLUS cá nhân/nhóm | `new` | Không |
| 5–6 | BASIC/PLUS cá nhân → cùng gói cá nhân | `renewal` (nối tiếp hạn) | Không |
| 7–8 | BASIC/PLUS nhóm → cùng gói nhóm | `renewal` (nối tiếp hạn, cùng nhóm) | Không |
| 9 | BASIC cá nhân → PLUS cá nhân | `upgrade` | Có |
| 10 | BASIC cá nhân → BASIC nhóm | `upgrade` (đổi phạm vi) | Có |
| 11 | BASIC cá nhân → PLUS nhóm | `upgrade` | Có |
| 12 | PLUS cá nhân → PLUS nhóm | `upgrade` (đổi phạm vi) | Có |
| 13 | BASIC nhóm → PLUS nhóm | `upgrade` (cùng nhóm) | Có |
| 14 | Gói đã hết hạn → mua lại | `new` (nhóm: dùng lại nhóm cũ) | Không |
| – | PLUS (trả phí, còn hạn) → BASIC | **Chặn** `DOWNGRADE_NOT_SUPPORTED` | – |
| – | PLUS cá nhân → BASIC nhóm | **Chặn** `DOWNGRADE_NOT_SUPPORTED` | – |
| – | Nhóm còn hạn → cá nhân | **Chặn** `GROUP_TO_PERSONAL_NOT_SUPPORTED` (mua sau khi hết hạn) | – |
| – | Đang là thành viên nhóm khác → mua nhóm | **Chặn** `ALREADY_IN_OTHER_GROUP` (rời nhóm trước) | – |
| – | Thành viên nhóm → mua gói cá nhân | Cho phép (hai gói song song, xem §5) | – |

Nâng cấp bắt đầu **ngay** với chu kỳ mới đầy đủ; gói cũ chuyển `upgraded`, phân đoạn thanh toán cũ chuyển `consumed_by_upgrade` đúng một lần.

## 3. Khấu trừ (proration)

- Dựa trên `subscription_paid_segments` (số tiền **thực trả**, đã trừ ưu đãi) × thời gian còn lại / tổng thời gian đoạn.
- Gói dùng thử / Admin cấp (không phải `payment`) → khấu trừ 0.
- Khấu trừ ≥ giá mục tiêu → chặn `CREDIT_EXCEEDS_TARGET` + gợi ý chu kỳ dài hơn (không xóa phần dư của khách).
- Số tiền sau khấu trừ < 2.000đ → chặn `BELOW_PAYOS_MIN` (mức tối thiểu đang dùng trong hệ thống từ Migration 14–16; **chưa đối chiếu lại tài liệu payOS mới nhất** – cần chủ dự án xác nhận).
- Chống dùng lại khấu trừ: tối đa 1 đơn nâng cấp `pending`/user (UNIQUE index) + khi kích hoạt kiểm tra `source_subscription_id`, `source_subscription_version`, phân đoạn chưa bị tiêu thụ → nếu lệch: `review_required` (không mất tiền khách, Admin đối soát).

## 4. Đơn hàng, webhook, kích hoạt

- Snapshot bất biến trên `payment_orders`: người mua, gói, phạm vi, nhóm, chu kỳ, số chỗ, giá gốc, ưu đãi, khấu trừ, số tiền cuối, loại giao dịch, quota nhóm lúc mua, `pricing_version`.
- Đơn nâng cấp hết hạn sau **60 phút** (trước đây 30 phút – dễ thành `late_payment` khi chuyển khoản chậm).
- Webhook (HMAC-SHA256) và `payment-status` (truy vấn payOS) cùng gọi `rpc_record_verified_payment_event` → `rpc_retry_subscription_activation` → `rpc_activate_paid_subscription`: idempotent (UNIQUE `payment_events(provider, provider_event_id)`, UNIQUE `subscription_order_activations(payment_order_id)`, khóa hàng đơn + advisory lock user).
- Thiếu/thừa tiền, đơn hủy rồi thanh toán, thanh toán sau hạn → `mismatch_review` (không kích hoạt, chờ Admin). Doanh thu chỉ tính `paid_amount_vnd` của đơn `paid`.
- Có giao dịch đang đối soát → chặn tạo đơn mới (`RECONCILIATION_PENDING`).
- Tắt mở bán không ảnh hưởng kích hoạt giao dịch đã trả tiền hợp lệ.

## 5. Người vừa có gói cá nhân vừa là thành viên nhóm

- Không hủy, không đổi gói cá nhân.
- Quyền lợi = cấp cao hơn; **hòa cấp → ưu tiên cá nhân** (bảo toàn ngân sách nhóm).
- Mỗi request tính vào đúng 1 nguồn; hết quota không tự chuyển sang nguồn khác.
- Thời gian của gói cá nhân vẫn trôi khi đang dùng nhóm (giao diện lời mời có cảnh báo).

## 6. Kiểm soát mở bán

| Lớp | Cá nhân | Nhóm |
|---|---|---|
| Secret `PAYMENTS_ENABLED` | Có | Có |
| `system_settings.order_creation_enabled` | Có | Có |
| Mở bán từng gói | `subscription_plans.is_purchasable` | `subscription_group_plans.is_purchasable` **và** `quota_status = 'approved'` |
| Chu kỳ | `purchasable_cycles` | `purchasable_cycles` (riêng) |
| Allowlist | `allowed_scopes` chứa `personal` | `allowed_scopes` chứa `group` |

Voucher: cột mới `promotions.applicable_scopes` mặc định `{personal}` → voucher cũ **không** áp vào gói nhóm (`PROMO_SCOPE_MISMATCH`).

## 7. Nhóm hết hạn / gia hạn

Hết hạn: quyền lợi nhóm ngừng; không xóa dữ liệu, lịch sử thanh toán, usage; thành viên vẫn trong danh sách. Gia hạn/mua lại: dùng lại đúng nhóm cũ (UNIQUE 1 nhóm chưa lưu trữ / chủ nhóm).

Chưa hỗ trợ (phiên bản 1): chuyển quyền chủ nhóm, xóa chủ nhóm, nhóm > 3 người, mua thêm chỗ, hoàn tiền tự động.
