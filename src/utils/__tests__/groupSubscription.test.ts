import { describe, expect, it } from 'vitest';
import { computeCyclePrice } from '../pricingMath';
import {
  buildInviteLink,
  classifyGroupError,
  isValidInviteToken,
  mapGroupPlanRow,
  mapMyGroup,
  readInviteTokenFromUrl,
  usagePercent,
  describeHistoryItem,
  invitableSeats,
  mapIncomingInvitations,
  savePendingInviteToken,
  readPendingInviteToken,
  clearPendingInviteToken,
} from '../../services/groupSubscriptionService';
import { countUnread, mapNotificationRow, notificationTarget } from '../../services/notificationService';

const TOKEN = 'a'.repeat(64);

describe('computeCyclePrice (bảng giá nhóm thực tế)', () => {
  it('BASIC nhóm 12 tháng tiết kiệm tính từ giá thật, không hardcode', () => {
    const r = computeCyclePrice(139000, 1199000, 'yearly')!;
    expect(r.totalVnd).toBe(1199000);
    expect(r.savingsVnd).toBe(139000 * 12 - 1199000);
    expect(r.savingsPercent).toBe(28); // floor(469000/1668000*100)
    expect(r.averageMonthlyVnd).toBe(99000);
  });
  it('PLUS nhóm 3 tháng', () => {
    const r = computeCyclePrice(249000, 599000, 'quarterly')!;
    expect(r.savingsPercent).toBe(19);
    expect(r.averageMonthlyVnd).toBe(199000);
  });
  it('không tiết kiệm khi chu kỳ dài đắt hơn hoặc bằng', () => {
    expect(computeCyclePrice(100000, 300000, 'quarterly')!.savingsPercent).toBe(0);
    expect(computeCyclePrice(100000, 100000, 'monthly')!.savingsVnd).toBe(0);
  });
  it('trả null khi chưa có giá', () => {
    expect(computeCyclePrice(100000, null, 'yearly')).toBeNull();
    expect(computeCyclePrice(100000, 0, 'yearly')).toBeNull();
  });
});

describe('invite token helpers', () => {
  it('validates 64-hex tokens only', () => {
    expect(isValidInviteToken(TOKEN)).toBe(true);
    expect(isValidInviteToken('abc')).toBe(false);
    expect(isValidInviteToken('A'.repeat(64))).toBe(false);
    expect(isValidInviteToken(null)).toBe(false);
  });
  it('builds and reads invite link', () => {
    const link = buildInviteLink('https://eduflow.example/', TOKEN);
    expect(link).toBe(`https://eduflow.example/group/invite/${TOKEN}`);
    expect(readInviteTokenFromUrl('', `/group/invite/${TOKEN}`)).toBe(TOKEN);
    expect(readInviteTokenFromUrl('', '/group/invite/../../evil')).toBeNull();
    expect(readInviteTokenFromUrl(`?group_invite=${TOKEN}&x=1`)).toBe(TOKEN);
    expect(readInviteTokenFromUrl('?group_invite=<script>')).toBeNull();
  });
});

describe('classifyGroupError', () => {
  it('maps server codes to Vietnamese messages', () => {
    expect(classifyGroupError('GROUP_FULL: Nhóm đã đủ 3 tài khoản.').message).toBe('Nhóm đã đủ 3 tài khoản.');
    expect(classifyGroupError('INVITE_ALREADY_USED: x').code).toBe('INVITE_ALREADY_USED');
    expect(classifyGroupError('ALREADY_IN_OTHER_GROUP: x').code).toBe('ALREADY_IN_OTHER_GROUP');
    expect(classifyGroupError('Could not find the function public.get_my_group', 'PGRST202').code).toBe('RPC_NOT_DEPLOYED');
  });
  it('never leaks raw database text', () => {
    const r = classifyGroupError('relation "public.x" does not exist');
    expect(r.code).toBe('UNKNOWN_ERROR');
    expect(r.message).not.toContain('relation');
  });
});

describe('mappers', () => {
  it('maps group plan row', () => {
    const p = mapGroupPlanRow({ plan_code: 'plus', name: 'EduFlow PLUS Nhóm', price_monthly_vnd: 249000, price_quarterly_vnd: 599000, price_yearly_vnd: 2199000, seat_limit: 3, is_purchasable: false, purchasable_cycles: ['monthly', 'bad'], quota_status: 'approved' });
    expect(p.planCode).toBe('plus');
    expect(p.purchasableCycles).toEqual(['monthly']);
    expect(p.quotaStatus).toBe('approved');
  });
  it('maps my group and hides missing group', () => {
    expect(mapMyGroup({ has_group: false })).toBeNull();
    const g = mapMyGroup({ has_group: true, role: 'member', group_id: 'g', name: 'Tổ Toán', plan_code: 'basic', is_active: true, seat_limit: 3, seats_used: 2, members: [{ display_name: 'A', role: 'owner', is_me: false, email: null, monthly_used: null }], invitations: [], quota: { group_monthly_limit: 80, group_monthly_used: 10 } })!;
    expect(g.role).toBe('member');
    expect(g.members[0].monthlyUsed).toBeNull();
    expect(g.quota.groupMonthlyLimit).toBe(80);
  });
  it('usagePercent clamps', () => {
    expect(usagePercent(10, 80)).toBe(13);
    expect(usagePercent(100, 80)).toBe(100);
    expect(usagePercent(0, 0)).toBe(0);
  });
});

import { resolveGroupCardAction } from '../../components/subscription/GroupPricingSection';

describe('resolveGroupCardAction (nhãn nút gói nhóm)', () => {
  const none = { personalPlanCode: null, groupRole: null, groupPlanCode: null, groupActive: false } as const;
  it('khách chưa đăng nhập', () => {
    expect(resolveGroupCardAction('basic', null, true).kind).toBe('login');
  });
  it('FREE mua mới', () => {
    expect(resolveGroupCardAction('plus', { ...none }, false)).toEqual({ kind: 'buy', label: 'Mua gói nhóm' });
  });
  it('BASIC cá nhân -> BASIC/PLUS nhóm là chuyển có khấu trừ', () => {
    const acc = { ...none, personalPlanCode: 'basic' as const };
    expect(resolveGroupCardAction('basic', acc, false).kind).toBe('upgrade');
    expect(resolveGroupCardAction('plus', acc, false).kind).toBe('upgrade');
  });
  it('PLUS cá nhân -> BASIC nhóm bị chặn', () => {
    expect(resolveGroupCardAction('basic', { ...none, personalPlanCode: 'plus' }, false).kind).toBe('blocked');
  });
  it('chủ nhóm BASIC: gia hạn BASIC, nâng cấp PLUS', () => {
    const acc = { ...none, groupRole: 'owner' as const, groupPlanCode: 'basic' as const, groupActive: true };
    expect(resolveGroupCardAction('basic', acc, false).kind).toBe('renew');
    expect(resolveGroupCardAction('plus', acc, false).kind).toBe('upgrade');
  });
  it('chủ nhóm PLUS không hạ cấp; nhóm hết hạn thì gia hạn', () => {
    const acc = { ...none, groupRole: 'owner' as const, groupPlanCode: 'plus' as const, groupActive: true };
    expect(resolveGroupCardAction('basic', acc, false).kind).toBe('blocked');
    expect(resolveGroupCardAction('plus', { ...acc, groupActive: false }, false).kind).toBe('renew');
  });
  it('thành viên nhóm khác không mua nhóm', () => {
    expect(resolveGroupCardAction('plus', { ...none, groupRole: 'member', groupPlanCode: 'plus', groupActive: true }, false).kind).toBe('blocked');
  });
});

describe('group invitation helpers (Migration 19)', () => {
  it('pending invite survives sign-up/verification for 7 days only', () => {
    const store: Record<string, string> = {};
    const ls = { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; }, removeItem: (k: string) => { delete store[k]; } };
    Object.defineProperty(globalThis, 'localStorage', { value: ls, configurable: true });
    Object.defineProperty(globalThis, 'sessionStorage', { value: ls, configurable: true });
    savePendingInviteToken(TOKEN, 1000);
    expect(readPendingInviteToken(1000 + 6 * 86400000)).toBe(TOKEN);
    expect(readPendingInviteToken(1000 + 8 * 86400000)).toBeNull();
    savePendingInviteToken('not-a-token', 1000);
    expect(readPendingInviteToken(1000)).toBeNull();
    savePendingInviteToken(TOKEN, 1000);
    clearPendingInviteToken();
    expect(readPendingInviteToken(1000)).toBeNull();
  });
  it('invitable seats count pending invites and join requests', () => {
    expect(invitableSeats(3, 1, 0)).toBe(2);
    expect(invitableSeats(3, 2, 1)).toBe(0);
    expect(invitableSeats(3, 3, 0)).toBe(0);
  });
  it('history labels', () => {
    expect(describeHistoryItem({ eventType: 'member_joined', createdAt: '', targetName: 'Lan' })).toBe('Lan tham gia nhóm');
    expect(describeHistoryItem({ eventType: 'group_renewed', createdAt: '', targetName: null })).toBe('Gia hạn gói');
  });
  it('maps in-app invitations without token', () => {
    const rows = mapIncomingInvitations([{ id: 'i1', group_name: 'Tổ Toán', owner_name: 'An', plan_code: 'plus', invite_expires_at: '2026-12-20T00:00:00Z' }]);
    expect(rows[0]).toMatchObject({ id: 'i1', groupName: 'Tổ Toán', planCode: 'plus' });
    expect(JSON.stringify(rows)).not.toMatch(/token/);
  });
  it('maps owner view with requests, history and policy', () => {
    const g = mapMyGroup({ has_group: true, role: 'owner', seats_reserved: 1, invitations: [{ id: 'x', status: 'requested', requester_name: 'Bình' }], history: [{ event_type: 'member_left', target_name: 'C' }], policy: { invite_ttl_hours: 168, open_link_requires_approval: true } })!;
    expect(g.seatsReserved).toBe(1);
    expect(g.invitations[0]).toMatchObject({ status: 'requested', requesterName: 'Bình' });
    expect(g.history[0].eventType).toBe('member_left');
    expect(g.policy.inviteTtlHours).toBe(168);
  });
  it('maps new server error codes', () => {
    expect(classifyGroupError('EMAIL_NOT_VERIFIED: x').code).toBe('EMAIL_NOT_VERIFIED');
    expect(classifyGroupError('GROUP_CHURN_LIMIT: x').code).toBe('GROUP_CHURN_LIMIT');
    expect(classifyGroupError('JOIN_ALREADY_REQUESTED: x').code).toBe('JOIN_ALREADY_REQUESTED');
  });
});

describe('notificationService', () => {
  it('maps rows, counts unread and routes group notifications to My Group', () => {
    const n = [mapNotificationRow({ id: '1', notification_type: 'group_member_joined', title: 't', body: 'b', is_read: false }), mapNotificationRow({ id: '2', notification_type: 'trial_expired', is_read: true })];
    expect(countUnread(n)).toBe(1);
    expect(notificationTarget('group_invite_received')).toBe('my_group');
    expect(notificationTarget('trial_expired')).toBe('pricing');
    expect(notificationTarget('other')).toBeNull();
  });
});
