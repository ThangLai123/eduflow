import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Clock,
  Copy,
  ExternalLink,
  QrCode,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  isTerminalPaymentStatus,
  PAYMENT_ORDER_STATUS_META,
  type PaymentOrderRecord,
} from '../../types/paymentOrder';
import {
  cancelMyPaymentOrder,
  fetchPaymentOrderStatus,
  formatVietnamDateTime,
  formatVndAmount,
} from '../../services/paymentOrderService';

interface PayosQrCheckoutPanelProps {
  order: PaymentOrderRecord;
  onOrderUpdated: (order: PaymentOrderRecord) => void;
  onBackToSummary?: () => void;
}

const POLL_BACKOFF_MS = [5000, 6000, 8000, 10000, 12000, 15000];
const MAX_POLL_ATTEMPTS = 24;

export const PayosQrCheckoutPanel: React.FC<PayosQrCheckoutPanelProps> = ({
  order,
  onOrderUpdated,
  onBackToSummary,
}) => {
  const [checking, setChecking] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const pollAttemptRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  const bankInfo = order.bankInfo || null;
  const transferContent = bankInfo?.transferDescription || order.orderCode;
  const statusMeta = PAYMENT_ORDER_STATUS_META[order.status];

  const handleCopy = async (field: string, value: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      setTimeout(() => {
        if (mountedRef.current) setCopiedField((cur) => (cur === field ? null : cur));
      }, 2000);
    } catch {
      setErrorMessage('Trình duyệt không hỗ trợ sao chép tự động. Thầy/Cô có thể bôi đen để sao chép thủ công.');
    }
  };

  const handleCheckStatus = useCallback(
    async (forceSync: boolean, isAutoPoll = false) => {
      if (!isAutoPoll) {
        setChecking(true);
        setErrorMessage(null);
      }
      const res = await fetchPaymentOrderStatus(order.id, { forceSync });
      if (!mountedRef.current) return;
      if (!isAutoPoll) setChecking(false);

      if (!res.ok) {
        if (!isAutoPoll) setErrorMessage(res.message);
        return;
      }

      onOrderUpdated(res.data);

      if (!isAutoPoll) {
        if (res.data.status === 'pending') {
          setStatusMessage(
            'Chưa ghi nhận giao dịch chuyển khoản xác thực trên máy chủ. Nếu Thầy/Cô vừa chuyển khoản, vui lòng chờ 10–30 giây rồi bấm kiểm tra lại.'
          );
        } else {
          setStatusMessage(null);
        }
      }
    },
    [order.id, onOrderUpdated]
  );

  // Polling có backoff, tự dừng khi đơn kết thúc hoặc rời màn hình
  useEffect(() => {
    mountedRef.current = true;
    pollAttemptRef.current = 0;

    if (isTerminalPaymentStatus(order.status)) {
      return () => {
        mountedRef.current = false;
      };
    }

    const scheduleNext = () => {
      if (!mountedRef.current || pollAttemptRef.current >= MAX_POLL_ATTEMPTS) return;
      const delay = POLL_BACKOFF_MS[Math.min(pollAttemptRef.current, POLL_BACKOFF_MS.length - 1)];
      timerRef.current = setTimeout(async () => {
        pollAttemptRef.current += 1;
        await handleCheckStatus(false, true);
        scheduleNext();
      }, delay);
    };

    scheduleNext();

    return () => {
      mountedRef.current = false;
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [order.id, order.status, handleCheckStatus]);

  const handleCancelOrder = async () => {
    if (order.status !== 'pending') return;
    setCancelling(true);
    setErrorMessage(null);
    const res = await cancelMyPaymentOrder(order.id, 'Giáo viên hủy đơn từ màn hình VietQR');
    setCancelling(false);
    if (!res.ok) {
      setErrorMessage(res.message);
      return;
    }
    onOrderUpdated(res.data);
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 shadow-sm space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center shrink-0">
            <QrCode className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base sm:text-lg font-extrabold text-slate-900">
              Thanh toán chuyển khoản VietQR (payOS)
            </h3>
            <p className="text-xs text-slate-500">
              Mã đơn EduFlow: <span className="font-mono font-bold text-slate-800">{order.orderCode}</span>
              {order.providerOrderCode ? (
                <span>
                  {' '}
                  • Mã payOS: <span className="font-mono font-bold">{order.providerOrderCode}</span>
                </span>
              ) : null}
            </p>
          </div>
        </div>
        <span className={`px-3 py-1 rounded-full border text-xs font-bold ${statusMeta.badgeClass}`}>
          {statusMeta.label}
        </span>
      </div>

      {/* Nội dung chuyển khoản & liên kết payOS */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
        {/* Cột trái: Liên kết mở trang VietQR chính thức từ payOS */}
        <div className="md:col-span-5 p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col justify-between gap-4">
          <div className="space-y-2.5 text-center">
            <div className="mx-auto w-14 h-14 rounded-2xl bg-indigo-100 text-indigo-700 flex items-center justify-center">
              <QrCode className="w-8 h-8" />
            </div>
            <h4 className="text-sm font-bold text-slate-900">Mở mã VietQR chính thức từ payOS</h4>
            <p className="text-xs text-slate-600 leading-relaxed">
              Mã VietQR do cổng thanh toán payOS cấp trực tiếp theo đúng số tiền và nội dung chuyển khoản cố định của đơn hàng.
            </p>
          </div>

          <div className="space-y-2">
            {order.checkoutUrl ? (
              <a
                href={order.checkoutUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 shadow-xs active:scale-[0.99] transition"
              >
                <span>Mở trang thanh toán payOS</span>
                <ExternalLink className="w-4 h-4 shrink-0" />
              </a>
            ) : (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs text-center">
                Chưa có liên kết thanh toán từ payOS cho đơn hàng này.
              </div>
            )}

            <p className="text-[11px] text-slate-600 leading-snug text-center px-1">
              Dùng trên <strong>1 điện thoại</strong>: Mở trang payOS để tải ảnh QR vào app ngân hàng hoặc sao chép nhanh STK &amp; nội dung bên cạnh.
            </p>

            {order.qrCode && (
              <button
                type="button"
                onClick={() => void handleCopy('qr', order.qrCode || '')}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {copiedField === 'qr' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Đã sao chép chuỗi VietQR</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Sao chép chuỗi dữ liệu VietQR</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() =>
                void handleCopy(
                  'all',
                  [
                    bankInfo?.accountNumber ? `STK: ${bankInfo.accountNumber}` : '',
                    bankInfo?.accountName ? `Chu TK: ${bankInfo.accountName}` : '',
                    `So tien: ${order.amountVnd} VND`,
                    `Noi dung: ${transferContent}`,
                  ]
                    .filter(Boolean)
                    .join('\n')
                )
              }
              className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100/70 text-indigo-800 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {copiedField === 'all' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Đã sao chép toàn bộ thông tin chuyển khoản</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Chép nhanh toàn bộ STK, Số tiền &amp; Nội dung</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Cột phải: Thông tin chuyển khoản ngân hàng chi tiết */}
        <div className="md:col-span-7 p-4 rounded-xl border border-slate-200 space-y-3 text-xs sm:text-sm">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
            <span className="text-slate-500">Số tiền chính xác</span>
            <div className="flex items-center gap-2">
              <span className="text-base sm:text-lg font-extrabold text-indigo-700">
                {formatVndAmount(order.amountVnd)}
              </span>
              <button
                type="button"
                onClick={() => void handleCopy('amount', String(order.amountVnd))}
                className="min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold inline-flex items-center gap-1"
              >
                {copiedField === 'amount' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedField === 'amount' ? 'Đã chép' : 'Chép'}</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
            <span className="text-slate-500">Nội dung chuyển khoản</span>
            <div className="flex items-center gap-2">
              <span className="font-mono font-bold text-slate-900 break-all">{transferContent}</span>
              <button
                type="button"
                onClick={() => void handleCopy('desc', transferContent)}
                className="min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold inline-flex items-center gap-1"
              >
                {copiedField === 'desc' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedField === 'desc' ? 'Đã chép' : 'Chép'}</span>
              </button>
            </div>
          </div>

          {bankInfo?.accountNumber && (
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
              <span className="text-slate-500">Số tài khoản thụ hưởng</span>
              <div className="flex items-center gap-2">
                <span className="font-mono font-bold text-slate-900">{bankInfo.accountNumber}</span>
                <button
                  type="button"
                  onClick={() => void handleCopy('acc', bankInfo.accountNumber || '')}
                  className="min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold inline-flex items-center gap-1"
                >
                  {copiedField === 'acc' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedField === 'acc' ? 'Đã chép' : 'Chép'}</span>
                </button>
              </div>
            </div>
          )}

          {bankInfo?.accountName && (
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
              <span className="text-slate-500">Chủ tài khoản</span>
              <span className="font-bold text-slate-900">{bankInfo.accountName}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-slate-500 inline-flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" />
              Hạn thanh toán
            </span>
            <span className="font-semibold text-slate-800">{formatVietnamDateTime(order.expiresAt)}</span>
          </div>
        </div>
      </div>

      {/* Cam kết bảo mật phía máy chủ */}
      <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 text-blue-950 text-xs flex items-start gap-2">
        <ShieldCheck className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
        <span>
          Trạng thái thanh toán chỉ được xác nhận khi máy chủ EduFlow nhận xác thực hợp lệ từ payOS. Trình duyệt không tự đánh dấu đơn đã thanh toán hoặc tự kích hoạt gói.
        </span>
      </div>

      {statusMessage && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs">
          {statusMessage}
        </div>
      )}

      {errorMessage && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMessage}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={checking}
            onClick={() => void handleCheckStatus(true, false)}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2"
          >
            <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} />
            <span>{checking ? 'Đang kiểm tra máy chủ...' : 'Kiểm tra trạng thái thanh toán'}</span>
          </button>

          {onBackToSummary && (
            <button
              type="button"
              onClick={onBackToSummary}
              className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold"
            >
              Quay lại tóm tắt
            </button>
          )}
        </div>

        {order.status === 'pending' && (
          <button
            type="button"
            disabled={cancelling}
            onClick={() => void handleCancelOrder()}
            className="min-h-[44px] px-3.5 py-2 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50 disabled:opacity-50 text-xs font-bold inline-flex items-center gap-1.5"
          >
            <XCircle className="w-4 h-4" />
            <span>{cancelling ? 'Đang hủy...' : 'Hủy đơn chờ thanh toán'}</span>
          </button>
        )}
      </div>
    </div>
  );
};
