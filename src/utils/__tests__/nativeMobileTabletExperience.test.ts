import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  getAllowPinchZoomPreference,
  setAllowPinchZoomPreference,
} from '../mobileAccessibility';

const ROOT = process.cwd();

describe('EduFlow – Native Mobile, Tablet & PWA Standalone Experience', () => {
  it('configures exact accessible viewport & PWA meta tags in index.html', () => {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    expect(html).toContain(
      'content="width=device-width, initial-scale=1, viewport-fit=cover"'
    );
    expect(html).toContain('name="theme-color" content="#173B83"');
    expect(html).toContain('name="apple-mobile-web-app-capable" content="yes"');
    expect(html).toContain('name="apple-mobile-web-app-title" content="EduFlow"');
    expect(html).toContain('rel="manifest" href="/manifest.webmanifest"');
  });

  it('keeps manifest.webmanifest compliant with Standalone PWA branding', () => {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'public/manifest.webmanifest'), 'utf8')
    );
    expect(manifest.name).toBe('EduFlow');
    expect(manifest.short_name).toBe('EduFlow');
    expect(manifest.display).toBe('standalone');
    expect(manifest.start_url).toBe('/');
    expect(manifest.scope).toBe('/');
    expect(manifest.theme_color).toBe('#173B83');
    expect(manifest.orientation).toBe('any');
    expect(manifest.icons.some((i: any) => i.purpose === 'maskable')).toBe(true);
  });

  it('enforces granular touch-action, overscroll lock, 16px iOS/iPadOS inputs, and reduced-motion in index.css', () => {
    const css = fs.readFileSync(path.join(ROOT, 'src/index.css'), 'utf8');
    expect(css).toContain('overscroll-behavior: none');
    expect(css).toContain('overflow-x: clip');
    expect(css).toContain('touch-action: manipulation');
    expect(css).toContain('touch-action: pan-y');
    expect(css).toContain('touch-action: pan-x pan-y');
    expect(css).not.toContain('touch-action: none');
    expect(css).toContain('font-size: 16px !important');
    expect(css).toContain('--ef-vvh');
    expect(css).toContain('prefers-reduced-motion: reduce');
  });

  it('persists accessibility pinch-zoom preference safely', () => {
    const store = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => {
        store.set(k, String(v));
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    };
    vi.stubGlobal('window', { localStorage: mockStorage });
    vi.stubGlobal('localStorage', mockStorage);
    try {
      setAllowPinchZoomPreference(false);
      expect(getAllowPinchZoomPreference()).toBe(false);
      setAllowPinchZoomPreference(true);
      expect(getAllowPinchZoomPreference()).toBe(true);
      setAllowPinchZoomPreference(false);
      expect(getAllowPinchZoomPreference()).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('provides Tablet Navigation Rail in AppSidebar and Back history stack in App.tsx', () => {
    const sidebar = fs.readFileSync(
      path.join(ROOT, 'src/components/layout/AppSidebar.tsx'),
      'utf8'
    );
    expect(sidebar).toContain('md:static md:translate-x-0 md:w-[68px]');
    expect(sidebar).toContain('lg:w-[228px]');

    const app = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');
    expect(app).toContain('ef-app-shell');
    expect(app).toContain('ef-scroll-y');
    expect(app).toContain("window.addEventListener('popstate'");
    expect(app).toContain('handleGoBackMobile');
  });
});
