import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  CreditCard,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import {
  PAYMENT_ACTIVATION_STATUS_META,
  PAYMENT_ORDER_STATUS_META,
  PAYMENT_RECONCILIATION_STATUS_META,
  type PaymentOrderRecord,
} from '../../types/paymentOrder';
import {
  fetchPaymentOrderStatus,
  formatVietnamDateTime,
  formatVndAmount,
} from '../../services/paymentOrderService';
import { useSubscription } from '../../context/SubscriptionContext';
import type { NavTab } from '../../types';

interface PaymentResultViewProps {
  order: PaymentOrderRecord;
  onOrderUpdated: (order: PaymentOrderRecord) => void;
  onBackToPricing: () => void;
  onReturnToQr?: () => void;
  onNavigate?: (tab: NavTab) => void;
}

export const PaymentResultView: React.FC<PaymentResultViewProps> = ({
  order,
  onOrderUpdated,
  onBackToPricing,
  onReturnToQr,
  onNavigate,
}) => {
  const subscriptionCtx = useSubscription();
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const syncedOrderIdRef = useRef<string | null>(null);

  const statusMeta = PAYMENT_ORDER_STATUS_META[order.status];
  const activationMeta =
    PAYMENT_ACTIVATION_STATUS_META[order.activationStatus || 'not_activated'];
  const reconMeta =
    PAYMENT_RECONCILIATION_STATUS_META[order.reconciliationStatus || 'none'];

  const isPaid = order.status === 'paid';
  const isActivated = isPaid && order.activationStatus === 'activated';
  const isPendingActivation = isPaid && order.activationStatus === 'pending_activation';
  const isActivationIssue =
    isPaid &&
    (order.activationStatus === 'activation_failed' ||
      order.activationStatus === 'review_required');
  const isVerifyingOrReview = order.status === 'pending' || order.status === 'mismatch_review';

  // Phase 05C: Tự động làm mới get_my_subscription + get_my_entitlements + get_my_ai_usage
  // ngay khi DB xác nhận kích hoạt thành công -> mọi FeatureGate cập nhật tức thì không cần đăng xuất!
  useEffect(() => {
    if (isActivated && syncedOrderIdRef.current !== order.id) {
      syncedOrderIdRef.current = order.id;
      void subscriptionCtx.refresh();
    }
  }, [isActivated, order.id, subscriptionCtx]);

  const handleRecheck = async () => {
    setRefreshing(true);
    setErrorMessage(null);
    const res = await fetchPaymentOrderStatus(order.id, { forceSync: true });
    setRefreshing(false);
    if (!res.ok) {
      setErrorMessage(res.message);
      return;
    }
    onOrderUpdated(res.data);
    if (res.data.status === 'paid' && res.data.activationStatus === 'activated') {
      await subscriptionCtx.refresh();
    }
  };

  const cycleLabel =
    order.billingCycle === 'monthly'
      ? '1 tháng'
      : order.billingCycle === 'quarterly'
        ? '3 tháng'
        : '1 năm (12 tháng)';

  const handleStartUsing = () => {
    if (!onNavigate) {
      onBackToPricing();
      return;
    }
    // Gói nhóm -> Nhóm của tôi (mời thành viên); BASIC -> soạn giáo án; PLUS -> tổng quan AI
    if (order.subscriptionScope === 'group') {
      onNavigate('my_group');
      return;
    }
    onNavigate(order.planCode === 'basic' ? 'lesson_plans' : 'overview');
  };

  return (
    <div className="max-w-2xl mx-auto bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
      {/* Header theo đúng trạng thái xác thực phía máy chủ */}
      {isActivated ? (
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="text-lg sm:text-xl font-extrabold text-emerald-950">
              Đăng ký gói thành công!
            </h3>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              Giao dịch đã được xác minh và quyền sử dụng gói{' '}
              <strong className="text-slate-900">{order.planName}</strong> đã được kích hoạt trực
              tiếp trên tài khoản. Thầy/Cô có thể sử dụng ngay mà không cần đăng xuất.
            </p>
          </div>
        </div>
      ) : isPendingActivation ? (
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-blue-100 text-blue-700 flex items-center justify-center shrink-0">
            <Clock className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="text-lg sm:text-xl font-extrabold text-slate-900">
              Thanh toán đã được ghi nhận. EduFlow đang hoàn tất kích hoạt gói của Thầy/Cô.
            </h3>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              Giao dịch chuyển khoản đã được xác thực. Thầy/Cô <strong>không cần chuyển tiền lại</strong>;
              vui lòng bấm &ldquo;Kiểm tra lại trạng thái&rdquo; sau ít giây để hoàn tất đồng bộ quyền.
            </p>
          </div>
        </div>
      ) : isActivationIssue ? (
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="text-lg sm:text-xl font-extrabold text-slate-900">
              Đã xác minh thanh toán – Đang chờ xử lý kích hoạt gói
            </h3>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              Số tiền thanh toán đã được ghi nhận an toàn. Hệ thống cần kiểm tra chính sách gói hoặc
              thử kích hoạt lại phía máy chủ. Thầy/Cô <strong>không cần thanh toán lại</strong>.
            </p>
          </div>
        </div>
      ) : isVerifyingOrReview ? (
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
            {order.status === 'mismatch_review' ? (
              <AlertTriangle className="w-6 h-6" />
            ) : (
              <Clock className="w-6 h-6" />
            )}
          </div>
          <div className="space-y-1">
            <h3 className="text-lg sm:text-xl font-extrabold text-slate-900">
              {order.status === 'mismatch_review'
                ? 'Giao dịch đang chờ đối soát kỹ thuật'
                : 'Đang chờ xác minh thanh toán từ payOS'}
            </h3>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              {order.status === 'mismatch_review'
                ? 'Hệ thống phát hiện sai lệch số tiền hoặc thời hạn thanh toán. Giao dịch của Thầy/Cô đã được lưu đầy đủ để quản trị viên đối soát an toàn, không tự động kích hoạt sai lệch.'
                : 'Máy chủ chưa nhận được xác nhận hoàn tất từ payOS. Thầy/Cô có thể bấm "Kiểm tra lại trạng thái" hoặc quay lại màn hình VietQR để hoàn tất chuyển khoản.'}
            </p>
          </div>
        </div>
      ) : (
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
            <XCircle className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="text-lg sm:text-xl font-extrabold text-slate-900">
              Đơn hàng {statusMeta.label.toLowerCase()}
            </h3>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              Phiên thanh toán này đã kết thúc và không phát sinh kích hoạt gói. Thầy/Cô có thể quay
              lại bảng giá để tạo đơn hàng mới bất cứ lúc nào.
            </p>
          </div>
        </div>
      )}

      {/* Bảng thông tin xác thực từ máy chủ */}
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2 text-xs sm:text-sm">
        <div className="flex flex-wrap justify-between gap-2 pb-2 border-b border-slate-200/70">
          <span className="text-slate-500">Mã đơn hàng</span>
          <span className="font-mono font-bold text-slate-900">{order.orderCode}</span>
        </div>
        {order.providerOrderCode ? (
          <div className="flex flex-wrap justify-between gap-2 pb-2 border-b border-slate-200/70">
            <span className="text-slate-500">Mã giao dịch payOS</span>
            <span className="font-mono font-semibold text-slate-800">{order.providerOrderCode}</span>
          </div>
        ) : null}
        <div className="flex flex-wrap justify-between gap-2 pb-2 border-b border-slate-200/70">
          <span className="text-slate-500">Gói đã mua &amp; Chu kỳ</span>
          <span className="font-bold text-slate-900">
            {order.transactionType === 'upgrade'
              ? `Nâng cấp lên ${order.planName} • ${cycleLabel}`
              : `${order.planName} • ${cycleLabel}`}
          </span>
        </div>
        {order.prorationCreditVnd && order.prorationCreditVnd > 0 ? (
          <div className="flex flex-wrap justify-between gap-2 pb-2 border-b border-slate-200/70">
            <span className="text-slate-500">Khấu trừ BASIC đã áp dụng</span>
            <span className="font-semibold text-primary">
              -{formatVndAmount(order.prorationCreditVnd)}
            </span>
          </div>
        ) : null}
        {order.discountAmountVnd && order.discountAmountVnd > 0 ? (
          <div className="flex flex-wrap justify-between gap-2 pb-2 border-b border-slate-200/70">
            <span className="text-slate-500">
              Mã ưu đãi{order.promotionCode ? ` (${order.promotionCode})` : ''}
            </span>
            <span className="font-semibold text-emerald-700">
              -{formatVndAmount(order.discountAmountVnd)}
            </span>
          </div>
        ) : null}
        <div className="flex flex-wrap justify-between gap-2 pb-2 border-b border-slate-200/70">
          <span className="text-slate-500">Số tiền</span>
          <span className="font-bold text-indigo-700">{formatVndAmount(order.amountVnd)}</span>
        </div>
        {order.activatedAt && (
          <div className="flex flex-wrap justify-between gap-2 pb-2 border-b border-slate-200/70">
            <span className="text-slate-500">Ngày kích hoạt</span>
            <span className="font-semibold text-slate-900">
              {formatVietnamDateTime(order.activatedAt)}
            </span>
          </div>
        )}
        {isActivated && subscriptionCtx.expiresAt && (
          <div className="flex flex-wrap justify-between gap-2 pb-2 border-b border-slate-200/70">
            <span className="text-slate-500">Ngày hết hạn mới</span>
            <span className="font-bold text-emerald-700">
              {formatVietnamDateTime(subscriptionCtx.expiresAt)}
            </span>
          </div>
        )}
        <div className="flex flex-wrap justify-between items-center gap-2 pb-2 border-b border-slate-200/70">
          <span className="text-slate-500">Trạng thái thanh toán</span>
          <span className={`px-2.5 py-0.5 rounded-full border text-xs font-bold ${statusMeta.badgeClass}`}>
            {statusMeta.label}
          </span>
        </div>
        <div className="flex flex-wrap justify-between items-center gap-2 pb-2 border-b border-slate-200/70">
          <span className="text-slate-500">Trạng thái kích hoạt gói</span>
          <span
            className={`px-2.5 py-0.5 rounded-full border text-xs font-bold ${activationMeta.badgeClass}`}
          >
            {activationMeta.label}
          </span>
        </div>
        <div className="flex flex-wrap justify-between items-center gap-2">
          <span className="text-slate-500">Đối soát giao dịch</span>
          <span className={`px-2.5 py-0.5 rounded-full border text-xs font-bold ${reconMeta.badgeClass}`}>
            {reconMeta.label}
          </span>
        </div>
      </div>

      <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-blue-950 text-xs flex items-start gap-2">
        <ShieldCheck className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
        <span>
          Trạng thái thanh toán và quyền sử dụng gói được xác thực trực tiếp từ cơ sở dữ liệu máy chủ
          EduFlow (không dựa vào tham số đường dẫn hay bộ nhớ trình duyệt).
        </span>
      </div>

      {errorMessage && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
          {errorMessage}
        </div>
      )}

      {/* Nút điều hướng sau khi kích hoạt thành công */}
      {isActivated ? (
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={handleStartUsing}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2"
          >
            <Sparkles className="w-4 h-4" />
            <span>{order.subscriptionScope === 'group' ? 'Mở Nhóm của tôi' : 'Bắt đầu sử dụng'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>

          {onNavigate && (
            <>
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs sm:text-sm font-bold inline-flex items-center gap-1.5"
              >
                <CreditCard className="w-4 h-4" />
                <span>Xem gói của tôi</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5"
              >
                <Receipt className="w-4 h-4" />
                <span>Xem lịch sử thanh toán</span>
              </button>
            </>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={onBackToPricing}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-bold inline-flex items-center gap-2"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Quay lại bảng giá</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {order.status === 'pending' && onReturnToQr && (
              <button
                type="button"
                onClick={onReturnToQr}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-bold"
              >
                Mở lại thông tin VietQR
              </button>
            )}
            <button
              type="button"
              disabled={refreshing}
              onClick={() => void handleRecheck()}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
              <span>{refreshing ? 'Đang kiểm tra...' : 'Kiểm tra lại trạng thái'}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
