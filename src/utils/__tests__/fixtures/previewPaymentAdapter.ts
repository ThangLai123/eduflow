// Adapter thanh toán giả lập: CHỈ dùng trong test (đã chuyển khỏi mã Production).
import type {
  PaymentProviderAdapter,
  PaymentProviderCode,
  PaymentSessionRequest,
  PaymentSessionResponse,
  PaymentVerificationResult,
} from '../../../types/paymentOrder';

/**
 * Adapter giả lập CHỈ dùng cho kiểm thử cục bộ Phase 05A.
 * - KHÔNG được phép cấp gói thật hay ghi dữ liệu vào Supabase Production.
 * - Trả về trạng thái pending (không tự tạo QR ngân hàng hay giao dịch thật).
 */
export class DisabledPreviewPaymentAdapter implements PaymentProviderAdapter {
  readonly providerCode: PaymentProviderCode = 'pending_selection';

  async createPaymentRequest(req: PaymentSessionRequest): Promise<PaymentSessionResponse> {
    return {
      provider: 'pending_selection',
      providerReferenceId: `PREVIEW_${req.orderCode}`,
      checkoutUrl: null,
      qrCodePayload: null,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      isMock: true,
    };
  }

  async getTransactionStatus(orderCode: string): Promise<PaymentVerificationResult> {
    return {
      orderCode,
      providerTransactionId: null,
      status: 'pending',
      paidAmountVnd: null,
      verifiedAt: new Date().toISOString(),
    };
  }

  async cancelPaymentRequest(): Promise<{ cancelled: boolean }> {
    return { cancelled: true };
  }
}
