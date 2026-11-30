// ==============================================================================
// EDUFLOW V2 – SHARED TRIAL & ANTI-ABUSE SECURITY UTILITIES (SERVER ONLY)
// FILE: supabase/functions/_shared/trial/antiAbuse.ts
// ==============================================================================
// - Provider-aware email normalization (KHÔNG gộp dấu chấm/alias giống nhau cho mọi tên miền)
// - Server-signed HMAC-SHA256 Device Token (`eduflow_dt_v1.<id>.<iat>.<sig>`)
// - Trusted Server IP extraction (KHÔNG tin header X-Forwarded-For dễ bị giả mạo đơn lẻ)
// - Privacy-preserving HMAC hashing & display masking (KHÔNG lưu raw token/IP lâu dài)
// - Official Cloudflare Turnstile server verification
// ==============================================================================

const encoder = new TextEncoder();

export const DEVICE_TOKEN_COOKIE_NAME = 'eduflow_dt';
export const DEVICE_TOKEN_PREFIX = 'eduflow_dt_v1';

const GMAIL_DOMAINS = new Set(['gmail.com', 'googlemail.com']);
const PLUS_TAG_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'msn.com',
  'icloud.com',
  'me.com',
  'proton.me',
  'protonmail.com',
  'fastmail.com',
]);

/**
 * Chuẩn hóa email theo từng nhà cung cấp (provider-aware), KHÔNG áp quy tắc
 * xóa dấu chấm hay cắt `+tag` đồng loạt cho mọi tên miền trường học / tổ chức.
 */
export function normalizeEmailProviderAware(rawEmail: string): {
  normalized: string;
  domain: string;
} {
  const cleaned = String(rawEmail || '').trim().toLowerCase();
  const atIndex = cleaned.lastIndexOf('@');
  if (atIndex <= 0 || atIndex === cleaned.length - 1) {
    return { normalized: cleaned, domain: '' };
  }

  let local = cleaned.slice(0, atIndex);
  let domain = cleaned.slice(atIndex + 1);

  // Googlemail tương đương Gmail
  if (domain === 'googlemail.com') {
    domain = 'gmail.com';
  }

  // Chỉ cắt `+tag` với nhà cung cấp đã xác nhận hỗ trợ subaddressing chuẩn
  if (PLUS_TAG_DOMAINS.has(domain)) {
    const plusIdx = local.indexOf('+');
    if (plusIdx > 0) {
      local = local.slice(0, plusIdx);
    }
  }

  // Chỉ bỏ dấu chấm phần local với Gmail (Outlook/Yahoo/tên miền trường phân biệt dấu chấm!)
  if (GMAIL_DOMAINS.has(domain)) {
    local = local.replace(/\./g, '');
  }

  return {
    normalized: `${local}@${domain}`,
    domain,
  };
}

function bytesToHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return bytesToHex(sig);
}

/**
 * Ký Device Token phía server: `eduflow_dt_v1.<tokenId>.<issuedAtSec>.<sig32hex>`
 */
export async function issueSignedDeviceToken(
  secret: string,
  nowMs = Date.now()
): Promise<{ token: string; tokenId: string; issuedAtSec: number }> {
  const randomBytes = new Uint8Array(16);
  crypto.getRandomValues(randomBytes);
  const tokenId = bytesToHex(randomBytes.buffer);
  const issuedAtSec = Math.floor(nowMs / 1000);
  const payload = `${DEVICE_TOKEN_PREFIX}.${tokenId}.${issuedAtSec}`;
  const fullSig = await hmacSha256Hex(secret, `device_token:${payload}`);
  const shortSig = fullSig.slice(0, 32);
  return {
    token: `${payload}.${shortSig}`,
    tokenId,
    issuedAtSec,
  };
}

/**
 * Xác minh chữ ký HMAC của Device Token do server cấp (chống client tự bịa UUID/token giả).
 */
export async function verifySignedDeviceToken(
  secret: string,
  rawToken: string | null | undefined,
  maxAgeDays = 730,
  nowMs = Date.now()
): Promise<{ valid: boolean; tokenId: string | null; reason?: string }> {
  if (!rawToken || typeof rawToken !== 'string') {
    return { valid: false, tokenId: null, reason: 'MISSING_TOKEN' };
  }
  const parts = rawToken.trim().split('.');
  if (parts.length !== 4) {
    return { valid: false, tokenId: null, reason: 'MALFORMED_TOKEN' };
  }
  const [prefix, tokenId, issuedStr, providedSig] = parts;
  if (prefix !== DEVICE_TOKEN_PREFIX || !/^[a-f0-9]{32}$/.test(tokenId) || !/^\d+$/.test(issuedStr) || !/^[a-f0-9]{32}$/.test(providedSig)) {
    return { valid: false, tokenId: null, reason: 'INVALID_FORMAT' };
  }

  const issuedAtSec = Number(issuedStr);
  const nowSec = Math.floor(nowMs / 1000);
  if (issuedAtSec > nowSec + 300) {
    return { valid: false, tokenId: null, reason: 'FUTURE_TIMESTAMP' };
  }
  if (nowSec - issuedAtSec > maxAgeDays * 86400) {
    return { valid: false, tokenId: null, reason: 'EXPIRED_TOKEN' };
  }

  const payload = `${prefix}.${tokenId}.${issuedStr}`;
  const expectedSig = (await hmacSha256Hex(secret, `device_token:${payload}`)).slice(0, 32);
  if (!timingSafeEqualStr(expectedSig, providedSig)) {
    return { valid: false, tokenId: null, reason: 'SIGNATURE_MISMATCH' };
  }

  return { valid: true, tokenId };
}

/**
 * Trích xuất Device Token từ Cookie (ưu tiên HttpOnly cookie nếu có, sau đó tới header/body token đã ký).
 */
export function extractCookieValue(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  const pairs = cookieHeader.split(';');
  for (const p of pairs) {
    const idx = p.indexOf('=');
    if (idx <= 0) continue;
    const key = p.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(p.slice(idx + 1).trim());
    }
  }
  return null;
}

const IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const IPV6_RE = /^[0-9a-fA-F:]{3,45}$/;

function isPlausibleIp(value: string): boolean {
  const v = value.trim();
  if (!v || v.length > 45) return false;
  if (IPV4_RE.test(v)) {
    return v.split('.').every((oct) => Number(oct) >= 0 && Number(oct) <= 255);
  }
  return v.includes(':') && IPV6_RE.test(v);
}

/**
 * Lấy IP khách hàng từ header đáng tin cậy do Cloudflare / Edge Proxy Supabase gắn.
 * KHÔNG tin header tự đặt (`x-client-ip`, `true-client-ip`) và khi buộc phải đọc
 * `x-forwarded-for` chỉ lấy hop cuối cùng đáng tin nếu không có `cf-connecting-ip` / `x-real-ip`.
 */
export function extractTrustedServerIp(headers: Headers): {
  ip: string | null;
  source: 'cf-connecting-ip' | 'x-real-ip' | 'fly-client-ip' | 'x-forwarded-for-edge' | 'none';
} {
  const cfIp = headers.get('cf-connecting-ip')?.trim() || '';
  if (isPlausibleIp(cfIp)) return { ip: cfIp, source: 'cf-connecting-ip' };

  const flyIp = headers.get('fly-client-ip')?.trim() || '';
  if (isPlausibleIp(flyIp)) return { ip: flyIp, source: 'fly-client-ip' };

  const realIp = headers.get('x-real-ip')?.trim() || '';
  if (isPlausibleIp(realIp)) return { ip: realIp, source: 'x-real-ip' };

  // Fallback phòng thủ: lấy hop cuối cùng do reverse proxy gắn (khó giả mạo hơn hop đầu do client bơm vào)
  const xff = headers.get('x-forwarded-for') || '';
  const hops = xff
    .split(',')
    .map((s) => s.trim())
    .filter((s) => isPlausibleIp(s));
  if (hops.length > 0) {
    return { ip: hops[hops.length - 1], source: 'x-forwarded-for-edge' };
  }

  return { ip: null, source: 'none' };
}

/**
 * Che bớt địa chỉ IP trước khi lưu phục vụ hiển thị Admin (ví dụ `113.161.x.x`).
 */
export function maskIpAddress(ip: string | null): string | null {
  if (!ip) return null;
  if (ip.includes('.')) {
    const parts = ip.split('.');
    if (parts.length === 4) {
      return `${parts[0]}.${parts[1]}.x.x`;
    }
  }
  if (ip.includes(':')) {
    const parts = ip.split(':').filter(Boolean);
    return `${parts.slice(0, 2).join(':')}:••••`;
  }
  return 'hidden';
}

export function maskDeviceTokenId(tokenId: string | null): string | null {
  if (!tokenId || tokenId.length < 8) return null;
  return `dev_••••${tokenId.slice(-6)}`;
}

/**
 * Xác minh Cloudflare Turnstile token phía server.
 * Secret key CHỈ đọc từ biến môi trường server (`TURNSTILE_SECRET_KEY`).
 */
export async function verifyCloudflareTurnstile(params: {
  token: string | null | undefined;
  secretKey: string | null | undefined;
  remoteIp?: string | null;
}): Promise<{ verified: boolean; errorCodes: string[] }> {
  if (!params.secretKey || !params.secretKey.trim()) {
    return { verified: false, errorCodes: ['TURNSTILE_SECRET_NOT_CONFIGURED'] };
  }
  if (!params.token || !params.token.trim()) {
    return { verified: false, errorCodes: ['MISSING_TURNSTILE_TOKEN'] };
  }

  try {
    const form = new URLSearchParams();
    form.set('secret', params.secretKey.trim());
    form.set('response', params.token.trim());
    if (params.remoteIp) {
      form.set('remoteip', params.remoteIp);
    }

    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    if (!res.ok) {
      return { verified: false, errorCodes: [`HTTP_${res.status}`] };
    }
    const json = (await res.json()) as { success?: boolean; 'error-codes'?: string[] };
    return {
      verified: Boolean(json.success),
      errorCodes: Array.isArray(json['error-codes']) ? json['error-codes'] : [],
    };
  } catch {
    return { verified: false, errorCodes: ['TURNSTILE_NETWORK_ERROR'] };
  }
}
