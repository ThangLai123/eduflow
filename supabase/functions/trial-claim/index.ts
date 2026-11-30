// ==============================================================================
// EDUFLOW V2 – SUPABASE EDGE FUNCTION: trial-claim
// FILE: supabase/functions/trial-claim/index.ts
// ==============================================================================
// CHỨC NĂNG:
//   1. `action = 'issue_device_token'`: Cấp Device Token ký HMAC-SHA256 phía server
//      kèm Set-Cookie `HttpOnly; Secure; SameSite=None` (và trả signed token cho
//      Safari/iOS/PWA fallback nơi third-party cookie có thể bị phân vùng).
//   2. `action = 'claim'` (mặc định):
//      - Xác thực Supabase JWT thật & kiểm tra `email_confirmed_at` từ Supabase Auth Admin API
//      - Xác minh Cloudflare Turnstile (nếu cấu hình bật)
//      - Xác minh / cấp mới Server-Signed Device Token (từ chối token giả mạo)
//      - Trích xuất Trusted Server IP & băm HMAC-SHA256 (không lưu IP/token thô lâu dài)
//      - Gọi `rpc_evaluate_and_claim_plus_trial` bằng `service_role` (khóa giao dịch nguyên tử)
//      - Trả kết quả an toàn (ALLOW_TRIAL / DENY_TRIAL / REVIEW_REQUIRED), KHÔNG lộ quy tắc phát hiện
// ==============================================================================

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { buildPaymentCorsHeaders } from '../_shared/payment/cors.ts';
import {
  DEVICE_TOKEN_COOKIE_NAME,
  extractCookieValue,
  extractTrustedServerIp,
  hmacSha256Hex,
  issueSignedDeviceToken,
  maskDeviceTokenId,
  maskIpAddress,
  normalizeEmailProviderAware,
  verifyCloudflareTurnstile,
  verifySignedDeviceToken,
} from '../_shared/trial/antiAbuse.ts';

function jsonWithCors(
  status: number,
  body: Record<string, unknown>,
  corsHeaders: Record<string, string>,
  extraHeaders?: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      ...(extraHeaders || {}),
    },
  });
}

function getHmacSecret(): string {
  // Ưu tiên biến riêng `TRIAL_HMAC_SECRET`; fallback dẫn xuất từ service role key phía server
  const explicit = Deno.env.get('TRIAL_HMAC_SECRET')?.trim();
  if (explicit && explicit.length >= 16) return explicit;
  const srk = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')?.trim() || '';
  if (srk.length >= 16) return `eduflow-trial-hmac:${srk}`;
  return '';
}

function buildDeviceCookieHeader(token: string, isSecure: boolean): string {
  const maxAge = 365 * 86400;
  const attrs = [
    `${DEVICE_TOKEN_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${maxAge}`,
    'HttpOnly',
    isSecure ? 'Secure' : '',
    isSecure ? 'SameSite=None' : 'SameSite=Lax',
  ].filter(Boolean);
  return attrs.join('; ');
}

serve(async (req: Request) => {
  const origin = req.headers.get('origin');
  const baseCors = buildPaymentCorsHeaders(origin, Deno.env.get('ALLOWED_ORIGINS'));
  const corsHeaders: Record<string, string> = {
    ...baseCors,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-eduflow-device-token',
  };

  if (req.method === 'OPTIONS') {
    return new Response('ok', { status: 204, headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonWithCors(405, { ok: false, errorCode: 'METHOD_NOT_ALLOWED' }, corsHeaders);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  const hmacSecret = getHmacSecret();

  if (!supabaseUrl || !serviceRoleKey || !hmacSecret) {
    return jsonWithCors(
      500,
      { ok: false, errorCode: 'SERVER_CONFIG_MISSING', message: 'Thiếu cấu hình bảo mật phía máy chủ.' },
      corsHeaders
    );
  }

  let body: Record<string, unknown> = {};
  try {
    const raw = await req.text();
    if (raw.trim()) {
      body = JSON.parse(raw) as Record<string, unknown>;
    }
  } catch {
    return jsonWithCors(400, { ok: false, errorCode: 'INVALID_JSON' }, corsHeaders);
  }

  const isHttps = req.url.startsWith('https://') || (origin || '').startsWith('https://');
  const action = typeof body.action === 'string' ? body.action : 'claim';

  // Đọc Device Token ưu tiên từ HttpOnly cookie, fallback sang header / body (đều phải qua xác minh chữ ký HMAC)
  const cookieToken = extractCookieValue(req.headers.get('cookie'), DEVICE_TOKEN_COOKIE_NAME);
  const headerToken = req.headers.get('x-eduflow-device-token')?.trim() || null;
  const bodyToken = typeof body.deviceToken === 'string' ? body.deviceToken.trim() : null;
  const candidateToken = cookieToken || headerToken || bodyToken;

  const verifiedToken = await verifySignedDeviceToken(hmacSecret, candidateToken);

  // Action 1: Cấp hoặc xác nhận Device Token ký phía server (dùng trước khi đăng ký / đăng nhập)
  if (action === 'issue_device_token') {
    if (verifiedToken.valid && candidateToken) {
      return jsonWithCors(
        200,
        {
          ok: true,
          deviceToken: candidateToken,
          reused: true,
        },
        corsHeaders,
        { 'Set-Cookie': buildDeviceCookieHeader(candidateToken, isHttps) }
      );
    }

    const issued = await issueSignedDeviceToken(hmacSecret);
    return jsonWithCors(
      200,
      {
        ok: true,
        deviceToken: issued.token,
        reused: false,
      },
      corsHeaders,
      { 'Set-Cookie': buildDeviceCookieHeader(issued.token, isHttps) }
    );
  }

  // Action 2: Đánh giá và cấp quyền PLUS dùng thử 24h cho tài khoản đã đăng nhập & xác minh email
  const authHeader = req.headers.get('authorization') || '';
  const jwt = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!jwt) {
    return jsonWithCors(
      401,
      { ok: false, errorCode: 'UNAUTHENTICATED', message: 'Vui lòng đăng nhập để kiểm tra quyền dùng thử.' },
      corsHeaders
    );
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 1. Xác thực JWT thật và đọc thông tin user gốc từ Supabase Auth Admin API (KHÔNG tin metadata client)
  const { data: userData, error: userErr } = await adminClient.auth.getUser(jwt);
  if (userErr || !userData?.user) {
    return jsonWithCors(
      401,
      { ok: false, errorCode: 'INVALID_SESSION', message: 'Phiên đăng nhập không hợp lệ.' },
      corsHeaders
    );
  }

  const authUser = userData.user;
  const email = authUser.email || '';
  if (!email) {
    return jsonWithCors(
      400,
      { ok: false, errorCode: 'EMAIL_REQUIRED', message: 'Tài khoản chưa có địa chỉ email hợp lệ.' },
      corsHeaders
    );
  }

  // 2. Xác minh trạng thái email đã xác thực từ Supabase Auth (`email_confirmed_at`)
  const emailConfirmedAt = authUser.email_confirmed_at || null;
  if (!emailConfirmedAt) {
    return jsonWithCors(
      200,
      {
        ok: false,
        decision: 'DENY_TRIAL',
        errorCode: 'EMAIL_NOT_VERIFIED',
        message: 'Vui lòng xác minh email tài khoản trước khi kích hoạt trải nghiệm PLUS miễn phí 24 giờ.',
      },
      corsHeaders
    );
  }

  // 3. Kiểm tra cấu hình Turnstile từ DB; nếu bật -> bắt buộc xác minh phía server
  const { data: cfgRow } = await adminClient
    .from('trial_program_config')
    .select('enabled, emergency_stop, require_turnstile')
    .eq('id', 'default')
    .maybeSingle();

  const { ip: trustedIp } = extractTrustedServerIp(req.headers);
  let turnstileVerified = false;
  const turnstileToken = typeof body.turnstileToken === 'string' ? body.turnstileToken.trim() : '';

  if (cfgRow?.require_turnstile) {
    const turnstileCheck = await verifyCloudflareTurnstile({
      token: turnstileToken,
      secretKey: Deno.env.get('TURNSTILE_SECRET_KEY'),
      remoteIp: trustedIp,
    });
    turnstileVerified = turnstileCheck.verified;
    if (!turnstileVerified) {
      return jsonWithCors(
        400,
        {
          ok: false,
          decision: 'DENY_TRIAL',
          errorCode: 'CAPTCHA_INVALID',
          message: 'Xác minh bảo mật chưa hợp lệ. Vui lòng thử lại.',
        },
        corsHeaders
      );
    }
  } else if (turnstileToken && Deno.env.get('TURNSTILE_SECRET_KEY')) {
    const turnstileCheck = await verifyCloudflareTurnstile({
      token: turnstileToken,
      secretKey: Deno.env.get('TURNSTILE_SECRET_KEY'),
      remoteIp: trustedIp,
    });
    turnstileVerified = turnstileCheck.verified;
  }

  // 4. Xác minh hoặc cấp mới Server-Signed Device Token (nếu client gửi token giả mạo -> cấp token mới, gắn cờ!)
  let activeDeviceToken = candidateToken || '';
  let activeTokenId = verifiedToken.tokenId;
  let tokenForged = false;

  if (!verifiedToken.valid) {
    if (candidateToken) {
      tokenForged = true;
    }
    const issued = await issueSignedDeviceToken(hmacSecret);
    activeDeviceToken = issued.token;
    activeTokenId = issued.tokenId;
  }

  // 5. Băm HMAC-SHA256 phía server cho email chuẩn hóa (provider-aware), device token & IP
  const { normalized: normalizedEmail, domain: emailDomain } = normalizeEmailProviderAware(email);
  const emailHmac = await hmacSha256Hex(hmacSecret, `email:${normalizedEmail}`);
  const deviceTokenHash = activeTokenId
    ? await hmacSha256Hex(hmacSecret, `device:${activeTokenId}`)
    : null;
  const ipHash = trustedIp ? await hmacSha256Hex(hmacSecret, `ip:${trustedIp}`) : null;

  // 6. Gọi RPC nguyên tử `rpc_evaluate_and_claim_plus_trial` (CHỈ `service_role` mới có quyền gọi)
  const { data: rpcRes, error: rpcErr } = await adminClient.rpc('rpc_evaluate_and_claim_plus_trial', {
    p_user_id: authUser.id,
    p_user_created_at: authUser.created_at || null,
    p_email_confirmed_at: emailConfirmedAt,
    p_email_hmac: emailHmac,
    p_email_domain: emailDomain,
    p_device_token_hash: deviceTokenHash,
    p_device_mask: maskDeviceTokenId(activeTokenId),
    p_ip_hash: ipHash,
    p_ip_mask: maskIpAddress(trustedIp),
    p_turnstile_verified: turnstileVerified && !tokenForged,
  });

  if (rpcErr) {
    console.error('[trial-claim] rpc error:', rpcErr.code, rpcErr.message);
    return jsonWithCors(
      500,
      { ok: false, errorCode: 'TRIAL_CLAIM_FAILED', message: 'Không thể xử lý yêu cầu dùng thử lúc này.' },
      corsHeaders
    );
  }

  const payload = (rpcRes || {}) as Record<string, unknown>;
  const decision = String(payload.decision || 'DENY_TRIAL');

  // Trả thông điệp an toàn, thân thiện — TUYỆT ĐỐI KHÔNG tiết lộ quy tắc chống lạm dụng nội bộ
  const userMessage =
    decision === 'ALLOW_TRIAL'
      ? 'Bạn đã được trải nghiệm EduFlow PLUS miễn phí trong 24 giờ.'
      : 'Tài khoản chưa đủ điều kiện nhận ưu đãi dùng thử. Bạn vẫn có thể sử dụng EduFlow FREE hoặc đăng ký gói dịch vụ.';

  return jsonWithCors(
    200,
    {
      ok: Boolean(payload.ok),
      decision,
      idempotentReplay: Boolean(payload.idempotent_replay),
      message: userMessage,
      trialGrant: payload.trial_grant || null,
      deviceToken: activeDeviceToken,
    },
    corsHeaders,
    { 'Set-Cookie': buildDeviceCookieHeader(activeDeviceToken, isHttps) }
  );
});
