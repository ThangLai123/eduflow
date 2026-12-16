import {
  applyCompactOpenAiOutput, asObject, callOpenAi, estimateMaxMicrousd, isOpenAiModel, OpenAiError, object, text, type OpenAiRequest,
} from '../_shared/ai/openai.ts';
import { acceptedDigest } from './access.ts';
import { fixtures, LUNA, SOL, TERRA } from './fixtures.ts';
import { compactPeriodSchedule, matchesPeriodSchedule, periodSchedulePrompt } from '../ai-teaching-assistant/tasks/teachingSchemas.ts';

const api = 'https://api.openai.com/v1';
const deploymentProject = 'xjwzlynfkjnzuwuwgvgt';
const catalog = [LUNA, TERRA, SOL];

function reply(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

async function isAuthorized(req: Request): Promise<boolean> {
  const token = req.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  if (!token || acceptedDigest.length !== 64) return false;
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)));
  let diff = 0;
  for (let i = 0; i < hash.length; i++) diff |= hash[i] ^ Number.parseInt(acceptedDigest.slice(i * 2, i * 2 + 2), 16);
  return diff === 0;
}

async function ledgerRpc(name: 'hold' | 'complete', params: Record<string, unknown>): Promise<boolean> {
  const base = Deno.env.get('SUPABASE_URL');
  const role = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!base || !role || new URL(base).hostname !== deploymentProject + '.supabase.co') return false;
  const response = await fetch(base + '/rest/v1/rpc/eduflow_oa_uat_' + name, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(7000),
    headers: { apikey: role, Authorization: 'Bearer ' + role, 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return response.ok && await response.json() === true;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply({ code: 'METHOD_NOT_ALLOWED' }, 405);
  if (!await isAuthorized(req)) return reply({ code: 'UAT_UNAUTHORIZED' }, 401);
  if (Number(req.headers.get('Content-Length')) > 512) return reply({ code: 'INVALID_FIXTURE' }, 400);
  const raw = await req.text();
  if (raw.length > 512) return reply({ code: 'INVALID_FIXTURE' }, 400);
  let body;
  try { body = asObject(JSON.parse(raw)); } catch { return reply({ code: 'INVALID_FIXTURE' }, 400); }
  const apiKey = Deno.env.get('OPENAI_API_KEY')?.trim();
  if (!apiKey) return reply({ code: 'OPENAI_NOT_CONFIGURED' }, 503);
  const caseName = typeof body.case === 'string' ? body.case : '';
  if (caseName === 'models') {
    try {
      const res = await fetch(api + '/models', {
        signal: AbortSignal.timeout(8000), redirect: 'error', headers: { Authorization: 'Bearer ' + apiKey },
      });
      const data = asObject(await res.json()).data;
      return reply({ status: res.status, keyConfigured: true, models: res.ok && Array.isArray(data)
        ? catalog.filter((model) => data.some((entry) => asObject(entry).id === model)) : [] });
    } catch {
      return reply({ code: 'CATALOG_UNAVAILABLE', keyConfigured: true }, 503);
    }
  }
  const fixture = Object.hasOwn(fixtures, caseName) ? fixtures[caseName] : null;
  const errorProbe = caseName === 'invalid-key' || caseName === 'timeout';
  const model = body.model;
  const sample = body.sample;
  if (!isOpenAiModel(model) || typeof sample !== 'number' || !Number.isInteger(sample) || sample < 1 || sample > 3 ||
    (!fixture?.models.includes(model) && !(errorProbe && sample === 1 && catalog.includes(model)))) {
    return reply({ code: 'INVALID_FIXTURE' }, 400);
  }
  const compact = body.variant === 'compact-v2' && ['period', 'lecture'].includes(caseName);
  const variant = compact ? 'compact-v2' : 'standard';
  const key = [caseName, model, sample, variant].join('.');
  const request: OpenAiRequest = {
    ...(fixture ?? { task: 'analytics.commentary', prompt: 'Kiểm tra kết nối. Hãy trả lời OK.', schema: object({ result: text }) }),
    model, apiKey: caseName === 'invalid-key' ? 'sk-invalid-eduflow-uat-test-only' : apiKey,
    requestId: crypto.randomUUID(), maxOutputTokens: fixture?.maxOutputTokens ?? 96, timeoutMs: caseName === 'timeout' ? 5 : 75_000,
    maxRetries: 0,
  };
  if (compact) {
    if (caseName === 'period') request.prompt += periodSchedulePrompt(compactPeriodSchedule(2, 45));
    Object.assign(request, applyCompactOpenAiOutput(request.task, request.prompt, request.maxOutputTokens, request.timeoutMs));
  }
  const cap = request.maxOutputTokens;
  // Include conservatism for unreported usage and any regional/account-rate uplift.
  const held = Math.ceil(estimateMaxMicrousd(request) * 1.25);
  try {
    if (!await ledgerRpc('hold', { p_name: key, p_max: held })) {
      return reply({ case: caseName, model, sample, code: 'UAT_DUPLICATE_OR_BUDGET', held }, 409);
    }
  } catch {
    return reply({ code: 'UAT_LEDGER_UNAVAILABLE' }, 503);
  }

  const started = performance.now();
  let providerHttpStatus: number | null = null;
  let headers: Record<string, string | null> = {};
  let result: unknown;
  let outcome;
  let cost: number | null;
  try {
    const output = await callOpenAi(request, async (url, init) => {
      const response = await fetch(url, init);
      providerHttpStatus = response.status;
      headers = Object.fromEntries(['x-ratelimit-limit-requests', 'x-ratelimit-remaining-requests',
        'x-ratelimit-limit-tokens', 'x-ratelimit-remaining-tokens', 'retry-after']
        .map((key) => [key, response.headers.get(key)]));
      return response;
    });
    result = output.parsed;
    cost = output.metadata.estimated_cost_microusd;
    const assessed = fixture?.assess(result);
    if (assessed && compact && caseName === 'period') {
      const scheduleFits = matchesPeriodSchedule(result, compactPeriodSchedule(2, 45));
      assessed.pass = assessed.pass && scheduleFits;
      assessed.checks.scheduleFits = scheduleFits;
    }
    outcome = { code: 'OK', model, case: caseName, sample, variant, schemaAccepted: true, maxOutputTokens: cap,
      elapsedMs: Math.round(performance.now() - started), providerHttpStatus, rateHeaders: headers,
      ...assessed, usage: output.metadata };
  } catch (error) {
    const failure = error instanceof OpenAiError ? error : new OpenAiError('UAT_INTERNAL_ERROR', 502);
    const knownCost = failure.metadata.estimated_cost_microusd;
    cost = typeof knownCost === 'number' ? knownCost :
      failure.metadata.provider_cost_uncertain === false && providerHttpStatus !== null && providerHttpStatus >= 400 && providerHttpStatus < 500 ? 0 : null;
    outcome = { code: failure.code, model, case: caseName, sample, variant, schemaAccepted: false, maxOutputTokens: cap,
      elapsedMs: Math.round(performance.now() - started), providerHttpStatus, rateHeaders: headers, usage: failure.metadata };
  }
  let settled = false;
  try {
    settled = await ledgerRpc('complete', { p_name: key, p_cost: cost, p_outcome: outcome });
  } catch { /* The original hold remains committed for unresolved measurements. */ }
  return reply({ ...outcome, held, accountedCost: cost, settled, result });
});
