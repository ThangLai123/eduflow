import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildPayosCreatePaymentSignature,
  canonicalizePayosData,
  derivePayosEventId,
  formatPayosTransferDescription,
  isPayosTestWebhook,
  parsePayosDateTimeToIso,
  PayosHttpClient,
  sanitizePayosPayload,
  verifyPayosWebhookSignature,
} from '../../../supabase/functions/_shared/payment/payosClient';
import {
  fetchPaymentOrderStatus,
  initiatePayosCheckout,
  readPaymentOrderIdFromUrl,
} from '../../services/paymentOrderService';

const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');

describe('Phase 05B – payOS Cryptography, Webhook Signature & Provider Client', () => {
  it('matches official payOS documentation webhook HMAC-SHA256 test vector', async () => {
    const officialPayload = {
      code: '00',
      desc: 'success',
      success: true,
      data: {
        orderCode: 123,
        amount: 3000,
        description: 'VQRIO123',
        accountNumber: '12345678',
        reference: 'TF230204212323',
        transactionDateTime: '2023-02-04 18:25:00',
        currency: 'VND',
        paymentLinkId: '124c33293c43417ab7879e14c8d9eb18',
        code: '00',
        desc: 'Thành công',
        counterAccountBankId: '',
        counterAccountBankName: '',
        counterAccountName: '',
        counterAccountNumber: '',
        virtualAccountName: '',
        virtualAccountNumber: '',
      },
      signature: '412e915d2871504ed31be63c8f62a149a4410d34c4c42affc9006ef9917eaa03',
    };
    const officialTestChecksumKey =
      '1a54716c8f0efb2744fb28b6e38b25da7f67a925d98bc1c18bd8faaecadd7675';

    const verified = await verifyPayosWebhookSignature(officialPayload, officialTestChecksumKey);
    expect(verified.valid).toBe(true);
    expect(isPayosTestWebhook(officialPayload.data)).toBe(true);

    // Sửa 1 đồng trong payload -> chữ ký phải bị từ chối ngay
    const tampered = {
      ...officialPayload,
      data: { ...officialPayload.data, amount: 3001 },
    };
    const rejected = await verifyPayosWebhookSignature(tampered, officialTestChecksumKey);
    expect(rejected.valid).toBe(false);
    expect(rejected.reason).toBe('SIGNATURE_MISMATCH');

    // Thiếu chữ ký -> từ chối
    const missingSig = await verifyPayosWebhookSignature(
      { ...officialPayload, signature: '' },
      officialTestChecksumKey
    );
    expect(missingSig.valid).toBe(false);
  });

  it('canonicalizes data keys alphabetically and normalizes null/undefined to empty string', () => {
    const str = canonicalizePayosData({
      zeta: null,
      alpha: 199000,
      beta: undefined,
      gamma: 'EDF123',
    });
    expect(str).toBe('alpha=199000&beta=&gamma=EDF123&zeta=');
  });

  it('builds deterministic create-payment signature and calls payOS v2 API cleanly with mock fetch', async () => {
    const sig = await buildPayosCreatePaymentSignature(
      {
        amount: 199000,
        cancelUrl: 'https://eduflow.vn/pricing?payment_order=1',
        description: 'EDF20261125001',
        orderCode: 261125100001,
        returnUrl: 'https://eduflow.vn/pricing?payment_order=1',
      },
      'test_checksum_key_123456'
    );
    expect(sig).toMatch(/^[0-9a-f]{64}$/);

    const capturedRequests: Array<{ url: string; headers: Record<string, string>; body: unknown }> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      capturedRequests.push({
        url: String(input),
        headers: (init?.headers || {}) as Record<string, string>,
        body: init?.body ? JSON.parse(String(init.body)) : null,
      });
      return new Response(
        JSON.stringify({
          code: '00',
          desc: 'success',
          data: {
            paymentLinkId: 'plink_mock_001',
            orderCode: 261125100001,
            amount: 199000,
            status: 'PENDING',
            checkoutUrl: 'https://pay.payos.vn/web/plink_mock_001',
            qrCode: '00020101021238570010A00000072701270006970422011300012345678900208QRIBFTTA530370454061990005802VN6304ABCD',
            bin: '970422',
            accountNumber: '0001234567890',
            accountName: 'CONG TY EDUFLOW',
            description: 'EDF20261125001',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const client = new PayosHttpClient({
      clientId: 'mock-client-id',
      apiKey: 'mock-api-key',
      checksumKey: 'test_checksum_key_123456',
      fetchImpl: mockFetch,
    });

    const link = await client.createPaymentLink({
      orderCode: 261125100001,
      amount: 199000,
      description: formatPayosTransferDescription('EDF-20261125-001'),
      returnUrl: 'https://eduflow.vn/pricing?payment_order=1',
      cancelUrl: 'https://eduflow.vn/pricing?payment_order=1',
    });

    expect(link.paymentLinkId).toBe('plink_mock_001');
    expect(link.checkoutUrl).toContain('pay.payos.vn');
    expect(link.bankInfo.accountNumber).toBe('0001234567890');
    expect(capturedRequests[0].url).toBe('https://api-merchant.payos.vn/v2/payment-requests');
    expect(capturedRequests[0].headers['x-client-id']).toBe('mock-client-id');
    expect(capturedRequests[0].headers['x-api-key']).toBe('mock-api-key');
  });

  it('derives stable event ID, parses VN datetime to UTC ISO, and redacts sensitive fields', () => {
    const id1 = derivePayosEventId({
      orderCode: 261125100001,
      reference: 'FT261125999',
      amount: 199000,
    });
    const id2 = derivePayosEventId({
      orderCode: 261125100001,
      reference: 'FT261125999',
      amount: 199000,
    });
    expect(id1).toBe(id2);
    expect(id1).toBe('payos:tx:261125100001:FT261125999:199000');

    expect(parsePayosDateTimeToIso('2026-11-25 18:25:00')).toBe('2026-11-25T11:25:00.000Z');

    const sanitized = sanitizePayosPayload({
      code: '00',
      signature: 'super-secret-sig',
      nested: { apiKey: 'should-redact', amount: 199000 },
    });
    expect(sanitized.signature).toBe('[REDACTED]');
    expect((sanitized.nested as Record<string, unknown>).apiKey).toBe('[REDACTED]');
    expect((sanitized.nested as Record<string, unknown>).amount).toBe(199000);
  });
});

describe('Phase 05B – Frontend Checkout, URL Safety & Static Security Guards', () => {
  it('reads ONLY valid UUID payment_order from URL and ignores spoofed status=PAID params', () => {
    const validUuid = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    expect(readPaymentOrderIdFromUrl(`?payment_order=${validUuid}&status=PAID&code=00`)).toBe(
      validUuid
    );
    expect(readPaymentOrderIdFromUrl('?status=PAID&code=00')).toBeNull();
    expect(readPaymentOrderIdFromUrl('?payment_order=not-a-uuid&status=PAID')).toBeNull();
  });

  it('invokes payment-checkout without sending amount and maps PAYMENTS_DISABLED cleanly', async () => {
    let capturedBody: Record<string, unknown> | null = null;
    const mockClient = {
      auth: {
        getSession: async () => ({
          data: { session: { user: { id: '11111111-1111-4111-8111-111111111111' } } },
          error: null,
        }),
      },
      functions: {
        invoke: async (fnName: string, options: { body: Record<string, unknown> }) => {
          capturedBody = options.body;
          if (fnName === 'payment-checkout') {
            return {
              data: {
                ok: false,
                errorCode: 'PAYMENTS_DISABLED',
                message: 'Cổng thanh toán payOS đang tắt.',
              },
              error: null,
            };
          }
          return {
            data: {
              ok: true,
              syncedFromProvider: false,
              order: {
                id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
                order_code: 'EDF-20261125-001',
                plan_code: 'basic',
                plan_name: 'EduFlow BASIC',
                billing_cycle: 'quarterly',
                duration_months: 3,
                amount_vnd: 199000,
                paid_amount_vnd: 199000,
                currency: 'VND',
                provider: 'payos',
                provider_order_code: 261125100001,
                status: 'paid',
                activation_status: 'pending_activation',
                reconciliation_status: 'matched',
                expires_at: '2026-11-26T00:00:00Z',
                created_at: '2026-11-25T00:00:00Z',
              },
            },
            error: null,
          };
        },
      },
    };

    const disabledRes = await initiatePayosCheckout(
      { planCode: 'basic', billingCycle: 'quarterly' },
      mockClient as never
    );
    expect(disabledRes.ok).toBe(false);
    if (!disabledRes.ok) {
      expect(disabledRes.errorCode).toBe('PAYMENTS_DISABLED');
    }
    expect(capturedBody).not.toHaveProperty('amount');
    expect(capturedBody).not.toHaveProperty('amount_vnd');
    expect(capturedBody).not.toHaveProperty('user_id');

    const statusRes = await fetchPaymentOrderStatus('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', {
      forceSync: true,
      customClient: mockClient as never,
    });
    expect(statusRes.ok).toBe(true);
    if (statusRes.ok) {
      expect(statusRes.data.status).toBe('paid');
      expect(statusRes.data.activationStatus).toBe('pending_activation');
      expect(statusRes.data.reconciliationStatus).toBe('matched');
    }
  });

  it('verifies Migration 09 & Edge Functions enforce service_role, HMAC verification, and Phase 05B boundaries', () => {
    const mig09 = fs.readFileSync(
      path.join(REPO_ROOT, 'supabase/migrations/20261125_09_v2_payos_payment_integration.sql'),
      'utf8'
    );
    expect(mig09).toContain('rpc_next_payos_order_code');
    expect(mig09).toContain('rpc_record_verified_payment_event');
    expect(mig09).toContain('GRANT EXECUTE ON FUNCTION public.rpc_record_verified_payment_event');
    expect(mig09).toContain('TO service_role');
    expect(mig09).toContain("v_next_activation := 'pending_activation'");
    expect(mig09).toContain("v_next_recon := 'amount_mismatch'");
    expect(mig09).toContain("v_next_recon := 'late_payment'");
    expect(mig09).toContain("v_next_recon := 'cancelled_order_paid'");

    const webhookFn = fs.readFileSync(
      path.join(REPO_ROOT, 'supabase/functions/payment-webhook/index.ts'),
      'utf8'
    );
    expect(webhookFn).toContain('verifyPayosWebhookSignature');
    expect(webhookFn).toContain('isPayosTestWebhook');
    expect(webhookFn).toContain('rpc_record_verified_payment_event');

    const checkoutFn = fs.readFileSync(
      path.join(REPO_ROOT, 'supabase/functions/payment-checkout/index.ts'),
      'utf8'
    );
    expect(checkoutFn).toContain("Deno.env.get('PAYMENTS_ENABLED') === 'true'");
    expect(checkoutFn).toContain('rpc_next_payos_order_code');
    expect(checkoutFn).toContain(".is('provider_order_code', null)");
    expect(checkoutFn).toContain("Deno.env.get('ALLOWED_ORIGINS')");
    expect(checkoutFn).toContain("Deno.env.get('PAYMENT_RETURN_URL')");

    const qrUi = fs.readFileSync(
      path.join(REPO_ROOT, 'src/components/subscription/PayosQrCheckoutPanel.tsx'),
      'utf8'
    );
    expect(qrUi).toContain('min-h-[44px]');
    expect(qrUi).not.toContain('PAYOS_API_KEY');
    expect(qrUi).not.toContain('PAYOS_CHECKSUM_KEY');
  });
});
