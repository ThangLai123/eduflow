import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import type { BillingCycle, SubscriptionPlanCode } from '../config/subscriptionPlans';

// ==============================================================================
// EDUFLOW V2 – PROMOTIONS, ANNOUNCEMENTS & DYNAMIC FAQ SYNC SERVICE (WEB)
// ==============================================================================
// - Đồng bộ ưu đãi, thông báo và FAQ do EduFlow Admin quản lý sang Website giáo viên.
// - Backend là nguồn duy nhất xác định giá cuối cùng (frontend chỉ hiển thị & xem trước).
// - Fallback an toàn, không lỗi khi Migration 13 chưa được áp dụng lên Production.
// ==============================================================================

export interface PublicPromotionItem {
  id: string;
  name: string;
  code: string | null;
  applicationMode: 'auto' | 'code';
  applicablePlanCodes: Array<'basic' | 'plus'>;
  applicableBillingCycles: BillingCycle[];
  discountType: 'percentage' | 'fixed_amount' | 'fixed_price';
  discountValue: number;
  maxDiscountVnd: number | null;
  targetAudience:
    | 'all_eligible'
    | 'new_customers'
    | 'same_plan_renewal'
    | 'plan_upgrade'
    | 'returning_expired'
    | 'specific_users';
  startsAt: string;
  endsAt: string;
  description: string;
  termsText: string;
}

export interface ServerPromoPreviewResult {
  ok: boolean;
  applied: boolean;
  errorCode?: string;
  message?: string;
  promotionId?: string;
  promotionName?: string;
  promotionCode?: string | null;
  originalAmountVnd: number;
  discountAmountVnd: number;
  finalAmountVnd: number;
  endsAt?: string | null;
  termsText?: string;
}

export interface ActiveSystemAnnouncement {
  id: string;
  title: string;
  content: string;
  announcementType: 'promo' | 'feature' | 'maintenance' | 'important';
  startsAt: string;
  endsAt: string | null;
  ctaLabel: string | null;
  ctaTab: string | null;
}

export interface DynamicFaqItem {
  id: string;
  category: string;
  question: string;
  answer: string;
  sortOrder: number;
  showOnLanding: boolean;
}

export interface PublicSystemSettings {
  systemName: string;
  supportEmail: string;
  contactInfo: string;
  maintenanceEnabled: boolean;
  maintenanceNotice: string;
  shortIntro: string;
}

const MIN_PAYOS_VND = 2000;

function getDb(customClient?: SupabaseClient | null): SupabaseClient | null {
  if (customClient !== undefined) return customClient;
  return isSupabaseConfigured() ? supabase : null;
}

/**
 * Tính giá hiển thị tạm thời cho thẻ Bảng giá / Landing từ danh sách ưu đãi công khai còn hạn.
 * KHÔNG thay thế bước xác minh giá cuối cùng ở máy chủ khi tạo đơn hàng.
 */
export function formatPromotionAudienceLabel(
  audience: PublicPromotionItem['targetAudience']
): string {
  switch (audience) {
    case 'new_customers':
      return 'Khách hàng mới';
    case 'same_plan_renewal':
      return 'Gia hạn cùng gói';
    case 'plan_upgrade':
      return 'Nâng cấp lên PLUS';
    case 'returning_expired':
      return 'Khách hàng quay lại';
    case 'specific_users':
      return 'Ưu đãi riêng';
    default:
      return 'Giáo viên đủ điều kiện';
  }
}

export function resolveDisplayPromotionForPlan(params: {
  promotions: PublicPromotionItem[];
  planCode: SubscriptionPlanCode;
  billingCycle: BillingCycle;
  originalAmountVnd: number;
  isRenewalSamePlan?: boolean;
  isUpgradePlan?: boolean;
  isReturningExpired?: boolean;
  nowMs?: number;
}): {
  promotion: PublicPromotionItem;
  originalAmountVnd: number;
  discountAmountVnd: number;
  finalAmountVnd: number;
  savingsPercent: number;
} | null {
  if (params.planCode === 'free' || params.originalAmountVnd < MIN_PAYOS_VND) return null;
  const now = params.nowMs ?? Date.now();

  let best: {
    promotion: PublicPromotionItem;
    originalAmountVnd: number;
    discountAmountVnd: number;
    finalAmountVnd: number;
    savingsPercent: number;
  } | null = null;

  for (const promo of params.promotions) {
    const startMs = new Date(promo.startsAt).getTime();
    const endMs = new Date(promo.endsAt).getTime();
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || startMs > now || endMs <= now) {
      continue;
    }
    if (!promo.applicablePlanCodes.includes(params.planCode)) continue;
    if (!promo.applicableBillingCycles.includes(params.billingCycle)) continue;
    if (promo.targetAudience === 'same_plan_renewal' && !params.isRenewalSamePlan) continue;
    if (promo.targetAudience === 'plan_upgrade' && !params.isUpgradePlan) continue;
    if (promo.targetAudience === 'returning_expired' && !params.isReturningExpired) continue;
    if (
      promo.targetAudience === 'new_customers' &&
      (params.isRenewalSamePlan || params.isUpgradePlan || params.isReturningExpired)
    ) {
      continue;
    }

    let discount = 0;
    let finalVnd = params.originalAmountVnd;
    if (promo.discountType === 'percentage') {
      discount = Math.round((params.originalAmountVnd * promo.discountValue) / 100);
      if (promo.maxDiscountVnd && promo.maxDiscountVnd > 0) {
        discount = Math.min(discount, promo.maxDiscountVnd);
      }
      finalVnd = params.originalAmountVnd - discount;
    } else if (promo.discountType === 'fixed_amount') {
      discount = promo.maxDiscountVnd
        ? Math.min(promo.discountValue, promo.maxDiscountVnd)
        : promo.discountValue;
      finalVnd = params.originalAmountVnd - discount;
    } else {
      finalVnd = promo.discountValue;
      discount = params.originalAmountVnd - finalVnd;
    }

    if (discount <= 0 || finalVnd < MIN_PAYOS_VND || finalVnd >= params.originalAmountVnd) {
      continue;
    }

    if (!best || discount > best.discountAmountVnd) {
      best = {
        promotion: promo,
        originalAmountVnd: params.originalAmountVnd,
        discountAmountVnd: discount,
        finalAmountVnd: finalVnd,
        savingsPercent: Math.round((discount / params.originalAmountVnd) * 100),
      };
    }
  }

  return best;
}

export async function fetchPublicActivePromotions(
  customClient?: SupabaseClient | null
): Promise<PublicPromotionItem[]> {
  const db = getDb(customClient);
  if (!db) return [];
  try {
    const { data, error } = await db.rpc('get_public_active_promotions');
    if (error || !Array.isArray(data)) return [];
    const now = Date.now();
    return (data as Array<Record<string, unknown>>)
      .map((r) => ({
        id: String(r.id),
        name: String(r.name ?? ''),
        code: r.code ? String(r.code) : null,
        applicationMode: (r.application_mode === 'auto' ? 'auto' : 'code') as 'auto' | 'code',
        applicablePlanCodes: Array.isArray(r.applicable_plan_codes)
          ? (r.applicable_plan_codes as Array<'basic' | 'plus'>)
          : [],
        applicableBillingCycles: Array.isArray(r.applicable_billing_cycles)
          ? (r.applicable_billing_cycles as BillingCycle[])
          : [],
        discountType: String(r.discount_type ?? 'percentage') as
          | 'percentage'
          | 'fixed_amount'
          | 'fixed_price',
        discountValue: Number(r.discount_value ?? 0),
        maxDiscountVnd:
          r.max_discount_vnd !== null && r.max_discount_vnd !== undefined
            ? Number(r.max_discount_vnd)
            : null,
        targetAudience: String(r.target_audience ?? 'all_eligible') as PublicPromotionItem['targetAudience'],
        startsAt: String(r.starts_at),
        endsAt: String(r.ends_at),
        description: String(r.description ?? ''),
        termsText: String(r.terms_text ?? ''),
      }))
      .filter((p) => new Date(p.endsAt).getTime() > now);
  } catch {
    return [];
  }
}

export async function previewPromotionServer(params: {
  planCode: 'basic' | 'plus';
  billingCycle: BillingCycle;
  promotionCode?: string | null;
  fallbackOriginalAmountVnd: number;
  client?: SupabaseClient | null;
}): Promise<ServerPromoPreviewResult> {
  const db = getDb(params.client);
  if (!db) {
    return {
      ok: false,
      applied: false,
      errorCode: 'SUPABASE_NOT_CONFIGURED',
      message: 'Chưa kết nối máy chủ để kiểm tra mã ưu đãi.',
      originalAmountVnd: params.fallbackOriginalAmountVnd,
      discountAmountVnd: 0,
      finalAmountVnd: params.fallbackOriginalAmountVnd,
    };
  }

  try {
    const { data, error } = await db.rpc('preview_promotion_for_checkout', {
      p_plan_code: params.planCode,
      p_billing_cycle: params.billingCycle,
      p_promotion_code: params.promotionCode?.trim() ? params.promotionCode.trim().toUpperCase() : null,
    });
    if (error || !data || typeof data !== 'object') {
      return {
        ok: false,
        applied: false,
        errorCode: 'PROMO_SERVICE_UNAVAILABLE',
        message: 'Hệ thống kiểm tra mã ưu đãi chưa sẵn sàng.',
        originalAmountVnd: params.fallbackOriginalAmountVnd,
        discountAmountVnd: 0,
        finalAmountVnd: params.fallbackOriginalAmountVnd,
      };
    }

    const obj = data as Record<string, unknown>;
    return {
      ok: Boolean(obj.ok),
      applied: Boolean(obj.applied),
      errorCode: obj.error_code ? String(obj.error_code) : undefined,
      message: obj.message ? String(obj.message) : undefined,
      promotionId: obj.promotion_id ? String(obj.promotion_id) : undefined,
      promotionName: obj.promotion_name ? String(obj.promotion_name) : undefined,
      promotionCode: obj.promotion_code ? String(obj.promotion_code) : null,
      originalAmountVnd: Number(obj.original_amount_vnd ?? params.fallbackOriginalAmountVnd),
      discountAmountVnd: Number(obj.discount_amount_vnd ?? 0),
      finalAmountVnd: Number(obj.final_amount_vnd ?? params.fallbackOriginalAmountVnd),
      endsAt: obj.ends_at ? String(obj.ends_at) : null,
      termsText: obj.terms_text ? String(obj.terms_text) : undefined,
    };
  } catch {
    return {
      ok: false,
      applied: false,
      errorCode: 'NETWORK_ERROR',
      message: 'Không thể kết nối máy chủ kiểm tra mã ưu đãi.',
      originalAmountVnd: params.fallbackOriginalAmountVnd,
      discountAmountVnd: 0,
      finalAmountVnd: params.fallbackOriginalAmountVnd,
    };
  }
}

export async function fetchMyActiveAnnouncements(
  customClient?: SupabaseClient | null
): Promise<ActiveSystemAnnouncement[]> {
  const db = getDb(customClient);
  if (!db) return [];
  try {
    const { data, error } = await db.rpc('get_my_active_announcements');
    if (error || !Array.isArray(data)) return [];
    return (data as Array<Record<string, unknown>>).map((r) => ({
      id: String(r.id),
      title: String(r.title ?? ''),
      content: String(r.content ?? ''),
      announcementType: String(r.announcement_type ?? 'important') as ActiveSystemAnnouncement['announcementType'],
      startsAt: String(r.starts_at),
      endsAt: r.ends_at ? String(r.ends_at) : null,
      ctaLabel: r.cta_label ? String(r.cta_label) : null,
      ctaTab: r.cta_tab ? String(r.cta_tab) : null,
    }));
  } catch {
    return [];
  }
}

export async function fetchDynamicFaqItems(
  opts?: { landingOnly?: boolean; client?: SupabaseClient | null }
): Promise<DynamicFaqItem[]> {
  const db = getDb(opts?.client);
  if (!db) return [];
  try {
    let query = db
      .from('faq_items')
      .select('id, category, question, answer, sort_order, show_on_landing')
      .eq('is_visible', true)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true })
      .limit(100);

    if (opts?.landingOnly) {
      query = query.eq('show_on_landing', true);
    }

    const { data, error } = await query;
    if (error || !Array.isArray(data)) return [];
    return (data as Array<Record<string, unknown>>).map((r) => ({
      id: String(r.id),
      category: String(r.category ?? 'plans'),
      question: String(r.question ?? ''),
      answer: String(r.answer ?? ''),
      sortOrder: Number(r.sort_order ?? 0),
      showOnLanding: Boolean(r.show_on_landing),
    }));
  } catch {
    return [];
  }
}

export async function fetchPublicSystemSettings(
  customClient?: SupabaseClient | null
): Promise<PublicSystemSettings | null> {
  const db = getDb(customClient);
  if (!db) return null;
  try {
    const { data, error } = await db.from('system_settings').select('key, value');
    if (error || !Array.isArray(data) || data.length === 0) return null;
    const map = new Map<string, unknown>();
    for (const row of data as Array<{ key: string; value: unknown }>) {
      map.set(row.key, row.value);
    }
    return {
      systemName: typeof map.get('system_name') === 'string' ? String(map.get('system_name')) : 'EduFlow',
      supportEmail: typeof map.get('support_email') === 'string' ? String(map.get('support_email')) : '',
      contactInfo: typeof map.get('contact_info') === 'string' ? String(map.get('contact_info')) : '',
      maintenanceEnabled: Boolean(map.get('maintenance_enabled')),
      maintenanceNotice:
        typeof map.get('maintenance_notice') === 'string' ? String(map.get('maintenance_notice')) : '',
      shortIntro: typeof map.get('short_intro') === 'string' ? String(map.get('short_intro')) : '',
    };
  } catch {
    return null;
  }
}
