import { useSubscription } from '../context/SubscriptionContext';

/**
 * Hook thống nhất truy xuất gói sử dụng, quyền theo featureCode và hạn mức AI từ Supabase RPC.
 * Không hardcode tên gói rải rác ở các component — luôn dùng `hasFeature(featureCode)`.
 */
export function useEntitlements() {
  const ctx = useSubscription();

  return {
    basePlanCode: ctx.basePlanCode,
    activeOverride: ctx.activeOverride,
    planCode: ctx.effectivePlanCode,
    planName: ctx.effectivePlanName,
    subscriptionStatus: ctx.subscriptionStatus,
    billingCycle: ctx.subscription?.billingCycle ?? 'none',
    featureCodes: ctx.featureCodes,
    startedAt: ctx.startedAt,
    expiresAt: ctx.expiresAt,
    graceUntil: ctx.graceUntil,
    isFallbackFree: ctx.isFallbackFree,
    isExpired: ctx.isExpired,
    inGracePeriod: ctx.inGracePeriod,
    aiDailyLimit: ctx.aiDailyLimit,
    aiMonthlyLimit: ctx.aiMonthlyLimit,
    aiDailyUsed: ctx.aiDailyUsed,
    aiDailyRemaining: ctx.aiDailyRemaining,
    aiMonthlyUsed: ctx.aiMonthlyUsed,
    aiMonthlyRemaining: ctx.aiMonthlyRemaining,
    quotaTimezone: ctx.quotaTimezone,
    loading: ctx.loading,
    isReady: ctx.isReady,
    error: ctx.error,
    errorKind: ctx.errorKind,
    lastSyncedAt: ctx.lastSyncedAt,
    hasFeature: ctx.hasFeature,
    refresh: ctx.refresh,
  };
}
