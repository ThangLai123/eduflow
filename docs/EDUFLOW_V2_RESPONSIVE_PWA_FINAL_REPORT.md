# BÁO CÁO NGHIỆM THU CUỐI CÙNG — EDUFLOW V2 RESPONSIVE ĐA THIẾT BỊ, MOBILE APP EXPERIENCE & PWA

- **Ngày thực hiện:** 29/11/2026
- **Phạm vi mã nguồn:**
  - Website giáo viên (`eduflow-web`): `D:\ToolNhapDiem\eduflow-web` (nhánh `feature/eduflow-v2-subscriptions`, local `http://localhost:5175`)
  - Ứng dụng quản trị (`eduflow-bank-admin`): `D:\ToolNhapDiem\eduflow-bank-admin` (local `http://localhost:5174`, **chỉ chạy cục bộ, không push GitHub, không deploy công khai, không cài PWA**)
- **Phạm vi bảo toàn tuyệt đối (KHÔNG thay đổi):** Database Supabase Production (`xjwzlynfkjnzuwuwgvgt`), Migration 13, RLS, Subscription/Entitlements, Pricing, Quotas, Promotions, Gemini Edge Function, payOS checkout/status/webhook logic và Unified Word/PDF Export Engine.

---

## 1. Tổng quan nâng cấp Responsive & Mobile App Experience

Toàn bộ giao diện EduFlow V2 đã được nâng cấp theo kiến trúc **Adaptive Multi-Device** dùng chung 1 codebase và 1 lớp nghiệp vụ duy nhất (tuyệt đối không dùng CSS `zoom` hoặc `transform: scale`):

- **Desktop (`>= 1280px`)**: Giữ nguyên phong cách Minimal Compact UI với Sidebar cố định (`228px`), Topbar gọn nhẹ, bảng dữ liệu đầy đủ và tối ưu bàn phím/chuột.
- **Laptop & Tablet ngang (`1024px–1279px`)**: Bổ sung chế độ **thu gọn/mở rộng Sidebar (`228px` ↔ `68px` icon rail)** giúp mở rộng tối đa không gian soạn giảng và nhập điểm.
- **Tablet dọc (`768px–1023px`)**: Sidebar dạng Drawer trượt, Topbar gọn, lưới 2–3 cột và thanh chọn tiết cuộn ngang.
- **Mobile (`< 768px`)**: Chuyển hoàn toàn sang **Mobile App Shell thực thụ** gồm `MobileHeader`, `MobileBottomNavigation` (5 tab chính), `MobileBottomSheet`, lưới 3×3 công cụ trên Trang chủ, danh sách học sinh nhập điểm chạm tay, danh sách tài liệu kèm menu 3 chấm và trang Cá nhân kiểu ứng dụng di động.

---

## 2. Kiến trúc đa thiết bị

| Dải màn hình | Bố cục điều hướng | Đặc điểm chính |
|---|---|---|
| Desktop (`>= 1280px`) | `AppSidebar` cố định + `AppTopbar` | Tối ưu bàn phím/chuột, bảng đầy đủ, có thể thu gọn sidebar |
| Laptop / Tablet ngang (`1024px–1279px`) | `AppSidebar` có nút thu gọn (`PanelLeftClose` / `PanelLeftOpen`) + `AppTopbar` | Tối ưu diện tích làm việc, không chồng chéo toolbar |
| Tablet dọc (`768px–1023px`) | `AppSidebar` Drawer + `AppTopbar` | Hỗ trợ xoay dọc/ngang, form thân thiện cảm ứng |
| Mobile (`< 768px`) | `MobileHeader` + `MobileBottomNavigation` + `MobileBottomSheet` | 1 vùng cuộn chính, `100dvh`, safe-area `env(safe-area-inset-*)`, `0px` tràn ngang |

---

## 3. Cấu trúc Mobile App Shell

- **`src/hooks/useMobileViewport.ts`**: Theo dõi breakpoint (`isMobile`, `isTablet`, `isDesktop`), xoay màn hình (`isLandscape`), chế độ cài đặt độc lập (`display-mode: standalone` / `navigator.standalone`) và trạng thái mở bàn phím ảo qua `window.visualViewport` (`isVirtualKeyboardOpen`).
- **`src/components/layout/mobile/MobileHeader.tsx`**: Thanh tiêu đề di động (`52px + env(safe-area-inset-top)`), hiển thị icon EduFlow hoặc nút Quay lại trên màn hình phụ, tên trang ngắn gọn, huy hiệu gói gọn, chuông thông báo và avatar tài khoản (loại bỏ breadcrumb và ô tìm kiếm rườm rà).
- **`src/components/layout/mobile/MobileBottomNavigation.tsx`**: Thanh điều hướng đáy cố định với **đúng 5 tab chuẩn**:
  1. `Trang chủ`
  2. `Nhập điểm`
  3. `Giảng dạy` (mở Bottom Sheet chọn nhanh: Giáo án AI & Kế hoạch tuần, Trợ lý thuyết giảng AI, Hỏi đáp nhanh trên lớp, Tạo bài kiểm tra Hybrid)
  4. `Tài liệu` (mở Bottom Sheet truy cập nhanh: Kho giáo án, Kho thuyết giảng, Kho hỏi đáp nhanh, Kho đề đã lưu, Kho đề mẫu)
  5. `Cá nhân` (mở màn hình Tài khoản & Cài đặt dạng danh sách ứng dụng)
  - Tự động ẩn khi giáo viên vào **Chế độ trình chiếu / Thuyết giảng toàn màn hình** (`isFullscreenPresenter`) hoặc khi **bàn phím ảo di động đang mở** (`isVirtualKeyboardOpen`).
  - Bảo toàn trạng thái/bản nháp khi chuyển tab nhờ giữ nguyên cơ chế `mountedGroups` của `App.tsx`.
- **`src/components/layout/mobile/MobileBottomSheet.tsx`**: Bottom sheet chuẩn cảm ứng có thanh kéo, nút đóng `>= 44px`, phím `Escape`, hỗ trợ `max-h-[82dvh]` và `env(safe-area-inset-bottom)`.

---

## 4. Các màn hình giáo viên đã tối ưu cho Mobile

1. **Trang chủ di động (`OverviewDashboard.tsx`)**:
   - Thẻ chào mừng gọn + 3 chỉ số mini (Lớp học / Học sinh / Đề đã lưu).
   - **Lưới 3×3 biểu tượng + tên ngắn** (Nhập điểm, Quản lý lớp, Phân tích, Giáo án AI, Kế hoạch tuần, Thuyết giảng, Hỏi đáp nhanh, Tạo đề, Kho tài liệu) — không hiển thị đoạn văn mô tả dài hay banner quảng cáo lớn.
   - Tối ưu hiển thị rõ đủ chữ trên cả màn hình nhỏ `320px` (`line-clamp-2`).
2. **Nhập điểm nhanh di động (`GradingView.tsx`, `ImageGradingPanel.tsx`)**:
   - Mobile hiển thị **danh sách hàng học sinh nhỏ gọn** (`md:hidden`) với ô tìm nhanh học sinh, nút nhập điểm lớn chạm tay (`min-h-[44px]`, `inputMode="decimal"` bật bàn phím số) thay vì ép bảng desktop vào màn hình `360px`.
   - OCR bổ sung nút **Chụp ảnh trực tiếp (`capture="environment"`)** song song với **Chọn từ thư viện** trên di động.
   - **Khắc phục lỗ hổng sản xuất quan trọng trong `vercel.json`**: Đổi `Permissions-Policy` từ `camera=(), microphone=(), geolocation=()` sang `camera=(self), microphone=(self), geolocation=()` để camera OCR và micro nhập điểm giọng nói hoạt động được trên Vercel Production.
3. **Kế hoạch dạy học theo tuần (`WeeklyLessonPlanEditor.tsx`)**:
   - Thêm dải tab chọn tiết cuộn ngang (`lg:hidden`) gồm `Tổng quan tuần`, `Tiết 1..N` và `+ Thêm tiết` cho điện thoại và máy tính bảng.
4. **Kho tài liệu (`LessonMaterialLibraryView.tsx`)**:
   - Mobile hiển thị dạng danh sách quản lý tệp gọn (`md:hidden`) kèm nút 3 chấm mở `MobileBottomSheet` chứa đầy đủ thao tác (Mở chỉnh sửa, Xem trước, Word, PDF, Sao chép, Thuyết giảng, Hỏi đáp nhanh, Xóa).
5. **Thuyết giảng AI & Hỏi đáp nhanh (`LectureAssistantView.tsx`, `QuickQuestionsView.tsx`)**:
   - Kết nối callback `onPresenterModeChange` để tự động ẩn `MobileHeader` & `MobileBottomNavigation` khi trình chiếu trên lớp, không gọi lại AI khi xoay màn hình.
6. **Thanh toán payOS trên 1 điện thoại (`PayosQrCheckoutPanel.tsx`)**:
   - Nút **Mở trang thanh toán payOS** lớn (`min-h-[48px]`), hướng dẫn rõ quy trình dùng trên **1 điện thoại duy nhất**, và nút **Chép nhanh toàn bộ STK, Số tiền & Nội dung** 1 chạm.
7. **Tài khoản & Cài đặt di động (`SettingsView.tsx`)**:
   - Giao diện dạng danh sách ứng dụng nhóm mục: Hồ sơ & Đổi mật khẩu, Gói của tôi & Hạn mức AI, Bảng giá, Cấp học & Quy chuẩn điểm, **Cài đặt ứng dụng EduFlow (PWA)** (tự ẩn khi đã chạy `standalone`), Hỗ trợ & Góp ý, Đăng xuất.

---

## 5. Cấu hình PWA và Service Worker an toàn

- **Web App Manifest (`public/manifest.webmanifest`)**:
  - `name`: `"EduFlow"`, `short_name`: `"EduFlow"`, `display`: `"standalone"`, `start_url`: `"/"`, `scope`: `"/"`, `theme_color`: `"#173B83"`, `background_color`: `"#F7F9FD"`.
  - Đầy đủ bộ icon trên đĩa: `android-chrome-192x192.png` (192×192), `android-chrome-512x512.png` (512×512), `maskable-icon-512x512.png` (512×512 tạo mới có vùng an toàn cho Android adaptive icon) và `apple-touch-icon.png` (180×180).
- **Meta Tags (`index.html`)**: Khai báo `manifest`, `apple-touch-icon`, `viewport-fit=cover`, `maximum-scale=5.0` (không khóa zoom), `apple-mobile-web-app-capable`, `apple-mobile-web-app-title`.
- **Service Worker tĩnh an toàn (`public/sw.js`)**:
  - **Chỉ cache allowlist tài nguyên tĩnh cùng origin**: `/assets/*`, `/fonts/*`, `/branding/*`, icons và `manifest.webmanifest`.
  - **Tuyệt đối NETWORK-ONLY (KHÔNG BAO GIỜ cache)**: mọi request không phải `GET`, mọi request cross-origin, mọi request có header `Authorization`, mọi navigation HTML (`request.mode === 'navigate'`), và toàn bộ đường dẫn `/rest/v1`, `/auth/v1`, `/functions/v1`, `/storage/v1`, `/realtime/v1`, `/api/`.
  - Không bao giờ cache dữ liệu học sinh, điểm số, giáo án, gói dịch vụ, hạn mức AI, đơn thanh toán hay phản hồi Gemini.
  - **Cập nhật an toàn**: Không tự động `skipWaiting()` trong `install` gây tải lại đột ngột khi giáo viên đang soạn bài; chỉ áp dụng khi giáo viên chủ động bấm **"Cập nhật"** trên banner (`SKIP_WAITING`).
  - **Dọn cache khi đăng xuất**: `AuthContext.signOut()` gọi `clearPwaCachesOnSignOut()` gửi thông điệp `CLEAR_USER_CACHES` và xóa mọi runtime cache không thuộc static prefix.
- **Trải nghiệm cài đặt & ngoại tuyến (`src/utils/pwaManager.ts`, `PwaStatusBanners.tsx`, `PwaInstallGuideModal.tsx`)**:
  - Hỗ trợ `beforeinstallprompt` (Android/Chrome/Edge) kèm hướng dẫn thủ công và hướng dẫn từng bước cho iPhone/iPad Safari; không spam popup; tự ẩn mục cài đặt khi đang ở chế độ `standalone`.
  - Banner ngoại tuyến trung thực khi `navigator.onLine === false`, không giả vờ lưu máy chủ thành công.
- **Vercel Headers (`vercel.json`)**: `/sw.js` đặt `Cache-Control: no-cache, no-store, must-revalidate`; `/manifest.webmanifest` đặt `Content-Type: application/manifest+json; charset=utf-8`.

---

## 6. Rà soát & tối ưu EduFlow Admin đa thiết bị

Giữ nguyên định hướng **desktop-first**, **không cài PWA**, **không push GitHub / không deploy công khai**:
- Cập nhật `index.html` (`viewport-fit=cover, maximum-scale=5.0`), `src/index.css` (`100dvh`, `-webkit-overflow-scrolling: touch`, `16px` input font-size `< 768px` tránh iOS auto-zoom), `src/App.tsx` (`h-[100dvh]`, safe-area bottom), `AdminSidebar.tsx` (`h-[100dvh]`) và `AdminTopbar.tsx` (nút menu `min-h-[44px] min-w-[44px]`).

---

## 7. Danh sách tệp tạo mới / cập nhật

### `eduflow-web` — Tạo mới
- `public/manifest.webmanifest`
- `public/maskable-icon-512x512.png`
- `public/sw.js`
- `src/hooks/useMobileViewport.ts`
- `src/utils/pwaManager.ts`
- `src/components/layout/mobile/MobileHeader.tsx`
- `src/components/layout/mobile/MobileBottomNavigation.tsx`
- `src/components/layout/mobile/MobileBottomSheet.tsx`
- `src/components/pwa/PwaStatusBanners.tsx`
- `src/components/pwa/PwaInstallGuideModal.tsx`
- `src/utils/__tests__/responsiveAndPwa.test.ts`
- `docs/EDUFLOW_V2_RESPONSIVE_PWA_FINAL_REPORT.md`

### `eduflow-web` — Cập nhật
- `index.html`, `vercel.json`, `src/main.tsx`, `src/index.css`, `src/App.tsx`, `src/context/AuthContext.tsx`
- `src/components/layout/AppSidebar.tsx`, `src/components/layout/AppTopbar.tsx`
- `src/components/OverviewDashboard.tsx`, `src/components/GradingView.tsx`, `src/components/ImageGradingPanel.tsx`
- `src/components/lesson-plan/WeeklyLessonPlanEditor.tsx`, `src/components/lesson-plan/LessonMaterialLibraryView.tsx`
- `src/components/lecture/LectureAssistantView.tsx`, `src/components/quick-questions/QuickQuestionsView.tsx`
- `src/components/subscription/PayosQrCheckoutPanel.tsx`, `src/components/scaffolds/SettingsView.tsx`
- `src/utils/__tests__/phase06d1ReleaseReadiness.test.ts`

### `eduflow-bank-admin` — Cập nhật (cục bộ)
- `index.html`, `src/index.css`, `src/App.tsx`, `src/components/layout/AdminSidebar.tsx`, `src/components/layout/AdminTopbar.tsx`

---

## 8. Kết quả kiểm thử trên 12 viewport (Chrome Headless CDP — Mô phỏng)

> **Lưu ý minh bạch:** Bảng dưới đây là kết quả đo tự động trên **Google Chrome Headless (CDP Emulation)** tại local `http://localhost:5175` và `http://localhost:5174`. Đây là kết quả **mô phỏng viewport**, **không thay thế** kiểm thử trên thiết bị vật lý thật (iPhone Safari, iPadOS, Android Chrome).

| Viewport | Phân loại | Web Public Overflow | Web Authenticated Overflow | Bottom Nav (Auth) | Admin Overflow |
|---|---|---:|---:|---|---:|
| `320x568` | iPhone SE nhỏ | 0px (PASS) | 0px (PASS) | Hiển thị (PASS) | 0px (PASS) |
| `360x740` | Android phổ biến | 0px (PASS) | 0px (PASS) | Hiển thị (PASS) | 0px (PASS) |
| `375x667` | iPhone 8/SE | 0px (PASS) | 0px (PASS) | Hiển thị (PASS) | 0px (PASS) |
| `390x844` | iPhone 14 | 0px (PASS) | 0px (PASS) | Hiển thị (PASS) | 0px (PASS) |
| `430x932` | iPhone Pro Max | 0px (PASS) | 0px (PASS) | Hiển thị (PASS) | 0px (PASS) |
| `667x375` | Điện thoại xoay ngang | 0px (PASS) | 0px (PASS) | Hiển thị (PASS) | 0px (PASS) |
| `768x1024` | iPad dọc | 0px (PASS) | 0px (PASS) | Ẩn (PASS) | 0px (PASS) |
| `820x1180` | iPad Air dọc | 0px (PASS) | 0px (PASS) | Ẩn (PASS) | 0px (PASS) |
| `1024x768` | iPad ngang / Laptop nhỏ | 0px (PASS) | 0px (PASS) | Ẩn (PASS) | 0px (PASS) |
| `1366x768` | Laptop phổ biến | 0px (PASS) | 0px (PASS) | Ẩn (PASS) | 0px (PASS) |
| `1920x1080` | Desktop Full HD | 0px (PASS) | 0px (PASS) | Ẩn (PASS) | 0px (PASS) |
| `2560x1440` | Màn hình 2K | 0px (PASS) | 0px (PASS) | Ẩn (PASS) | 0px (PASS) |

- **Lỗi Console / Page Exception (cả 36 lượt đo):** `0` console error, `0` uncaught exception.
- **Kiểm tra Endpoint PWA trên `http://localhost:5175`:**
  - `/manifest.webmanifest`: HTTP `200`, `name = "EduFlow"`, `display = "standalone"`.
  - `/sw.js`: HTTP `200`, xác nhận đầy đủ cơ chế chặn `/rest/v1` và `isCacheableStaticRequest`.
  - Icons (`192x192`, `512x512`, `maskable 512x512`): đều trả HTTP `200`.

---

## 9. Kết quả kiểm thử tự động, bảo mật & so sánh dung lượng bundle

| Hạng mục | Kết quả | Chi tiết |
|---|---|---|
| EduFlow Web Vitest | **PASS** | **55/55 tệp, 532/532 test PASS** (gồm 6 test mới trong `responsiveAndPwa.test.ts` và toàn bộ bộ test hồi quy) |
| EduFlow Admin Vitest | **PASS** | **18/18 tệp, 173/173 test PASS** |
| Deno Edge Functions (`check` + `test`) | **PASS** | 4/4 Edge Functions type-check PASS, 3/3 payOS unit test PASS |
| Web Production Build (`tsc -b && vite build`) | **PASS** | `3.40s` |
| Admin Production Build (`tsc -b && vite build`) | **PASS** | `2.16s`, `669.92 kB` (`173.98 kB gzip`) |

### So sánh dung lượng Entry Bundle của `eduflow-web`

| Mốc | Entry JS (`index-*.js`) | Gzip | Nhận xét |
|---|---:|---:|---|
| Trước Phase 06B (chưa lazy-load) | `1,197.00 kB` | ~`340 kB` | Chưa tách các chunk nặng |
| Trước Phase Responsive & PWA | `191.29 kB` | `47.22 kB` | Baseline Phase 06D |
| Sau Phase Responsive & PWA | **`216.88 kB`** | **`53.06 kB`** | Chỉ tăng `+5.84 kB gzip` cho toàn bộ Mobile App Shell + PWA Manager; vẫn **giảm -82%** so với trước Phase 06B và toàn bộ chunk Word/PDF/Excel/Charts/OCR vẫn lazy-load tách biệt |

---

## 10. Bằng chứng ảnh chụp màn hình đa thiết bị (Chrome Headless CDP)

Các ảnh chụp thực tế được lưu tại thư mục artifact của phiên làm việc:
- Mobile App Home `390x844`: `pwa_auth_home_390x844.png`
- Mobile App Home màn hình nhỏ `320x568`: `pwa_auth_home_320x568.png`
- Mobile Nhập điểm nhanh `390x844`: `pwa_auth_mobile_grading_390x844.png`
- Mobile Bottom Sheet Giảng dạy `390x844`: `pwa_auth_mobile_teaching_sheet_390x844.png`
- Mobile Cá nhân & Cài đặt PWA `390x844`: `pwa_auth_mobile_account_390x844.png`
- Tablet dọc `768x1024`: `pwa_auth_home_768x1024.png`
- Tablet ngang / Laptop nhỏ `1024x768`: `pwa_auth_home_1024x768.png`
- Desktop `1366x768`: `pwa_auth_home_1366x768.png`
- EduFlow Admin Mobile `390x844`: `pwa_admin_390x844.png`

---

## 11. Hạng mục cần kiểm thử bổ sung trên thiết bị vật lý thật (TRƯỚC khi công bố rộng rãi)

Do môi trường hiện tại chạy kiểm thử trên Windows + Headless Chrome, các hạng mục phần cứng/hệ điều hành sau **cần chủ dự án kiểm tra trực tiếp trên thiết bị thật sau khi deploy HTTPS lên Vercel**:

1. **iPhone (Safari thật)**:
   - Thao tác `Chia sẻ → Thêm vào Màn hình chính`, mở icon EduFlow ở chế độ `standalone`, kiểm tra vùng tai thỏ / Dynamic Island / thanh Home Indicator.
   - Kiểm tra bàn phím iOS không tự phóng to ô nhập liệu và tự ẩn Bottom Navigation khi nhập điểm.
   - Kiểm tra tải file Word/PDF và trải nghiệm thanh toán payOS trên 1 điện thoại (mở trang payOS → lưu ảnh QR / sao chép STK sang app ngân hàng → quay lại EduFlow kiểm tra trạng thái).
2. **Android (Chrome thật)**:
   - Kiểm tra hộp thoại cài đặt PWA (`beforeinstallprompt`), icon `maskable-icon-512x512.png` không bị cắt viền.
   - Kiểm tra cấp quyền Camera thật (`capture="environment"`) cho OCR và Micro thật cho Nhập điểm giọng nói (sau khi `vercel.json` mới có hiệu lực trên Production).
3. **iPad (Safari / iPadOS)**:
   - Kiểm tra xoay dọc/ngang ở Chế độ trình chiếu Thuyết giảng và Hỏi đáp nhanh, đảm bảo không mất vị trí slide và không gọi lại AI.

---

## 12. Checklist nghiệm thu phát hành

- [x] Kiến trúc đa thiết bị hoàn chỉnh (Desktop / Laptop / Tablet / Mobile App Shell) không dùng `zoom` hack.
- [x] Mobile Bottom Navigation đúng 5 tab, bảo toàn bản nháp, tự ẩn khi trình chiếu hoặc mở bàn phím.
- [x] Trang chủ di động 3×3 gọn gàng, Nhập điểm di động thân thiện cảm ứng, Camera OCR `capture="environment"`, Thanh toán payOS hỗ trợ 1 điện thoại.
- [x] PWA Manifest + Icons (`192/512/maskable`) + Static-Only Service Worker an toàn (không cache API/Auth/JWT/dữ liệu người dùng) + dọn cache khi đăng xuất + cập nhật an toàn.
- [x] `vercel.json` đã mở `Permissions-Policy: camera=(self), microphone=(self), geolocation=()` và cấu hình header không cache `/sw.js`.
- [x] EduFlow Admin gọn gàng trên laptop/tablet/mobile, giữ cục bộ, không PWA, không push GitHub.
- [x] `55/55` file (`532/532` test) Web PASS, `18/18` file (`173/173` test) Admin PASS, Deno PASS, 12/12 viewport `0px` overflow, `0` console/page error.
- [ ] Chủ dự án thực hiện `git push` nhánh `feature/eduflow-v2-subscriptions` (chỉ `eduflow-web`) lên GitHub, merge/deploy Vercel và nghiệm thu nhanh trên iPhone Safari + Android Chrome thật theo Mục 11.
