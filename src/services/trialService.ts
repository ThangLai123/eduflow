import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { isValidUuid } from './subscriptionService';

export type AccountTierState =
  | 'FREE'
  | 'PLUS_TRIAL'
  | 'BASIC_PAID'
  | 'PLUS_PAID'
  | 'ADMIN_TEMPORARY_OVERRIDE';

export type TrialGrantStatus = 'none' | 'active' | 'expired' | 'converted_to_paid' | 'revoked';
export type TrialDecision = 'ALLOW_TRIAL' | 'DENY_TRIAL' | 'REVIEW_REQUIRED';

export interface PublicTrialOffer {
  enabled: boolean;
  durationHours: number;
  aiQuotaLimit: number;
  requireTurnstile: boolean;
}

export interface MyTrialStatusData {
  serverNow: string;
  serverOffsetMs: number;
  accountTierState: AccountTierState;
  programEnabled: boolean;
  configuredDurationHours: number;
  configuredAiQuotaLimit: number;
  hasTrialGrant: boolean;
  trialStatus: TrialGrantStatus;
  trialId: string | null;
  trialSource: 'auto_new_user_trial' | 'admin_exception_approved' | null;
  trialStartsAt: string | null;
  trialExpiresAt: string | null;
  remainingSeconds: number;
  trialAiLimit: number;
  trialAiUsed: number;
  trialAiRemaining: number;
  lastDecision: TrialDecision | null;
  canRequestException: boolean;
  exceptionStatus: 'pending' | 'approved' | 'rejected' | null;
  exceptionReviewNote: string | null;
}

export interface TrialClaimResponse {
  ok: boolean;
  decision: TrialDecision | 'UNAVAILABLE';
  idempotentReplay: boolean;
  message: string;
  errorCode?: string;
}

const SIGNED_DEVICE_TOKEN_STORAGE_KEY = 'eduflow_signed_dt_v1';

function readStoredSignedDeviceToken(): string | null {
  try {
    const val = localStorage.getItem(SIGNED_DEVICE_TOKEN_STORAGE_KEY);
    return val && val.startsWith('eduflow_dt_v1.') ? val : null;
  } catch {
    return null;
  }
}

function saveStoredSignedDeviceToken(token: string | null | undefined): void {
  if (!token || !token.startsWith('eduflow_dt_v1.')) return;
  try {
    localStorage.setItem(SIGNED_DEVICE_TOKEN_STORAGE_KEY, token);
  } catch {
    // Ignore storage restriction in strict privacy mode
  }
}

function getTrialClaimFunctionUrl(): string | null {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  if (!url) return null;
  return `${url.replace(/\/+$/, '')}/functions/v1/trial-claim`;
}

function getAnonKey(): string {
  return (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) || '';
}

/**
 * Tính số giây còn lại dựa trên mốc `server_now` của máy chủ (KHÔNG phụ thuộc đồng hồ máy khách).
 */
export function computeServerSyncedRemainingSeconds(
  expiresAtIso: string | null | undefined,
  serverOffsetMs: number,
  clientNowMs = Date.now()
): number {
  if (!expiresAtIso) return 0;
  const expMs = new Date(expiresAtIso).getTime();
  if (Number.isNaN(expMs)) return 0;
  const estimatedServerNowMs = clientNowMs + serverOffsetMs;
  return Math.max(0, Math.floor((expMs - estimatedServerNowMs) / 1000));
}

export function formatTrialCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

/**
 * Yêu cầu máy chủ cấp/xác nhận Device Token ký HMAC-SHA256 kèm HttpOnly cookie.
 */
export async function ensureServerSignedDeviceToken(): Promise<string | null> {
  const fnUrl = getTrialClaimFunctionUrl();
  if (!fnUrl || !isSupabaseConfigured()) return readStoredSignedDeviceToken();

  const existing = readStoredSignedDeviceToken();
  try {
    const res = await fetch(fnUrl, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        apikey: getAnonKey(),
        ...(existing ? { 'x-eduflow-device-token': existing } : {}),
      },
      body: JSON.stringify({
        action: 'issue_device_token',
        ...(existing ? { deviceToken: existing } : {}),
      }),
    });
    if (!res.ok) return existing;
    const json = (await res.json()) as { ok?: boolean; deviceToken?: string };
    if (json.ok && typeof json.deviceToken === 'string') {
      saveStoredSignedDeviceToken(json.deviceToken);
      return json.deviceToken;
    }
  } catch {
    // Graceful fallback when Edge Function is not yet deployed on Production
  }
  return existing;
}

export async function getPublicTrialOffer(): Promise<PublicTrialOffer> {
  const fallback: PublicTrialOffer = {
    enabled: false,
    durationHours: 24,
    aiQuotaLimit: 10,
    requireTurnstile: false,
  };
  if (!isSupabaseConfigured() || !supabase) return fallback;

  try {
    const { data, error } = await supabase.rpc('get_public_trial_offer');
    if (error || !data || typeof data !== 'object') return fallback;
    const row = data as Record<string, unknown>;
    return {
      enabled: Boolean(row.enabled),
      durationHours: Math.max(1, Number(row.duration_hours ?? 24)),
      aiQuotaLimit: Math.max(1, Number(row.ai_quota_limit ?? 10)),
      requireTurnstile: Boolean(row.require_turnstile),
    };
  } catch {
    return fallback;
  }
}

export async function getMyTrialStatus(): Promise<MyTrialStatusData | null> {
  if (!isSupabaseConfigured() || !supabase) return null;
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session?.user || !isValidUuid(session.user.id)) return null;

  try {
    const reqAt = Date.now();
    const { data, error } = await supabase.rpc('get_my_trial_status');
    if (error || !data || typeof data !== 'object') return null;

    const r = data as Record<string, unknown>;
    const serverNow =
      typeof r.server_now === 'string' ? r.server_now : new Date(reqAt).toISOString();
    const serverMs = new Date(serverNow).getTime();
    const serverOffsetMs = Number.isNaN(serverMs) ? 0 : serverMs - Date.now();

    const rawTier = String(r.account_tier_state || 'FREE');
    const accountTierState: AccountTierState =
      rawTier === 'PLUS_TRIAL' ||
      rawTier === 'BASIC_PAID' ||
      rawTier === 'PLUS_PAID' ||
      rawTier === 'ADMIN_TEMPORARY_OVERRIDE'
        ? rawTier
        : 'FREE';

    const rawStatus = String(r.trial_status || 'none');
    const trialStatus: TrialGrantStatus =
      rawStatus === 'active' ||
      rawStatus === 'expired' ||
      rawStatus === 'converted_to_paid' ||
      rawStatus === 'revoked'
        ? rawStatus
        : 'none';

    const rawDecision = typeof r.last_decision === 'string' ? r.last_decision : null;
    const lastDecision: TrialDecision | null =
      rawDecision === 'ALLOW_TRIAL' ||
      rawDecision === 'DENY_TRIAL' ||
      rawDecision === 'REVIEW_REQUIRED'
        ? rawDecision
        : null;

    const rawExc = typeof r.exception_status === 'string' ? r.exception_status : null;
    const exceptionStatus: 'pending' | 'approved' | 'rejected' | null =
      rawExc === 'pending' || rawExc === 'approved' || rawExc === 'rejected' ? rawExc : null;

    return {
      serverNow,
      serverOffsetMs,
      accountTierState,
      programEnabled: Boolean(r.program_enabled),
      configuredDurationHours: Math.max(1, Number(r.configured_duration_hours ?? 24)),
      configuredAiQuotaLimit: Math.max(1, Number(r.configured_ai_quota_limit ?? 10)),
      hasTrialGrant: Boolean(r.has_trial_grant),
      trialStatus,
      trialId: typeof r.trial_id === 'string' ? r.trial_id : null,
      trialSource:
        r.trial_source === 'auto_new_user_trial' || r.trial_source === 'admin_exception_approved'
          ? r.trial_source
          : null,
      trialStartsAt: typeof r.trial_starts_at === 'string' ? r.trial_starts_at : null,
      trialExpiresAt: typeof r.trial_expires_at === 'string' ? r.trial_expires_at : null,
      remainingSeconds: Math.max(0, Number(r.remaining_seconds ?? 0)),
      trialAiLimit: Math.max(0, Number(r.trial_ai_limit ?? 0)),
      trialAiUsed: Math.max(0, Number(r.trial_ai_used ?? 0)),
      trialAiRemaining: Math.max(0, Number(r.trial_ai_remaining ?? 0)),
      lastDecision,
      canRequestException: Boolean(r.can_request_exception),
      exceptionStatus,
      exceptionReviewNote:
        typeof r.exception_review_note === 'string' ? r.exception_review_note : null,
    };
  } catch {
    return null;
  }
}

export async function claimMyPlusTrial(turnstileToken?: string | null): Promise<TrialClaimResponse> {
  const fnUrl = getTrialClaimFunctionUrl();
  if (!fnUrl || !isSupabaseConfigured() || !supabase) {
    return {
      ok: false,
      decision: 'UNAVAILABLE',
      idempotentReplay: false,
      message: 'Hệ thống chưa cấu hình dịch vụ dùng thử.',
    };
  }

  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session?.access_token || !isValidUuid(session.user.id)) {
    return {
      ok: false,
      decision: 'UNAVAILABLE',
      idempotentReplay: false,
      message: 'Vui lòng đăng nhập tài khoản giáo viên hợp lệ.',
    };
  }

  const deviceToken = (await ensureServerSignedDeviceToken()) || readStoredSignedDeviceToken();

  try {
    const res = await fetch(fnUrl, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        apikey: getAnonKey(),
        Authorization: `Bearer ${session.access_token}`,
        ...(deviceToken ? { 'x-eduflow-device-token': deviceToken } : {}),
      },
      body: JSON.stringify({
        action: 'claim',
        ...(deviceToken ? { deviceToken } : {}),
        ...(turnstileToken ? { turnstileToken } : {}),
      }),
    });

    const json = (await res.json()) as {
      ok?: boolean;
      decision?: string;
      idempotentReplay?: boolean;
      message?: string;
      errorCode?: string;
      deviceToken?: string;
    };

    if (json.deviceToken) {
      saveStoredSignedDeviceToken(json.deviceToken);
    }

    const decision: TrialDecision | 'UNAVAILABLE' =
      json.decision === 'ALLOW_TRIAL' ||
      json.decision === 'DENY_TRIAL' ||
      json.decision === 'REVIEW_REQUIRED'
        ? json.decision
        : 'UNAVAILABLE';

    return {
      ok: Boolean(json.ok),
      decision,
      idempotentReplay: Boolean(json.idempotentReplay),
      message:
        typeof json.message === 'string' && json.message
          ? json.message
          : 'Không thể kiểm tra quyền dùng thử lúc này.',
      errorCode: json.errorCode,
    };
  } catch {
    return {
      ok: false,
      decision: 'UNAVAILABLE',
      idempotentReplay: false,
      message: 'Không thể kết nối máy chủ kiểm tra quyền dùng thử.',
    };
  }
}

export async function submitTrialExceptionRequest(
  schoolName: string,
  teacherNote: string
): Promise<{ ok: boolean; error?: string }> {
  if (!isSupabaseConfigured() || !supabase) {
    return { ok: false, error: 'Hệ thống chưa kết nối máy chủ.' };
  }
  try {
    const { error } = await supabase.rpc('submit_trial_exception_request', {
      p_school_name: schoolName.trim(),
      p_teacher_note: teacherNote.trim(),
    });
    if (error) {
      return { ok: false, error: error.message || 'Không thể gửi yêu cầu hỗ trợ.' };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Lỗi kết nối khi gửi yêu cầu hỗ trợ.',
    };
  }
}

export async function syncMyTrialNotifications(): Promise<void> {
  if (!isSupabaseConfigured() || !supabase) return;
  try {
    await supabase.rpc('sync_my_trial_notifications');
  } catch {
    // Non-blocking background sync
  }
}
