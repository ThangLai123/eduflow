import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Minus,
  Sparkles,
  ShieldCheck,
  Clock,
  Layers,
  Info,
  ArrowRight,
  GraduationCap,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import {
  SUBSCRIPTION_PLANS,
  BILLING_CYCLE_OPTIONS,
  FEATURE_MATRIX_CATEGORIES,
  formatPlanPriceDisplay,
  type BillingCycle,
  type SubscriptionPlanCode,
  type PlanDefinition,
} from '../config/subscriptionPlans';
import { useAuth } from '../context/AuthContext';
import { useSubscription } from '../context/SubscriptionContext';
import {
  clearPendingCheckoutSelection,
  clearPendingReturnOrderId,
  evaluateCheckoutAccess,
  fetchPaymentOrderStatus,
  formatVndCompact,
  getMyCheckoutEligibility,
  readPaymentOrderIdFromUrl,
  readPendingCheckoutSelection,
  readPendingReturnOrderId,
  savePendingCheckoutSelection,
  type CheckoutEligibility,
} from '../services/paymentOrderService';
import type { PaymentOrderRecord, SubscriptionRequestType } from '../types/paymentOrder';
import { SubscriptionCheckoutView } from './subscription/SubscriptionCheckoutView';
import { PaymentResultView } from './subscription/PaymentResultView';
import { TrialStatusBanner } from './subscription/TrialStatusBanner';
import {
  fetchPublicActivePromotions,
  formatPromotionAudienceLabel,
  resolveDisplayPromotionForPlan,
  type PublicPromotionItem,
} from '../services/promotionAndCmsService';
import type { NavTab } from '../types';
import type { SubscriptionScope } from '../types/paymentOrder';
import {
  GroupPricingSection,
  type GroupAccountState,
  type GroupPlansUnavailableReason,
} from './subscription/GroupPricingSection';
import {
  getMyGroup,
  getPublicGroupPlans,
  PRICING_SCOPE_HINT_KEY,
  type GroupPlanRecord,
  type MyGroupView,
} from '../services/groupSubscriptionService';

function readInitialScope(): SubscriptionScope {
  try {
    const hint = sessionStorage.getItem(PRICING_SCOPE_HINT_KEY);
    if (hint) sessionStorage.removeItem(PRICING_SCOPE_HINT_KEY);
    return hint === 'group' ? 'group' : 'personal';
  } catch {
    return 'personal';
  }
}

interface PricingViewProps {
  /** true khi hiển thị trên trang chủ công khai (chưa đăng nhập) */
  isPublicMode?: boolean;
  /** Tùy chọn ghi đè gói hiện tại (nếu truyền từ ngoài); mặc định lấy từ Supabase RPC */
  currentPlanCode?: SubscriptionPlanCode | null;
  /** Callback khi người dùng chưa đăng nhập bấm "Bắt đầu miễn phí" hoặc chọn gói cần đăng nhập */
  onSelectFreePlan?: () => void;
  /** Điều hướng tab nội bộ sau khi kích hoạt gói thành công */
  onNavigate?: (tab: NavTab) => void;
}

export const PricingView: React.FC<PricingViewProps> = ({
  isPublicMode = false,
  currentPlanCode: overridePlanCode,
  onSelectFreePlan,
  onNavigate,
}) => {
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('monthly');
  const [checkoutPlanCode, setCheckoutPlanCode] = useState<Exclude<SubscriptionPlanCode, 'free'> | null>(
    null
  );
  const [checkoutRequestType, setCheckoutRequestType] = useState<SubscriptionRequestType>('new');
  const [returnOrderResult, setReturnOrderResult] = useState<PaymentOrderRecord | null>(null);
  const [checkoutEligibility, setCheckoutEligibility] = useState<CheckoutEligibility | null>(null);
  const [activePromotions, setActivePromotions] = useState<PublicPromotionItem[]>([]);
  // Bảng so sánh: thu gọn theo nhóm chức năng (mặc định chỉ mở nhóm đầu tiên)
  const [openMatrixCategories, setOpenMatrixCategories] = useState<Set<string>>(
    () => new Set(FEATURE_MATRIX_CATEGORIES.slice(0, 1).map((c) => c.id))
  );
  // Hình thức: Cá nhân / Nhóm 1–3 người (giá nhóm lấy từ subscription_group_plans)
  const [scope, setScope] = useState<SubscriptionScope>(readInitialScope);
  const [checkoutScope, setCheckoutScope] = useState<SubscriptionScope>('personal');
  const [groupPlans, setGroupPlans] = useState<GroupPlanRecord[] | null>(null);
  const [groupPlansLoading, setGroupPlansLoading] = useState(false);
  const [groupPlansUnavailable, setGroupPlansUnavailable] = useState<GroupPlansUnavailableReason | null>(null);
  // Nhóm của tài khoản (nếu có) – chỉ để chọn nhãn nút / gói đang dùng; quyền thật do máy chủ quyết định
  const [myGroup, setMyGroup] = useState<MyGroupView | null>(null);
  const [groupPlansSeed, setGroupPlansSeed] = useState(0);
  const { user, profile } = useAuth();
  const subscriptionCtx = useSubscription();

  // Tải ưu đãi công khai đang hiệu lực từ EduFlow Admin (tự động quay về giá gốc khi hết hạn)
  useEffect(() => {
    let cancelled = false;
    void fetchPublicActivePromotions().then((rows) => {
      if (!cancelled) setActivePromotions(rows);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Nhóm của tài khoản: dùng cho nhãn Gia hạn / Nâng cấp / Đang dùng. Bỏ qua khi máy chủ chưa có gói nhóm.
  useEffect(() => {
    if (isPublicMode || !user) {
      setMyGroup(null);
      return;
    }
    let cancelled = false;
    void getMyGroup().then((res) => {
      if (!cancelled) setMyGroup(res.ok ? res.data : null);
    });
    return () => {
      cancelled = true;
    };
  }, [isPublicMode, user, subscriptionCtx.lastSyncedAt]);

  // Bảng giá nhóm (chỉ tải khi cần hiển thị chế độ Nhóm)
  useEffect(() => {
    if (scope !== 'group') return;
    let cancelled = false;
    setGroupPlansLoading(true);
    void getPublicGroupPlans().then((res) => {
      if (cancelled) return;
      setGroupPlansLoading(false);
      if (res.ok) {
        setGroupPlans(res.data);
        setGroupPlansUnavailable(res.data.length === 0 ? 'empty' : null);
      } else {
        setGroupPlans(null);
        // Phân biệt: máy chủ chưa triển khai gói nhóm (Migration 17) vs lỗi kết nối
        setGroupPlansUnavailable(res.code === 'RPC_NOT_DEPLOYED' ? 'not_deployed' : 'network');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [scope, groupPlansSeed]);

  // Tải trạng thái allowlist kiểm thử từ backend (`get_my_checkout_eligibility`), không hardcode UUID/email
  useEffect(() => {
    if (isPublicMode || !user) {
      setCheckoutEligibility(null);
      return;
    }
    let cancelled = false;
    void getMyCheckoutEligibility().then((res) => {
      if (!cancelled && res.ok) {
        setCheckoutEligibility(res.data);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isPublicMode, user]);

  // Khôi phục lựa chọn gói & chu kỳ sau khi khách đăng nhập thành công
  useEffect(() => {
    if (isPublicMode) return;
    const saved = readPendingCheckoutSelection();
    if (saved) {
      setBillingCycle(saved.billingCycle);
      setCheckoutPlanCode(saved.planCode);
      setCheckoutRequestType(saved.requestType);
      if (saved.scope === 'group') {
        setScope('group');
        setCheckoutScope('group');
      }
      clearPendingCheckoutSelection();
    }
  }, [isPublicMode]);

  // Nếu giáo viên quay về từ payOS returnUrl/cancelUrl (?payment_order=<uuid>) hoặc vừa đăng nhập lại:
  // LUÔN kiểm tra trạng thái xác thực từ backend (`payment-status`), TUYỆT ĐỐI không tin `?status=PAID` trên URL.
  useEffect(() => {
    if (isPublicMode || !user) return;
    const returningOrderId = readPaymentOrderIdFromUrl() || readPendingReturnOrderId();
    if (!returningOrderId) return;

    let cancelled = false;
    void fetchPaymentOrderStatus(returningOrderId, { forceSync: true }).then((res) => {
      if (!cancelled && res.ok) {
        setReturnOrderResult(res.data);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isPublicMode, user]);

  const effectivePlanCode: SubscriptionPlanCode | null = isPublicMode
    ? null
    : overridePlanCode !== undefined
    ? overridePlanCode
    : subscriptionCtx.effectivePlanCode;

  // Tách bạch Gói gốc đã mua (basePlanCode) vs Quyền tạm thời Admin / PLUS dùng thử 24 giờ
  const isPlusTrialActive = Boolean(
    !isPublicMode && subscriptionCtx.trialStatus?.accountTierState === 'PLUS_TRIAL'
  );
  const hasTemporaryOverride = Boolean(
    !isPublicMode && (subscriptionCtx.activeOverride?.isActive || isPlusTrialActive)
  );
  const purchasedBasePlanCode: SubscriptionPlanCode | null = isPublicMode
    ? null
    : overridePlanCode !== undefined
      ? overridePlanCode
      : subscriptionCtx.activeOverride?.basePlanCode ?? subscriptionCtx.basePlanCode ?? subscriptionCtx.effectivePlanCode;
  // Chủ nhóm: subscription của chính họ là phạm vi nhóm -> không coi là gói cá nhân
  const isActiveGroupOwner = Boolean(!isPublicMode && myGroup?.role === 'owner' && myGroup.isActive);
  const isActiveGroupMember = Boolean(!isPublicMode && myGroup?.role === 'member' && myGroup.isActive);
  const hasActivePaidBasic = Boolean(
    !isPublicMode && subscriptionCtx.isReady && purchasedBasePlanCode === 'basic' && !subscriptionCtx.isExpired && !isActiveGroupOwner
  );
  const hasActivePaidPlus = Boolean(
    !isPublicMode && subscriptionCtx.isReady && purchasedBasePlanCode === 'plus' && !subscriptionCtx.isExpired && !isActiveGroupOwner
  );
  const groupAccountState: GroupAccountState | null = isPublicMode
    ? null
    : {
        personalPlanCode: hasActivePaidPlus ? 'plus' : hasActivePaidBasic ? 'basic' : null,
        groupRole: myGroup ? myGroup.role : null,
        groupPlanCode: myGroup ? myGroup.planCode : null,
        groupActive: Boolean(myGroup?.isActive),
      };

  const formattedBaseExpiryDate = useMemo(() => {
    if (!subscriptionCtx.expiresAt) return '';
    try {
      const d = new Date(subscriptionCtx.expiresAt);
      if (Number.isNaN(d.getTime())) return '';
      return new Intl.DateTimeFormat('vi-VN', {
        timeZone: 'Asia/Ho_Chi_Minh',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      }).format(d);
    } catch {
      return '';
    }
  }, [subscriptionCtx.expiresAt]);

  const isAuthenticated = !isPublicMode;
  const accountLoading = isAuthenticated && subscriptionCtx.loading;
  const accountError = isAuthenticated && !subscriptionCtx.loading && subscriptionCtx.error;
  const hasVerifiedAccountPlan = Boolean(isAuthenticated && effectivePlanCode && subscriptionCtx.isReady);

  // Hợp nhất dữ liệu sống từ DB (giá 1 tháng / 3 tháng / 1 năm, trạng thái mở bán, hạn mức AI)
  // Ưu tiên giá từ DB khi Migration 06 đã áp dụng; giữ nguyên trạng thái `is_purchasable = false` (chưa mở thanh toán).
  const displayPlans: PlanDefinition[] = useMemo(() => {
    // Giá gói trả phí CHỈ lấy từ Database. Chưa đọc được giá thì hiển thị "chưa cấu hình", không dùng giá viết cứng.
    const withoutPaidPrice = (base: PlanDefinition): PlanDefinition =>
      base.code === 'free'
        ? base
        : { ...base, priceMonthlyVnd: null, priceQuarterlyVnd: null, priceYearlyVnd: null, availabilityStatus: 'coming_soon' };
    const dbPlans = subscriptionCtx.publicPlans;
    if (!dbPlans || dbPlans.length === 0) {
      return SUBSCRIPTION_PLANS.map(withoutPaidPrice);
    }

    const dbByCode = new Map(dbPlans.map((p) => [p.code, p]));
    return SUBSCRIPTION_PLANS.map((base) => {
      const live = dbByCode.get(base.code);
      if (!live) return withoutPaidPrice(base);

      const resolvedMonthly = base.code === 'free' ? base.priceMonthlyVnd : live.priceMonthlyVnd ?? null;
      const resolvedQuarterly = base.code === 'free' ? base.priceQuarterlyVnd : live.priceQuarterlyVnd ?? null;
      const resolvedYearly = base.code === 'free' ? base.priceYearlyVnd : live.priceYearlyVnd ?? null;

      const hasValidPaidPrice =
        base.code === 'free' ||
        (resolvedMonthly !== null && resolvedMonthly > 0) ||
        (resolvedQuarterly !== null && resolvedQuarterly > 0) ||
        (resolvedYearly !== null && resolvedYearly > 0);

      return {
        ...base,
        name: live.name || base.name,
        priceMonthlyVnd: resolvedMonthly,
        priceQuarterlyVnd: resolvedQuarterly,
        priceYearlyVnd: resolvedYearly,
        availabilityStatus:
          base.code === 'free'
            ? 'active'
            : live.isPurchasable && hasValidPaidPrice
            ? 'active'
            : 'coming_soon',
        ownFeatureCodes:
          live.ownFeatureCodes.length > 0 ? live.ownFeatureCodes : base.ownFeatureCodes,
      };
    });
  }, [subscriptionCtx.publicPlans]);

  const renderMatrixCell = (value: boolean | string, isHighlightedCol = false) => {
    if (value === true) {
      return (
        <span
          className={`inline-flex h-6 w-6 items-center justify-center rounded-full ${
            isHighlightedCol
              ? 'bg-primary text-white'
              : 'bg-emerald-50 text-emerald-600 border border-emerald-200'
          }`}
          aria-label="Có hỗ trợ"
        >
          <Check className="h-3.5 w-3.5" />
        </span>
      );
    }

    if (value === false) {
      return (
        <span
          className="inline-flex h-6 w-6 items-center justify-center rounded-full text-slate-300"
          aria-label="Không bao gồm"
        >
          <Minus className="h-3.5 w-3.5" />
        </span>
      );
    }

    return (
      <span className="inline-block text-[11px] font-medium text-slate-600 bg-slate-100 px-2 py-0.5 rounded-md">
        {value}
      </span>
    );
  };

  const renderPlanAction = (plan: PlanDefinition) => {
    // Khi đang dùng quyền tạm thời/trải nghiệm PLUS (gói gốc FREE), KHÔNG coi thẻ PLUS là "gói đã mua hiện tại"
    // để giáo viên vẫn được mua BASIC hoặc PLUS bình thường.
    const isCurrentPlan =
      hasVerifiedAccountPlan &&
      !isActiveGroupOwner &&
      (hasTemporaryOverride || isActiveGroupMember
        ? purchasedBasePlanCode === plan.code
        : effectivePlanCode === plan.code);

    const handleOpenCheckout = (
      targetCode: Exclude<SubscriptionPlanCode, 'free'>,
      reqType: SubscriptionRequestType
    ) => {
      if (isPublicMode) {
        savePendingCheckoutSelection({
          planCode: targetCode,
          billingCycle,
          requestType: reqType,
          savedAt: new Date().toISOString(),
          scope: 'personal',
        });
        onSelectFreePlan?.();
        return;
      }
      setCheckoutScope('personal');
      setCheckoutPlanCode(targetCode);
      setCheckoutRequestType(reqType);
    };

    // Chủ nhóm đang dùng gói nhóm: gói cá nhân chỉ mua được khi gói nhóm hết hạn (chính sách máy chủ)
    if (isActiveGroupOwner && (plan.code === 'basic' || plan.code === 'plus')) {
      return (
        <div className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-center text-xs font-semibold text-slate-700">
          Bạn đang dùng gói {myGroup?.planCode.toUpperCase()} nhóm.
        </div>
      );
    }

    if (isCurrentPlan) {
      return (
        <div className="space-y-2">
          <div className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs sm:text-sm font-bold flex items-center justify-center gap-2">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>Gói hiện tại của bạn</span>
          </div>
          {(plan.code === 'basic' || plan.code === 'plus') && (
            <button
              type="button"
              onClick={() => handleOpenCheckout(plan.code as 'basic' | 'plus', 'renew')}
              className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <span>Gia hạn gói {plan.code.toUpperCase()}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      );
    }

    // Khi đã đăng nhập nhưng đang tải hoặc chưa xác minh được gói -> không hiện nút sai trạng thái
    if (isAuthenticated && !hasVerifiedAccountPlan && plan.code === 'free') {
      return (
        <div className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-slate-500 text-xs font-semibold flex items-center justify-center gap-2">
          <Clock className="h-4 w-4 shrink-0" />
          <span>{accountLoading ? 'Đang xác minh gói...' : 'Chưa xác minh trạng thái gói'}</span>
        </div>
      );
    }

    // Khi người dùng đang ở BASIC/PLUS đã mua mà nhìn vào thẻ FREE
    if (isAuthenticated && hasVerifiedAccountPlan && plan.code === 'free') {
      return (
        <div className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-slate-600 text-xs font-semibold flex items-center justify-center gap-2">
          <Check className="h-4 w-4 text-emerald-600 shrink-0" />
          <span>Đã bao gồm trong gói của bạn</span>
        </div>
      );
    }

    if (isPublicMode && plan.availabilityStatus === 'active' && plan.code === 'free') {
      return (
        <button
          type="button"
          onClick={onSelectFreePlan}
          className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-bold shadow-xs transition active:scale-98 flex items-center justify-center gap-2 cursor-pointer"
        >
          <span>{plan.ctaLabelGuest}</span>
          <ArrowRight className="h-4 w-4 shrink-0" />
        </button>
      );
    }

    // Gói PLUS đã thanh toán còn hạn -> không hạ xuống BASIC giữa kỳ
    if (!isPublicMode && hasActivePaidPlus && plan.code === 'basic') {
      return (
        <div className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-center space-y-0.5">
          <p className="text-xs font-semibold text-slate-700">
            Bạn có thể đăng ký BASIC sau khi gói PLUS hết hạn.
          </p>
          {formattedBaseExpiryDate && (
            <p className="text-[11px] text-slate-500">
              Hết hạn PLUS: <strong className="text-slate-700">{formattedBaseExpiryDate}</strong>
            </p>
          )}
        </div>
      );
    }

    // BASIC & PLUS: kiểm tra đồng thời `is_purchasable` công khai HOẶC allowlist xác thực từ backend
    const paidCode = plan.code === 'plus' ? 'plus' : 'basic';
    const isUpgradeToPlus = !isPublicMode && hasActivePaidBasic && paidCode === 'plus';
    const nextReqType: SubscriptionRequestType = isUpgradeToPlus ? 'upgrade' : 'new';
    const liveDbPlan = subscriptionCtx.publicPlans?.find((p) => p.code === paidCode);
    const cyclePurchasable =
      !liveDbPlan?.purchasableCycles || liveDbPlan.purchasableCycles.includes(billingCycle);
    const orderCreationEnabled =
      !isPublicMode && checkoutEligibility && checkoutEligibility.orderCreationEnabled !== undefined
        ? checkoutEligibility.orderCreationEnabled
        : true;
    const amountForCycle =
      billingCycle === 'monthly'
        ? plan.priceMonthlyVnd ?? 0
        : billingCycle === 'quarterly'
          ? plan.priceQuarterlyVnd ?? 0
          : plan.priceYearlyVnd ?? 0;
    const access = evaluateCheckoutAccess({
      isPurchasable: Boolean(liveDbPlan?.isPurchasable),
      cyclePurchasable,
      orderCreationEnabled,
      eligibility: isPublicMode ? null : checkoutEligibility,
      planCode: paidCode,
      billingCycle,
      amountVnd: amountForCycle,
    });

    if (isUpgradeToPlus) {
      return (
        <div className="space-y-1.5">
          <button
            type="button"
            onClick={() => handleOpenCheckout('plus', 'upgrade')}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs sm:text-sm font-bold shadow-xs transition active:scale-98 flex items-center justify-center gap-2 cursor-pointer"
          >
            <Sparkles className="h-4 w-4 shrink-0" />
            <span>Nâng cấp lên PLUS</span>
            <ArrowRight className="h-4 w-4 shrink-0" />
          </button>
          <p className="text-[11px] text-slate-500 text-center">
            Khấu trừ giá trị BASIC chưa sử dụng.
          </p>
        </div>
      );
    }

    if (access.allowed) {
      return (
        <button
          type="button"
          onClick={() => handleOpenCheckout(paidCode, nextReqType)}
          className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs sm:text-sm font-bold shadow-xs transition active:scale-98 flex items-center justify-center gap-2 cursor-pointer"
        >
          <span>Thanh toán {formatVndCompact(amountForCycle)}</span>
          <ArrowRight className="h-4 w-4 shrink-0" />
        </button>
      );
    }

    return (
      <div className="space-y-2">
        <button
          type="button"
          disabled
          aria-disabled="true"
          className={`w-full min-h-[44px] px-4 py-2.5 rounded-xl border text-xs sm:text-sm font-bold flex items-center justify-center gap-2 cursor-not-allowed ${
            plan.highlighted
              ? 'border-primary/30 bg-primary/10 text-primary'
              : 'border-slate-200 bg-slate-100 text-slate-600'
          }`}
        >
          <Clock className="h-4 w-4 shrink-0" />
          <span>Chưa mở thanh toán</span>
        </button>
        <button
          type="button"
          onClick={() => handleOpenCheckout(paidCode, nextReqType)}
          className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <span>{isPublicMode ? `Chọn ${plan.name} (đăng nhập)` : 'Xem xác nhận đăng ký'}</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  };

  if (!isPublicMode && returnOrderResult) {
    return (
      <PaymentResultView
        order={returnOrderResult}
        onOrderUpdated={setReturnOrderResult}
        onNavigate={onNavigate}
        onBackToPricing={() => {
          setReturnOrderResult(null);
          clearPendingReturnOrderId();
          if (typeof window !== 'undefined' && window.history?.replaceState) {
            const url = new URL(window.location.href);
            url.searchParams.delete('payment_order');
            url.searchParams.delete('status');
            url.searchParams.delete('code');
            url.searchParams.delete('cancel');
            url.searchParams.delete('orderCode');
            window.history.replaceState({}, '', url.toString());
          }
        }}
      />
    );
  }

  const handleOpenGroupCheckout = (code: 'basic' | 'plus') => {
    if (isPublicMode) {
      savePendingCheckoutSelection({
        planCode: code,
        billingCycle,
        requestType: 'new',
        savedAt: new Date().toISOString(),
        scope: 'group',
      });
      onSelectFreePlan?.();
      return;
    }
    setCheckoutScope('group');
    setCheckoutRequestType('new');
    setCheckoutPlanCode(code);
  };

  if (!isPublicMode && checkoutPlanCode) {
    const groupPlan =
      checkoutScope === 'group' ? groupPlans?.find((p) => p.planCode === checkoutPlanCode) ?? null : null;
    const basePlanDef = displayPlans.find((p) => p.code === checkoutPlanCode);
    // Gói nhóm: giá hiển thị tạm lấy từ subscription_group_plans; số tiền chính thức luôn từ báo giá máy chủ
    const selectedPlanDef =
      basePlanDef && checkoutScope === 'group'
        ? {
            ...basePlanDef,
            name: groupPlan?.name || basePlanDef.name + ' Nhóm',
            priceMonthlyVnd: groupPlan?.priceMonthlyVnd ?? null,
            priceQuarterlyVnd: groupPlan?.priceQuarterlyVnd ?? null,
            priceYearlyVnd: groupPlan?.priceYearlyVnd ?? null,
          }
        : basePlanDef;
    const liveDbPlan = subscriptionCtx.publicPlans?.find((p) => p.code === checkoutPlanCode);
    const isPurchasable =
      checkoutScope === 'group'
        ? Boolean(groupPlan?.isPurchasable && groupPlan.quotaStatus === 'approved')
        : Boolean(liveDbPlan?.isPurchasable);
    const cyclePurchasable =
      checkoutScope === 'group'
        ? Boolean(groupPlan?.purchasableCycles.includes(billingCycle))
        : !liveDbPlan?.purchasableCycles || liveDbPlan.purchasableCycles.includes(billingCycle);
    const orderCreationEnabled =
      checkoutEligibility && checkoutEligibility.orderCreationEnabled !== undefined
        ? checkoutEligibility.orderCreationEnabled
        : true;
    const effectiveBasePlanCode = subscriptionCtx.isExpired
      ? 'free'
      : purchasedBasePlanCode || 'free';
    const effectiveBaseExpiresAt = subscriptionCtx.isExpired ? null : subscriptionCtx.expiresAt;
    if (selectedPlanDef) {
      return (
        <SubscriptionCheckoutView
          plan={selectedPlanDef}
          billingCycle={billingCycle}
          isPurchasable={isPurchasable}
          cyclePurchasable={cyclePurchasable}
          orderCreationEnabled={orderCreationEnabled}
          checkoutEligibility={checkoutEligibility}
          requestType={checkoutRequestType}
          teacherName={profile?.full_name || user?.email || 'Giáo viên EduFlow'}
          teacherEmail={user?.email || profile?.email || ''}
          currentPlanCode={effectiveBasePlanCode}
          currentPlanName={
            effectiveBasePlanCode === 'plus'
              ? 'EduFlow PLUS'
              : effectiveBasePlanCode === 'basic'
                ? 'EduFlow BASIC'
                : 'EduFlow FREE'
          }
          currentExpiresAt={effectiveBaseExpiresAt}
          hasTemporaryOverride={hasTemporaryOverride}
          onChangeBillingCycle={setBillingCycle}
          onBack={() => setCheckoutPlanCode(null)}
          onNavigate={onNavigate}
          scope={checkoutScope}
        />
      );
    }
  }

  return (
    <div className="mx-auto max-w-6xl w-full space-y-5 pb-8 animate-in fade-in duration-150">
      {/* 1. Tiêu đề & Bộ chọn chu kỳ (Compact UI) */}
      <div className="text-center space-y-2 max-w-3xl mx-auto px-1">
        <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-blue-50 border border-blue-200/70 text-primary text-[11px] font-semibold">
          <GraduationCap className="h-3.5 w-3.5 shrink-0" />
          <span>EduFlow • Tiểu học đến THPT</span>
        </div>

        <h2 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight leading-snug">
          Gói dịch vụ Trợ lý giảng dạy EduFlow
        </h2>

        <p className="text-xs text-slate-600 leading-relaxed">
          Ba gói linh hoạt cho giáo viên: từ nhập điểm &amp; quản lý lớp miễn phí đến trợ lý giáo án và giảng dạy nâng cao.
        </p>

        {/* Bộ chọn hình thức: Cá nhân / Nhóm 1–3 người */}
        <div className="pt-1 flex flex-col items-center gap-1.5 w-full">
          <div
            role="group"
            aria-label="Chọn hình thức sử dụng"
            className="grid grid-cols-2 w-full max-w-[300px] sm:max-w-[320px] items-center rounded-lg border border-border bg-slate-100 p-0.5 gap-0.5"
          >
            {([
              { value: 'personal', label: 'Cá nhân' },
              { value: 'group', label: 'Nhóm 1–3 người' },
            ] as const).map((opt) => {
              const isSelected = scope === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setScope(opt.value)}
                  className={`min-h-[44px] sm:min-h-0 sm:h-8 px-2 sm:px-3 rounded-md text-xs font-semibold whitespace-nowrap transition cursor-pointer ${
                    isSelected ? 'bg-surface text-primary shadow-2xs' : 'text-textSecondary hover:text-textPrimary'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Bộ chọn 3 chu kỳ: 1 tháng / 3 tháng / 1 năm */}
        <div className="pt-1 flex flex-col items-center gap-1.5 w-full">
          <div
            role="group"
            aria-label="Chọn chu kỳ sử dụng"
            className="grid grid-cols-3 w-full max-w-[300px] sm:max-w-[320px] items-center rounded-lg border border-border bg-slate-100 p-0.5 gap-0.5"
          >
            {BILLING_CYCLE_OPTIONS.map((opt) => {
              const isSelected = billingCycle === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setBillingCycle(opt.value)}
                  className={`min-h-[44px] sm:min-h-0 sm:h-8 px-2 sm:px-3 rounded-md text-xs font-semibold whitespace-nowrap transition cursor-pointer ${
                    isSelected
                      ? 'bg-surface text-primary shadow-2xs'
                      : 'text-textSecondary hover:text-textPrimary'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-slate-500">
            Bảng giá chính thức tính bằng VND. Thanh toán trực tuyến công khai đang mở theo từng đợt triển khai.
          </p>
        </div>
      </div>

      {/* Trạng thái chưa tải được dữ liệu gói của tài khoản (không tự nhận bừa gói PLUS hay FREE) */}
      {accountError && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-3.5 sm:p-4 text-xs text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="font-bold text-amber-950">Chưa tải được trạng thái gói hiện tại từ máy chủ</p>
              <p className="text-amber-800">{accountError}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void subscriptionCtx.refresh()}
            className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-amber-300 bg-white hover:bg-amber-50 text-amber-900 font-bold text-xs inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Tải lại</span>
          </button>
        </div>
      )}

      {/* Trạng thái dùng thử PLUS 24 giờ / Hết hạn / Không đủ điều kiện & Hỗ trợ trường học */}
      {!isPublicMode && subscriptionCtx.trialStatus && (
        <TrialStatusBanner
          trialStatus={subscriptionCtx.trialStatus}
          justActivated={subscriptionCtx.trialJustActivated}
          defaultSchoolName={profile?.school_name || ''}
          onDismissWelcome={subscriptionCtx.dismissTrialWelcome}
          onExploreFeatures={() => {
            subscriptionCtx.dismissTrialWelcome();
            onNavigate?.('lesson_plans');
          }}
          onSelectPlan={(planCode) => {
            setCheckoutRequestType('new');
            setCheckoutPlanCode(planCode);
          }}
          onRefresh={subscriptionCtx.refresh}
        />
      )}

      {/* Thông báo trạng thái gói đã xác minh khi đã đăng nhập */}
      {hasVerifiedAccountPlan && effectivePlanCode && (
        <div className="rounded-2xl border border-blue-200/80 bg-blue-50/70 p-3.5 sm:p-4 text-xs text-blue-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Info className="h-4 w-4 text-primary shrink-0 mt-0.5" />
            <div className="space-y-0.5 leading-relaxed">
              <p className="font-bold text-blue-950">
                Gói đang áp dụng của Thầy/Cô: {effectivePlanCode.toUpperCase()}
                {subscriptionCtx.inGracePeriod && ' (Đang trong thời gian ân hạn)'}
                {subscriptionCtx.isExpired && ' (Gói trước đã hết hạn)'}
              </p>
              <p className="text-blue-800">
                Toàn bộ dữ liệu lớp học, điểm số, bộ đề cá nhân và các công cụ đang dùng đều được bảo toàn nguyên vẹn.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void subscriptionCtx.refresh()}
            disabled={subscriptionCtx.loading}
            className="min-h-[40px] px-3 py-1.5 rounded-xl border border-blue-200 bg-white hover:bg-blue-50 text-primary font-bold text-xs inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${subscriptionCtx.loading ? 'animate-spin' : ''}`} />
            <span>Làm mới</span>
          </button>
        </div>
      )}

      {/* Ghi chú minh bạch nếu chưa đọc được danh mục gói trực tiếp từ máy chủ ở chế độ công khai */}
      {isPublicMode && !subscriptionCtx.publicPlansLoading && subscriptionCtx.publicPlansError && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-600 flex items-center gap-2">
          <Info className="h-3.5 w-3.5 text-slate-500 shrink-0" />
          <span>
            Đang hiển thị thông tin gói tham khảo. Đăng nhập tài khoản giáo viên để xem trạng thái gói và hạn mức cá nhân trực tiếp.
          </span>
        </div>
      )}

      {/* 2b. Chế độ Nhóm: BASIC Nhóm / PLUS Nhóm (FREE không có hình thức nhóm) */}
      {scope === 'group' && (
        <GroupPricingSection
          billingCycle={billingCycle}
          plans={groupPlans}
          loading={groupPlansLoading}
          unavailableReason={groupPlansUnavailable}
          account={groupAccountState}
          isPublicMode={isPublicMode}
          allowlistGroup={Boolean(
            !isPublicMode &&
              checkoutEligibility?.isAllowlisted &&
              checkoutEligibility.remainingOrders > 0 &&
              checkoutEligibility.allowedScopes?.includes('group') &&
              checkoutEligibility.allowedBillingCycles.includes(billingCycle)
          )}
          orderCreationEnabled={checkoutEligibility?.orderCreationEnabled !== false}
          onSelect={handleOpenGroupCheckout}
          onRetry={() => setGroupPlansSeed((v) => v + 1)}
        />
      )}

      {scope === 'personal' && myGroup?.isActive && (
        <p className="text-center text-xs text-slate-600">
          Bạn đang dùng gói <strong>{myGroup.planCode.toUpperCase()} nhóm</strong> ({myGroup.name}).{' '}
          <button type="button" onClick={() => onNavigate?.('my_group')} className="text-primary font-semibold underline cursor-pointer">
            Xem nhóm
          </button>
        </p>
      )}

      {/* 2. Lưới 3 Thẻ Gói (FREE – BASIC – PLUS) */}
      <div className={scope === 'group' ? 'hidden' : 'grid grid-cols-1 lg:grid-cols-3 gap-5 items-stretch'}>
        {displayPlans.map((plan) => {
          const priceInfo = formatPlanPriceDisplay(plan, billingCycle);
          const isCurrentPlan =
            hasVerifiedAccountPlan &&
            !isActiveGroupOwner &&
            (hasTemporaryOverride || isActiveGroupMember
              ? purchasedBasePlanCode === plan.code
              : effectivePlanCode === plan.code);
          const isTrialBadgeOnPlus = isPlusTrialActive && plan.code === 'plus';
          const baseCyclePrice =
            billingCycle === 'monthly'
              ? plan.priceMonthlyVnd ?? 0
              : billingCycle === 'quarterly'
                ? plan.priceQuarterlyVnd ?? 0
                : plan.priceYearlyVnd ?? 0;
          const activePromo = resolveDisplayPromotionForPlan({
            promotions: activePromotions,
            planCode: plan.code,
            billingCycle,
            originalAmountVnd: baseCyclePrice,
            isRenewalSamePlan: Boolean(isCurrentPlan && !hasTemporaryOverride && subscriptionCtx.expiresAt),
            isUpgradePlan: Boolean(hasActivePaidBasic && plan.code === 'plus'),
            isReturningExpired: Boolean(!isPublicMode && subscriptionCtx.isExpired && purchasedBasePlanCode === 'free'),
          });

          return (
            <div
              key={plan.code}
              className={`relative flex flex-col justify-between rounded-2xl border bg-surface p-5 sm:p-6 transition-all ${
                plan.highlighted
                  ? 'border-primary ring-1 ring-primary/20 shadow-md'
                  : 'border-slate-200/90 shadow-xs hover:border-slate-300'
              }`}
            >
              <div className="space-y-5">
                {/* Header thẻ gói */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-xs font-extrabold tracking-wide ${
                          plan.code === 'plus'
                            ? 'bg-primary text-white'
                            : plan.code === 'basic'
                            ? 'bg-blue-50 text-primary border border-blue-200'
                            : 'bg-slate-100 text-slate-800 border border-slate-200'
                        }`}
                      >
                        {plan.code === 'plus' && <Sparkles className="h-3 w-3" />}
                        <span>{plan.name}</span>
                      </span>
                      <span className="text-xs font-semibold text-textSecondary">
                        {plan.subtitle}
                      </span>
                    </div>

                    {isTrialBadgeOnPlus && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-bold">
                        PLUS dùng thử
                      </span>
                    )}

                    {!isTrialBadgeOnPlus && isCurrentPlan && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold">
                        Đang dùng
                      </span>
                    )}

                    {!isCurrentPlan && !isTrialBadgeOnPlus && plan.availabilityStatus === 'coming_soon' && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-semibold">
                        Sắp mở đăng ký
                      </span>
                    )}
                  </div>

                  <p className="text-xs sm:text-[13px] text-slate-600 leading-relaxed">
                    {plan.description}
                  </p>
                </div>

                {/* Khối giá & chu kỳ */}
                <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3.5 space-y-1">
                  {activePromo ? (
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-semibold text-slate-400 line-through">
                          {formatVndCompact(activePromo.originalAmountVnd)}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                          -{activePromo.savingsPercent}%
                        </span>
                        {activePromo.promotion.code && (
                          <span className="px-1.5 py-0.5 rounded bg-blue-50 text-primary border border-blue-200 font-mono text-[10px] font-bold">
                            Mã: {activePromo.promotion.code}
                          </span>
                        )}
                      </div>
                      <div className="flex items-baseline gap-1.5 flex-wrap">
                        <span className="text-xl sm:text-2xl font-extrabold text-primary tracking-tight">
                          {formatVndCompact(activePromo.finalAmountVnd)}
                        </span>
                        <span className="text-xs font-semibold text-slate-500">
                          {priceInfo.periodText}
                        </span>
                      </div>
                      <p className="text-[11px] text-emerald-700 font-medium">
                        {activePromo.promotion.name} · Đến{' '}
                        {new Date(activePromo.promotion.endsAt).toLocaleDateString('vi-VN')}
                      </p>
                      <p className="text-[10px] text-slate-500">
                        Áp dụng: {formatPromotionAudienceLabel(activePromo.promotion.targetAudience)}
                        {activePromo.promotion.termsText ? ` · ${activePromo.promotion.termsText}` : ''}
                      </p>
                    </div>
                  ) : (
                    <div className="flex items-baseline gap-1.5 flex-wrap">
                      <span className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
                        {priceInfo.amountText}
                      </span>
                      {plan.code !== 'free' && priceInfo.isConfigured && (
                        <span className="text-xs font-semibold text-slate-500">
                          {priceInfo.periodText}
                        </span>
                      )}
                    </div>
                  )}
                  <p className="text-xs text-slate-600 font-medium">
                    {plan.code === 'free' ? priceInfo.periodText : priceInfo.durationLabel}
                  </p>
                  {priceInfo.averageMonthlyText && (
                    <p className="text-[11px] text-slate-500 font-medium">
                      {priceInfo.averageMonthlyText}
                    </p>
                  )}
                </div>

                {/* Danh sách chức năng chính */}
                <div className="space-y-2.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Quyền lợi trong gói
                  </p>
                  <ul className="space-y-2.5">
                    {plan.highlights.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-2.5 text-xs sm:text-[13px] text-slate-700 leading-snug">
                        <Check
                          className={`h-4 w-4 shrink-0 mt-0.5 ${
                            plan.highlighted ? 'text-primary' : 'text-emerald-600'
                          }`}
                        />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Ghi chú minh bạch phạm vi */}
                {plan.scopeNote && (
                  <p className="text-[11px] text-slate-500 bg-slate-50 rounded-lg p-2.5 border border-slate-100 leading-relaxed">
                    {plan.scopeNote}
                  </p>
                )}
              </div>

              {/* Nút hành động chân thẻ */}
              <div className="pt-6 mt-6 border-t border-slate-100">
                {renderPlanAction(plan)}
              </div>
            </div>
          );
        })}
      </div>

      {/* 3. Bảng Ma trận So sánh Chức năng Chi tiết */}
      <div className="rounded-2xl border border-border bg-surface shadow-xs overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-primary shrink-0" />
            <h3 className="text-sm sm:text-base font-bold text-textPrimary">
              So sánh chi tiết chức năng theo gói
            </h3>
          </div>
          <span className="text-[11px] text-textSecondary">
            Gói cao hơn kế thừa toàn bộ chức năng của gói thấp hơn
          </span>
        </div>

        <div className="sm:hidden px-4 pt-2 text-[11px] text-slate-500 italic text-right">
          ← Cuộn ngang để xem đủ 3 gói →
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] border-collapse text-left text-xs sm:text-[13px]">
            <thead>
              <tr className="border-b border-border bg-slate-50/90 text-slate-700">
                <th className="py-3 px-4 font-bold w-[46%]">Tính năng &amp; Nghiệp vụ</th>
                <th className="py-3 px-3 font-extrabold text-center w-[18%]">FREE</th>
                <th className="py-3 px-3 font-extrabold text-center w-[18%] text-primary">BASIC</th>
                <th className="py-3 px-3 font-extrabold text-center w-[18%] text-primary bg-primary/5">
                  PLUS
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {FEATURE_MATRIX_CATEGORIES.map((category) => (
                <React.Fragment key={category.id}>
                  <tr className="bg-slate-50/60">
                    <td colSpan={4} className="p-0">
                      <button
                        type="button"
                        aria-expanded={openMatrixCategories.has(category.id)}
                        onClick={() =>
                          setOpenMatrixCategories((prev) => {
                            const next = new Set(prev);
                            if (next.has(category.id)) next.delete(category.id);
                            else next.add(category.id);
                            return next;
                          })
                        }
                        className="w-full flex items-center justify-between py-2.5 px-4 text-left text-xs font-extrabold text-slate-800 tracking-tight cursor-pointer hover:bg-slate-100/70"
                      >
                        <span>{category.title}</span>
                        <span className="text-[11px] font-semibold text-slate-500">
                          {openMatrixCategories.has(category.id) ? 'Thu gọn' : `Xem ${category.rows.length} mục`}
                        </span>
                      </button>
                    </td>
                  </tr>
                  {openMatrixCategories.has(category.id) && category.rows.map((row) => (
                    <tr key={row.featureCode} className="hover:bg-slate-50/40 transition-colors">
                      <td className="py-3 px-4 align-top">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-slate-900">{row.label}</span>
                          {row.phaseStatus === 'planned_v2' && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200">
                              Đang phát triển
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                          {row.detail}
                        </p>
                      </td>
                      <td className="py-3 px-3 text-center align-middle">
                        {renderMatrixCell(row.free)}
                      </td>
                      <td className="py-3 px-3 text-center align-middle">
                        {renderMatrixCell(row.basic)}
                      </td>
                      <td className="py-3 px-3 text-center align-middle bg-primary/[0.03]">
                        {renderMatrixCell(row.plus, true)}
                      </td>
                    </tr>
                  ))}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>

        {/* Chân bảng: Cam kết bảo toàn dữ liệu & trung thực */}
        <div className="border-t border-border bg-slate-50/70 px-4 sm:px-5 py-3.5 text-[11px] sm:text-xs text-slate-600 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>
              Dữ liệu tài khoản, lớp học, bảng điểm và đề kiểm tra cá nhân của giáo viên luôn được bảo toàn an toàn.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};

export default PricingView;
