// Integration tests for Migration 17 on PGlite (real Postgres 17 engine, single connection).
// NOTE: PGlite is single-connection: true parallel races cannot be executed here; locking
// (FOR UPDATE / advisory locks) is verified by code review + sequential "last seat" scenarios.
import { buildDb } from './harness.mjs';

const MIG_DIR = process.argv[2];
const M17 = process.argv[3];
const db = await buildDb(MIG_DIR, process.argv.slice(3));

let pass = 0;
let fail = 0;
const results = [];
function check(name, cond, detail = '') {
  if (cond) { pass++; results.push(`PASS  ${name}`); }
  else { fail++; results.push(`FAIL  ${name} ${detail}`); }
}

const U = {
  owner: '11111111-1111-4111-8111-111111111111',
  m1: '22222222-2222-4222-8222-222222222222',
  m2: '33333333-3333-4333-8333-333333333333',
  m3: '44444444-4444-4444-8444-444444444444',
  outsider: '55555555-5555-4555-8555-555555555555',
  ownerB: '66666666-6666-4666-8666-666666666666',
  admin: '77777777-7777-4777-8777-777777777777',
  basicUser: '88888888-8888-4888-8888-888888888888',
  plusUser: '99999999-9999-4999-8999-999999999999',
};

for (const [k, id] of Object.entries(U)) {
  await db.query(`INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ($1, $2, $3)`, [id, `${k}@test.vn`, { full_name: `GV ${k}` }]);
}
await db.query(`INSERT INTO public.profiles (id, full_name) VALUES ${Object.entries(U).map((_, i) => `($${i * 2 + 1}, $${i * 2 + 2})`).join(',')} ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name`,
  Object.entries(U).flatMap(([k, id]) => [id, `GV ${k}`]));
await db.query(`INSERT INTO public.admin_users (user_id, email) VALUES ($1, 'admin@test.vn')`, [U.admin]);

// Allowlist for all buyers (personal + group) – emulates owner-controlled UAT
for (const id of [U.owner, U.ownerB, U.basicUser, U.plusUser, U.m1, U.outsider]) {
  await db.query(`INSERT INTO public.payment_test_allowlist (user_id, allowed_plan_codes, allowed_billing_cycles, allowed_scopes, max_amount_vnd, max_orders, valid_until, reason)
    VALUES ($1, ARRAY['basic','plus'], ARRAY['monthly','quarterly','yearly'], ARRAY['personal','group'], 2199000, 10, now() + interval '30 days', 'UAT test')`, [id]);
}

async function as(uid, sql, params = []) {
  await db.exec(`SET request.jwt.claim.sub = '${uid ?? ''}'`);
  await db.exec(`SET ROLE authenticated`);
  try { return await db.query(sql, params); }
  finally { await db.exec('RESET ROLE'); await db.exec(`SET request.jwt.claim.sub = ''`); }
}
async function asTry(uid, sql, params = []) {
  try { return { ok: true, r: await as(uid, sql, params) }; }
  catch (e) { return { ok: false, err: e.message }; }
}
async function svc(sql, params = []) {
  await db.exec(`SET ROLE service_role`);
  try { return await db.query(sql, params); } finally { await db.exec('RESET ROLE'); }
}
let ocode = 900000;
async function buyAndPay(uid, plan, cycle, scope, { paidDelta = 0, key } = {}) {
  const r = await as(uid, `SELECT public.create_subscription_order($1,$2,$3,'new',NULL,NULL,$4) AS j`,
    [plan, cycle, key || `k-${uid.slice(0, 4)}-${plan}-${cycle}-${scope}-${Math.random()}`, scope]);
  const order = r.rows[0].j.order;
  ocode++;
  await db.query(`UPDATE public.payment_orders SET provider='payos', provider_order_code=$2, payment_link_id=$3 WHERE id=$1`, [order.id, ocode, `pl-${ocode}`]);
  const ev = await svc(`SELECT public.rpc_record_verified_payment_event('payos', $1, 'payos.webhook.payment_succeeded', $2, $3, $4, $5, now(), '{}'::jsonb) AS j`,
    [`evt-${ocode}`, ocode, `pl-${ocode}`, `tx-${ocode}`, order.amount_vnd + paidDelta]);
  const act = await svc(`SELECT public.rpc_retry_subscription_activation($1, 'payment_webhook', NULL) AS j`, [order.id]);
  return { order, event: ev.rows[0].j, act: act.rows[0].j, code: ocode };
}
async function quote(uid, plan, cycle, scope) {
  return (await as(uid, `SELECT public.get_my_upgrade_quote($1,$2,NULL,$3) AS j`, [plan, cycle, scope])).rows[0].j;
}
async function reserve(uid, feature = 'lesson_plan.create_period', units = 1, req = null) {
  const r = await svc(`SELECT * FROM public.rpc_reserve_ai_quota($1,$2,$3,$4,'{}'::jsonb)`, [uid, feature, req || crypto.randomUUID(), units]);
  return r.rows[0];
}
async function finalize(uid, usageId, status) {
  const row = (await db.query(`SELECT request_id FROM public.ai_usage WHERE id=$1`, [usageId])).rows[0];
  await svc(`SELECT public.rpc_finalize_ai_usage($1,$2,$3,'{}'::jsonb)`, [uid, row.request_id, status]);
}
async function clearRecent(uid) { // move usage timestamps back to bypass rate-limit windows between scenarios
  await db.query(`UPDATE public.ai_usage SET created_at = created_at - interval '11 minutes' WHERE user_id = $1`, [uid]);
}

// ---------------- A. Baseline / regression ----------------
const plans = (await db.query(`SELECT code, price_monthly_vnd m, price_quarterly_vnd q, price_yearly_vnd y, ai_daily_limit d, ai_monthly_limit mo FROM public.subscription_plans ORDER BY tier_level`)).rows;
check('A1 personal prices unchanged', JSON.stringify(plans.map((p) => [p.code, p.m, p.q, p.y])) === JSON.stringify([['free', 0, 0, 0], ['basic', 99000, 199000, 899000], ['plus', 199000, 399000, 1899000]]), JSON.stringify(plans));
check('A2 personal quota unchanged 8/40, 25/180', plans[1].d === 8 && plans[1].mo === 40 && plans[2].d === 25 && plans[2].mo === 180);
const gp = (await db.query(`SELECT plan_code, price_monthly_vnd m, price_quarterly_vnd q, price_yearly_vnd y, seat_limit, is_purchasable, quota_status FROM public.subscription_group_plans ORDER BY plan_code`)).rows;
check('A3 group prices seeded exactly', JSON.stringify(gp.map((p) => [p.plan_code, p.m, p.q, p.y, p.seat_limit])) === JSON.stringify([['basic', 139000, 329000, 1199000, 3], ['plus', 249000, 599000, 2199000, 3]]), JSON.stringify(gp));
check('A4 group plans not purchasable + pending approval', gp.every((p) => p.is_purchasable === false && p.quota_status === 'pending_approval'));

// Personal FREE -> BASIC, then BASIC -> PLUS upgrade (regression of migrations 14/16)
let p1 = await buyAndPay(U.basicUser, 'basic', 'monthly', 'personal');
check('A5 FREE->BASIC personal activated', p1.act.ok && p1.act.outcome === 'activated' && p1.act.subscription_scope === 'personal', JSON.stringify(p1.act));
const qUp = await quote(U.basicUser, 'plus', 'monthly', 'personal');
check('A6 BASIC->PLUS quote is upgrade with credit', qUp.action_type === 'upgrade' && qUp.proration_credit_vnd > 98000 && qUp.final_amount_vnd === 199000 - qUp.proration_credit_vnd, JSON.stringify(qUp).slice(0, 300));
const up1 = await buyAndPay(U.basicUser, 'plus', 'monthly', 'personal');
check('A7 BASIC->PLUS personal activated once (upgrade)', up1.act.ok && up1.act.transaction_type === 'upgrade', JSON.stringify(up1.act));
const replay = await svc(`SELECT public.rpc_retry_subscription_activation($1,'payment_webhook',NULL) AS j`, [up1.order.id]);
check('A8 activation idempotent (already_activated)', replay.rows[0].j.outcome === 'already_activated');
const dup = await svc(`SELECT public.rpc_record_verified_payment_event('payos', $1, 'x', $2, $3, 'tx', $4, now(), '{}'::jsonb) AS j`, [`evt-${up1.code}`, up1.code, `pl-${up1.code}`, up1.order.amount_vnd]);
check('A9 duplicate webhook ignored', dup.rows[0].j.outcome === 'ignored_duplicate');
const segs = (await db.query(`SELECT count(*)::int n FROM public.subscription_paid_segments WHERE user_id=$1`, [U.basicUser])).rows[0].n;
check('A10 one paid segment per order (no global backfill side effects)', segs === 2, `segments=${segs}`);

// ---------------- B. Group purchase & activation ----------------
const qG = await quote(U.owner, 'basic', 'monthly', 'group');
check('B1 FREE->BASIC group quote new 139000, seat 3', qG.action_type === 'new' && qG.final_amount_vnd === 139000 && qG.seat_limit === 3 && qG.checkout_allowed === true, JSON.stringify(qG).slice(0, 400));
const tamper = await asTry(U.owner, `SELECT public.create_subscription_order('basic','monthly','tamper-key-1','new',NULL,NULL,'group', 1000) AS j`);
check('B2 client amount mismatch rejected (QUOTE_CHANGED)', !tamper.ok && /QUOTE_CHANGED/.test(tamper.err), tamper.err);
const g1 = await buyAndPay(U.owner, 'basic', 'monthly', 'group');
check('B3 group order activated + group created', g1.act.ok && g1.act.group_created === true && g1.act.subscription_scope === 'group', JSON.stringify(g1.act));
const gid = g1.act.group_id;
const ownerMem = (await db.query(`SELECT role, status FROM public.subscription_group_members WHERE group_id=$1 AND user_id=$2`, [gid, U.owner])).rows;
check('B4 owner is active owner member', ownerMem.length === 1 && ownerMem[0].role === 'owner' && ownerMem[0].status === 'active');
const ownerSub = (await as(U.owner, `SELECT * FROM public.get_my_subscription()`)).rows[0];
check('B5 owner entitlement = BASIC (group)', ownerSub.effective_plan_code === 'basic', JSON.stringify(ownerSub));
const orderSnap = (await db.query(`SELECT subscription_scope, seat_limit, group_id, plan_snapshot->'group_limits' gl FROM public.payment_orders WHERE id=$1`, [g1.order.id])).rows[0];
check('B6 order snapshot has scope/seat/group/limits', orderSnap.subscription_scope === 'group' && orderSnap.seat_limit === 3 && orderSnap.group_id === gid && orderSnap.gl.group_ai_monthly_limit === 80);

// ---------------- C. Invitations & seats ----------------
const inv1 = (await as(U.owner, `SELECT public.create_group_invitation(NULL) AS j`)).rows[0].j;
const inv2 = (await as(U.owner, `SELECT public.create_group_invitation('m2@test.vn') AS j`)).rows[0].j;
check('C1 two invitations created (2 free seats)', inv1.ok && inv2.ok && /^[0-9a-f]{64}$/.test(inv1.token));
const inv3 = await asTry(U.owner, `SELECT public.create_group_invitation(NULL) AS j`);
check('C2 third pending invite blocked (seats covered)', !inv3.ok && /PENDING_INVITES_FILL_SEATS/.test(inv3.err), inv3.err);
const hashStored = (await db.query(`SELECT count(*)::int n FROM public.subscription_group_invitations WHERE token_hash = $1`, [inv1.token])).rows[0].n;
check('C3 plaintext token NOT stored', hashStored === 0);
const prev = (await as(U.m1, `SELECT public.preview_group_invitation($1) AS j`, [inv1.token])).rows[0].j;
check('C4 preview valid, no emails leaked', prev.valid === true && !JSON.stringify(prev).includes('@'), JSON.stringify(prev));
const wrongEmail = await asTry(U.m3, `SELECT public.accept_group_invitation($1) AS j`, [inv2.token]);
check('C5 email-bound invite rejects other account', !wrongEmail.ok && /INVITE_EMAIL_MISMATCH/.test(wrongEmail.err), wrongEmail.err);
const acc1 = (await as(U.m1, `SELECT public.accept_group_invitation($1) AS j`, [inv1.token])).rows[0].j;
check('C6 member1 accepted', acc1.ok);
const reuse = await asTry(U.m3, `SELECT public.accept_group_invitation($1) AS j`, [inv1.token]);
check('C7 token reuse rejected', !reuse.ok && /INVITE_ALREADY_USED/.test(reuse.err), reuse.err);
const acc2 = (await as(U.m2, `SELECT public.accept_group_invitation($1) AS j`, [inv2.token])).rows[0].j;
check('C8 member2 accepted (group 3/3)', acc2.ok);
const full = await asTry(U.owner, `SELECT public.create_group_invitation(NULL) AS j`);
check('C9 invite blocked when group full', !full.ok && /GROUP_FULL/.test(full.err), full.err);
// Force a 4th seat attempt by inserting a pending invitation directly (simulate stale invite) and accepting
await db.query(`INSERT INTO public.subscription_group_invitations (group_id, token_hash, status, created_by, expires_at) VALUES ($1, public.fn_v2_hash_invite_token($2), 'pending', $3, now() + interval '1 day')`, [gid, 'f'.repeat(64), U.owner]);
const fourth = await asTry(U.m3, `SELECT public.accept_group_invitation($1) AS j`, ['f'.repeat(64)]);
check('C10 4th account rejected (GROUP_FULL)', !fourth.ok && /GROUP_FULL/.test(fourth.err), fourth.err);
const seats = (await db.query(`SELECT count(*)::int n FROM public.subscription_group_members WHERE group_id=$1 AND status='active'`, [gid])).rows[0].n;
check('C11 never more than 3 active seats', seats === 3);
const m1Sub = (await as(U.m1, `SELECT * FROM public.get_my_subscription()`)).rows[0];
check('C12 member gets BASIC entitlement, base remains FREE', m1Sub.effective_plan_code === 'basic' && m1Sub.plan_code === 'free', JSON.stringify(m1Sub));
// Expired / revoked invite
await db.query(`INSERT INTO public.subscription_group_invitations (group_id, token_hash, status, created_by, expires_at, created_at) VALUES ($1, public.fn_v2_hash_invite_token($2), 'pending', $3, now() - interval '1 hour', now() - interval '2 hours')`, [gid, 'e'.repeat(64), U.owner]);
const expired = await asTry(U.m3, `SELECT public.accept_group_invitation($1) AS j`, ['e'.repeat(64)]);
check('C13 expired invite rejected', !expired.ok && /INVITE_EXPIRED/.test(expired.err), expired.err);

// RLS / direct access
const directSel = await asTry(U.m1, `SELECT * FROM public.subscription_groups`);
check('C14 non-admin cannot read groups table rows', directSel.ok && directSel.r.rows.length === 0);
const directIns = await asTry(U.m3, `INSERT INTO public.subscription_group_members (group_id, user_id, role) VALUES ($1, $2, 'member')`, [gid, U.m3]);
check('C15 direct membership insert denied', !directIns.ok, directIns.err);
const invSel = await asTry(U.owner, `SELECT * FROM public.subscription_group_invitations`);
check('C16 invitations table not readable by users', !invSel.ok, invSel.err);
const subUpd = await asTry(U.owner, `UPDATE public.user_subscriptions SET expires_at = now() + interval '10 years'`);
check('C17 user cannot extend own subscription', !subUpd.ok || subUpd.r.affectedRows === 0, subUpd.err);
const gpUpd = await asTry(U.owner, `UPDATE public.subscription_group_plans SET price_monthly_vnd = 2000`);
check('C18 user cannot change group prices', !gpUpd.ok, gpUpd.err);
const memberView = (await as(U.m1, `SELECT public.get_my_group() AS j`)).rows[0].j;
check('C19 member view hides other emails & ids', memberView.role === 'member' && memberView.members.every((m) => m.email === null) && memberView.members.filter((m) => !m.is_me).every((m) => m.user_id === null));
const ownerView = (await as(U.owner, `SELECT public.get_my_group() AS j`)).rows[0].j;
check('C20 owner view shows 3/3 and member emails', ownerView.seats_used === 3 && ownerView.members.filter((m) => m.email).length === 3);
const outsiderView = (await as(U.outsider, `SELECT public.get_my_group() AS j`)).rows[0].j;
check('C21 outsider has no group', outsiderView.has_group === false);
const adminList = await asTry(U.m1, `SELECT public.admin_list_subscription_groups(NULL,'all',50,0) AS j`);
check('C22 non-admin cannot call admin group RPC', !adminList.ok && /ADMIN_REQUIRED/.test(adminList.err));

// ---------------- D. Quota engine ----------------
// shrink limits via admin override for deterministic tests
await as(U.admin, `SELECT public.admin_set_group_quota_override($1, $2::jsonb, 'test override')`, [gid, JSON.stringify({ group_ai_daily_limit: 5, group_ai_monthly_limit: 5, member_ai_daily_limit: 3, member_ai_monthly_limit: 3, member_rate_limit_per_minute: 10, group_rate_limit_per_minute: 20, member_max_concurrent: 5, group_max_concurrent: 10 })]);
let r = await reserve(U.m1); await finalize(U.m1, r.usage_id, 'succeeded');
r = await reserve(U.m1); await finalize(U.m1, r.usage_id, 'succeeded');
r = await reserve(U.m1); await finalize(U.m1, r.usage_id, 'succeeded');
const m1over = await reserve(U.m1);
check('D1 member cap reached -> DAILY_QUOTA_EXCEEDED for that member only', m1over.allowed === false && m1over.reason_code === 'DAILY_QUOTA_EXCEEDED', JSON.stringify(m1over));
r = await reserve(U.m2); await finalize(U.m2, r.usage_id, 'succeeded');
check('D2 other member still allowed', r.allowed === true);
r = await reserve(U.owner); await finalize(U.owner, r.usage_id, 'succeeded');
const g5 = await reserve(U.m2);
check('D3 group cap reached -> GROUP_DAILY_QUOTA_EXCEEDED', g5.allowed === false && g5.reason_code === 'GROUP_DAILY_QUOTA_EXCEEDED', JSON.stringify(g5));
// idempotency
await as(U.admin, `SELECT public.admin_set_group_quota_override($1, $2::jsonb, 'test override 2')`, [gid, JSON.stringify({ group_ai_daily_limit: 50, group_ai_monthly_limit: 50, member_ai_daily_limit: 20, member_ai_monthly_limit: 20, member_rate_limit_per_minute: 2, group_rate_limit_per_minute: 20, member_max_concurrent: 1, group_max_concurrent: 10 })]);
await clearRecent(U.m2); await clearRecent(U.owner); await clearRecent(U.m1);
const reqId = crypto.randomUUID();
const i1 = await reserve(U.m2, 'lesson_plan.create_period', 1, reqId);
const i2 = await reserve(U.m2, 'lesson_plan.create_period', 1, reqId);
const usedRows = (await db.query(`SELECT count(*)::int n FROM public.ai_usage WHERE user_id=$1 AND request_id=$2`, [U.m2, reqId])).rows[0].n;
check('D4 retry with same request id does not double count', i1.allowed && i2.reason_code === 'IDEMPOTENT_REPLAY' && usedRows === 1);
const conc = await reserve(U.m2);
check('D5 member concurrency limit (1 running) enforced', conc.allowed === false && conc.reason_code === 'TOO_MANY_CONCURRENT', JSON.stringify(conc));
await finalize(U.m2, i1.usage_id, 'succeeded');
const rl1 = await reserve(U.m2); await finalize(U.m2, rl1.usage_id, 'succeeded');
const rl2 = await reserve(U.m2);
check('D6 member rate limit per minute enforced', rl1.allowed && rl2.allowed === false && rl2.reason_code === 'RATE_LIMITED', JSON.stringify(rl2));
// "Last unit" contention (sequential emulation): group has exactly 1 unit left, 3 members request
await clearRecent(U.m2); await clearRecent(U.owner); await clearRecent(U.m1);
const usedNow = (await db.query(`SELECT COALESCE(sum(units_consumed),0)::int n FROM public.ai_usage WHERE group_id=$1 AND usage_status IN ('reserved','succeeded') AND usage_date = (timezone('Asia/Ho_Chi_Minh', now()))::date`, [gid])).rows[0].n;
await as(U.admin, `SELECT public.admin_set_group_quota_override($1, $2::jsonb, 'last unit')`, [gid, JSON.stringify({ group_ai_daily_limit: usedNow + 1, group_ai_monthly_limit: usedNow + 1, member_ai_daily_limit: 20, member_ai_monthly_limit: 20, member_rate_limit_per_minute: 10, group_rate_limit_per_minute: 20, member_max_concurrent: 5, group_max_concurrent: 10 })]);
const lastA = await reserve(U.owner); const lastB = await reserve(U.m1); const lastC = await reserve(U.m2);
check('D7 only one of N requests gets the last group unit', [lastA, lastB, lastC].filter((x) => x.allowed).length === 1);
// Leave & rejoin does not reset quota
const before = (await as(U.m1, `SELECT * FROM public.get_my_ai_usage()`)).rows[0];
await as(U.m1, `SELECT public.leave_my_group()`);
const afterLeave = (await as(U.m1, `SELECT * FROM public.get_my_subscription()`)).rows[0];
check('D8 after leaving, member falls back to FREE', afterLeave.effective_plan_code === 'free');
const rejoinTooSoon = await (async () => {
  await db.query(`INSERT INTO public.subscription_group_invitations (group_id, token_hash, status, created_by, expires_at) VALUES ($1, public.fn_v2_hash_invite_token($2), 'pending', $3, now() + interval '1 day')`, [gid, 'a'.repeat(64), U.owner]);
  return asTry(U.m1, `SELECT public.accept_group_invitation($1) AS j`, ['a'.repeat(64)]);
})();
check('D9 rejoin cooldown enforced', !rejoinTooSoon.ok && /REJOIN_COOLDOWN/.test(rejoinTooSoon.err), rejoinTooSoon.err);
await db.query(`UPDATE public.subscription_group_members SET ended_at = now() - interval '2 days' WHERE user_id=$1 AND status='left'`, [U.m1]);
const rejoin = await asTry(U.m1, `SELECT public.accept_group_invitation($1) AS j`, ['a'.repeat(64)]);
const afterRejoin = (await as(U.m1, `SELECT * FROM public.get_my_ai_usage()`)).rows[0];
check('D10 rejoin keeps used quota (no reset)', rejoin.ok && afterRejoin.daily_used === before.daily_used, `${before.daily_used} vs ${afterRejoin.daily_used} ${rejoin.err || ''}`);
// Remove member -> loses entitlement, data kept
await as(U.owner, `SELECT public.remove_group_member($1)`, [U.m2]);
const m2After = (await as(U.m2, `SELECT * FROM public.get_my_subscription()`)).rows[0];
const m2Usage = (await db.query(`SELECT count(*)::int n FROM public.ai_usage WHERE user_id=$1`, [U.m2])).rows[0].n;
check('D11 removed member back to FREE, usage history kept', m2After.effective_plan_code === 'free' && m2Usage > 0);
const usedAfterRemove = (await db.query(`SELECT COALESCE(sum(units_consumed),0)::int n FROM public.ai_usage WHERE group_id=$1 AND usage_status IN ('reserved','succeeded')`, [gid])).rows[0].n;
check('D12 group usage still counts removed member (no budget reset)', usedAfterRemove >= usedNow);
// Personal quota path unchanged: basic personal user (now PLUS personal) limits 25/180
const pq = (await as(U.basicUser, `SELECT * FROM public.get_my_ai_usage()`)).rows[0];
check('D13 personal PLUS limits 25/180 unchanged', pq.daily_limit === 25 && pq.monthly_limit === 180, JSON.stringify(pq));
const qs = (await as(U.owner, `SELECT public.get_my_quota_status() AS j`)).rows[0].j;
check('D14 quota status exposes group + member + reset time', qs.quota_source === 'group' && qs.group && qs.member && qs.monthly_resets_at);

// ---------------- E. Flows: renewal, upgrade, scope changes, blocks ----------------
const qRenew = await quote(U.owner, 'basic', 'quarterly', 'group');
check('E1 group renewal quote', qRenew.action_type === 'renewal' && qRenew.final_amount_vnd === 329000, JSON.stringify(qRenew).slice(0, 200));
const subBefore = (await db.query(`SELECT id, expires_at FROM public.user_subscriptions WHERE user_id=$1 AND status='active'`, [U.owner])).rows[0];
const ren = await buyAndPay(U.owner, 'basic', 'quarterly', 'group');
const subAfter = (await db.query(`SELECT id, expires_at FROM public.user_subscriptions WHERE user_id=$1 AND status='active'`, [U.owner])).rows[0];
const groupsOfOwner = (await db.query(`SELECT count(*)::int n FROM public.subscription_groups WHERE owner_user_id=$1`, [U.owner])).rows[0].n;
check('E2 renewal extends same subscription, no duplicate group', ren.act.action_type === 'renew_active' && subBefore.id === subAfter.id && new Date(subAfter.expires_at) > new Date(subBefore.expires_at) && groupsOfOwner === 1, JSON.stringify(ren.act));
const qGU = await quote(U.owner, 'plus', 'quarterly', 'group');
check('E3 BASIC group -> PLUS group is upgrade with credit', qGU.action_type === 'upgrade' && qGU.proration_credit_vnd > 0, JSON.stringify(qGU).slice(0, 300));
const gu = await buyAndPay(U.owner, 'plus', 'quarterly', 'group');
const m1Plus = (await as(U.m1, `SELECT * FROM public.get_my_subscription()`)).rows[0];
check('E4 group upgrade activates, members get PLUS, same group', gu.act.ok && gu.act.group_id === gid && m1Plus.effective_plan_code === 'plus', JSON.stringify(gu.act));
const m1Ent = (await as(U.m1, `SELECT feature_codes FROM public.get_my_entitlements()`)).rows[0].feature_codes;
check('E4b PLUS group member unlocks PLUS tools (sidebar/hasFeature source)', ['lecture.generate', 'quick_questions.generate', 'assessment.generate', 'lesson_plan.create_period'].every((c) => m1Ent.includes(c)), JSON.stringify(m1Ent));
await as(U.admin, `SELECT public.admin_set_group_quota_override($1, '{}'::jsonb, 'clear test override')`, [gid]); await clearRecent(U.m1);
const m1Ai = await reserve(U.m1, 'lecture.generate'); await finalize(U.m1, m1Ai.usage_id, 'succeeded');
const m1AiSrc = (await db.query(`SELECT quota_source, group_id FROM public.ai_usage WHERE id=$1`, [m1Ai.usage_id])).rows[0];
check('E4c PLUS group member can run PLUS AI, counted on group', m1Ai.allowed && m1AiSrc.quota_source === 'group' && m1AiSrc.group_id === gid, JSON.stringify(m1Ai));
const qDown = await quote(U.owner, 'basic', 'monthly', 'group');
check('E5 PLUS group -> BASIC group blocked', qDown.eligible === false && qDown.block_code === 'DOWNGRADE_NOT_SUPPORTED');
const qG2P = await quote(U.owner, 'plus', 'monthly', 'personal');
check('E6 active group -> personal blocked', qG2P.eligible === false && qG2P.block_code === 'GROUP_TO_PERSONAL_NOT_SUPPORTED');
const qMemberBuysGroup = await quote(U.m1, 'basic', 'monthly', 'group');
check('E7 member of another group cannot buy a group', qMemberBuysGroup.eligible === false && qMemberBuysGroup.block_code === 'ALREADY_IN_OTHER_GROUP');
// Personal BASIC -> BASIC group (scope upgrade with credit) and PLUS personal -> PLUS group
const pb = await buyAndPay(U.ownerB, 'basic', 'monthly', 'personal');
const qPB = await quote(U.ownerB, 'basic', 'monthly', 'group');
check('E8 BASIC personal -> BASIC group is upgrade with credit', pb.act.ok && qPB.action_type === 'upgrade' && qPB.proration_credit_vnd > 0 && qPB.final_amount_vnd === 139000 - qPB.proration_credit_vnd, JSON.stringify(qPB).slice(0, 300));
const pbg = await buyAndPay(U.ownerB, 'basic', 'monthly', 'group');
const oldSeg = (await db.query(`SELECT status FROM public.subscription_paid_segments WHERE payment_order_id=$1`, [pb.order.id])).rows[0].status;
check('E9 scope upgrade activates, old segment consumed once', pbg.act.ok && pbg.act.group_created && oldSeg === 'consumed_by_upgrade', JSON.stringify(pbg.act));
const qPP = await quote(U.basicUser, 'plus', 'monthly', 'group');
check('E10 PLUS personal -> PLUS group is upgrade', qPP.action_type === 'upgrade' && qPP.eligible === true, JSON.stringify(qPP).slice(0, 300));
const qPtoBG = await quote(U.basicUser, 'basic', 'monthly', 'group');
check('E11 PLUS personal -> BASIC group blocked (downgrade)', qPtoBG.eligible === false && qPtoBG.block_code === 'DOWNGRADE_NOT_SUPPORTED');
// Expired group -> rebuy reuses group
await db.query(`UPDATE public.user_subscriptions SET expires_at = now() - interval '1 minute', started_at = now() - interval '40 days' WHERE user_id=$1 AND status='active'`, [U.ownerB]);
const expiredView = (await as(U.ownerB, `SELECT public.get_my_group() AS j`)).rows[0].j;
check('E12 expired group visible to owner, inactive', expiredView.has_group && expiredView.is_active === false);
const rebuyQ = await quote(U.ownerB, 'basic', 'monthly', 'group');
const rebuy = await buyAndPay(U.ownerB, 'basic', 'monthly', 'group');
const ownerBGroups = (await db.query(`SELECT count(*)::int n FROM public.subscription_groups WHERE owner_user_id=$1`, [U.ownerB])).rows[0].n;
check('E13 rebuy after expiry reuses same group', rebuyQ.action_type === 'new' && rebuy.act.ok && rebuy.act.group_created === false && ownerBGroups === 1, JSON.stringify(rebuy.act));
// Amount mismatch -> no activation
const mm = await buyAndPay(U.outsider, 'plus', 'monthly', 'personal', { paidDelta: -1000 });
check('E14 underpayment -> mismatch_review, not activated', mm.event.outcome === 'mismatch_review' && mm.act.ok === false, JSON.stringify(mm.event));
const blockedNew = await asTry(U.outsider, `SELECT public.create_subscription_order('basic','monthly','after-mismatch-key','new',NULL,NULL,'personal') AS j`);
check('E15 new order blocked while reconciliation pending', !blockedNew.ok && /RECONCILIATION_PENDING/.test(blockedNew.err), blockedNew.err);
// Promotions default personal-only
await db.query(`INSERT INTO public.promotions (name, code, discount_type, discount_value, starts_at, ends_at, status, application_mode, target_audience, max_per_user)
  VALUES ('Test 10%', 'TEST10', 'percentage', 10, now() - interval '1 day', now() + interval '10 days', 'active', 'code', 'all_eligible', 5)`).catch((e) => results.push('NOTE promo insert: ' + e.message));
const promoQ = (await as(U.plusUser, `SELECT public.get_my_upgrade_quote('basic','monthly','TEST10','group') AS j`)).rows[0].j;
check('E16 personal-only voucher rejected on group', promoQ.promo_applied === false && promoQ.promo_error_code === 'PROMO_SCOPE_MISMATCH', JSON.stringify(promoQ).slice(0, 300));
// Open sale controls: without allowlist group purchase is blocked even with order_creation_enabled
await db.query(`DELETE FROM public.payment_test_allowlist WHERE user_id=$1`, [U.plusUser]);
await db.query(`UPDATE public.system_settings SET value='true'::jsonb WHERE key='order_creation_enabled'`);
const qNoAl = await quote(U.plusUser, 'plus', 'monthly', 'group');
check('E17 group not purchasable publicly until approved+opened', qNoAl.checkout_allowed === false && qNoAl.checkout_block_code === 'PLAN_NOT_PURCHASABLE', JSON.stringify(qNoAl).slice(0, 200));
const openFail = await asTry(U.admin, `SELECT public.admin_update_group_plan('plus',249000,599000,2199000,3,50,300,25,180,4,8,2,3,true,ARRAY['monthly'],'pending_approval','{}'::jsonb,'open without approval')`);
check('E18 admin cannot open sale before quota approval', !openFail.ok && /QUOTA_NOT_APPROVED/.test(openFail.err));
const seat4 = await asTry(U.admin, `SELECT public.admin_update_group_plan('plus',249000,599000,2199000,4,50,300,25,180,4,8,2,3,false,ARRAY['monthly'],'pending_approval','{}'::jsonb,'seat 4 attempt')`);
check('E19 seat limit > 3 rejected', !seat4.ok);
await db.query(`UPDATE public.system_settings SET value='false'::jsonb WHERE key='order_creation_enabled'`);

const promoPersonal = (await as(U.outsider, `SELECT public.get_my_upgrade_quote('basic','monthly','TEST10','personal') AS j`)).rows[0].j;
check('E20 same voucher still works on personal scope', promoPersonal.promo_applied === true && promoPersonal.promo_discount_vnd === 9900, JSON.stringify(promoPersonal).slice(0, 300));

// ---------------- F. Group expiry / suspension / trial regression ----------------
// Owner's group (gid) expires -> members lose group entitlement, data intact
await db.query(`UPDATE public.user_subscriptions SET started_at = now() - interval '40 days', expires_at = now() - interval '1 minute' WHERE user_id=$1 AND status='active'`, [U.owner]);
const m1Exp = (await as(U.m1, `SELECT * FROM public.get_my_subscription()`)).rows[0];
const m1ExpRes = await reserve(U.m1);
check('F1 group expired -> member FREE, AI blocked (no group quota)', m1Exp.effective_plan_code === 'free' && m1ExpRes.allowed === false && m1ExpRes.reason_code === 'FEATURE_NOT_IN_PLAN', JSON.stringify(m1ExpRes));
const invExp = await asTry(U.owner, `SELECT public.create_group_invitation(NULL) AS j`);
check('F2 expired group cannot invite', !invExp.ok && /GROUP_NOT_ACTIVE/.test(invExp.err), invExp.err);
await db.query(`UPDATE public.user_subscriptions SET expires_at = now() + interval '30 days' WHERE user_id=$1 AND status='active'`, [U.owner]);
await as(U.admin, `SELECT public.admin_set_group_status($1,'suspended','abuse check test')`, [gid]);
const m1Susp = (await as(U.m1, `SELECT * FROM public.get_my_subscription()`)).rows[0];
const ownerSusp = (await as(U.owner, `SELECT * FROM public.get_my_subscription()`)).rows[0];
check('F3 admin suspension removes group benefits for owner & members', m1Susp.effective_plan_code === 'free' && ownerSusp.effective_plan_code === 'free');
await as(U.admin, `SELECT public.admin_set_group_status($1,'active','resolved')`, [gid]);
const m1Back = (await as(U.m1, `SELECT * FROM public.get_my_subscription()`)).rows[0];
check('F4 reactivation restores benefits', m1Back.effective_plan_code === 'plus');
const evCount = (await db.query(`SELECT count(*)::int n FROM public.subscription_group_events WHERE group_id=$1`, [gid])).rows[0].n;
const admLogs = (await db.query(`SELECT count(*)::int n FROM public.admin_activity_logs WHERE module='groups'`)).rows[0].n;
check('F5 group events + admin activity logged', evCount >= 10 && admLogs >= 4, `events=${evCount} adminLogs=${admLogs}`);
// Trial regression: user with active trial (no paid plan, no group) uses trial branch
await db.query(`INSERT INTO public.trial_grants (user_id, plan_id, status, starts_at, expires_at, ai_quota_limit) SELECT $1, id, 'active', now() - interval '1 hour', now() + interval '23 hours', 2 FROM public.subscription_plans WHERE code='plus'`, [U.m3]);
const t1 = await reserve(U.m3, 'lecture.generate'); await finalize(U.m3, t1.usage_id, 'succeeded');
const t2 = await reserve(U.m3, 'lecture.generate'); await finalize(U.m3, t2.usage_id, 'succeeded');
const t3 = await reserve(U.m3, 'lecture.generate');
const tSrc = (await db.query(`SELECT quota_source FROM public.ai_usage WHERE id=$1`, [t1.usage_id])).rows[0].quota_source;
check('F6 trial branch unchanged (limit 2 enforced, source=trial)', t1.allowed && t2.allowed && t3.reason_code === 'TRIAL_QUOTA_EXCEEDED' && tSrc === 'trial', JSON.stringify(t3));
// Admin views
const adminGroups = (await as(U.admin, `SELECT public.admin_list_subscription_groups(NULL,'all',50,0) AS j`)).rows[0].j;
const adminDetail = (await as(U.admin, `SELECT public.admin_get_subscription_group($1) AS j`, [gid])).rows[0].j;
const adminUsage = (await as(U.admin, `SELECT public.admin_get_ai_usage_overview(NULL) AS j`)).rows[0].j;
const adminOrders = (await as(U.admin, `SELECT count(*)::int n FROM public.admin_list_payment_orders(NULL,'all',100,0,'all','group')`)).rows[0].n;
check('F7 admin list/detail/usage/orders work', adminGroups.total_count === 2 && adminDetail.members.length >= 3 && adminUsage.totals.requests > 0 && adminOrders >= 4, `${adminGroups.total_count} ${adminOrders}`);
const al = (await as(U.admin, `SELECT public.admin_upsert_payment_allowlist($1, ARRAY['plus'], ARRAY['monthly'], 249000, 2, now() + interval '7 days', 'UAT group plus', ARRAY['group']) AS j`, [U.plusUser])).rows[0].j;
check('F8 admin allowlist supports group scope', JSON.stringify(al.allowed_scopes) === JSON.stringify(['group']));
const qAl = await quote(U.plusUser, 'plus', 'monthly', 'group');
const qAlPersonal = await quote(U.plusUser, 'plus', 'monthly', 'personal');
check('F9 group-only allowlist allows group, not personal', qAl.checkout_allowed === true && qAlPersonal.checkout_allowed === false, `${qAl.checkout_allowed} ${qAlPersonal.checkout_allowed}`);

console.log(results.join('\n'));
console.log(`\nTOTAL: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
