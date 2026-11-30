import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useAuth } from './AuthContext';
import {
  getMyActiveEntitlementOverride,
  getMyAiUsage,
  getMyEntitlements,
  getMySubscription,
  getPublicPlans,
  hasFeatureAccess,
  isValidUuid,
  type ActiveEntitlementOverrideData,
  type MyAiUsageData,
  type MyEntitlementsData,
  type MySubscriptionData,
  type PublicPlanRecord,
  type SubscriptionErrorKind,
  type SubscriptionStatus,
} from '../services/subscriptionService';
import {
  claimMyPlusTrial,
  getMyTrialStatus,
  syncMyTrialNotifications,
  type MyTrialStatusData,
  type TrialClaimResponse,
} from '../services/trialService';
import type { FeatureCode, SubscriptionPlanCode } from '../config/subscriptionPlans';

export interface SubscriptionContextValue {
  // Dữ liệu từ Supabase RPC (null nếu chưa đăng nhập hoặc lỗi)
  subscription: MySubscriptionData | null;
  entitlements: MyEntitlementsData | null;
  aiUsage: MyAiUsageData | null;
  activeOverride: ActiveEntitlementOverrideData | null;
  trialStatus: MyTrialStatusData | null;
  trialJustActivated: boolean;
  dismissTrialWelcome: () => void;
  claimTrialNow: (turnstileToken?: string | null) => Promise<TrialClaimResponse>;

  // Thuộc tính tóm tắt thuận tiện (ưu tiên dữ liệu từ RPC)
  basePlanCode: SubscriptionPlanCode | null;
  effectivePlanCode: SubscriptionPlanCode | null;
  effectivePlanName: string | null;
  subscriptionStatus: SubscriptionStatus | null;
  featureCodes: FeatureCode[];
  startedAt: string | null;
  expiresAt: string | null;
  graceUntil: string | null;
  isFallbackFree: boolean;
  isExpired: boolean;
  inGracePeriod: boolean;

  // Hạn mức AI từ RPC
  aiDailyLimit: number;
  aiMonthlyLimit: number;
  aiDailyUsed: number;
  aiDailyRemaining: number;
  aiMonthlyUsed: number;
  aiMonthlyRemaining: number;
  quotaTimezone: string;

  // Trạng thái tải dữ liệu tài khoản
  loading: boolean;
  isReady: boolean;
  error: string | null;
  errorKind: SubscriptionErrorKind | null;
  lastSyncedAt: string | null;

  // Danh mục gói công khai từ DB (dùng cho PricingView)
  publicPlans: PublicPlanRecord[] | null;
  publicPlansLoading: boolean;
  publicPlansError: string | null;
  publicPlansErrorKind: SubscriptionErrorKind | null;

  // Thao tác
  hasFeature: (featureCode: FeatureCode) => boolean;
  refresh: () => Promise<void>;
  refreshPublicPlans: () => Promise<void>;
}

const SubscriptionContext = createContext<SubscriptionContextValue | undefined>(undefined);

export const SubscriptionProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { user, loading: authLoading, isConfigured } = useAuth();

  const [subscription, setSubscription] = useState<MySubscriptionData | null>(null);
  const [entitlements, setEntitlements] = useState<MyEntitlementsData | null>(null);
  const [aiUsage, setAiUsage] = useState<MyAiUsageData | null>(null);
  const [activeOverride, setActiveOverride] = useState<ActiveEntitlementOverrideData | null>(null);
  const [trialStatus, setTrialStatus] = useState<MyTrialStatusData | null>(null);
  const [trialJustActivated, setTrialJustActivated] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [errorKind, setErrorKind] = useState<SubscriptionErrorKind | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  const [publicPlans, setPublicPlans] = useState<PublicPlanRecord[] | null>(null);
  const [publicPlansLoading, setPublicPlansLoading] = useState<boolean>(false);
  const [publicPlansError, setPublicPlansError] = useState<string | null>(null);
  const [publicPlansErrorKind, setPublicPlansErrorKind] =
    useState<SubscriptionErrorKind | null>(null);

  // Chống race condition khi đổi tài khoản / đăng xuất giữa chừng và chống vòng lặp request
  const accountSeqRef = useRef<number>(0);
  const plansSeqRef = useRef<number>(0);
  const loadedForUserIdRef = useRef<string | null>(null);
  const loadedPlansKeyRef = useRef<string | null>(null);
  const autoClaimAttemptedForRef = useRef<string | null>(null);

  const resetAccountState = useCallback(() => {
    setSubscription(null);
    setEntitlements(null);
    setAiUsage(null);
    setActiveOverride(null);
    setTrialStatus(null);
    setTrialJustActivated(false);
    setError(null);
    setErrorKind(null);
    setLastSyncedAt(null);
    setLoading(false);
  }, []);

  const loadAccountSubscription = useCallback(
    async (targetUserId: string) => {
      const seq = ++accountSeqRef.current;

      // Xóa state của tài khoản trước ngay lập tức để không bao giờ lẫn quyền
      setSubscription(null);
      setEntitlements(null);
      setAiUsage(null);
      setActiveOverride(null);
      setError(null);
      setErrorKind(null);

      if (!isConfigured) {
        setErrorKind('supabase_not_configured');
        setError('Ứng dụng chưa được cấu hình kết nối Supabase.');
        setLoading(false);
        return;
      }

      if (!isValidUuid(targetUserId)) {
        setErrorKind('demo_account');
        setError('Tài khoản trải nghiệm cục bộ không hỗ trợ đồng bộ gói dịch vụ từ máy chủ.');
        setLoading(false);
        return;
      }

      setLoading(true);

      const [subRes, entRes, usageRes, overrideRes, trialRes] = await Promise.all([
        getMySubscription(),
        getMyEntitlements(),
        getMyAiUsage(),
        getMyActiveEntitlementOverride(),
        getMyTrialStatus(),
      ]);

      // Nếu người dùng đã đăng xuất hoặc đổi sang tài khoản khác trong lúc chờ -> bỏ qua kết quả cũ
      if (seq !== accountSeqRef.current) {
        return;
      }

      if (!subRes.ok || !entRes.ok) {
        const failed = !entRes.ok ? entRes : subRes;
        setSubscription(subRes.ok ? subRes.data : null);
        setEntitlements(entRes.ok ? entRes.data : null);
        setAiUsage(usageRes.ok ? usageRes.data : null);
        setActiveOverride(overrideRes.ok ? overrideRes.data : null);
        setTrialStatus(trialRes);
        setErrorKind(failed.ok ? 'rpc_error' : failed.errorKind);
        setError(failed.ok ? 'Không thể tải thông tin gói sử dụng.' : failed.errorMessage);
        setLoading(false);
        return;
      }

      setSubscription(subRes.data);
      setEntitlements(entRes.data);
      setAiUsage(usageRes.ok ? usageRes.data : null);
      setActiveOverride(overrideRes.ok ? overrideRes.data : null);
      setTrialStatus(trialRes);

      // Đồng bộ nhắc nhở sắp hết hạn (6h / 1h / đã hết hạn) một cách không gây gián đoạn
      if (trialRes?.hasTrialGrant && trialRes.trialStatus === 'active') {
        void syncMyTrialNotifications();
      }

      // Tự động kiểm tra & cấp PLUS 24h cho tài khoản mới đã xác minh email (1 lần/phiên)
      if (
        trialRes &&
        trialRes.programEnabled &&
        trialRes.accountTierState === 'FREE' &&
        !trialRes.hasTrialGrant &&
        !trialRes.lastDecision &&
        autoClaimAttemptedForRef.current !== targetUserId
      ) {
        autoClaimAttemptedForRef.current = targetUserId;
        void claimMyPlusTrial().then((claimRes) => {
          if (seq !== accountSeqRef.current) return;
          if (claimRes.ok && claimRes.decision === 'ALLOW_TRIAL' && !claimRes.idempotentReplay) {
            setTrialJustActivated(true);
          }
          if (claimRes.decision !== 'UNAVAILABLE') {
            void loadAccountSubscription(targetUserId);
          }
        });
      }
      if (!usageRes.ok) {
        // Subscription & Entitlements đã có; chỉ ghi nhận cảnh báo nếu lỗi đọc ai_usage
        setErrorKind(usageRes.errorKind);
        setError(usageRes.errorMessage);
      } else {
        setErrorKind(null);
        setError(null);
      }
      setLastSyncedAt(new Date().toISOString());
      setLoading(false);
    },
    [isConfigured]
  );

  const loadPublicPlans = useCallback(async () => {
    const seq = ++plansSeqRef.current;

    if (!isConfigured) {
      setPublicPlans(null);
      setPublicPlansErrorKind('supabase_not_configured');
      setPublicPlansError('Chưa cấu hình kết nối Supabase.');
      setPublicPlansLoading(false);
      return;
    }

    setPublicPlansLoading(true);
    const res = await getPublicPlans();

    if (seq !== plansSeqRef.current) {
      return;
    }

    if (!res.ok) {
      setPublicPlans(null);
      setPublicPlansErrorKind(res.errorKind);
      setPublicPlansError(res.errorMessage);
    } else {
      setPublicPlans(res.data);
      setPublicPlansErrorKind(null);
      setPublicPlansError(null);
    }
    setPublicPlansLoading(false);
  }, [isConfigured]);

  // Đồng bộ theo vòng đời Supabase Auth (đăng nhập / đăng xuất / đổi tài khoản)
  useEffect(() => {
    if (authLoading) return;

    const uid = user?.id ?? null;

    if (!uid) {
      // Đăng xuất: tăng sequence để hủy mọi request cũ đang bay và xóa sạch state gói
      accountSeqRef.current += 1;
      loadedForUserIdRef.current = null;
      resetAccountState();
      return;
    }

    if (loadedForUserIdRef.current !== uid) {
      loadedForUserIdRef.current = uid;
      void loadAccountSubscription(uid);
    }
  }, [authLoading, user?.id, loadAccountSubscription, resetAccountState]);

  // Tải danh mục gói công khai 1 lần cho mỗi trạng thái phiên (guest vs authenticated user)
  useEffect(() => {
    if (authLoading) return;
    const plansKey = user?.id ? `auth:${user.id}` : 'anon';
    if (loadedPlansKeyRef.current !== plansKey) {
      loadedPlansKeyRef.current = plansKey;
      void loadPublicPlans();
    }
  }, [authLoading, user?.id, loadPublicPlans]);

  const refresh = useCallback(async () => {
    if (!user?.id) {
      resetAccountState();
      return;
    }
    loadedForUserIdRef.current = user.id;
    await Promise.all([loadAccountSubscription(user.id), loadPublicPlans()]);
  }, [user?.id, loadAccountSubscription, loadPublicPlans, resetAccountState]);

  const refreshPublicPlans = useCallback(async () => {
    await loadPublicPlans();
  }, [loadPublicPlans]);

  const dismissTrialWelcome = useCallback(() => {
    setTrialJustActivated(false);
  }, []);

  const claimTrialNow = useCallback(
    async (turnstileToken?: string | null): Promise<TrialClaimResponse> => {
      const res = await claimMyPlusTrial(turnstileToken);
      if (res.ok && res.decision === 'ALLOW_TRIAL' && !res.idempotentReplay) {
        setTrialJustActivated(true);
      }
      if (user?.id) {
        await loadAccountSubscription(user.id);
      }
      return res;
    },
    [user?.id, loadAccountSubscription]
  );

  const hasFeature = useCallback(
    (featureCode: FeatureCode) => hasFeatureAccess(entitlements, featureCode),
    [entitlements]
  );

  const basePlanCode = subscription?.planCode ?? null;
  const effectivePlanCode =
    entitlements?.effectivePlanCode ?? subscription?.effectivePlanCode ?? null;
  const effectivePlanName =
    entitlements?.effectivePlanName ?? subscription?.planName ?? null;
  const subscriptionStatus =
    entitlements?.subscriptionStatus ?? subscription?.subscriptionStatus ?? null;
  const featureCodes = entitlements?.featureCodes ?? [];

  const aiDailyLimit =
    aiUsage?.dailyLimit ?? entitlements?.aiDailyLimit ?? subscription?.aiDailyLimit ?? 0;
  const aiMonthlyLimit =
    aiUsage?.monthlyLimit ?? entitlements?.aiMonthlyLimit ?? subscription?.aiMonthlyLimit ?? 0;

  const isReady = Boolean(!loading && subscription && entitlements);

  const contextValue = useMemo<SubscriptionContextValue>(
    () => ({
      subscription,
      entitlements,
      aiUsage,
      activeOverride,
      trialStatus,
      trialJustActivated,
      dismissTrialWelcome,
      claimTrialNow,
      basePlanCode,
      effectivePlanCode,
      effectivePlanName,
      subscriptionStatus,
      featureCodes,
      startedAt: subscription?.startedAt ?? null,
      expiresAt: entitlements?.expiresAt ?? subscription?.expiresAt ?? null,
      graceUntil: subscription?.graceUntil ?? null,
      isFallbackFree: Boolean(entitlements?.isFallbackFree ?? subscription?.isFallbackFree),
      isExpired: Boolean(entitlements?.isExpired ?? subscription?.isExpired),
      inGracePeriod: Boolean(entitlements?.inGracePeriod ?? subscription?.inGracePeriod),
      aiDailyLimit,
      aiMonthlyLimit,
      aiDailyUsed: aiUsage?.dailyUsed ?? 0,
      aiDailyRemaining: aiUsage?.dailyRemaining ?? Math.max(0, aiDailyLimit),
      aiMonthlyUsed: aiUsage?.monthlyUsed ?? 0,
      aiMonthlyRemaining: aiUsage?.monthlyRemaining ?? Math.max(0, aiMonthlyLimit),
      quotaTimezone: aiUsage?.quotaTimezone ?? 'Asia/Ho_Chi_Minh',
      loading,
      isReady,
      error,
      errorKind,
      lastSyncedAt,
      publicPlans,
      publicPlansLoading,
      publicPlansError,
      publicPlansErrorKind,
      hasFeature,
      refresh,
      refreshPublicPlans,
    }),
    [
      subscription,
      entitlements,
      aiUsage,
      activeOverride,
      trialStatus,
      trialJustActivated,
      dismissTrialWelcome,
      claimTrialNow,
      basePlanCode,
      effectivePlanCode,
      effectivePlanName,
      subscriptionStatus,
      featureCodes,
      aiDailyLimit,
      aiMonthlyLimit,
      loading,
      isReady,
      error,
      errorKind,
      lastSyncedAt,
      publicPlans,
      publicPlansLoading,
      publicPlansError,
      publicPlansErrorKind,
      hasFeature,
      refresh,
      refreshPublicPlans,
    ]
  );

  return (
    <SubscriptionContext.Provider value={contextValue}>
      {children}
    </SubscriptionContext.Provider>
  );
};

export const useSubscription = (): SubscriptionContextValue => {
  const ctx = useContext(SubscriptionContext);
  if (!ctx) {
    throw new Error('useSubscription phải được sử dụng bên trong SubscriptionProvider');
  }
  return ctx;
};
