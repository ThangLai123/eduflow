// Integration tests for Migration 19 (group membership & invitations) on PGlite (Postgres 17).
// Chain: migrations 01..16 + M17 + teacher_feedback + M18 + M19. RLS checks use real `authenticated`
// sessions (SET ROLE authenticated + jwt sub), never service_role.
// PGlite is single-connection: "two people accept the last seat" is verified sequentially on top of
// the FOR UPDATE lock on the group row (lock ordering reviewed in code).
import { buildDb } from './harness.mjs';

process.on('uncaughtException', (e) => { console.error('UNCAUGHT', e.message); process.exit(2); });
const db = await buildDb(process.argv[2], process.argv.slice(3));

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
  plusUser: '99999999-9999-4999-8999-999999999999',
  unverified: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  m4: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  m5: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
};
for (const [k, id] of Object.entries(U)) {
  await db.query(`INSERT INTO auth.users (id, email, raw_user_meta_data, email_confirmed_at) VALUES ($1, $2, $3, $4)`,
    [id, `${k}@test.vn`, { full_name: `GV ${k}` }, k === 'unverified' ? null : new Date().toISOString()]);
}
await db.query(`INSERT INTO public.profiles (id, full_name) VALUES ${Object.entries(U).map((_, i) => `($${i * 2 + 1}, $${i * 2 + 2})`).join(',')} ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name`,
  Object.entries(U).flatMap(([k, id]) => [id, `GV ${k}`]));
await db.query(`INSERT INTO public.admin_users (user_id, email) VALUES ($1, 'admin@test.vn')`, [U.admin]);
for (const id of [U.owner, U.ownerB, U.plusUser]) {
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
const j = async (uid, sql, params = []) => (await as(uid, sql, params)).rows[0].j;
async function svc(sql, params = []) {
  await db.exec(`SET ROLE service_role`);
  try { return await db.query(sql, params); } finally { await db.exec('RESET ROLE'); }
}
let ocode = 700000;
async function buyAndPay(uid, plan, cycle, scope) {
  const r = await as(uid, `SELECT public.create_subscription_order($1,$2,$3,'new',NULL,NULL,$4) AS j`,
    [plan, cycle, `k-${uid.slice(0, 4)}-${plan}-${cycle}-${scope}-${Math.random()}`, scope]);
  const order = r.rows[0].j.order;
  ocode++;
  await db.query(`UPDATE public.payment_orders SET provider='payos', provider_order_code=$2, payment_link_id=$3 WHERE id=$1`, [order.id, ocode, `pl-${ocode}`]);
  await svc(`SELECT public.rpc_record_verified_payment_event('payos', $1, 'payos.webhook.payment_succeeded', $2, $3, $4, $5, now(), '{}'::jsonb) AS j`,
    [`evt-${ocode}`, ocode, `pl-${ocode}`, `tx-${ocode}`, order.amount_vnd]);
  const act = await svc(`SELECT public.rpc_retry_subscription_activation($1, 'payment_webhook', NULL) AS j`, [order.id]);
  return { order, act: act.rows[0].j, code: ocode };
}
const eff = async (uid) => (await as(uid, `SELECT * FROM public.get_my_subscription()`)).rows[0];
const notifs = async (uid, type) => (await as(uid, `SELECT notification_type, title, body, metadata FROM public.trial_notifications WHERE user_id = $1 ${type ? 'AND notification_type = $2' : ''}`, type ? [uid, type] : [uid])).rows;
const seatsActive = async (gid) => (await db.query(`SELECT count(*)::int n FROM public.subscription_group_members WHERE group_id=$1 AND status='active'`, [gid])).rows[0].n;
async function injectInvite(gid, token, email = null, expiresSql = `now() + interval '1 day'`) {
  await db.query(`INSERT INTO public.subscription_group_invitations (group_id, token_hash, invited_email, status, created_by, expires_at, created_at)
    VALUES ($1, public.fn_v2_hash_invite_token($2), $3, 'pending', (SELECT owner_user_id FROM public.subscription_groups WHERE id=$1), ${expiresSql}, now() - interval '3 days')`, [gid, token, email]);
}

// ---------------- G. Group creation ----------------
const g1 = await buyAndPay(U.owner, 'basic', 'monthly', 'group');
const gid = g1.act.group_id;
const own = (await db.query(`SELECT g.seat_limit, m.role, m.status FROM public.subscription_groups g JOIN public.subscription_group_members m ON m.group_id=g.id AND m.user_id=g.owner_user_id WHERE g.id=$1`, [gid])).rows;
check('G1 BASIC group paid -> group + owner membership, seat limit 3', g1.act.ok && g1.act.group_created === true && own.length === 1 && own[0].seat_limit === 3 && own[0].role === 'owner', JSON.stringify(g1.act));
const replay = await svc(`SELECT public.rpc_retry_subscription_activation($1,'payment_webhook',NULL) AS j`, [g1.order.id]);
const dupEv = await svc(`SELECT public.rpc_record_verified_payment_event('payos', $1, 'x', $2, $3, 'tx', $4, now(), '{}'::jsonb) AS j`, [`evt-${g1.code}`, g1.code, `pl-${g1.code}`, g1.order.amount_vnd]);
const nGroups = (await db.query(`SELECT count(*)::int n FROM public.subscription_groups WHERE owner_user_id=$1`, [U.owner])).rows[0].n;
check('G2 duplicate webhook / activation retry does not create a 2nd group', replay.rows[0].j.outcome === 'already_activated' && dupEv.rows[0].j.outcome === 'ignored_duplicate' && nGroups === 1);
const policy = (await j(U.owner, `SELECT public.get_my_group() AS j`)).policy;
check('G3 default invite TTL is 7 days (168h), open links need approval', policy.invite_ttl_hours === 168 && policy.open_link_requires_approval === true, JSON.stringify(policy));

// ---------------- I. Invitations ----------------
const badEmail = await asTry(U.owner, `SELECT public.create_group_invitation('not-an-email') AS j`);
check('I1 invalid email rejected', !badEmail.ok && /INVALID_EMAIL/.test(badEmail.err), badEmail.err);
const invM2 = await j(U.owner, `SELECT public.create_group_invitation('M2@Test.vn ') AS j`);
const invGhost = await j(U.owner, `SELECT public.create_group_invitation('nobody-registered@test.vn') AS j`);
check('I2 email invite created, email normalized, no fake "email sent"', invM2.ok && invM2.invited_email === 'm2@test.vn' && invM2.email_sent === false && /^[0-9a-f]{64}$/.test(invM2.token));
check('I3 response identical for registered vs unregistered email (no enumeration)',
  JSON.stringify(Object.keys(invM2).sort()) === JSON.stringify(Object.keys(invGhost).sort()) && invGhost.email_sent === false);
const ttlH = (new Date(invM2.expires_at) - Date.now()) / 3600000;
check('I4 invite expires in ~7 days', ttlH > 167 && ttlH <= 168.1, String(ttlH));
const dup = await asTry(U.owner, `SELECT public.create_group_invitation('m2@test.vn') AS j`);
check('I5 duplicate pending invite for same email rejected', !dup.ok && /DUPLICATE_INVITE|PENDING_INVITES_FILL_SEATS/.test(dup.err), dup.err);
const third = await asTry(U.owner, `SELECT public.create_group_invitation(NULL) AS j`);
check('I6 pending invites hold seats: owner + 2 pending -> no 3rd invite', !third.ok && /PENDING_INVITES_FILL_SEATS/.test(third.err), third.err);
const n2 = await notifs(U.m2, 'group_invite_received');
check('I7 registered invitee gets in-app notification without token', n2.length === 1 && !JSON.stringify(n2).includes(invM2.token), JSON.stringify(n2));
const myInv = await j(U.m2, `SELECT public.get_my_group_invitations() AS j`);
check('I8 invitee sees pending invite in app (no token, no emails)', myInv.length === 1 && myInv[0].group_name && !JSON.stringify(myInv).includes('@') && !JSON.stringify(myInv).includes(invM2.token), JSON.stringify(myInv));
const othersInv = await j(U.m3, `SELECT public.get_my_group_invitations() AS j`);
check('I9 other users do not see the invite', othersInv.length === 0);
const stealById = await asTry(U.m3, `SELECT public.accept_group_invitation_by_id($1) AS j`, [myInv[0].id]);
check('I10 accept_by_id by wrong account -> INVITE_NOT_FOUND (no probing)', !stealById.ok && /INVITE_NOT_FOUND/.test(stealById.err), stealById.err);
const wrongTok = await asTry(U.m3, `SELECT public.accept_group_invitation($1) AS j`, [invM2.token]);
check('I11 email-bound link used by other account -> INVITE_EMAIL_MISMATCH', !wrongTok.ok && /INVITE_EMAIL_MISMATCH/.test(wrongTok.err), wrongTok.err);
const accM2 = await j(U.m2, `SELECT public.accept_group_invitation_by_id($1) AS j`, [myInv[0].id]);
check('I12 invitee accepts in app -> member', accM2.ok && accM2.status === 'joined' && accM2.already_member === false, JSON.stringify(accM2));
const again = await j(U.m2, `SELECT public.accept_group_invitation($1) AS j`, [invM2.token]);
check('I13 accepting again is idempotent (no duplicate membership)', again.ok && again.already_member === true && (await db.query(`SELECT count(*)::int n FROM public.subscription_group_members WHERE user_id=$1`, [U.m2])).rows[0].n === 1, JSON.stringify(again));
const ownerJoinN = await notifs(U.owner, 'group_member_joined');
check('I14 owner notified that member joined', ownerJoinN.length === 1, JSON.stringify(ownerJoinN));
check('I15 BASIC group member gets BASIC entitlement', (await eff(U.m2)).effective_plan_code === 'basic');

// Revoke the ghost invite, then open link -> join request -> owner approval
const ghostId = (await db.query(`SELECT id FROM public.subscription_group_invitations WHERE invited_email='nobody-registered@test.vn'`)).rows[0].id;
const rv = await j(U.owner, `SELECT public.revoke_group_invitation($1) AS j`, [ghostId]);
const revokedUse = await asTry(U.outsider, `SELECT public.accept_group_invitation($1) AS j`, [invGhost.token]);
check('I16 revoked invite cannot be used', rv.status === 'revoked' && !revokedUse.ok && /INVITE_REVOKED/.test(revokedUse.err), revokedUse.err);
const link = await j(U.owner, `SELECT public.create_group_invitation(NULL) AS j`);
const unv = await j(U.unverified, `SELECT public.preview_group_invitation($1) AS j`, [link.token]);
const unvAcc = await asTry(U.unverified, `SELECT public.accept_group_invitation($1) AS j`, [link.token]);
check('I17 unverified email cannot accept (preview says EMAIL_NOT_VERIFIED)', unv.code === 'EMAIL_NOT_VERIFIED' && !unvAcc.ok && /EMAIL_NOT_VERIFIED/.test(unvAcc.err), unvAcc.err);
const prevOpen = await j(U.m1, `SELECT public.preview_group_invitation($1) AS j`, [link.token]);
check('I18 open link preview: requires approval, no emails leaked', prevOpen.valid && prevOpen.requires_approval === true && !JSON.stringify(prevOpen).includes('@'), JSON.stringify(prevOpen));
const req = await j(U.m1, `SELECT public.accept_group_invitation($1) AS j`, [link.token]);
check('I19 open link creates a join request, NOT a membership', req.status === 'requested' && (await eff(U.m1)).effective_plan_code === 'free', JSON.stringify(req));
const reuseReq = await asTry(U.m3, `SELECT public.accept_group_invitation($1) AS j`, [link.token]);
check('I20 same link cannot be reused by another person', !reuseReq.ok && /INVITE_ALREADY_USED/.test(reuseReq.err), reuseReq.err);
const gOwner = await j(U.owner, `SELECT public.get_my_group() AS j`);
const reqRow = gOwner.invitations.find((i) => i.status === 'requested');
check('I21 owner sees request with requester name; request holds the last seat', reqRow && reqRow.requester_name === 'GV m1' && gOwner.seats_reserved === 1 && gOwner.seats_used === 2, JSON.stringify(gOwner.invitations));
check('I22 owner notified of join request', (await notifs(U.owner, 'group_join_requested')).length === 1);
const memberApprove = await asTry(U.m2, `SELECT public.respond_group_join_request($1, true) AS j`, [reqRow.id]);
check('I23 member cannot approve requests', !memberApprove.ok && /GROUP_OWNER_REQUIRED/.test(memberApprove.err), memberApprove.err);
const appr = await j(U.owner, `SELECT public.respond_group_join_request($1, true) AS j`, [reqRow.id]);
check('I24 owner approves -> member joins, group 3/3', appr.status === 'approved' && (await seatsActive(gid)) === 3 && (await eff(U.m1)).effective_plan_code === 'basic', JSON.stringify(appr));
const fullInv = await asTry(U.owner, `SELECT public.create_group_invitation(NULL) AS j`);
check('I25 full group: no more invitations', !fullInv.ok && /GROUP_FULL/.test(fullInv.err), fullInv.err);

// ---------------- S. Seat limits ----------------
await injectInvite(gid, '1'.repeat(64), 'm3@test.vn');
const fourth = await asTry(U.m3, `SELECT public.accept_group_invitation($1) AS j`, ['1'.repeat(64)]);
check('S1 4th account rejected even with a stale invite (GROUP_FULL)', !fourth.ok && /GROUP_FULL/.test(fourth.err) && (await seatsActive(gid)) === 3, fourth.err);
const memberInvite = await asTry(U.m1, `SELECT public.create_group_invitation(NULL) AS j`);
const memberRemove = await asTry(U.m1, `SELECT public.remove_group_member($1) AS j`, [U.m2]);
check('S2 member cannot invite or remove others', !memberInvite.ok && !memberRemove.ok && /GROUP_OWNER_REQUIRED/.test(memberInvite.err + memberRemove.err));
// Leave -> seat freed; two stale email invites race for 1 seat (sequential)
await as(U.m1, `SELECT public.leave_my_group()`);
check('S3 member left -> FREE entitlement, seat freed', (await eff(U.m1)).effective_plan_code === 'free' && (await seatsActive(gid)) === 2);
check('S4 owner notified member left', (await notifs(U.owner, 'group_member_left')).length === 1);
await injectInvite(gid, '2'.repeat(64), 'm4@test.vn');
const raceA = await asTry(U.m3, `SELECT public.accept_group_invitation($1) AS j`, ['1'.repeat(64)]);
const raceB = await asTry(U.m4, `SELECT public.accept_group_invitation($1) AS j`, ['2'.repeat(64)]);
check('S5 two accepts for the last seat -> exactly one joins', raceA.ok && !raceB.ok && /GROUP_FULL/.test(raceB.err) && (await seatsActive(gid)) === 3, `${raceA.err || ''} ${raceB.err || ''}`);

// Expired invite releases the reserved seat; owner notified (clean the loser's stale injected invite first)
await db.query("UPDATE public.subscription_group_invitations SET status='revoked', revoked_at=now() WHERE status='pending' AND invited_email='m4@test.vn'");
await as(U.owner, `SELECT public.remove_group_member($1)`, [U.m3]);
check('S6 removed member -> FREE, removal notified to member', (await eff(U.m3)).effective_plan_code === 'free' && (await notifs(U.m3, 'group_member_removed')).length === 1);
const exp = await j(U.owner, `SELECT public.create_group_invitation('m5@test.vn') AS j`);
await db.query(`UPDATE public.subscription_group_invitations SET expires_at = now() - interval '1 minute', created_at = now() - interval '2 days' WHERE token_hash = public.fn_v2_hash_invite_token($1)`, [exp.token]);
const expAcc = await asTry(U.m5, `SELECT public.accept_group_invitation($1) AS j`, [exp.token]);
await as(U.owner, `SELECT public.sync_my_group_notifications()`); // owner opens the app -> server-time expiry recorded
const expStatus = (await db.query(`SELECT status FROM public.subscription_group_invitations WHERE token_hash = public.fn_v2_hash_invite_token($1)`, [exp.token])).rows[0].status;
check('S7 expired invite rejected by server time; recorded as expired on owner sync (no cron)', !expAcc.ok && /INVITE_EXPIRED/.test(expAcc.err) && expStatus === 'expired', expAcc.err);
check('S8 owner notified of expiry', (await notifs(U.owner, 'group_invite_expired')).length >= 1);
const afterExp = await asTry(U.owner, `SELECT public.create_group_invitation('m5@test.vn') AS j`);
check('S9 expired invite no longer holds a seat', afterExp.ok, afterExp.err);

// Reissue: old token dies, new works, rate limited
const newTok = await j(U.owner, `SELECT public.reissue_group_invitation($1) AS j`, [afterExp.r.rows[0].j.invitation_id]);
const oldTok = await asTry(U.m5, `SELECT public.accept_group_invitation($1) AS j`, [afterExp.r.rows[0].j.token]);
check('S10 reissued link replaces old token', newTok.ok && newTok.token !== afterExp.r.rows[0].j.token && !oldTok.ok && /INVITE_NOT_FOUND/.test(oldTok.err), oldTok.err);
await j(U.owner, `SELECT public.reissue_group_invitation($1) AS j`, [newTok.invitation_id]);
const lastTok = await j(U.owner, `SELECT public.reissue_group_invitation($1) AS j`, [newTok.invitation_id]);
const tooMany = await asTry(U.owner, `SELECT public.reissue_group_invitation($1) AS j`, [newTok.invitation_id]);
check('S11 reissue rate-limited (3/day)', !tooMany.ok && /RATE_LIMITED/.test(tooMany.err), tooMany.err);
// Decline in app
const dec = await j(U.m5, `SELECT public.decline_group_invitation_by_id($1) AS j`, [newTok.invitation_id]);
const decUse = await asTry(U.m5, `SELECT public.accept_group_invitation($1) AS j`, [lastTok.token]);
check('S12 invitee declines in app; link dead; owner notified', dec.status === 'declined' && !decUse.ok && /INVITE_DECLINED/.test(decUse.err) && (await notifs(U.owner, 'group_invite_declined')).length === 1, decUse.err);

// ---------------- E. Entitlement & quota ----------------
const ownerGroupDetail = await j(U.owner, `SELECT public.get_my_group() AS j`);
const m4Id = U.m4;
// Personal PLUS user joins BASIC group -> keeps personal PLUS, quota source personal (one source)
const plusPersonal = await buyAndPay(U.plusUser, 'plus', 'monthly', 'personal');
const invPlus = await j(U.owner, `SELECT public.create_group_invitation('plususer@test.vn') AS j`);
const accPlus = await j(U.plusUser, `SELECT public.accept_group_invitation($1) AS j`, [invPlus.token]);
const plusEff = await eff(U.plusUser);
check('E1 personal PLUS member of BASIC group keeps PLUS (personal), nothing cancelled', plusPersonal.act.ok && accPlus.ok && plusEff.effective_plan_code === 'plus' && plusEff.plan_code === 'plus', JSON.stringify(plusEff));
const r1 = (await svc(`SELECT * FROM public.rpc_reserve_ai_quota($1,'lesson_plan.create_period',$2,1,'{}'::jsonb)`, [U.plusUser, crypto.randomUUID()])).rows[0];
const src1 = (await db.query(`SELECT quota_source, group_id FROM public.ai_usage WHERE id=$1`, [r1.usage_id])).rows[0];
check('E2 that request is charged to ONE source (personal), not the group', r1.allowed && src1.quota_source === 'personal' && src1.group_id === null, JSON.stringify(src1));
const r2 = (await svc(`SELECT * FROM public.rpc_reserve_ai_quota($1,'lesson_plan.create_period',$2,1,'{}'::jsonb)`, [U.m2, crypto.randomUUID()])).rows[0];
const src2 = (await db.query(`SELECT quota_source, group_id FROM public.ai_usage WHERE id=$1`, [r2.usage_id])).rows[0];
check('E3 FREE member uses group quota (counted on group)', r2.allowed && src2.quota_source === 'group' && src2.group_id === gid);
// Upgrade BASIC group -> PLUS group keeps members and group id; members notified
const up = await buyAndPay(U.owner, 'plus', 'monthly', 'group');
check('E4 group upgrade keeps same group & members, member gets PLUS', up.act.ok && up.act.group_id === gid && (await eff(U.m2)).effective_plan_code === 'plus' && (await seatsActive(gid)) === 3, JSON.stringify(up.act));
check('E5 members notified of upgrade', (await notifs(U.m2, 'group_upgraded')).length === 1);
const groupUsedBefore = (await db.query(`SELECT COALESCE(sum(units_consumed),0)::int n FROM public.ai_usage WHERE group_id=$1 AND usage_status IN ('reserved','succeeded')`, [gid])).rows[0].n;
// Removed member can no longer consume group quota
await as(U.owner, `SELECT public.remove_group_member($1)`, [U.m2]);
const r3 = (await svc(`SELECT * FROM public.rpc_reserve_ai_quota($1,'lecture.generate',$2,1,'{}'::jsonb)`, [U.m2, crypto.randomUUID()])).rows[0];
check('E6 removed member cannot use PLUS tool / group quota anymore', r3.allowed === false && (await eff(U.m2)).effective_plan_code === 'free', JSON.stringify(r3));
const groupUsedAfter = (await db.query(`SELECT COALESCE(sum(units_consumed),0)::int n FROM public.ai_usage WHERE group_id=$1 AND usage_status IN ('reserved','succeeded')`, [gid])).rows[0].n;
check('E7 group usage not reset by member changes', groupUsedAfter === groupUsedBefore);

// ---------------- C. Churn limits ----------------
// m4 joins via fresh email invite (new member #?), then group reaches its 30-day new-member cap
await db.query(`UPDATE public.subscription_group_members SET ended_at = now() - interval '3 days' WHERE user_id = $1 AND status <> 'active'`, [U.m2]);
const cnt30 = (await db.query(`SELECT count(*)::int n FROM public.subscription_group_members WHERE group_id=$1 AND role='member' AND joined_at > now() - interval '30 days'`, [gid])).rows[0].n;
const invM4 = await j(U.owner, `SELECT public.create_group_invitation('m4@test.vn') AS j`);
const accM4 = await asTry(U.m4, `SELECT public.accept_group_invitation($1) AS j`, [invM4.token]);
check('C1 group cannot rotate members beyond 4 new members / 30 days', cnt30 >= 4 && !accM4.ok && /GROUP_CHURN_LIMIT/.test(accM4.err), `${cnt30} ${accM4.err}`);
const removalCount = (await db.query(`SELECT count(*)::int n FROM public.subscription_group_events WHERE group_id=$1 AND event_type='member_removed' AND actor_type='owner'`, [gid])).rows[0].n;
check('C2 owner removals are logged in membership history', removalCount === 2);

// ---------------- X. Expired group, switching groups ----------------
const gB = await buyAndPay(U.ownerB, 'basic', 'monthly', 'group');
const gidB = gB.act.group_id;
const invB = await j(U.ownerB, `SELECT public.create_group_invitation('plususer@test.vn') AS j`);
const inOther = await asTry(U.plusUser, `SELECT public.accept_group_invitation($1) AS j`, [invB.token]);
check('X1 member of an ACTIVE group cannot join another', !inOther.ok && /ALREADY_IN_OTHER_GROUP/.test(inOther.err), inOther.err);
await db.query(`UPDATE public.user_subscriptions SET started_at = now() - interval '40 days', expires_at = now() - interval '1 minute', grace_until = NULL WHERE user_id=$1 AND status='active' AND subscription_scope='group'`, [U.owner]);
const expiredOwner = await eff(U.owner);
check('X2 group expired -> owner back to FREE by server time', expiredOwner.effective_plan_code === 'free', JSON.stringify(expiredOwner));
await as(U.owner, `SELECT public.sync_my_group_notifications()`);
await as(U.owner, `SELECT public.sync_my_group_notifications()`);
check('X3 "group expired" notification sent once (dedupe)', (await notifs(U.owner, 'group_expired')).length === 1);
const switched = await j(U.plusUser, `SELECT public.accept_group_invitation($1) AS j`, [invB.token]);
const oldMem = (await db.query(`SELECT status, ended_reason FROM public.subscription_group_members WHERE user_id=$1 AND group_id=$2`, [U.plusUser, gid])).rows[0];
check('X4 member of EXPIRED group can join another; old membership ended (never 2 groups)', switched.ok && oldMem.status === 'left' && oldMem.ended_reason === 'switched_from_inactive_group', JSON.stringify(oldMem));
const g1State = await j(U.owner, `SELECT public.get_my_group() AS j`);
check('X5 expired group kept with history (not deleted), shows expired', g1State.has_group && g1State.is_active === false && g1State.history.length > 0);
const expiredInvite = await asTry(U.owner, `SELECT public.create_group_invitation(NULL) AS j`);
check('X6 expired group cannot invite', !expiredInvite.ok && /GROUP_NOT_ACTIVE/.test(expiredInvite.err));
// Group expiring soon -> warning notification for members
await db.query(`UPDATE public.user_subscriptions SET expires_at = now() + interval '2 days' WHERE user_id=$1 AND status='active' AND subscription_scope='group'`, [U.ownerB]);
await as(U.plusUser, `SELECT public.sync_my_group_notifications()`);
check('X7 member warned group expires soon', (await notifs(U.plusUser, 'group_expiring')).length === 1);

// ---------------- SEC. Security & data isolation ----------------
const upd = await asTry(U.plusUser, `UPDATE public.subscription_groups SET seat_limit = 3, quota_override = '{"group_ai_monthly_limit":99999}'::jsonb WHERE id = $1`, [gidB]);
const updRows = upd.ok ? upd.r.affectedRows ?? 0 : 0;
check('SEC1 member cannot change seat limit / quota directly', !upd.ok || updRows === 0, upd.err);
const selfOwner = await asTry(U.plusUser, `UPDATE public.subscription_group_members SET role = 'owner' WHERE user_id = $1`, [U.plusUser]);
const roleNow = (await db.query(`SELECT role FROM public.subscription_group_members WHERE user_id=$1 AND status='active'`, [U.plusUser])).rows[0].role;
check('SEC2 member cannot promote self to owner', roleNow === 'member', selfOwner.err);
const insMem = await asTry(U.m4, `INSERT INTO public.subscription_group_members (group_id, user_id, role) VALUES ($1,$2,'member')`, [gidB, U.m4]);
check('SEC3 direct membership insert denied', !insMem.ok);
const invRead = await asTry(U.ownerB, `SELECT token_hash FROM public.subscription_group_invitations`);
check('SEC4 invitation table (token hashes) not readable', !invRead.ok);
const otherNotifs = await as(U.plusUser, `SELECT count(*)::int n FROM public.trial_notifications WHERE user_id <> $1`, [U.plusUser]);
check('SEC5 users read only their own notifications', otherNotifs.rows[0].n === 0);
const forgeNotif = await asTry(U.plusUser, `INSERT INTO public.trial_notifications (user_id, notification_type, title, body) VALUES ($1,'group_upgraded','x','y')`, [U.plusUser]);
check('SEC6 users cannot forge notifications', !forgeNotif.ok);
const tokenLeak = (await db.query(`SELECT count(*)::int n FROM public.trial_notifications WHERE body ~ '[0-9a-f]{64}' OR metadata::text ~ '[0-9a-f]{64}'`)).rows[0].n;
const eventLeak = (await db.query(`SELECT count(*)::int n FROM public.subscription_group_events WHERE metadata::text ~ '[0-9a-f]{64}'`)).rows[0].n;
check('SEC7 no raw invite token stored in notifications / logs', tokenLeak === 0 && eventLeak === 0);
// Business data isolation (owner vs member)
await as(U.ownerB, `INSERT INTO public.teacher_classes (teacher_id, class_name, grade) VALUES ($1, 'Lop chu nhom', '7')`, [U.ownerB]);
await as(U.plusUser, `INSERT INTO public.teacher_classes (teacher_id, class_name, grade) VALUES ($1, 'Lop thanh vien', '8')`, [U.plusUser]);
const ownerSees = await as(U.ownerB, `SELECT class_name FROM public.teacher_classes`);
const memberSees = await as(U.plusUser, `SELECT class_name FROM public.teacher_classes`);
check('SEC8 owner cannot read member classes and vice versa', ownerSees.rows.every((r) => r.class_name === 'Lop chu nhom') && memberSees.rows.every((r) => r.class_name === 'Lop thanh vien') && ownerSees.rows.length === 1 && memberSees.rows.length === 1,
  JSON.stringify([ownerSees.rows, memberSees.rows]));
const crossUpdate = await as(U.ownerB, `UPDATE public.teacher_classes SET class_name = 'hack' WHERE teacher_id = $1`, [U.plusUser]);
const stillMine = (await db.query(`SELECT class_name FROM public.teacher_classes WHERE teacher_id=$1`, [U.plusUser])).rows[0].class_name;
check('SEC9 owner cannot modify member data', stillMine === 'Lop thanh vien', String(crossUpdate.affectedRows));
const memberView = await j(U.plusUser, `SELECT public.get_my_group() AS j`);
check('SEC10 member view: no emails / ids of others, no billing cycle, no history', memberView.role === 'member' && memberView.billing_cycle === null && memberView.history.length === 0 && memberView.members.every((m) => m.email === null && (m.is_me || m.user_id === null)), JSON.stringify(memberView.members));
const anonCall = await (async () => { try { await db.exec(`SET ROLE anon`); await db.query(`SELECT public.get_my_group_invitations()`); return 'ok'; } catch (e) { return e.message; } finally { await db.exec('RESET ROLE'); } })();
check('SEC11 anon cannot call invitation RPCs', anonCall !== 'ok', anonCall);

// ---------------- A. Admin ----------------
const nonAdminPolicy = await asTry(U.ownerB, `SELECT public.admin_update_group_policy('{"invite_ttl_hours":24}'::jsonb, 'thử quyền') AS j`);
check('A1 non-admin cannot change policy', !nonAdminPolicy.ok && /ADMIN_REQUIRED/.test(nonAdminPolicy.err));
const badPolicy = await asTry(U.admin, `SELECT public.admin_update_group_policy('{"invite_ttl_hours":0}'::jsonb, 'giá trị sai') AS j`);
const unknownKey = await asTry(U.admin, `SELECT public.admin_update_group_policy('{"seat_limit":5}'::jsonb, 'khóa lạ') AS j`);
check('A2 policy validated (range, unknown keys incl. seat_limit)', !badPolicy.ok && /INVALID_POLICY_VALUE/.test(badPolicy.err) && !unknownKey.ok && /UNKNOWN_POLICY_KEY/.test(unknownKey.err));
const newPol = await j(U.admin, `SELECT public.admin_update_group_policy('{"invite_ttl_hours":48}'::jsonb, 'Rút ngắn hạn lời mời') AS j`);
await db.query(`UPDATE public.subscription_group_members SET status='left', ended_at = now(), ended_reason='test' WHERE user_id=$1 AND status='active'`, [U.plusUser]);
const inv48 = await j(U.ownerB, `SELECT public.create_group_invitation('m4@test.vn') AS j`);
const ttl48 = (new Date(inv48.expires_at) - Date.now()) / 3600000;
const logged = (await db.query(`SELECT count(*)::int n FROM public.admin_activity_logs WHERE module='groups' AND action='update_policy'`)).rows[0].n;
check('A3 admin policy applies to new invites and is audit-logged', newPol.invite_ttl_hours === 48 && ttl48 > 47 && ttl48 <= 48.1 && logged === 1, String(ttl48));
const signals = await j(U.admin, `SELECT public.admin_get_group_abuse_signals() AS j`);
check('A4 abuse signals flag the churning group (no auto-lock)', signals.groups.some((g) => g.group_id === gid) && /không tự khóa/i.test(signals.note), JSON.stringify(signals.groups).slice(0, 300));
const nonAdminSignals = await asTry(U.ownerB, `SELECT public.admin_get_group_abuse_signals() AS j`);
check('A5 abuse signals admin-only', !nonAdminSignals.ok);
const accM4b = await j(U.m4, `SELECT public.accept_group_invitation($1) AS j`, [inv48.token]);
await as(U.admin, `SELECT public.admin_remove_group_member($1,$2,'Vi phạm điều khoản thử')`, [gidB, U.m4]);
const ownerRemovals = (await db.query(`SELECT count(*)::int n FROM public.subscription_group_events WHERE group_id=$1 AND event_type='member_removed' AND actor_type='owner'`, [gidB])).rows[0].n;
check('A6 admin removal logged as admin, not counted toward owner limit', accM4b.ok && ownerRemovals === 0 && (await eff(U.m4)).effective_plan_code === 'free');
const adminDetail = await j(U.admin, `SELECT public.admin_get_subscription_group($1) AS j`, [gid]);
check('A7 admin detail shows members history, invitations, events', adminDetail.members.length >= 5 && adminDetail.invitations.length >= 5 && adminDetail.events.length > 10);

console.log(results.join('\n'));
console.log(`\nTOTAL: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
