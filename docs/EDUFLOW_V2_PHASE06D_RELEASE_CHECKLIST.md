# EDUFLOW V2 – PHASE 06D: CHECKLIST PHÁT HÀNH CHÍNH THỨC & SMOKE TEST PREVIEW

**Ngày cập nhật:** 26/11/2026 (sau hoàn tất Phase 06D.1)  
**Báo cáo chi tiết:** [EDUFLOW_V2_PHASE06D1_RELEASE_READINESS_REPORT.md](file:///D:/ToolNhapDiem/eduflow-web/docs/EDUFLOW_V2_PHASE06D1_RELEASE_READINESS_REPORT.md)  
**Nhánh mã nguồn:** `feature/eduflow-v2-subscriptions`  
**Website Production:** `https://eduflow-sepia-two.vercel.app`  
**Supabase Production:** `xjwzlynfkjnzuwuwgvgt`  
**Trạng thái hiện tại:** **GO cho Preview Deployment** · **NO-GO cho Mở bán công khai** (đạt `5/12` tiêu chí Mục XXI; còn `7` Release Blockers chờ Chủ dự án hoàn tất).

---

## I. BẢNG TỔNG HỢP 16 HẠNG MỤC PHÁT HÀNH (CẬP NHẬT PHASE 06D.1)

| # | Hạng mục | Trạng thái sau 06D.1 | Chi tiết xác minh & hành động tiếp theo |
|---:|---|---|---|
| **1** | **Thay đổi mã nguồn & Git (`eduflow-web`)** | **Sẵn sàng commit (Chờ duyệt push)** | Đã quét 0 secret ở cả 2 workspace & lịch sử Git; đã harden `.gitignore` (`supabase/.temp/`, `*.dump`, `backups/`), tạo `.env.example` cho cả Web & Admin, xác nhận font `OFL.txt`, và lập kế hoạch 5 commit sạch trên `feature/eduflow-v2-subscriptions`. *(Admin giữ cục bộ, không public).* |
| **2** | **Migrations Production** | **Chờ Chủ dự án duyệt Migration 12** | Migration 01–11 đã chạy ổn định (không chạy lại). **Migration 12** (`5` index) đã xác minh `0` trùng index trên Production, `5/5` Index Scan & Rollback trên PGlite — sẵn sàng chạy sau bước backup. |
| **3** | **Edge Functions Production** | **Hoàn thành (0 hàm cần redeploy)** | Đã đối chiếu timestamp & code: `ai-teaching-assistant` (`v9`), `payment-checkout` (`v1`), `payment-status` (`v1`), `payment-webhook` (`v1`) đều đã khớp mã nguồn mới nhất, `deno check` 5/5 & `deno test` 15/15 PASS. Không deploy `generate-exam` (V1). |
| **4** | **Backup & Restore toàn phạm vi** | **Release Blocker** | PGlite đã diễn tập khôi phục thành công schema/dữ liệu `public` (KHÔNG chứng minh được Auth & Storage). Cần bật **Supabase Pro Daily Backups** (gồm `auth`) + dump mới nhất kèm `SHA256SUMS.txt` + sao lưu `2` file trong bucket private `eduflow-exam-vault`. |
| **5** | **Secrets Supabase Production** | **Release Blocker** | Đã xác minh tên các secrets hiện có (không in giá trị). Cần Chủ dự án xác nhận `GEMINI_API_KEY` dùng **Paid Tier** và cập nhật `ALLOWED_ORIGINS`, `PAYMENT_RETURN_URL`, `PAYMENT_CANCEL_URL` ngay sau khi deploy V2 lên Vercel Production. Chỉ bật `PAYMENTS_ENABLED=true` ở bước mở bán cuối. |
| **6** | **Supabase Auth Redirect URLs** | **Release Blocker** | Cập nhật **Site URL** = `https://eduflow-sepia-two.vercel.app` và **Additional Redirect URLs** = `https://eduflow-sepia-two.vercel.app/**` (giữ `http://localhost:5175/**` nếu cần dev local). |
| **7** | **Cấu hình Vercel Production** | **Sẵn sàng file `vercel.json` / Chờ nâng cấp Pro** | Đã tạo [vercel.json](file:///D:/ToolNhapDiem/eduflow-web/vercel.json) (SPA rewrite, security headers `nosniff`/`DENY`/`Referrer-Policy`/`Permissions-Policy`, cache `/assets/` & `/fonts/`). Cần nâng cấp **Vercel Pro (`$20/th`)**, xác minh chỉ có 2 biến `VITE_SUPABASE_URL` & `VITE_SUPABASE_ANON_KEY`, bật Deployment Protection cho Preview. |
| **8** | **Cấu hình payOS trên domain chính thức** | **Release Blocker** | Code `payment-checkout` đã chống Open Redirect (`ALLOWED_ORIGINS`). Chỉ chuyển `PAYMENT_RETURN_URL` & `PAYMENT_CANCEL_URL` sang `https://eduflow-sepia-two.vercel.app/` **SAU KHI** bản V2 chạy trên domain đó. Giữ nguyên Webhook URL `https://xjwzlynfkjnzuwuwgvgt.supabase.co/functions/v1/payment-webhook`. |
| **9** | **6 Chính sách dịch vụ & Pháp lý** | **Release Blocker** | Chủ dự án điền thông tin pháp nhân, MST, địa chỉ, email/hotline hỗ trợ, chốt điều kiện hoàn tiền, rà soát pháp lý dữ liệu học sinh `< 16` tuổi (**Luật `91/2025/QH15`**), TMĐT (**NĐ `52/2013 & 85/2021`**) và hóa đơn điện tử (**NĐ `70/2025/NĐ-CP`**) trước khi gỡ nhãn *"Bản dự thảo"*. |
| **10** | **Bảng giá, Hạn mức AI & Nâng cấp** | **Chờ Chủ dự án xác nhận** | Giữ nguyên bảng giá (`BASIC 99k/199k/899k`, `PLUS 199k/399k/1.899k`), giữ nguyên quota (`8/40`, `25/180`), và xác nhận tiếp tục khóa nâng cấp giữa kỳ (hoặc chọn Phương án 2 Deferred Upgrade). |
| **11** | **3 tác vụ AI PLUS nghiệm thu thật** | **Release Blocker** | Quyền PLUS tạm thời còn hiệu lực đến **`10:52:57 ngày 28/11/2026` VN**. Chủ dự án đăng nhập `http://localhost:5175` chạy đủ 3 lượt thật: `lecture.generate`, `assessment.generate` (Hybrid), `quick_questions.regenerate_one` (tối đa 3 lượt, không tự retry). |
| **12** | **Trình tự Deploy (Runbook)** | **Đã chốt rõ trong Báo cáo 06D.1** | Xem Mục 16 trong [EDUFLOW_V2_PHASE06D1_RELEASE_READINESS_REPORT.md](file:///D:/ToolNhapDiem/eduflow-web/docs/EDUFLOW_V2_PHASE06D1_RELEASE_READINESS_REPORT.md): A1–A4 → B1–B4 → C1–C7. |
| **13** | **Kế hoạch Rollback** | **Hoàn thành** | Vercel Instant Rollback (<30s), `DROP INDEX IF EXISTS` cho Migration 12, redeploy commit Git cũ với `--no-verify-jwt`, khóa bán khẩn cấp (`PAYMENTS_ENABLED=false` + `is_purchasable=false`). |
| **14** | **Kiểm thử sau Deploy Preview & Production** | **Sẵn sàng Checklist (Mục II bên dưới)** | Chạy đủ 22 hạng mục Preview Smoke Test (0 lượt Gemini thêm, 0 đơn thử mới khi chưa duyệt) trước khi merge `main`; sau đó chạy 1 giao dịch smoke test VietQR trên domain Production. |
| **15** | **Tiêu chí Mở bán (12 tiêu chí Mục XXI)** | **NO-GO (`5/12` PASS)** | Chỉ chuyển sang **GO** (Soft Launch 50–100 GV) khi `12/12` tiêu chí đạt PASS, `0` đơn `paid_unactivated`, `0` `stale reserved` AI, gói BASIC gốc `25/12/2026` nguyên vẹn. |
| **16** | **Giám sát sau phát hành** | **Hoàn thành** | Theo dõi hằng ngày trong 14 ngày đầu trên EduFlow Bank Admin (`http://localhost:5174`): `Tình trạng hệ thống`, `Hạn mức AI`, `Đơn hàng`, `Phản hồi`. Ngưỡng nâng cấp: ≥ 200 GV trả phí hoặc ≥ 1.000 GV → Supabase Small Compute + PITR 7 ngày. |

---

## II. CHECKLIST SMOKE TEST SAU KHI DEPLOY VERCEL PREVIEW (MỤC XVIII – 22 HẠNG MỤC)

*Quy tắc bắt buộc khi chạy Preview Smoke Test: **KHÔNG** gọi thêm Gemini nếu chỉ kiểm tra đọc/sửa/xuất tài liệu đã có; **KHÔNG** tạo giao dịch thật mới khi chưa được Chủ dự án duyệt; bật **Vercel Deployment Protection** trên URL Preview.*

| STT | Hạng mục kiểm tra | Tiêu chí đạt (PASS) | Kết quả |
|---:|---|---|---|
| 1 | **Trang giới thiệu EduFlow (Landing)** | Hiển thị đầy đủ Hero, 6 nhóm tính năng, bảng giá 1m/3m/1y khớp DB, FAQ, footer chính sách, không lỗi console. | [ ] |
| 2 | **Đăng ký tài khoản** | Form hiển thị đúng thông báo tiếng Việt, gửi email xác thực hợp lệ qua Auth Redirect URL mới. | [ ] |
| 3 | **Đăng nhập** | Đăng nhập thành công, tải hồ sơ & quyền gói trong `< 2s`, không lỗi React/console. | [ ] |
| 4 | **Quên mật khẩu** | Gửi email đặt lại mật khẩu và mở lại đúng URL ứng dụng. | [ ] |
| 5 | **Hồ sơ giáo viên & Đổi mật khẩu** | Cập nhật môn/cấp học, đổi mật khẩu trực tiếp trong `ProfileModal` hoạt động bình thường. | [ ] |
| 6 | **Tài khoản FREE** | Dùng đầy đủ các công cụ V1 miễn phí; các tính năng BASIC/PLUS hiển thị khóa nâng cấp rõ ràng, backend chặn API trái quyền. | [ ] |
| 7 | **Nhập điểm (Nhanh / Excel / Ảnh / Giọng nói)** | Nhập/lưu điểm thành công, tải lazy chunk `vendor-excel`/`vendor-ocr` mượt mà. | [ ] |
| 8 | **Quản lý lớp & danh sách học sinh** | Tạo/sửa/xem lớp học, cách ly dữ liệu theo tài khoản giáo viên (`RLS`). | [ ] |
| 9 | **Tổng hợp & Phân tích dữ liệu** | Tải biểu đồ (`vendor-charts`) không lỗi, xuất báo cáo Excel chuẩn tiếng Việt. | [ ] |
| 10 | **Soạn giáo án theo tiết (BASIC/PLUS)** | Mở lại giáo án đã lưu (*Cộng hai số nguyên – Toán 6*), sửa nội dung & kiểm tra autosave (**không gọi Gemini mới**). | [ ] |
| 11 | **Kế hoạch dạy học theo tuần (BASIC/PLUS)** | Mở lại kế hoạch tuần 4 tiết (180 phút) đã lưu, sửa & kiểm tra cảnh báo số tiết dự kiến (**không gọi Gemini mới**). | [ ] |
| 12 | **Trợ lý thuyết giảng & Chế độ trình chiếu (PLUS)** | Mở bài thuyết giảng đã lưu, bật Presenter Mode (font lớn dễ đọc) & sửa nội dung (**không gọi Gemini mới**). | [ ] |
| 13 | **Trợ lý hỏi đáp nhanh (PLUS)** | Mở bộ 5 câu hỏi nhanh đã lưu, kiểm tra hiển thị mức độ nhận thức/đáp án (**không gọi Gemini mới**). | [ ] |
| 14 | **Tạo bài kiểm tra Hybrid (PLUS)** | Kiểm tra bộ lọc ngân hàng câu hỏi (`Toán 6`) và xem/sửa đề đã lưu trong `exam_sets`. | [ ] |
| 15 | **Kho tài liệu** | Lọc, tìm kiếm, mở lại giáo án tiết, kế hoạch tuần, thuyết giảng, hỏi đáp nhanh không mất dữ liệu. | [ ] |
| 16 | **Xuất Word (.docx) & PDF (.pdf)** | Xuất thực tế tiếng Việt (Noto Serif / Times New Roman), không vỡ bảng, không mất dấu, đề học sinh không lộ đáp án. | [ ] |
| 17 | **Bảng giá & Gói của tôi** | Hiển thị đúng giá (`99k/199k/899k`, `199k/399k/1.899k`), quota (`8/40`, `25/180`), lịch làm mới quota, ngày hết hạn gói hiện tại. | [ ] |
| 18 | **Checkout (Chế độ khóa bán Preview)** | Khi `PAYMENTS_ENABLED=false` / `is_purchasable=false`: giao diện hiển thị trạng thái chưa mở bán công khai, không tạo được đơn rác. | [ ] |
| 19 | **Lịch sử thanh toán** | Hiển thị đúng đơn đã thanh toán `EDF-20261125-5959BC` (`99.000 VND`) và trạng thái đối soát. | [ ] |
| 20 | **Trung tâm Hỗ trợ & 6 Chính sách** | Mở modal chính sách, gửi thử phản hồi hỗ trợ (hoặc kiểm tra lịch sử phản hồi) hoạt động mượt mà. | [ ] |
| 21 | **Cài đặt** | Hiển thị thông tin tài khoản, gói hiện tại, dọn bản nháp cục bộ không lỗi. | [ ] |
| 22 | **Responsive & Security Headers** | Kiểm tra `320px`, `375px`, `768px`, `1366px`, `1920px` (`0px` tràn ngang) và kiểm tra response headers `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` từ `vercel.json`. | [ ] |

---

## III. CÁC HẠNG MỤC "CÓ THỂ HOÃN" SANG PHASE 07 (SAU KHI MỞ BÁN ỔN ĐỊNH)

*Chỉ gồm tính năng mở rộng KHÔNG ảnh hưởng bảo mật, thanh toán hay quyền riêng tư dữ liệu:*
- Tự động khấu trừ nâng cấp giữa kỳ (Proration BASIC → PLUS) & đặt lịch hạ gói tự động.
- Tích hợp gửi email biên lai/nhắc gia hạn tự động qua Resend/Postmark.
- Trọng số đơn vị AI theo độ nặng tác vụ (Weighted AI Units) nếu số liệu thực tế >500 GV yêu cầu.
- Rate-limit theo phút ở Edge Function để hạn chế chia sẻ tài khoản trả phí.
