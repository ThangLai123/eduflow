import { describe, expect, it } from 'vitest';
import {
  buildReferralLink,
  classifyGrowthError,
  filterHelpArticles,
  formatDiscountLabel,
  isFinalReferralOutcome,
  normalizeReferralCode,
  type HelpArticle,
} from '../../services/growthService';

describe('referral code helpers', () => {
  it('normalizes and validates EDU-XXXXXX codes', () => {
    expect(normalizeReferralCode(' edu-ab12cd ')).toBe('EDU-AB12CD');
    expect(normalizeReferralCode('EDU-AB12C')).toBeNull();
    expect(normalizeReferralCode('<script>')).toBeNull();
  });
  it('builds link without leaking personal data', () => {
    expect(buildReferralLink('https://eduflow.vn/', 'EDU-AB12CD')).toBe('https://eduflow.vn/?ref=EDU-AB12CD');
  });
  it('keeps code for retry only on transient outcomes', () => {
    expect(isFinalReferralOutcome(null)).toBe(true);
    expect(isFinalReferralOutcome('SELF_REFERRAL')).toBe(true);
    expect(isFinalReferralOutcome('PROGRAM_DISABLED')).toBe(false);
    expect(isFinalReferralOutcome('NETWORK_ERROR')).toBe(false);
  });
});

describe('classifyGrowthError', () => {
  it('maps server codes and missing migration', () => {
    expect(classifyGrowthError('REWARD_EXPIRED: x').code).toBe('REWARD_EXPIRED');
    expect(classifyGrowthError('Could not find the function public.get_my_offers', 'PGRST202').code).toBe('RPC_NOT_DEPLOYED');
    expect(classifyGrowthError('relation "x" does not exist').message).not.toContain('relation');
  });
});

describe('formatDiscountLabel', () => {
  it('formats percent, fixed amount and fixed price', () => {
    expect(formatDiscountLabel('percentage', 20, null)).toBe('Giảm 20%');
    expect(formatDiscountLabel('percentage', 10, 50000)).toContain('tối đa');
    expect(formatDiscountLabel('fixed_amount', 30000, null)).toBe('Giảm 30.000đ');
  });
});

describe('filterHelpArticles', () => {
  const items: HelpArticle[] = [
    { id: '1', kind: 'guide', category: 'grading', title: 'Nhập điểm nhanh', body: 'Dùng bàn phím', videoUrl: null, imageUrl: null, sortOrder: 0 },
    { id: '2', kind: 'faq', category: 'payment', title: 'Thanh toán payOS', body: 'Quét QR', videoUrl: null, imageUrl: null, sortOrder: 0 },
  ];
  it('searches title/body and filters by category', () => {
    expect(filterHelpArticles(items, 'qr', 'all').map((i) => i.id)).toEqual(['2']);
    expect(filterHelpArticles(items, '', 'grading').map((i) => i.id)).toEqual(['1']);
    expect(filterHelpArticles(items, 'không có', 'all')).toEqual([]);
  });
});
