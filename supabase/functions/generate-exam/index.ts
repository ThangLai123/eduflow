// ==============================================================================
// EDUFLOW V2 – PHASE 05C – HARDENED LEGACY EDGE FUNCTION: generate-exam
// FILE: supabase/functions/generate-exam/index.ts
// ==============================================================================
// MỤC XXV (BẮT BUỘC): Xử lý triệt để API V1 vượt quyền Subscription & Quota.
// - BẮT BUỘC xác thực Supabase JWT hợp lệ (`authClient.auth.getUser(jwt)`).
// - BẮT BUỘC kiểm tra gói hiệu lực, quyền `assessment.generate` (PLUS) và giữ chỗ
//   hạn mức AI nguyên tử qua `rpc_reserve_ai_quota` + quyết toán `rpc_finalize_ai_usage`.
// - Không bao giờ cho phép người dùng chưa đăng nhập, FREE, BASIC hoặc hết hạn gọi Gemini.
// ==============================================================================

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { mapQuotaDenial } from '../_shared/quota/quotaReasons.ts';

const MAX_BODY_BYTES = 32 * 1024;
const AI_TIMEOUT_MS = 45_000;
const FEATURE_CODE_ASSESSMENT = 'assessment.generate';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function jsonResponse(payload: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ success: false, error: 'METHOD_NOT_ALLOWED' }, 405);
  }

  // 1. Xác thực Supabase JWT bắt buộc
  const authHeader = req.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return jsonResponse(
      {
        success: false,
        error: 'UNAUTHENTICATED',
        message: 'Yêu cầu đăng nhập tài khoản giáo viên hợp lệ để sử dụng tính năng AI.',
      },
      401
    );
  }
  const jwt = authHeader.slice('Bearer '.length).trim();

  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') || '';
  const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  const apiKey = Deno.env.get('GEMINI_API_KEY') || Deno.env.get('GOOGLE_API_KEY') || '';

  if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceKey) {
    return jsonResponse(
      { success: false, error: 'SERVER_CONFIG_ERROR', message: 'Thiếu cấu hình Supabase trên máy chủ.' },
      500
    );
  }

  const userClient = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: `Bearer ${jwt}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const serviceClient = createClient(supabaseUrl, supabaseServiceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const {
    data: { user },
    error: authError,
  } = await userClient.auth.getUser(jwt);

  if (authError || !user) {
    return jsonResponse(
      { success: false, error: 'UNAUTHENTICATED', message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.' },
      401
    );
  }

  // 2. Giới hạn dung lượng & kiểm tra JSON
  const rawBody = await req.text();
  if (new TextEncoder().encode(rawBody).length > MAX_BODY_BYTES) {
    return jsonResponse({ success: false, error: 'PAYLOAD_TOO_LARGE' }, 413);
  }

  let body: Record<string, unknown>;
  try {
    body = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return jsonResponse({ success: false, error: 'INVALID_JSON' }, 400);
  }

  if (!apiKey) {
    return jsonResponse(
      {
        success: false,
        error: 'MISSING_API_KEY',
        message: 'Chưa cấu hình GEMINI_API_KEY trong Supabase Edge Function Secrets.',
      },
      503
    );
  }

  // 3. Kiểm tra Subscription + Quyền PLUS (`assessment.generate`) + Giữ chỗ Quota nguyên tử
  const requestId =
    typeof body.requestId === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.requestId)
      ? body.requestId
      : crypto.randomUUID();

  const { data: reserveRows, error: reserveErr } = await serviceClient.rpc('rpc_reserve_ai_quota', {
    p_user_id: user.id,
    p_feature_code: FEATURE_CODE_ASSESSMENT,
    p_request_id: requestId,
    p_units: 1,
    p_metadata: { source: 'legacy_generate_exam_edge' },
  });

  if (reserveErr) {
    return jsonResponse(
      { success: false, error: 'QUOTA_CHECK_FAILED', message: 'Không thể xác minh quyền và hạn mức AI.' },
      500
    );
  }

  const reserve = Array.isArray(reserveRows) ? reserveRows[0] : reserveRows;
  if (!reserve || !reserve.allowed) {
    const reasonCode = String(reserve?.reason_code || 'FEATURE_NOT_IN_PLAN');
    const quotaDenial = mapQuotaDenial(reserve);
    if (quotaDenial) {
      return jsonResponse({ success: false, error: quotaDenial.errorCode, message: quotaDenial.message }, quotaDenial.status);
    }
    const status = reasonCode.includes('QUOTA') ? 429 : 403;
    return jsonResponse(
      {
        success: false,
        error: reasonCode,
        message:
          reasonCode === 'FEATURE_NOT_IN_PLAN'
            ? 'Tính năng tạo đề bằng AI yêu cầu gói EduFlow PLUS đang còn hiệu lực.'
            : 'Bạn đã sử dụng hết hạn mức lượt AI cho phép trong kỳ.',
      },
      status
    );
  }

  // 4. Gọi Gemini API với timeout cứng & hoàn trả quota nếu thất bại
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS);

  try {
    const modelName = Deno.env.get('GEMINI_MODEL')?.trim() || 'gemini-3.5-flash-lite';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey}`;
    const aiRes = await fetch(url, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: JSON.stringify(body) }] }],
        generationConfig: {
          temperature: 0.25,
          maxOutputTokens: 4096,
          responseMimeType: 'application/json',
        },
      }),
    });

    if (!aiRes.ok) {
      await serviceClient.rpc('rpc_finalize_ai_usage', {
        p_user_id: user.id,
        p_request_id: requestId,
        p_final_status: 'refunded',
        p_metadata: { error: `GEMINI_HTTP_${aiRes.status}` },
      });
      return jsonResponse({ success: false, error: 'AI_PROVIDER_ERROR' }, 502);
    }

    const aiData = await aiRes.json();
    const candidateText = aiData.candidates?.[0]?.content?.parts?.[0]?.text;
    const exam = JSON.parse(candidateText);

    await serviceClient.rpc('rpc_finalize_ai_usage', {
      p_user_id: user.id,
      p_request_id: requestId,
      p_final_status: 'succeeded',
      p_metadata: { model_name: modelName },
    });

    return jsonResponse({ success: true, exam }, 200);
  } catch (err) {
    await serviceClient.rpc('rpc_finalize_ai_usage', {
      p_user_id: user.id,
      p_request_id: requestId,
      p_final_status: 'refunded',
      p_metadata: { error: err instanceof Error ? err.name : 'UNKNOWN_ERROR' },
    });
    return jsonResponse(
      {
        success: false,
        error: 'AI_GENERATION_FAILED',
        message: 'Không thể tạo đề bằng AI lúc này. Lượt AI đã được hoàn trả tự động.',
      },
      500
    );
  } finally {
    clearTimeout(timer);
  }
});
