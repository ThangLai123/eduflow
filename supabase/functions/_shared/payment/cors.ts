// ==============================================================================
// EDUFLOW V2 – PHASE 05D.1 – CORS ALLOWLIST HELPER FOR PAYMENT EDGE FUNCTIONS
// FILE: supabase/functions/_shared/payment/cors.ts
// ==============================================================================

const DEFAULT_ALLOWED_ORIGINS = [
  'https://eduflow-edu-vn.vercel.app',
  'https://eduflow-sepia-two.vercel.app',
  'http://localhost:5175',
  'http://localhost:5174',
];

export function parseAllowedOrigins(rawEnv: string | undefined): string[] {
  if (!rawEnv || !rawEnv.trim()) {
    return DEFAULT_ALLOWED_ORIGINS;
  }
  const list = rawEnv
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  return list.length > 0 ? list : DEFAULT_ALLOWED_ORIGINS;
}

export function buildPaymentCorsHeaders(
  requestOrigin: string | null,
  allowedOriginsEnv: string | undefined
): Record<string, string> {
  const allowed = parseAllowedOrigins(allowedOriginsEnv);
  const normalizedOrigin = (requestOrigin || '').trim().replace(/\/+$/, '');
  const matchedOrigin =
    normalizedOrigin && allowed.includes(normalizedOrigin) ? normalizedOrigin : allowed[0];

  return {
    'Access-Control-Allow-Origin': matchedOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}
