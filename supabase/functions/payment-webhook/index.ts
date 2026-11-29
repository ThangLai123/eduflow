// ==============================================================================
// EDUFLOW V2 – PHASE 05B – EDGE FUNCTION: payment-webhook
// FILE: supabase/functions/payment-webhook/index.ts
// ==============================================================================
// - Tiếp nhận webhook thanh toán từ payOS (KHÔNG yêu cầu JWT giáo viên).
// - BẮT BUỘC xác minh chữ ký HMAC-SHA256 bằng PAYOS_CHECKSUM_KEY TRƯỚC mọi thao tác DB.
// - Nhận diện payOS test webhook (orderCode=123 / paymentLinkId mẫu) và trả 200 mà không ghi doanh thu.
// - Ghi nhận sự kiện nguyên tử, chống xử lý trùng & kiểm tra lệch tiền/hết hạn qua
//   `public.rpc_record_verified_payment_event` (chỉ service_role).
// - Phase 05B CHỈ xác minh thanh toán & đặt `activation_status = 'pending_activation'`
//   (tự động kích hoạt Subscription thuộc Phase 05C).
// ==============================================================================

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import {
  derivePayosEventId,
  isPayosTestWebhook,
  isValidPayosCurrency,
  parsePayosDateTimeToIso,
  sanitizePayosPayload,
  verifyPayosWebhookSignature,
  type PayosWebhookPayload,
} from '../_shared/payment/payosClient.ts';

const MAX_WEBHOOK_BYTES = 32 * 1024;

function jsonResponse(payload: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, errorCode: 'METHOD_NOT_ALLOWED' }, 405);
  }

  const checksumKey = Deno.env.get('PAYOS_CHECKSUM_KEY') || '';
  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';

  if (!checksumKey || !supabaseUrl || !supabaseServiceKey) {
    return jsonResponse({ ok: false, errorCode: 'WEBHOOK_CONFIG_MISSING' }, 503);
  }

  const rawBody = await req.text();
  if (new TextEncoder().encode(rawBody).length > MAX_WEBHOOK_BYTES) {
    return jsonResponse({ ok: false, errorCode: 'PAYLOAD_TOO_LARGE' }, 413);
  }

  let payload: PayosWebhookPayload;
  try {
    payload = JSON.parse(rawBody) as PayosWebhookPayload;
  } catch {
    return jsonResponse({ ok: false, errorCode: 'INVALID_JSON' }, 400);
  }

  // 1. XÁC MINH CHỮ KÝ HMAC-SHA256 TRƯỚC KHI ĐỤNG VÀO DATABASE
  const verifyResult = await verifyPayosWebhookSignature(payload, checksumKey);
  if (!verifyResult.valid) {
    return jsonResponse(
      {
        ok: false,
        errorCode: 'INVALID_SIGNATURE',
        reason: verifyResult.reason || 'SIGNATURE_MISMATCH',
      },
      401
    );
  }

  const data = payload.data as Record<string, unknown>;

  // 2. Bỏ qua webhook kiểm thử của payOS Dashboard (trả 200 để payOS xác nhận endpoint hoạt động)
  if (isPayosTestWebhook(data)) {
    return jsonResponse({
      ok: true,
      success: true,
      testWebhook: true,
      message: 'Webhook endpoint verified successfully.',
    });
  }

  // 3. Chỉ xử lý sự kiện giao dịch thành công (code === '00' & success === true & currency === 'VND')
  const isSuccess =
    payload.success !== false &&
    String(payload.code ?? '00') === '00' &&
    String(data.code ?? '00') === '00';

  if (!isSuccess) {
    return jsonResponse({
      ok: true,
      success: true,
      outcome: 'ignored_non_success',
    });
  }

  if (!isValidPayosCurrency(data)) {
    return jsonResponse(
      { ok: false, errorCode: 'INVALID_CURRENCY', message: 'Chỉ chấp nhận giao dịch tiền tệ VND.' },
      400
    );
  }

  const providerOrderCode = Number(data.orderCode);
  const paidAmountVnd = Math.round(Number(data.amount ?? 0));
  const paymentLinkId = typeof data.paymentLinkId === 'string' ? data.paymentLinkId.trim() : null;
  const providerTxId = typeof data.reference === 'string' ? data.reference.trim() : null;
  const paidAtIso = parsePayosDateTimeToIso(data.transactionDateTime);
  const providerEventId = derivePayosEventId(data);
  const sanitized = sanitizePayosPayload(payload);

  if (!Number.isSafeInteger(providerOrderCode) || providerOrderCode <= 0) {
    return jsonResponse({ ok: false, errorCode: 'INVALID_ORDER_CODE' }, 400);
  }

  // 4. Ghi nhận nguyên tử & chống trùng qua RPC chỉ cấp quyền service_role
  // Lưu ý Mục XXI: Webhook KHÔNG bị chặn bởi PAYMENTS_ENABLED=false để không làm mất giao dịch đã tạo trước đó.
  const serviceClient = createClient(supabaseUrl, supabaseServiceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: rpcResult, error: rpcError } = await serviceClient.rpc(
    'rpc_record_verified_payment_event',
    {
      p_provider: 'payos',
      p_provider_event_id: providerEventId,
      p_event_type: 'payos.webhook.payment_succeeded',
      p_provider_order_code: providerOrderCode,
      p_payment_link_id: paymentLinkId,
      p_provider_tx_id: providerTxId,
      p_paid_amount_vnd: paidAmountVnd,
      p_paid_at: paidAtIso,
      p_sanitized_payload: sanitized,
    }
  );

  if (rpcError) {
    // Trả 500 để payOS tự retry khi DB tạm thời gặp sự cố
    return jsonResponse(
      { ok: false, errorCode: 'WEBHOOK_PERSISTENCE_FAILED', message: 'Temporary database error.' },
      500
    );
  }

  const recordObj =
    typeof rpcResult === 'object' && rpcResult !== null
      ? (rpcResult as Record<string, unknown>)
      : {};
  const outcome = String(recordObj.outcome || 'processed');
  const orderId = typeof recordObj.order_id === 'string' ? recordObj.order_id : null;

  // 5. Phase 05C: Tự động kích hoạt Subscription nguyên tử ngay khi giao dịch khớp (`paid` / `already_paid`)
  // Nếu bước kích hoạt gặp lỗi bất ngờ, giao dịch vẫn giữ `status = 'paid'` & `activation_failed` để retry an toàn.
  let activationOutcome: string | null = null;
  if (orderId && (outcome === 'paid' || outcome === 'already_paid')) {
    const { data: actResult } = await serviceClient.rpc('rpc_retry_subscription_activation', {
      p_order_id: orderId,
      p_actor_type: 'payment_webhook',
      p_actor_user_id: null,
    });
    if (actResult && typeof actResult === 'object') {
      activationOutcome = String((actResult as Record<string, unknown>).outcome || 'processed');
    }
  }

  return jsonResponse({
    ok: true,
    success: true,
    outcome,
    activationOutcome,
  });
});
