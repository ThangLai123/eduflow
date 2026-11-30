import { assertEquals, assertNotEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';
import {
  extractTrustedServerIp,
  hmacSha256Hex,
  issueSignedDeviceToken,
  maskDeviceTokenId,
  maskIpAddress,
  normalizeEmailProviderAware,
  verifySignedDeviceToken,
} from './antiAbuse.ts';

Deno.test('normalizeEmailProviderAware folds dots/+tag only for Gmail, keeps school domains intact', () => {
  assertEquals(normalizeEmailProviderAware('N.Minh.Anh+test@Gmail.com'), {
    normalized: 'nminhanh@gmail.com',
    domain: 'gmail.com',
  });
  assertEquals(normalizeEmailProviderAware('a.b+promo@googlemail.com'), {
    normalized: 'ab@gmail.com',
    domain: 'gmail.com',
  });
  // Outlook preserves dots, strips +tag
  assertEquals(normalizeEmailProviderAware('gv.toan+1@outlook.com'), {
    normalized: 'gv.toan@outlook.com',
    domain: 'outlook.com',
  });
  // Custom school domain preserves both dots and +
  assertEquals(normalizeEmailProviderAware('gv.toan+khoi6@thcs-chuvanan.edu.vn'), {
    normalized: 'gv.toan+khoi6@thcs-chuvanan.edu.vn',
    domain: 'thcs-chuvanan.edu.vn',
  });
});

Deno.test('issueSignedDeviceToken & verifySignedDeviceToken reject forged or tampered tokens', async () => {
  const secret = 'test-server-secret-32-chars-minimum!!';
  const issued = await issueSignedDeviceToken(secret);
  const ok = await verifySignedDeviceToken(secret, issued.token);
  assertEquals(ok.valid, true);
  assertEquals(ok.tokenId, issued.tokenId);

  // Forged UUID from client localStorage
  const forged = await verifySignedDeviceToken(secret, '550e8400-e29b-41d4-a716-446655440000');
  assertEquals(forged.valid, false);

  // Tampered signature
  const tampered = issued.token.slice(0, -2) + (issued.token.endsWith('aa') ? 'bb' : 'aa');
  const bad = await verifySignedDeviceToken(secret, tampered);
  assertEquals(bad.valid, false);
  assertEquals(bad.reason, 'SIGNATURE_MISMATCH');

  assertEquals(maskDeviceTokenId(issued.tokenId)?.startsWith('dev_••••'), true);
});

Deno.test('extractTrustedServerIp prefers cf-connecting-ip and resists spoofed first x-forwarded-for hop', () => {
  const h1 = new Headers({
    'x-forwarded-for': '1.2.3.4, 113.161.88.12',
    'cf-connecting-ip': '113.161.88.12',
  });
  const r1 = extractTrustedServerIp(h1);
  assertEquals(r1.ip, '113.161.88.12');
  assertEquals(r1.source, 'cf-connecting-ip');
  assertEquals(maskIpAddress(r1.ip), '113.161.x.x');

  // Even without cf-connecting-ip, takes rightmost proxy-appended hop rather than spoofed leftmost client hop
  const h2 = new Headers({
    'x-forwarded-for': '9.9.9.9, 14.232.10.55',
  });
  const r2 = extractTrustedServerIp(h2);
  assertEquals(r2.ip, '14.232.10.55');
  assertNotEquals(r2.ip, '9.9.9.9');
});

Deno.test('hmacSha256Hex produces deterministic 64-char hex digest', async () => {
  const d1 = await hmacSha256Hex('secret-key-xyz', 'email:gv@gmail.com');
  const d2 = await hmacSha256Hex('secret-key-xyz', 'email:gv@gmail.com');
  const d3 = await hmacSha256Hex('other-key-xyz', 'email:gv@gmail.com');
  assertEquals(d1.length, 64);
  assertEquals(d1, d2);
  assertNotEquals(d1, d3);
});
