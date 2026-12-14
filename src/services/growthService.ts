// ==============================================================================
// EDUFLOW V2 – Ưu đãi, giới thiệu đồng nghiệp, phần thưởng, cộng tác viên, trung tâm hướng dẫn.
// Mọi điều kiện / số tiền / phần thưởng do máy chủ (RPC Migration 18) quyết định.
// ==============================================================================
import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase, isSupabaseConfigured } from '../lib/supabase';

export type GrowthResult<T> = { ok: true; data: T } | { ok: false; code: string; message: string };

export const GROWTH_MESSAGES: Record<string, string> = {
  RPC_NOT_DEPLOYED: 'Tính năng đang được chuẩn bị.',
  PROGRAM_DISABLED: 'Chương trình hiện chưa mở.',
  REFERRAL_CODE_INVALID: 'Mã giới thiệu không hợp lệ.',
  SELF_REFERRAL: 'Không thể dùng mã giới thiệu của chính bạn.',
  ALREADY_ATTRIBUTED: 'Tài khoản đã được ghi nhận người giới thiệu.',
  ALREADY_CUSTOMER: 'Mã giới thiệu chỉ áp dụng cho tài khoản chưa mua gói.',
  REFERRAL_WINDOW_EXPIRED: 'Đã quá thời hạn nhập mã giới thiệu.',
  REFERRAL_LOOP: 'Không thể giới thiệu lẫn nhau.',
  REWARD_NOT_FOUND: 'Không tìm thấy phần thưởng.',
  REWARD_EXPIRED: 'Phần thưởng đã hết hạn kích hoạt.',
  REWARD_AUTO_APPLIED: 'Phần thưởng này tự cộng vào gói cá nhân trả phí của bạn.',
  ACTIVE_OVERRIDE_EXISTS: 'Bạn đang có quyền PLUS tạm thời khác. Hãy kích hoạt sau.',
  REAPPLY_TOO_SOON: 'Vui lòng đăng ký lại sau 30 ngày.',
  INVALID_INPUT: 'Thông tin chưa hợp lệ.',
  NETWORK_ERROR: 'Lỗi kết nối. Vui lòng thử lại.',
};

export function classifyGrowthError(raw: string | null | undefined, pgCode?: string | null): { code: string; message: string } {
  const text = String(raw || '');
  if (pgCode === 'PGRST202' || pgCode === 'PGRST205' || /could not find the (function|table)/i.test(text)) {
    return { code: 'RPC_NOT_DEPLOYED', message: GROWTH_MESSAGES.RPC_NOT_DEPLOYED };
  }
  const upper = text.toUpperCase();
  for (const code of Object.keys(GROWTH_MESSAGES).sort((a, b) => b.length - a.length)) {
    if (upper.includes(code)) return { code, message: GROWTH_MESSAGES[code] };
  }
  return { code: 'UNKNOWN_ERROR', message: 'Không thể thực hiện lúc này. Vui lòng thử lại.' };
}

function db(custom?: SupabaseClient | null): SupabaseClient | null {
  if (custom !== undefined) return custom;
  return isSupabaseConfigured() ? supabase : null;
}

async function rpc<T>(name: string, args: Record<string, unknown> | undefined, map: (raw: unknown) => T, c?: SupabaseClient | null): Promise<GrowthResult<T>> {
  const d = db(c);
  if (!d) return { ok: false, code: 'NETWORK_ERROR', message: GROWTH_MESSAGES.NETWORK_ERROR };
  try {
    const { data, error } = args ? await d.rpc(name, args) : await d.rpc(name);
    if (error) {
      const x = classifyGrowthError(error.message, (error as { code?: string }).code);
      return { ok: false, ...x };
    }
    return { ok: true, data: map(data) };
  } catch {
    return { ok: false, code: 'NETWORK_ERROR', message: GROWTH_MESSAGES.NETWORK_ERROR };
  }
}

const n = (v: unknown) => Number(v ?? 0) || 0;
const s = (v: unknown) => (typeof v === 'string' && v ? v : null);

// ---------------- Liên kết giới thiệu (?ref=EDU-XXXXXX) ----------------
const REF_KEY = 'eduflow_referral_code';
const REF_REGEX = /^EDU-[A-Z0-9]{6}$/;

export function normalizeReferralCode(raw: string | null | undefined): string | null {
  const v = String(raw || '').trim().toUpperCase();
  return REF_REGEX.test(v) ? v : null;
}

export function buildReferralLink(origin: string, code: string): string {
  return `${origin.replace(/\/+$/, '')}/?ref=${encodeURIComponent(code)}`;
}

/** Lưu mã từ URL vào localStorage để giữ qua bước đăng ký / xác minh email (không quyết định quyền lợi). */
export function captureReferralFromUrl(search?: string): string | null {
  const raw = typeof search === 'string' ? search : typeof window !== 'undefined' ? window.location.search : '';
  let code: string | null = null;
  try {
    code = normalizeReferralCode(new URLSearchParams(raw).get('ref'));
  } catch {
    code = null;
  }
  if (code) {
    try {
      localStorage.setItem(REF_KEY, code);
    } catch {
      /* ignore */
    }
  }
  return code;
}
export function readStoredReferralCode(): string | null {
  try {
    return normalizeReferralCode(localStorage.getItem(REF_KEY));
  } catch {
    return null;
  }
}
export function clearStoredReferralCode(): void {
  try {
    localStorage.removeItem(REF_KEY);
  } catch {
    /* ignore */
  }
}

/** Mã kết thúc (không thử lại): thành công hoặc bị từ chối vĩnh viễn. PROGRAM_DISABLED/mạng thì giữ lại để thử sau. */
export function isFinalReferralOutcome(code: string | null): boolean {
  return code === null || !['PROGRAM_DISABLED', 'RPC_NOT_DEPLOYED', 'NETWORK_ERROR', 'UNKNOWN_ERROR'].includes(code);
}

export const claimReferralCode = (code: string, c?: SupabaseClient | null) =>
  rpc('claim_referral_code', { p_code: code }, (raw) => {
    const r = (raw || {}) as Record<string, unknown>;
    return { ok: Boolean(r.ok), code: s(r.code), source: s(r.source) };
  }, c);

export interface ReferralCenter {
  code: string;
  referralEnabled: boolean;
  affiliateEnabled: boolean;
  referrerRewardDays: number;
  invitedCount: number;
  qualifiedCount: number;
  rewardDaysGranted: number;
  rewardDaysPending: number;
}
export const getMyReferralCenter = (c?: SupabaseClient | null) =>
  rpc('get_my_referral_center', undefined, (raw): ReferralCenter => {
    const r = (raw || {}) as Record<string, unknown>;
    return {
      code: String(r.code || ''),
      referralEnabled: Boolean(r.referral_enabled),
      affiliateEnabled: Boolean(r.affiliate_enabled),
      referrerRewardDays: n(r.referrer_reward_days) || 7,
      invitedCount: n(r.invited_count),
      qualifiedCount: n(r.qualified_count),
      rewardDaysGranted: n(r.reward_days_granted),
      rewardDaysPending: n(r.reward_days_pending),
    };
  }, c);

export interface RewardItem {
  id: string;
  rewardType: 'referral_days' | 'feedback_plus_days';
  days: number;
  status: 'pending' | 'granted' | 'revoked' | 'expired';
  grantMethod: string | null;
  sourceId: string | null;
  claimDeadline: string | null;
  grantedAt: string | null;
  createdAt: string;
}
export const getMyRewards = (c?: SupabaseClient | null) =>
  rpc('get_my_rewards', undefined, (raw): RewardItem[] =>
    (Array.isArray(raw) ? raw : []).map((x: Record<string, unknown>) => ({
      id: String(x.id),
      rewardType: x.reward_type === 'feedback_plus_days' ? 'feedback_plus_days' : 'referral_days',
      days: n(x.days),
      status: (['pending', 'granted', 'revoked', 'expired'].includes(String(x.status)) ? x.status : 'pending') as RewardItem['status'],
      grantMethod: s(x.grant_method),
      sourceId: s(x.source_id),
      claimDeadline: s(x.claim_deadline),
      grantedAt: s(x.granted_at),
      createdAt: String(x.created_at || ''),
    })), c);

export const claimMyReward = (id: string, c?: SupabaseClient | null) =>
  rpc('claim_my_reward', { p_reward_id: id }, (raw) => (raw || {}) as Record<string, unknown>, c);

export interface AffiliateDashboard {
  status: 'none' | 'applied' | 'approved' | 'suspended' | 'rejected';
  commissionRatePercent: number;
  code: string | null;
  signups: number;
  payingCustomers: number;
  orders: number;
  revenueVnd: number;
  pendingVnd: number;
  approvedVnd: number;
  paidVnd: number;
  payouts: Array<{ totalVnd: number; reference: string; paidAt: string }>;
}
export const getMyAffiliateDashboard = (c?: SupabaseClient | null) =>
  rpc('get_my_affiliate_dashboard', undefined, (raw): AffiliateDashboard => {
    const r = (raw || {}) as Record<string, unknown>;
    const st = String(r.status || 'none');
    return {
      status: (['applied', 'approved', 'suspended', 'rejected'].includes(st) ? st : 'none') as AffiliateDashboard['status'],
      commissionRatePercent: n(r.commission_rate_bps) / 100,
      code: s(r.code),
      signups: n(r.signups),
      payingCustomers: n(r.paying_customers),
      orders: n(r.orders),
      revenueVnd: n(r.revenue_vnd),
      pendingVnd: n(r.commission_pending_vnd),
      approvedVnd: n(r.commission_approved_vnd),
      paidVnd: n(r.commission_paid_vnd),
      payouts: (Array.isArray(r.payouts) ? r.payouts : []).map((p: Record<string, unknown>) => ({
        totalVnd: n(p.total_vnd), reference: String(p.reference || ''), paidAt: String(p.paid_at || ''),
      })),
    };
  }, c);

export const applyAffiliate = (payoutName: string, payoutDetails: string, note: string, c?: SupabaseClient | null) =>
  rpc('apply_affiliate', { p_payout_name: payoutName.trim(), p_payout_details: payoutDetails.trim(), p_note: note.trim() || null },
    (raw) => (raw || {}) as Record<string, unknown>, c);

export interface OfferItem {
  id: string;
  name: string;
  code: string | null;
  isAuto: boolean;
  description: string;
  discountLabel: string;
  plans: string[];
  cycles: string[];
  scopes: string[];
  endsAt: string;
}
export function formatDiscountLabel(type: unknown, value: unknown, max: unknown): string {
  const v = n(value);
  if (type === 'percentage') return `Giảm ${v}%${n(max) > 0 ? ` (tối đa ${new Intl.NumberFormat('vi-VN').format(n(max))}đ)` : ''}`;
  if (type === 'fixed_amount') return `Giảm ${new Intl.NumberFormat('vi-VN').format(v)}đ`;
  return `Giá còn ${new Intl.NumberFormat('vi-VN').format(v)}đ`;
}
export const getMyOffers = (c?: SupabaseClient | null) =>
  rpc('get_my_offers', undefined, (raw): OfferItem[] =>
    (Array.isArray(raw) ? raw : []).map((x: Record<string, unknown>) => ({
      id: String(x.id),
      name: String(x.name || ''),
      code: s(x.code),
      isAuto: x.application_mode === 'auto',
      description: String(x.description || ''),
      discountLabel: formatDiscountLabel(x.discount_type, x.discount_value, x.max_discount_vnd),
      plans: Array.isArray(x.plans) ? (x.plans as string[]) : [],
      cycles: Array.isArray(x.cycles) ? (x.cycles as string[]) : [],
      scopes: Array.isArray(x.scopes) ? (x.scopes as string[]) : [],
      endsAt: String(x.ends_at || ''),
    })), c);

// ---------------- Trung tâm hướng dẫn (faq_items công khai) ----------------
export interface HelpArticle {
  id: string;
  kind: 'faq' | 'guide';
  category: string;
  title: string;
  body: string;
  videoUrl: string | null;
  imageUrl: string | null;
  sortOrder: number;
}
export const HELP_CATEGORY_LABELS: Record<string, string> = {
  account: 'Tài khoản', grading: 'Nhập điểm', classes: 'Quản lý lớp', ocr: 'Quét điểm OCR', voice: 'Nhập điểm bằng giọng nói',
  analytics: 'Tổng hợp & phân tích', exam: 'Tạo đề kiểm tra', lesson_plan_ai: 'Soạn giáo án AI', teaching_assistant: 'Trợ lý giảng dạy',
  plans: 'Gói dịch vụ', payment: 'Thanh toán', renewal: 'Gia hạn', ai_quota: 'Hạn mức AI', export: 'Xuất tài liệu',
  data_security: 'Bảo mật dữ liệu', group: 'Quản lý nhóm', promotions: 'Ưu đãi', referral: 'Giới thiệu đồng nghiệp', affiliate: 'Cộng tác viên',
};
export async function getHelpArticles(c?: SupabaseClient | null): Promise<GrowthResult<HelpArticle[]>> {
  const d = db(c);
  if (!d) return { ok: false, code: 'NETWORK_ERROR', message: GROWTH_MESSAGES.NETWORK_ERROR };
  try {
    type Row = Record<string, unknown>;
    let res: { data: Row[] | null; error: { message: string; code?: string } | null } = await d
      .from('faq_items').select('id, kind, category, question, answer, video_url, image_url, sort_order')
      .eq('is_visible', true).order('category').order('sort_order');
    if (res.error && /kind|video_url|image_url/.test(res.error.message || '')) {
      // Trước Migration 18: chỉ có FAQ
      res = await d.from('faq_items').select('id, category, question, answer, sort_order').eq('is_visible', true).order('category').order('sort_order');
    }
    if (res.error) return { ok: false, ...classifyGrowthError(res.error.message, res.error.code) };
    return {
      ok: true,
      data: (res.data || []).map((x: Record<string, unknown>) => ({
        id: String(x.id), kind: x.kind === 'guide' ? 'guide' : 'faq', category: String(x.category || ''),
        title: String(x.question || ''), body: String(x.answer || ''), videoUrl: s(x.video_url), imageUrl: s(x.image_url),
        sortOrder: n(x.sort_order),
      })),
    };
  } catch {
    return { ok: false, code: 'NETWORK_ERROR', message: GROWTH_MESSAGES.NETWORK_ERROR };
  }
}

export function filterHelpArticles(items: HelpArticle[], query: string, category: string): HelpArticle[] {
  const q = query.trim().toLowerCase();
  return items.filter((a) => (category === 'all' || a.category === category)
    && (!q || a.title.toLowerCase().includes(q) || a.body.toLowerCase().includes(q)));
}
