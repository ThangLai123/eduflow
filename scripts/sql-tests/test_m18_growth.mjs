// Integration tests for Migration 18 (promotions best-of, referral, rewards, feedback rewards,
// affiliate commissions, trial limits, analytics) on PGlite (PostgreSQL 17, single connection).
// Usage: node test_m18_growth.mjs <migrationsDir> <extra sql files in order...>
import { buildDb } from './harness.mjs';

process.on('uncaughtException', (e) => { console.error('UNCAUGHT', e.message, e.where || ''); process.exit(2); });
const db = await buildDb(process.argv[2], process.argv.slice(3));
// Supabase mặc định cấp quyền bảng cho authenticated (RLS quyết định truy cập) – mô phỏng cho bảng teacher_feedback
await db.exec('GRANT SELECT, INSERT, UPDATE ON public.teacher_feedback TO authenticated');
let pass = 0;
let fail = 0;
const out = [];
const check = (name, cond, detail = '') => {
  if (cond) { pass++; out.push(`PASS  ${name}`); } else { fail++; out.push(`FAIL  ${name} ${detail}`); }
};

const U = {
  admin: 'a0000000-0000-4000-8000-000000000001',
  referrer: 'a0000000-0000-4000-8000-000000000002',
  newbie: 'a0000000-0000-4000-8000-000000000003',
  newbie2: 'a0000000-0000-4000-8000-000000000004',
  affiliate: 'a0000000-0000-4000-8000-000000000005',
  basicUser: 'a0000000-0000-4000-8000-000000000006',
  oldCustomer: 'a0000000-0000-4000-8000-000000000007',
  freeReferrer: 'a0000000-0000-4000-8000-000000000008',
  newbie3: 'a0000000-0000-4000-8000-000000000009',
  plusUser: 'a0000000-0000-4000-8000-00000000000a',
  trialUser: 'a0000000-0000-4000-8000-00000000000b',
  stranger: 'a0000000-0000-4000-8000-00000000000c',
};
for (const [k, id] of Object.entries(U)) {
  await db.query(`INSERT INTO auth.users (id, email, email_confirmed_at, created_at) VALUES ($1, $2, now(), now())`, [id, `${k}@t.vn`]);
  await db.query(`INSERT INTO public.profiles (id, full_name) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name`, [id, `GV ${k}`]);
}
await db.query(`INSERT INTO public.admin_users (user_id, email) VALUES ($1, 'admin@t.vn')`, [U.admin]);
for (const id of Object.values(U)) {
  await db.query(`INSERT INTO public.payment_test_allowlist (user_id, allowed_plan_codes, allowed_billing_cycles, allowed_scopes, max_amount_vnd, max_orders, valid_until, reason)
    VALUES ($1, ARRAY['basic','plus'], ARRAY['monthly','quarterly','yearly'], ARRAY['personal','group'], 2199000, 10, now() + interval '30 days', 'UAT test')`, [id]);
}

async function as(uid, sql, params = []) {
  await db.exec(`SET request.jwt.claim.sub = '${uid}'`);
  await db.exec('SET ROLE authenticated');
  try { return await db.query(sql, params); } finally { await db.exec('RESET ROLE'); await db.exec(`SET request.jwt.claim.sub = ''`); }
}
async function asTry(uid, sql, params = []) { try { return { ok: true, r: await as(uid, sql, params) }; } catch (e) { return { ok: false, err: e.message }; } }
async function svc(sql, params = []) { await db.exec('SET ROLE service_role'); try { return await db.query(sql, params); } finally { await db.exec('RESET ROLE'); } }
const one = async (uid, sql, params = []) => (await as(uid, sql, params)).rows[0].j;
let code = 700000;
async function order(uid, plan, cycle, scope, promo = null) {
  const r = await as(uid, `SELECT public.create_subscription_order($1,$2,$3,'new',$4,NULL,$5) AS j`, [plan, cycle, `k-${Math.random()}`, promo, scope]);
  return r.rows[0].j.order;
}
async function pay(o, delta = 0) {
  code++;
  await db.query(`UPDATE public.payment_orders SET provider='payos', provider_order_code=$2, payment_link_id=$3 WHERE id=$1`, [o.id, code, `pl-${code}`]);
  await svc(`SELECT public.rpc_record_verified_payment_event('payos',$1,'x',$2,$3,$4,$5,now(),'{}'::jsonb)`, [`ev-${code}`, code, `pl-${code}`, `tx-${code}`, o.amount_vnd + delta]);
  const act = await svc(`SELECT public.rpc_retry_subscription_activation($1,'payment_webhook',NULL) AS j`, [o.id]);
  return { act: act.rows[0].j, code };
}
const quote = (uid, plan, cycle, scope, promo = null) => one(uid, `SELECT public.get_my_upgrade_quote($1,$2,$3,$4) AS j`, [plan, cycle, promo, scope]);
const setPromo = (codeOrKey, fields) => db.query(`UPDATE public.promotions SET ${Object.keys(fields).map((k, i) => `${k} = $${i + 2}`).join(', ')} WHERE upper(coalesce(code,'')) = $1 OR program_key = $1`, [codeOrKey, ...Object.values(fields)]);
const growth = (settings) => as(U.admin, `SELECT public.admin_update_growth_settings($1::jsonb, 'test settings')`, [JSON.stringify(settings)]);

// ---------------- Defaults ----------------
const seeds = (await db.query(`SELECT code, program_key, status, discount_value FROM public.promotions WHERE program_key IS NOT NULL ORDER BY program_key`)).rows;
check('D1 six program promotions seeded as draft', seeds.length === 6 && seeds.every((s) => s.status === 'draft'), JSON.stringify(seeds));
const gs = (await db.query(`SELECT public.fn_v2_growth_settings() AS j`)).rows[0].j;
check('D2 referral/feedback/affiliate disabled by default', !gs.referral.enabled && !gs.feedback_reward.enabled && !gs.affiliate.enabled);
const q0 = await quote(U.newbie, 'plus', 'monthly', 'group', 'WELCOME20');
check('D3 draft code not usable', q0.promo_applied === false && q0.promo_error_code === 'PROMO_NOT_ACTIVE', JSON.stringify(q0).slice(0, 200));

// ---------------- Best-of, no stacking ----------------
for (const c of ['WELCOME20', 'GROUP10', 'UPGRADE10', 'RENEW10', 'COMEBACK15']) await setPromo(c, { status: 'active' });
await setPromo('referral', { status: 'active' });
await db.query(`INSERT INTO public.promotions (name, application_mode, applicable_plan_codes, applicable_billing_cycles, applicable_scopes, discount_type, discount_value, target_audience, starts_at, ends_at, max_per_user, status, program_key)
  VALUES ('Mùa khai giảng 5%', 'auto', ARRAY['basic','plus'], ARRAY['monthly','quarterly','yearly'], ARRAY['personal','group'], 'percentage', 5, 'all_eligible', now() - interval '1 day', now() + interval '30 days', 3, 'active', 'seasonal')`);
let q = await quote(U.newbie, 'plus', 'monthly', 'group', 'WELCOME20');
check('P1 WELCOME20 (20%) beats auto 5%: 249.000 -> 199.200 (no stacking)', q.promo_applied && q.promotion_code === 'WELCOME20' && q.promo_discount_vnd === 49800 && q.final_amount_vnd === 199200, JSON.stringify([q.promotion_code, q.promo_discount_vnd, q.final_amount_vnd]));
check('P2 candidates recorded for audit', Array.isArray(q.promotion_candidates) && q.promotion_candidates.length >= 2);
q = await quote(U.newbie, 'plus', 'monthly', 'group', 'GROUP10');
check('P3 GROUP10 (10%) beats auto 5%', q.promotion_code === 'GROUP10' && q.promo_discount_vnd === 24900);
q = await quote(U.newbie, 'plus', 'monthly', 'personal', 'GROUP10');
check('P4 GROUP10 rejected on personal, auto 5% still applies', q.promo_error_code === 'PROMO_SCOPE_MISMATCH' && q.promo_discount_vnd === 9950, JSON.stringify([q.promo_error_code, q.promo_discount_vnd]));
const badOrder = await asTry(U.newbie, `SELECT public.create_subscription_order('plus','monthly','k-bad-order-1','new','GROUP10',NULL,'personal')`);
check('P5 order with invalid entered code is refused (not silently ignored)', !badOrder.ok && /PROMO_SCOPE_MISMATCH/.test(badOrder.err), badOrder.err);
await db.query(`INSERT INTO public.promotions (name, code, application_mode, applicable_plan_codes, applicable_billing_cycles, applicable_scopes, discount_type, discount_value, target_audience, starts_at, ends_at, max_per_user, status, program_key)
  VALUES ('Mã 3%', 'TINY3', 'code', ARRAY['basic','plus'], ARRAY['monthly','quarterly','yearly'], ARRAY['personal','group'], 'percentage', 3, 'all_eligible', now() - interval '1 day', now() + interval '30 days', 1, 'active', 'custom')`);
q = await quote(U.newbie, 'plus', 'monthly', 'personal', 'TINY3');
check('P6 weaker entered code -> better auto applied + note', q.promo_discount_vnd === 9950 && q.promo_note === 'BETTER_PROMO_APPLIED', JSON.stringify([q.promo_discount_vnd, q.promo_note]));

// Last-use race & budget
await setPromo('GROUP10', { max_total_redemptions: 1 });
const og = await order(U.newbie2, 'basic', 'monthly', 'group', 'GROUP10');
const qOther = await quote(U.newbie3, 'basic', 'monthly', 'group', 'GROUP10');
check('P7 last remaining use reserved by first order; second user cannot use it', og.discount_amount_vnd === 13900 && qOther.promo_error_code === 'PROMO_LIMIT_REACHED', JSON.stringify([og.discount_amount_vnd, qOther.promo_error_code]));
await as(U.newbie2, `SELECT public.cancel_my_payment_order($1)`, [og.id]).catch(() => db.query(`UPDATE public.payment_orders SET status='cancelled' WHERE id=$1`, [og.id]));
const qAfterCancel = await quote(U.newbie3, 'basic', 'monthly', 'group', 'GROUP10');
check('P8 cancelled order releases reservation', qAfterCancel.promotion_code === 'GROUP10', JSON.stringify([qAfterCancel.promo_error_code]));
await setPromo('GROUP10', { max_total_redemptions: null, budget_vnd: 10000 });
const qBudget = await quote(U.newbie3, 'basic', 'monthly', 'group', 'GROUP10');
check('P9 budget exhausted blocks promo', qBudget.promo_error_code === 'PROMO_BUDGET_EXHAUSTED');
await setPromo('GROUP10', { budget_vnd: null });

// WELCOME20 single use, redemption confirmed once
const ow = await order(U.newbie3, 'plus', 'monthly', 'personal', 'WELCOME20');
const pw = await pay(ow);
await svc(`SELECT public.rpc_retry_subscription_activation($1,'payment_webhook',NULL)`, [ow.id]);
const red = (await db.query(`SELECT status, count(*) OVER () n FROM public.promotion_redemptions WHERE payment_order_id=$1`, [ow.id])).rows;
check('P10 paid WELCOME20 order -> redemption confirmed exactly once', pw.act.ok && red.length === 1 && red[0].status === 'confirmed');
const qW2 = await quote(U.newbie3, 'plus', 'quarterly', 'personal', 'WELCOME20');
check('P11 WELCOME20 not reusable after first purchase', qW2.promo_applied === false || qW2.promotion_code !== 'WELCOME20');

// UPGRADE10 with proration, RENEW10 window, COMEBACK15
await pay(await order(U.basicUser, 'basic', 'monthly', 'personal'));
const qU = await quote(U.basicUser, 'plus', 'monthly', 'personal', 'UPGRADE10');
check('P12 UPGRADE10: 10% on PLUS price then BASIC credit deducted', qU.action_type === 'upgrade' && qU.promotion_code === 'UPGRADE10' && qU.promo_discount_vnd === 19900 && qU.final_amount_vnd === 199000 - 19900 - qU.proration_credit_vnd, JSON.stringify([qU.promo_discount_vnd, qU.proration_credit_vnd, qU.final_amount_vnd]));
const qR1 = await quote(U.basicUser, 'basic', 'monthly', 'personal', 'RENEW10');
check('P13 RENEW10 too early (30 days left)', qR1.promo_error_code === 'PROMO_RENEWAL_TOO_EARLY');
await db.query(`UPDATE public.user_subscriptions SET expires_at = now() + interval '5 days', started_at = now() - interval '25 days' WHERE user_id=$1 AND status='active'`, [U.basicUser]);
const qR2 = await quote(U.basicUser, 'basic', 'monthly', 'personal', 'RENEW10');
check('P14 RENEW10 within last 7 days', qR2.action_type === 'renewal' && qR2.promotion_code === 'RENEW10' && qR2.promo_discount_vnd === 9900);
await pay(await order(U.oldCustomer, 'basic', 'monthly', 'personal'));
await db.query(`UPDATE public.user_subscriptions SET started_at = now() - interval '50 days', expires_at = now() - interval '10 days' WHERE user_id=$1`, [U.oldCustomer]);
const qC1 = await quote(U.oldCustomer, 'basic', 'monthly', 'personal', 'COMEBACK15');
check('P15 COMEBACK15 refused 10 days after expiry', qC1.promo_error_code === 'PROMO_RETURNING_ONLY');
await db.query(`UPDATE public.user_subscriptions SET started_at = now() - interval '80 days', expires_at = now() - interval '40 days' WHERE user_id=$1`, [U.oldCustomer]);
const qC2 = await quote(U.oldCustomer, 'basic', 'monthly', 'personal', 'COMEBACK15');
check('P16 COMEBACK15 allowed after 40 days', qC2.promotion_code === 'COMEBACK15' && qC2.promo_discount_vnd === 14850);

// ---------------- Referral ----------------
const refCode = (await one(U.referrer, `SELECT public.get_my_referral_center() AS j`)).code;
check('R1 referral code generated, format EDU-XXXXXX', /^EDU-[A-Z0-9]{6}$/.test(refCode));
const disabled = await one(U.newbie, `SELECT public.claim_referral_code($1) AS j`, [refCode]);
check('R2 claim refused while program disabled', disabled.ok === false && disabled.code === 'PROGRAM_DISABLED');
await growth({ referral: { enabled: true } });
check('R3 self referral refused', (await one(U.referrer, `SELECT public.claim_referral_code($1) AS j`, [refCode])).code === 'SELF_REFERRAL');
check('R4 invalid code refused', (await one(U.newbie, `SELECT public.claim_referral_code('EDU-ZZZZZZ') AS j`)).code === 'REFERRAL_CODE_INVALID');
check('R5 existing customer cannot be attributed', (await one(U.newbie3, `SELECT public.claim_referral_code($1) AS j`, [refCode])).code === 'ALREADY_CUSTOMER');
const okClaim = await one(U.newbie, `SELECT public.claim_referral_code($1) AS j`, [refCode]);
check('R6 new user attributed to referrer', okClaim.ok === true && okClaim.source === 'referral');
check('R7 second attribution refused (one source)', (await one(U.newbie, `SELECT public.claim_referral_code($1) AS j`, [refCode])).code === 'ALREADY_ATTRIBUTED');
const newbieCode = (await one(U.newbie, `SELECT public.get_my_referral_center() AS j`)).code;
check('R8 referral loop refused', (await one(U.referrer, `SELECT public.claim_referral_code($1) AS j`, [newbieCode])).code === 'REFERRAL_LOOP');
// referrer has active personal BASIC
await pay(await order(U.referrer, 'basic', 'monthly', 'personal'));
const refExpBefore = (await db.query(`SELECT expires_at FROM public.user_subscriptions WHERE user_id=$1 AND status='active'`, [U.referrer])).rows[0].expires_at;
const qRef = await quote(U.newbie, 'basic', 'monthly', 'personal');
check('R9 referred user gets 10% automatically (no code)', qRef.promo_applied && qRef.promo_discount_vnd === 9900, JSON.stringify([qRef.promotion_name, qRef.promo_discount_vnd]));
const qRefW = await quote(U.newbie, 'basic', 'monthly', 'personal', 'WELCOME20');
check('R10 WELCOME20 (20%) wins over referral 10% – not 30%', qRefW.promotion_code === 'WELCOME20' && qRefW.promo_discount_vnd === 19800);
const nb = await order(U.newbie, 'basic', 'monthly', 'personal', 'WELCOME20');
check('R11 order snapshots referral attribution', nb.attribution_source === 'referral' && nb.attribution_id);
const nbPay = await pay(nb);
await svc(`SELECT public.rpc_retry_subscription_activation($1,'payment_webhook',NULL)`, [nb.id]);
const rewards = (await db.query(`SELECT status, days, grant_method FROM public.reward_ledger WHERE user_id=$1 AND reward_type='referral_days'`, [U.referrer])).rows;
const refExpAfter = (await db.query(`SELECT expires_at FROM public.user_subscriptions WHERE user_id=$1 AND status='active'`, [U.referrer])).rows[0].expires_at;
check('R12 one 7-day reward granted to referrer, applied to personal BASIC (even after duplicate webhook)', nbPay.act.ok && rewards.length === 1 && rewards[0].status === 'granted' && (new Date(refExpAfter) - new Date(refExpBefore)) === 7 * 86400000, JSON.stringify(rewards));
const segCredit = (await db.query(`SELECT max(segment_ends_at) e FROM public.subscription_paid_segments WHERE user_id=$1`, [U.referrer])).rows[0].e;
check('R13 bonus days do not create proration value (segment end unchanged)', new Date(segCredit) < new Date(refExpAfter));
// free referrer: pending until personal paid sub
const freeCode = (await one(U.freeReferrer, `SELECT public.get_my_referral_center() AS j`)).code;
await one(U.newbie2, `SELECT public.claim_referral_code($1) AS j`, [freeCode]);
await pay(await order(U.newbie2, 'plus', 'monthly', 'personal'));
const fr1 = (await db.query(`SELECT status FROM public.reward_ledger WHERE user_id=$1`, [U.freeReferrer])).rows;
check('R14 FREE referrer: reward stays pending (no automatic PLUS)', fr1.length === 1 && fr1[0].status === 'pending');
await pay(await order(U.freeReferrer, 'basic', 'monthly', 'personal'));
const fr2 = (await db.query(`SELECT status, grant_method FROM public.reward_ledger WHERE user_id=$1`, [U.freeReferrer])).rows;
check('R15 pending reward auto-applied when referrer activates a personal plan', fr2[0].status === 'granted' && fr2[0].grant_method === 'extend_subscription');
// refund of referred order
await db.query(`UPDATE public.payment_orders SET refund_status='refunded' WHERE id=$1`, [nb.id]);
const attr = (await db.query(`SELECT status, void_reason FROM public.referral_attributions WHERE referred_user_id=$1`, [U.newbie])).rows[0];
const ev = (await db.query(`SELECT count(*)::int n FROM public.growth_events WHERE event_type='referral_reward_granted_order_refunded'`)).rows[0].n;
check('R16 refund voids attribution and flags granted reward for admin', attr.status === 'void' && ev === 1);

// ---------------- Feedback rewards ----------------
const fb = (await as(U.stranger, `INSERT INTO public.teacher_feedback (teacher_id, category, title, content) VALUES ($1, 'feature_request', 'Đề xuất hữu ích', 'Nội dung góp ý rất hữu ích cho EduFlow') RETURNING id`, [U.stranger])).rows[0].id;
const fbDisabled = await asTry(U.admin, `SELECT public.admin_grant_feedback_reward($1, 'Góp ý hữu ích')`, [fb]);
check('F1 feedback reward refused while program disabled', !fbDisabled.ok && /PROGRAM_DISABLED/.test(fbDisabled.err));
await growth({ feedback_reward: { enabled: true } });
const notAdmin = await asTry(U.stranger, `SELECT public.admin_grant_feedback_reward($1, 'tự thưởng')`, [fb]);
check('F2 non-admin cannot grant reward', !notAdmin.ok && /ADMIN_REQUIRED/.test(notAdmin.err));
const g1 = await one(U.admin, `SELECT public.admin_grant_feedback_reward($1, 'Góp ý hữu ích') AS j`, [fb]);
const g2 = await one(U.admin, `SELECT public.admin_grant_feedback_reward($1, 'Góp ý hữu ích') AS j`, [fb]);
const fbRewards = (await db.query(`SELECT count(*)::int n FROM public.reward_ledger WHERE source_type='teacher_feedback' AND source_id=$1`, [fb])).rows[0].n;
check('F3 double approval grants once', g1.ok && g2.already_rewarded === true && fbRewards === 1);
const fb2 = (await as(U.stranger, `INSERT INTO public.teacher_feedback (teacher_id, category, title, content) VALUES ($1, 'ui', 'Góp ý thứ hai', 'Nội dung góp ý thứ hai cho EduFlow') RETURNING id`, [U.stranger])).rows[0].id;
const cd = await asTry(U.admin, `SELECT public.admin_grant_feedback_reward($1, 'Góp ý hữu ích')`, [fb2]);
check('F4 cooldown between feedback rewards', !cd.ok && /REWARD_COOLDOWN/.test(cd.err));
const myRewards = await one(U.stranger, `SELECT public.get_my_rewards() AS j`);
const claim = await one(U.stranger, `SELECT public.claim_my_reward($1) AS j`, [myRewards[0].id]);
const sEnt = (await as(U.stranger, `SELECT * FROM public.get_my_subscription()`)).rows[0];
check('F5 FREE user claims 3 days PLUS (personal override), effective PLUS', claim.method === 'plus_override' && sEnt.effective_plan_code === 'plus', JSON.stringify(claim));
const claimAgain = await one(U.stranger, `SELECT public.claim_my_reward($1) AS j`, [myRewards[0].id]);
check('F6 claiming twice does not grant twice', claimAgain.status === 'granted' && (await db.query(`SELECT count(*)::int n FROM public.subscription_entitlement_overrides WHERE user_id=$1`, [U.stranger])).rows[0].n === 1);
await pay(await order(U.plusUser, 'plus', 'monthly', 'personal'));
const fb3 = (await as(U.plusUser, `INSERT INTO public.teacher_feedback (teacher_id, category, title, content) VALUES ($1, 'bug', 'Báo lỗi hữu ích', 'Nội dung báo lỗi chi tiết cho EduFlow') RETURNING id`, [U.plusUser])).rows[0].id;
const pExpBefore = (await db.query(`SELECT expires_at FROM public.user_subscriptions WHERE user_id=$1 AND status='active'`, [U.plusUser])).rows[0].expires_at;
const g3 = await one(U.admin, `SELECT public.admin_grant_feedback_reward($1, 'Báo lỗi hữu ích') AS j`, [fb3]);
await one(U.plusUser, `SELECT public.claim_my_reward($1) AS j`, [g3.reward_id]);
const pExpAfter = (await db.query(`SELECT expires_at FROM public.user_subscriptions WHERE user_id=$1 AND status='active'`, [U.plusUser])).rows[0].expires_at;
check('F7 PLUS paid user: +3 days on own subscription, paid term preserved', new Date(pExpAfter) - new Date(pExpBefore) === 3 * 86400000);

// ---------------- Affiliate ----------------
const apDisabled = await asTry(U.affiliate, `SELECT public.apply_affiliate('Nguyễn Văn A', 'VCB 0123', 'Tôi có nhiều đồng nghiệp')`);
check('A1 affiliate application refused while disabled', !apDisabled.ok && /PROGRAM_DISABLED/.test(apDisabled.err));
await growth({ affiliate: { enabled: true } });
await as(U.affiliate, `SELECT public.apply_affiliate('Nguyễn Văn A', 'VCB 0123', 'Tôi có nhiều đồng nghiệp')`);
const selfApprove = await asTry(U.affiliate, `SELECT public.admin_set_affiliate_status($1,'approved',3000,'x','tự duyệt')`, [U.affiliate]);
check('A2 affiliate cannot approve self / change rate', !selfApprove.ok && /ADMIN_REQUIRED/.test(selfApprove.err));
await as(U.admin, `SELECT public.admin_set_affiliate_status($1,'approved',500,'ok','Duyệt cộng tác viên')`, [U.affiliate]);
const affCode = (await one(U.affiliate, `SELECT public.get_my_referral_center() AS j`)).code;
const affClaim = await one(U.trialUser, `SELECT public.claim_referral_code($1) AS j`, [affCode]);
check('A3 attribution through approved affiliate code is affiliate-sourced', affClaim.source === 'affiliate');
const ao = await order(U.trialUser, 'plus', 'monthly', 'group', 'WELCOME20');
await as(U.admin, `SELECT public.admin_set_affiliate_status($1,'approved',1000,'đổi tỷ lệ','Đổi tỷ lệ cho đơn mới')`, [U.affiliate]);
await pay(ao);
await svc(`SELECT public.rpc_retry_subscription_activation($1,'payment_webhook',NULL)`, [ao.id]);
const com = (await db.query(`SELECT * FROM public.affiliate_commissions WHERE order_id=$1`, [ao.id])).rows;
check('A4 commission 5% of actually paid amount (199.200 -> 9.960), rate snapshot kept, once', com.length === 1 && com[0].base_amount_vnd === 199200 && com[0].commission_vnd === 9960 && com[0].rate_bps === 500, JSON.stringify(com[0]));
const noReward = (await db.query(`SELECT count(*)::int n FROM public.reward_ledger WHERE user_id=$1`, [U.affiliate])).rows[0].n;
check('A5 affiliate order gives commission only (no 7-day reward)', noReward === 0);
const early = await asTry(U.admin, `SELECT public.admin_review_commission($1,'approve','ok')`, [com[0].id]);
check('A6 cannot approve before hold period', !early.ok && /HOLD_PERIOD_NOT_OVER/.test(early.err));
await db.query(`UPDATE public.affiliate_commissions SET hold_until = now() - interval '1 minute' WHERE id=$1`, [com[0].id]);
await as(U.admin, `SELECT public.admin_review_commission($1,'approve','đối soát xong')`, [com[0].id]);
await as(U.admin, `SELECT public.admin_review_commission($1,'make_payable','')`, [com[0].id]);
const payout = await one(U.admin, `SELECT public.admin_record_affiliate_payout($1, ARRAY[$2]::uuid[], 'CK-2026-001', 'chuyển khoản tay', now()) AS j`, [U.affiliate, com[0].id]);
const payout2 = await asTry(U.admin, `SELECT public.admin_record_affiliate_payout($1, ARRAY[$2]::uuid[], 'CK-2026-002', 'lặp', now())`, [U.affiliate, com[0].id]);
check('A7 manual payout recorded once (9.960đ), cannot pay twice', payout.total_vnd === 9960 && !payout2.ok);
const dash = await one(U.affiliate, `SELECT public.get_my_affiliate_dashboard() AS j`);
check('A8 dashboard shows aggregates without customer identities', dash.commission_paid_vnd === 9960 && dash.paying_customers === 1 && !JSON.stringify(dash).includes('@'));
await db.query(`UPDATE public.payment_orders SET refund_status='refunded' WHERE id=$1`, [ao.id]);
const evPaid = (await db.query(`SELECT count(*)::int n FROM public.growth_events WHERE event_type='commission_paid_order_refunded'`)).rows[0].n;
check('A9 refund after payout flagged for admin (no automatic clawback)', evPaid === 1);

// ---------------- Security ----------------
for (const t of ['referral_attributions', 'reward_ledger', 'affiliate_accounts', 'affiliate_commissions', 'affiliate_payouts', 'growth_events', 'referral_codes']) {
  const r = await asTry(U.stranger, `SELECT * FROM public.${t} LIMIT 1`);
  check(`S1 ${t} not directly readable by users`, !r.ok);
}
const forge = await asTry(U.stranger, `INSERT INTO public.reward_ledger (user_id, reward_type, days, source_type, source_id) VALUES ($1,'feedback_plus_days',7,'teacher_feedback',gen_random_uuid())`, [U.stranger]);
check('S2 users cannot forge rewards', !forge.ok);
const adm = await asTry(U.stranger, `SELECT public.admin_get_growth_analytics(now() - interval '1 day', now())`);
check('S3 analytics admin-only', !adm.ok && /ADMIN_REQUIRED/.test(adm.err));

// ---------------- Trial limits ----------------
await db.query(`UPDATE public.trial_program_config SET rate_limit_per_minute = 2, max_concurrent = 1, feature_caps = '{"lecture.generate": 1}'::jsonb WHERE id='default'`);
await db.query(`INSERT INTO auth.users (id, email, email_confirmed_at) VALUES ('a0000000-0000-4000-8000-00000000000d', 'trial@t.vn', now())`);
await db.query(`INSERT INTO public.trial_grants (user_id, plan_id, status, starts_at, expires_at, ai_quota_limit) SELECT 'a0000000-0000-4000-8000-00000000000d', id, 'active', now() - interval '1 hour', now() + interval '23 hours', 10 FROM public.subscription_plans WHERE code='plus'`);
const T = 'a0000000-0000-4000-8000-00000000000d';
const res = async (f) => (await svc(`SELECT * FROM public.rpc_reserve_ai_quota($1,$2,gen_random_uuid(),1,'{}'::jsonb)`, [T, f])).rows[0];
const t1 = await res('lecture.generate');
const t2 = await res('quick_questions.generate');
check('T1 trial concurrency limit (1 running)', t1.allowed && t2.reason_code === 'TOO_MANY_CONCURRENT', JSON.stringify(t2));
await db.query(`UPDATE public.ai_usage SET usage_status='succeeded' WHERE id=$1`, [t1.usage_id]);
const t3 = await res('lecture.generate');
check('T2 trial per-tool cap enforced', t3.reason_code === 'FEATURE_QUOTA_EXCEEDED', JSON.stringify(t3));
const t4 = await res('quick_questions.generate');
const t5 = await res('quick_questions.generate');
check('T3 trial rate limit per minute', t4.allowed === true && t5.allowed === false, JSON.stringify([t4.reason_code, t5.reason_code]));
await db.query(`UPDATE public.trial_grants SET starts_at = now() - interval '25 hours', expires_at = now() - interval '1 hour' WHERE user_id=$1`, [T]);
const t6 = await res('lesson_plan.create_period');
check('T4 expired trial is FREE at request time (no cron needed)', t6.reason_code === 'FEATURE_NOT_IN_PLAN');

// ---------------- Analytics ----------------
const an = await one(U.admin, `SELECT public.admin_get_growth_analytics(now() - interval '1 day', now() + interval '1 day') AS j`);
const realRevenue = (await db.query(`SELECT COALESCE(sum(paid_amount_vnd),0)::int s FROM public.payment_orders WHERE status='paid'`)).rows[0].s;
check('N1 analytics revenue = actual paid amounts; discounts & referrals counted', an.orders.revenue_vnd === realRevenue && an.orders.discount_vnd > 0 && an.referrals_qualified >= 1 && an.commission_vnd === 9960, JSON.stringify([an.orders.revenue_vnd, realRevenue, an.commission_vnd]));
check('N2 growth events visible to admin', (await one(U.admin, `SELECT public.admin_list_growth_records('events','all',50) AS j`)).length > 0);

console.log(out.join('\n'));
console.log(`\nTOTAL: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
