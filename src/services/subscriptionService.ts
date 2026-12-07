import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import type {
  FeatureCode,
  SubscriptionPlanCode,
} from '../config/subscriptionPlans';

// ==============================================================================
// EDUFLOW V2 – PHASE 02B – SUBSCRIPTION & ENTITLEMENTS SERVICE
// ==============================================================================
// - Nguồn dữ liệu có thẩm quyền DUY NHẤT: Supabase RPC & PostgreSQL RLS.
// - KHÔNG lấy gói từ localStorage, KHÔNG tin user_metadata.plan,
//   KHÔNG đọc giá hay hạn mức từ biến môi trường frontend.
// - KHÔNG che giấu lỗi mạng/RLS bằng cách tự trả về gói FREE giả.
// ==============================================================================

export type SubscriptionStatus =
  | 'default_free'
  | 'active'
  | 'grace_period'
  | 'expired'
  | 'cancelled';

export type SubscriptionBillingCycle = 'none' | 'monthly' | 'quarterly' | 'yearly' | 'custom';

export type SubscriptionErrorKind =
  | 'unauthenticated'
  | 'demo_account'
  | 'supabase_not_configured'
  | 'network_error'
  | 'rls_denied'
  | 'schema_missing'
  | 'rpc_error';

export type ServiceResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      errorKind: SubscriptionErrorKind;
      errorMessage: string;
      errorCode?: string;
    };

export interface MySubscriptionData {
  subscriptionId: string | null;
  userId: string;
  planId: string;
  planCode: SubscriptionPlanCode;
  planName: string;
  tierLevel: number;
  subscriptionStatus: SubscriptionStatus;
  effectivePlanCode: SubscriptionPlanCode;
  billingCycle: SubscriptionBillingCycle;
  startedAt: string | null;
  expiresAt: string | null;
  graceUntil: string | null;
  cancelledAt: string | null;
  isFallbackFree: boolean;
  isExpired: boolean;
  inGracePeriod: boolean;
  aiDailyLimit: number;
  aiMonthlyLimit: number;
}

export interface MyEntitlementsData {
  userId: string;
  effectivePlanCode: SubscriptionPlanCode;
  effectivePlanName: string;
  tierLevel: number;
  subscriptionStatus: SubscriptionStatus;
  expiresAt: string | null;
  isFallbackFree: boolean;
  isExpired: boolean;
  inGracePeriod: boolean;
  aiDailyLimit: number;
  aiMonthlyLimit: number;
  featureCodes: FeatureCode[];
}

export interface MyAiUsageData {
  userId: string;
  effectivePlanCode: SubscriptionPlanCode;
  quotaTimezone: string;
  usageDate: string;
  usageMonth: string;
  dailyLimit: number;
  dailyUsed: number;
  dailyRemaining: number;
  monthlyLimit: number;
  monthlyUsed: number;
  monthlyRemaining: number;
}

export interface ActiveEntitlementOverrideData {
  overrideId: string;
  overridePlanCode: SubscriptionPlanCode;
  overridePlanName: string;
  basePlanCode: SubscriptionPlanCode;
  baseExpiresAt: string | null;
  startsAt: string;
  expiresAt: string;
  reason: string;
  sourceLabel: string;
  isActive: boolean;
}

export interface PublicPlanRecord {
  id: string;
  code: SubscriptionPlanCode;
  name: string;
  description: string;
  tierLevel: number;
  priceMonthlyVnd: number | null;
  priceQuarterlyVnd: number | null;
  priceYearlyVnd: number | null;
  isPublic: boolean;
  isPurchasable: boolean;
  purchasableCycles?: Array<'monthly' | 'quarterly' | 'yearly'>;
  aiDailyLimit: number;
  aiMonthlyLimit: number;
  ownFeatureCodes: FeatureCode[];
}

const VALID_PLAN_CODES = new Set<string>(['free', 'basic', 'plus']);

export function isValidUuid(value?: string | null): boolean {
  if (!value) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function normalizePlanCode(raw: unknown): SubscriptionPlanCode {
  if (typeof raw === 'string' && VALID_PLAN_CODES.has(raw)) {
    return raw as SubscriptionPlanCode;
  }
  return 'free';
}

function normalizeSubscriptionStatus(raw: unknown): SubscriptionStatus {
  switch (raw) {
    case 'default_free':
    case 'active':
    case 'grace_period':
    case 'expired':
    case 'cancelled':
      return raw;
    default:
      return 'default_free';
  }
}

function normalizeBillingCycle(raw: unknown): SubscriptionBillingCycle {
  switch (raw) {
    case 'none':
    case 'monthly':
    case 'quarterly':
    case 'yearly':
    case 'custom':
      return raw;
    default:
      return 'none';
  }
}

function pickFirstRow<T>(data: T | T[] | null | undefined): T | null {
  if (!data) return null;
  if (Array.isArray(data)) {
    return data.length > 0 ? data[0] : null;
  }
  return data;
}

export function classifySupabaseError(error: unknown): {
  errorKind: SubscriptionErrorKind;
  errorMessage: string;
  errorCode?: string;
} {
  const errObj = (error && typeof error === 'object' ? error : {}) as {
    code?: string;
    message?: string;
    details?: string;
  };
  const code = typeof errObj.code === 'string' ? errObj.code : undefined;
  const rawMessage =
    typeof errObj.message === 'string'
      ? errObj.message
      : error instanceof Error
      ? error.message
      : String(error || 'Lỗi không xác định');
  const lower = rawMessage.toLowerCase();

  if (
    code === 'PGRST202' ||
    code === 'PGRST205' ||
    code === '42P01' ||
    code === '42883' ||
    lower.includes('could not find the table') ||
    lower.includes('could not find the function')
  ) {
    return {
      errorKind: 'schema_missing',
      errorMessage: 'Cơ sở dữ liệu gói dịch vụ V2 chưa sẵn sàng hoặc thiếu hàm truy vấn.',
      errorCode: code,
    };
  }

  if (
    code === '28000' ||
    lower.includes('unauthenticated') ||
    lower.includes('jwt expired') ||
    lower.includes('invalid jwt')
  ) {
    return {
      errorKind: 'unauthenticated',
      errorMessage: 'Phiên đăng nhập chưa hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.',
      errorCode: code,
    };
  }

  if (
    code === '42501' ||
    lower.includes('permission denied') ||
    lower.includes('row-level security')
  ) {
    return {
      errorKind: 'rls_denied',
      errorMessage: 'Không đủ quyền truy cập dữ liệu gói dịch vụ (RLS).',
      errorCode: code,
    };
  }

  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network request failed') ||
    lower.includes('load failed') ||
    lower.includes('timeout') ||
    lower.includes('aborted')
  ) {
    return {
      errorKind: 'network_error',
      errorMessage: 'Không thể kết nối máy chủ để tải thông tin gói. Vui lòng kiểm tra kết nối mạng.',
      errorCode: code,
    };
  }

  return {
    errorKind: 'rpc_error',
    errorMessage: rawMessage || 'Không thể tải thông tin gói sử dụng từ máy chủ.',
    errorCode: code,
  };
}

function resolveClient(customClient?: SupabaseClient | null): SupabaseClient | null {
  if (customClient !== undefined) return customClient;
  if (!isSupabaseConfigured()) return null;
  return supabase;
}

async function ensureAuthenticatedClient(
  customClient?: SupabaseClient | null
): Promise<
  | { ok: true; client: SupabaseClient; userId: string }
  | { ok: false; errorKind: SubscriptionErrorKind; errorMessage: string }
> {
  const db = resolveClient(customClient);
  if (!db) {
    return {
      ok: false,
      errorKind: 'supabase_not_configured',
      errorMessage: 'Ứng dụng chưa được cấu hình kết nối Supabase.',
    };
  }

  try {
    const {
      data: { session },
      error,
    } = await db.auth.getSession();

    if (error) {
      const classified = classifySupabaseError(error);
      return { ok: false, errorKind: classified.errorKind, errorMessage: classified.errorMessage };
    }

    if (!session?.user) {
      return {
        ok: false,
        errorKind: 'unauthenticated',
        errorMessage: 'Chưa đăng nhập tài khoản giáo viên.',
      };
    }

    if (!isValidUuid(session.user.id)) {
      return {
        ok: false,
        errorKind: 'demo_account',
        errorMessage: 'Tài khoản trải nghiệm cục bộ không có phiên Supabase Auth thật.',
      };
    }

    return { ok: true, client: db, userId: session.user.id };
  } catch (err) {
    const classified = classifySupabaseError(err);
    return { ok: false, errorKind: classified.errorKind, errorMessage: classified.errorMessage };
  }
}

/**
 * 1. Lấy thông tin gói hiện tại của giáo viên đang đăng nhập qua RPC `public.get_my_subscription()`.
 * - Người dùng chưa có bản ghi subscription: RPC trả gói `free` với `subscriptionStatus = 'default_free'`.
 * - Gói hết hạn / bị hủy: RPC trả `effectivePlanCode = 'free'` và `isExpired = true`.
 * - Lỗi mạng / RLS: trả `{ ok: false, errorKind }` — KHÔNG giả lập gói FREE.
 */
export async function getMySubscription(
  customClient?: SupabaseClient | null
): Promise<ServiceResult<MySubscriptionData>> {
  const authCheck = await ensureAuthenticatedClient(customClient);
  if (!authCheck.ok) return authCheck;

  try {
    const { data, error } = await authCheck.client.rpc('get_my_subscription');
    if (error) {
      return { ok: false, ...classifySupabaseError(error) };
    }

    const row = pickFirstRow<Record<string, unknown>>(data);
    if (!row) {
      return {
        ok: false,
        errorKind: 'rpc_error',
        errorMessage: 'Máy chủ không trả về thông tin gói sử dụng.',
      };
    }

    return {
      ok: true,
      data: {
        subscriptionId: typeof row.subscription_id === 'string' ? row.subscription_id : null,
        userId: typeof row.user_id === 'string' ? row.user_id : authCheck.userId,
        planId: typeof row.plan_id === 'string' ? row.plan_id : '',
        planCode: normalizePlanCode(row.plan_code),
        planName: typeof row.plan_name === 'string' ? row.plan_name : 'FREE',
        tierLevel: Number(row.tier_level ?? 0),
        subscriptionStatus: normalizeSubscriptionStatus(row.subscription_status),
        effectivePlanCode: normalizePlanCode(row.effective_plan_code),
        billingCycle: normalizeBillingCycle(row.billing_cycle),
        startedAt: typeof row.started_at === 'string' ? row.started_at : null,
        expiresAt: typeof row.expires_at === 'string' ? row.expires_at : null,
        graceUntil: typeof row.grace_until === 'string' ? row.grace_until : null,
        cancelledAt: typeof row.cancelled_at === 'string' ? row.cancelled_at : null,
        isFallbackFree: Boolean(row.is_fallback_free),
        isExpired: Boolean(row.is_expired),
        inGracePeriod: Boolean(row.in_grace_period),
        aiDailyLimit: Math.max(0, Number(row.ai_daily_limit ?? 0)),
        aiMonthlyLimit: Math.max(0, Number(row.ai_monthly_limit ?? 0)),
      },
    };
  } catch (err) {
    return { ok: false, ...classifySupabaseError(err) };
  }
}

/**
 * 2. Lấy toàn bộ mã quyền (feature_codes) có thẩm quyền từ RPC `public.get_my_entitlements()`.
 * - Kế thừa lũy tiến FREE ⊂ BASIC ⊂ PLUS do PostgreSQL tính trực tiếp.
 */
export async function getMyEntitlements(
  customClient?: SupabaseClient | null
): Promise<ServiceResult<MyEntitlementsData>> {
  const authCheck = await ensureAuthenticatedClient(customClient);
  if (!authCheck.ok) return authCheck;

  try {
    const { data, error } = await authCheck.client.rpc('get_my_entitlements');
    if (error) {
      return { ok: false, ...classifySupabaseError(error) };
    }

    const row = pickFirstRow<Record<string, unknown>>(data);
    if (!row) {
      return {
        ok: false,
        errorKind: 'rpc_error',
        errorMessage: 'Máy chủ không trả về danh sách quyền sử dụng.',
      };
    }

    const rawFeatures = Array.isArray(row.feature_codes) ? row.feature_codes : [];
    const featureCodes = rawFeatures.filter(
      (f): f is FeatureCode => typeof f === 'string' && f.includes('.')
    );

    return {
      ok: true,
      data: {
        userId: typeof row.user_id === 'string' ? row.user_id : authCheck.userId,
        effectivePlanCode: normalizePlanCode(row.effective_plan_code),
        effectivePlanName: typeof row.effective_plan_name === 'string' ? row.effective_plan_name : 'FREE',
        tierLevel: Number(row.tier_level ?? 0),
        subscriptionStatus: normalizeSubscriptionStatus(row.subscription_status),
        expiresAt: typeof row.expires_at === 'string' ? row.expires_at : null,
        isFallbackFree: Boolean(row.is_fallback_free),
        isExpired: Boolean(row.is_expired),
        inGracePeriod: Boolean(row.in_grace_period),
        aiDailyLimit: Math.max(0, Number(row.ai_daily_limit ?? 0)),
        aiMonthlyLimit: Math.max(0, Number(row.ai_monthly_limit ?? 0)),
        featureCodes,
      },
    };
  } catch (err) {
    return { ok: false, ...classifySupabaseError(err) };
  }
}

/**
 * 3. Lấy thống kê lượt AI đã dùng và còn lại qua RPC `public.get_my_ai_usage()`.
 */
export async function getMyAiUsage(
  customClient?: SupabaseClient | null
): Promise<ServiceResult<MyAiUsageData>> {
  const authCheck = await ensureAuthenticatedClient(customClient);
  if (!authCheck.ok) return authCheck;

  try {
    const { data, error } = await authCheck.client.rpc('get_my_ai_usage');
    if (error) {
      return { ok: false, ...classifySupabaseError(error) };
    }

    const row = pickFirstRow<Record<string, unknown>>(data);
    if (!row) {
      return {
        ok: false,
        errorKind: 'rpc_error',
        errorMessage: 'Máy chủ không trả về dữ liệu hạn mức AI.',
      };
    }

    return {
      ok: true,
      data: {
        userId: typeof row.user_id === 'string' ? row.user_id : authCheck.userId,
        effectivePlanCode: normalizePlanCode(row.effective_plan_code),
        quotaTimezone: typeof row.quota_timezone === 'string' ? row.quota_timezone : 'Asia/Ho_Chi_Minh',
        usageDate: typeof row.usage_date === 'string' ? row.usage_date : '',
        usageMonth: typeof row.usage_month === 'string' ? row.usage_month : '',
        dailyLimit: Math.max(0, Number(row.daily_limit ?? 0)),
        dailyUsed: Math.max(0, Number(row.daily_used ?? 0)),
        dailyRemaining: Math.max(0, Number(row.daily_remaining ?? 0)),
        monthlyLimit: Math.max(0, Number(row.monthly_limit ?? 0)),
        monthlyUsed: Math.max(0, Number(row.monthly_used ?? 0)),
        monthlyRemaining: Math.max(0, Number(row.monthly_remaining ?? 0)),
      },
    };
  } catch (err) {
    return { ok: false, ...classifySupabaseError(err) };
  }
}

/**
 * 3b. Lấy thông tin quyền kiểm thử tạm thời đang hiệu lực (Migration 11) qua RPC `public.get_my_active_entitlement_override()`.
 * - Trả `{ ok: true, data: null }` khi tài khoản không có quyền tạm thời hoặc DB chưa áp Migration 11.
 */
export async function getMyActiveEntitlementOverride(
  customClient?: SupabaseClient | null
): Promise<ServiceResult<ActiveEntitlementOverrideData | null>> {
  const authCheck = await ensureAuthenticatedClient(customClient);
  if (!authCheck.ok) return authCheck;

  try {
    const { data, error } = await authCheck.client.rpc('get_my_active_entitlement_override');
    if (error) {
      const classified = classifySupabaseError(error);
      if (classified.errorKind === 'schema_missing') {
        return { ok: true, data: null };
      }
      return { ok: false, ...classified };
    }

    const row = pickFirstRow<Record<string, unknown>>(data);
    if (!row || row.is_active === false) {
      return { ok: true, data: null };
    }

    return {
      ok: true,
      data: {
        overrideId: String(row.override_id || ''),
        overridePlanCode: normalizePlanCode(row.override_plan_code),
        overridePlanName:
          typeof row.override_plan_name === 'string' && row.override_plan_name
            ? row.override_plan_name
            : normalizePlanCode(row.override_plan_code).toUpperCase(),
        basePlanCode: normalizePlanCode(row.base_plan_code),
        baseExpiresAt: typeof row.base_expires_at === 'string' ? row.base_expires_at : null,
        startsAt: typeof row.starts_at === 'string' ? row.starts_at : '',
        expiresAt: typeof row.expires_at === 'string' ? row.expires_at : '',
        reason: typeof row.reason === 'string' ? row.reason : '',
        sourceLabel:
          typeof row.source_label === 'string' && row.source_label
            ? row.source_label
            : 'Quyền kiểm thử do Admin cấp',
        isActive: Boolean(row.is_active ?? true),
      },
    };
  } catch (err) {
    const classified = classifySupabaseError(err);
    if (classified.errorKind === 'schema_missing') {
      return { ok: true, data: null };
    }
    return { ok: false, ...classified };
  }
}

/**
 * 4. Lấy danh mục gói công khai từ `public.subscription_plans` và `public.plan_features`.
 * - Hỗ trợ đầy đủ 3 cột giá (`price_monthly_vnd`, `price_quarterly_vnd`, `price_yearly_vnd`).
 * - Tương thích ngược an toàn nếu Migration 06 chưa chạy trên DB (fallback truy vấn không có `price_quarterly_vnd`).
 * - Không tự gán giá giả nếu cột giá trong DB là NULL.
 */
export async function getPublicPlans(
  customClient?: SupabaseClient | null
): Promise<ServiceResult<PublicPlanRecord[]>> {
  const db = resolveClient(customClient);
  if (!db) {
    return {
      ok: false,
      errorKind: 'supabase_not_configured',
      errorMessage: 'Chưa cấu hình kết nối Supabase.',
    };
  }

  try {
    const primaryRes = await db
      .from('subscription_plans')
      .select(
        'id, code, name, description, tier_level, price_monthly_vnd, price_quarterly_vnd, price_yearly_vnd, is_public, is_purchasable, purchasable_cycles, ai_daily_limit, ai_monthly_limit, plan_features(feature_code, enabled)'
      )
      .eq('is_public', true)
      .order('tier_level', { ascending: true });

    let data: Record<string, unknown>[] | null = primaryRes.data as Record<string, unknown>[] | null;
    let error = primaryRes.error;

    // Tương thích an toàn khi DB chưa có cột `purchasable_cycles` hoặc `price_quarterly_vnd`
    if (
      error &&
      (error.code === '42703' ||
        error.code === 'PGRST204' ||
        String(error.message || '').includes('price_quarterly_vnd') ||
        String(error.message || '').includes('purchasable_cycles'))
    ) {
      const legacyRes = await db
        .from('subscription_plans')
        .select(
          'id, code, name, description, tier_level, price_monthly_vnd, price_yearly_vnd, is_public, is_purchasable, ai_daily_limit, ai_monthly_limit, plan_features(feature_code, enabled)'
        )
        .eq('is_public', true)
        .order('tier_level', { ascending: true });
      data = legacyRes.data as Record<string, unknown>[] | null;
      error = legacyRes.error;
    }

    if (error) {
      return { ok: false, ...classifySupabaseError(error) };
    }

    const rows = Array.isArray(data) ? data : [];
    const mapped: PublicPlanRecord[] = rows.map((row: Record<string, unknown>) => {
      const pfList = Array.isArray(row.plan_features) ? row.plan_features : [];
      const ownFeatureCodes = pfList
        .filter((pf: Record<string, unknown>) => pf && pf.enabled === true && typeof pf.feature_code === 'string')
        .map((pf: Record<string, unknown>) => pf.feature_code as FeatureCode);

      return {
        id: String(row.id ?? ''),
        code: normalizePlanCode(row.code),
        name: typeof row.name === 'string' ? row.name : 'FREE',
        description: typeof row.description === 'string' ? row.description : '',
        tierLevel: Number(row.tier_level ?? 0),
        priceMonthlyVnd:
          typeof row.price_monthly_vnd === 'number' ? row.price_monthly_vnd : null,
        priceQuarterlyVnd:
          typeof row.price_quarterly_vnd === 'number' ? row.price_quarterly_vnd : null,
        priceYearlyVnd:
          typeof row.price_yearly_vnd === 'number' ? row.price_yearly_vnd : null,
        isPublic: Boolean(row.is_public),
        isPurchasable: Boolean(row.is_purchasable),
        purchasableCycles: Array.isArray(row.purchasable_cycles)
          ? row.purchasable_cycles.filter(
              (c): c is 'monthly' | 'quarterly' | 'yearly' =>
                c === 'monthly' || c === 'quarterly' || c === 'yearly'
            )
          : ['monthly', 'quarterly', 'yearly'],
        aiDailyLimit: Math.max(0, Number(row.ai_daily_limit ?? 0)),
        aiMonthlyLimit: Math.max(0, Number(row.ai_monthly_limit ?? 0)),
        ownFeatureCodes,
      };
    });

    return { ok: true, data: mapped };
  } catch (err) {
    return { ok: false, ...classifySupabaseError(err) };
  }
}

/**
 * 5. Kiểm tra quyền truy cập theo mã chức năng dựa trực tiếp trên kết quả RPC `get_my_entitlements`.
 * - Trả `false` khi chưa có dữ liệu entitlements hoặc đang lỗi — TUYỆT ĐỐI không tự mở quyền khi lỗi.
 */
export function hasFeatureAccess(
  entitlements: Pick<MyEntitlementsData, 'featureCodes'> | null | undefined,
  featureCode: FeatureCode
): boolean {
  if (!entitlements || !Array.isArray(entitlements.featureCodes)) {
    return false;
  }
  return entitlements.featureCodes.includes(featureCode);
}

export interface SubscriptionHistoryRow {
  id: string;
  subscriptionId: string | null;
  planCode: SubscriptionPlanCode;
  planName: string;
  action: string;
  actorType: string;
  reason: string;
  createdAt: string;
  metadata: Record<string, unknown>;
}

export type ExpiryWarningLevel = 'expired' | '1_day' | '3_days' | '7_days' | null;

export interface ExpiryWarningInfo {
  level: ExpiryWarningLevel;
  daysRemaining: number | null;
  message: string | null;
}

/**
 * Tính cảnh báo hết hạn hiển thị trong ứng dụng (7 ngày / 3 ngày / 1 ngày / đã hết hạn).
 * Chỉ hiển thị thông báo in-app — KHÔNG tự gửi email hay SMS.
 */
export function computeExpiryWarning(params: {
  planCode: SubscriptionPlanCode | null;
  expiresAt: string | null;
  isExpired: boolean;
  now?: Date;
}): ExpiryWarningInfo {
  if (params.isExpired) {
    return {
      level: 'expired',
      daysRemaining: 0,
      message:
        'Gói trả phí trước đây của Thầy/Cô đã hết hạn. Hệ thống đã chuyển về quyền FREE và bảo toàn toàn bộ tài liệu đã tạo.',
    };
  }

  if (!params.planCode || params.planCode === 'free' || !params.expiresAt) {
    return { level: null, daysRemaining: null, message: null };
  }

  const expMs = new Date(params.expiresAt).getTime();
  if (Number.isNaN(expMs)) {
    return { level: null, daysRemaining: null, message: null };
  }

  const nowMs = (params.now ?? new Date()).getTime();
  const diffMs = expMs - nowMs;

  if (diffMs <= 0) {
    return {
      level: 'expired',
      daysRemaining: 0,
      message:
        'Gói dịch vụ của Thầy/Cô đã đến thời điểm hết hạn. Vui lòng gia hạn để tiếp tục sử dụng các công cụ AI.',
    };
  }

  const daysRemaining = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
  if (daysRemaining <= 1) {
    return {
      level: '1_day',
      daysRemaining,
      message: `Gói ${params.planCode.toUpperCase()} chỉ còn khoảng 1 ngày sử dụng. Thầy/Cô có thể gia hạn trước để không gián đoạn (EduFlow không tự trừ tiền gia hạn).`,
    };
  }
  if (daysRemaining <= 3) {
    return {
      level: '3_days',
      daysRemaining,
      message: `Gói ${params.planCode.toUpperCase()} còn ${daysRemaining} ngày trước khi hết hạn. Gia hạn trước sẽ cộng nối tiếp vào ngày hết hạn hiện tại.`,
    };
  }
  if (daysRemaining <= 7) {
    return {
      level: '7_days',
      daysRemaining,
      message: `Gói ${params.planCode.toUpperCase()} còn ${daysRemaining} ngày sử dụng. Thầy/Cô có thể chủ động gia hạn bất cứ lúc nào.`,
    };
  }

  return { level: null, daysRemaining, message: null };
}

/**
 * 6. Lấy lịch sử đăng ký / gia hạn gói của giáo viên hiện tại qua RPC `get_my_subscription_history`.
 */
export async function getMySubscriptionHistory(
  limit = 20,
  customClient?: SupabaseClient | null
): Promise<ServiceResult<SubscriptionHistoryRow[]>> {
  const authCheck = await ensureAuthenticatedClient(customClient);
  if (!authCheck.ok) return authCheck;

  try {
    const { data, error } = await authCheck.client.rpc('get_my_subscription_history', {
      p_limit: limit,
    });
    if (error) {
      return { ok: false, ...classifySupabaseError(error) };
    }
    const rows = Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
    return {
      ok: true,
      data: rows.map((r) => ({
        id: String(r.id || ''),
        subscriptionId: typeof r.subscription_id === 'string' ? r.subscription_id : null,
        planCode: normalizePlanCode(r.plan_code),
        planName: typeof r.plan_name === 'string' ? r.plan_name : 'FREE',
        action: String(r.action || 'assign'),
        actorType: String(r.actor_type || 'system'),
        reason: String(r.reason || ''),
        createdAt: String(r.created_at || ''),
        metadata:
          typeof r.metadata === 'object' && r.metadata !== null
            ? (r.metadata as Record<string, unknown>)
            : {},
      })),
    };
  } catch (err) {
    return { ok: false, ...classifySupabaseError(err) };
  }
}
