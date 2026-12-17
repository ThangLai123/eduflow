# EduFlow · Nghiệm thu GPT-6 cao cấp

Ngày 17/12/2026, giờ Việt Nam. Supabase Project EduFlow `xjwzlynfkjnzuwuwgvgt`. **Giữ Gemini cho khách hàng.** Cả ba model GPT-6 được yêu cầu đã tạo kết quả thật qua Responses API. Bộ mẫu cho thấy lợi thế của Astra khi soát đáp án, đồng thời chi phí của cấu hình cao cấp có thể vượt doanh thu PLUS hiện tại.

## Quyền Project và cấu hình thử

Hàm thử nghiệm riêng xác nhận secret `OPENAI_API_KEY` và nhận HTTP 200 từ `/v1/models`. Project trả 94 model, gồm cả ba ID ưu tiên. Giá Standard dưới đây tính bằng USD trên một triệu token ở ngữ cảnh ngắn. Sol và Astra hỗ trợ `low`, `medium`, `high`, `xhigh`, `max`. Terra hỗ trợ thêm `none`. Cả ba hỗ trợ Structured Outputs và streaming. [Danh mục API](https://developers.openai.com/api/reference/resources/models/methods/list) · [Giá OpenAI](https://developers.openai.com/api/docs/pricing) · [Astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra) · [Sol](https://developers.openai.com/api/docs/models/gpt-6.2-sol) · [Terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra)

| Model | Input | Input cache | Ghi cache 30 phút | Output, gồm reasoning |
|---|---:|---:|---:|---:|
| `gpt-6.2-sol` | 2,00 | 0,10 | 2,50 | 10,00 |
| `gpt-6.3-astra` | 8,00 | 0,40 | 10,00 | 40,00 |
| `gpt-6.1-terra` | 1,00 | 0,05 | 1,25 | 5,00 |
| `gemini-3.5-flash-lite` | 0,30 | 0,03 | — | 2,50 |

Gemini dùng `generateContent` với mức thinking `MINIMAL` hiện có của EduFlow. Giá Gemini là giá niêm yết trả phí để so sánh, tính cả thinking token. Cả hai dùng cùng nội dung đầu vào và schema trong từng cặp. OpenAI gửi `store=false`, `service_tier=default` và không retry trong đợt đo. Prompt ban đầu thử cache ngầm trên tác vụ văn bản đủ dài. Có lượt ghi cache, chưa quan sát cache hit. Bản tối ưu dùng cache explicit mà không đặt điểm ghi mới. Adapter SSE đã qua kiểm thử cục bộ. Gateway vẫn đợi JSON hoàn chỉnh để kiểm tra và chốt lượt trước khi hiển thị. [Gemini Pricing](https://ai.google.dev/gemini-api/docs/pricing#gemini-3.5-flash-lite) · [Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create) · [Prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching)

| Tác vụ | Model thử | Reasoning | Trần output trong cấu hình |
|---|---|---|---:|
| Giáo án theo tiết, thuyết giảng, hỏi đáp nhanh | Sol | `low` | 6.144 mỗi tác vụ |
| Kế hoạch tuần | Sol | `low` | 8.192 |
| Đổi câu hỏi nhanh | Sol | `low` | 1.536 |
| Bổ sung câu thiếu trong đề Hybrid | Astra | `medium` | 8.192, riêng mẫu tối ưu thiếu hai câu dùng 2.400 |
| Đổi câu trong đề | Astra | `medium` | 3.072 |
| Soát đáp án và bài toán khó | Astra | `high` | 4.096 |
| Nhận xét học tập | Terra | `none` | 750 |
| OCR vùng điểm | Terra | `none` | 400 |

## Kết quả đo

31 lượt được giữ ngân sách và gửi tới nhà cung cấp. OpenAI trả 14/14 HTTP 200 và đúng schema. Gemini trả 12/17 HTTP 200 và đúng schema, 5 lượt HTTP 503. Chấm tự động ghi OpenAI 12/14 và Gemini 5/17. Bộ chấm câu Toán 6 ban đầu yêu cầu định dạng biểu thức rất hẹp, nên kết quả kiểm tra tay được ghi riêng. Thời gian dưới đây đo trong canary, gồm gọi API và kiểm tra đầu ra. Cỡ mẫu mỗi ô từ một đến hai lượt. [Số đo từng lượt](eduflow-gpt6-premium/calls.csv)

| Tác vụ | OpenAI · giây / USD | Gemini · giây / USD | Kết quả |
|---|---:|---:|---|
| Giáo án, prompt tối ưu | 51,59 / 0,038206 | 12,85 / 0,006159 | Hai bên đạt hai tiết × 45 phút, đúng lịch hoạt động và ví dụ. Sol bản đầu đạt nội dung ở 67,91 giây, vượt timeout gateway 60 giây. |
| Kế hoạch tuần | 32,70 / 0,024958 | 12,25 / 0,003061 | Cả hai đạt bốn tiết, tổng 180 phút và đúng trình tự. Gemini đạt khi chạy lại sau HTTP 503. |
| Thuyết giảng | 48,11 / 0,036702 | 8,90 / 0,004164 | Sol đạt 45 phút và hai ví dụ. Gemini giữ đúng thời lượng nhưng thiếu hai ví dụ yêu cầu trong lần chạy lại. Lượt Sol tối ưu bị chặn trước API theo ngân sách. |
| Hỏi đáp nhanh, prompt tối ưu | 18,57 / 0,018272 | 9,58 / 0,005185 | Sol đạt 10/10 đáp án chấm được, tỷ lệ 3/4/3. Gemini đúng 2/3 đáp án chấm được. Bảy câu còn lại nằm ngoài định dạng bộ chấm. |
| Hybrid, prompt tối ưu | 6,38 / 0,027232 | 1,80 / 0,001386 | Hai bên đúng 2/2 câu thiếu và hoàn thành ma trận 20 câu, 10 điểm sau khi ghép 18 câu mẫu từ ngân hàng. |
| Soát câu đáp án sai | 3,41 / 0,006512 | 0,99 / 0,000289 | Astra gắn đúng `needs_review` và đề xuất C. Gemini giải đúng 7 nhưng gắn `consistent` dù đáp án cung cấp là B. |
| Bài toán cấp số cộng | 4,40 / 0,010904 | 1,89 / 0,000899 | Astra xác minh công sai 3 và đáp án B, giá trị 38. Gemini đi tới 38 sau một phép giải sai trung gian và gắn `consistent` cho đáp án C sai. |
| OCR | 2,31 / 0,000702 | 2,96 / 0,000698 | Hai bên đúng bốn ô gồm 0, trống, 8,5 và 10. |
| Nhận xét học tập | 5,16 / 0,000866 | 3,61 / 0,000320 | Hai bên trả đủ ba phần. Terra bám các nhóm Khá, Giỏi, Xuất sắc, Trung bình và Yếu trong dữ liệu tổng hợp. |
| Đổi câu hỏi nhanh | 2,94 / 0,003182 | 2,69 / 0,000746 | Hai đáp án đúng khi kiểm tra tay. Gemini bỏ ngoặc một toán hạng nên bộ chấm cũ bỏ qua. |
| Đổi câu trong đề | 6,18 / 0,012216 | 6,09 / 0,000678 | Hai phép tính đúng khi kiểm tra tay. Bộ chuẩn hóa giữ 0,5 điểm của câu gốc. Gemini gửi 1 điểm trong dữ liệu thô. |

Ở vòng đầu, Sol tạo bộ câu hỏi có nhận biết, hiểu và vận dụng. Kiểm tra tay xác nhận 10 đáp án đúng. Astra tạo hai bài toán nhiệt độ và độ sâu, đáp án lần lượt −3 °C và 15 m, đúng khi kiểm tra tay và ngoài mẫu biểu thức của bộ chấm. Gemini cũng đúng 2/2 phép tính Hybrid vòng đầu sau khi kiểm tra tay. Bộ chấm tự động vẫn giữ kết quả gốc để đối chiếu. Cần thêm mẫu theo môn, khối lớp, nguồn tham khảo, ảnh mờ, câu tự luận, nhiều ô thiếu và giáo án dài trước khi suy rộng.

## Ngân sách và giá gói

Số dư do chủ dự án xác nhận là 14 USD. Trần UAT trên Backend đặt 3,90 USD, thấp hơn khoản có thể dùng 4 USD sau khi dành 10 USD. Sổ riêng khóa giao dịch khi giữ chi phí, kiểm tra mã lượt duy nhất và cộng toàn bộ mức dự toán trước mỗi lần gửi, kể cả lượt đã có số tiền đo được. Một lượt Sol thuyết giảng tối ưu bị chặn tại sổ, trước khi phát sinh phí. Số đo theo đơn giá niêm yết của hai nhà cung cấp cộng **0,310999 USD**, gồm **0,286197 USD** OpenAI và **0,024802 USD** Gemini. Các lượt Gemini HTTP 503 thiếu usage giữ thêm **0,654607 USD** dự phòng. Tổng dự toán trước của 31 lượt là **3,861174 USD**. Số tiền đo theo token dùng để dự báo, đối soát thanh toán thực hiện trong Billing của từng nhà cung cấp. [OpenAI Billing](https://help.openai.com/en/articles/8264644-setting-up-and-managing-prepaid-api-billing)

Giá và quota lấy từ Supabase Production bằng truy vấn chỉ đọc. Kịch bản giả định dùng đủ quota mỗi tháng của chu kỳ, dồn tất cả lượt vào tác vụ hợp lệ đắt nhất trong mẫu và dùng tỷ giá giả định 25.400 đồng/USD. Kịch bản sát trần dùng giới hạn input, trần output và giá Standard không ưu đãi cache. Cột hai lần gọi tính cả một lần thử lại có phí. Số liệu tính bằng đồng và chỉ bao gồm AI. [Chi phí theo chức năng, gói và chu kỳ](eduflow-gpt6-premium/costs-by-feature-plan-cycle.csv)

| Gói | Tháng | Lượt | Doanh thu | Hết quota theo mẫu | Sát trần 1 lần | Sát trần 2 lần |
|---|---:|---:|---:|---:|---:|---:|
| BASIC cá nhân | 1 | 40 | 99.000 | 47.864 | 168.672 | 337.345 |
| BASIC cá nhân | 3 | 120 | 199.000 | 143.591 | 506.017 | 1.012.034 |
| BASIC cá nhân | 12 | 480 | 699.000 | 574.365 | 2.024.067 | 4.048.134 |
| PLUS cá nhân | 1 | 180 | 199.000 | 215.387 | 3.036.101 | 6.072.201 |
| PLUS cá nhân | 3 | 540 | 399.000 | 646.161 | 9.108.302 | 18.216.604 |
| PLUS cá nhân | 12 | 2.160 | 1.399.000 | 2.584.643 | 36.433.207 | 72.866.415 |
| BASIC nhóm | 1 | 80 | 139.000 | 95.728 | 337.345 | 674.689 |
| BASIC nhóm | 3 | 240 | 329.000 | 287.183 | 1.012.034 | 2.024.067 |
| BASIC nhóm | 12 | 960 | 1.099.000 | 1.148.730 | 4.048.134 | 8.096.268 |
| PLUS nhóm | 1 | 300 | 249.000 | 358.978 | 5.060.168 | 10.120.335 |
| PLUS nhóm | 3 | 900 | 599.000 | 1.076.935 | 15.180.503 | 30.361.006 |
| PLUS nhóm | 12 | 3.600 | 1.999.000 | 4.307.738 | 60.722.012 | 121.444.024 |

PLUS nhóm 12 tháng hòa vốn tiền AI ở khoảng 0,02186 USD/lượt trước vận hành. Mẫu giáo án Sol đắt nhất tốn 0,047110 USD/lượt. Mẫu Hybrid hai câu sau tối ưu tốn 0,027232 USD/lượt với Astra, tương đương khoảng 2,49 triệu đồng nếu dùng cho cả 3.600 lượt. Vì vậy hai biện pháp ưu tiên là dùng ngân hàng cho mọi ô đã đủ và gọi Astra khi soát đáp án khó hoặc khi bộ kiểm tra đánh dấu kết quả cần rà soát. Với đề Hybrid thiếu câu, đo thêm phương án Gemini điền phần thiếu, bộ kiểm tra xác minh ma trận và tổng điểm, rồi Astra xem trường hợp có rủi ro. Trần output Hybrid nên theo kích thước ma trận đã kiểm thử. Với giáo án và thuyết giảng, gửi trích đoạn nguồn liên quan và thử prompt gọn trên nhiều độ dài trong khi giữ đủ mục bắt buộc. Quota và giá bán tiếp tục theo cấu hình hiện hành.

## Trạng thái triển khai và cấu hình đề xuất

- Admin và M21 được chuẩn bị trong mã nguồn. Backend kiểm tra quyền và cặp model/tác vụ được duyệt, reasoning và giới hạn token. Thay đổi model và ngân sách có audit log. Panel hiển thị quyền model theo Project, chi phí và độ trễ từng lượt, tổng ngày/tháng và thống kê theo gói, nhóm. Trần môi trường giới hạn cấu hình Admin. Backend dự toán và giữ ngân sách trước khi gọi, phát trạng thái cảnh báo và từ chối lượt mới khi tạm dừng hoặc thiếu ngân sách.
- Gateway duy trì đường Hybrid dùng ngân hàng trước. OpenAI kiểm tra Structured Outputs và điều kiện nghiệp vụ trước khi lưu, gồm thời lượng, phân bố câu, tổng điểm và phép tính số nguyên trực tiếp trong phạm vi bộ kiểm tra. Soát bài khó dùng Astra, với kết quả để giáo viên duyệt. Luồng production chuẩn bị prompt gọn theo cờ tác vụ và giữ trần token do Admin cấu hình.
- Đề xuất cấu hình cho vòng duyệt tiếp theo gồm Astra `high` cho soát đáp án và bài khó, Terra `none` cho OCR và nhận xét, Sol `low` cho nhóm tác vụ soạn nội dung. Xác minh thêm thời gian đầu cuối cho nội dung dài và chi phí theo gói. Hybrid cấp đại trà tiếp tục đường ngân hàng/Gemini hiện hành, đưa Astra vào thử nghiệm có phạm vi sau khi có số đo cho nhiều mức thiếu câu.
- Kiểm thử cục bộ gồm 595 ca Website, 200 ca Admin, 8 ca Deno, kiểm tra kiểu Edge Function, SQL M21 và build của hai ứng dụng. Ba ca PDF chạm giới hạn 5 giây khi chạy nhiều worker đồng thời và đều đạt khi chạy lại nguyên bộ với hai worker. Admin và toàn bộ luồng khách hàng Production vẫn cần nghiệm thu đầu cuối. UAT chạy với dữ liệu tổng hợp trong hàm riêng và sổ ngân sách riêng. Sau khi xuất số đo, môi trường thử được thu hồi. Cấu hình thương mại tiếp tục chạy qua gateway Production v13.
