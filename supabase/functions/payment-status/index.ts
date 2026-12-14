// ==============================================================================
// EDUFLOW V2 – PHASE 05B – EDGE FUNCTION: payment-status
// FILE: supabase/functions/payment-status/index.ts
// ==============================================================================
// - Giáo viên tra cứu trạng thái xác thực phía máy chủ của đơn hàng thuộc chính mình.
// - Admin tra cứu & kích hoạt đối soát lại trực tiếp với payOS API (`forceSync = true`).
// - Khi payOS trả `PAID`: ghi nhận qua `rpc_record_verified_payment_event` (idempotent).
// - TUYỆT ĐỐI không tin query param URL từ frontend; không tự kích hoạt gói ở Phase 05B.
// ==============================================================================

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import {
  derivePayosEventId,
  parsePayosDateTimeToIso,
  PayosHttpClient,
  sanitizePayosPayload,
} from '../_shared/payment/payosClient.ts';
import { buildPaymentCorsHeaders } from '../_shared/payment/cors.ts';

const MAX_BODY_BYTES = 4 * 1024;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function makeJsonResponse(corsHeaders: Record<string, string>) {
  return (payload: Record<string, unknown>, status = 200): Response =>
    new Response(JSON.stringify(payload), {
      status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
    });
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
    activation_attempts: row.activation_attempts ?? 0,
    activation_error_code: row.activation_error_code ?? null,
    reconciliation_status: row.reconciliation_status ?? 'none',
    refund_status: row.refund_status ?? 'none',
    failure_code: row.failure_code ?? null,
    reconciliation_note: row.reconciliation_note ?? null,
    verified_at: row.verified_at ?? null,
    paid_at: row.paid_at ?? null,
    cancelled_at: row.cancelled_at ?? null,
    expires_at: row.expires_at,
    created_at: row.created_at,
    subscription_scope: row.subscription_scope ?? snap.subscription_scope ?? 'personal',
    seat_limit: row.seat_limit ?? snap.seat_limit ?? 1,
    group_id: row.group_id ?? null,
    plan_snapshot: snap,
  };
}

serve(async (req: Request) => {
  const corsHeaders = buildPaymentCorsHeaders(
    req.headers.get('Origin'),
    Deno.env.get('ALLOWED_ORIGINS')
  );
  const jsonResponse = makeJsonResponse(corsHeaders);

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, errorCode: 'METHOD_NOT_ALLOWED', message: 'Chỉ hỗ trợ POST.' }, 405);
  }

  const rawBody = await req.text();
  if (new TextEncoder().encode(rawBody).length > MAX_BODY_BYTES) {
    return jsonResponse({ ok: false, errorCode: 'PAYLOAD_TOO_LARGE', message: 'Yêu cầu quá lớn.' }, 413);
  }

  let body: Record<string, unknown>;
  try {
    body = rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {};
  } catch {
    return jsonResponse({ ok: false, errorCode: 'INVALID_JSON', message: 'JSON không hợp lệ.' }, 400);
  }

  const orderId = typeof body.orderId === 'string' ? body.orderId.trim() : '';
  const forceSync = Boolean(body.forceSync);
  const action = typeof body.action === 'string' ? body.action.trim() : 'status';

  if (!UUID_REGEX.test(orderId)) {
    return jsonResponse({ ok: false, errorCode: 'INVALID_INPUT', message: 'Mã đơn hàng không hợp lệ.' }, 400);
  }

  const authHeader = req.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return jsonResponse({ ok: false, errorCode: 'UNAUTHENTICATED', message: 'Thiếu token đăng nhập.' }, 401);
  }
  const jwt = authHeader.slice('Bearer '.length).trim();

  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') || '';
  const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';

  if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceKey) {
    return jsonResponse({ ok: false, errorCode: 'SERVER_CONFIG_ERROR', message: 'Thiếu cấu hình máy chủ.' }, 500);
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
    return jsonResponse({ ok: false, errorCode: 'UNAUTHENTICATED', message: 'Phiên đăng nhập không hợp lệ.' }, 401);
  }

  // Kiểm tra quyền Admin (nếu có) qua RPC public.is_admin()
  const { data: isAdminFlag } = await userClient.rpc('is_admin');
  const isAdmin = Boolean(isAdminFlag);

  const { data: orderRow, error: orderError } = await serviceClient
    .from('payment_orders')
    .select('*')
    .eq('id', orderId)
    .single();

  if (orderError || !orderRow) {
    return jsonResponse({ ok: false, errorCode: 'ORDER_NOT_FOUND', message: 'Không tìm thấy đơn hàng.' }, 404);
  }

  if (!isAdmin && orderRow.user_id !== user.id) {
    return jsonResponse(
      { ok: false, errorCode: 'FORBIDDEN', message: 'Bạn không có quyền xem đơn hàng này.' },
      403
    );
  }

  let currentOrder = orderRow as Record<string, unknown>;
  let syncedFromProvider = false;
  let providerStatus: string | null = null;
  let activationResult: Record<string, unknown> | null = null;

  // Luồng Admin yêu cầu kích hoạt lại (Phase 05C): Backend tự kiểm tra đơn đã paid & matched trong DB
  if (action === 'retry_activation') {
    if (!isAdmin) {
      return jsonResponse(
        { ok: false, errorCode: 'ADMIN_REQUIRED', message: 'Chỉ Quản trị viên mới được yêu cầu kích hoạt lại.' },
        403
      );
    }

    const { data: retryRes, error: retryErr } = await serviceClient.rpc(
      'rpc_retry_subscription_activation',
      {
        p_order_id: currentOrder.id,
        p_actor_type: 'admin',
        p_actor_user_id: user.id,
      }
    );

    if (retryErr) {
      return jsonResponse(
        { ok: false, errorCode: 'RETRY_ACTIVATION_FAILED', message: retryErr.message || 'Lỗi khi thử kích hoạt lại.' },
        500
      );
    }

    activationResult =
      retryRes && typeof retryRes === 'object' ? (retryRes as Record<string, unknown>) : null;

    const { data: refreshedAfterRetry } = await serviceClient
      .from('payment_orders')
      .select('*')
      .eq('id', currentOrder.id)
      .single();
    if (refreshedAfterRetry) {
      currentOrder = refreshedAfterRetry as Record<string, unknown>;
    }

    return jsonResponse({
      ok: true,
      syncedFromProvider: false,
      providerStatus: null,
      activationResult,
      order: buildPublicOrderDto(currentOrder),
    });
  }

  // Mục XXI: Cờ PAYMENTS_ENABLED=false CHỈ chặn tạo giao dịch mới, KHÔNG khóa đối soát/phục hồi giao dịch đã phát sinh!
  const payosClientId = Deno.env.get('PAYOS_CLIENT_ID') || '';
  const payosApiKey = Deno.env.get('PAYOS_API_KEY') || '';
  const payosChecksumKey = Deno.env.get('PAYOS_CHECKSUM_KEY') || '';

  const canSyncWithPayos =
    forceSync &&
    Boolean(payosClientId && payosApiKey && payosChecksumKey) &&
    Boolean(currentOrder.provider_order_code) &&
    (isAdmin || currentOrder.status === 'pending');

  if (canSyncWithPayos) {
    try {
      const payosClient = new PayosHttpClient({
        clientId: payosClientId,
        apiKey: payosApiKey,
        checksumKey: payosChecksumKey,
      });

      const info = await payosClient.getPaymentLinkInfo(Number(currentOrder.provider_order_code));
      syncedFromProvider = true;
      providerStatus = info.status;

      if (info.status === 'PAID' && info.amountPaid > 0) {
        const latestTx = info.transactions[0];
        const eventData: Record<string, unknown> = {
          orderCode: info.orderCode,
          paymentLinkId: info.paymentLinkId,
          amount: info.amountPaid,
          reference: latestTx?.reference ?? `SYNC_${info.orderCode}`,
          transactionDateTime: latestTx?.transactionDateTime ?? null,
        };
        const eventId = derivePayosEventId(eventData);

        await serviceClient.rpc('rpc_record_verified_payment_event', {
          p_provider: 'payos',
          p_provider_event_id: eventId,
          p_event_type: isAdmin ? 'admin.reconcile_status' : 'payos.status_sync',
          p_provider_order_code: info.orderCode,
          p_payment_link_id: info.paymentLinkId || null,
          p_provider_tx_id: latestTx?.reference ?? null,
          p_paid_amount_vnd: info.amountPaid,
          p_paid_at: parsePayosDateTimeToIso(latestTx?.transactionDateTime),
          p_sanitized_payload: sanitizePayosPayload({
            source: isAdmin ? 'admin_reconcile' : 'teacher_status_sync',
            status: info.status,
            orderCode: info.orderCode,
            paymentLinkId: info.paymentLinkId,
            amount: info.amount,
            amountPaid: info.amountPaid,
          }),
        });
      } else if (info.status === 'CANCELLED' && currentOrder.status === 'pending') {
        await serviceClient
          .from('payment_orders')
          .update({ status: 'cancelled', cancelled_at: new Date().toISOString() })
          .eq('id', currentOrder.id)
          .eq('status', 'pending');
      } else if (info.status === 'EXPIRED' && currentOrder.status === 'pending') {
        await serviceClient
          .from('payment_orders')
          .update({ status: 'expired' })
          .eq('id', currentOrder.id)
          .eq('status', 'pending');
      }

      const { data: refreshed } = await serviceClient
        .from('payment_orders')
        .select('*')
        .eq('id', currentOrder.id)
        .single();
      if (refreshed) {
        currentOrder = refreshed as Record<string, unknown>;
      }
    } catch {
      syncedFromProvider = false;
    }
  }

  // Phase 05C: Tự động hoàn tất kích hoạt an toàn nếu đơn đã paid & đang pending_activation (idempotent)
  if (
    currentOrder.status === 'paid' &&
    currentOrder.activation_status === 'pending_activation'
  ) {
    const { data: actRes } = await serviceClient.rpc('rpc_retry_subscription_activation', {
      p_order_id: currentOrder.id,
      p_actor_type: isAdmin ? 'admin' : 'system',
      p_actor_user_id: isAdmin ? user.id : null,
    });
    if (actRes && typeof actRes === 'object') {
      activationResult = actRes as Record<string, unknown>;
    }
    const { data: refreshedAfterAct } = await serviceClient
      .from('payment_orders')
      .select('*')
      .eq('id', currentOrder.id)
      .single();
    if (refreshedAfterAct) {
      currentOrder = refreshedAfterAct as Record<string, unknown>;
    }
  }

  return jsonResponse({
    ok: true,
    syncedFromProvider,
    providerStatus,
    activationResult,
    order: buildPublicOrderDto(currentOrder),
  });
});
