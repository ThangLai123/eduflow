import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, beforeEach } from 'vitest';
import { formatAuthErrorVi } from '../authErrorUx';
import { buildInAppAlerts, dismissAlertId, getDismissedAlertIds } from '../inAppNotifications';
import { POLICY_DOCUMENTS } from '../../components/legal/PolicyCenterModal';

const WEB_ROOT = path.resolve(__dirname, '..', '..', '..');

describe('EduFlow V2 – Phase 06C Business Readiness, Policies, Notifications & Auth UX', () => {
  beforeEach(() => {
    if (typeof localStorage !== 'undefined') {
      localStorage.clear();
    }
  });

  it('translates technical Supabase Auth errors into concise Vietnamese messages', () => {
    expect(formatAuthErrorVi('Invalid login credentials')).toContain('Email hoặc mật khẩu chưa đúng');
    expect(formatAuthErrorVi('Email not confirmed')).toContain('chưa được xác thực');
    expect(formatAuthErrorVi('User already registered')).toContain('đã được đăng ký');
    expect(formatAuthErrorVi('For security purposes, you can only request this after 55 seconds')).toContain('60 giây');
    expect(formatAuthErrorVi('Failed to fetch')).toContain('kết nối mạng');
    expect(formatAuthErrorVi('AuthApiError: {"raw":"internal"}')).not.toContain('AuthApiError');
  });

  it('builds deduplicated in-app alerts for expiry, low AI quota, and admin feedback replies', () => {
    const inTwoDays = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString();
    const alerts = buildInAppAlerts({
      planCode: 'basic',
      purchasedPlanCode: 'basic',
      expiresAt: inTwoDays,
      isExpired: false,
      aiDailyLimit: 8,
      aiDailyUsed: 7,
      aiMonthlyLimit: 40,
      aiMonthlyUsed: 40,
      repliedFeedbackCount: 1,
      latestReplyTimestamp: '2026-11-26T10:00:00Z',
    });

    expect(alerts.some((a) => a.id.startsWith('expiry_'))).toBe(true);
    expect(alerts.some((a) => a.id.startsWith('ai_daily_low_'))).toBe(true);
    expect(alerts.some((a) => a.id.startsWith('ai_monthly_exhausted_'))).toBe(true);
    expect(alerts.some((a) => a.id.startsWith('admin_feedback_reply_'))).toBe(true);

    // Chống trùng ID
    const ids = alerts.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);

    // Dismiss theo userId
    const uid = '11111111-1111-4111-8111-111111111111';
    dismissAlertId(uid, ids[0]);
    expect(getDismissedAlertIds(uid)).toContain(ids[0]);
  });

  it('provides all 7 draft legal & policy documents (including trial & anti-abuse) without fabricating legal entity info or claiming full compliance', () => {
    expect(POLICY_DOCUMENTS).toHaveLength(7);
    const ids = POLICY_DOCUMENTS.map((d) => d.id);
    expect(ids).toEqual(['terms', 'privacy', 'payment', 'refund', 'ai_policy', 'data_protection', 'trial_anti_abuse']);

    const fullText = POLICY_DOCUMENTS.map((d) =>
      [d.title, ...d.sections.flatMap((s) => [s.heading, ...s.bullets])].join('\n')
    ).join('\n');

    expect(fullText).toContain('91/2025/QH15');
    expect(fullText).toContain('Nhận xét trực tuyến chỉ dùng số liệu tổng hợp');
    expect(fullText).toContain('store=false');
    expect(fullText).toContain('Chờ Chủ dự án');
    expect(fullText).toContain('không cam kết hoàn tiền vô điều kiện');
    expect(fullText).not.toContain('hỗ trợ 24/7');
  });

  it('keeps Landing Page, Help Center, Onboarding, and MySubscriptionPanel aligned with Phase 06C business & Compact UI rules', () => {
    const landing = fs.readFileSync(path.join(WEB_ROOT, 'src/components/PublicLandingView.tsx'), 'utf8');
    const overview = fs.readFileSync(path.join(WEB_ROOT, 'src/components/OverviewDashboard.tsx'), 'utf8');
    const feedback = fs.readFileSync(path.join(WEB_ROOT, 'src/components/TeacherFeedbackView.tsx'), 'utf8');
    const mySub = fs.readFileSync(path.join(WEB_ROOT, 'src/components/MySubscriptionPanel.tsx'), 'utf8');

    expect(landing).toContain('EduFlow – Trợ lý số dành cho giáo viên');
    expect(landing).toContain('Bắt đầu miễn phí');
    expect(landing).toContain('Xem các gói dịch vụ');
    expect(landing).toContain('Câu hỏi thường gặp');
    expect(landing).toContain('PolicyCenterModal');

    expect(overview).toContain('Bỏ qua hướng dẫn');
    expect(overview).toContain('buildInAppAlerts');

    expect(feedback).toContain('Trung tâm Hỗ trợ');
    expect(feedback).toContain('Hỗ trợ thanh toán');
    expect(feedback).not.toContain('24/7');

    expect(mySub).toContain('00:00 (giờ VN)');
    expect(mySub).toContain('không tự động trừ tiền');
    expect(mySub).not.toContain('user_subscriptions');
  });
});
