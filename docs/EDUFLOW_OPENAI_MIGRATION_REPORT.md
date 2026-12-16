# EduFlow V2 · Nghiệm thu chuyển đổi OpenAI

Ngày rà soát 16/12/2026, giờ Việt Nam. Mã Website và Edge Function được chuẩn bị trong **eduflow-web**, Admin được cập nhật trong **eduflow-bank-admin**. Điểm kiểm tra Production là Supabase **EduFlow `xjwzlynfkjnzuwuwgvgt`** và Website **eduflow-edu-vn.vercel.app**.

Cập nhật sau khi cấu hình secret và duyệt ngân sách kiểm thử có trong [báo cáo nghiệm thu OpenAI thực tế](EDUFLOW_OPENAI_UAT_REPORT.md). Số liệu bên dưới là ảnh chụp tại checkpoint tích hợp.

**Trạng thái chuyển đổi Production: BLOCKED.** Tại thời điểm kiểm tra, dự án có secret Gemini và chưa có `OPENAI_API_KEY`. Ngân sách kiểm thử và ngưỡng chi phí vận hành vẫn cần chủ dự án duyệt. Production đang chạy `ai-teaching-assistant` v12. Lịch sử giá, chính sách mở bán và quota được xác nhận bằng truy vấn chỉ đọc. Migration 21, Edge Function mới và Website mới đang ở workspace cục bộ.

## Kiểm toán tích hợp

| Luồng | Trước chuyển đổi | Đường gọi trong bản chuẩn bị |
|---|---|---|
| Giáo án theo tiết, kế hoạch tuần | `ai-teaching-assistant` gọi Gemini phía server | Responses API, Structured Outputs, kiểm tra số tiết và thời lượng, lưu nháp riêng của giáo viên |
| Thuyết giảng | Gemini qua cùng Edge Function, xác minh quyền sở hữu giáo án nguồn | Responses API, Structured Outputs, kiểm tra nội dung và thời lượng. Chế độ trình chiếu giữ luồng hiện có |
| Hỏi đáp nhanh, đổi một câu | Gemini qua cùng Edge Function | Responses API và schema câu hỏi hiện có, kiểm tra đáp án, phân bổ mức độ và trùng lặp |
| Tạo đề Hybrid, đổi câu trong đề | Gemini nhận các ô ma trận còn thiếu. Ngân hàng đủ thì trả đề trực tiếp | Giữ thuật toán truy hồi, nguồn câu, tổng điểm và xuất tài liệu. Responses API chỉ nhận phần thiếu. Có luồng soát đáp án theo yêu cầu của giáo viên |
| OCR bài kiểm tra | Canvas/Tesseract và tùy chọn gửi cả ảnh thẳng từ trình duyệt sang Gemini bằng khóa người dùng | Canvas/Tesseract nhận diện tên trên thiết bị. Tùy chọn OpenAI chỉ gửi mặt nạ vùng điểm mực đỏ khó đọc |
| OCR bảng điểm | Quét bảng bằng Tesseract trên thiết bị | Thêm tùy chọn đọc ảnh cột điểm và STT đã che tên. Ghép theo STT duy nhất từ OCR cục bộ, giữ phân biệt 0, ô trống và khó đọc. Giáo viên xác nhận các dòng trước khi áp dụng |
| Nhận xét học tập | Tính số liệu tại ứng dụng, tùy chọn gọi Gemini trực tiếp | Tính và trình bày số liệu bằng mã nguồn. OpenAI chỉ nhận số liệu tổng hợp để viết nhận xét định tính và đề xuất |
| Mã V1 tạo đề | Hàm `generate-exam` chưa có trên Production. Mã cũ có nhánh gọi Gemini. Các hàm Gemini ở Frontend không có caller sản xuất | V1 trả HTTP 410. Ma trận được giữ dưới dạng tiện ích tính toán thuần |

Gemini cũ dùng thời hạn 45 giây, JSON extraction và các bộ kiểm tra đầu ra theo tác vụ. Một số lỗi model từng gọi thêm API liệt kê model. Bản chuẩn bị bỏ lượt truy vấn bổ sung này. Nhánh Gemini phía server vẫn có thể được chọn chủ động để chuyển lui trong thời gian nghiệm thu.

## Responses API, model và bảo mật

Website xác thực qua Supabase. Edge Function xác minh người dùng và nguồn, gọi RPC giữ quota, giữ ngân sách và gọi `https://api.openai.com/v1/responses`. Sau khi kiểm tra Structured Outputs và các quy tắc nghiệp vụ, hệ thống chốt lượt hoặc hoàn lại lượt theo cơ chế hiện có. Lưu nháp và chốt lượt OpenAI diễn ra trong một giao dịch SQL. Các luồng sửa câu, OCR và nhận xét dùng cùng bộ giới hạn, timeout và chuẩn hóa lỗi.

| Tác vụ | Model mặc định đề xuất | Trần output token |
|---|---|---:|
| OCR vùng điểm | `gpt-6.1-terra` | 400 |
| Nhận xét học tập | `gpt-6-luna` | 750 |
| Giáo án theo tiết | `gpt-6.1-terra` | 6.144 |
| Kế hoạch tuần | `gpt-6.1-terra` | 8.192 |
| Thuyết giảng | `gpt-6.2-sol` | 6.144 |
| Hỏi đáp nhanh | `gpt-6.1-terra` | Tối đa 6.144, giảm theo số câu |
| Tạo phần câu thiếu trong đề Hybrid | `gpt-6.2-sol` | Tối đa 6.144, giảm theo số câu |
| Đổi một câu | `gpt-6.1-terra` | 1.536 |
| Soát đáp án | `gpt-6.2-sol` | 1.536 |

Ba ID trên có trong tài liệu chính thức. Khả dụng trên API Project của EduFlow và chất lượng từng tác vụ vẫn chờ kiểm thử. Dùng Standard, Terra và Luna chạy reasoning `none`, Sol dùng `low`. Biến `OPENAI_MODEL_FAST` là tên nhóm model cho tác vụ nhẹ. [Terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra) · [Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) · [Sol](https://developers.openai.com/api/docs/models/gpt-6.2-sol)

Giới hạn 25 giây cho đổi câu, 24 giây cho nhận xét, OCR và soát đáp án, 60 giây cho tác vụ dài. Có tối đa một lần retry HTTP 429 hoặc 5xx nếu còn đủ thời gian. Retry có jitter và tôn trọng `Retry-After` khi máy chủ gửi thời gian phù hợp. Các yêu cầu dùng một lần giữ quota. Prompt giáo án, kế hoạch tuần và lời giảng bỏ ví dụ JSON lặp khi đã có schema. Adapter hỗ trợ SSE. Các màn hình lưu học liệu nhận kết quả hoàn chỉnh sau validation. Cached tokens được đo theo số liệu API. Chưa có số đo để chọn chế độ cache kéo dài hoặc xử lý nền. [Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create) · [Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs) · [Streaming](https://developers.openai.com/api/docs/guides/streaming-responses)

Backend giữ quyền xem theo Auth/RLS và chỉ cho phép API URL chính thức. Yêu cầu dùng `store=false`, truyền dữ liệu giáo dục tối thiểu và không đính kèm công cụ. Họ tên OCR và việc đối chiếu với danh sách lớp thực hiện trên thiết bị. Ảnh bảng điểm gửi AI là ảnh riêng do giáo viên cắt và che tên. Dữ liệu API theo mặc định không dùng để huấn luyện trừ khi bên sử dụng chọn tham gia. Theo tài liệu OpenAI, nhật ký giám sát lạm dụng có thể giữ tối đa 30 ngày theo mặc định và ảnh có ngoại lệ. Cần rà soát cài đặt dữ liệu của API Project trước khi dùng dữ liệu thực. [OpenAI Data Controls](https://developers.openai.com/api/docs/guides/your-data) · [Vision](https://developers.openai.com/api/docs/guides/images-vision)

## Quota, Admin và chi phí

- FREE có 0 lượt AI máy chủ. Nhận diện trên thiết bị và nhận xét từ bộ quy tắc vẫn dùng được. BASIC cá nhân có 8 lượt/ngày, 40 lượt/tháng và PLUS cá nhân có 25 lượt/ngày, 180 lượt/tháng. BASIC nhóm có 16 lượt/ngày, 80 lượt/tháng và PLUS nhóm có 50 lượt/ngày, 300 lượt/tháng. Các giới hạn thành viên và trial lấy từ RPC hiện tại.
- Dùng bảng `ai_usage` hiện có để ghi user, nhóm, feature, request ID, model, provider, input/cache/output/reasoning token, độ trễ, trạng thái, lỗi và retry. Cost ước tính trên token đã ghi. Lượt gián đoạn chưa biết được phí sử dụng khoản giữ ngân sách để tránh chi trùng hoặc ghi thiếu. Reasoning tokens nằm trong output tokens.
- Admin có quyền chọn model theo tác vụ trong danh sách đã duyệt, có lý do thay đổi và audit. Trang **Sử dụng AI** xem ngân sách môi trường, tình trạng truy cập danh mục model, lượt và chi phí ngày/tháng, token, p50/p95 và lỗi theo chức năng, gói hoặc nhóm. Giá ước tính OpenAI theo từng bản ghi. Dữ liệu Gemini lịch sử dùng đơn giá tham chiếu nếu model được xác định. Hóa đơn nhà cung cấp là nguồn đối soát.

Dự toán trần kỹ thuật trước phí hệ thống với tối đa 42.048 input token cho tác vụ văn bản theo cách dự phòng ngân sách, trần 8.192 output token Terra hoặc 6.144 output token Sol, 1 lần gọi tính phí/lượt và quy đổi tham khảo 25.400 VND/USD. Một lần thử bổ sung có thể làm tăng chi phí. Doanh thu là giá niêm yết 12 tháng chia 12, trước ưu đãi. [Đơn giá Standard OpenAI](https://developers.openai.com/api/docs/pricing)

| Gói | Lượt/tháng | Doanh thu bình quân tháng | Trần ước tính tháng với model và cấu hình trên |
|---|---:|---:|---:|
| BASIC cá nhân | 40 | 58.250đ | 84.336đ |
| BASIC nhóm | 80 | 91.583đ | 168.672đ |
| PLUS cá nhân | 180 | 116.583đ | 665.391đ |
| PLUS nhóm | 300 | 166.583đ | 1.108.984đ |

Trần này cao hơn doanh thu nếu khách dùng hết lượt ở cấu hình đắt nhất. PLUS cá nhân có khoảng **0,0255 USD/lượt** và PLUS nhóm **0,0219 USD/lượt** trước phí khác. Ưu tiên thử Luna cho tác vụ ngắn, Terra cho nội dung thông thường và giữ Sol cho tác vụ khó khi đạt mục tiêu chất lượng và ngân sách. Chưa có cơ sở duyệt cost thực tế hoặc giảm quota.

## Benchmark và kiểm thử

Baseline dưới đây lấy từ metadata Gemini trong 30 ngày Production. Mẫu có thời gian là số lượt thành công có `latency_ms`. Các mẫu dùng nội dung vận hành với kích thước khác nhau. Cần chạy cùng bộ dữ liệu Toán 6 về cộng và trừ số nguyên để so sánh trực tiếp p50/p95, token, chất lượng, chi phí và tỷ lệ lỗi.

| Chức năng | Mẫu Gemini có độ trễ | Gemini p50 / p95 | Token Gemini đã ghi, input / output | OpenAI thực tế |
|---|---:|---|---:|---|
| Giáo án | 2 | 8,856 / 9,524 giây | 2.829 / 4.661 | BLOCKED |
| Kế hoạch tuần | 2 | 4,923 / 5,474 giây | 1.653 / 3.020 | BLOCKED |
| Thuyết giảng | 1 | 11,187 / 11,187 giây | 1.827 / 2.337 | BLOCKED |
| Hỏi đáp nhanh | 1 | 7,354 / 7,354 giây | 3.785 / 13.214 | BLOCKED |
| Đề Hybrid | 0 | Thiếu baseline thời gian | 2.802 / 3.349 | BLOCKED |
| Đổi câu, soát đáp án, OCR, nhận xét | 0 | Thiếu baseline | — | BLOCKED |

Kịch bản tổng hợp gồm giáo án 2×45 phút, tuần 4 tiết, bài giảng 45 phút, 10 câu theo tỷ lệ 3/4/3 và đề 20 câu/45 phút/10 điểm. Kiểm tra ngân hàng đủ và thiếu, đổi riêng một câu, OCR nét điểm và nhận xét theo dữ liệu tổng hợp. Với lượt AI thật, giáo viên cần soát đáp án toán, độ khó phù hợp, tính hữu dụng của lời giảng, tính chính xác OCR, tổng thời lượng và ma trận. Xuất Word/PDF, tự động lưu và liên kết học liệu được kiểm tra ở bộ kiểm thử Website.

| Hạng mục | Trạng thái tại checkpoint |
|---|---|
| Bảng giá, quota, trạng thái mở bán và danh sách hàm Production | PASS · kiểm tra chỉ đọc |
| Website và Admin, TypeScript, lint, build, PostgreSQL cục bộ | PASS · xem phạm vi và kết quả chạy bên dưới |
| Responses API, vision, SSE, timeout, JSON, refusal, 429, 5xx, lỗi key và hết ngân sách | NOT RUN trên API thật · các kịch bản mô phỏng đã đạt |
| Chất lượng sinh nội dung, benchmark OpenAI và đối soát hóa đơn | BLOCKED · cần API Project và ngân sách |
| E2E OpenAI trên Vercel và kích hoạt Production | NOT RUN · checkpoint trước chuyển đổi |

## Bàn giao và triển khai sau phê duyệt

- **Website:** `src/services/aiAuxiliaryService.ts`, `src/utils/aiCommentaryGenerator.ts`, `src/utils/imageOcrProcessor.ts`, `src/components/AnalyticsView.tsx`, `src/components/ImageGradingPanel.tsx`, `src/components/exam-creator/FinalizeExamUnifiedView.tsx`, `src/services/examMatrixService.ts` và các caller ma trận. Chính sách dữ liệu và bộ kiểm thử hồi quy đã cập nhật.
- **Backend:** `supabase/functions/ai-teaching-assistant/index.ts`, `openAiTasks.ts`, `tasks/teachingSchemas.ts`, `supabase/functions/_shared/ai/openai.ts`. Chỉ cần triển khai `ai-teaching-assistant`. `generate-exam` là mã V1 đã đóng, hiện không có trên Production.
- **Admin cục bộ:** `src/components/views/AdminAiProviderPanel.tsx`, `AdminBusinessManagementView.tsx`, `src/services/adminCommerceService.ts` và kiểm thử phân loại chi phí.
- **Database:** `supabase/migrations/proposed/20261216_21_v2_openai_routing_and_budget.sql`. Migration thêm định tuyến riêng tư, ngân sách, chốt/lưu OpenAI và RPC tổng hợp Admin. Kiểm thử qua `npm run test:sql:openai`.
- **Sao lưu cục bộ:** `%LOCALAPPDATA%/EduFlow/Backups/openai-checkpoint-20261216/production-before.json` gồm catalogue, giới hạn và định nghĩa các RPC quota, kèm thống kê độ trễ tổng hợp. Thư mục `edge-v12/supabase/functions` chứa bản tải về của Edge Function v12 và mã dùng chung. SHA-256 của `index.ts` v12 là `F8ECA6BA49B978C7BA8BE5C4E1808A5BE1AF435A6DE3D5612945AF8AA83ABAF0`.

1. Tạo API Project riêng cho EduFlow trong OpenAI Platform. Tạo khóa API phục vụ máy chủ và nhập trực tiếp tại **Edge Functions → Secrets** của đúng dự án Supabase, bằng tên `OPENAI_API_KEY`. [OpenAI API Quickstart](https://developers.openai.com/api/docs/quickstart) · [EduFlow Edge Function Secrets](https://supabase.com/dashboard/project/xjwzlynfkjnzuwuwgvgt/functions/secrets)
2. Xác nhận ngân sách tiền thật cho kiểm thử, giới hạn theo ngày/tháng cho vận hành và quyền deploy. Đặt `OPENAI_DAILY_BUDGET_USD` và `OPENAI_MONTHLY_BUDGET_USD` theo mức đã duyệt. Các model đề xuất dùng `OPENAI_MODEL_FAST=gpt-6-luna`, `OPENAI_MODEL_STANDARD=gpt-6.1-terra`, `OPENAI_MODEL_ADVANCED=gpt-6.2-sol`.
3. Kiểm tra model trên API Project, chạy thử trong môi trường cô lập với bộ dữ liệu tổng hợp và lưu số đo cùng tiêu chí chất lượng. Duyệt chi phí rồi mới áp Migration 21. Khi đưa phiên bản Edge mới lên để nghiệm thu riêng, cấu hình rõ `AI_PROVIDER=gemini` cho luồng thương mại đang chạy. Biến thiếu hoặc sai khiến gateway từ chối tạo nội dung tính phí.
4. Chuyển `AI_PROVIDER=openai` sau nghiệm thu, đồng bộ Website và Admin, kiểm tra các luồng và quan sát ngân sách, lỗi, quota. Khi cần chuyển lui trong giai đoạn nghiệm thu, chủ động đặt lại `AI_PROVIDER=gemini` hoặc triển khai lại phiên bản đã xác minh. Thu hồi khóa Gemini và gỡ nhánh chuyển lui sau khi nghiệm thu hoàn tất.

## Xác minh và commit

- Website đạt **595** Vitest, gồm đề Hybrid Toán 6 đủ/thiếu câu, tổng điểm, bảo toàn nguồn, xuất Word/PDF và lưu nháp. Admin đạt **200** Vitest. TypeScript, build và lint ở hai dự án hoàn tất. Lint và build vẫn có cảnh báo hiện có về React và kích thước bundle.
- Deno check với lock đã chốt hoàn tất. **19** Deno test đạt, gồm giao thức, xử lý lỗi mô phỏng, bài 2×45 phút, tuần 4 tiết, thuyết giảng 45 phút và bộ 10 câu theo tỷ lệ 3/4/3.
- PostgreSQL chạy bằng PGlite. **293** kịch bản hồi quy SQL đạt. Kiểm thử migration 21 đạt các tình huống quyền Admin, giá trần model, dự phòng ngân sách, quota FREE/BASIC, request trùng, lưu/chốt nguyên tử và tính chi phí. Kiểm thử hồi quy xác nhận hạn mức nhóm, thành viên đã rời nhóm và PLUS dùng thử.
- Commit triển khai cục bộ Website và Edge Function `ee2f0e4a8fc9365d5bd28096025ac5c237d95ea1`. Thay đổi Admin nằm trong workspace Admin cục bộ. GitHub/Vercel vẫn ở bản thương mại `d027849`.
