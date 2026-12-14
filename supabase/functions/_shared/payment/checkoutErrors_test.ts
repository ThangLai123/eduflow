import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';
import { classifyCreateOrderError, normalizeSubscriptionScope } from './checkoutErrors.ts';

Deno.test('FREE_DOWNGRADE is matched before generic DOWNGRADE', () => {
  assertEquals(classifyCreateOrderError('FREE_DOWNGRADE_NOT_SUPPORTED: x').errorCode, 'FREE_DOWNGRADE_NOT_SUPPORTED');
  assertEquals(classifyCreateOrderError('DOWNGRADE_NOT_SUPPORTED: x').errorCode, 'DOWNGRADE_NOT_SUPPORTED');
});

Deno.test('allowlist limit is no longer reported as rate limit', () => {
  const r = classifyCreateOrderError('TEST_ALLOWLIST_LIMIT_REACHED: Đã đạt giới hạn');
  assertEquals(r.errorCode, 'TEST_ALLOWLIST_LIMIT_REACHED');
  assertEquals(r.status, 429);
});

Deno.test('group and quote errors are mapped with friendly messages', () => {
  assertEquals(classifyCreateOrderError('ALREADY_IN_OTHER_GROUP: ...').status, 409);
  assertEquals(classifyCreateOrderError('QUOTE_CHANGED: Số tiền đã thay đổi thành 1 VND').errorCode, 'QUOTE_CHANGED');
  assertEquals(classifyCreateOrderError('PROMO_RETURNING_ONLY: x').errorCode, 'PROMO_AUDIENCE_INELIGIBLE');
  assertEquals(classifyCreateOrderError('PLAN_NOT_PURCHASABLE: Gói dịch vụ chưa mở thanh toán.').message, 'Gói dịch vụ chưa mở thanh toán.');
});

Deno.test('unknown errors do not leak raw database text', () => {
  const r = classifyCreateOrderError('relation "x" does not exist');
  assertEquals(r.errorCode, 'ORDER_CREATION_FAILED');
  assertEquals(r.message.includes('relation'), false);
});

Deno.test('normalizeSubscriptionScope', () => {
  assertEquals(normalizeSubscriptionScope(undefined), 'personal');
  assertEquals(normalizeSubscriptionScope('group'), 'group');
  assertEquals(normalizeSubscriptionScope('team'), null);
});
