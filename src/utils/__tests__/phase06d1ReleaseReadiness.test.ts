import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const WEB_ROOT = path.resolve(__dirname, '../../..');

describe('Phase 06D.1 – Release Readiness, Vercel Config & Secret Hygiene', () => {
  it('cấu hình vercel.json hợp lệ với SPA rewrite, security headers và cache tĩnh', () => {
    const raw = fs.readFileSync(path.join(WEB_ROOT, 'vercel.json'), 'utf8');
    const cfg = JSON.parse(raw) as {
      framework?: string;
      buildCommand?: string;
      outputDirectory?: string;
      rewrites?: Array<{ source: string; destination: string }>;
      headers?: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
    };

    expect(cfg.framework).toBe('vite');
    expect(cfg.buildCommand).toBe('npm run build');
    expect(cfg.outputDirectory).toBe('dist');
    expect(cfg.rewrites?.some((r) => r.destination === '/index.html')).toBe(true);

    const globalHeaders = cfg.headers?.find((h) => h.source === '/(.*)')?.headers ?? [];
    const headerMap = Object.fromEntries(globalHeaders.map((h) => [h.key, h.value]));
    expect(headerMap['X-Content-Type-Options']).toBe('nosniff');
    expect(headerMap['X-Frame-Options']).toBe('DENY');
    expect(headerMap['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
    expect(headerMap['Permissions-Policy']).toContain('camera=(self)');
    expect(headerMap['Permissions-Policy']).toContain('microphone=(self)');
    expect(headerMap['Permissions-Policy']).toContain('geolocation=()');
  });

  it('.gitignore chặn .env, .env.local, supabase/.temp và các file backup dump', () => {
    const gitignore = fs.readFileSync(path.join(WEB_ROOT, '.gitignore'), 'utf8');
    expect(gitignore).toContain('.env');
    expect(gitignore).toContain('.env.local');
    expect(gitignore).toContain('supabase/.temp/');
    expect(gitignore).toContain('*.dump');
    expect(gitignore).toContain('backups/');
  });

  it('.env.example chỉ chứa biến VITE_SUPABASE_* mẫu và không chứa khóa bí mật thật', () => {
    const envExample = fs.readFileSync(path.join(WEB_ROOT, '.env.example'), 'utf8');
    expect(envExample).toContain('VITE_SUPABASE_URL=');
    expect(envExample).toContain('VITE_SUPABASE_ANON_KEY=');
    expect(envExample).not.toMatch(/AIzaSy[0-9A-Za-z_-]{20,}/);
    expect(envExample).not.toMatch(/PAYOS_API_KEY=/);
    expect(envExample).not.toMatch(/SUPABASE_SERVICE_ROLE_KEY=/);
  });

  it('bộ font tiếng Việt đi kèm đầy đủ tệp giấy phép OFL.txt', () => {
    const oflPath = path.join(WEB_ROOT, 'public/fonts/noto-serif/OFL.txt');
    expect(fs.existsSync(oflPath)).toBe(true);
    const ofl = fs.readFileSync(oflPath, 'utf8');
    expect(ofl).toContain('SIL OPEN FONT LICENSE');
  });

  it('payment-checkout và CORS allowlist khóa chống open redirect và không dùng wildcard *', () => {
    const corsSrc = fs.readFileSync(
      path.join(WEB_ROOT, 'supabase/functions/_shared/payment/cors.ts'),
      'utf8'
    );
    const checkoutSrc = fs.readFileSync(
      path.join(WEB_ROOT, 'supabase/functions/payment-checkout/index.ts'),
      'utf8'
    );

    expect(corsSrc).toContain('https://eduflow-sepia-two.vercel.app');
    expect(corsSrc).not.toContain("'Access-Control-Allow-Origin': '*'");
    expect(checkoutSrc).toContain('allowedOrigins.includes(requestOrigin)');
    expect(checkoutSrc).not.toMatch(/body\.returnUrl|body\.cancelUrl/);
  });
});
