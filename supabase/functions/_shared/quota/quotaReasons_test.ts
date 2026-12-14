import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';
import { mapQuotaDenial, retryAfterSeconds } from './quotaReasons.ts';

Deno.test('mapQuotaDenial maps group quota codes to 429 Vietnamese messages', () => {
  assertEquals(mapQuotaDenial({ reason_code: 'GROUP_MONTHLY_QUOTA_EXCEEDED' })?.message, 'Nhóm đã hết hạn mức AI.');
  assertEquals(mapQuotaDenial({ reason_code: 'GROUP_DAILY_QUOTA_EXCEEDED' })?.status, 429);
  assertEquals(mapQuotaDenial({ reason_code: 'MONTHLY_QUOTA_EXCEEDED' })?.message, 'Bạn đã hết hạn mức AI.');
  assertEquals(mapQuotaDenial({ reason_code: 'DAILY_QUOTA_EXCEEDED' })?.message, 'Bạn đã đạt giới hạn sử dụng hôm nay.');
  assertEquals(mapQuotaDenial({ reason_code: 'RATE_LIMITED' })?.errorCode, 'RATE_LIMITED');
});

Deno.test('mapQuotaDenial leaves plan/trial codes to caller', () => {
  assertEquals(mapQuotaDenial({ reason_code: 'FEATURE_NOT_IN_PLAN' }), null);
  assertEquals(mapQuotaDenial({ reason_code: 'TRIAL_QUOTA_EXCEEDED' }), null);
  assertEquals(mapQuotaDenial(null), null);
});

Deno.test('retryAfterSeconds only for throttling codes', () => {
  assertEquals(retryAfterSeconds('GROUP_RATE_LIMITED'), 60);
  assertEquals(retryAfterSeconds('TOO_MANY_CONCURRENT'), 30);
  assertEquals(retryAfterSeconds('MONTHLY_QUOTA_EXCEEDED'), null);
});
