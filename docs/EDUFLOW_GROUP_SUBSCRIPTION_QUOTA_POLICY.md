# EduFlow V2 – Chính sách hạn mức AI (cá nhân & nhóm)

Trạng thái: **PLUS nhóm – chủ dự án đã chọn phương án A (300/tháng, 50/ngày) ngày 14/12/2026.** BASIC nhóm 80/16 theo đề xuất. Migration 17 seed đúng các giá trị này, vẫn để `quota_status = 'pending_approval'` và `is_purchasable = false`; chỉ chuyển "Đã duyệt" trong Admin khi mở bán (bước có audit).

## 1. Quota hiện tại (đã xác minh từ mã nguồn + migration)

| Gói | `ai_daily_limit` | `ai_monthly_limit` | Ý nghĩa |
|---|---:|---:|---|
| FREE | 0 | 0 | Không có công cụ AI tiêu hao quota |
| BASIC | 8 | 40 | 8 lượt/ngày, 40 lượt/tháng |
| PLUS | 25 | 180 | 25 lượt/ngày, 180 lượt/tháng |

- "Lượt" = `ai_usage.units_consumed`. Mỗi tác vụ mặc định 1 đơn vị (giáo án tiết, kế hoạch tuần, thuyết giảng, hỏi đáp nhanh, sinh lại câu). Bài kiểm tra Hybrid: `ceil(số câu AI / 15)` đơn vị (biến `ASSESSMENT_BASE_QUOTA_UNITS`).
- Chu kỳ reset: ngày và **tháng dương lịch** theo `Asia/Ho_Chi_Minh` (`usage_date`, `usage_month`). Gói 3/12 tháng **không** cấp trước quota nhiều tháng.
- Chỉ trạng thái `reserved` và `succeeded` được tính. Lỗi trước/khi gọi nhà cung cấp → `refunded`.
- Endpoint dùng quota máy chủ: `ai-teaching-assistant`, `generate-exam` (đều qua `rpc_reserve_ai_quota`). Các hàm frontend gọi Gemini trực tiếp (`geminiExamService`, `aiCommentaryGenerator`, `imageOcrProcessor`) dùng **khóa của chính giáo viên** hoặc chỉ chạy dev – không tiêu tốn ngân sách EduFlow.
- Quota cá nhân **giữ nguyên** sau Migration 17.

## 2. Mô hình quota nhóm (Migration 17)

Mỗi request AI chỉ tính vào **một nguồn** (`ai_usage.quota_source`): `personal`, `group`, `override`, `trial`.

Với nhóm, request phải qua **tất cả** lớp (theo thứ tự, trong một transaction có advisory lock theo user và theo nhóm):

1. Quyền tính năng theo cấp (BASIC/PLUS).
2. Rate limit thành viên (lượt/60 giây, đếm cả lượt lỗi → chống spam).
3. Rate limit nhóm.
4. Tác vụ đồng thời của thành viên (`reserved` < 10 phút).
5. Tác vụ đồng thời của nhóm.
6. Quota ngày/tháng của **thành viên** – đếm **toàn bộ** lượt của người đó trong ngày/tháng (mọi nguồn).
7. Quota ngày/tháng của **nhóm** – đếm mọi lượt có `group_id` (kể cả thành viên đã rời).
8. Giới hạn theo công cụ (`feature_monthly_caps`, tùy chọn).

Hệ quả chống lạm dụng:
- Rời nhóm / tham gia lại / nâng cấp / gia hạn sớm **không reset** quota (đếm theo người dùng + theo nhóm, không theo membership).
- Xóa thành viên rồi thêm người mới **không** tạo thêm quota nhóm (lượt cũ vẫn tính vào nhóm).
- Hết quota thành viên → chỉ người đó bị chặn; hết quota nhóm → cả nhóm bị chặn tác vụ AI; chức năng không dùng AI vẫn hoạt động.

Quota hiệu lực của nhóm = `MAX(cấu hình hiện hành, snapshot lúc mua)` → Admin **tăng** quota áp dụng ngay; **giảm** chỉ áp dụng từ kỳ gia hạn sau (bảo toàn quyền lợi đã cam kết). `quota_override` của Admin (có lý do + audit) áp dụng tuyệt đối để xử lý lạm dụng.

## 3. Đề xuất quota nhóm (cần duyệt)

Giả định chi phí: **350đ / lượt** – lấy từ cấu hình hiện có `trial_program_config.estimated_cost_per_ai_unit_vnd` (model `gemini-3.5-flash-lite`). **Chưa đối soát với hóa đơn nhà cung cấp.** Chi phí dưới đây là mức **tối đa** khi dùng hết quota.

| Gói | Giá 1T | Giá bq/tháng gói 12T | Quota tháng | Chi phí AI tối đa | % giá 1T | % giá bq 12T |
|---|---:|---:|---:|---:|---:|---:|
| BASIC cá nhân (hiện hành) | 99.000 | 74.917 | 40 | 14.000 | 14% | 19% |
| PLUS cá nhân (hiện hành) | 199.000 | 158.250 | 180 | 63.000 | 32% | 40% |
| **BASIC nhóm (đề xuất)** | 139.000 | 99.917 | **80** | 28.000 | 20% | 28% |
| **PLUS nhóm – phương án A (ĐÃ CHỌN, đang seed)** | 249.000 | 183.250 | **300** | 105.000 | 42% | 57% |
| PLUS nhóm – phương án B (không chọn) | 249.000 | 183.250 | 240 | 84.000 | 34% | 46% |

Chi tiết đề xuất:

| Tham số | BASIC nhóm | PLUS nhóm (A) |
|---|---:|---:|
| Quota nhóm / tháng | 80 | 300 |
| Quota nhóm / ngày | 16 | 50 |
| Mỗi thành viên / tháng | 40 | 180 |
| Mỗi thành viên / ngày | 8 | 25 |
| Rate limit thành viên / phút | 4 | 4 |
| Rate limit nhóm / phút | 8 | 8 |
| Tác vụ đồng thời / thành viên | 2 | 2 |
| Tác vụ đồng thời / nhóm | 3 | 3 |

Lý do: nhóm hấp dẫn hơn cá nhân (BASIC nhóm 2× quota với 1,4× giá; PLUS nhóm 1,67× quota với 1,25× giá) nhưng **không** nhân 3 quota cá nhân. Không quảng cáo "AI không giới hạn".

Quyết định: PLUS nhóm dùng **phương án A (300/50)**. Lưu ý rủi ro: ở gói 12 tháng, nếu cả nhóm dùng hết quota, chi phí AI tối đa ≈ 57% giá bình quân/tháng. Theo dõi Admin → Gói nhóm → "Sử dụng AI tháng"; nếu cần giảm, giảm qua Admin (chỉ áp dụng từ kỳ gia hạn sau) hoặc đặt quota riêng cho nhóm lạm dụng. Sau 1–2 tháng có dữ liệu token thật (`admin_get_ai_usage_overview`) thì điều chỉnh.

## 4. Lỗi nhà cung cấp & hoàn lượt

| Tình huống | Trạng thái `ai_usage` | Tính quota |
|---|---|---|
| Chưa gửi tới nhà cung cấp / lỗi mạng / timeout / 4xx-5xx | `refunded` | Không |
| Nhà cung cấp trả kết quả nhưng JSON không hợp lệ / lưu DB lỗi | `refunded` + `provider_cost_incurred = true` | Không (hoàn cho giáo viên), **nhưng Admin thấy chi phí phát sinh** |
| Thành công | `succeeded` | Có |
| Retry cùng `requestId` | `IDEMPOTENT_REPLAY` | Không trừ lần 2 |
| Treo `reserved` > 10 phút | `rpc_release_stale_ai_reservations` → `refunded` | Không |

Quyết định cần duyệt: có muốn **tính** lượt khi nhà cung cấp đã phát sinh chi phí nhưng đầu ra không dùng được hay không. Hiện giữ hành vi cũ (hoàn lượt) để không thiệt cho giáo viên.

## 5. Rate limit gói cá nhân

`system_settings.ai_personal_rate_limits` (mặc định `enabled = false`) – giữ nguyên trải nghiệm hiện tại. Admin có thể bật (6 lượt/phút, 2 tác vụ đồng thời).
