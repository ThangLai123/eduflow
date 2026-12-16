# EduFlow V2 · Nghiệm thu OpenAI trên Production

Ngày 16/12/2026 theo giờ Việt Nam. Dự án Supabase EduFlow `xjwzlynfkjnzuwuwgvgt`. Phạm vi tiếp nối `ee2f0e4`, `f549f9e` và [báo cáo tích hợp](EDUFLOW_OPENAI_MIGRATION_REPORT.md).

**Chuyển toàn bộ Production · BLOCKED.** Cả bảy chức năng có kết quả thật đạt trên cấu hình đề xuất. Chất lượng ngoài bộ mẫu, luồng Website và Admin đầu cuối, thời gian xử lý tác vụ dài và chi phí PLUS ở sát trần cần xử lý trước khi mở rộng. Gateway khách hàng vẫn phục vụ Gemini. Hàm chuyên dụng, hai bảng, hai RPC và thông tin xác thực thử nghiệm đã được thu hồi sau khi xuất số liệu.

## Kết nối và phạm vi nghiệm thu

| Hạng mục | Trạng thái | Kết quả |
|---|---|---|
| Secret Production | PASS | Có `OPENAI_API_KEY` khi kiểm tra theo tên. Hàm nghiệm thu dùng trực tiếp secret của dự án. |
| Danh mục model | PASS | `/v1/models` HTTP 200. Cả `gpt-6-luna`, `gpt-6.1-terra`, `gpt-6.2-sol` đều hiện diện và có lượt `/v1/responses` HTTP 200. |
| Phân quyền thử nghiệm | PASS | Hàm `eduflow-openai-uat` riêng trả 401 khi thiếu thông tin xác thực. Một thông tin xác thực kỹ thuật dành riêng được cấp cho đợt chạy. |
| Authentication | PASS | Khóa thử cố ý sai trả HTTP 401 từ OpenAI và được ánh xạ thành `AI_PROVIDER_AUTH`. |
| Billing khả dụng | PASS | OpenAI chấp nhận lượt tạo nội dung có token tính phí. |
| Billing bị từ chối | NOT RUN | Kiểm tra xử lý `insufficient_quota` trong bộ kiểm thử cục bộ. |
| Rate limit | PASS quan sát · NOT RUN cưỡng bức HTTP 429 | Provider trả header giới hạn và dung lượng còn lại. Bộ kiểm thử cục bộ kiểm tra retry dừng, bao gồm nhánh 429. |
| Timeout | PASS | Hạ giới hạn thử xuống 5 ms và nhận `AI_TIMEOUT`. Khoản giữ được giữ nguyên do thiếu usage. |
| Luồng khách hàng qua Website, Admin và xác thực giáo viên | NOT RUN | Đợt này chạy các prompt, schema và bộ kiểm tra nghiệp vụ chia sẻ qua canary. Kiểm tra quyền Admin, quota và chốt lượt chạy bằng cơ sở dữ liệu cục bộ. |

Các mẫu Toán 6 dùng cộng và trừ số nguyên với dữ liệu tổng hợp. OCR dùng ảnh tổng hợp bốn dòng có số thứ tự và điểm. Nhận xét chỉ gửi số liệu lớp tổng hợp. Các lượt thử chạy tuần tự, không ghi vào `ai_usage` của khách hàng và đặt `store=false`. `Luna` và `Terra` dùng reasoning `none`, `Sol` dùng `low`.

### Đơn giá Standard chính thức

Đơn vị USD mỗi triệu token ở mức ngữ cảnh của bộ thử. Token reasoning nằm trong output. Cột chi phí dựa vào usage trả từ API và làm tròn lên đến microUSD mỗi lượt. [Bảng giá OpenAI](https://developers.openai.com/api/docs/pricing) · [Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create) · [Lỗi API](https://developers.openai.com/api/docs/guides/error-codes)

| Model | Input | Input cache | Output |
|---|---:|---:|---:|
| `gpt-6-luna` | 0,10 | 0,01 | 0,50 |
| `gpt-6.1-terra` | 1,00 | 0,05 | 5,00 |
| `gpt-6.2-sol` | 2,00 | 0,10 | 10,00 |

### Ngân sách UAT

| Khoản | USD |
|---|---:|
| Chi phí có usage trả về, 38 lượt nội dung | 0,233341 |
| Trong số đó, chi phí của các lượt bị chấm lỗi tại thời điểm chạy | 0,045215 |
| Giữ dự phòng cho probe xác thực và timeout, 2 lượt | 0,000768 |
| Tổng ngân sách đã tính, gồm dự phòng | **0,234109** |
| Còn lại sau khi tính dự phòng | **1,765891 / 2,000000** |

Giữ chi phí trước mỗi lượt bằng khóa giao dịch và mã lượt duy nhất. Dự toán gồm byte prompt và schema có cấu trúc, chi phí đầu vào ảnh, trần output và hệ số dự phòng 25%. Lượt không có usage giữ nguyên mức dự toán. Mỗi lượt ở provider có 0 retry. Một lần lỗi kết nối giữa máy chạy và canary được kiểm tra bằng sổ ngân sách. Xác nhận chưa có khoản giữ rồi mới gửi lại cùng mã lượt. Lượt gửi lại nằm trong 40 lượt đã ghi. Tổng 0,233341 USD lấy từ token đo được theo đơn giá niêm yết. Khoản 0,000768 USD là dự phòng, chờ đối soát nếu cần độ chính xác theo hóa đơn.

### Kết quả OpenAI theo model

`standard` là prompt theo nghiệp vụ với schema của bộ thử. `compact` và `compact-v2` là hai lần chỉnh prompt ngắn. Cột đạt ghi kết quả bộ chấm tại thời điểm chạy. Độ trễ tính từ lượt gọi provider và kiểm tra đầu ra trong canary, gồm cả lượt lỗi. Số mẫu 1–2 chỉ dùng mô tả. Bảng dữ liệu từng lượt tách token cache, reasoning, HTTP và mức giữ trước. [Số đo từng lượt](eduflow-openai-uat/calls.csv)

| Tác vụ | Model | Prompt | Đạt / lượt | p50 / p95 (giây) | Token vào / ra TB | USD TB / cao nhất |
|---|---|---|---:|---:|---:|---:|
| Giáo án | Luna | standard | 1/2 | 44,47 / 52,35 | 1076 / 4468 | 0,002294 / 0,002366 |
| Giáo án | Terra | standard | 2/2 | 59,73 / 60,19 | 1076 / 4053 | 0,020829 / 0,020931 |
| Giáo án | Luna | compact | 0/2 | 18,10 / 18,12 | 1208 / 2600 | 0,001367 / 0,001421 |
| Giáo án | Luna | compact-v2 | 2/2 | 24,41 / 25,38 | 1208 / 3393 | 0,001709 / 0,001740 |
| Kế hoạch tuần | Luna | standard | 2/2 | 17,52 / 20,75 | 848 / 1919 | 0,001045 / 0,001075 |
| Kế hoạch tuần | Terra | standard | 2/2 | 31,21 / 33,37 | 848 / 1613 | 0,008911 / 0,009463 |
| Thuyết giảng | Terra | standard | 1/2 | 47,39 / 48,20 | 1391 / 2901 | 0,015237 / 0,015911 |
| Thuyết giảng | Sol | standard | 2/2 | 44,40 / 44,52 | 1586 / 3324 | 0,034987 / 0,036362 |
| Thuyết giảng | Terra | compact | 1/1 | 34,34 / 34,34 | 1439 / 2221 | 0,012544 / 0,012544 |
| Thuyết giảng | Terra | compact-v2 | 0/1 | 33,57 / 33,57 | 1439 / 2156 | 0,010855 / 0,010855 |
| Hỏi đáp nhanh | Luna | standard | 2/2 | 9,75 / 11,57 | 1075 / 1118 | 0,000619 / 0,000653 |
| Hỏi đáp nhanh | Terra | standard | 2/2 | 18,91 / 19,67 | 1075 / 1215 | 0,006639 / 0,007240 |
| Đề Hybrid | Terra | standard | 2/2 | 3,74 / 3,74 | 1140 / 254 | 0,001868 / 0,002400 |
| Đề Hybrid | Sol | standard | 0/2 | 6,97 / 6,99 | 1223 / 522 | 0,006581 / 0,007786 |
| OCR | Luna | standard | 2/2 | 1,19 / 1,26 | 382 / 64 | 0,000071 / 0,000071 |
| OCR | Terra | standard | 2/2 | 2,03 / 2,12 | 382 / 64 | 0,000702 / 0,000702 |
| Nhận xét học tập | Luna | standard | 1/2 | 4,11 / 5,79 | 221 / 315 | 0,000180 / 0,000257 |
| Nhận xét học tập | Terra | standard | 2/2 | 4,53 / 5,67 | 221 / 127 | 0,000856 / 0,000916 |
| Đổi câu hỏi nhanh | Luna | standard | 1/1 | 1,86 / 1,86 | 584 / 122 | 0,000120 / 0,000120 |
| Đổi câu trong đề | Terra | standard | 0/1 | 3,34 / 3,34 | 527 / 143 | 0,001242 / 0,001242 |
| Đổi câu trong đề | Luna | standard | 0/1 | 2,57 / 2,57 | 527 / 253 | 0,000180 / 0,000180 |
| Soát đáp án | Terra | standard | 1/1 | 2,27 / 2,27 | 204 / 82 | 0,000614 / 0,000614 |

Ma trận chính ghi 28/28 HTTP 200, 27/28 đúng schema và 23/28 đạt toàn bộ điều kiện tự động. Trên 38 lượt nội dung gồm các thử nghiệm tối ưu và tác vụ bổ sung, 38/38 HTTP 200, 35/38 đúng schema và 28/38 đạt bộ chấm ban đầu. Sau kiểm tra tay và chấm lại trên đầu ra thật đã lưu, ba mẫu được xác nhận thêm, gồm hai bài giảng Terra có phép tính viết qua bước trung gian và một câu thay thế Terra có đáp án ghi theo giá trị. Hai mẫu Sol Hybrid vẫn trượt yêu cầu định dạng để chấm tự động. [Số đo gốc theo lượt](eduflow-openai-uat/calls.csv)

### Dữ liệu Gemini hiện có

Baseline lấy từ telemetry Production trong báo cáo tích hợp. OpenAI dùng mẫu tổng hợp với hai lượt cho mỗi model trong ma trận chính. Các tập đầu vào và kích thước mẫu khác nhau. Chênh lệch dưới đây mô tả số đã quan sát. So sánh trực tiếp cùng dữ liệu, chi phí và chất lượng giữa hai nhà cung cấp ở trạng thái **NOT RUN**.

| Chức năng | Gemini có độ trễ | Gemini p50 / p95 (giây) | Token Gemini đã ghi, input / output |
|---|---:|---:|---:|
| Giáo án | 2 | 8,856 / 9,524 | 2.829 / 4.661 |
| Kế hoạch tuần | 2 | 4,923 / 5,474 | 1.653 / 3.020 |
| Thuyết giảng | 1 | 11,187 / 11,187 | 1.827 / 2.337 |
| Hỏi đáp nhanh | 1 | 7,354 / 7,354 | 3.785 / 13.214 |
| Đề Hybrid | 0 | — | 2.802 / 3.349 |
| OCR, nhận xét, đổi câu và soát đáp án | 0 | — | — |

### Chất lượng theo tác vụ và lựa chọn đề xuất

| Tác vụ | Trạng thái mẫu | Model đề xuất | Kiểm tra |
|---|---|---|---|
| Soạn giáo án | PASS · Luna prompt ngắn 3.900 token | Luna | 2/2 đúng 2 tiết × 45 phút và hai phép tính. Prompt ban đầu Luna có một mẫu tổng lịch 83/90 phút. Terra đạt nội dung 2/2, với một lượt 60,24 giây so với trần gateway 60 giây. Trần Luna 2.600 token gây hai JSON bị cắt. |
| Kế hoạch tuần | PASS | Luna | Hai tiết cộng và hai tiết trừ, đủ 180 phút, có đủ hai ví dụ. Luna và Terra đều đạt 2/2. |
| Thuyết giảng | PASS sau kiểm tra và chấm lại | Terra với prompt ngắn 3.000 token | Hai lượt ngắn đạt tổng 45 phút và hai phép tính. Một mẫu ngắn và một mẫu tiêu chuẩn bị chấm thiếu khi phép tính viết `4 − (−3) = 4 + 3 = 7`. Sol qua cả hai mẫu tiêu chuẩn và có chi phí cao hơn. |
| Hỏi đáp nhanh | PASS | Luna | Mỗi lượt có 10 câu không trùng, tỷ lệ 3/4/3, kiểm tra 40/40 đáp án qua hai model và hai lượt mỗi model. |
| Tạo đề Hybrid | PASS · Terra | Terra | Terra đạt 4/4 đáp án và định dạng tự chấm. Sol có 4/4 đáp án đúng khi tính tay và qua kiểm tra tổng điểm, nhưng đưa bài toán dạng tình huống ngoài định dạng biểu thức của bộ thử. Cả hai ghép được tổng 20 câu, 10 điểm. |
| OCR điểm | PASS | Luna | Luna và Terra đọc đúng cả bốn ô ở cả hai lượt, gồm `0`, ô trống, `8,5`, `10`. Ảnh thử là bảng tổng hợp. |
| Nhận xét học tập | PASS · Terra | Terra | Hai đầu ra Terra có đủ nhận xét, điểm cần chú ý và đề xuất dành cho giáo viên. Luna có một lượt lỗi đầu ra ở adapter. |
| Đổi một câu hỏi nhanh | PASS | Luna | Một lượt đổi câu hợp lệ và đáp án đúng. |
| Đổi một câu trong đề | PASS thủ công · Terra, FAIL · Luna | Terra | Terra trả `−7` cho `−15 − (−8)`, bộ chuẩn hóa đổi đáp án từ giá trị sang ký tự và giữ 0,5 điểm từ câu gốc. Luna ghi `7` trong trường đáp án dù lời giải tính `−7`. |
| Soát đáp án | PASS | Terra | Bác đáp án `B` và xác định `C` với giá trị `7`. |

Các lựa chọn trên là đề xuất theo mẫu nghiệm thu. Giáo viên cần rà soát thêm trên dữ liệu tổng hợp đa dạng theo cấp, môn, độ dài, ảnh mờ và thang điểm. Bộ chấm tự động và kiểm tra tay được ghi riêng để giữ nguyên kết quả đã lưu.

## Chi phí khi dùng hết quota

Quy đổi kịch bản 25.400 đồng/USD. Dùng đủ quota mỗi tháng của chu kỳ 1, 3 và 12 tháng, kể cả nhóm có đủ thành viên dùng hết hạn mức nhóm. Giữ đơn giá gói hiện hành, quota tháng lần lượt 40, 180, 80 và 300. Không cộng quota riêng cho từng chức năng. Kịch bản dùng hết dồn toàn bộ lượt chung vào tác vụ được phép có chi phí cao nhất. CSV chi tiết tính trường hợp dùng hết cho từng chức năng được phép, từng gói và từng chu kỳ. [Chi phí theo chức năng, gói và chu kỳ](eduflow-openai-uat/costs-by-feature-plan-cycle.csv)

Kịch bản theo mẫu lấy chi phí cao nhất đã đo của model đề xuất. Kịch bản sát trần dùng giới hạn input 40.000 byte cùng khoản dự phòng cho framing và ảnh, output tối đa của đường đầy đủ và bỏ ưu đãi cache. Giáo án dài hoặc bài giảng dài nằm ngoài phạm vi cấu hình prompt ngắn. Hai lần gọi là kịch bản lỗi có tính phí cộng một lượt retry. Giá dưới đây là tiền AI trước các chi phí vận hành khác, đơn vị đồng.

| Gói | Tháng | Lượt | Doanh thu | Hết quota theo mẫu | Sát trần một lần gọi | Sát trần hai lần gọi |
|---|---:|---:|---:|---:|---:|---:|
| BASIC cá nhân | 1 | 40 | 99.000 | 1.768 | 46.531 | 93.062 |
| BASIC cá nhân | 3 | 120 | 199.000 | 5.304 | 139.592 | 279.185 |
| BASIC cá nhân | 12 | 480 | 699.000 | 21.214 | 558.369 | 1.116.738 |
| PLUS cá nhân | 1 | 180 | 199.000 | 57.351 | 332.695 | 665.391 |
| PLUS cá nhân | 3 | 540 | 399.000 | 172.054 | 998.086 | 1.996.172 |
| PLUS cá nhân | 12 | 2.160 | 1.399.000 | 688.214 | 3.992.344 | 7.984.687 |
| BASIC nhóm | 1 | 80 | 139.000 | 3.536 | 93.062 | 186.123 |
| BASIC nhóm | 3 | 240 | 329.000 | 10.607 | 279.185 | 558.369 |
| BASIC nhóm | 12 | 960 | 1.099.000 | 42.428 | 1.116.738 | 2.233.477 |
| PLUS nhóm | 1 | 300 | 249.000 | 95.585 | 554.492 | 1.108.984 |
| PLUS nhóm | 3 | 900 | 599.000 | 286.756 | 1.663.476 | 3.326.953 |
| PLUS nhóm | 12 | 3.600 | 1.999.000 | 1.147.023 | 6.653.906 | 13.307.812 |

PLUS cá nhân 12 tháng và PLUS nhóm 12 tháng dùng khoảng 49% và 57% doanh thu nếu toàn bộ lượt có chi phí như mẫu thuyết giảng Terra đắt nhất đã đạt. Sát trần một lần gọi có thể vượt doanh thu ở cả hai gói PLUS và BASIC nhóm 12 tháng. Mẫu Hybrid chỉ tạo hai câu còn thiếu với Terra, 0,001335–0,002400 USD/lượt. Đề đủ câu trong ngân hàng có 0 USD tiền API. Các đề thiếu nhiều câu đi vào phép tính sát trần. Trước khi mở rộng, đo riêng các yêu cầu dài và đa dạng để chọn trần theo tác vụ và chi phí. Giữ Gemini cho khách hàng đến khi có đề xuất chi phí vận hành được duyệt.

## Cấu hình và phương án chuyển Production

- Admin chỉ chọn được model giao nhau giữa giới hạn chi phí theo tác vụ và bảng `ai_approved_model_routes`. Chỉ cấp model sau khi có mã tham chiếu phê duyệt. RPC xác minh Admin và ghi audit. `M21` cùng trường cấu hình prompt ngắn `OPENAI_COMPACT_TASKS` được chuẩn bị trong mã nguồn.
- Prompt OpenAI dùng Structured Outputs, bỏ ví dụ JSON lặp trong các tác vụ dài. Bộ kiểm tra xác minh schema rồi kiểm tra số tiết, thời lượng, ma trận, điểm hoặc đáp án theo tác vụ. Nhánh prompt ngắn cho giáo án truyền thời lượng từng hoạt động tính trước. Hybrid giữ đường trả đề khi ngân hàng đủ ma trận, còn khi thiếu chỉ gửi phần câu còn thiếu. Hai bộ kiểm tra hồi quy Hybrid/Web liên quan chạy cục bộ với 11 ca PASS.
- Trước khi phát hành, chạy lại các tác vụ dài từ giao diện, lưu nháp, xuất tài liệu và Admin bằng tài khoản thử. Xác định ngưỡng p95, tỷ lệ lỗi và ngân sách vận hành với chủ dự án. Với tác vụ có rủi ro trần chi phí, kiểm tra phân bổ theo bộ dữ liệu lớn và dùng ngân sách vận hành độc lập. Các lựa chọn giảm chi phí gồm chọn Luna sau khi đạt yêu cầu, rút gọn nội dung lặp, chỉ truyền ngữ cảnh nguồn cần thiết và tái sử dụng câu ngân hàng. Mọi thay đổi về giá hoặc quota nằm ngoài nghiệm thu này.
- Sau khi duyệt, triển khai `M21` theo quy trình Production, cấp các cặp tác vụ/model đã duyệt, lưu cấu hình Admin và đồng bộ Website với Admin. Xác minh từng luồng trên tài khoản được phép trước khi bật rộng. Theo dõi tỷ lệ lỗi, p95, chi phí, lượng token, xử lý quota và rollback sau phát hành. Gỡ Gemini khỏi luồng chính sau giai đoạn ổn định được duyệt.
- Rollback dùng bản sao đủ tám tệp nguồn của `ai-teaching-assistant` tải từ Production trước nghiệm thu. Supabase ghi số triển khai v13 và tám tệp giống từng byte với bản Gemini v12 lưu trước đó. Khi cần, đặt lại `AI_PROVIDER=gemini` và triển khai lại đúng bundle Gateway đã lưu nếu đã đổi phiên bản. Đối chiếu hash, kiểm tra một lượt tổng hợp, trả lưu lượng người dùng về Gateway Gemini. Giữ các bảng riêng của OpenAI để đối soát nếu migration đã được áp dụng. [Triển khai Supabase Edge Functions](https://supabase.com/docs/guides/functions/deploy)

Đối chiếu sau khi dọn canary xác nhận danh mục giá, quota, gói nhóm và trạng thái checkout giống bản chụp trước đó. `ai-teaching-assistant` còn v13, Checkout v7, Webhook v3, Status v6 và Trial Claim v3. Đợt thử chỉ ghi vào sổ UAT tạm. Website, Admin, dữ liệu giáo viên, quyền lợi và lịch sử giao dịch tiếp tục theo bản Production đang phục vụ. Mã UAT trong kho dùng cấu hình mặc định từ chối mọi tài khoản.
