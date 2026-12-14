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
} from '../../services/groupSubscriptionService';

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
    expect(link).toBe(`https://eduflow.example/?group_invite=${TOKEN}`);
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
