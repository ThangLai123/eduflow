// ==============================================================================
// EDUFLOW V2 – PHASE 05B – PAYOS v2 CLIENT & WEBHOOK SIGNATURE VERIFICATION
// FILE: supabase/functions/_shared/payment/payosClient.ts
// ==============================================================================
// - Tuân thủ tài liệu chính thức payOS Merchant API v2 (https://api-merchant.payos.vn).
// - Dùng chuẩn Web Crypto (`crypto.subtle`) — chạy độc lập không phụ thuộc SDK ngoài,
//   tương thích cả Deno (Supabase Edge Functions) lẫn Node 22+ / Vitest.
// - KHÔNG log, KHÔNG hardcode bất kỳ secret nào (PAYOS_CLIENT_ID / API_KEY / CHECKSUM_KEY).
// ==============================================================================

export const PAYOS_DEFAULT_BASE_URL = 'https://api-merchant.payos.vn';
export const PAYOS_DEFAULT_TIMEOUT_MS = 15_000;

export interface PayosBankInfo {
  bin: string | null;
  accountNumber: string | null;
  accountName: string | null;
  transferDescription: string | null;
}

export interface PayosCreatePaymentParams {
  orderCode: number;
  amount: number;
  description: string;
  returnUrl: string;
  cancelUrl: string;
  buyerName?: string;
  buyerEmail?: string;
  expiredAt?: number; // Unix timestamp (seconds)
  items?: Array<{ name: string; quantity: number; price: number }>;
}

export interface PayosPaymentLinkResult {
  paymentLinkId: string;
  orderCode: number;
  amount: number;
  status: string;
  checkoutUrl: string;
  qrCode: string;
  bankInfo: PayosBankInfo;
}

export interface PayosPaymentTransaction {
  reference: string | null;
  amount: number;
  accountNumber: string | null;
  description: string | null;
  transactionDateTime: string | null;
  counterAccountBankId: string | null;
  counterAccountBankName: string | null;
  counterAccountName: string | null;
  counterAccountNumber: string | null;
}

export interface PayosPaymentInfoResult {
  paymentLinkId: string;
  orderCode: number;
  amount: number;
  amountPaid: number;
  amountRemaining: number;
  status: 'PENDING' | 'PAID' | 'PROCESSING' | 'CANCELLED' | 'EXPIRED' | string;
  createdAt: string | null;
  transactions: PayosPaymentTransaction[];
}

export interface PayosWebhookPayload {
  code?: string;
  desc?: string;
  success?: boolean;
  data?: Record<string, unknown>;
  signature?: string;
}

export interface PayosSignatureVerifyResult {
  valid: boolean;
  reason?: string;
}

function sortObjectDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => sortObjectDeep(item));
  }
  if (value !== null && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(obj).sort()) {
      sorted[key] = sortObjectDeep(obj[key]);
    }
    return sorted;
  }
  return value;
}

/**
 * Chuẩn hóa đối tượng `data` của payOS webhook theo thứ tự alphabet của key:
 * `key1=value1&key2=value2...` (null / undefined / "null" / "undefined" -> chuỗi rỗng).
 */
export function canonicalizePayosData(data: Record<string, unknown>): string {
  const sortedKeys = Object.keys(data).sort();
  return sortedKeys
    .map((key) => {
      const raw = data[key];
      let normalized = '';
      if (raw === null || raw === undefined || raw === 'null' || raw === 'undefined') {
        normalized = '';
      } else if (typeof raw === 'object') {
        normalized = JSON.stringify(sortObjectDeep(raw));
      } else {
        normalized = String(raw);
      }
      return `${key}=${normalized}`;
    })
    .join('&');
}

function bytesToHexLower(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export async function computeHmacSha256Hex(message: string, secretKey: string): Promise<string> {
  const encoder = new TextEncoder();
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secretKey),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuffer = await crypto.subtle.sign('HMAC', cryptoKey, encoder.encode(message));
  return bytesToHexLower(new Uint8Array(sigBuffer));
}

/**
 * So sánh chuỗi hex hằng số thời gian để giảm nguy cơ timing side-channel.
 */
export function constantTimeEqualHex(a: string, b: string): boolean {
  const normA = a.trim().toLowerCase();
  const normB = b.trim().toLowerCase();
  if (normA.length === 0 || normA.length !== normB.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < normA.length; i += 1) {
    diff |= normA.charCodeAt(i) ^ normB.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Ký yêu cầu tạo link thanh toán payOS v2 (`POST /v2/payment-requests`).
 * Chuỗi ký theo thứ tự alphabet bắt buộc của payOS:
 * `amount=$amount&cancelUrl=$cancelUrl&description=$description&orderCode=$orderCode&returnUrl=$returnUrl`
 */
export async function buildPayosCreatePaymentSignature(
  params: {
    amount: number;
    cancelUrl: string;
    description: string;
    orderCode: number;
    returnUrl: string;
  },
  checksumKey: string
): Promise<string> {
  const payload =
    `amount=${Math.round(params.amount)}` +
    `&cancelUrl=${params.cancelUrl}` +
    `&description=${params.description}` +
    `&orderCode=${Math.trunc(params.orderCode)}` +
    `&returnUrl=${params.returnUrl}`;
  return computeHmacSha256Hex(payload, checksumKey);
}

/**
 * Xác minh chữ ký HMAC-SHA256 của payOS Webhook trước khi thực hiện bất kỳ thao tác DB nào.
 */
export async function verifyPayosWebhookSignature(
  payload: PayosWebhookPayload | null | undefined,
  checksumKey: string
): Promise<PayosSignatureVerifyResult> {
  if (!checksumKey || checksumKey.trim().length < 8) {
    return { valid: false, reason: 'CHECKSUM_KEY_MISSING' };
  }
  if (!payload || typeof payload !== 'object') {
    return { valid: false, reason: 'INVALID_PAYLOAD' };
  }
  if (!payload.data || typeof payload.data !== 'object' || Array.isArray(payload.data)) {
    return { valid: false, reason: 'MISSING_DATA_OBJECT' };
  }
  if (typeof payload.signature !== 'string' || !/^[0-9a-fA-F]{64}$/.test(payload.signature.trim())) {
    return { valid: false, reason: 'INVALID_SIGNATURE_FORMAT' };
  }

  const canonical = canonicalizePayosData(payload.data);
  const expected = await computeHmacSha256Hex(canonical, checksumKey.trim());
  const matched = constantTimeEqualHex(expected, payload.signature);
  return matched ? { valid: true } : { valid: false, reason: 'SIGNATURE_MISMATCH' };
}

/**
 * Nhận diện webhook kiểm thử chuẩn của payOS khi chủ dự án lưu URL webhook trên dashboard.
 * Theo Mục XXI (Phase 05C): KHÔNG chỉ dựa vào orderCode === 123 đơn lẻ mà phải khớp đồng thời
 * điều kiện dữ liệu mẫu của payOS (`paymentLinkId` mẫu hoặc mô tả `VQRIO123`), tránh nhầm đơn thật.
 */
export function isPayosTestWebhook(data: Record<string, unknown> | null | undefined): boolean {
  if (!data) return false;
  const orderCode = Number(data.orderCode);
  const paymentLinkId = typeof data.paymentLinkId === 'string' ? data.paymentLinkId.trim() : '';
  const description = typeof data.description === 'string' ? data.description.trim().toUpperCase() : '';
  if (paymentLinkId === '124c33293c43417ab7879e14c8d9eb18') {
    return orderCode === 123 || description === 'VQRIO123';
  }
  return orderCode === 123 && description === 'VQRIO123';
}

/**
 * Xác minh đơn vị tiền tệ webhook từ payOS phải là VND (chặn sai lệch tiền tệ).
 */
export function isValidPayosCurrency(data: Record<string, unknown> | null | undefined): boolean {
  if (!data) return false;
  if (data.currency === undefined || data.currency === null || data.currency === '') return true;
  return String(data.currency).trim().toUpperCase() === 'VND';
}

/**
 * Tạo định danh sự kiện ổn định để chống xử lý trùng webhook / đối soát lặp.
 */
export function derivePayosEventId(data: Record<string, unknown>): string {
  const reference = typeof data.reference === 'string' ? data.reference.trim() : '';
  const paymentLinkId = typeof data.paymentLinkId === 'string' ? data.paymentLinkId.trim() : '';
  const orderCode = data.orderCode !== undefined && data.orderCode !== null ? String(data.orderCode) : '';
  const amount = data.amount !== undefined && data.amount !== null ? String(Math.round(Number(data.amount))) : '0';

  if (reference) {
    return `payos:tx:${orderCode}:${reference}:${amount}`;
  }
  if (paymentLinkId) {
    return `payos:link:${paymentLinkId}:${orderCode}:${amount}`;
  }
  const txTime = typeof data.transactionDateTime === 'string' ? data.transactionDateTime.trim() : 'unknown';
  return `payos:evt:${orderCode}:${amount}:${txTime}`;
}

/**
 * Chuẩn hóa chuỗi thời gian payOS (thường ở múi giờ VN `YYYY-MM-DD HH:mm:ss`) sang ISO UTC.
 */
export function parsePayosDateTimeToIso(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const trimmed = value.trim();
  // Định dạng phổ biến của payOS: "2023-02-04 18:25:00" (giờ Việt Nam UTC+7)
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(trimmed)) {
    const dt = new Date(trimmed.replace(' ', 'T') + '+07:00');
    return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
  }
  const dt = new Date(trimmed);
  return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
}

const SENSITIVE_KEY_PATTERN = /(signature|checksum|secret|apikey|api_key|client_id|clientid|authorization|token|password)/i;

/**
 * Lọc bỏ mọi trường nhạy cảm trước khi lưu `payment_events.sanitized_payload` hoặc log.
 */
export function sanitizePayosPayload(input: unknown): Record<string, unknown> {
  const cleanValue = (val: unknown): unknown => {
    if (Array.isArray(val)) return val.map((item) => cleanValue(item));
    if (val !== null && typeof val === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
        if (SENSITIVE_KEY_PATTERN.test(k)) {
          out[k] = '[REDACTED]';
        } else {
          out[k] = cleanValue(v);
        }
      }
      return out;
    }
    return val;
  };
  const result = cleanValue(input);
  return result !== null && typeof result === 'object' && !Array.isArray(result)
    ? (result as Record<string, unknown>)
    : {};
}

/**
 * Tạo nội dung chuyển khoản chuẩn payOS (<= 25 ký tự ASCII không dấu) để tương thích mọi ngân hàng VietQR.
 */
export function formatPayosTransferDescription(orderCode: string): string {
  const cleaned = orderCode.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  const base = cleaned.startsWith('EDF') ? cleaned : `EDF${cleaned}`;
  return base.slice(0, 25);
}

export class PayosApiError extends Error {
  readonly code: string;
  readonly httpStatus: number;

  constructor(message: string, code: string, httpStatus: number) {
    super(message);
    this.name = 'PayosApiError';
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export interface PayosHttpClientConfig {
  clientId: string;
  apiKey: string;
  checksumKey: string;
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export class PayosHttpClient {
  private readonly clientId: string;
  private readonly apiKey: string;
  private readonly checksumKey: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(config: PayosHttpClientConfig) {
    this.clientId = config.clientId.trim();
    this.apiKey = config.apiKey.trim();
    this.checksumKey = config.checksumKey.trim();
    this.baseUrl = (config.baseUrl || PAYOS_DEFAULT_BASE_URL).replace(/\/+$/, '');
    this.timeoutMs = config.timeoutMs ?? PAYOS_DEFAULT_TIMEOUT_MS;
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  private async requestJson<T>(path: string, init: RequestInit): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        ...init,
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'x-client-id': this.clientId,
          'x-api-key': this.apiKey,
          ...(init.headers || {}),
        },
      });

      const body = (await response.json().catch(() => null)) as
        | { code?: string; desc?: string; data?: T }
        | null;

      if (!response.ok || !body || body.code !== '00' || !body.data) {
        const errCode = body?.code || `HTTP_${response.status}`;
        const errDesc = body?.desc || `payOS trả lỗi HTTP ${response.status}`;
        throw new PayosApiError(errDesc, errCode, response.status);
      }

      return body.data;
    } catch (err) {
      if (err instanceof PayosApiError) throw err;
      if (err instanceof Error && err.name === 'AbortError') {
        throw new PayosApiError('Hết thời gian kết nối tới cổng thanh toán payOS.', 'PAYOS_TIMEOUT', 504);
      }
      throw new PayosApiError(
        err instanceof Error ? err.message : 'Lỗi kết nối tới cổng thanh toán payOS.',
        'PAYOS_NETWORK_ERROR',
        502
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async createPaymentLink(params: PayosCreatePaymentParams): Promise<PayosPaymentLinkResult> {
    const safeOrderCode = Math.trunc(params.orderCode);
    const safeAmount = Math.round(params.amount);

    if (!Number.isSafeInteger(safeOrderCode) || safeOrderCode <= 0) {
      throw new PayosApiError('Mã orderCode gửi sang payOS không hợp lệ.', 'INVALID_ORDER_CODE', 400);
    }
    if (!Number.isFinite(safeAmount) || safeAmount <= 0) {
      throw new PayosApiError('Số tiền thanh toán phải là số nguyên dương (VND).', 'INVALID_AMOUNT', 400);
    }

    const description = params.description.trim().slice(0, 25);
    const signature = await buildPayosCreatePaymentSignature(
      {
        amount: safeAmount,
        cancelUrl: params.cancelUrl,
        description,
        orderCode: safeOrderCode,
        returnUrl: params.returnUrl,
      },
      this.checksumKey
    );

    const requestBody: Record<string, unknown> = {
      orderCode: safeOrderCode,
      amount: safeAmount,
      description,
      cancelUrl: params.cancelUrl,
      returnUrl: params.returnUrl,
      signature,
    };
    if (params.buyerName) requestBody.buyerName = params.buyerName.slice(0, 120);
    if (params.buyerEmail) requestBody.buyerEmail = params.buyerEmail.slice(0, 120);
    if (params.expiredAt) requestBody.expiredAt = Math.trunc(params.expiredAt);
    if (params.items && params.items.length > 0) requestBody.items = params.items;

    const data = await this.requestJson<Record<string, unknown>>('/v2/payment-requests', {
      method: 'POST',
      body: JSON.stringify(requestBody),
    });

    return {
      paymentLinkId: String(data.paymentLinkId || ''),
      orderCode: Number(data.orderCode ?? safeOrderCode),
      amount: Math.round(Number(data.amount ?? safeAmount)),
      status: String(data.status || 'PENDING'),
      checkoutUrl: String(data.checkoutUrl || ''),
      qrCode: String(data.qrCode || ''),
      bankInfo: {
        bin: typeof data.bin === 'string' ? data.bin : null,
        accountNumber: typeof data.accountNumber === 'string' ? data.accountNumber : null,
        accountName: typeof data.accountName === 'string' ? data.accountName : null,
        transferDescription: typeof data.description === 'string' ? data.description : description,
      },
    };
  }

  async getPaymentLinkInfo(orderCodeOrLinkId: number | string): Promise<PayosPaymentInfoResult> {
    const idSegment = encodeURIComponent(String(orderCodeOrLinkId));
    const data = await this.requestJson<Record<string, unknown>>(`/v2/payment-requests/${idSegment}`, {
      method: 'GET',
    });

    const rawTxs = Array.isArray(data.transactions) ? (data.transactions as Record<string, unknown>[]) : [];
    const transactions: PayosPaymentTransaction[] = rawTxs.map((tx) => ({
      reference: typeof tx.reference === 'string' ? tx.reference : null,
      amount: Math.round(Number(tx.amount ?? 0)),
      accountNumber: typeof tx.accountNumber === 'string' ? tx.accountNumber : null,
      description: typeof tx.description === 'string' ? tx.description : null,
      transactionDateTime: typeof tx.transactionDateTime === 'string' ? tx.transactionDateTime : null,
      counterAccountBankId: typeof tx.counterAccountBankId === 'string' ? tx.counterAccountBankId : null,
      counterAccountBankName: typeof tx.counterAccountBankName === 'string' ? tx.counterAccountBankName : null,
      counterAccountName: typeof tx.counterAccountName === 'string' ? tx.counterAccountName : null,
      counterAccountNumber: typeof tx.counterAccountNumber === 'string' ? tx.counterAccountNumber : null,
    }));

    return {
      paymentLinkId: String(data.id || data.paymentLinkId || ''),
      orderCode: Number(data.orderCode ?? 0),
      amount: Math.round(Number(data.amount ?? 0)),
      amountPaid: Math.round(Number(data.amountPaid ?? 0)),
      amountRemaining: Math.round(Number(data.amountRemaining ?? 0)),
      status: String(data.status || 'PENDING'),
      createdAt: typeof data.createdAt === 'string' ? data.createdAt : null,
      transactions,
    };
  }

  async cancelPaymentLink(
    orderCodeOrLinkId: number | string,
    cancellationReason = 'Giáo viên hủy đơn chờ thanh toán'
  ): Promise<PayosPaymentInfoResult> {
    const idSegment = encodeURIComponent(String(orderCodeOrLinkId));
    const data = await this.requestJson<Record<string, unknown>>(
      `/v2/payment-requests/${idSegment}/cancel`,
      {
        method: 'POST',
        body: JSON.stringify({ cancellationReason: cancellationReason.slice(0, 200) }),
      }
    );

    return {
      paymentLinkId: String(data.id || data.paymentLinkId || ''),
      orderCode: Number(data.orderCode ?? 0),
      amount: Math.round(Number(data.amount ?? 0)),
      amountPaid: Math.round(Number(data.amountPaid ?? 0)),
      amountRemaining: Math.round(Number(data.amountRemaining ?? 0)),
      status: String(data.status || 'CANCELLED'),
      createdAt: typeof data.createdAt === 'string' ? data.createdAt : null,
      transactions: [],
    };
  }
}
