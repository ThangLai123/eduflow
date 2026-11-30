import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, ExternalLink, Eye, Receipt, RefreshCw, X, XCircle } from 'lucide-react';
import {
  PAYMENT_ACTIVATION_STATUS_META,
  PAYMENT_ORDER_STATUS_META,
  PAYMENT_RECONCILIATION_STATUS_META,
  type PaymentOrderRecord,
} from '../../types/paymentOrder';
import {
  cancelMyPaymentOrder,
  fetchPaymentOrderStatus,
  formatVietnamDateTime,
  formatVndAmount,
  listMyPaymentOrders,
} from '../../services/paymentOrderService';

export const PaymentOrderHistory: React.FC = () => {
  const [orders, setOrders] = useState<PaymentOrderRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [selectedOrder, setSelectedOrder] = useState<PaymentOrderRecord | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [syncingId, setSyncingId] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    const res = await listMyPaymentOrders({ limit: 20, offset: 0 });
    setLoading(false);
    if (!res.ok) {
      if (res.errorCode === 'DEMO_ACCOUNT' || res.errorCode === 'RPC_NOT_DEPLOYED') {
        setOrders([]);
        setErrorMessage(res.message);
      } else {
        setErrorMessage(res.message);
      }
      return;
    }
    setOrders(res.data);
  }, []);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const handleCancelOrder = async (order: PaymentOrderRecord) => {
    if (order.status !== 'pending') return;
    setCancellingId(order.id);
    const res = await cancelMyPaymentOrder(order.id);
    setCancellingId(null);
    if (!res.ok) {
      setErrorMessage(res.message);
      return;
    }
    setOrders((prev) => prev.map((o) => (o.id === order.id ? res.data : o)));
    if (selectedOrder?.id === order.id) setSelectedOrder(res.data);
  };

  const handleCheckOrderStatus = async (order: PaymentOrderRecord) => {
    setSyncingId(order.id);
    setErrorMessage(null);
    const res = await fetchPaymentOrderStatus(order.id, { forceSync: true });
    setSyncingId(null);
    if (!res.ok) {
      setErrorMessage(res.message);
      return;
    }
    setOrders((prev) => prev.map((o) => (o.id === order.id ? res.data : o)));
    if (selectedOrder?.id === order.id) setSelectedOrder(res.data);
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Receipt className="w-5 h-5 text-indigo-600" />
          <div>
            <h3 className="text-base font-bold text-slate-900">Lịch sử đơn hàng dịch vụ</h3>
            <p className="text-xs text-slate-500">
              Theo dõi các đơn đăng ký/gia hạn gói của tài khoản hiện tại.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadOrders()}
          className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Làm mới</span>
        </button>
      </div>

      {errorMessage && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {loading ? (
        <div className="py-6 text-center text-xs text-slate-500">Đang tải lịch sử đơn hàng...</div>
      ) : orders.length === 0 ? (
        <div className="py-6 text-center text-xs text-slate-500 bg-slate-50 rounded-xl border border-dashed border-slate-200">
          Chưa có đơn hàng dịch vụ nào được ghi nhận cho tài khoản này.
        </div>
      ) : (
        <div className="overflow-x-auto border border-slate-200 rounded-xl">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
              <tr>
                <th className="p-3">Mã đơn</th>
                <th className="p-3">Gói & Chu kỳ</th>
                <th className="p-3">Số tiền</th>
                <th className="p-3">Ngày tạo</th>
                <th className="p-3">Trạng thái</th>
                <th className="p-3 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {orders.map((order) => {
                const statusMeta = PAYMENT_ORDER_STATUS_META[order.status];
                return (
                  <tr key={order.id} className="hover:bg-slate-50/70">
                    <td className="p-3 font-mono font-bold text-slate-900 whitespace-nowrap">
                      {order.orderCode}
                    </td>
                    <td className="p-3">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="font-bold text-slate-800">{order.planName}</p>
                        {order.transactionType === 'upgrade' && (
                          <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-bold">
                            Nâng cấp
                          </span>
                        )}
                        {order.transactionType === 'renewal' && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                            Gia hạn
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500">
                        {order.durationMonths} tháng
                        {order.prorationCreditVnd && order.prorationCreditVnd > 0
                          ? ` • Khấu trừ BASIC: -${formatVndAmount(order.prorationCreditVnd)}`
                          : ''}
                      </p>
                    </td>
                    <td className="p-3 font-bold text-slate-900 whitespace-nowrap">
                      {formatVndAmount(order.amountVnd)}
                    </td>
                    <td className="p-3 text-slate-600 whitespace-nowrap">
                      {formatVietnamDateTime(order.createdAt)}
                    </td>
                    <td className="p-3 whitespace-nowrap">
                      <span
                        className={`px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${statusMeta.badgeClass}`}
                      >
                        {statusMeta.label}
                      </span>
                    </td>
                    <td className="p-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedOrder(order)}
                          className="min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 font-semibold inline-flex items-center gap-1"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Chi tiết</span>
                        </button>
                        {order.status === 'pending' && (
                          <button
                            type="button"
                            disabled={cancellingId === order.id}
                            onClick={() => void handleCancelOrder(order)}
                            className="min-h-[36px] px-2.5 py-1 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 font-semibold inline-flex items-center gap-1"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Hủy</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal Chi tiết đơn hàng */}
      {selectedOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-base font-bold text-slate-900">Chi tiết đơn hàng</h4>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between py-1 border-b border-slate-100">
                <span className="text-slate-500">Mã đơn</span>
                <span className="font-mono font-bold text-slate-900">{selectedOrder.orderCode}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-100">
                <span className="text-slate-500">Gói dịch vụ (snapshot)</span>
                <span className="font-bold text-slate-900">{selectedOrder.planSnapshot.plan_name}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-100">
                <span className="text-slate-500">Thời hạn gói</span>
                <span className="font-semibold">{selectedOrder.durationMonths} tháng</span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-100">
                <span className="text-slate-500">Số tiền cố định</span>
                <span className="font-bold text-indigo-700">
                  {formatVndAmount(selectedOrder.amountVnd)}
                </span>
              </div>
              <div className="flex justify-between py-1 border-b border-slate-100">
                <span className="text-slate-500">Trạng thái</span>
                <span className="font-bold">
                  {PAYMENT_ORDER_STATUS_META[selectedOrder.status].label}
                </span>
              </div>
              {selectedOrder.providerOrderCode && (
                <div className="flex justify-between py-1 border-b border-slate-100">
                  <span className="text-slate-500">Mã payOS</span>
                  <span className="font-mono font-semibold">{selectedOrder.providerOrderCode}</span>
                </div>
              )}
              {selectedOrder.activationStatus && (
                <div className="flex justify-between py-1 border-b border-slate-100">
                  <span className="text-slate-500">Kích hoạt gói</span>
                  <span className="font-semibold">
                    {PAYMENT_ACTIVATION_STATUS_META[selectedOrder.activationStatus].label}
                  </span>
                </div>
              )}
              {selectedOrder.reconciliationStatus && selectedOrder.reconciliationStatus !== 'none' && (
                <div className="flex justify-between py-1 border-b border-slate-100">
                  <span className="text-slate-500">Đối soát</span>
                  <span className="font-semibold">
                    {PAYMENT_RECONCILIATION_STATUS_META[selectedOrder.reconciliationStatus].label}
                  </span>
                </div>
              )}
              <div className="flex justify-between py-1 border-b border-slate-100">
                <span className="text-slate-500">Ngày tạo</span>
                <span>{formatVietnamDateTime(selectedOrder.createdAt)}</span>
              </div>
              {selectedOrder.paidAt && (
                <div className="flex justify-between py-1 border-b border-slate-100">
                  <span className="text-slate-500">Ngày thanh toán</span>
                  <span>{formatVietnamDateTime(selectedOrder.paidAt)}</span>
                </div>
              )}
              <div className="flex justify-between py-1">
                <span className="text-slate-500">Hết hạn thanh toán</span>
                <span>{formatVietnamDateTime(selectedOrder.expiresAt)}</span>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              {selectedOrder.status === 'pending' && selectedOrder.checkoutUrl && (
                <a
                  href={selectedOrder.checkoutUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <span>Mở trang payOS</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
              <button
                type="button"
                disabled={syncingId === selectedOrder.id}
                onClick={() => void handleCheckOrderStatus(selectedOrder)}
                className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingId === selectedOrder.id ? 'animate-spin' : ''}`} />
                <span>Kiểm tra trạng thái</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
