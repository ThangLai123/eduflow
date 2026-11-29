// ==============================================================================
// EDUFLOW V2 – PHASE 05D.1 – NATIVE DENO BACKEND UNIT TESTS (NO LIVE API CALLS)
// Run: deno test supabase/functions/_shared/payment/payosClient_test.ts
// ==============================================================================

import {
  buildPayosCreatePaymentSignature,
  canonicalizePayosData,
  derivePayosEventId,
  formatPayosTransferDescription,
  isPayosTestWebhook,
  isValidPayosCurrency,
  parsePayosDateTimeToIso,
  PayosHttpClient,
  sanitizePayosPayload,
  verifyPayosWebhookSignature,
} from './payosClient.ts';
import { buildPaymentCorsHeaders } from './cors.ts';

function assertEquals<T>(actual: T, expected: T, msg = ''): void {
  if (actual !== expected) {
    throw new Error(`Assertion failed ${msg}: expected ${String(expected)}, got ${String(actual)}`);
  }
}

Deno.test('payOS official webhook HMAC-SHA256 vector matches and rejects tampered payloads', async () => {
  const checksumKey = '1a54716c8f0efb2744fb28b6e38b25da7f67a925d98bc1c18bd8faaecadd7675';
  const payload = {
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

  const valid = await verifyPayosWebhookSignature(payload, checksumKey);
  assertEquals(valid.valid, true, 'official signature');
  assertEquals(isPayosTestWebhook(payload.data), true, 'official test webhook');

  const tampered = await verifyPayosWebhookSignature(
    { ...payload, data: { ...payload.data, amount: 99000 } },
    checksumKey
  );
  assertEquals(tampered.valid, false, 'tampered amount rejected');

  const missingSig = await verifyPayosWebhookSignature({ ...payload, signature: '' }, checksumKey);
  assertEquals(missingSig.valid, false, 'missing signature rejected');
});

Deno.test('test webhook guard does not falsely ignore non-sample orderCode 123 and enforces VND', () => {
  assertEquals(
    isPayosTestWebhook({ orderCode: 123, paymentLinkId: 'real_link', description: 'EDF20261125' }),
    false
  );
  assertEquals(isValidPayosCurrency({ currency: 'VND' }), true);
  assertEquals(isValidPayosCurrency({ currency: 'USD' }), false);
  assertEquals(canonicalizePayosData({ b: null, a: 99000 }), 'a=99000&b=');
  assertEquals(parsePayosDateTimeToIso('2026-11-25 18:25:00'), '2026-11-25T11:25:00.000Z');
  assertEquals(derivePayosEventId({ orderCode: 99, reference: 'REF1', amount: 99000 }), 'payos:tx:99:REF1:99000');
  assertEquals(formatPayosTransferDescription('EDF-20261125-ABC123').length <= 25, true);
  const red = sanitizePayosPayload({ signature: 'secret', amount: 99000 });
  assertEquals(red.signature, '[REDACTED]');
});

Deno.test('PayosHttpClient signs createPaymentLink and CORS restricts origins properly', async () => {
  const sig = await buildPayosCreatePaymentSignature(
    {
      amount: 99000,
      cancelUrl: 'https://eduflow-sepia-two.vercel.app/?payment_order=1',
      description: 'EDF2026112501',
      orderCode: 261125100001,
      returnUrl: 'https://eduflow-sepia-two.vercel.app/?payment_order=1',
    },
    'mock_checksum_key_999'
  );
  assertEquals(sig.length, 64);

  const client = new PayosHttpClient({
    clientId: 'cid',
    apiKey: 'akey',
    checksumKey: 'mock_checksum_key_999',
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          code: '00',
          desc: 'success',
          data: {
            paymentLinkId: 'plink_1',
            orderCode: 261125100001,
            amount: 99000,
            status: 'PENDING',
            checkoutUrl: 'https://pay.payos.vn/web/plink_1',
            qrCode: '000201010212',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      ),
  });
  const res = await client.createPaymentLink({
    orderCode: 261125100001,
    amount: 99000,
    description: 'EDF2026112501',
    returnUrl: 'https://eduflow-sepia-two.vercel.app/?payment_order=1',
    cancelUrl: 'https://eduflow-sepia-two.vercel.app/?payment_order=1',
  });
  assertEquals(res.amount, 99000);
  assertEquals(res.paymentLinkId, 'plink_1');

  const corsAllowed = buildPaymentCorsHeaders(
    'https://eduflow-sepia-two.vercel.app',
    'https://eduflow-sepia-two.vercel.app,http://localhost:5175'
  );
  assertEquals(corsAllowed['Access-Control-Allow-Origin'], 'https://eduflow-sepia-two.vercel.app');

  const corsUntrusted = buildPaymentCorsHeaders(
    'https://evil.example.com',
    'https://eduflow-sepia-two.vercel.app,http://localhost:5175'
  );
  assertEquals(corsUntrusted['Access-Control-Allow-Origin'], 'https://eduflow-sepia-two.vercel.app');
});
