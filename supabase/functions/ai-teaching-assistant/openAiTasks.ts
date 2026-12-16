import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import {
  asObject, callOpenAi, checkOpenAiModels, chooseOpenAiModel, estimateMaxMicrousd, getAllowedRoutes, integer,
  isOpenAiModel, list, object, OpenAiError, openAiMessage, OPENAI_TASKS, text,
  type ApprovedRoutes, type OpenAiRequest, type OpenAiTask,
} from '../_shared/ai/openai.ts';
import { mapQuotaDenial } from '../_shared/quota/quotaReasons.ts';

export const aiEnv = (name: string) => Deno.env.get(name);
export const selectedProvider = () => (aiEnv('AI_PROVIDER')?.trim() || 'unconfigured');
const budget = (key: string) => {
  const dollars = Number(aiEnv(key));
  const micros = Math.floor(dollars * 1_000_000);
  return Number.isSafeInteger(micros) && micros > 0 ? micros : null;
};
const limits = () => ({
  daily: budget('OPENAI_DAILY_BUDGET_USD'), monthly: budget('OPENAI_MONTHLY_BUDGET_USD'),
});

export async function getOpenAiRoutes(db: SupabaseClient) {
  const [routes, approvals] = await Promise.all([
    db.from('ai_model_routes').select('task, model'),
    db.from('ai_approved_model_routes').select('task, model'),
  ]);
  if (routes.error || approvals.error) throw new OpenAiError('AI_NOT_CONFIGURED', 503);
  const approved: ApprovedRoutes = {};
  for (const { task, model } of approvals.data ?? []) {
    if (typeof task === 'string' && Object.hasOwn(OPENAI_TASKS, task) && isOpenAiModel(model)) {
      (approved[task as OpenAiTask] ??= []).push(model);
    }
  }
  return { routes: Object.fromEntries((routes.data ?? []).map(({ task, model }) => [task, model])), approved };
}

export async function resolveOpenAiRequest(db: SupabaseClient, task: OpenAiTask) {
  const apiKey = aiEnv('OPENAI_API_KEY')?.trim();
  const { daily, monthly } = limits();
  if (!apiKey || !daily || !monthly) throw new OpenAiError('AI_NOT_CONFIGURED', 503);
  const { routes, approved } = await getOpenAiRoutes(db);
  const model = chooseOpenAiModel(task, routes, aiEnv, approved);
  if (!model) throw new OpenAiError('AI_PROVIDER_MODEL', 503);
  return { apiKey, model };
}

export async function runBudgetedOpenAi(db: SupabaseClient, uid: string, request: OpenAiRequest) {
  const { daily, monthly } = limits();
  const max = estimateMaxMicrousd(request);
  const { data, error } = await db.rpc('rpc_hold_openai_budget', {
    p_user_id: uid, p_request_id: request.requestId, p_max_microusd: max,
    p_daily_microusd: daily, p_monthly_microusd: monthly,
  });
  if (error) throw new OpenAiError('AI_NOT_CONFIGURED', 503);
  if (data !== 'OK') throw new OpenAiError(String(data), data === 'AI_RATE_LIMIT' ? 429 : 503);
  return callOpenAi(request);
}

type Reply = (status: number, payload: Record<string, unknown>) => Response;
export async function replyWithAiStatus(caller: SupabaseClient, admin: SupabaseClient, checkModels: boolean, reply: Reply) {
  const { data: allowed, error } = await caller.rpc('is_admin');
  if (error || allowed !== true) return reply(403, { success: false, errorCode: 'ADMIN_REQUIRED' });
  try {
    const { routes, approved } = await getOpenAiRoutes(admin);
    const apiKey = aiEnv('OPENAI_API_KEY')?.trim() ?? '';
    const modelOptions = getAllowedRoutes(aiEnv, approved);
    const effective = Object.keys(OPENAI_TASKS).map((task) => chooseOpenAiModel(task as OpenAiTask, routes, aiEnv, approved));
    const connected = checkModels && apiKey
      ? !effective.includes(null) && await checkOpenAiModels(apiKey, effective.filter((model) => model !== null))
      : null;
    return reply(200, { success: true, provider: selectedProvider(), keyConfigured: Boolean(apiKey),
      routes, modelOptions, budgetsMicrousd: limits(), connected });
  } catch {
    return reply(503, { success: false, errorCode: 'AI_NOT_CONFIGURED', message: 'Cấu hình model chưa khả dụng.' });
  }
}

export const auxiliaryFeatures = {
  'grading.read_score': 'grading.quick_entry',
  'analytics.commentary': 'analytics.view',
  'assessment.review_answer': 'assessment.generate',
} as const;
type AuxiliaryTask = keyof typeof auxiliaryFeatures;

const scoreSchema = object({ rows: list(object({
  ordinal: integer, state: { type: 'string', enum: ['read', 'blank', 'unclear'] },
  score: { anyOf: [{ type: 'number' }, { type: 'null' }] },
})) });
const commentarySchema = object({ highlights: text, attentionAreas: text, recommendations: text });
const reviewSchema = object({ verdict: { type: 'string', enum: ['consistent', 'needs_review', 'insufficient'] }, explanation: text });

function isSmallPng(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 410_000 || !/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)) return false;
  try {
    const header = atob(value.slice(22, 54));
    const bytes = Uint8Array.from(header, (character) => character.charCodeAt(0));
    if (header.slice(0, 8) !== '\x89PNG\r\n\x1a\n' || header.slice(12, 16) !== 'IHDR') return false;
    const view = new DataView(bytes.buffer);
    const width = view.getUint32(16);
    const height = view.getUint32(20);
    return width > 0 && height > 0 && width <= 1024 && height <= 1024;
  } catch {
    return false;
  }
}

export function prepareAuxiliary(task: AuxiliaryTask, raw: unknown) {
  const input = asObject(raw);
  if (task === 'grading.read_score') {
    if (!isSmallPng(input.image) || !['single', 'table'].includes(String(input.mode))) return null;
    const table = input.mode === 'table';
    const prompt = (table
      ? 'Đọc cột điểm đã cắt và ẩn tên. Chỉ trả các dòng nhìn thấy rõ số thứ tự in trên ảnh. Giữ nguyên số thứ tự; không nội suy số thứ tự hoặc thêm dòng. '
      : 'Đọc duy nhất chữ số điểm trong ô đã cắt. Trả một dòng với ordinal bằng 1. ') +
      'Điểm 0–10. Giữ nguyên điểm 0. Dòng có ô trống ghi blank, ô khó đọc ghi unclear. Chỉ ghi số điểm với read, các trạng thái kia dùng null.';
    return { prompt, image: input.image, schema: scoreSchema };
  }
  if (task === 'analytics.commentary') {
    const counts = Array.isArray(input.counts) ? input.counts : [];
    const benchmark = input.mode === 'score_benchmark';
    if (!['score_benchmark', 'official_evaluation'].includes(String(input.mode)) ||
      !['school', 'grade', 'class'].includes(String(input.scope)) ||
      counts.length !== (benchmark ? 5 : 4) ||
      !counts.every((n) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n <= 1_000_000) ||
      typeof input.average !== 'number' || !Number.isFinite(input.average) || input.average < 0 || input.average > 10) return null;
    const labels = benchmark ? ['Xuất sắc','Giỏi','Khá','Trung bình','Yếu'] : ['Tốt','Khá','Đạt','Chưa đạt'];
    const summary = { scope: input.scope, average: input.average, distribution: Object.fromEntries(labels.map((key, i) => [key, counts[i]])) };
    return { prompt: 'Nhận xét xu hướng và đề xuất cải thiện dựa trên thống kê đã tính sẵn. Viết định tính, chỉ mô tả xu hướng quan sát được, không tính hoặc chèn số, không suy diễn nguyên nhân. Dữ liệu: ' +
      JSON.stringify(summary), schema: commentarySchema };
  }
  if (typeof input.questionText !== 'string' || typeof input.correctAnswer !== 'string' ||
    !input.questionText.trim() || !input.correctAnswer.trim() || input.questionText.length > 4000 || input.correctAnswer.length > 2000) return null;
  const options = Array.isArray(input.options) ? input.options.filter((opt): opt is string => typeof opt === 'string').slice(0, 8).map((opt) => opt.slice(0, 600)) : [];
  return {
    prompt: 'Soát đáp án đề kiểm tra. Kiểm tra phép tính và lý do, chỉ ra nếu nhiều lựa chọn cùng đúng hoặc thiếu dữ kiện. Chọn insufficient nếu không thể xác minh. Dữ liệu: ' +
      JSON.stringify({ questionText: input.questionText, correctAnswer: input.correctAnswer, options }), schema: reviewSchema,
  };
}

export function validateAuxiliaryOutput(task: AuxiliaryTask, raw: unknown, table: boolean): boolean {
  const parsed = asObject(raw);
  if (task === 'analytics.commentary') {
    return ['highlights', 'attentionAreas', 'recommendations'].every((key) => {
      const value = parsed[key];
      return typeof value === 'string' && Boolean(value.trim()) && !/\p{N}/u.test(value) && value.length < 3000;
    });
  }
  if (task === 'assessment.review_answer') return typeof parsed.explanation === 'string' && Boolean(parsed.explanation.trim());
  const rows = parsed.rows;
  if (!Array.isArray(rows) || (table ? rows.length > 60 : rows.length !== 1)) return false;
  const seen = new Set<number>();
  for (const row of rows) {
    if (!Number.isSafeInteger(row.ordinal) || (table ? row.ordinal < 1 || row.ordinal > 500 : row.ordinal !== 1) ||
      seen.has(row.ordinal) || (row.state === 'read'
        ? typeof row.score !== 'number' || row.score < 0 || row.score > 10
        : row.score !== null)) return false;
    seen.add(row.ordinal);
  }
  return true;
}

export async function runAuxiliaryTask(args: {
  db: SupabaseClient; uid: string; requestId: string; task: AuxiliaryTask; input: unknown; signal: AbortSignal; reply: Reply;
}): Promise<Response> {
  const { db, uid, requestId, task, reply } = args;
  if (selectedProvider() !== 'openai') {
    return reply(503, { success: false, errorCode: 'AI_NOT_CONFIGURED', message: 'Tính năng AI trực tuyến đang chờ cấu hình.' });
  }
  const input = prepareAuxiliary(task, args.input);
  if (!input) return reply(400, { success: false, errorCode: 'INVALID_INPUT', message: 'Dữ liệu nhận xét hoặc vùng ảnh gửi AI không hợp lệ.' });
  let config;
  try { config = await resolveOpenAiRequest(db, task); }
  catch (error) {
    const failure = error instanceof OpenAiError ? error : new OpenAiError('AI_NOT_CONFIGURED', 503);
    return reply(failure.status, { success: false, errorCode: failure.code, message: openAiMessage(failure) });
  }
  await db.rpc('rpc_release_stale_ai_reservations', { p_user_id: uid, p_stale_minutes: 10 });
  const { data, error } = await db.rpc('rpc_reserve_ai_quota', {
    p_user_id: uid, p_request_id: requestId, p_feature_code: auxiliaryFeatures[task], p_units: 1,
    p_metadata: { task_type: task, provider: 'openai', model_name: config.model },
  });
  const reserve = Array.isArray(data) ? data[0] : data;
  if (error || !reserve) return reply(500, { success: false, errorCode: 'QUOTA_CHECK_FAILED', message: 'Không thể kiểm tra hạn mức AI.' });
  if (reserve.reason_code === 'IDEMPOTENT_REPLAY') {
    return reply(409, { success: false, errorCode: 'IDEMPOTENT_REPLAY', message: 'Yêu cầu này đã được tiếp nhận.' });
  }
  if (!reserve.allowed) {
    const denial = mapQuotaDenial(reserve) ??
      { status: 403, errorCode: 'FEATURE_LOCKED', message: 'Gói hiện tại chưa có lượt AI trực tuyến cho chức năng này.' };
    return reply(denial.status, { success: false, errorCode: denial.errorCode, message: denial.message });
  }

  let meta: Record<string, unknown> = {};
  let result: unknown;
  const started = Date.now();
  try {
    const output = await runBudgetedOpenAi(db, uid, {
      ...config, ...input, task, requestId, maxOutputTokens: OPENAI_TASKS[task].output,
      timeoutMs: 24_000, signal: args.signal,
    });
    meta = output.metadata;
    result = output.parsed;
    if (!validateAuxiliaryOutput(task, result, asObject(args.input).mode === 'table')) {
      throw new OpenAiError('AI_INVALID_OUTPUT', 502, meta);
    }
  } catch (error) {
    const failure = error instanceof OpenAiError ? error : new OpenAiError('AI_NETWORK_ERROR', 502);
    const { error: settleError } = await db.rpc('rpc_settle_openai_usage', {
      p_user_id: uid, p_request_id: requestId, p_final_status: 'refunded',
      p_metadata: { ...meta, ...failure.metadata, latency_ms: Date.now() - started, error_code: failure.code },
    });
    if (settleError) console.error('AI settle failed', settleError.code, requestId);
    return reply(failure.status, { success: false, errorCode: failure.code, message: openAiMessage(failure) });
  }
  const { data: settled, error: settleError } = await db.rpc('rpc_settle_openai_usage', {
    p_user_id: uid, p_request_id: requestId, p_final_status: 'succeeded', p_metadata: { ...meta, latency_ms: Date.now() - started },
  });
  if (settleError || settled !== true) {
    console.error('AI settle failed', settleError?.code, requestId);
    return reply(503, { success: false, errorCode: 'AI_SETTLE_FAILED', message: 'Kết quả chưa được xác nhận. Hãy thử lại sau.' });
  }
  return reply(200, { success: true, result });
}
