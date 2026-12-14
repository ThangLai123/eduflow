import React from 'react';
import { AlertCircle, ArrowRight, Clock, Loader2, ShieldCheck, Sparkles, Users } from 'lucide-react';
import type { BillingCycle } from '../../config/subscriptionPlans';
import type { GroupPlanRecord } from '../../services/groupSubscriptionService';
import { computeCyclePrice, formatVnd } from '../../utils/pricingMath';

/** Lý do không hiển thị được bảng giá nhóm – KHÔNG gộp chung thành một thông báo. */
export type GroupPlansUnavailableReason = 'not_deployed' | 'network' | 'empty';

/** Tình trạng tài khoản dùng để chọn nhãn nút (quyết định cuối cùng luôn ở báo giá máy chủ). */
export interface GroupAccountState {
  /** Gói cá nhân trả phí còn hạn của chính người dùng (không tính quyền từ nhóm) */
  personalPlanCode: 'basic' | 'plus' | null;
  /** Vai trò trong nhóm hiện có (kể cả nhóm đã hết hạn của chủ nhóm) */
  groupRole: 'owner' | 'member' | null;
  groupPlanCode: 'basic' | 'plus' | null;
  groupActive: boolean;
}

export type GroupCardAction =
  | { kind: 'buy'; label: string }
  | { kind: 'renew'; label: string }
  | { kind: 'upgrade'; label: string; note?: string }
  | { kind: 'blocked'; label: string; note: string }
  | { kind: 'login'; label: string };

const TIER: Record<'basic' | 'plus', number> = { basic: 1, plus: 2 };

/** Hàm thuần – có unit test. Chỉ chọn nhãn; máy chủ vẫn kiểm tra lại toàn bộ khi báo giá. */
export function resolveGroupCardAction(
  planCode: 'basic' | 'plus',
  account: GroupAccountState | null,
  isPublicMode: boolean
): GroupCardAction {
  if (isPublicMode || !account) return { kind: 'login', label: 'Đăng nhập để mua' };
  if (account.groupRole === 'member' && account.groupActive) {
    return { kind: 'blocked', label: 'Đang ở nhóm khác', note: 'Rời nhóm hiện tại trước khi mua gói nhóm.' };
  }
  if (account.groupRole === 'owner' && account.groupPlanCode) {
    if (!account.groupActive) {
      return account.groupPlanCode === planCode
        ? { kind: 'renew', label: 'Gia hạn nhóm' }
        : { kind: 'buy', label: 'Mua lại gói nhóm' };
    }
    if (planCode === account.groupPlanCode) return { kind: 'renew', label: 'Gia hạn nhóm' };
    if (TIER[planCode] > TIER[account.groupPlanCode]) {
      return { kind: 'upgrade', label: 'Nâng cấp nhóm', note: 'Khấu trừ giá trị gói nhóm còn lại.' };
    }
    return { kind: 'blocked', label: 'Không hạ cấp giữa kỳ', note: 'Có thể chọn gói thấp hơn khi gói hiện tại hết hạn.' };
  }
  if (account.personalPlanCode) {
    if (TIER[planCode] >= TIER[account.personalPlanCode]) {
      return { kind: 'upgrade', label: 'Chuyển lên gói nhóm', note: 'Khấu trừ giá trị gói cá nhân còn lại.' };
    }
    return { kind: 'blocked', label: 'Không hạ cấp giữa kỳ', note: 'Gói PLUS cá nhân đang còn hạn.' };
  }
  return { kind: 'buy', label: 'Mua gói nhóm' };
}

interface GroupPricingSectionProps {
  billingCycle: BillingCycle;
  plans: GroupPlanRecord[] | null;
  loading: boolean;
  unavailableReason: GroupPlansUnavailableReason | null;
  isPublicMode: boolean;
  account: GroupAccountState | null;
  /** Tài khoản có allowlist kiểm thử phạm vi nhóm (từ backend) */
  allowlistGroup: boolean;
  orderCreationEnabled: boolean;
  onSelect: (planCode: 'basic' | 'plus') => void;
  onRetry?: () => void;
}

const CYCLE_TEXT: Record<BillingCycle, string> = { monthly: '1 tháng', quarterly: '3 tháng', yearly: '12 tháng' };

const UNAVAILABLE_TEXT: Record<GroupPlansUnavailableReason, string> = {
  not_deployed: 'Gói nhóm chưa được mở trên hệ thống. Vui lòng quay lại sau.',
  network: 'Không tải được bảng giá nhóm. Kiểm tra kết nối và thử lại.',
  empty: 'Chưa có cấu hình gói nhóm.',
};

export const GroupPricingSection: React.FC<GroupPricingSectionProps> = ({
  billingCycle,
  plans,
  loading,
  unavailableReason,
  isPublicMode,
  account,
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
    const reason: GroupPlansUnavailableReason = unavailableReason || 'empty';
    return (
      <div
        role={reason === 'network' ? 'alert' : 'status'}
        className={`rounded-2xl border p-4 text-xs flex items-center justify-between gap-3 max-w-4xl mx-auto w-full ${
          reason === 'network' ? 'border-rose-200 bg-rose-50 text-rose-900' : 'border-slate-200 bg-slate-50 text-slate-700'
        }`}
      >
        <span className="flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {UNAVAILABLE_TEXT[reason]}
        </span>
        {reason === 'network' && onRetry && (
          <button type="button" onClick={onRetry} className="h-8 px-3 rounded-lg border border-rose-300 bg-white font-semibold cursor-pointer">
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
        const publicOpen =
          orderCreationEnabled && p.isPurchasable && p.quotaStatus === 'approved' && p.purchasableCycles.includes(billingCycle);
        const saleOpen = publicOpen || allowlistGroup;
        const action = resolveGroupCardAction(p.planCode, account, isPublicMode);
        const isPlus = p.planCode === 'plus';
        const isCurrent = Boolean(account?.groupPlanCode === p.planCode && account.groupRole);
        const isExpiredCurrent = isCurrent && !account?.groupActive;
        const clickable = info && action.kind !== 'blocked' && (saleOpen || action.kind === 'login');

        return (
          <div
            key={p.planCode}
            className={`flex flex-col justify-between rounded-2xl border bg-surface p-5 ${isPlus ? 'border-primary ring-1 ring-primary/20 shadow-md' : 'border-slate-200 shadow-xs'}`}
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-xs font-extrabold ${isPlus ? 'bg-primary text-white' : 'bg-blue-50 text-primary border border-blue-200'}`}>
                  {isPlus && <Sparkles className="h-3 w-3" />}
                  {p.planCode.toUpperCase()} NHÓM
                </span>
                {isCurrent && !isExpiredCurrent && (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold">Đang dùng</span>
                )}
                {isExpiredCurrent && (
                  <span className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-bold">Đã hết hạn</span>
                )}
                {!isCurrent && !saleOpen && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-semibold">Chưa mở bán</span>
                )}
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 ml-auto">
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
                  AI dùng chung: <strong>{p.groupAiMonthlyLimit}</strong> lượt/tháng, {p.groupAiDailyLimit} lượt/ngày
                </li>
                <li>
                  Mỗi người tối đa {p.memberAiMonthlyLimit} lượt/tháng, {p.memberAiDailyLimit} lượt/ngày
                </li>
                <li className="text-slate-500">Lớp học, học sinh, tài liệu của mỗi người vẫn riêng tư</li>
              </ul>
            </div>

            <div className="pt-4 space-y-1.5">
              <button
                type="button"
                onClick={() => onSelect(p.planCode)}
                disabled={!clickable}
                className={`w-full min-h-[44px] px-4 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 ${
                  clickable
                    ? 'bg-primary hover:bg-primary-hover text-white cursor-pointer'
                    : 'border border-slate-200 bg-slate-100 text-slate-500 cursor-not-allowed'
                }`}
              >
                {!clickable && action.kind !== 'blocked' ? <Clock className="h-4 w-4" /> : action.kind === 'renew' ? <ShieldCheck className="h-4 w-4" /> : null}
                <span>{!saleOpen && action.kind !== 'login' && action.kind !== 'blocked' ? 'Chưa mở thanh toán' : action.label}</span>
                {clickable && <ArrowRight className="h-4 w-4" />}
              </button>
              {action.kind === 'blocked' && <p className="text-[11px] text-center text-slate-500">{action.note}</p>}
              {action.kind === 'upgrade' && action.note && clickable && (
                <p className="text-[11px] text-center text-slate-500">{action.note}</p>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};
