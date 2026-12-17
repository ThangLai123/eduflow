import { callOpenAi, chooseOpenAiRoute, OpenAiError, object, strictSchema, text, type ApprovedRoutes, type OpenAiRequest } from './openai.ts';
import { prepareAuxiliary, validateAuxiliaryOutput } from '../../ai-teaching-assistant/openAiTasks.ts';
import { lectureFits, periodFits, weeklyFits } from '../../ai-teaching-assistant/tasks/teachingSchemas.ts';
import { checkIntegerAnswer } from '../../ai-teaching-assistant/tasks/integerAnswers.ts';
import { validateWeeklyInputPayload } from '../../ai-teaching-assistant/tasks/weeklyLessonTask.ts';
import {
  buildQuickQuestionsResponseSchema, validateAndNormalizeQuickQuestionsAiJson, validateQuickQuestionsInputPayload,
} from '../../ai-teaching-assistant/tasks/quickQuestionsTask.ts';

function assert(condition: unknown, message = 'Unexpected test outcome'): asserts condition {
  if (!condition) throw new Error(message);
}

const base: OpenAiRequest = {
  apiKey: 'test-key', model: 'gpt-6.1-terra', task: 'quick_questions.regenerate_one',
  requestId: '00000000-0000-4000-a000-000000000001', maxOutputTokens: 1536,
  timeoutMs: 4000, prompt: 'Toán 6. Phép cộng và phép trừ số nguyên.',
  schema: object({ answer: text }),
};

const complete = (payload = '{"answer":"-3"}') => ({
  id: 'resp_test', status: 'completed',
  output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: payload }] }],
  usage: { input_tokens: 200, input_tokens_details: { cached_tokens: 100 },
    output_tokens: 100, output_tokens_details: { reasoning_tokens: 40 } },
});

async function rejects(code: string, run: () => Promise<unknown>) {
  try { await run(); } catch (error) {
    assert(error instanceof OpenAiError && error.code === code, 'Expected ' + code + ', received ' + error);
    return error;
  }
  throw new Error('Expected rejection ' + code);
}

Deno.test('official Responses request, strict JSON, masked photo and cost accounting', async () => {
  const result = await callOpenAi({ ...base, image: 'data:image/png;base64,AA==' }, async (url, init) => {
    assert(url === 'https://api.openai.com/v1/responses');
    const body = JSON.parse(String(init?.body));
    const headers = new Headers(init?.headers);
    assert(headers.get('authorization') === 'Bearer test-key' && !String(url).includes('test-key'));
    assert(headers.get('x-client-request-id') === base.requestId + '-1');
    assert(body.store === false && body.service_tier === 'default' && !body.tools);
    assert(body.text.format.strict && body.text.format.schema.additionalProperties === false);
    assert(body.reasoning.effort === 'none' && body.input[0].content[1].type === 'input_image');
    return Response.json(complete(), { headers: { 'x-request-id': 'req_test' } });
  });
  assert(result.metadata.cached_input_tokens === 100 && result.metadata.reasoning_tokens === 40);
  assert(result.metadata.estimated_cost_microusd === 605);
  assert(result.metadata.provider_request_id === 'req_test' && result.metadata.retry_count === 0);
});

Deno.test('model caps and uppercase Gemini schema compatibility', () => {
  const approved: ApprovedRoutes = {
    'analytics.commentary': [{ model: 'gpt-6.1-terra', efforts: ['none'], minOutput: 250, maxOutput: 1000 }],
    'assessment.generate': [{ model: 'gpt-6.3-astra', efforts: ['medium', 'high'], minOutput: 2000, maxOutput: 8192 }],
    'lecture.generate': [{ model: 'gpt-6.2-sol', efforts: ['none', 'low'], minOutput: 3000, maxOutput: 6144 }],
  };
  assert(chooseOpenAiRoute('analytics.commentary', {}, approved)?.model === 'gpt-6.1-terra');
  assert(chooseOpenAiRoute('lecture.generate', {}, approved)?.model === 'gpt-6.2-sol');
  assert(chooseOpenAiRoute('assessment.generate', {}, approved)?.reasoningEffort === 'medium');
  assert(chooseOpenAiRoute('lecture.generate', { 'lecture.generate': { model: 'gpt-6.2-sol', reasoningEffort: 'none', maxOutputTokens: 6144 } }, approved) === null);
  assert(chooseOpenAiRoute('assessment.generate', { 'assessment.generate': { model: 'gpt-6.3-astra', reasoningEffort: 'high', maxOutputTokens: 9999 } }, approved) === null);
  assert(chooseOpenAiRoute('lecture.generate', {}, {}) === null);
  const schema = strictSchema({ type: 'OBJECT', properties: { answer: { type: 'STRING' }, options: {
    type: 'ARRAY', items: { type: 'STRING' },
  } }, required: ['answer'] });
  const props = schema.properties as Record<string, Record<string, unknown>>;
  assert(schema.type === 'object' && props.answer.type === 'string');
  assert(JSON.stringify(props.options).includes('"type":"null"'));
});

Deno.test('retry once for 429/5xx and return quota, authentication, malformed and truncated errors', async () => {
  for (const status of [429, 500]) {
    let calls = 0;
    const result = await callOpenAi(base, async () => ++calls === 1
      ? Response.json({}, { status, headers: { 'retry-after': '0' } }) : Response.json(complete()));
    assert(calls === 2 && result.metadata.retry_count === 1 && result.metadata.provider_cost_uncertain);
  }
  let calls = 0;
  await rejects('AI_PROVIDER_BUDGET', () => callOpenAi(base, async () => {
    calls++;
    return Response.json({ error: { code: 'insufficient_quota', message: 'Sensitive upstream data' } }, { status: 429 });
  }));
  assert(calls === 1);
  await rejects('AI_PROVIDER_AUTH', () => callOpenAi(base, async () => Response.json({}, { status: 401 })));
  await rejects('AI_PROVIDER_MODEL', () => callOpenAi(base, async () => Response.json({}, { status: 404 })));
  await rejects('AI_INVALID_OUTPUT', () => callOpenAi(base, async () => Response.json(complete('{"wrong":"schema"}'))));
  await rejects('AI_INVALID_OUTPUT', () => callOpenAi(base, async () => Response.json(complete('not JSON'))));
  const e = await rejects('AI_INCOMPLETE_OUTPUT', () => callOpenAi(base, async () => Response.json({ ...complete(), status: 'incomplete' })));
  assert(e.metadata.estimated_cost_microusd === 605);
  await rejects('AI_REFUSAL', () => callOpenAi(base, async () => Response.json({
    ...complete(), output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'provider content' }] }],
  })));
});

Deno.test('timeout, cancellation and SSE final structured validation', async () => {
  const wait: typeof fetch = (_url, init) => new Promise((_resolve, reject) => {
    const signal = init?.signal;
    if (signal?.aborted) reject(signal.reason);
    else signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
  await rejects('AI_TIMEOUT', () => callOpenAi({ ...base, timeoutMs: 5 }, wait));
  const controller = new AbortController();
  controller.abort();
  await rejects('AI_CANCELLED', () => callOpenAi({ ...base, signal: controller.signal }, wait));
  const partials: string[] = [];
  const response = await callOpenAi({ ...base, onTextDelta: (value) => partials.push(value) }, async () => new Response(
    'data: {"type":"response.output_text.delta","delta":"hello"}\r\n\r\n' +
    'data: ' + JSON.stringify({ type: 'response.completed', response: complete() }) + '\n\n',
  ));
  assert(partials[0] === 'hello' && response.text === '{"answer":"-3"}');
});

Deno.test('vision keeps 0, blank and unreadable distinct and analytics ignores identifiers', () => {
  assert(validateAuxiliaryOutput('grading.read_score', { rows: [
    { ordinal: 1, score: 0, state: 'read' }, { ordinal: 2, score: null, state: 'blank' },
    { ordinal: 3, score: null, state: 'unclear' },
  ] }, true));
  assert(!validateAuxiliaryOutput('grading.read_score', { rows: [{ ordinal: 1, score: 0, state: 'blank' }] }, false));
  assert(!prepareAuxiliary('grading.read_score', { mode: 'single', image: 'https://example.test/photo.png' }));
  const analytics = prepareAuxiliary('analytics.commentary', {
    mode: 'score_benchmark', scope: 'class', counts: [1, 2, 3, 0, 1], average: 7.1,
    studentName: 'TEST_IDENTIFIER', className: 'TEST_CLASS',
  });
  assert(analytics && !analytics.prompt.includes('TEST_IDENTIFIER') && !analytics.prompt.includes('TEST_CLASS'));
  assert(!validateAuxiliaryOutput('analytics.commentary', { highlights: '99 học sinh', attentionAreas: 'a', recommendations: 'b' }, false));
});

Deno.test('mathematics grade 6 structural duration examples', () => {
  const activity = { title: 'Cộng số nguyên', objective: 'Dùng trục số', content: '-5 + 2', teacherActivities: 'Minh họa',
    studentActivities: 'Tính', assessmentMethod: 'Giải thích kết quả', durationMinutes: 45 };
  const lesson = { activities: [activity, { ...activity, title: 'Trừ số nguyên' }],
    objectives: { knowledge: ['Cộng và trừ số nguyên'] }, equipmentAndMaterials: { note: 'Trục số' },
    assessment: { criteria: ['Tính đúng'] } };
  assert(periodFits(lesson, 90) && !periodFits(lesson, 89));
  const weekly = validateWeeklyInputPayload({ grade: '6', educationLevel: 'lower_secondary', subject: 'Toán',
    academicYear: '2026-2027', weekNumber: 10, plannedPeriodCount: 4, defaultPeriodDurationMinutes: 45,
    lessons: [{ lessonTitle: 'Phép cộng và phép trừ số nguyên', periodCount: 4, durationMinutes: 45 }] });
  assert(weekly.ok);
  const period = { lessonTitle: 'Số nguyên', teachingContent: 'Trục số', teacherActivities: 'Minh họa',
    studentActivities: 'Vẽ trục số', learningObjectives: ['Tính tổng'], durationMinutes: 45 };
  assert(weeklyFits({ weeklyPeriods: Array(4).fill(period) }, weekly.data));
  assert(!weeklyFits({ weeklyPeriods: Array(3).fill(period) }, weekly.data));
  const lecture = { opening: { hookSituation: 'Nhiệt độ xuống dưới 0', durationMinutes: 5 },
    closing: { closingScript: 'Nhắc lại quy tắc dấu', durationMinutes: 5 },
    sections: [{ durationMinutes: 35, suggestedTeacherScript: 'Các em quan sát trục số', explanationContent: 'Đi theo hướng dấu',
      coreKnowledge: ['Số đối'], illustrativeExamples: [{}], commonMisconceptions: ['Nhầm dấu trừ'],
      interactionSuggestion: { expectedStudentResponses: '-3' } }] };
  assert(lectureFits(lecture, 45) && !lectureFits(lecture, 44));
});

Deno.test('grade 6 integer quiz keeps 10 distinct questions, 3/4/3 levels and a single correct option', async () => {
  const input = validateQuickQuestionsInputPayload({
    sourceMode: 'manual_input', grade: '6', educationLevel: 'lower_secondary', subject: 'Toán',
    lessonTitle: 'Phép cộng và phép trừ số nguyên', questionType: 'mcq', questionCount: 10,
    cognitiveLevel: 'mixed', purpose: 'in_class_check',
    cognitiveDistribution: { recognition: 3, understanding: 4, application: 3 },
  });
  assert(input.ok);
  const schema = buildQuickQuestionsResponseSchema(input.data);
  const schemaItems = ((strictSchema(schema).properties as Record<string, Record<string, unknown>>).questions.items as Record<string, unknown>).properties;
  const questions = Array.from({ length: 10 }, (_, i) => ({
    ...Object.fromEntries(Object.keys(schemaItems as Record<string, unknown>).map((key) => [key, null])),
    type: 'mcq', cognitiveLevel: i < 3 ? 'recognition' : i < 7 ? 'understanding' : 'application',
    prompt: 'Tính ' + (i + 1) + ' - 10.',
    options: [i - 9, i - 8, i - 7, i - 6].map(String), correctAnswer: 'A', correctOptionIndex: 0,
    explanation: 'Trừ 10 là cộng với số đối của 10.', hint: 'Dùng trục số.',
  }));
  const output = await callOpenAi({ ...base, task: 'quick_questions.generate', schema }, async () =>
    Response.json(complete(JSON.stringify({ title: 'Số nguyên', teacherSummary: 'Ôn tập quy tắc dấu', questions }))));
  const source = { sourceMode: 'manual_input' as const, sourceMaterialId: null, sourceTitle: '', sourceSummary: '',
    sectionIds: [], weeklyPeriodKeys: [] };
  assert(validateAndNormalizeQuickQuestionsAiJson(output.parsed, input.data, source).ok);
  const repeated = [...questions.slice(0, 9), questions[0]];
  assert(!validateAndNormalizeQuickQuestionsAiJson({ title: 'Số nguyên', questions: repeated }, input.data, source).ok);
});
Deno.test('direct integer answers reject wrong or numerically duplicate choices', () => {
  const question = { type: 'mcq', prompt: 'Tính 4 − (−3).', options: ['-7', '1', '7', '4'], correctAnswer: 'C' };
  assert(checkIntegerAnswer(question) === true);
  assert(checkIntegerAnswer({ ...question, correctAnswer: 'B' }) === false);
  assert(checkIntegerAnswer({ ...question, options: ['-7', '+7', '7', '4'] }) === false);
  assert(checkIntegerAnswer({ type: 'short_answer', questionText: 'Tính (−6) × 7.', correctAnswer: '−42' }) === true);
  assert(checkIntegerAnswer({ ...question, prompt: 'Một thợ lặn ở độ sâu 4 m.' }) === null);
});
