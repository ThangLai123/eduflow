import React from 'react';
import { AlertCircle, ArrowRight, Loader2, Sparkles, Users } from 'lucide-react';
import type { BillingCycle } from '../../config/subscriptionPlans';
import type { GroupPlanRecord } from '../../services/groupSubscriptionService';
import { computeCyclePrice, formatVnd } from '../../utils/pricingMath';

interface GroupPricingSectionProps {
  billingCycle: BillingCycle;
  plans: GroupPlanRecord[] | null;
  loading: boolean;
  errorMessage: string | null;
  isPublicMode: boolean;
  /** Tài khoản có allowlist kiểm thử phạm vi nhóm (từ backend) */
  allowlistGroup: boolean;
  orderCreationEnabled: boolean;
  onSelect: (planCode: 'basic' | 'plus') => void;
  onRetry?: () => void;
}

const CYCLE_TEXT: Record<BillingCycle, string> = { monthly: '1 tháng', quarterly: '3 tháng', yearly: '12 tháng' };

export const GroupPricingSection: React.FC<GroupPricingSectionProps> = ({
  billingCycle,
  plans,
  loading,
  errorMessage,
  isPublicMode,
  allowlistGroup,
  orderCreationEnabled,
  onSelect,
  onRetry,
}) => {
  if (loading && !plans) {
    return (
      <div className="flex items-center justify-center gap-2 py-10 text-xs text-slate-600">
        <Loader2 className="h-4 w-4 animate-spin" /> Đang tải bảng giá nhóm...
      </div>
    );
  }

  if (!plans || plans.length === 0) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 flex items-center justify-between gap-3">
        <span className="flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {errorMessage || 'Gói nhóm sắp ra mắt.'}
        </span>
        {onRetry && (
          <button type="button" onClick={onRetry} className="h-8 px-3 rounded-lg border border-amber-300 bg-white font-semibold cursor-pointer">
            Thử lại
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-4xl mx-auto w-full">
      {plans.map((p) => {
        const cyclePrice = billingCycle === 'monthly' ? p.priceMonthlyVnd : billingCycle === 'quarterly' ? p.priceQuarterlyVnd : p.priceYearlyVnd;
        const info = computeCyclePrice(p.priceMonthlyVnd, cyclePrice, billingCycle);
        const publicOpen = orderCreationEnabled && p.isPurchasable && p.quotaStatus === 'approved' && p.purchasableCycles.includes(billingCycle);
        const canBuy = publicOpen || allowlistGroup;
        const isPlus = p.planCode === 'plus';
        return (
          <div
            key={p.planCode}
            className={`flex flex-col justify-between rounded-2xl border bg-surface p-5 ${isPlus ? 'border-primary ring-1 ring-primary/20 shadow-md' : 'border-slate-200 shadow-xs'}`}
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-xs font-extrabold ${isPlus ? 'bg-primary text-white' : 'bg-blue-50 text-primary border border-blue-200'}`}>
                  {isPlus && <Sparkles className="h-3 w-3" />}
                  {p.planCode.toUpperCase()} NHÓM
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600">
                  <Users className="h-3.5 w-3.5" /> Tối đa {p.seatLimit} tài khoản
                </span>
              </div>

              {info ? (
                <div>
                  <p className="text-2xl font-extrabold text-slate-900">
                    {formatVnd(info.totalVnd)}
                    <span className="text-xs font-semibold text-slate-500"> / {CYCLE_TEXT[billingCycle]}</span>
                  </p>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    Giá cố định cho cả nhóm
                    {info.months > 1 && ` · ≈ ${formatVnd(info.averageMonthlyVnd)}/tháng`}
                    {info.savingsPercent > 0 && <strong className="text-emerald-700"> · Tiết kiệm {info.savingsPercent}%</strong>}
                  </p>
                </div>
              ) : (
                <p className="text-sm font-semibold text-slate-500">Chưa có giá cho chu kỳ này</p>
              )}

              <ul className="space-y-1 text-xs text-slate-700">
                <li>Mọi quyền lợi gói {p.planCode.toUpperCase()} cho từng thành viên</li>
                <li>
                  AI dùng chung: <strong>{p.groupAiMonthlyLimit}</strong> lượt/tháng
                </li>
                <li>
                  Mỗi người tối đa {p.memberAiMonthlyLimit} lượt/tháng, {p.memberAiDailyLimit} lượt/ngày
                </li>
                <li className="text-slate-500">Dữ liệu lớp học, học sinh của mỗi người vẫn riêng tư</li>
              </ul>
            </div>

            <div className="pt-4 space-y-1.5">
              <button
                type="button"
                onClick={() => onSelect(p.planCode)}
                disabled={!info}
                className={`w-full min-h-[44px] px-4 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 ${
                  canBuy || isPublicMode ? 'bg-primary hover:bg-primary-hover text-white' : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span>{isPublicMode ? 'Đăng nhập để mua' : canBuy ? 'Xem báo giá' : 'Xem chi tiết'}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
              {!canBuy && !isPublicMode && <p className="text-[11px] text-center text-slate-500">Chưa mở thanh toán</p>}
            </div>
          </div>
        );
      })}
    </div>
  );
};
