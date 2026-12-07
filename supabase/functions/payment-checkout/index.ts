// ==============================================================================
// EDUFLOW V2 – PHASE 05B / 05D.1 – EDGE FUNCTION: payment-checkout
// FILE: supabase/functions/payment-checkout/index.ts
// ==============================================================================
// - Tạo hoặc tiếp tục phiên thanh toán payOS / VietQR cho giáo viên đã đăng nhập.
// - Kiểm tra `PAYMENTS_ENABLED === 'true'` HOẶC tài khoản nằm trong `payment_test_allowlist`
//   còn hiệu lực ở DB khi chủ dự án thực hiện kiểm thử giới hạn Phase 05D.1.
// - Hỗ trợ CORS theo `ALLOWED_ORIGINS` và biến `PAYMENT_RETURN_URL` / `PAYMENT_CANCEL_URL`
//   (tương thích ngược `PAYOS_RETURN_URL` / `PAYOS_CANCEL_URL`).
// - Chống race condition khi 2 request checkout song song chạm cùng 1 đơn bằng CAS
//   (`provider_order_code IS NULL`) trên `public.payment_orders`.
// ==============================================================================

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import {
  formatPayosTransferDescription,
  PayosApiError,
  PayosHttpClient,
} from '../_shared/payment/payosClient.ts';
import { buildPaymentCorsHeaders, parseAllowedOrigins } from '../_shared/payment/cors.ts';

const MAX_BODY_BYTES = 8 * 1024;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function jsonResponse(
  payload: Record<string, unknown>,
  corsHeaders: Record<string, string>,
  status = 200
): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function appendOrderQueryParam(baseUrl: string, orderId: string): string {
  try {
    const url = new URL(baseUrl);
    url.searchParams.set('payment_order', orderId);
    return url.toString();
  } catch {
    const sep = baseUrl.includes('?') ? '&' : '?';
    return `${baseUrl}${sep}payment_order=${encodeURIComponent(orderId)}`;
  }
}

function buildPublicOrderDto(row: Record<string, unknown>) {
  const snap =
    typeof row.plan_snapshot === 'object' && row.plan_snapshot !== null
      ? (row.plan_snapshot as Record<string, unknown>)
      : {};
  return {
    id: row.id,
    order_code: row.order_code,
    plan_code: snap.plan_code ?? null,
    plan_name: snap.plan_name ?? null,
    billing_cycle: row.billing_cycle,
    duration_months: row.duration_months,
    transaction_type: row.transaction_type ?? 'new',
    source_plan_code: row.source_plan_code ?? null,
    source_expires_at: row.source_expires_at ?? null,
    original_amount_vnd: row.original_amount_vnd ?? row.amount_vnd,
    discount_amount_vnd: row.discount_amount_vnd ?? 0,
    proration_credit_vnd: row.proration_credit_vnd ?? 0,
    amount_vnd: row.amount_vnd,
    paid_amount_vnd: row.paid_amount_vnd ?? null,
    promotion_id: row.promotion_id ?? null,
    promotion_code: row.promotion_code ?? null,
    promotion_snapshot: row.promotion_snapshot ?? {},
    proration_snapshot: row.proration_snapshot ?? {},
    currency: row.currency,
    provider: row.provider,
    provider_order_code: row.provider_order_code ?? null,
    payment_link_id: row.payment_link_id ?? null,
    checkout_url: row.checkout_url ?? null,
    qr_code: row.qr_code ?? null,
    bank_info: row.bank_info ?? {},
    status: row.status,
    activation_status: row.activation_status ?? 'not_activated',
    activated_subscription_id: row.activated_subscription_id ?? null,
    activated_at: row.activated_at ?? null,
    activation_error_code: row.activation_error_code ?? null,
    reconciliation_status: row.reconciliation_status ?? 'none',
    refund_status: row.refund_status ?? 'none',
    verified_at: row.verified_at ?? null,
    paid_at: row.paid_at ?? null,
    cancelled_at: row.cancelled_at ?? null,
    expires_at: row.expires_at,
    created_at: row.created_at,
    plan_snapshot: snap,
  };
}

serve(async (req: Request) => {
  const corsHeaders = buildPaymentCorsHeaders(
    req.headers.get('Origin'),
    Deno.env.get('ALLOWED_ORIGINS')
  );

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse(
      { ok: false, errorCode: 'METHOD_NOT_ALLOWED', message: 'Chỉ hỗ trợ POST.' },
      corsHeaders,
      405
    );
  }

  // 1. Đọc & giới hạn body
  const rawBody = await req.text();
  if (new TextEncoder().encode(rawBody).length > MAX_BODY_BYTES) {
    return jsonResponse(
      { ok: false, errorCode: 'PAYLOAD_TOO_LARGE', message: 'Dữ liệu yêu cầu quá lớn.' },
      corsHeaders,
      413
    );
  }

  let body: Record<string, unknown>;
  try {
    body = rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {};
  } catch {
    return jsonResponse(
      { ok: false, errorCode: 'INVALID_JSON', message: 'Nội dung JSON không hợp lệ.' },
      corsHeaders,
      400
    );
  }

  // 2. Xác thực JWT giáo viên
  const authHeader = req.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return jsonResponse(
      { ok: false, errorCode: 'UNAUTHENTICATED', message: 'Thiếu token xác thực người dùng.' },
      corsHeaders,
      401
    );
  }
  const jwt = authHeader.slice('Bearer '.length).trim();

  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') || '';
  const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  const payosClientId = Deno.env.get('PAYOS_CLIENT_ID') || '';
  const payosApiKey = Deno.env.get('PAYOS_API_KEY') || '';
  const payosChecksumKey = Deno.env.get('PAYOS_CHECKSUM_KEY') || '';
  const allowedOriginsEnv = Deno.env.get('ALLOWED_ORIGINS');
  const allowedOrigins = parseAllowedOrigins(allowedOriginsEnv);
  const requestOrigin = (req.headers.get('Origin') || '').trim().replace(/\/+$/, '');
  const originBasedReturnUrl =
    requestOrigin && allowedOrigins.includes(requestOrigin) ? `${requestOrigin}/` : '';

  // Ưu tiên Origin hợp lệ nằm trong ALLOWED_ORIGINS (VD: http://localhost:5175/ khi test local,
  // https://eduflow-sepia-two.vercel.app/ khi chạy Vercel), fallback sang PAYMENT_RETURN_URL.
  // Không bao giờ dùng origin ngoài danh sách ALLOWED_ORIGINS!
  const paymentReturnUrl =
    originBasedReturnUrl ||
    Deno.env.get('PAYMENT_RETURN_URL') ||
    Deno.env.get('PAYOS_RETURN_URL') ||
    '';
  const paymentCancelUrl =
    originBasedReturnUrl ||
    Deno.env.get('PAYMENT_CANCEL_URL') ||
    Deno.env.get('PAYOS_CANCEL_URL') ||
    '';
  const paymentsEnabled = Deno.env.get('PAYMENTS_ENABLED') === 'true';

  if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceKey) {
    return jsonResponse(
      { ok: false, errorCode: 'SERVER_CONFIG_ERROR', message: 'Thiếu cấu hình Supabase trên máy chủ.' },
      corsHeaders,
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
      { ok: false, errorCode: 'UNAUTHENTICATED', message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.' },
      corsHeaders,
      401
    );
  }

  // 3. Kiểm tra cờ mở bán PAYMENTS_ENABLED (hoặc allowlist kiểm thử có thời hạn trong DB)
  if (!paymentsEnabled) {
    const { data: allowRow } = await serviceClient
      .from('payment_test_allowlist')
      .select('user_id, valid_until')
      .eq('user_id', user.id)
      .gt('valid_until', new Date().toISOString())
      .maybeSingle();

    if (!allowRow) {
      return jsonResponse(
        {
          ok: false,
          errorCode: 'PAYMENTS_DISABLED',
          message: 'Cổng thanh toán trực tuyến payOS hiện chưa được bật trên môi trường này.',
        },
        corsHeaders,
        503
      );
    }
  }

  if (!payosClientId || !payosApiKey || !payosChecksumKey || !paymentReturnUrl || !paymentCancelUrl) {
    return jsonResponse(
      {
        ok: false,
        errorCode: 'PAYMENT_CONFIG_MISSING',
        message: 'Cấu hình cổng thanh toán payOS chưa hoàn tất trên máy chủ.',
      },
      corsHeaders,
      503
    );
  }

  // 4. Tạo đơn mới qua RPC hoặc tiếp tục đơn pending sẵn có
  let targetOrderId = typeof body.orderId === 'string' ? body.orderId.trim() : '';

  if (targetOrderId) {
    if (!UUID_REGEX.test(targetOrderId)) {
      return jsonResponse(
        { ok: false, errorCode: 'INVALID_INPUT', message: 'Mã đơn hàng không hợp lệ.' },
        corsHeaders,
        400
      );
    }
  } else {
    const planCode = typeof body.planCode === 'string' ? body.planCode.trim() : '';
    const billingCycle = typeof body.billingCycle === 'string' ? body.billingCycle.trim() : '';
    const requestType = typeof body.requestType === 'string' ? body.requestType.trim() : 'new';
    const idempotencyKey = typeof body.idempotencyKey === 'string' ? body.idempotencyKey.trim() : '';
    const promotionCode =
      typeof body.promotionCode === 'string' && body.promotionCode.trim()
        ? body.promotionCode.trim().toUpperCase().slice(0, 32)
        : null;
    const promotionId =
      typeof body.promotionId === 'string' && UUID_REGEX.test(body.promotionId.trim())
        ? body.promotionId.trim()
        : null;

    if (planCode !== 'basic' && planCode !== 'plus') {
      return jsonResponse(
        { ok: false, errorCode: 'INVALID_INPUT', message: 'Chỉ hỗ trợ thanh toán gói BASIC hoặc PLUS.' },
        corsHeaders,
        400
      );
    }
    if (billingCycle !== 'monthly' && billingCycle !== 'quarterly' && billingCycle !== 'yearly') {
      return jsonResponse(
        { ok: false, errorCode: 'INVALID_INPUT', message: 'Chu kỳ thanh toán không hợp lệ.' },
        corsHeaders,
        400
      );
    }
    if (idempotencyKey.length < 8) {
      return jsonResponse(
        { ok: false, errorCode: 'INVALID_INPUT', message: 'Thiếu khóa chống tạo trùng yêu cầu (idempotencyKey).' },
        corsHeaders,
        400
      );
    }

    // Chỉ truyền promotionCode/promotionId khi có giá trị (tương thích ngược với DB trước Migration 13).
    // TUYỆT ĐỐI không tin số tiền hay mức giảm gửi từ frontend — DB tự xác minh & tính giá VND nguyên.
    const rpcPayload: Record<string, unknown> = {
      p_plan_code: planCode,
      p_billing_cycle: billingCycle,
      p_idempotency_key: idempotencyKey,
      p_request_type: requestType,
    };
    if (promotionCode) rpcPayload.p_promotion_code = promotionCode;
    if (promotionId) rpcPayload.p_promotion_id = promotionId;

    const { data: orderRpcData, error: orderRpcError } = await userClient.rpc(
      'create_subscription_order',
      rpcPayload
    );

    if (orderRpcError) {
      const upper = (orderRpcError.message || '').toUpperCase();
      const errorCode = upper.includes('PLAN_NOT_PURCHASABLE')
        ? 'PLAN_NOT_PURCHASABLE'
        : upper.includes('ORDER_CREATION_DISABLED')
          ? 'ORDER_CREATION_DISABLED'
          : upper.includes('CYCLE_NOT_PURCHASABLE')
            ? 'CYCLE_NOT_PURCHASABLE'
            : upper.includes('DOWNGRADE_NOT_SUPPORTED')
          ? 'DOWNGRADE_NOT_SUPPORTED'
          : upper.includes('FREE_DOWNGRADE_NOT_SUPPORTED')
            ? 'FREE_DOWNGRADE_NOT_SUPPORTED'
            : upper.includes('CREDIT_EXCEEDS_TARGET')
              ? 'CREDIT_EXCEEDS_TARGET'
              : upper.includes('ZERO_AMOUNT_UPGRADE')
                ? 'ZERO_AMOUNT_UPGRADE'
                : upper.includes('BELOW_PAYOS_MIN')
                  ? 'BELOW_PAYOS_MIN'
                  : upper.includes('UNRECONCILED_PAYMENT_HISTORY')
                    ? 'UNRECONCILED_PAYMENT_HISTORY'
                    : upper.includes('PENDING_CONFLICTING_ORDER')
                      ? 'PENDING_CONFLICTING_ORDER'
                      : upper.includes('PROMO_NOT_FOUND')
                        ? 'PROMO_NOT_FOUND'
                        : upper.includes('PROMO_EXPIRED')
                          ? 'PROMO_EXPIRED'
                          : upper.includes('PROMO_NOT_STARTED')
                            ? 'PROMO_NOT_STARTED'
                            : upper.includes('PROMO_NOT_ACTIVE')
                              ? 'PROMO_NOT_ACTIVE'
                              : upper.includes('PROMO_PLAN_MISMATCH')
                                ? 'PROMO_PLAN_MISMATCH'
                                : upper.includes('PROMO_CYCLE_MISMATCH')
                                  ? 'PROMO_CYCLE_MISMATCH'
                                  : upper.includes('PROMO_RETURNING_ONLY')
                                    ? 'PROMO_AUDIENCE_INELIGIBLE'
                                    : upper.includes('PROMO_AUDIENCE_INELIGIBLE')
                                    ? 'PROMO_AUDIENCE_INELIGIBLE'
                                    : upper.includes('PROMO_LIMIT_REACHED')
                                      ? 'PROMO_LIMIT_REACHED'
                                      : upper.includes('PROMO_USER_LIMIT_REACHED')
                                        ? 'PROMO_USER_LIMIT_REACHED'
                                        : upper.includes('PROMO_INVALID_FINAL_PRICE')
                                          ? 'PROMO_INVALID_FINAL_PRICE'
                                          : upper.includes('TEST_ALLOWLIST_LIMIT_REACHED')
                                            ? 'RATE_LIMIT_EXCEEDED'
                                            : upper.includes('RATE_LIMIT_EXCEEDED')
                                              ? 'RATE_LIMIT_EXCEEDED'
                                              : upper.includes('IDEMPOTENCY_CONFLICT')
                                                ? 'IDEMPOTENCY_CONFLICT'
                                                : 'ORDER_CREATION_FAILED';
      const status =
        errorCode === 'PLAN_NOT_PURCHASABLE' ||
        errorCode === 'ORDER_CREATION_DISABLED' ||
        errorCode === 'CYCLE_NOT_PURCHASABLE' ||
        errorCode === 'PROMO_AUDIENCE_INELIGIBLE'
          ? 403
          : errorCode === 'DOWNGRADE_NOT_SUPPORTED' ||
              errorCode === 'FREE_DOWNGRADE_NOT_SUPPORTED' ||
              errorCode === 'PENDING_CONFLICTING_ORDER' ||
              errorCode === 'IDEMPOTENCY_CONFLICT' ||
              errorCode === 'PROMO_LIMIT_REACHED' ||
              errorCode === 'PROMO_USER_LIMIT_REACHED'
            ? 409
            : errorCode === 'RATE_LIMIT_EXCEEDED'
              ? 429
              : 400;
      return jsonResponse({ ok: false, errorCode, message: orderRpcError.message }, corsHeaders, status);
    }

    const createdOrder = (orderRpcData as { order?: { id?: string } } | null)?.order;
    if (!createdOrder?.id) {
      return jsonResponse(
        { ok: false, errorCode: 'ORDER_CREATION_FAILED', message: 'Không nhận được mã đơn hàng từ máy chủ.' },
        corsHeaders,
        500
      );
    }
    targetOrderId = createdOrder.id;
  }

  // 5. Đọc bản ghi đơn hàng chính thức (chỉ của chính user đăng nhập)
  const { data: orderRow, error: fetchError } = await serviceClient
    .from('payment_orders')
    .select('*')
    .eq('id', targetOrderId)
    .eq('user_id', user.id)
    .single();

  if (fetchError || !orderRow) {
    return jsonResponse(
      { ok: false, errorCode: 'ORDER_NOT_FOUND', message: 'Không tìm thấy đơn hàng thuộc tài khoản của bạn.' },
      corsHeaders,
      404
    );
  }

  const nowMs = Date.now();
  const expiresMs = new Date(String(orderRow.expires_at)).getTime();

  if (orderRow.status !== 'pending') {
    return jsonResponse(
      {
        ok: false,
        errorCode: 'ORDER_NOT_PENDING',
        message: `Đơn hàng đang ở trạng thái ${orderRow.status}, không thể tạo mới phiên thanh toán.`,
        order: buildPublicOrderDto(orderRow),
      },
      corsHeaders,
      409
    );
  }

  if (Number.isFinite(expiresMs) && expiresMs <= nowMs) {
    await serviceClient
      .from('payment_orders')
      .update({ status: 'expired' })
      .eq('id', orderRow.id)
      .eq('status', 'pending');

    return jsonResponse(
      {
        ok: false,
        errorCode: 'ORDER_EXPIRED',
        message: 'Đơn hàng đã hết hạn thanh toán. Vui lòng tạo đơn hàng mới.',
      },
      corsHeaders,
      410
    );
  }

  // 6. Tái sử dụng link thanh toán payOS còn hiệu lực
  if (orderRow.checkout_url && orderRow.qr_code && orderRow.payment_link_id) {
    return jsonResponse(
      { ok: true, reusedExistingLink: true, order: buildPublicOrderDto(orderRow) },
      corsHeaders
    );
  }

  // 7. Chống race condition 2 checkout song song bằng Compare-And-Swap (`provider_order_code IS NULL`)
  let providerOrderCode = orderRow.provider_order_code ? Number(orderRow.provider_order_code) : null;
  if (!providerOrderCode) {
    const { data: nextCode, error: seqErr } = await serviceClient.rpc('rpc_next_payos_order_code');
    if (seqErr || !nextCode) {
      return jsonResponse(
        { ok: false, errorCode: 'ORDER_CODE_ALLOCATION_FAILED', message: 'Không thể cấp mã giao dịch payOS.' },
        corsHeaders,
        500
      );
    }
    const candidateCode = Number(nextCode);

    const { data: claimedRow, error: claimErr } = await serviceClient
      .from('payment_orders')
      .update({
        provider: 'payos',
        provider_order_code: candidateCode,
      })
      .eq('id', orderRow.id)
      .eq('status', 'pending')
      .is('provider_order_code', null)
      .select('id, provider_order_code')
      .maybeSingle();

    if (claimErr) {
      return jsonResponse(
        { ok: false, errorCode: 'ORDER_UPDATE_FAILED', message: 'Không thể chuẩn bị mã đối soát giao dịch.' },
        corsHeaders,
        500
      );
    }

    if (!claimedRow) {
      // Một request song song khác vừa giữ mã cho đơn này -> đợi ngắn rồi đọc lại link sẵn có
      await new Promise((r) => setTimeout(r, 350));
      const { data: latestRow } = await serviceClient
        .from('payment_orders')
        .select('*')
        .eq('id', orderRow.id)
        .eq('user_id', user.id)
        .single();

      if (latestRow?.checkout_url && latestRow?.qr_code && latestRow?.payment_link_id) {
        return jsonResponse(
          { ok: true, reusedExistingLink: true, order: buildPublicOrderDto(latestRow) },
          corsHeaders
        );
      }

      return jsonResponse(
        {
          ok: false,
          errorCode: 'CHECKOUT_IN_PROGRESS',
          message: 'Phiên thanh toán cho đơn hàng này đang được khởi tạo. Vui lòng thử lại sau 2 giây.',
        },
        corsHeaders,
        409
      );
    }

    providerOrderCode = Number(claimedRow.provider_order_code);
  }

  // 8. Gọi payOS tạo Payment Link thật bằng số tiền cố định từ DB
  const payosClient = new PayosHttpClient({
    clientId: payosClientId,
    apiKey: payosApiKey,
    checksumKey: payosChecksumKey,
  });

  const snap =
    typeof orderRow.plan_snapshot === 'object' && orderRow.plan_snapshot !== null
      ? (orderRow.plan_snapshot as Record<string, unknown>)
      : {};
  const planDisplayName = String(snap.plan_name || 'Goi EduFlow V2');
  const transferDesc = formatPayosTransferDescription(String(orderRow.order_code));
  const expiredAtSeconds = Math.floor(
    Math.min(expiresMs || nowMs + 24 * 3600 * 1000, nowMs + 24 * 3600 * 1000) / 1000
  );

  let paymentLink;
  try {
    paymentLink = await payosClient.createPaymentLink({
      orderCode: providerOrderCode,
      amount: Math.round(Number(orderRow.amount_vnd)),
      description: transferDesc,
      returnUrl: appendOrderQueryParam(paymentReturnUrl, String(orderRow.id)),
      cancelUrl: appendOrderQueryParam(paymentCancelUrl, String(orderRow.id)),
      buyerEmail: user.email || undefined,
      expiredAt: expiredAtSeconds,
      items: [
        {
          name: `${planDisplayName} (${orderRow.duration_months || 1} thang)`,
          quantity: 1,
          price: Math.round(Number(orderRow.amount_vnd)),
        },
      ],
    });
  } catch (err) {
    if (err instanceof PayosApiError) {
      return jsonResponse(
        {
          ok: false,
          errorCode: err.code === 'PAYOS_TIMEOUT' ? 'PAYOS_TIMEOUT' : 'PAYOS_CREATE_FAILED',
          message: 'Không thể khởi tạo phiên thanh toán payOS lúc này. Vui lòng thử lại sau.',
        },
        corsHeaders,
        err.httpStatus >= 500 ? 502 : 400
      );
    }
    return jsonResponse(
      { ok: false, errorCode: 'PAYOS_CREATE_FAILED', message: 'Lỗi không xác định khi kết nối payOS.' },
      corsHeaders,
      502
    );
  }

  // 9. Cập nhật link/QR/ngân hàng vào DB
  const updatePayload = {
    provider: 'payos',
    provider_order_code: paymentLink.orderCode,
    payment_link_id: paymentLink.paymentLinkId,
    checkout_url: paymentLink.checkoutUrl,
    qr_code: paymentLink.qrCode,
    bank_info: paymentLink.bankInfo,
  };

  let updatedOrder: Record<string, unknown> | null = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { data: saved, error: saveErr } = await serviceClient
      .from('payment_orders')
      .update(updatePayload)
      .eq('id', orderRow.id)
      .select('*')
      .single();

    if (!saveErr && saved) {
      updatedOrder = saved as Record<string, unknown>;
      break;
    }
  }

  if (!updatedOrder) {
    return jsonResponse(
      {
        ok: true,
        reusedExistingLink: false,
        recoveryWarning: true,
        order: buildPublicOrderDto({ ...orderRow, ...updatePayload }),
      },
      corsHeaders
    );
  }

  return jsonResponse(
    {
      ok: true,
      reusedExistingLink: false,
      order: buildPublicOrderDto(updatedOrder),
    },
    corsHeaders
  );
});
