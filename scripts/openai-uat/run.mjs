import { appendFile, readFile } from 'node:fs/promises';
import path from 'node:path';

const base = path.join(process.env.LOCALAPPDATA, 'EduFlow', 'Backups', 'openai-uat-20261216');
const token = (await readFile(path.join(base, '.access-token'), 'utf8')).trim();
const url = 'https://xjwzlynfkjnzuwuwgvgt.supabase.co/functions/v1/eduflow-openai-uat';
const LUNA = 'gpt-6-luna';
const TERRA = 'gpt-6.1-terra';
const SOL = 'gpt-6.2-sol';
const matrix = [
  ['period', [LUNA, TERRA]],
  ['weekly', [LUNA, TERRA]],
  ['lecture', [TERRA, SOL]],
  ['quiz', [LUNA, TERRA]],
  ['hybrid', [TERRA, SOL]],
  ['ocr', [LUNA, TERRA]],
  ['commentary', [LUNA, TERRA]],
];
const option = (name) => process.argv.find((arg) => arg.startsWith(name + '='))?.split('=')[1];
const sample = Number(option('--round') ?? '1');
const only = option('--case');
const selected = option('--model');
const variant = option('--variant');
const evidence = path.join(base, 'results.jsonl');
const stopCodes = new Set(['AI_PROVIDER_BUDGET', 'AI_PROVIDER_AUTH', 'AI_PROVIDER_MODEL', 'AI_RATE_LIMIT',
  'UAT_LEDGER_UNAVAILABLE', 'UAT_DUPLICATE_OR_BUDGET']);

async function request(body, auth = true) {
  const res = await fetch(url, {
    method: 'POST', signal: AbortSignal.timeout(100_000), redirect: 'error',
    headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: 'Bearer ' + token } : {}) },
    body: JSON.stringify(body),
  });
  return { httpStatus: res.status, ...(await res.json()) };
}

async function record(body, auth = true) {
  let result;
  try { result = await request(body, auth); }
  catch (error) { result = { case: body.case, model: body.model, sample: body.sample, code: error.name === 'TimeoutError' ? 'CLIENT_TIMEOUT' : 'CLIENT_TRANSPORT_ERROR' }; }
  await appendFile(evidence, JSON.stringify({ observedAt: new Date().toISOString(), requested: body, ...result }) + '\n');
  const { result: _artifact, ...summary } = result;
  console.log(JSON.stringify(summary));
  return result;
}

if (!only || only === 'models') {
  const forbidden = await record({ case: 'unauthenticated' }, false);
  if (forbidden.httpStatus !== 401 || forbidden.code !== 'UAT_UNAUTHORIZED') throw new Error('UAT gate did not reject unauthorized traffic.');
  const access = await record({ case: 'models' });
  if (access.status !== 200 || !access.models?.length) throw new Error('The OpenAI API Project could not be verified.');
  if (only === 'models') process.exit(0);
  const models = access.models;
  for (const [task, candidates] of matrix) {
    for (const model of candidates.filter((candidate) => models.includes(candidate))) {
      const result = await record({ case: task, model, sample });
      if (stopCodes.has(result.code)) {
        throw new Error('UAT stopped after ' + result.code);
      }
    }
  }
} else {
  const task = [...matrix, ['quiz_replace', [LUNA, TERRA]], ['exam_replace', [LUNA, TERRA]],
    ['answer_review', [TERRA, SOL]]].find(([name]) => name === only);
  const candidates = selected ? [selected] : task?.[1];
  if (!candidates || !Number.isInteger(sample) || sample < 1 || sample > 3) {
    throw new Error('Expected a named fixture and round 1, 2 or 3.');
  }
  for (const model of candidates) {
    const result = await record({ case: only, model, sample, ...(variant ? { variant } : {}) });
    if (stopCodes.has(result.code) && !(only === 'invalid-key' && result.code === 'AI_PROVIDER_AUTH')) {
      throw new Error('UAT stopped after ' + result.code);
    }
  }
}
