# EDUFLOW V2 – MÔ HÌNH PHÂN TÍCH CHI PHÍ VẬN HÀNH & BIÊN LỢI NHUẬN

**Ngày cập nhật:** 26/11/2026  
**Phạm vi:** Mô hình tài chính – kỹ thuật cho EduFlow V2 (FREE / BASIC / PLUS) ở 5 quy mô: **100 / 500 / 1.000 / 5.000 / 10.000 giáo viên**.  
**Nguyên tắc bắt buộc:** Giữ nguyên bảng giá thương mại hiện hành và giữ nguyên hạn mức AI thương mại hiện hành (`BASIC 8/40`, `PLUS 25/180`). Phân tách rõ **Dữ liệu đo thực tế** và **Giả định mô hình**.

---

## I. NGUYÊN TẮC MINH BẠCH DỮ LIỆU

| Nhóm dữ liệu | Nguồn xác minh | Trạng thái |
|---|---|---|
| Bảng giá Gemini 3.5 Flash-Lite, Supabase, Vercel, payOS | Công bố chính thức nhà cung cấp, đối chiếu ngày **26/11/2026** | **Xác minh chính thức** |
| Token & latency thực tế cho Giáo án tiết, Kế hoạch tuần, Hỏi đáp nhanh | Truy vấn chỉ đọc bảng `public.ai_usage` trên Supabase Production `xjwzlynfkjnzuwuwgvgt` | **Dữ liệu thật (cỡ mẫu nhỏ n = 3 thành công + 2 hoàn quota)** |
| Token cho Thuyết giảng AI, Đề kiểm tra Hybrid, Đổi 1 câu hỏi | Ước tính từ kích thước prompt + `maxOutputTokens` + schema JSON | **Ước tính kỹ thuật (chưa có lượt Gemini thật trên Production)** |
| Tỷ lệ chuyển đổi FREE/BASIC/PLUS, số lượt dùng AI/tháng, tỷ giá | Giả định vận hành SaaS giáo dục Việt Nam (`1 USD = 25.400 VND`) | **Giả định mô hình (có phân tích độ nhạy)** |

---

## II. BẢNG GIÁ NHÀ CUNG CẤP ĐỐI CHIẾU (NGÀY 26/11/2026)

### 1. Google Gemini API (`gemini-3.5-flash-lite` – Paid Tier)
- **Input tokens:** `$0.30 / 1.000.000 tokens` (~`7,62 VND / 1.000 tokens`)
- **Output tokens (bao gồm thinking tokens):** `$2.50 / 1.000.000 tokens` (~`63,50 VND / 1.000 tokens`)
- **Context caching read:** `$0.03 / 1.000.000 tokens` (chưa bật ở V2 hiện tại, là dư địa tối ưu ở quy mô lớn)
- **Lưu ý quan trọng:** Khi EduFlow hoàn quota nội bộ cho giáo viên do AI trả JSON lỗi/timeout, **Google KHÔNG hoàn phí token đã sinh** — cần tính hệ số đệm rủi ro (`+30%`) vào đơn giá mỗi lượt thành công.

### 2. Supabase (PostgreSQL + Auth + Storage + Edge Functions)
- **Free Tier (`$0/tháng`):** 500 MB DB, 1 GB Storage, 5 GB Egress, 50.000 MAU, 500.000 Edge Function invocations. *Chỉ phù hợp giai đoạn dev/pilot nội bộ; KHÔNG có Point-in-Time Recovery (PITR) và dự án có thể bị tạm dừng nếu không hoạt động.*
- **Pro Plan (`$25/tháng` ≈ `635.000 VND/tháng`):** Đã gồm `$10` Compute Credit (đủ cho Micro Compute), `8 GB` Database, `100 GB` Storage, `250 GB` Egress, `100.000` MAU, `2.000.000` Edge Function invocations.
  - Overage: Database `$0.125/GB`, Storage `$0.021/GB`, Egress `$0.09/GB`, Edge Functions `$2 / 1M invocations`.
- **Nâng cấp Compute (khi tải tăng):**
  - Small Compute: `+$15/tháng` (tổng Pro + Small = `$40/tháng`)
  - Medium Compute: `+$60/tháng` (tổng Pro + Medium = `$85/tháng`)
  - Large Compute: `+$110/tháng` (tổng Pro + Large = `$135/tháng`)
- **Point-in-Time Recovery (PITR 7 ngày):** `+$100/tháng` (khuyến nghị bắt buộc khi đạt ≥ 1.000 giáo viên hoặc ≥ 200 tài khoản trả phí).

### 3. Vercel (Frontend Hosting & CDN)
- **Hobby (`$0/tháng`):** Chỉ dành cho mục đích cá nhân phi thương mại — **không được dùng khi mở bán thương mại chính thức**.
- **Pro (`$20/tháng/seat` ≈ `508.000 VND/tháng`):** Bao gồm `$20` usage credit, `1 TB` Fast Data Transfer, `10M` Edge Requests. Overage bandwidth `$0.15/GB`.

### 4. payOS Việt Nam (VietQR Chuyển khoản Ngân hàng A2A)
- **Gói ngân hàng đối tác (KLB, MB, OCB, ACB, BIDV):** `0 VND` phí khởi tạo, `0 VND` phí duy trì, `0 VND` phí giao dịch trên các gói khởi đầu/gia hạn theo hạn mức giao dịch.
- **Dự phòng mô hình tài chính:** Dự trù **`0,5%` doanh thu** cho chi phí vận hành tài khoản ngân hàng doanh nghiệp, nâng cấp hạn mức giao dịch hoặc bổ sung cổng thanh toán dự phòng ở quy mô lớn.

### 5. Chi phí khác
- **Tên miền `.vn` / `.edu.vn` + email giao dịch (Resend/Postmark):** ~`150.000 – 500.000 VND/tháng` tùy quy mô.
- **Hỗ trợ kỹ thuật & đối soát giao dịch:** Tự vận hành ở mốc 100–500 GV; từ 1.000 GV trở lên dự trù chi phí CTV/CSKH theo tỷ lệ người dùng trả phí.

---

## III. BẢNG GIÁ & HẠN MỨC THƯƠNG MẠI EDUFLOW V2 HIỆN HÀNH (GIỮ NGUYÊN)

| Gói | 1 tháng | 3 tháng | 1 năm | Doanh thu quy đổi/tháng (TB pha trộn*) | AI / ngày | AI / tháng |
|---|---:|---:|---:|---:|---:|---:|
| **FREE** | `0 VND` | `0 VND` | `0 VND` | `0 VND` | `0` | `0` |
| **BASIC** | `99.000 VND` | `199.000 VND` (`66.333/th`) | `899.000 VND` (`74.917/th`) | **`80.000 VND/tháng`** | `8` | `40` |
| **PLUS** | `199.000 VND` | `399.000 VND` (`133.000/th`) | `1.899.000 VND` (`158.250/th`) | **`162.000 VND/tháng`** | `25` | `180` |

*\*Giả định cơ cấu chu kỳ mua của giáo viên trả phí: 40% gói 1 tháng, 40% gói 3 tháng, 20% gói 1 năm.*

---

## IV. CHI PHÍ AI THỰC TẾ TRÊN MỖI TÁC VỤ

### 1. Số liệu đo trực tiếp trên Supabase Production (`public.ai_usage`, ngày 26/11/2026)

| Tác vụ (`feature_code`) | Nguồn số liệu | Input Tokens | Output Tokens | Latency | Chi phí gốc (USD) | Chi phí gốc (VND) | Chi phí có đệm +30% (VND) |
|---|---|---:|---:|---:|---:|---:|---:|
| `lesson_plan.create_period` | **Thật (Production)** | `1.393` | `2.366` | `8.113 ms` | `$0.006333` | `161 VND` | **`209 VND`** |
| `lesson_plan.create_weekly` | **Thật (Production)** | `767` | `1.371` | `4.311 ms` | `$0.003658` | `93 VND` | **`121 VND`** |
| `quick_questions.generate` (5 câu) | **Thật (Production)** | `473` | `980` | `7.354 ms` | `$0.002592` | `66 VND` | **`86 VND`** |
| `lecture.generate` | *Ước tính kỹ thuật* | `~1.500` | `~3.200` | *~9–14s* | `$0.008450` | `215 VND` | **`279 VND`** |
| `assessment.generate` (Hybrid/AI) | *Ước tính kỹ thuật* | `~1.200` | `~2.800` | *~8–12s* | `$0.007360` | `187 VND` | **`243 VND`** |
| `quick_questions.regenerate_one` | *Ước tính kỹ thuật* | `~500` | `~450` | *~3–5s* | `$0.001275` | `32 VND` | **`42 VND`** |

### 2. Đơn giá bình quân theo gói (đã cộng 30% đệm retry/lỗi/biến thiên nội dung dài)
- **BASIC bình quân** (giả định 70% giáo án tiết + 30% kế hoạch tuần): **`~183 VND / lượt thành công`** (`$0.0072`)
- **PLUS bình quân** (giả định 25% giáo án tiết + 10% kế hoạch tuần + 25% thuyết giảng + 20% hỏi đáp nhanh + 15% đề kiểm tra + 5% đổi 1 câu): **`~208 VND / lượt thành công`** (`$0.0082`)

### 3. Kiểm tra biên lợi nhuận gộp từng tài khoản trả phí (theo 3 mức sử dụng AI)

| Gói | Mức sử dụng AI/tháng | Chi phí AI/tháng | Doanh thu TB/tháng | Doanh thu thấp nhất (gói 3 tháng/th) | Biên gộp AI (TB) | Biên gộp AI (gói 3 tháng) |
|---|---|---:|---:|---:|---:|---:|
| **BASIC** | Trung bình (`15 lượt`) | `2.745 VND` | `80.000 VND` | `66.333 VND` | **96,6%** | **95,9%** |
| **BASIC** | Cao (`30 lượt`) | `5.490 VND` | `80.000 VND` | `66.333 VND` | **93,1%** | **91,7%** |
| **BASIC** | **Kịch trần (`40 lượt`)** | `7.320 VND` | `80.000 VND` | `66.333 VND` | **90,9%** | **89,0%** |
| **PLUS** | Trung bình (`45 lượt`) | `9.360 VND` | `162.000 VND` | `133.000 VND` | **94,2%** | **93,0%** |
| **PLUS** | Cao (`110 lượt`) | `22.880 VND` | `162.000 VND` | `133.000 VND` | **85,9%** | **82,8%** |
| **PLUS** | **Kịch trần (`180 lượt`)** | `37.440 VND` | `162.000 VND` | `133.000 VND` | **76,9%** | **71,8%** |
| **PLUS (Stress worst-case)** | Kịch trần `180 lượt` toàn bộ là Thuyết giảng dài (`~350 VND/lượt`) | `63.000 VND` | `162.000 VND` | `133.000 VND` | **61,1%** | **52,6%** |

**Kết luận đơn vị (Unit Economics):** Với `gemini-3.5-flash-lite`, **không có kịch bản nào bị lỗ trên mỗi tài khoản trả phí**, kể cả khi giáo viên mua gói 3 tháng rẻ nhất và dùng kịch trần 100% hạn mức tháng.

---

## V. DỰ TOÁN CHI PHÍ & LỢI NHUẬN THEO 5 QUY MÔ GIÁO VIÊN

### Giả định cơ cấu khách hàng (Kịch bản Cơ sở – Base Case)
- **Tỷ lệ chuyển đổi trả phí:** `20%` tổng tài khoản (**80% FREE**, **14% BASIC**, **6% PLUS**).
- **Mức dùng AI kịch bản cơ sở:** BASIC `15 lượt/tháng`, PLUS `45 lượt/tháng`.
- **Mức dùng AI kịch bản cao (Stress):** BASIC `30 lượt/tháng`, PLUS `110 lượt/tháng`.
- **Chi phí vận hành cố định & bán biến đổi (VND/tháng):**
  - **100 GV:** Supabase Pro Micro (`635k`) + Vercel Pro (`508k`) + Domain/Email (`200k`) = **`1.343.000 VND`**
  - **500 GV:** Supabase Pro Micro (`635k`) + Vercel Pro (`508k`) + Domain/Email (`300k`) + CSKH bán thời gian (`1.000k`) = **`2.443.000 VND`**
  - **1.000 GV:** Supabase Pro Small (`1.016k`) + PITR 7 ngày (`2.540k`) + Vercel Pro (`508k`) + Storage/Email (`500k`) + CSKH (`2.500k`) = **`7.064.000 VND`**
  - **5.000 GV:** Supabase Pro Medium (`2.159k`) + PITR (`2.540k`) + DB/Egress overage (`1.500k`) + Vercel Pro 2 seats + transfer (`1.500k`) + Email/Monitoring (`1.500k`) + CSKH & Vận hành (`12.000k`) = **`21.199.000 VND`**
  - **10.000 GV:** Supabase Pro Large (`3.429k`) + PITR (`2.540k`) + DB/Egress overage (`4.000k`) + Vercel Pro + transfer (`3.000k`) + Email/Monitoring (`2.500k`) + CSKH & Vận hành (`25.000k`) = **`40.469.000 VND`**

### Bảng tổng hợp tài chính hàng tháng (Base Case – 20% Paid Conversion)

| Quy mô GV | Cơ cấu (FREE / BASIC / PLUS) | Doanh thu/tháng | Chi phí AI (Mức TB) | Chi phí AI (Mức Cao) | Hạ tầng + Vận hành + payOS (0,5%) | Lợi nhuận ròng (Mức TB) | Biên ròng (TB) | Lợi nhuận ròng (Mức Cao) |
|---:|---|---:|---:|---:|---:|---:|---:|---:|
| **100 GV** | 80 / 14 / 6 | `2.092.000` | `94.590` | `214.140` | `1.353.460` | **`+643.950`** | `30,8%` | **`+524.400`** |
| **500 GV** | 400 / 70 / 30 | `10.460.000` | `472.950` | `1.070.700` | `2.495.300` | **`+7.491.750`** | `71,6%` | **`+6.894.000`** |
| **1.000 GV** | 800 / 140 / 60 | `20.920.000` | `945.900` | `2.141.400` | `7.168.600` | **`+12.805.500`** | `61,2%` | **`+11.610.000`** |
| **5.000 GV** | 4.000 / 700 / 300 | `104.600.000` | `4.729.500` | `10.707.000` | `21.722.000` | **`+78.148.500`** | `74,7%` | **`+72.171.000`** |
| **10.000 GV** | 8.000 / 1.400 / 600 | `209.200.000` | `9.459.000` | `21.414.000` | `41.515.000` | **`+158.226.000`** | `75,6%` | **`+146.271.000`** |

*(Đơn vị tiền tệ trong bảng: VND/tháng. Chưa bao gồm chi phí marketing/tìm kiếm khách hàng CAC và thuế TNDN/GTGT theo quy định pháp luật.)*

### Phân tích độ nhạy (Kịch bản Thận trọng – chỉ 10% Paid Conversion: 90% FREE / 7% BASIC / 3% PLUS)

| Quy mô GV | Trả phí (BASIC / PLUS) | Doanh thu/tháng | Chi phí AI (TB) | Hạ tầng + Vận hành | Lợi nhuận ròng (TB) | Ghi chú điểm hòa vốn |
|---:|---|---:|---:|---:|---:|---|
| **100 GV** | 7 / 3 | `1.046.000` | `47.295` | `1.348.230` | **`-349.525`** | Cần tối thiểu **14 tài khoản trả phí** (~10 BASIC + 4 PLUS) để hòa vốn hạ tầng Pro (`1,34M/tháng`). |
| **500 GV** | 35 / 15 | `5.230.000` | `236.475` | `2.469.150` | **`+2.524.375`** | Lãi ổn định (`48,3%`). |
| **1.000 GV** | 70 / 30 | `10.460.000` | `472.950` | `7.116.300` | **`+2.870.750`** | Lãi ổn định kể cả đã bật PITR 7 ngày (`27,4%`). |
| **5.000 GV** | 350 / 150 | `52.300.000` | `2.364.750` | `21.460.500` | **`+28.474.750`** | Lãi mạnh (`54,4%`). |
| **10.000 GV** | 700 / 300 | `104.600.000` | `4.729.500` | `40.992.000` | **`+58.878.500`** | Lãi mạnh (`56,3%`). |

### Điểm hòa vốn (Break-even Point)
- **Hòa vốn hạ tầng tối thiểu (Supabase Pro Micro + Vercel Pro + Domain ≈ `1.343.000 VND/tháng`):** Chỉ cần **~17 giáo viên BASIC** hoặc **~9 giáo viên PLUS** (hoặc hỗn hợp **14 giáo viên trả phí**).
- **Hòa vốn hạ tầng có PITR 7 ngày + Small Compute (`~4.564.000 VND/tháng`, chưa tính nhân sự):** Cần **~46 giáo viên trả phí** (hỗn hợp 70% BASIC / 30% PLUS).

---

## VI. ĐÁNH GIÁ HẠN MỨC AI THƯƠNG MẠI & ĐỀ XUẤT CẦN CHỦ DỰ ÁN PHÊ DUYỆT

### Đánh giá hạn mức hiện tại (`BASIC: 8/ngày – 40/tháng`, `PLUS: 25/ngày – 180/tháng`)
1. **Về tài chính:** Rất an toàn với `gemini-3.5-flash-lite` (biên gộp AI > 90% với BASIC và > 71% với PLUS ngay cả kịch trần).
2. **Về trải nghiệm giáo viên:**
   - `BASIC 40 lượt/tháng` đủ cho ~1 giáo viên soạn trung bình 8–10 bài/tuần (giáo án tiết + kế hoạch tuần).
   - `PLUS 180 lượt/tháng` rất hào phóng, tạo giá trị nâng cấp rõ rệt so với BASIC.
3. **Rủi ro tiềm ẩn cần phòng ngừa ở quy mô lớn:**
   - Nếu sau này chuyển sang model đắt hơn (ví dụ Gemini Pro đắt gấp 4–6 lần Flash-Lite) mà vẫn giữ `180 lượt/tháng`, biên gộp của PLUS gói 3 tháng sẽ giảm mạnh.
   - Hiện tất cả các tác vụ đều tính chung `1 unit` (từ đổi 1 câu hỏi `~32 VND` đến bài thuyết giảng dài `~215 VND`).

### Các phương án đề xuất (CHƯA ÁP DỤNG – chờ Chủ dự án chọn)
- **Phương án A (Khuyến nghị cho giai đoạn mở bán đầu tiên):** **Giữ nguyên** bảng giá & hạn mức hiện hành (`BASIC 8/40`, `PLUS 25/180`), đồng thời giám sát tỷ lệ tiêu thụ thực tế trên màn hình Admin `Hạn mức AI` mới bổ sung ở Phase 06B.
- **Phương án B (Cho Phase mở rộng sau 500+ GV trả phí):** Giữ nguyên quota hiển thị thân thiện, chỉ áp dụng trọng số nhẹ cho tác vụ siêu nặng hoặc thêm cảnh báo mềm ở mốc 80% hạn mức tháng.
- **Phương án C (Chống lạm dụng chia sẻ tài khoản):** Bổ sung rate-limit ngắn hạn theo phút (ví dụ tối đa 3 request đồng thời / 10 request mỗi 10 phút) để tránh 1 tài khoản PLUS bị nhiều người dùng chung spam kịch trần 25 lượt/ngày liên tục.

---

## VII. KẾT LUẬN TÀI CHÍNH

EduFlow V2 có **cấu trúc chi phí rất khỏe** nhờ 2 quyết định kiến trúc đúng đắn:
1. Xuất Word/PDF/Excel & OCR chạy **100% phía trình duyệt giáo viên** (không tốn CPU/RAM server).
2. Sử dụng **`gemini-3.5-flash-lite` với Structured Output** giữ chi phí AI thực tế chỉ ~`66 – 215 VND/lượt`, giúp mô hình kinh doanh đạt điểm hòa vốn hạ tầng chỉ từ **14 giáo viên trả phí** và duy trì biên lợi nhuận ròng **60% – 75%** từ mốc 500 giáo viên trở lên.
