// Launch-readiness tests for group subscriptions (PGlite, Postgres 17).
// Chain = exactly what is on production: migrations 01..16 + M17 + teacher_feedback + M18 + M19.
// Reproduces the production sales configuration: group plans purchasable + approved, personal plans
// NOT purchasable, global order_creation_enabled toggled. RLS/permissions use real `authenticated` sessions.
import { buildDb } from './harness.mjs';
import { readFileSync } from 'node:fs';

process.on('uncaughtException', (e) => { console.error('UNCAUGHT', e.message); process.exit(2); });
const db = await buildDb(process.argv[2], process.argv.slice(3));

let pass = 0;
let fail = 0;
const results = [];
function check(name, cond, detail = '') {
  if (cond) { pass++; results.push(`PASS  ${name}`); }
  else { fail++; results.push(`FAIL  ${name} ${detail}`); }
}

const names = ['owner', 'm1', 'm2', 'free1', 'free2', 'free3', 'free4', 'free5', 'free6', 'basicP', 'plusP', 'admin', 'racer'];
const U = Object.fromEntries(names.map((n, i) => [n, `${String(i + 1).padStart(8, '0')}-0000-4000-8000-${String(i + 1).padStart(12, '0')}`]));
for (const [k, id] of Object.entries(U)) {
  await db.query(`INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ($1, $2, $3)`, [id, `${k.toLowerCase()}@test.vn`, { full_name: `GV ${k}` }]);
  await db.query(`INSERT INTO public.profiles (id, full_name) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name`, [id, `GV ${k}`]);
}
await db.query(`INSERT INTO public.admin_users (user_id, email) VALUES ($1, 'admin@test.vn')`, [U.admin]);

async function as(uid, sql, params = []) {
  await db.exec(`SET request.jwt.claim.sub = '${uid ?? ''}'`);
  await db.exec(`SET ROLE authenticated`);
  try { return await db.query(sql, params); }
  finally { await db.exec('RESET ROLE'); await db.exec(`SET request.jwt.claim.sub = ''`); }
}
async function asTry(uid, sql, params = []) {
  try { return { ok: true, r: await as(uid, sql, params) }; } catch (e) { return { ok: false, err: e.message }; }
}
async function svc(sql, params = []) {
  await db.exec(`SET ROLE service_role`);
  try { return await db.query(sql, params); } finally { await db.exec('RESET ROLE'); }
}
const quote = async (uid, plan, cycle, scope, promo = null) =>
  (await as(uid, `SELECT public.get_my_upgrade_quote($1,$2,$3,$4) AS j`, [plan, cycle, promo, scope])).rows[0].j;
let ocode = 500000;
async function order(uid, plan, cycle, scope, promo = null) {
  const r = await asTry(uid, `SELECT public.create_subscription_order($1,$2,$3,'new',$4,NULL,$5) AS j`,
    [plan, cycle, `k-${uid.slice(0, 8)}-${plan}-${cycle}-${scope}-${Math.random()}`, promo, scope]);
  return r.ok ? { ok: true, order: r.r.rows[0].j.order } : { ok: false, err: r.err };
}
async function pay(o, paid = o.amount_vnd) {
  ocode++;
  await db.query(`UPDATE public.payment_orders SET provider='payos', provider_order_code=$2, payment_link_id=$3 WHERE id=$1`, [o.id, ocode, `pl-${ocode}`]);
  const ev = await svc(`SELECT public.rpc_record_verified_payment_event('payos', $1, 'payos.webhook.payment_succeeded', $2, $3, $4, $5, now(), '{}'::jsonb) AS j`,
    [`evt-${ocode}`, ocode, `pl-${ocode}`, `tx-${ocode}`, paid]);
  const act = await svc(`SELECT public.rpc_retry_subscription_activation($1, 'payment_webhook', NULL) AS j`, [o.id]);
  return { ev: ev.rows[0].j, act: act.rows[0].j, code: ocode };
}
const eff = async (uid) => (await as(uid, `SELECT * FROM public.get_my_subscription()`)).rows[0];
async function reserve(uid, feature) {
  return (await svc(`SELECT * FROM public.rpc_reserve_ai_quota($1,$2,$3,1,'{}'::jsonb)`, [uid, feature, crypto.randomUUID()])).rows[0];
}
async function consumeOnce(uid, feature) {
  await db.query(`UPDATE public.ai_usage SET created_at = created_at - interval '11 minutes' WHERE created_at > now() - interval '11 minutes'`);
  const r = await reserve(uid, feature);
  if (r.allowed) {
    const row = (await db.query(`SELECT request_id FROM public.ai_usage WHERE id=$1`, [r.usage_id])).rows[0];
    await svc(`SELECT public.rpc_finalize_ai_usage($1,$2,'succeeded','{}'::jsonb)`, [uid, row.request_id]);
  }
  return r;
}
async function setSetting(key, val) {
  await db.query(`INSERT INTO public.system_settings (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [key, JSON.stringify(val)]);
}

// ---------- Reproduce production configuration (15/12/2026) ----------
await db.query(`UPDATE public.subscription_plans SET is_purchasable = false`);
await db.query(`UPDATE public.subscription_group_plans SET is_purchasable = true, quota_status = 'approved', purchasable_cycles = ARRAY['monthly','quarterly','yearly']`);
await setSetting('order_creation_enabled', false);
const gp = (await db.query(`SELECT plan_code, price_monthly_vnd m, price_quarterly_vnd q, price_yearly_vnd y, group_ai_daily_limit gd, group_ai_monthly_limit gm, member_ai_daily_limit md, member_ai_monthly_limit mm FROM public.subscription_group_plans ORDER BY plan_code`)).rows;
check('C0 seed = official prices and approved quota (BASIC 80/16 per-member 40/8, PLUS 300/50 per-member 180/25)',
  JSON.stringify(gp) === JSON.stringify([
    { plan_code: 'basic', m: 139000, q: 329000, y: 1199000, gd: 16, gm: 80, md: 8, mm: 40 },
    { plan_code: 'plus', m: 249000, q: 599000, y: 2199000, gd: 50, gm: 300, md: 25, mm: 180 }]), JSON.stringify(gp));

// ---------- Global switch off: nothing public ----------
const qOff = await quote(U.free1, 'basic', 'monthly', 'group');
check('S1 global switch OFF -> group checkout not allowed (only allowlist)', qOff.checkout_allowed === false, JSON.stringify(qOff).slice(0, 200));
const oOff = await order(U.free1, 'basic', 'monthly', 'group');
check('S2 global switch OFF -> order refused server-side', !oOff.ok, oOff.err);

// Phase A: allowlist the owner for group
await db.query(`INSERT INTO public.payment_test_allowlist (user_id, allowed_plan_codes, allowed_billing_cycles, allowed_scopes, max_amount_vnd, max_orders, valid_until, reason)
  VALUES ($1, ARRAY['basic','plus'], ARRAY['monthly','quarterly','yearly'], ARRAY['personal','group'], 2199000, 10, now() + interval '7 days', 'UAT kiem thu goi nhom chu du an')`, [U.owner]);
const qAl = await quote(U.owner, 'basic', 'monthly', 'group');
check('A1 allowlisted owner can check out BASIC group while public sales are off', qAl.checkout_allowed === true && qAl.final_amount_vnd === 139000, JSON.stringify(qAl).slice(0, 200));

// ---------- Phase B: global switch on ----------
await setSetting('order_creation_enabled', true);
const qPers = await quote(U.free2, 'basic', 'monthly', 'personal');
check('S3 global switch ON does NOT open personal plans (is_purchasable=false)', qPers.checkout_allowed === false, JSON.stringify(qPers).slice(0, 200));
const oPers = await order(U.free2, 'plus', 'monthly', 'personal');
check('S4 personal order still refused server-side', !oPers.ok, oPers.err);

// 6 plan x cycle purchases by FREE accounts
const expected = { basic: { monthly: 139000, quarterly: 329000, yearly: 1199000 }, plus: { monthly: 249000, quarterly: 599000, yearly: 2199000 } };
const months = { monthly: 1, quarterly: 3, yearly: 12 };
const buyers = [U.free1, U.free2, U.free3, U.free4, U.free5, U.free6];
let bi = 0;
for (const plan of ['basic', 'plus']) {
  for (const cycle of ['monthly', 'quarterly', 'yearly']) {
    const uid = buyers[bi++];
    const q = await quote(uid, plan, cycle, 'group');
    const o = await order(uid, plan, cycle, 'group');
    const p = o.ok ? await pay(o.order) : null;
    const sub = (await db.query(`SELECT started_at, expires_at, subscription_scope, group_id FROM public.user_subscriptions WHERE user_id=$1 AND status='active'`, [uid])).rows[0];
    const days = sub ? (new Date(sub.expires_at) - new Date(sub.started_at)) / 86400000 : 0;
    const e = await eff(uid);
    check(`P ${plan.toUpperCase()} group ${cycle}: price ${expected[plan][cycle]}, paid, activated, group created, ${months[cycle]} month(s), entitlement ${plan}`,
      q.checkout_allowed === true && q.final_amount_vnd === expected[plan][cycle] && o.ok && o.order.amount_vnd === expected[plan][cycle]
      && p.act.ok && p.act.group_created === true && sub?.subscription_scope === 'group' && sub?.group_id
      && days >= months[cycle] * 28 && days <= months[cycle] * 31 + 1 && e.effective_plan_code === plan,
      JSON.stringify({ q: q.final_amount_vnd, err: o.err, act: p?.act, days, eff: e?.effective_plan_code }).slice(0, 300));
  }
}

// Tampered client amount
const tamper = await asTry(U.m1, `SELECT public.create_subscription_order('plus','monthly','tamper-launch-1','new',NULL,NULL,'group', 1000) AS j`);
check('S5 client-side amount tampering rejected (QUOTE_CHANGED)', !tamper.ok && /QUOTE_CHANGED/.test(tamper.err), tamper.err);

// ---------- Upgrades with proration ----------
// BASIC personal (bought via allowlist) -> PLUS group
await db.query(`INSERT INTO public.payment_test_allowlist (user_id, allowed_plan_codes, allowed_billing_cycles, allowed_scopes, max_amount_vnd, max_orders, valid_until, reason)
  VALUES ($1, ARRAY['basic','plus'], ARRAY['monthly','quarterly','yearly'], ARRAY['personal'], 1899000, 5, now() + interval '7 days', 'Seed goi ca nhan de kiem thu nang cap'),
         ($2, ARRAY['basic','plus'], ARRAY['monthly','quarterly','yearly'], ARRAY['personal'], 1899000, 5, now() + interval '7 days', 'Seed goi ca nhan de kiem thu nang cap')`, [U.basicP, U.plusP]);
const bp = await order(U.basicP, 'basic', 'monthly', 'personal'); await pay(bp.order);
await db.query(`DELETE FROM public.payment_test_allowlist WHERE user_id = $1`, [U.basicP]);
const qBP = await quote(U.basicP, 'plus', 'monthly', 'group');
check('U1 BASIC personal -> PLUS group: upgrade quote with credit from paid amount', qBP.action_type === 'upgrade' && qBP.checkout_allowed === true && qBP.proration_credit_vnd > 90000 && qBP.final_amount_vnd === 249000 - qBP.proration_credit_vnd, JSON.stringify(qBP).slice(0, 300));
const oBP1 = await order(U.basicP, 'plus', 'monthly', 'group');
const oBP2 = await order(U.basicP, 'plus', 'quarterly', 'group');
check('U2 a second competing upgrade order cannot reuse the same credit', oBP1.ok && !oBP2.ok && /PENDING_CONFLICTING_ORDER/.test(oBP2.err), oBP2.err);
const pBP = await pay(oBP1.order);
const segs = (await db.query(`SELECT count(*)::int n FROM public.subscription_paid_segments WHERE user_id=$1 AND consumed_by_order_id IS NOT NULL`, [U.basicP])).rows[0]?.n;
check('U3 upgrade activates PLUS group, old paid segment consumed once', pBP.act.ok && (await eff(U.basicP)).effective_plan_code === 'plus' && segs === 1, JSON.stringify(pBP.act).slice(0, 200) + ' segs=' + segs);
// PLUS personal -> PLUS group
const pp = await order(U.plusP, 'plus', 'monthly', 'personal'); await pay(pp.order);
await db.query(`DELETE FROM public.payment_test_allowlist WHERE user_id = $1`, [U.plusP]);
const qPP = await quote(U.plusP, 'plus', 'monthly', 'group');
const oPP = await order(U.plusP, 'plus', 'monthly', 'group');
const pPP = oPP.ok ? await pay(oPP.order) : null;
check('U4 PLUS personal -> PLUS group: upgrade with credit, activated', qPP.action_type === 'upgrade' && qPP.proration_credit_vnd > 0 && pPP?.act.ok, JSON.stringify(qPP).slice(0, 200) + (oPP.err || ''));
// BASIC group (free1, monthly) -> PLUS group
const g1 = (await db.query(`SELECT group_id FROM public.user_subscriptions WHERE user_id=$1 AND status='active'`, [U.free1])).rows[0].group_id;
const qGU = await quote(U.free1, 'plus', 'monthly', 'group');
const oGU = await order(U.free1, 'plus', 'monthly', 'group'); const pGU = await pay(oGU.order);
check('U5 BASIC group -> PLUS group upgrade keeps the same group', qGU.action_type === 'upgrade' && pGU.act.ok && pGU.act.group_id === g1, JSON.stringify(pGU.act).slice(0, 200));
// PLUS group renewal (free4 PLUS monthly) quarterly
const g4 = (await db.query(`SELECT id, expires_at, group_id FROM public.user_subscriptions WHERE user_id=$1 AND status='active'`, [U.free4])).rows[0];
const qRen = await quote(U.free4, 'plus', 'quarterly', 'group');
const oRen = await order(U.free4, 'plus', 'quarterly', 'group'); const pRen = await pay(oRen.order);
const g4b = (await db.query(`SELECT id, expires_at, group_id FROM public.user_subscriptions WHERE user_id=$1 AND status='active'`, [U.free4])).rows[0];
check('U6 PLUS group renewal: 599000, extends same subscription and group', qRen.action_type === 'renewal' && qRen.final_amount_vnd === 599000 && pRen.act.ok && g4b.id === g4.id && g4b.group_id === g4.group_id && new Date(g4b.expires_at) > new Date(g4.expires_at), JSON.stringify(qRen).slice(0, 200));

// ---------- Promotions (best-of, no stacking) ----------
await db.query(`UPDATE public.promotions SET status='active', starts_at = now() - interval '1 day', ends_at = now() + interval '30 days' WHERE code IN ('WELCOME20','GROUP10')`);
const qPromo = await quote(U.m2, 'plus', 'monthly', 'group', 'WELCOME20');
check('R1 WELCOME20 on PLUS group: 249000 -> 199200', qPromo.final_amount_vnd === 199200 && (qPromo.promo_discount_vnd ?? qPromo.discount_vnd) === 49800, JSON.stringify(qPromo).slice(0, 300));
await db.query(`UPDATE public.promotions SET application_mode = 'auto', code = NULL WHERE code = 'GROUP10'`);
const qBoth = await quote(U.m2, 'plus', 'monthly', 'group', 'WELCOME20');
const qAutoOnly = await quote(U.m2, 'plus', 'monthly', 'group');
check('R1b WELCOME20 + automatic GROUP10 both valid -> best one only (199200, never 30%)', qBoth.final_amount_vnd === 199200 && qAutoOnly.final_amount_vnd === 224100, `${qBoth.final_amount_vnd} ${qAutoOnly.final_amount_vnd}`);
const oPromo = await order(U.m2, 'plus', 'monthly', 'group', 'WELCOME20');
const redBefore = (await db.query(`SELECT count(*) FILTER (WHERE status='confirmed')::int n FROM public.promotion_redemptions`)).rows[0].n;
check('R2 promotion not confirmed while order unpaid', oPromo.ok && oPromo.order.amount_vnd === 199200 && redBefore === 0, oPromo.err);
await asTry(U.m2, `SELECT public.cancel_my_payment_order($1, 'đổi ý') AS j`, [oPromo.order.id]);
await db.query(`UPDATE public.promotions SET status='draft' WHERE program_key IN ('welcome','group')`);

// ---------- Members + quota enforcement ----------
// free3 owns BASIC group yearly; invite m1 & m2 by email, accept in app
const inv1 = (await as(U.free3, `SELECT public.create_group_invitation('m1@test.vn') AS j`)).rows[0].j;
const inv2 = (await as(U.free3, `SELECT public.create_group_invitation('m2@test.vn') AS j`)).rows[0].j;
const a1 = (await as(U.m1, `SELECT public.accept_group_invitation($1) AS j`, [inv1.token])).rows[0].j;
const a2 = (await as(U.m2, `SELECT public.accept_group_invitation($1) AS j`, [inv2.token])).rows[0].j;
const fourth = await asTry(U.racer, `SELECT public.accept_group_invitation($1) AS j`, [inv1.token]);
check('M1 owner + 2 invited members (3/3), 4th refused', a1.ok && a2.ok && !fourth.ok && (await eff(U.m1)).effective_plan_code === 'basic', fourth.err);
// BASIC: member daily 8, group daily 16
let okM1 = 0; for (let i = 0; i < 9; i++) if ((await consumeOnce(U.m1, 'lesson_plan.create_period')).allowed) okM1++;
check('Q1 BASIC group member capped at 8/day', okM1 === 8, `ok=${okM1}`);
let okOwner = 0; for (let i = 0; i < 8; i++) if ((await consumeOnce(U.free3, 'lesson_plan.create_period')).allowed) okOwner++;
const m2b = await consumeOnce(U.m2, 'lesson_plan.create_period');
check('Q2 BASIC group shared 16/day: third member blocked after 8+8', okOwner === 8 && m2b.allowed === false, JSON.stringify(m2b));
// BASIC group monthly 80: backfill earlier days of the month, then the next request is refused
const vnDay = Number((await db.query(`SELECT extract(day FROM timezone('Asia/Ho_Chi_Minh', now()))::int d`)).rows[0].d);
if (vnDay > 1) {
  const g3 = (await db.query(`SELECT group_id FROM public.user_subscriptions WHERE user_id=$1 AND status='active'`, [U.free3])).rows[0].group_id;
  const cols = (await db.query(`SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='ai_usage' ORDER BY ordinal_position`)).rows.map((r) => r.column_name);
  const sel = cols.map((c) => c === 'id' ? 'gen_random_uuid()' : c === 'request_id' ? 'gen_random_uuid()' : c === 'usage_date' ? `(timezone('Asia/Ho_Chi_Minh', now())::date - 1)` : c === 'created_at' ? `now() - interval '1 day'` : c);
  const src = (await db.query(`SELECT id FROM public.ai_usage WHERE group_id=$1 AND usage_status='succeeded' LIMIT 1`, [g3])).rows[0].id;
  await db.query(`INSERT INTO public.ai_usage (${cols.join(',')}) SELECT ${sel.join(',')} FROM public.ai_usage, generate_series(1, 64) WHERE id = $1`, [src]);
  await db.query(`UPDATE public.ai_usage SET usage_date = usage_date - 1, created_at = created_at - interval '1 day' WHERE group_id = $1 AND usage_date = timezone('Asia/Ho_Chi_Minh', now())::date`, [g3]);
  const monthUsed = (await db.query(`SELECT sum(units_consumed)::int n FROM public.ai_usage WHERE group_id=$1 AND usage_status IN ('reserved','succeeded')`, [g3])).rows[0].n;
  const overMonth = await consumeOnce(U.m2, 'lesson_plan.create_period');
  check('Q3 BASIC group monthly cap 80 enforced (daily counters free, monthly full)', monthUsed === 80 && overMonth.allowed === false, `used=${monthUsed} ${JSON.stringify(overMonth)}`);
} else {
  check('Q3 BASIC group monthly cap 80 (skipped on day 1 of the month)', true);
}
// PLUS group (free5 quarterly): member daily 25, group daily 50
await db.query(`UPDATE public.subscription_group_members SET status='left', ended_at=now(), ended_reason='test' WHERE user_id IN ($1,$2) AND status='active'`, [U.m1, U.m2]);
await db.query(`UPDATE public.subscription_group_members SET ended_at = now() - interval '3 days', joined_at = joined_at - interval '40 days' WHERE user_id IN ($1,$2)`, [U.m1, U.m2]);
const i5a = (await as(U.free5, `SELECT public.create_group_invitation('m1@test.vn') AS j`)).rows[0].j;
const i5b = (await as(U.free5, `SELECT public.create_group_invitation('m2@test.vn') AS j`)).rows[0].j;
await as(U.m1, `SELECT public.accept_group_invitation($1) AS j`, [i5a.token]);
await as(U.m2, `SELECT public.accept_group_invitation($1) AS j`, [i5b.token]);
let okP = 0; for (let i = 0; i < 26; i++) if ((await consumeOnce(U.m1, 'lecture.generate')).allowed) okP++;
check('Q4 PLUS group member unlocks PLUS tool and is capped at 25/day', okP === 25 && (await eff(U.m1)).effective_plan_code === 'plus', `ok=${okP}`);
let okPO = 0; for (let i = 0; i < 25; i++) if ((await consumeOnce(U.free5, 'lecture.generate')).allowed) okPO++;
const p3 = await consumeOnce(U.m2, 'lecture.generate');
check('Q5 PLUS group shared 50/day across members', okPO === 25 && p3.allowed === false, JSON.stringify(p3));
const usageNotReset = (await db.query(`SELECT count(*)::int n FROM public.ai_usage WHERE user_id=$1`, [U.m1])).rows[0].n;
check('Q6 personal usage history kept across group switch (no reset)', usageNotReset >= 8 + 25);

// ---------- Admin switch-off blocks new orders only ----------
await db.query(`UPDATE public.subscription_group_plans SET is_purchasable = false WHERE plan_code = 'plus'`);
const qClosed = await quote(U.racer, 'plus', 'monthly', 'group');
const plusStillActive = (await eff(U.free4)).effective_plan_code;
check('S6 PLUS group switched off: no new PLUS group orders, existing PLUS groups keep benefits', qClosed.checkout_allowed === false && plusStillActive === 'plus', JSON.stringify(qClosed).slice(0, 200));
const qBasicOpen = await quote(U.racer, 'basic', 'monthly', 'group');
check('S7 BASIC group still sellable independently', qBasicOpen.checkout_allowed === true);

// Migration 20 is deliberately applied after orders and paid segments exist.
await db.exec(`
  UPDATE public.subscription_plans SET is_purchasable = true WHERE code IN ('basic', 'plus');
  UPDATE public.subscription_group_plans SET is_purchasable = true WHERE plan_code = 'plus';
  GRANT EXECUTE ON FUNCTION public.rpc_record_verified_payment_event(
    text, text, text, bigint, text, text, integer, timestamptz, jsonb
  ) TO anon, authenticated;
`);
const pendingKey = 'price-change-pending-order';
const legacy = (await as(U.racer,
  `SELECT public.create_subscription_order('plus', 'yearly', $1, 'new', NULL, NULL, 'group', 2199000) AS j`,
  [pendingKey])).rows[0].j.order;
const catalogue = async () => (await db.query(`
  SELECT 'personal' AS scope, code, price_monthly_vnd m, price_quarterly_vnd q, price_yearly_vnd y
  FROM public.subscription_plans
  UNION ALL SELECT 'group', plan_code, price_monthly_vnd, price_quarterly_vnd, price_yearly_vnd
  FROM public.subscription_group_plans ORDER BY 1, 2
`)).rows;
const commercialState = async () => (await db.query(`
  SELECT jsonb_build_object(
    'orders', (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.payment_orders t),
    'subscriptions', (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.user_subscriptions t),
    'segments', (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.subscription_paid_segments t),
    'groups', (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.subscription_groups t),
    'members', (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.subscription_group_members t),
    'promotions', (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.promotions t)
  ) AS state
`)).rows[0].state;
const backupPrices = await catalogue();
const commercialBefore = JSON.stringify(await commercialState());
await db.exec(readFileSync(new URL('../../supabase/migrations/proposed/20261216_20_v2_subscription_list_price_policy.sql', import.meta.url), 'utf8'));
const expectedPrices = {
  group: { basic: [139000, 329000, 1099000], plus: [249000, 599000, 1999000] },
  personal: { basic: [99000, 199000, 699000], free: [0, 0, 0], plus: [199000, 399000, 1399000] },
};
const migrated = await catalogue();
check('M20 catalogue publishes all five official price rows', migrated.length === 5 && migrated.every(
  ({ scope, code, m, q, y }) => JSON.stringify([m, q, y]) === JSON.stringify(expectedPrices[scope][code]),
));
check('M20 orders, subscriptions, paid segments, groups, members and promotions unchanged',
  JSON.stringify(await commercialState()) === commercialBefore);
const audit = (await db.query(`
  SELECT count(*)::int AS n FROM public.admin_activity_logs
  WHERE reason LIKE 'Migration 20:%' AND before_state IS NOT NULL AND after_state IS NOT NULL
`)).rows[0].n;
check('M20 records all four changed prices in existing audit log', audit === 4);

// Restore the backed-up prices in an isolated transaction. The legacy prices
// predate the new constraints, so the recovery exercise includes reverting them.
await db.exec(`
  BEGIN;
  ALTER TABLE public.subscription_plans DROP CONSTRAINT chk_v2_personal_list_prices;
  ALTER TABLE public.subscription_group_plans DROP CONSTRAINT chk_v2_group_list_prices;
  DROP TRIGGER trg_v2_personal_price_order ON public.subscription_plans;
  DROP TRIGGER trg_v2_group_price_order ON public.subscription_group_plans;
`);
for (const { scope, code, m, q, y } of backupPrices) {
  const table = scope === 'group' ? 'subscription_group_plans' : 'subscription_plans';
  const column = scope === 'group' ? 'plan_code' : 'code';
  await db.query(`UPDATE public.${table} SET price_monthly_vnd=$1, price_quarterly_vnd=$2, price_yearly_vnd=$3 WHERE ${column}=$4`, [m, q, y, code]);
}
check('M20 catalogue can be restored from its backup in isolation', JSON.stringify(await catalogue()) === JSON.stringify(backupPrices));
await db.exec('ROLLBACK');
check('M20 recovery exercise leaves the new catalogue active', JSON.stringify(await catalogue()) === JSON.stringify(migrated));

const item = (await as(U.racer,
  `SELECT public.create_subscription_order('plus', 'yearly', $1, 'new', NULL, NULL, 'group', 1999000) AS j`,
  [pendingKey])).rows[0].j;
check('M20 a pending payOS order can resume at the old snapshotted price',
  item.idempotent_replay && item.order.id === legacy.id && item.order.amount_vnd === 2199000);
const legacyActivation = await pay(item.order);
check('M20 payOS reconciliation still activates at the old order amount', legacyActivation.act.ok);

const credit = await quote(U.free3, 'plus', 'monthly', 'group');
const blocked = await order(U.free3, 'plus', 'monthly', 'group');
check('M20 legacy annual paid segment supplies credit and blocks a nonpositive payment',
  credit.proration_credit_vnd > 1099000 && credit.raw_net_vnd < 0 && credit.final_amount_vnd === 0
  && !blocked.ok && /CREDIT_EXCEEDS_TARGET/.test(blocked.err));
check('M20 refusing the upgrade preserves the old entitlement', (await eff(U.free3)).effective_plan_code === 'basic');

for (const [scope, plans] of Object.entries(expectedPrices)) {
  for (const plan of ['basic', 'plus']) {
    for (const [i, cycle] of ['monthly', 'quarterly', 'yearly'].entries()) {
      const id = crypto.randomUUID();
      await db.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2)`, [id, `${id}@test.vn`]);
      const price = plans[plan][i];
      const q = await quote(id, plan, cycle, scope);
      const purchase = await order(id, plan, cycle, scope);
      const paid = purchase.ok && await pay(purchase.order);
      const renewal = await order(id, plan, cycle, scope);
      check(`M20 ${scope} ${plan} ${cycle}: quotes, new orders and renewals use ${price}`,
        q.base_price_vnd === price && q.final_amount_vnd === price && purchase.order?.amount_vnd === price
        && paid?.act.ok && renewal.order?.transaction_type === 'renewal' && renewal.order?.amount_vnd === price);
      await db.query(
        `UPDATE public.user_subscriptions SET status = 'expired', started_at = now() - interval '1 year',
          expires_at = now() - interval '1 day', grace_until = NULL WHERE user_id = $1 AND status = 'active'`, [id],
      );
      const returningQuote = await quote(id, plan, cycle, scope);
      check(`M20 ${scope} ${plan} ${cycle}: returning customer uses ${price}`,
        returningQuote.action_type === 'new' && returningQuote.base_price_vnd === price && returningQuote.final_amount_vnd === price);
    }
  }
}

for (const [label, sql, code] of [
  ['yearly must beat four quarters', "UPDATE public.subscription_plans SET price_yearly_vnd=796000 WHERE code='basic'", 'chk_v2_personal_list_prices'],
  ['quarterly must beat three months', "UPDATE public.subscription_group_plans SET price_quarterly_vnd=417000 WHERE plan_code='basic'", 'chk_v2_group_list_prices'],
  ['paid personal cannot have NULL price', "UPDATE public.subscription_plans SET price_quarterly_vnd=NULL WHERE code='plus'", 'chk_v2_personal_list_prices'],
  ['group must cost more than personal', "UPDATE public.subscription_group_plans SET price_yearly_vnd=699000 WHERE plan_code='basic'", 'INVALID_PRICE_ORDER'],
  ['PLUS must cost more than BASIC', "UPDATE public.subscription_plans SET price_monthly_vnd=99000,price_quarterly_vnd=199000,price_yearly_vnd=699000 WHERE code='plus'", 'INVALID_PRICE_ORDER'],
]) {
  let error;
  try { await db.exec(sql); } catch (e) { error = e; }
  check(`M20 validation: ${label}`, error?.message.includes(code));
}
const paymentRpcGrants = (await db.query(`
  SELECT has_function_privilege('anon', sig, 'EXECUTE') AS anon,
         has_function_privilege('authenticated', sig, 'EXECUTE') AS authenticated,
         has_function_privilege('service_role', sig, 'EXECUTE') AS service
  FROM (VALUES ('public.rpc_record_verified_payment_event(text,text,text,bigint,text,text,integer,timestamptz,jsonb)')) AS s(sig)
`)).rows[0];
check('M20 only the service role can reconcile a verified payment', !paymentRpcGrants.anon && !paymentRpcGrants.authenticated && paymentRpcGrants.service);

console.log(results.join('\n'));
console.log(`\nTOTAL: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
