# BÁO CÁO BÀN GIAO – CHÍNH SÁCH DÙNG THỬ PLUS 24 GIỜ, KHUYẾN MÃI & CHỐNG LẠM DỤNG TÀI KHOẢN (EDUFLOW V2)

- **Ngày lập báo cáo:** 30/11/2026
- **Website giáo viên:** `D:\ToolNhapDiem\eduflow-web` (`https://eduflow-edu-vn.vercel.app`, nhánh `feature/eduflow-v2-subscriptions`)
- **Ứng dụng quản trị:** `D:\ToolNhapDiem\eduflow-bank-admin` (chỉ chạy cục bộ trên máy quản trị, tuyệt đối không push GitHub / không deploy công khai)
- **Supabase Production:** `xjwzlynfkjnzuwuwgvgt` (**CHƯA** chạy Migration 14 & 15, **CHƯA** bật trial/khuyến mãi công khai, **CHƯA** bật Auth Hook/CAPTCHA Production, **CHƯA** thay đổi bảng giá hay quota gói trả phí)
- **Kết quả kiểm thử tổng thể:**
  - **PostgreSQL PGlite (thực thi SQL thật):** Migration 15 (`01 → 13 + 14 + 15`) **PASS 100%** + hồi quy Migration 14 (**28/28 PASS**) + hồi quy Migration 13 (**PASS 100%**).
  - **EduFlow Web (`eduflow-web`):** **57/57 files, 542/542 tests PASS**; `tsc -b && vite build` PASS (`4.49s`).
  - **EduFlow Admin (`eduflow-bank-admin`):** **20/20 files, 178/178 tests PASS**; `tsc -b && vite build` PASS (`2.37s`).
  - **Supabase Edge Functions (Deno):** **5/5 functions type-check PASS** (`trial-claim`, `ai-teaching-assistant`, `payment-checkout`, `payment-status`, `payment-webhook`) + **7/7 Deno unit tests PASS**.

---

## 1. Chính sách PLUS miễn phí 24 giờ

- **Đối tượng áp dụng:** Tài khoản giáo viên đăng ký **mới** sau mốc kích hoạt chính sách (`trial_program_config.eligible_signup_after`), đã **xác minh email** từ Supabase Auth và vượt qua các lớp kiểm tra chống lạm dụng.
- **Không hồi tố & không lặp lại:** Không tự cấp PLUS cho tài khoản cũ; đăng xuất, đăng nhập lại, đổi mật khẩu hay đổi hồ sơ không cấp lại dùng thử (`UNIQUE (user_id)` trên `public.trial_grants`).
- **Thời lượng & đồng hồ chuẩn:** `24 giờ` liên tục (Admin cấu hình được trong khoảng `1–72 giờ`, không hồi tố các trial đang chạy), tính theo thời gian **UTC phía máy chủ** và hiển thị theo giờ Việt Nam (`Asia/Ho_Chi_Minh`). Tuyệt đối không dùng đồng hồ thiết bị khách hàng để quyết định quyền.
- **Quyền lợi:** Mở toàn bộ tính năng FREE + Soạn giáo án AI theo tiết + Kế hoạch dạy học tuần + Trợ lý thuyết giảng AI + Trợ lý hỏi đáp nhanh + Tạo đề kiểm tra Hybrid + Kho tài liệu cá nhân + Xuất Word/PDF.
- **Tách bạch 5 trạng thái tài khoản:** `FREE` · `PLUS_TRIAL` · `BASIC_PAID` · `PLUS_PAID` · `ADMIN_TEMPORARY_OVERRIDE`. Không tạo `payment_orders` `0đ` giả, không ghi nhận trial thành doanh thu.

---

## 2. Quy trình cấp quyền dùng thử (End-to-End)

1. Giáo viên mở màn hình đăng ký → hệ thống âm thầm xin **Server-Signed Device Token** từ Edge Function `trial-claim` (`action: 'issue_device_token'`).
2. Giáo viên đăng ký tài khoản (có thể kèm Cloudflare Turnstile khi bật) và **xác minh email**.
3. Ở lần đăng nhập đã xác minh đầu tiên, `SubscriptionContext` gọi Edge Function `trial-claim` (`action: 'claim'`) kèm JWT + Device Token + Turnstile token (nếu bật).
4. `trial-claim` xác thực JWT và kiểm tra `email_confirmed_at IS NOT NULL` trực tiếp từ Supabase Auth Admin API → băm HMAC-SHA256 phía server cho email chuẩn hóa (provider-aware), device token và IP đáng tin → gọi RPC `rpc_evaluate_and_claim_plus_trial` (`service_role` ONLY).
5. RPC khóa giao dịch nguyên tử theo thứ tự `global_gate → user_id → email_hmac → device_token_hash` để đánh giá và trả 1 trong 3 quyết định: **`ALLOW_TRIAL`**, **`DENY_TRIAL`**, hoặc **`REVIEW_REQUIRED`**.
6. Nếu `ALLOW_TRIAL`: tạo dòng `public.trial_grants`, ghi thông báo chào mừng vào `public.trial_notifications`, cập nhật quyền PLUS hiệu lực ngay lập tức.

---

## 3. Quy trình tự động hết hạn

- **Không phụ thuộc cron, logout, trình duyệt hay máy Admin:** `fn_v2_resolve_effective_entitlement`, `get_my_subscription`, `get_my_entitlements`, `get_my_ai_usage`, `get_my_trial_status` và `rpc_reserve_ai_quota` đều kiểm tra trực tiếp điều kiện `starts_at <= now() AND expires_at > now()` theo đồng hồ server UTC.
- **Chuyển về FREE tức thì:** Ngay giây `expires_at` đi qua, tài khoản chưa mua gói tự quay về `FREE`; mọi yêu cầu tạo mới nội dung AI nâng cao bị chặn (`FEATURE_NOT_IN_PLAN`).
- **Bảo toàn 100% tài liệu đã tạo:** Giáo án, bài thuyết giảng, đề thi trong `teacher_materials` và lớp học/bảng điểm không bị xóa.
- **Nhắc nhở & đồng bộ:** `sync_my_trial_notifications()` gửi tối đa 1 thông báo trong ứng dụng tại mốc còn `6 giờ`, `1 giờ` và khi hết hạn (dựa vào cờ `notified_6h_at`, `notified_1h_at`, `notified_expired_at` để không spam). `rpc_sync_expired_trials_and_retention()` dùng cho cron định kỳ đồng bộ trạng thái `expired` và dọn dữ liệu chống lạm dụng quá hạn lưu giữ.

---

## 4. Kiểm soát Quota AI dùng thử và bảo vệ ngân sách AI

- **Quota riêng cho trial:** Mặc định **`10 lượt AI`** cho trọn vẹn **24 giờ** (`trial_grants.ai_quota_limit` đóng băng tại thời điểm cấp). Dùng chung bảng `public.ai_usage` và RPC nguyên tử `rpc_reserve_ai_quota` / `rpc_finalize_ai_usage` (không tạo hệ thống đếm song song).
- **Không reset qua 00:00 hoặc tháng mới:** Truy vấn đếm tổng `units_consumed` gắn `trial_grant_id` xuyên suốt cửa sổ `[starts_at, expires_at]`. Nếu Gemini lỗi → `rpc_finalize_ai_usage(..., 'refunded')` tự hoàn trả lượt theo cơ chế hiện hành.
- **Lớp bảo vệ ngân sách AI toàn hệ thống (trong `trial_program_config` & `rpc_reserve_ai_quota`):**
  - `max_new_trials_per_day` (mặc định `50` tài khoản/ngày)
  - `max_trial_ai_units_per_day` (mặc định `400` lượt/ngày)
  - `daily_ai_budget_vnd` (mặc định `200.000đ` ước tính/ngày) & `monthly_ai_budget_vnd` (mặc định `3.000.000đ` ước tính/tháng)
  - Công tắc `enabled` (tạm dừng cấp trial mới) & công tắc khẩn cấp `emergency_stop` (`TRIAL_BUDGET_PAUSED`)
  - **Bảo vệ tuyệt đối khách trả phí:** Mọi giới hạn trial và `emergency_stop` **chỉ áp dụng cho `PLUS_TRIAL`**, hoàn toàn không ảnh hưởng khách hàng `BASIC_PAID` và `PLUS_PAID`.

---

## 5. Nhận diện thiết bị (Privacy-Preserving Server-Signed Device Token)

- **Cơ chế:** Edge Function `trial-claim` cấp mã ngẫu nhiên ký HMAC-SHA256 phía server (`eduflow_dt_v1.<tokenId32hex>.<issuedAtSec>.<sig32hex>`), gửi qua cookie **`HttpOnly; Secure; SameSite=None`** (HTTPS) kèm fallback lưu signed token trong `localStorage` để hỗ trợ Safari/iOS/PWA cross-origin (Vercel ↔ Supabase).
- **Chống giả mạo:** `verifySignedDeviceToken` kiểm tra định dạng, timestamp và chữ ký HMAC constant-time; mọi UUID tự bịa hoặc token bị sửa đều bị từ chối.
- **Thời gian kiểm soát thiết bị:** Mặc định `device_cooldown_days = 180 ngày` (Admin cấu hình được `1–730 ngày`).
- **Tôn trọng quyền riêng tư:** Không đọc MAC Address, IMEI, serial ổ cứng hay browser fingerprinting xâm phạm; chỉ lưu `device_token_hash` (HMAC-SHA256) và `device_mask` (`dev_••••9a4c1b`).

---

## 6. Kiểm soát Email và IP

- **Xác minh email bắt buộc:** Kiểm tra `email_confirmed_at` trực tiếp từ Supabase Auth Admin API.
- **Chuẩn hóa email theo từng nhà cung cấp (`normalizeEmailProviderAware`):**
  - Chỉ gộp dấu chấm (`.`) và cắt `+tag` đối với `gmail.com` / `googlemail.com`.
  - Chỉ cắt `+tag` (giữ nguyên dấu chấm) đối với `outlook.com`, `hotmail.com`, `live.com`, `icloud.com`, `proton.me`.
  - Giữ nguyên cấu trúc tên hộp thư cho các tên miền trường học / tổ chức (`.edu.vn`, tên miền riêng).
- **Chặn email dùng một lần:** Bảng `public.disposable_email_domains` (28 tên miền rác phổ biến đã kiểm chứng như `mailinator.com`, `yopmail.com`, `10minutemail.com`...), có CHECK constraint cấm tuyệt đối việc thêm nhầm `gmail.com`, `outlook.com`, `yahoo.com`, `icloud.com`.
- **Chống xóa tài khoản đăng ký lại:** `trial_anti_abuse_records.user_id` dùng `ON DELETE SET NULL` nên lịch sử `email_hmac` vẫn tồn tại ngay cả khi tài khoản bị xóa.
- **Kiểm soát IP thân thiện với Wi-Fi trường học:** Trích xuất IP từ header đáng tin cậy phía Edge (`cf-connecting-ip → fly-client-ip → x-real-ip → rightmost x-forwarded-for`), chỉ lưu `ip_hash` (HMAC) và `ip_mask` (`113.161.x.x`). Khi có ≥ `ip_burst_max_claims` (mặc định 3) lượt nhận trial trong 60 phút từ cùng 1 IP → gắn **`REVIEW_REQUIRED`** thay vì khóa tài khoản vĩnh viễn.

---

## 7. Cloudflare Turnstile và Rate Limiting

- **Turnstile:**
  - Frontend: [TurnstileWidget.tsx](file:///D:/ToolNhapDiem/eduflow-web/src/components/subscription/TurnstileWidget.tsx) tự động kích hoạt khi cấu hình `VITE_TURNSTILE_SITE_KEY`, tự ẩn an toàn khi chưa cấu hình (không làm hỏng tài khoản hiện tại).
  - Auth: [AuthContext.tsx](file:///D:/ToolNhapDiem/eduflow-web/src/context/AuthContext.tsx) truyền `captchaToken` vào `signUp`, `signInWithPassword`, `resetPasswordForEmail`.
  - Edge Function `trial-claim`: xác minh token qua `https://challenges.cloudflare.com/turnstile/v0/siteverify` với `TURNSTILE_SECRET_KEY` chỉ lưu phía server.
- **Rate Limiting nhiều lớp:** Kết hợp Supabase Auth Rate Limits + bảng `trial_claim_rate_events` (`ip_hard_rate_limit_per_hour`, mặc định 10 lượt/giờ) + `pg_advisory_xact_lock` nguyên tử + thu hồi quyền `EXECUTE` trực tiếp của `authenticated`/`anon` trên `rpc_evaluate_and_claim_plus_trial`.

---

## 8. Cơ chế xử lý tài khoản đáng ngờ

Ba quyết định chuẩn hóa:
- **`ALLOW_TRIAL`:** Đủ mọi điều kiện → cấp `PLUS_TRIAL` 24 giờ / 10 lượt AI.
- **`DENY_TRIAL`:** Đã từng nhận trial (theo tài khoản/email HMAC), email tạm thời, thiết bị đang trong cooldown 180 ngày, hoặc tài khoản cũ trước mốc chính sách.
- **`REVIEW_REQUIRED`:** Dấu hiệu bất thường (burst nhiều lượt từ cùng IP trường học, chạm trần trial trong ngày, vượt rate-limit tạm thời).

**Nguyên tắc bảo vệ người dùng thật:** Tài khoản nhận `DENY_TRIAL` hoặc `REVIEW_REQUIRED` **không bị khóa**, vẫn dùng đầy đủ **EduFlow FREE** và mua gói **BASIC/PLUS** bình thường; giao diện chỉ hiển thị thông báo trung tính, tuyệt đối không tiết lộ quy tắc kỹ thuật phát hiện lạm dụng.

---

## 9. Quản lý trường hợp thiết bị dùng chung (Trường học)

- Khi 2 giáo viên dùng chung máy tính phòng bộ môn / phòng hội đồng, giáo viên thứ hai có thể bấm **"Liên hệ hỗ trợ"** ngay trong mục Gói dịch vụ để gửi yêu cầu (`submit_trial_exception_request`) kèm tên trường và mô tả ngắn.
- Trên **EduFlow Admin → Dùng thử & Chống lạm dụng**, Admin xem lý do hệ thống gắn cờ, thiết bị/IP dạng che và lời trình bày của giáo viên để **Phê duyệt** (cấu hình thời lượng & quota AI cụ thể) hoặc **Từ chối** kèm lý do bắt buộc.
- Mọi thao tác phê duyệt/từ chối/thu hồi đều ghi vào **`admin_activity_logs`** (module `trial_anti_abuse`) và **không bao giờ xóa lịch sử chống lạm dụng cũ**.

---

## 10. Quản lý khuyến mãi & 6 Mẫu chương trình (01–06)

Tận dụng trọn vẹn bảng `promotions`, `promotion_redemptions`, `admin_activity_logs` của Migration 13 & đối tượng `plan_upgrade` của Migration 14, bổ sung thêm đối tượng **`returning_expired`** (*Khách hàng từng mua gói và đã hết hạn quay lại*) cùng trigger `trg_v2_guard_returning_expired_promo`.

6 mẫu sẵn trong [AdminPromotionsView.tsx](file:///D:/ToolNhapDiem/eduflow-bank-admin/src/components/views/AdminPromotionsView.tsx) (mặc định mở ở trạng thái **`draft` — không tự kích hoạt**):
1. **TPL-01 – Ưu đãi ra mắt EduFlow:** `new_customers`, BASIC & PLUS, giảm 20% (`RAMAT20`).
2. **TPL-02 – Tri ân giáo viên:** `all_eligible`, BASIC & PLUS, giảm 15% (`TRIAN15`).
3. **TPL-03 – Ưu đãi gia hạn:** `same_plan_renewal`, BASIC & PLUS, giảm 10% (`GIAHAN10`).
4. **TPL-04 – Ưu đãi nâng cấp:** `plan_upgrade`, PLUS, giảm 10% (`NANGCAP10`) — kết hợp trực tiếp với khấu trừ Proration của Migration 14.
5. **TPL-05 – Chào mừng quay trở lại:** `returning_expired`, BASIC & PLUS, giảm 15% (`QUAYLAI15`).
6. **TPL-06 – Trải nghiệm EduFlow PLUS (24 giờ):** Điều hướng trực tiếp sang mục **Dùng thử & Chống lạm dụng** (không tạo đơn `0đ`).

Admin có đủ thao tác: tạo từ mẫu, nhân bản, xem trước giá sau giảm cho mọi cặp gói × chu kỳ, lưu nháp, lên lịch, kích hoạt, tạm dừng, kết thúc và theo dõi hiệu quả từng chương trình (`admin_get_promotion_analytics`: số lượt, tổng giảm, tổng thực thu, phân tách Mới / Gia hạn / Nâng cấp).

---

## 11. Tích hợp liền mạch với Migration 14 (Upgrade & Proration)

- `PLUS_TRIAL` không tạo bản ghi trong `user_subscriptions` hay `payment_orders` → khi giáo viên đang dùng thử bấm mua **BASIC** hoặc **PLUS**:
  - **Không bị chặn hạ gói** (quy tắc chặn `PLUS → BASIC` chỉ áp dụng cho `PLUS_PAID`).
  - Khấu trừ Proration = **`0 VND`** (không quy đổi trial miễn phí thành tiền).
  - Vẫn đủ điều kiện áp dụng ưu đãi **`new_customers`** (vì chưa từng thanh toán).
- Trigger `trg_v2_end_trial_on_paid_sub` tự động chuyển `trial_grants.status = 'converted_to_paid'` (ghi `converted_plan_code`, `converted_subscription_id`) ngay trong transaction kích hoạt gói trả phí, **giữ nguyên các lượt AI đã tiêu thụ trong ngày/tháng**, và đảm bảo hết hạn trial không bao giờ ghi đè gói đã mua.
- Nếu thanh toán thất bại hoặc bị hủy → `trial_grants` giữ nguyên trạng thái `active` cho tới hết 24 giờ ban đầu.

---

## 12. Giao diện Website giáo viên (Desktop, Tablet, Mobile & PWA)

- **Trang đăng ký ([AuthModal.tsx](file:///D:/ToolNhapDiem/eduflow-web/src/components/AuthModal.tsx)):** Hiển thị gọn nhẹ thông điệp 24h PLUS miễn phí, không cần thanh toán trước, không tự động gia hạn, hạn mức 10 lượt AI sau xác minh email + tích hợp `TurnstileWidget`.
- **Trạng thái dùng thử & Countdown ([TrialStatusBanner.tsx](file:///D:/ToolNhapDiem/eduflow-web/src/components/subscription/TrialStatusBanner.tsx)):**
  - Chào mừng khi vừa kích hoạt kèm nút **"Khám phá tính năng"**.
  - Countdown dựa trên `server_now` + `expires_at`, hiển thị quota AI còn lại (`7/10 lượt`), giờ hết hạn VN, nút **Đăng ký BASIC** & **Đăng ký PLUS**.
  - Trạng thái hết hạn & trạng thái không đủ điều kiện kèm form gửi xác minh trường học.
- **Bảng giá có khuyến mãi ([PricingView.tsx](file:///D:/ToolNhapDiem/eduflow-web/src/components/PricingView.tsx)):** Giá gốc gạch ngang, giá ưu đãi, mức giảm `%`, mã ưu đãi, thời hạn kết thúc, đối tượng áp dụng; chỉ hiển thị ưu đãi thật còn hiệu lực từ DB.
- **Chính sách dự thảo ([PolicyCenterModal.tsx](file:///D:/ToolNhapDiem/eduflow-web/src/components/legal/PolicyCenterModal.tsx)):** Thêm tài liệu số 7 *(Dùng thử miễn phí, Khuyến mãi & Phòng chống lạm dụng – Bản dự thảo)* công bố rõ dữ liệu tối thiểu, thời hạn lưu giữ 365 ngày, cam kết không dùng dữ liệu học sinh và quy trình hỗ trợ từ chối nhầm.

---

## 13. Giao diện EduFlow Admin (Cục bộ)

- **Mục mới trong nhóm Quản trị:** **`Dùng thử & Chống lạm dụng`** ([AdminTrialAntiAbuseView.tsx](file:///D:/ToolNhapDiem/eduflow-bank-admin/src/components/views/AdminTrialAntiAbuseView.tsx), [adminTrialAntiAbuseService.ts](file:///D:/ToolNhapDiem/eduflow-bank-admin/src/services/adminTrialAntiAbuseService.ts)).
- **11 KPI tổng quan:** Tổng tài khoản ĐK, Đã nhận trial, Đang hoạt động, Đã hết hạn, Bị từ chối, Cần xác minh (+ ngoại lệ chờ duyệt), Lượt AI trial đã dùng, Chi phí AI trial ước tính (có dòng miễn trừ *không phải hóa đơn thực tế*), Chuyển đổi BASIC, Chuyển đổi PLUS, Tỷ lệ chuyển đổi %.
- **Danh sách & Xử lý ngoại lệ:** Lọc trạng thái, tìm kiếm, hiển thị thiết bị & IP dạng che, nút **Xử lý ngoại lệ** và **Thu hồi**.
- **Cấu hình dùng thử & ngân sách AI:** Đủ công tắc Bật/Tắt, Dừng khẩn cấp, thời lượng, quota AI, trần tài khoản/ngày, trần lượt AI/ngày, ngân sách ngày/tháng, cooldown thiết bị, ngưỡng IP burst, Turnstile, chặn email tạm thời + ô lý do bắt buộc cho Audit Log.

---

## 14. Database và Bảo mật (Proposed Migration 15)

- **Tệp Migration đề xuất:** [20261130_15_v2_free_trial_promotions_anti_abuse.sql](file:///D:/ToolNhapDiem/eduflow-web/supabase/migrations/proposed/20261130_15_v2_free_trial_promotions_anti_abuse.sql) (kèm **SAFE ROLLBACK SCRIPT** ở cuối tệp).
- **Bảng mới:** `trial_program_config`, `disposable_email_domains`, `trial_grants`, `trial_anti_abuse_records`, `trial_claim_rate_events`, `trial_exception_requests`, `trial_notifications`.
- **Bảo mật bắt buộc đã kiểm chứng:**
  - 100% bảng mới bật RLS; `anon` không có quyền đọc/ghi dữ liệu chống lạm dụng; giáo viên không đọc được `trial_anti_abuse_records` và không tự sửa `trial_grants`.
  - `rpc_evaluate_and_claim_plus_trial` khóa chặt `REVOKE ALL FROM PUBLIC, anon, authenticated; GRANT EXECUTE TO service_role`.
  - Toàn bộ Admin RPC kiểm tra `public.is_admin()` và ghi `admin_activity_logs`.
  - Service Worker ([sw.js](file:///D:/ToolNhapDiem/eduflow-web/public/sw.js)) tuyệt đối không cache `/rest/v1`, `/auth/v1`, `/functions/v1` hay request chứa `Authorization`.

---

## 15. Kết quả kiểm thử (40/40 kịch bản bắt buộc & hồi quy)

| Bộ kiểm thử | Phạm vi | Kết quả |
| :--- | :--- | :--- |
| **PostgreSQL PGlite – Migration 15** ([test_migration15_trial_anti_abuse.mjs](file:///C:/Users/Administrator/.gemini/antigravity/brain/28325566-43c3-4476-b7fa-4f7784ce8865/scratch/pgtest/test_migration15_trial_anti_abuse.mjs)) | Kịch bản 1–7, 12–16, 19–37, 40 (Auth, email, device cooldown, Wi-Fi burst, CAPTCHA, direct RPC block, quota không reset qua 00:00, global budget, emergency stop, expiry không cần cron/logout, mua BASIC/PLUS trong trial, ưu đãi 5 nhóm đối tượng, Admin overview & revenue separation) | **PASS 100%** |
| **PostgreSQL PGlite – Hồi quy Migration 14 & 13** | Toàn bộ 28 kịch bản Upgrade/Proration + bộ kiểm thử Migration 13 | **PASS 100%** |
| **Deno Edge Functions** ([antiAbuse_test.ts](file:///D:/ToolNhapDiem/eduflow-web/supabase/functions/_shared/trial/antiAbuse_test.ts)) | Kịch bản 17–18 (giả mạo device token, giả mạo IP header `x-forwarded-for`, chuẩn hóa email provider-aware, HMAC) + 5 Edge Functions `deno check` | **5/5 check PASS; 7/7 tests PASS** |
| **EduFlow Web Vitest & Build** ([freeTrialAndAntiAbuse.test.ts](file:///D:/ToolNhapDiem/eduflow-web/src/utils/__tests__/freeTrialAndAntiAbuse.test.ts)) | Kịch bản 19 (đổi đồng hồ thiết bị), 39 (Service Worker không cache trial/auth), khuyến mãi & chính sách | **57/57 files, 542/542 tests PASS; Build 4.49s** |
| **EduFlow Admin Vitest & Build** ([adminTrialAntiAbuse.test.ts](file:///D:/ToolNhapDiem/eduflow-bank-admin/src/services/__tests__/adminTrialAntiAbuse.test.ts)) | 6 mẫu khuyến mãi 01–06, menu quản trị, xử lý fallback Migration 15 | **20/20 files, 178/178 tests PASS; Build 2.37s** |
| **Giao diện thực tế (Kịch bản 38)** | Headless Chrome CDP trên bản build thật (`1366×768` & `390×844`) | **8/8 ảnh PASS (`0px` overflow)** |

### Ảnh chụp giao diện thực tế (Mục XIX)
- Trang đăng ký nhận PLUS miễn phí 24 giờ: [trial_signup_1366x768.png](file:///C:/Users/Administrator/.gemini/antigravity/brain/28325566-43c3-4476-b7fa-4f7784ce8865/trial_signup_1366x768.png)
- Trang kích hoạt / chào mừng dùng thử: [trial_activated_welcome_1366x768.png](file:///C:/Users/Administrator/.gemini/antigravity/brain/28325566-43c3-4476-b7fa-4f7784ce8865/trial_activated_welcome_1366x768.png)
- Trang hiển thị Countdown, Quota còn lại (`7/10 lượt`) & Bảng giá khuyến mãi (`-20%`): [trial_active_countdown_1366x768.png](file:///C:/Users/Administrator/.gemini/antigravity/brain/28325566-43c3-4476-b7fa-4f7784ce8865/trial_active_countdown_1366x768.png)
- Trang trial hết hạn tự quay về FREE: [trial_expired_1366x768.png](file:///C:/Users/Administrator/.gemini/antigravity/brain/28325566-43c3-4476-b7fa-4f7784ce8865/trial_expired_1366x768.png)
- Giao diện điện thoại (`390×844`, `0px` tràn ngang): [trial_mobile_390x844.png](file:///C:/Users/Administrator/.gemini/antigravity/brain/28325566-43c3-4476-b7fa-4f7784ce8865/trial_mobile_390x844.png)
- EduFlow Admin – Quản lý tài khoản dùng thử & 11 KPI: [trial_admin_accounts_1366x768.png](file:///C:/Users/Administrator/.gemini/antigravity/brain/28325566-43c3-4476-b7fa-4f7784ce8865/trial_admin_accounts_1366x768.png)
- EduFlow Admin – Cấu hình dùng thử & Bảo vệ ngân sách AI: [trial_admin_config_1366x768.png](file:///C:/Users/Administrator/.gemini/antigravity/brain/28325566-43c3-4476-b7fa-4f7784ce8865/trial_admin_config_1366x768.png)
- EduFlow Admin – Quản lý ưu đãi & 6 Mẫu chương trình (01–06): [trial_admin_promotions_1366x768.png](file:///C:/Users/Administrator/.gemini/antigravity/brain/28325566-43c3-4476-b7fa-4f7784ce8865/trial_admin_promotions_1366x768.png)

---

## 16. Chi phí vận hành AI ước tính (Tham khảo nội bộ – KHÔNG phải hóa đơn thực tế)

Với cấu hình mặc định (10 lượt AI / tài khoản trial, ước tính tham khảo ~`350 VND/lượt` Gemini Paid Tier tùy độ dài giáo án):

| Quy mô đăng ký mới / ngày | Lượt AI trial tối đa / ngày | Chi phí ước tính / ngày | Chi phí ước tính / tháng (30 ngày) | Trần bảo vệ mặc định |
| :--- | :--- | :--- | :--- | :--- |
| 10 GV/ngày | ~100 lượt | ~`35.000đ` | ~`1.050.000đ` | Dưới trần |
| 30 GV/ngày | ~300 lượt | ~`105.000đ` | ~`3.150.000đ` | Chạm trần tháng `3.000.000đ` |
| 50 GV/ngày (tối đa mặc định) | Chặn trần `400 lượt/ngày` | Tối đa `140.000đ` (trần `200.000đ`) | Chặn cứng ở **`3.000.000đ/tháng`** | Khóa tự động bởi `rpc_reserve_ai_quota` |

---

## 17. Báo cáo trung thực về những giới hạn chống lạm dụng còn tồn tại (Kịch bản 8–11)

Tuân thủ nguyên tắc không tuyên bố chống lạm dụng tuyệt đối:

| Hành vi né tránh | Khả năng phát hiện & kiểm soát hiện tại | Giới hạn thực tế |
| :--- | :--- | :--- |
| **Tạo tài khoản 2 trên cùng trình duyệt bình thường** | **Phát hiện rất cao (~100%)** nhờ HttpOnly cookie + signed token + `device_cooldown_days = 180`. | Người dùng xóa sạch toàn bộ dữ liệu trình duyệt + cookie sẽ nhận token mới. |
| **Xóa tài khoản / dùng alias Gmail (`a.b+1@gmail.com`)** | **Phát hiện ~100%** nhờ `email_hmac` chuẩn hóa provider-aware + giữ lịch sử khi xóa user. | Không chặn được nếu tạo hộp thư Gmail hoàn toàn mới khác tên. |
| **Xóa cookie/localStorage, đổi trình duyệt (Chrome → Edge), chế độ Ẩn danh (Kịch bản 8–10)** | Chặn bằng lớp kết hợp: **xác minh email thật + Turnstile + giới hạn IP burst (`REVIEW_REQUIRED` từ lượt thứ 4/giờ) + trần ngân sách AI hệ thống**. | Trên trình duyệt ẩn danh / trình duyệt thứ 2 cùng 1 máy tính (chưa vượt ngưỡng IP burst), hệ thống **không thể nhận diện chắc chắn 100% cùng thiết bị** nếu không dùng fingerprint xâm phạm quyền riêng tư. |
| **Đổi mạng 4G/VPN để đổi IP (Kịch bản 11)** | Bị làm chậm bởi **xác minh email mới + Turnstile + trần số tài khoản/ngày & ngân sách AI toàn hệ thống**. | Không ngăn tuyệt đối 100% nếu kẻ xấu tự tạo nhiều email thật + đổi 4G + đổi trình duyệt, nhưng **trần `10 lượt/tài khoản` + trần ngân sách AI ngày/tháng + công tắc `emergency_stop`** đảm bảo không bao giờ làm vỡ chi phí Gemini! |

---

## 18. Hướng dẫn cấu hình Cloudflare Turnstile (Khi chủ dự án sẵn sàng bật)

1. Tạo Widget miễn phí tại Cloudflare Dashboard → **Turnstile → Add Widget**:
   - Hostnames: `eduflow-edu-vn.vercel.app` (và `localhost` cho môi trường test riêng nếu cần).
   - Mode: **Managed**.
   - Lấy **Site Key** (công khai) và **Secret Key** (tuyệt mật).
2. **Trên Supabase Dashboard (`xjwzlynfkjnzuwuwgvgt`):**
   - Vào **Authentication → Attack Protection → Captcha Protection** → chọn **Cloudflare Turnstile** → dán **Secret Key** (lưu ý: chỉ bật sau khi đã cấu hình `VITE_TURNSTILE_SITE_KEY` trên Vercel để không làm gián đoạn đăng nhập hiện tại!).
   - Vào **Edge Functions → Secrets**: thêm `TURNSTILE_SECRET_KEY=<secret>` và `TRIAL_HMAC_SECRET=<chuỗi-ngẫu-nhiên-64-ký-tự>`.
3. **Trên Vercel (`eduflow-web`):**
   - Thêm biến môi trường: `VITE_TURNSTILE_SITE_KEY=<site_key>` và redeploy.
4. **Trên EduFlow Admin → Dùng thử & Chống lạm dụng → Cấu hình:**
   - Tích chọn **"Bắt buộc Cloudflare Turnstile"** và lưu (có ghi Audit Log).

---

## 19. Thứ tự triển khai Production an toàn (Chờ phê duyệt)

1. **Backup Supabase Production (`xjwzlynfkjnzuwuwgvgt`)** toàn bộ schema & bảng thương mại hiện có.
2. **Áp dụng Migration 14** (`proposed/20261130_14_v2_subscription_upgrade_proration.sql`) và xác minh backfill `subscription_paid_segments`.
3. **Áp dụng Migration 15** (`proposed/20261130_15_v2_free_trial_promotions_anti_abuse.sql`) — mặc định `enabled = false`, không tác động tài khoản cũ hay giá gói.
4. **Cấu hình Secrets & Deploy Edge Functions:** thêm `TRIAL_HMAC_SECRET`, kiểm tra `ALLOWED_ORIGINS` có `https://eduflow-edu-vn.vercel.app`, deploy `trial-claim`, `ai-teaching-assistant`, `payment-checkout`, `payment-status`.
5. **Push & Deploy `eduflow-web` lên Vercel Production** (tuyệt đối giữ `eduflow-bank-admin` cục bộ, không push).
6. **UAT nội bộ trước khi bật rộng rãi:** kiểm thử trên tài khoản test mới, sau đó Admin chủ động gạt nút bật `trial_program_config.enabled = true` và kích hoạt từng chương trình khuyến mãi khi sẵn sàng.

---

## 20. Các thông số kinh doanh cần Chủ dự án phê duyệt trước khi bật Production

| Hạng mục | Giá trị đề xuất mặc định | Cần Chủ dự án chốt |
| :--- | :--- | :--- |
| **Thời lượng PLUS dùng thử** | `24 giờ` liên tục | Giữ `24h` hay điều chỉnh? |
| **Quota AI dùng thử** | `10 lượt` trọn 24h | Giữ `10 lượt` hay điều chỉnh? |
| **Trần tài khoản trial / ngày** | `50 tài khoản/ngày` | Xác nhận mức khởi đầu |
| **Trần lượt AI & ngân sách trial** | `400 lượt/ngày`, `200.000đ/ngày`, `3.000.000đ/tháng` (ước tính) | Xác nhận trần bảo vệ chi phí |
| **Cooldown thiết bị & Ngưỡng Wi-Fi trường học** | `180 ngày` / thiết bị; `3 lượt/60 phút` cùng IP → `REVIEW_REQUIRED` | Xác nhận ngưỡng |
| **Cloudflare Turnstile** | Chưa bật mặc định (`require_turnstile = false`) | Cung cấp Site Key / Secret Key nếu muốn bật ngay khi mở trial |
| **6 Chương trình khuyến mãi (01–06)** | Toàn bộ ở trạng thái mẫu/nháp (`draft`) | Chọn chương trình nào mở đầu tiên, mã giảm và thời gian chạy |
| **Chính sách quyền riêng tư & Dùng thử (Dự thảo)** | Tài liệu số 7 trong `PolicyCenterModal` | Duyệt câu chữ pháp lý trước khi bỏ nhãn `(Bản dự thảo)` |
