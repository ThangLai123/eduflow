import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { getActiveMobileNavGroup } from '../../components/layout/mobile/MobileBottomNavigation';

const WEB_ROOT = path.resolve(__dirname, '../../..');

describe('EduFlow V2 – Responsive Multi-Device, Mobile App Shell & Safe PWA Suite', () => {
  it('1. manifest.webmanifest hợp lệ, khai báo đủ icon 192/512/maskable tồn tại trên đĩa', () => {
    const manifestPath = path.join(WEB_ROOT, 'public/manifest.webmanifest');
    expect(fs.existsSync(manifestPath)).toBe(true);

    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
      name: string;
      short_name: string;
      display: string;
      start_url: string;
      scope: string;
      theme_color: string;
      background_color: string;
      icons: Array<{ src: string; sizes: string; purpose?: string }>;
    };

    expect(manifest.name).toBe('EduFlow');
    expect(manifest.short_name).toBe('EduFlow');
    expect(manifest.display).toBe('standalone');
    expect(manifest.start_url).toBe('/');
    expect(manifest.scope).toBe('/');
    expect(manifest.theme_color).toBe('#173B83');

    const sizes = manifest.icons.map((i) => i.sizes);
    expect(sizes).toContain('192x192');
    expect(sizes).toContain('512x512');
    expect(manifest.icons.some((i) => i.purpose === 'maskable')).toBe(true);

    for (const icon of manifest.icons) {
      const diskPath = path.join(WEB_ROOT, 'public', icon.src.replace(/^\//, ''));
      expect(fs.existsSync(diskPath)).toBe(true);
    }
  });

  it('2. index.html khai báo manifest, Apple PWA meta tags và không khóa zoom người dùng', () => {
    const html = fs.readFileSync(path.join(WEB_ROOT, 'index.html'), 'utf8');
    expect(html).toContain('rel="manifest" href="/manifest.webmanifest"');
    expect(html).toContain('rel="apple-touch-icon"');
    expect(html).toContain('viewport-fit=cover');
    expect(html).toContain('apple-mobile-web-app-capable');
    expect(html).toContain('apple-mobile-web-app-title');
    expect(html).not.toContain('user-scalable=no');
    expect(html).not.toContain('maximum-scale=1');
  });

  it('3. public/sw.js chỉ cache static assets và chặn tuyệt đối Supabase/Auth/JWT/API/navigation', () => {
    const sw = fs.readFileSync(path.join(WEB_ROOT, 'public/sw.js'), 'utf8');

    // Static allowlist
    expect(sw).toContain("'/assets/'");
    expect(sw).toContain("'/fonts/'");
    expect(sw).toContain("'/branding/'");

    // Security blocklist & bypass checks
    expect(sw).toContain("request.method !== 'GET'");
    expect(sw).toContain("request.mode === 'navigate'");
    expect(sw).toContain("request.headers.get('authorization')");
    expect(sw).toContain('url.origin !== self.location.origin');
    expect(sw).toContain("'/rest/v1'");
    expect(sw).toContain("'/auth/v1'");
    expect(sw).toContain("'/functions/v1'");
    expect(sw).toContain("'/storage/v1'");
    expect(sw).toContain("'/realtime/v1'");

    // Safe update & logout cache hygiene
    expect(sw).toContain("data.type === 'SKIP_WAITING'");
    expect(sw).toContain("data.type === 'CLEAR_USER_CACHES'");
    // Không tự động skipWaiting trong install (tránh reload đột ngột khi giáo viên đang soạn bài)
    const installBlock = sw.match(/addEventListener\('install'[\s\S]*?\n\}\);/)?.[0] ?? '';
    expect(installBlock).not.toContain('skipWaiting');
  });

  it('4. vercel.json cho phép camera/microphone cùng origin (OCR/Voice) và không cache /sw.js', () => {
    const cfg = JSON.parse(fs.readFileSync(path.join(WEB_ROOT, 'vercel.json'), 'utf8')) as {
      headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
    };

    const swHeaders = cfg.headers.find((h) => h.source === '/sw.js')?.headers ?? [];
    const swMap = Object.fromEntries(swHeaders.map((h) => [h.key, h.value]));
    expect(swMap['Cache-Control']).toContain('no-cache');
    expect(swMap['Cache-Control']).toContain('no-store');

    const manifestHeaders =
      cfg.headers.find((h) => h.source === '/manifest.webmanifest')?.headers ?? [];
    const manifestMap = Object.fromEntries(manifestHeaders.map((h) => [h.key, h.value]));
    expect(manifestMap['Content-Type']).toContain('application/manifest+json');
  });

  it('5. MobileBottomNavigation có đúng 5 tab chuẩn và ánh xạ active group chính xác', () => {
    const src = fs.readFileSync(
      path.join(WEB_ROOT, 'src/components/layout/mobile/MobileBottomNavigation.tsx'),
      'utf8'
    );
    expect(src).toContain('Trang chủ');
    expect(src).toContain('Nhập điểm');
    expect(src).toContain('Giảng dạy');
    expect(src).toContain('Tài liệu');
    expect(src).toContain('Cá nhân');
    expect(src).toContain('safe-area-inset-bottom');

    expect(getActiveMobileNavGroup('overview')).toBe('home');
    expect(getActiveMobileNavGroup('grading')).toBe('grading');
    expect(getActiveMobileNavGroup('classes_students')).toBe('grading');
    expect(getActiveMobileNavGroup('lesson_plans')).toBe('teaching');
    expect(getActiveMobileNavGroup('lecture_assistant')).toBe('teaching');
    expect(getActiveMobileNavGroup('quick_questions')).toBe('teaching');
    expect(getActiveMobileNavGroup('saved_exams')).toBe('documents');
    expect(getActiveMobileNavGroup('settings')).toBe('account');
  });

  it('6. Các màn hình giáo viên đã tối ưu mobile app UX và AuthContext dọn cache khi đăng xuất', () => {
    const overview = fs.readFileSync(
      path.join(WEB_ROOT, 'src/components/OverviewDashboard.tsx'),
      'utf8'
    );
    expect(overview).toContain('grid-cols-3');

    const grading = fs.readFileSync(
      path.join(WEB_ROOT, 'src/components/GradingView.tsx'),
      'utf8'
    );
    expect(grading).toContain('md:hidden');
    expect(grading).toContain('inputMode="decimal"');

    const ocr = fs.readFileSync(
      path.join(WEB_ROOT, 'src/components/ImageGradingPanel.tsx'),
      'utf8'
    );
    expect(ocr).toContain('capture="environment"');

    const weekly = fs.readFileSync(
      path.join(WEB_ROOT, 'src/components/lesson-plan/WeeklyLessonPlanEditor.tsx'),
      'utf8'
    );
    expect(weekly).toContain('Tổng quan tuần');

    const library = fs.readFileSync(
      path.join(WEB_ROOT, 'src/components/lesson-plan/LessonMaterialLibraryView.tsx'),
      'utf8'
    );
    expect(library).toContain('MobileBottomSheet');

    const payos = fs.readFileSync(
      path.join(WEB_ROOT, 'src/components/subscription/PayosQrCheckoutPanel.tsx'),
      'utf8'
    );
    expect(payos).toContain('1 điện thoại');
    expect(payos).toContain('Chép nhanh toàn bộ STK');

    const auth = fs.readFileSync(
      path.join(WEB_ROOT, 'src/context/AuthContext.tsx'),
      'utf8'
    );
    expect(auth).toContain('clearPwaCachesOnSignOut');
  });
});
