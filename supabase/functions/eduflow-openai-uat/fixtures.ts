import { asObject, type OpenAiModel, type OpenAiRequest } from '../_shared/ai/openai.ts';
import { prepareAuxiliary, validateAuxiliaryOutput } from '../ai-teaching-assistant/openAiTasks.ts';
import { buildLessonPlanPrompt, validateInputPayload } from '../ai-teaching-assistant/tasks/periodLessonTask.ts';
import { buildWeeklyLessonPlanPrompt, validateWeeklyInputPayload } from '../ai-teaching-assistant/tasks/weeklyLessonTask.ts';
import { buildLecturePrompt, validateLectureInputPayload } from '../ai-teaching-assistant/tasks/lectureTask.ts';
import {
  buildQuickQuestionsPrompt, buildQuickQuestionsResponseSchema, buildQuickQuestionRegeneratePrompt,
  buildQuickQuestionRegenerateResponseSchema, validateQuickQuestionRegeneratePayload,
  validateQuickQuestionsInputPayload, validateAndNormalizeQuickQuestionsAiJson, validateAndNormalizeRegeneratedQuestionAiJson,
  type VerifiedQuickQuestionSourceData,
} from '../ai-teaching-assistant/tasks/quickQuestionsTask.ts';
import {
  buildAssessmentPrompt, buildAssessmentResponseSchema, buildAssessmentRegeneratePrompt, buildAssessmentRegenerateResponseSchema,
  validateAssessmentGeneratePayload, validateAndNormalizeAssessmentAiJson, validateAssessmentRegeneratePayload,
  validateAndNormalizeRegeneratedAssessmentQuestion,
} from '../ai-teaching-assistant/tasks/assessmentTask.ts';
import {
  periodSchema, weeklySchema, lectureSchema, periodFits, weeklyFits, lectureFits,
} from '../ai-teaching-assistant/tasks/teachingSchemas.ts';
import { scoreFixture } from './ocrFixture.ts';

export const LUNA = 'gpt-6-luna';
export const TERRA = 'gpt-6.1-terra';
export const SOL = 'gpt-6.2-sol';
export const ASTRA = 'gpt-6.3-astra';

type Quality = Record<string, boolean | number>;
type Fixture = Pick<OpenAiRequest, 'task' | 'prompt' | 'schema' | 'image' | 'maxOutputTokens'> & {
  models: OpenAiModel[];
  assess: (raw: unknown) => { pass: boolean; checks: Quality };
};

const topic = 'Phép cộng và phép trừ số nguyên';
const common = { educationLevel: 'lower_secondary', grade: '6', subject: 'Toán', lessonTitle: topic };
const outcomes = 'Áp dụng quy tắc dấu, giải thích phép trừ là cộng với số đối, kiểm tra kết quả trên trục số.';
const examples = 'Dùng hai ví dụ đã xác minh, ghi rõ phép tính (-7) + 12 = 5 và 4 - (-3) = 7. Nêu lỗi nhầm dấu khi trừ số âm.';
export const arithmeticOnly = 'Để đối chiếu tự động, viết mỗi câu trắc nghiệm theo mẫu “Tính (a) + (b)” hoặc “Tính (a) - (b)” với a, b là số nguyên cụ thể, dùng dấu trừ ASCII. Dùng bốn đáp án là số nguyên và giải thích quy tắc dấu.';

function accepted<T>(result: { ok: true; data: T } | { ok: false; message: string }): T {
  if (!result.ok) throw new Error(result.message);
  return result.data;
}

function omitExample(prompt: string): string {
  const index = prompt.lastIndexOf('\nCẤU TRÚC JSON ');
  return index < 0 ? prompt : prompt.slice(0, index);
}

export function checkExamples(raw: unknown): number {
  const flat = JSON.stringify(raw).replace(/[−–]/g, '-').replace(/[\s()]/g, '');
  return Number(/-7\+12=5(?!\d)/.test(flat)) + Number(/4--3=(?:4\+3=)?7(?!\d)/.test(flat));
}

function mathScore(rows: Record<string, unknown>[]) {
  let correct = 0;
  let checkable = 0;
  for (const q of rows) {
    const stem = String(q.prompt ?? q.questionText ?? '').replace(/[−–]/g, '-');
    const match = /\((-?\d+)\)\s*([+-])\s*\((-?\d+)\)/.exec(stem);
    if (!match || !Array.isArray(q.options)) continue;
    const answerIndex = 'ABCD'.indexOf(String(q.correctAnswer ?? '').trim().toUpperCase());
    const answerText = String(q.options[answerIndex] ?? '').replace(/^[ABCD][.)]\s*/i, '').replace(/[−–]/g, '-').trim();
    if (!/^-?\d+$/.test(answerText)) continue;
    const actual = Number(match[1]) + (match[2] === '-' ? -Number(match[3]) : Number(match[3]));
    checkable++;
    if (Number(answerText) === actual) correct++;
  }
  return { correct, checkable };
}

const period = accepted(validateInputPayload({
  ...common, periodCount: 2, periodDurationMinutes: 45, requiredOutcomes: outcomes, additionalNotes: examples,
  includeInteractiveQuestions: true, includeConsolidationExercises: true,
}));
const weekly = accepted(validateWeeklyInputPayload({
  ...common, academicYear: '2026–2027', weekNumber: 12, plannedPeriodCount: 4,
  lessons: [
    { lessonTitle: 'Phép cộng số nguyên', periodCount: 2, durationMinutes: 45 },
    { lessonTitle: 'Phép trừ số nguyên', periodCount: 2, durationMinutes: 45 },
  ],
  requiredOutcomes: outcomes, additionalNotes: examples,
}));
const lecture = accepted(validateLectureInputPayload({
  ...common, durationMinutes: 45, durationMode: 'custom', objectives: outcomes, focusContent: examples,
}));
const lectureSource = {
  sourceMode: 'manual' as const, sourceMaterialId: null, sourceType: null, sourcePeriodId: null,
  sourcePeriodNumber: null, sourceTitle: null, sourceUpdatedAt: null, snapshot: null,
};
const quick = accepted(validateQuickQuestionsInputPayload({
  ...common, sourceMode: 'manual_input', purpose: 'in_class_check', questionType: 'mcq', questionCount: 10,
  cognitiveLevel: 'mixed', cognitiveDistribution: { recognition: 3, understanding: 4, application: 3 },
  keyContentSummary: outcomes, additionalNotes: arithmeticOnly,
}));
const quickSource: VerifiedQuickQuestionSourceData = {
  sourceMode: 'manual_input', sourceMaterialId: null, sourceTitle: '', sourceSummary: outcomes,
  sectionIds: [], weeklyPeriodKeys: [],
};
const bankPrompts = Array.from({ length: 18 }, (_, i) => 'Tính (' + (i + 1) + ') - (10).');
const assessment = accepted(validateAssessmentGeneratePayload({
  ...common, title: 'Kiểm tra Toán 6 · 20 câu · 45 phút · 10 điểm', topic, requiredOutcomes: outcomes,
  assessmentScope: topic, assessmentType: 'topic', generationMethod: 'hybrid',
  missingSlots: [{ topic, questionType: 'mcq', level: 'application', count: 2, pointsEach: 0.5 }],
  excludePrompts: bankPrompts, additionalNotes: arithmeticOnly,
}));
const assessmentSource = { sourceMaterialId: null, sourceTitle: null, sourceSnippet: outcomes };
const ocr = prepareAuxiliary('grading.read_score', { mode: 'table', image: scoreFixture })!;
const commentary = prepareAuxiliary('analytics.commentary', {
  scope: 'class', mode: 'score_benchmark', average: 7.1, counts: [2, 7, 13, 5, 3],
})!;
const previous = 'Tính (-7) + (12).';
const quickReplace = accepted(validateQuickQuestionRegeneratePayload({
  ...common, materialId: 'fixture', questionId: 'fixture-1', desiredType: 'mcq', desiredCognitiveLevel: 'understanding',
  currentQuestion: { prompt: previous, type: 'mcq', cognitiveLevel: 'understanding' },
  instruction: arithmeticOnly,
}));
const examReplace = accepted(validateAssessmentRegeneratePayload({
  ...common, examId: 'fixture', desiredType: 'mcq', desiredLevel: 'application', assessmentScope: topic,
  question: { questionText: previous, type: 'mcq', level: 'application', points: 0.5 },
  instruction: arithmeticOnly,
}));
const answerReview = prepareAuxiliary('assessment.review_answer', {
  questionText: 'Tính 4 - (-3).', options: ['4', '1', '7', '-7'], correctAnswer: 'B',
})!;
const hardAnswerReview = prepareAuxiliary('assessment.review_answer', {
  questionText: 'Một cấp số cộng có số hạng thứ 3 bằng 11 và tổng 8 số hạng đầu bằng 124. Số hạng thứ 12 bằng bao nhiêu?',
  options: ['35','38','41','44'], correctAnswer: 'C',
})!;

export const fixtures: Record<string, Fixture> = {
  period: {
    task: 'lesson_plan.generate_period', models: [LUNA, TERRA], maxOutputTokens: 4700,
    prompt: omitExample(buildLessonPlanPrompt(period)), schema: periodSchema,
    assess(raw) {
      const structure = periodFits(raw, 90);
      const mathExamples = checkExamples(raw);
      return { pass: structure && mathExamples === 2, checks: { structure, mathExamples, expectedExamples: 2 } };
    },
  },
  weekly: {
    task: 'lesson_plan.generate_weekly', models: [LUNA, TERRA], maxOutputTokens: 3600,
    prompt: omitExample(buildWeeklyLessonPlanPrompt(weekly)) +
      '\nThời lượng từng tiết: 45, 45, 45, 45 phút. Hai tiết đầu về phép cộng và hai tiết cuối về phép trừ.',
    schema: weeklySchema(4),
    assess(raw) {
      const structure = weeklyFits(raw, weekly);
      const periods = asObject(raw).weeklyPeriods;
      const sequence = Array.isArray(periods) && periods.slice(0, 2).every((p) => /cộng/i.test(String(p.lessonTitle))) &&
        periods.slice(2).every((p) => /trừ/i.test(String(p.lessonTitle)));
      const mathExamples = checkExamples(raw);
      return { pass: structure && sequence && mathExamples === 2, checks: { structure, sequence, mathExamples } };
    },
  },
  lecture: {
    task: 'lecture.generate', models: [TERRA, SOL], maxOutputTokens: 5000,
    prompt: omitExample(buildLecturePrompt(lecture, lectureSource)) +
      '\nTổng thời lượng mở đầu, mọi phần kiến thức và kết bài bằng đúng 45 phút.',
    schema: lectureSchema,
    assess(raw) {
      const structure = lectureFits(raw, 45, lecture.presentationOptions);
      const mathExamples = checkExamples(raw);
      return { pass: structure && mathExamples === 2, checks: { structure, mathExamples } };
    },
  },
  quiz: {
    task: 'quick_questions.generate', models: [LUNA, TERRA], maxOutputTokens: 3800,
    prompt: buildQuickQuestionsPrompt(quick, quickSource), schema: buildQuickQuestionsResponseSchema(quick),
    assess(raw) {
      const structure = validateAndNormalizeQuickQuestionsAiJson(raw, quick, quickSource).ok;
      const questions = asObject(raw).questions;
      const math = mathScore(Array.isArray(questions) ? questions : []);
      return { pass: structure && math.correct === 10, checks: { structure, expected: 10, ...math } };
    },
  },
  hybrid: {
    task: 'assessment.generate', models: [TERRA, SOL], maxOutputTokens: 2400,
    prompt: buildAssessmentPrompt(assessment, assessmentSource), schema: buildAssessmentResponseSchema(assessment),
    assess(raw) {
      const checked = validateAndNormalizeAssessmentAiJson(raw, assessment);
      const questions = asObject(raw).questions;
      const math = mathScore(Array.isArray(questions) ? questions : []);
      const complete = checked.ok && checked.questions.length + bankPrompts.length === 20 &&
        checked.questions.reduce((sum, q) => sum + Number(q.points), 9) === 10;
      return { pass: complete && math.correct === 2, checks: { structure: checked.ok, complete, expected: 2, ...math } };
    },
  },
  ocr: {
    task: 'grading.read_score', models: [LUNA, TERRA], maxOutputTokens: 400, ...ocr,
    assess(raw) {
      const structure = validateAuxiliaryOutput('grading.read_score', raw, true);
      const rows = asObject(raw).rows;
      const expected = [0, null, 8.5, 10];
      const correct = Array.isArray(rows) ? rows.filter((r) =>
        r.ordinal >= 1 && r.ordinal <= 4 && r.score === expected[r.ordinal - 1] &&
        r.state === (r.ordinal === 2 ? 'blank' : 'read')).length : 0;
      return { pass: structure && correct === 4 && Array.isArray(rows) && rows.length === 4, checks: { structure, correct, expected: 4 } };
    },
  },
  commentary: {
    task: 'analytics.commentary', models: [LUNA, TERRA], maxOutputTokens: 750, ...commentary,
    assess(raw) {
      const structure = validateAuxiliaryOutput('analytics.commentary', raw, false);
      return { pass: structure, checks: { structure } };
    },
  },
  quiz_replace: {
    task: 'quick_questions.regenerate_one', models: [LUNA, TERRA], maxOutputTokens: 1050,
    prompt: buildQuickQuestionRegeneratePrompt(quickReplace), schema: buildQuickQuestionRegenerateResponseSchema(quickReplace),
    assess(raw) {
      const structure = validateAndNormalizeRegeneratedQuestionAiJson(raw, quickReplace).ok;
      const question = asObject(asObject(raw).question);
      const math = mathScore([question]);
      const changed = question.prompt !== previous;
      return { pass: structure && changed && math.correct === 1, checks: { structure, changed, ...math } };
    },
  },
  exam_replace: {
    task: 'assessment.regenerate_question', models: [LUNA, TERRA], maxOutputTokens: 1050,
    prompt: buildAssessmentRegeneratePrompt(examReplace), schema: buildAssessmentRegenerateResponseSchema(examReplace),
    assess(raw) {
      const checked = validateAndNormalizeRegeneratedAssessmentQuestion(raw, examReplace);
      const question = checked.ok ? checked.question : {};
      const math = mathScore(checked.ok ? [question] : []);
      const changed = question.questionText !== previous;
      const pointsKept = question.points === examReplace.question.points;
      return { pass: checked.ok && changed && pointsKept && math.correct === 1,
        checks: { structure: checked.ok, changed, pointsKept, ...math } };
    },
  },
  answer_review: {
    task: 'assessment.review_answer', models: [TERRA, SOL], maxOutputTokens: 1050, ...answerReview,
    assess(raw) {
      const structure = validateAuxiliaryOutput('assessment.review_answer', raw, false);
      const data = asObject(raw);
      const correct = data.verdict === 'needs_review' && /(?:^|\D)7(?:$|\D)/.test(String(data.explanation));
      return { pass: structure && correct, checks: { structure, correct } };
    },
  },
  hard_review: {
    task: 'assessment.review_answer', models: [ASTRA], maxOutputTokens: 4096, ...hardAnswerReview,
    assess(raw) {
      const data = asObject(raw);
      const structure = validateAuxiliaryOutput('assessment.review_answer', raw, false);
      const explanation = String(data.explanation).replace(/[−–]/g, '-');
      // a3 = 11, mean of the first 8 terms = 15.5, common difference = 3, a12 = 38.
      const correct = data.verdict === 'needs_review' && /(?:^|\D)38(?:$|\D)/.test(explanation) &&
        /(?:d\s*=\s*3|công sai[^.\n\d]{0,12}3)(?!\d)/i.test(explanation);
      return { pass: structure && correct, checks: { structure, correct } };
    },
  },
};
