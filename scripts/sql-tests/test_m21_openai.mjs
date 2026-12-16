import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { asUser, buildDb } from './harness.mjs';

const sqlPath = (file) => fileURLToPath(new URL('../../supabase/migrations/' + file, import.meta.url));
const db = await buildDb(sqlPath(''), [
  '20261214_17_v2_group_subscriptions_and_shared_ai_quota.sql',
  '20261116_teacher_feedback.sql',
  '20261215_18_v2_growth_promotions_referral_affiliate.sql',
  '20261216_19_v2_group_membership_invitations.sql',
  '20261216_20_v2_subscription_list_price_policy.sql',
  '20261216_21_v2_openai_routing_and_budget.sql',
].map((file) => sqlPath('proposed/' + file)));

try {
  const [teacher, admin, outsider] = Array.from({ length: 3 }, () => crypto.randomUUID());
  for (const uid of [teacher, admin, outsider]) {
    await db.query('INSERT INTO auth.users(id,email) VALUES ($1,$2)', [uid, uid + '@example.test']);
  }
  await db.query('INSERT INTO public.admin_users(user_id,email) VALUES ($1,$2)', [admin, admin + '@example.test']);
  await db.query(
    'INSERT INTO public.user_subscriptions(user_id,plan_id,status,billing_cycle,source,started_at,expires_at) ' +
    "SELECT $1,id,'active','monthly','admin_grant',now(),now() + interval '1 month' FROM public.subscription_plans WHERE code='basic'",
    [teacher],
  );
  const service = (query, params) => asUser(db, null, query, params, 'service_role');
  const reserve = async (uid, id, feature = 'lesson_plan.create_period') => (await service(
    'SELECT * FROM public.rpc_reserve_ai_quota($1,$2,$3,1,$4)',
    [uid, feature, id, { provider: 'openai', task_type: 'lesson_plan.generate_period', material_type: 'lesson_plan_period' }],
  )).rows[0];
  const hold = async (id, max = 600) => (await service(
    'SELECT public.rpc_hold_openai_budget($1,$2,$3,1000,3000) AS code', [teacher, id, max],
  )).rows[0].code;
  const settle = async (id, status, data) => (await service(
    'SELECT public.rpc_settle_openai_usage($1,$2,$3,$4) AS ok', [teacher, id, status, data],
  )).rows[0].ok;
  const save = async (id, type = 'lesson_plan_period') => (await service(
    'SELECT * FROM public.rpc_save_openai_material($1,$2,$3,$4,$5,$6,$7)',
    [teacher, id, type, 'Số nguyên', { objectives: ['Phép cộng số nguyên'] }, {}, {
      estimated_cost_microusd: 250, provider_cost_uncertain: false, latency_ms: 4200,
      input_tokens: 200, cached_input_tokens: 100, output_tokens: 100, reasoning_tokens: 40,
    }],
  )).rows[0];

  const first = crypto.randomUUID();
  const competing = crypto.randomUUID();
  assert.equal((await reserve(teacher, first)).reason_code, 'RESERVED');
  assert.equal((await reserve(teacher, first)).reason_code, 'IDEMPOTENT_REPLAY');
  assert.equal(await hold(first), 'OK');
  assert.equal(await hold(first), 'AI_REQUEST_NOT_RESERVED');
  assert.equal((await reserve(teacher, competing, 'analytics.view')).reason_code, 'RESERVED');
  assert.equal(await hold(competing), 'AI_PROVIDER_BUDGET');
  assert.equal(await settle(competing, 'refunded', { error_code: 'AI_PROVIDER_BUDGET' }), true);
  assert.equal((await reserve(outsider, crypto.randomUUID(), 'grading.quick_entry')).allowed, false);
  assert.equal((await reserve(teacher, crypto.randomUUID(), 'assessment.generate')).allowed, false);
  console.log('Reserve, idempotency, budget and FREE/BASIC permissions verified.');

  await assert.rejects(save(first, 'quick_questions'), /AI_REQUEST_NOT_RESERVED/);
  const material = await save(first);
  assert.equal(material.owner_user_id, teacher);
  assert.equal(material.metadata.ai_provider, 'openai');
  assert.equal(material.status, 'draft');
  assert.equal(await settle(first, 'refunded', {}), false);
  await assert.rejects(save(first), /AI_REQUEST_NOT_RESERVED/);
  const next = crypto.randomUUID();
  await reserve(teacher, next);
  assert.equal(await hold(next), 'OK');
  assert.equal(await settle(next, 'refunded', { provider_cost_uncertain: false, estimated_cost_microusd: 50 }), true);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM public.teacher_materials')).rows[0].n, 1);
  console.log('Atomic save, settlement, returned headroom and duplicate rejection verified.');

  await assert.rejects(asUser(db, outsider, 'SELECT public.admin_get_ai_provider_usage()'), /ADMIN_REQUIRED/);
  await assert.rejects(asUser(db, outsider, 'SELECT public.admin_update_ai_model_route($1,$2,$3)',
    ['lecture.generate','gpt-6-luna','Kiểm thử quyền']), /ADMIN_REQUIRED/);
  await assert.rejects(asUser(db, admin, 'SELECT public.admin_update_ai_model_route($1,$2,$3)',
    ['analytics.commentary','gpt-6.2-sol','Kiểm thử chính sách giá']), /ai_route_allowed/);
  await assert.rejects(asUser(db, admin, 'SELECT public.admin_update_ai_model_route($1,$2,$3)',
    ['lecture.generate','gpt-6.1-terra','Kiểm thử model chưa duyệt']), /ai_route_approved/);
  await db.exec("INSERT INTO public.ai_approved_model_routes(task,model,approval_reference) VALUES ('lecture.generate','gpt-6.1-terra','Local fixture only')");
  await asUser(db, admin, 'SELECT public.admin_update_ai_model_route($1,$2,$3)',
    ['lecture.generate','gpt-6.1-terra','Kiểm thử tuyến chi phí thấp hơn']);
  await assert.rejects(asUser(db, outsider, 'SELECT * FROM public.ai_model_routes'), /permission denied/);
  const metrics = (await asUser(db, admin, 'SELECT public.admin_get_ai_provider_usage() AS data')).rows[0].data;
  const month = metrics.find((row) => row.dimension === 'month');
  assert.equal(month.requests, 3);
  assert.equal(month.units, 1);
  assert.equal(month.cost_microusd, 300);
  assert.equal(month.reasoning_tokens, 40);
  assert.equal(month.p95_ms, 4200);
  const logged = await db.query("SELECT count(*)::int AS n FROM public.admin_activity_logs WHERE action='update_ai_model'");
  assert.equal(logged.rows[0].n, 1);
  console.log('Admin permissions, model ceilings, audit and exact aggregation verified.');

  await db.exec(readFileSync(new URL('../openai-uat/ledger.sql', import.meta.url), 'utf8'));
  const uatHold = async (key, amount) =>
    (await service('SELECT public.eduflow_oa_uat_hold($1,$2) AS ok', [key, amount])).rows[0].ok;
  const uatComplete = async (key, cost) =>
    (await service('SELECT public.eduflow_oa_uat_complete($1,$2,$3) AS ok', [key, cost, { control: 'local' }])).rows[0].ok;
  await assert.rejects(asUser(db, outsider, 'SELECT public.eduflow_oa_uat_hold($1,$2)', ['no-auth', 1]), /permission denied/);
  assert.equal(await uatHold('first', 1_800_000), true);
  assert.equal(await uatHold('first', 10), false);
  assert.equal(await uatHold('over-cap', 200_001), false);
  assert.equal(await uatComplete('first', 200_000), true);
  assert.equal(await uatHold('timeout', 1_800_000), true);
  assert.equal(await uatComplete('timeout', null), true);
  assert.equal(await uatHold('after-unknown-failure', 1), false);
  console.log('Independent UAT ceiling, single-use holds and uncertain spend verified without provider calls.');
} finally {
  await db.close();
}
