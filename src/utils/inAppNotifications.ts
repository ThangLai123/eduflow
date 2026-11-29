import type { NavTab } from '../types';
import type { SubscriptionPlanCode } from '../config/subscriptionPlans';
import { computeExpiryWarning } from '../services/subscriptionService';

// ==============================================================================
// EDUFLOW V2 – PHASE 06C – THÔNG BÁO TRONG ỨNG DỤNG (CHỐNG TRÙNG LẶP)
// ==============================================================================
// - Tận dụng trực tiếp dữ liệu Entitlements & Teacher Feedback hiện có.
// - Không tạo bảng DB mới, không gửi email/SMS trả phí, không spam banner lớn.
// ==============================================================================

export interface InAppAlertItem {
  id: string;
  severity: 'info' | 'warning' | 'danger' | 'success';
  title: string;
  message: string;
  actionLabel?: string;
  actionTab?: NavTab;
}

export interface BuildInAppAlertsInput {
  planCode: SubscriptionPlanCode | null;
  purchasedPlanCode: SubscriptionPlanCode | null;
  expiresAt: string | null;
  isExpired: boolean;
  aiDailyLimit: number;
  aiDailyUsed: number;
  aiMonthlyLimit: number;
  aiMonthlyUsed: number;
  repliedFeedbackCount?: number;
  latestReplyTimestamp?: string | null;
}

const DISMISSED_KEY_PREFIX = 'eduflow_v2_dismissed_alerts_';
const memoryDismissedByUser: Record<string, string[]> = {};

export function buildInAppAlerts(input: BuildInAppAlertsInput): InAppAlertItem[] {
  const alerts: InAppAlertItem[] = [];

  // 1. Cảnh báo sắp hết hạn / đã hết hạn gói đã mua
  const expiry = computeExpiryWarning({
    planCode: input.purchasedPlanCode || input.planCode,
    expiresAt: input.expiresAt,
    isExpired: input.isExpired,
  });

  if (expiry.level && expiry.message) {
    alerts.push({
      id: `expiry_${expiry.level}_${input.expiresAt || 'none'}`,
      severity: expiry.level === 'expired' || expiry.level === '1_day' ? 'danger' : 'warning',
      title: expiry.level === 'expired' ? 'Gói dịch vụ đã hết hạn' : 'Gói dịch vụ sắp hết hạn',
      message: expiry.message,
      actionLabel: 'Xem Gói của tôi',
      actionTab: 'settings',
    });
  }

  // 2. Cảnh báo hạn mức AI sắp hết (>= 80% ngày hoặc tháng)
  if (input.aiDailyLimit > 0) {
    const dailyPct = (input.aiDailyUsed / input.aiDailyLimit) * 100;
    const dailyRem = Math.max(0, input.aiDailyLimit - input.aiDailyUsed);
    if (dailyRem === 0) {
      alerts.push({
        id: `ai_daily_exhausted_${input.aiDailyUsed}`,
        severity: 'warning',
        title: 'Đã hết lượt AI trong ngày',
        message: `Bạn đã dùng ${input.aiDailyUsed}/${input.aiDailyLimit} lượt AI hôm nay. Hạn mức ngày sẽ tự động làm mới lúc 00:00 (giờ Việt Nam).`,
        actionLabel: 'Xem hạn mức',
        actionTab: 'settings',
      });
    } else if (dailyPct >= 80) {
      alerts.push({
        id: `ai_daily_low_${dailyRem}`,
        severity: 'info',
        title: 'Hạn mức AI hôm nay sắp hết',
        message: `Còn ${dailyRem}/${input.aiDailyLimit} lượt AI trong ngày hôm nay (làm mới lúc 00:00 giờ VN).`,
      });
    }
  }

  if (input.aiMonthlyLimit > 0) {
    const monthlyPct = (input.aiMonthlyUsed / input.aiMonthlyLimit) * 100;
    const monthlyRem = Math.max(0, input.aiMonthlyLimit - input.aiMonthlyUsed);
    if (monthlyRem === 0) {
      alerts.push({
        id: `ai_monthly_exhausted_${input.aiMonthlyUsed}`,
        severity: 'warning',
        title: 'Đã hết lượt AI trong tháng',
        message: `Bạn đã dùng ${input.aiMonthlyUsed}/${input.aiMonthlyLimit} lượt AI trong tháng này. Các học liệu đã lưu vẫn mở, chỉnh sửa và xuất Word/PDF bình thường.`,
        actionLabel: 'Xem gói dịch vụ',
        actionTab: 'pricing',
      });
    } else if (monthlyPct >= 85) {
      alerts.push({
        id: `ai_monthly_low_${monthlyRem}`,
        severity: 'info',
        title: 'Hạn mức AI tháng sắp đạt giới hạn',
        message: `Còn ${monthlyRem}/${input.aiMonthlyLimit} lượt AI trong tháng này (làm mới ngày 01 hàng tháng).`,
      });
    }
  }

  // 3. Phản hồi mới từ EduFlow Admin trên bảng teacher_feedback
  if ((input.repliedFeedbackCount ?? 0) > 0) {
    alerts.push({
      id: `admin_feedback_reply_${input.latestReplyTimestamp || input.repliedFeedbackCount}`,
      severity: 'success',
      title: 'Có phản hồi từ đội ngũ EduFlow',
      message: `Bạn có ${input.repliedFeedbackCount} yêu cầu hỗ trợ/góp ý đã được phản hồi.`,
      actionLabel: 'Xem phản hồi',
      actionTab: 'feedback',
    });
  }

  // Chống trùng lặp theo id
  const seen = new Set<string>();
  return alerts.filter((a) => {
    if (seen.has(a.id)) return false;
    seen.add(a.id);
    return true;
  });
}

export function getDismissedAlertIds(userId?: string | null): string[] {
  if (!userId) return [];
  try {
    if (typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function') {
      const raw = localStorage.getItem(`${DISMISSED_KEY_PREFIX}${userId}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.filter((x) => typeof x === 'string');
        }
      }
    }
  } catch {
    // fallback below
  }
  return memoryDismissedByUser[userId] ? [...memoryDismissedByUser[userId]] : [];
}

export function dismissAlertId(userId: string, alertId: string): string[] {
  const current = getDismissedAlertIds(userId);
  if (current.includes(alertId)) return current;
  const next = [...current.slice(-30), alertId];
  memoryDismissedByUser[userId] = next;
  try {
    if (typeof localStorage !== 'undefined' && typeof localStorage.setItem === 'function') {
      localStorage.setItem(`${DISMISSED_KEY_PREFIX}${userId}`, JSON.stringify(next));
    }
  } catch {
    // ignore
  }
  return next;
}
