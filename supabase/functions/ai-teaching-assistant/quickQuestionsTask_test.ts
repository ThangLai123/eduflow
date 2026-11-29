import { assertEquals, assertExists, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import {
  buildGeminiGenerationConfig,
  extractJsonObjectText,
} from './geminiConfig.ts';
import {
  buildQuickQuestionRegenerateResponseSchema,
  buildQuickQuestionsPrompt,
  buildQuickQuestionsResponseSchema,
  normalizeQuickQuestionsAiJson,
  validateAndNormalizeQuickQuestionsAiJson,
  validateAndNormalizeRegeneratedQuestionAiJson,
  validateQuickQuestionsInputPayload,
  verifyAndExtractQuickQuestionSource,
  type QuickQuestionPurpose,
  type QuickQuestionRequestedType,
  type QuickQuestionsInputPayload,
  type VerifiedQuickQuestionSourceData,
} from './tasks/quickQuestionsTask.ts';
import {
  buildAssessmentResponseSchema,
  validateAndNormalizeAssessmentAiJson,
  validateAssessmentGeneratePayload,
} from './tasks/assessmentTask.ts';

function makeVerifiedSource(summary = 'Cộng hai số nguyên cùng dấu và khác dấu'): VerifiedQuickQuestionSourceData {
  return {
    sourceMode: 'from_lesson_plan',
    sourceMaterialId: 'ce4d66c3-59d6-4c98-a7c2-17137d13231c',
    sourceTitle: 'Cộng hai số nguyên',
    sourceSummary: summary,
    sectionIds: [],
    weeklyPeriodKeys: [],
  };
}

function makeProductionConfigInput(
  overrides: Partial<QuickQuestionsInputPayload> = {}
): QuickQuestionsInputPayload {
  return {
    sourceMode: 'from_lesson_plan',
    sourceReference: {
      sourceMode: 'from_lesson_plan',
      lessonPlanId: 'ce4d66c3-59d6-4c98-a7c2-17137d13231c',
    },
    educationLevel: 'lower_secondary',
    grade: 'Lớp 6',
    subject: 'Toán học',
    textbookSeries: 'Kết nối tri thức với cuộc sống',
    lessonTitle: 'Cộng hai số nguyên',
    purpose: 'in_class_check',
    questionType: 'mixed',
    questionCount: 5,
    cognitiveLevel: 'mixed',
    cognitiveDistribution: { recognition: 2, understanding: 2, application: 1 },
    ...overrides,
  };
}

function assertNoUnsupportedGeminiSchemaKeywords(schema: unknown): void {
  const forbidden = new Set(['oneOf', 'anyOf', 'allOf', 'additionalProperties', '$schema']);
  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      if (forbidden.has(k)) {
        throw new Error(`Unsupported Gemini schema keyword found: ${k}`);
      }
      walk(v);
    }
  };
  walk(schema);
}

Deno.test('Structured Output config & extractJsonObjectText handle Gemini 3.5 Flash-Lite cleanly', () => {
  const input = makeProductionConfigInput();
  const schema = buildQuickQuestionsResponseSchema(input);
  assertNoUnsupportedGeminiSchemaKeywords(schema);

  const cfg = buildGeminiGenerationConfig('gemini-3.5-flash-lite', 6144, schema);
  assertEquals(cfg.responseMimeType, 'application/json');
  assertExists(cfg.responseSchema);
  assertEquals((cfg.thinkingConfig as Record<string, unknown>).thinkingLevel, 'MINIMAL');

  // Markdown fences & surrounding prose
  const fenced = '```json\n{"title":"A","questions":[]}\n```';
  assertEquals(JSON.parse(extractJsonObjectText(fenced)).title, 'A');

  const plainFenced = '```\n{"title":"B","questions":[]}\n```';
  assertEquals(JSON.parse(extractJsonObjectText(plainFenced)).title, 'B');

  const withProse = 'Dưới đây là JSON:\n{"title":"Toán {6}","questions":[]}\nChúc thầy cô dạy tốt!';
  assertEquals(JSON.parse(extractJsonObjectText(withProse)).title, 'Toán {6}');

  // Truncated JSON remains invalid JSON
  let parseFailed = false;
  try {
    JSON.parse(extractJsonObjectText('{"title":"Cut off","questions":[{"prompt":"abc"'));
  } catch {
    parseFailed = true;
  }
  assertEquals(parseFailed, true);
});

Deno.test('Production regression: 5 mixed questions (2 recognition, 2 understanding, 1 application) out-of-order + realistic Gemini quirks', () => {
  const input = makeProductionConfigInput();
  const mockGeminiOutput = {
    title: 'Hỏi đáp trong bài – Cộng hai số nguyên',
    teacherSummary: 'Dùng kiểm tra nhanh giữa tiết Toán 6.',
    questions: [
      // 1. application (out-of-order!) + MCQ with "A. " prefix + answer text
      {
        type: 'trắc nghiệm',
        cognitiveLevel: 'Vận dụng',
        prompt: 'Nhiệt độ buổi sáng là -3°C, buổi trưa tăng thêm 7°C. Nhiệt độ buổi trưa là bao nhiêu?',
        options: ['A. -10°C', 'B. -4°C', 'C. 4°C', 'D. 10°C'],
        correctAnswer: 'C. 4°C',
        explanation: '-3 + 7 = 4 (°C).',
      },
      // 2. recognition + true_false with boolean true
      {
        type: 'true_false',
        cognitiveLevel: 'recognition',
        prompt: 'Tổng của hai số nguyên âm luôn là một số nguyên âm.',
        correctAnswer: true,
        explanation: 'Khi cộng hai số nguyên âm, ta cộng hai phần số tự nhiên rồi đặt dấu trừ trước kết quả.',
      },
      // 3. understanding + short_answer with numeric answer
      {
        type: 'short_answer',
        cognitiveLevel: 'Thông hiểu',
        prompt: 'Tính giá trị của phép tính (-12) + 5.',
        correctAnswer: -7,
        acceptableAnswers: ['-7'],
        explanation: '(-12) + 5 = -(12 - 5) = -7.',
      },
      // 4. recognition + oral
      {
        type: 'oral',
        cognitiveLevel: 'Nhận biết',
        prompt: 'Muốn cộng hai số nguyên âm ta làm thế nào?',
        expectedAnswer: 'Cộng hai phần số tự nhiên của chúng rồi đặt dấu "-" trước kết quả.',
        followUpPrompt: 'Em hãy cho một ví dụ minh họa.',
        explanation: 'Quy tắc cộng hai số nguyên âm.',
      },
      // 5. understanding + open_ended
      {
        type: 'open_ended',
        cognitiveLevel: 'understanding',
        prompt: 'Vì sao tổng hai số đối nhau luôn bằng 0? Lấy ví dụ thực tế.',
        keyPoints: ['Hai số đối nhau có phần số tự nhiên bằng nhau và trái dấu', 'Ví dụ: nợ 5 nghìn và trả 5 nghìn'],
        sampleResponse: 'Hai số đối nhau có hiệu hai phần số tự nhiên bằng 0 nên tổng bằng 0.',
        explanation: 'Tính chất tổng hai số đối nhau.',
      },
    ],
  };

  const res = validateAndNormalizeQuickQuestionsAiJson(mockGeminiOutput, input, makeVerifiedSource());
  assertEquals(res.ok, true);
  if (res.ok) {
    const questions = res.data.questions as Record<string, unknown>[];
    assertEquals(questions.length, 5);
    assertEquals(questions[0].type, 'mcq');
    assertEquals(questions[0].cognitiveLevel, 'application');
    assertEquals(questions[0].options, ['-10°C', '-4°C', '4°C', '10°C']);
    assertEquals(questions[0].correctOptionIndex, 2);
    assertEquals(questions[0].correctAnswer, 'C');
    assertEquals(questions[1].correctAnswer, 'true');
    assertEquals(questions[2].correctAnswer, '-7');
  }
});

Deno.test('Source extraction fixes: from_lesson_plan reads title/content without "undefined", from_weekly_plan reads weeklyPeriods', async () => {
  const periodAdmin = {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: {
              id: 'ce4d66c3-59d6-4c98-a7c2-17137d13231c',
              owner_user_id: 'teacher-1',
              material_type: 'lesson_plan_period',
              title: 'Cộng hai số nguyên',
              content: {
                objectives: {
                  knowledge: ['Thực hiện được phép cộng hai số nguyên'],
                  requiredOutcomes: ['Vận dụng giải bài toán thực tế về nhiệt độ'],
                },
                activities: [
                  { title: 'Hoạt động 1: Khởi động', objective: 'Gợi mở số nguyên âm', content: 'Bài toán nhiệt độ' },
                  { title: 'Hoạt động 2: Hình thành kiến thức', content: 'Quy tắc cộng cùng dấu và khác dấu' },
                ],
              },
            },
            error: null,
          }),
        }),
      }),
    }),
  };

  const lpRes = await verifyAndExtractQuickQuestionSource(
    periodAdmin,
    'teacher-1',
    makeProductionConfigInput()
  );
  assertEquals(lpRes.ok, true);
  if (lpRes.ok) {
    assertEquals(lpRes.data.sourceSummary.includes('undefined'), false);
    assertStringIncludes(lpRes.data.sourceSummary, 'Hoạt động 1: Khởi động');
    assertStringIncludes(lpRes.data.sourceSummary, 'Thực hiện được phép cộng hai số nguyên');
  }

  const weeklyAdmin = {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: {
              id: '72e42570-c612-458f-8807-adfbe2905262',
              owner_user_id: 'teacher-1',
              material_type: 'lesson_plan_weekly',
              title: 'Kế hoạch tuần 12',
              content: {
                weeklyPeriods: [
                  {
                    periodId: 'per-1',
                    periodNumber: 1,
                    lessonTitle: 'Cộng hai số nguyên (Tiết 1)',
                    teachingContent: 'Cộng hai số nguyên cùng dấu',
                    assessment: 'Hỏi đáp nhanh',
                  },
                ],
              },
            },
            error: null,
          }),
        }),
      }),
    }),
  };

  const wpInput = makeProductionConfigInput({
    sourceMode: 'from_weekly_plan',
    sourceReference: {
      sourceMode: 'from_weekly_plan',
      weeklyPlanId: '72e42570-c612-458f-8807-adfbe2905262',
      weeklyPeriodKeys: ['per-1'],
    },
  });
  const wpRes = await verifyAndExtractQuickQuestionSource(weeklyAdmin, 'teacher-1', wpInput);
  assertEquals(wpRes.ok, true);
  if (wpRes.ok) {
    assertStringIncludes(wpRes.data.sourceSummary, 'Cộng hai số nguyên cùng dấu');
  }
});

Deno.test('All 5 purposes, all 6 question types, and counts 1/5/10/15/30 validate cleanly', () => {
  const purposes: QuickQuestionPurpose[] = [
    'warm_up',
    'review_previous',
    'in_class_check',
    'consolidation',
    'revision',
  ];
  const types: QuickQuestionRequestedType[] = [
    'mcq',
    'oral',
    'true_false',
    'short_answer',
    'open_ended',
    'mixed',
  ];

  for (const purpose of purposes) {
    const input = makeProductionConfigInput({
      sourceMode: 'manual_input',
      purpose,
      previousLessonTitle: purpose === 'review_previous' ? 'Tập hợp số nguyên' : undefined,
      questionCount: 1,
      questionType: 'oral',
      cognitiveLevel: 'recognition',
      cognitiveDistribution: undefined,
    });
    const prompt = buildQuickQuestionsPrompt(input, makeVerifiedSource('Nội dung mẫu'));
    assertStringIncludes(prompt, 'Cộng hai số nguyên');
    const schema = buildQuickQuestionsResponseSchema(input);
    assertNoUnsupportedGeminiSchemaKeywords(schema);
  }

  for (const qType of types) {
    const input = makeProductionConfigInput({
      sourceMode: 'manual_input',
      questionType: qType,
      questionCount: 1,
      cognitiveLevel: 'recognition',
      cognitiveDistribution: undefined,
    });
    const schema = buildQuickQuestionsResponseSchema(input);
    assertNoUnsupportedGeminiSchemaKeywords(schema);
  }

  for (const count of [1, 5, 10, 15, 30]) {
    const check = validateQuickQuestionsInputPayload({
      sourceMode: 'manual_input',
      educationLevel: 'lower_secondary',
      grade: 'Lớp 6',
      subject: 'Toán học',
      lessonTitle: 'Cộng hai số nguyên',
      purpose: 'revision',
      questionType: 'mcq',
      questionCount: count,
      cognitiveLevel: 'recognition',
    });
    assertEquals(check.ok, true);
    if (check.ok) {
      const questions = Array.from({ length: count }, (_, idx) => ({
        type: 'mcq',
        cognitiveLevel: 'recognition',
        prompt: `Câu hỏi số ${idx + 1}: Tính (-${idx + 1}) + (-1)?`,
        options: [`-${idx + 2}`, `-${idx}`, `${idx}`, `${idx + 2}`],
        correctOptionIndex: 0,
        correctAnswer: 'A',
        explanation: 'Cộng hai số nguyên âm.',
      }));
      const norm = normalizeQuickQuestionsAiJson(
        { title: 'Ôn tập', teacherSummary: 'Tóm tắt', questions },
        check.data,
        makeVerifiedSource()
      );
      assertExists(norm);
      assertEquals((norm.questions as unknown[]).length, count);
    }
  }
});

Deno.test('Strict rejection tests: NEVER weaken validation or invent missing answers', () => {
  const input = makeProductionConfigInput({
    questionCount: 2,
    questionType: 'mixed',
    cognitiveDistribution: { recognition: 1, understanding: 1, application: 0 },
  });

  // 1. Duplicate prompts rejected
  const dupRes = validateAndNormalizeQuickQuestionsAiJson(
    {
      questions: [
        { type: 'oral', cognitiveLevel: 'recognition', prompt: 'Tổng (-2) + (-3) bằng mấy?', expectedAnswer: '-5' },
        { type: 'oral', cognitiveLevel: 'understanding', prompt: 'Tổng (-2) + (-3) bằng mấy?', expectedAnswer: '-5' },
      ],
    },
    input,
    makeVerifiedSource()
  );
  assertEquals(dupRes.ok, false);
  if (!dupRes.ok) assertEquals(dupRes.reasonCode, 'DUPLICATE_QUESTION_PROMPT');

  // 2. Conflicting MCQ correctOptionIndex vs correctAnswer rejected
  const conflictRes = validateAndNormalizeQuickQuestionsAiJson(
    {
      questions: [
        {
          type: 'mcq',
          cognitiveLevel: 'recognition',
          prompt: 'Tính (-2) + (-3)',
          options: ['-5', '5', '-1', '1'],
          correctOptionIndex: 0,
          correctAnswer: 'B',
        },
        { type: 'oral', cognitiveLevel: 'understanding', prompt: 'Nêu quy tắc?', expectedAnswer: 'Cộng hai phần số tự nhiên.' },
      ],
    },
    input,
    makeVerifiedSource()
  );
  assertEquals(conflictRes.ok, false);
  if (!conflictRes.ok) assertEquals(conflictRes.reasonCode, 'MCQ_INVALID_CORRECT_ANSWER');

  // 3. Invalid cognitiveLevel enum rejected (NOT silently coerced to understanding!)
  const badEnumRes = validateAndNormalizeQuickQuestionsAiJson(
    {
      questions: [
        { type: 'oral', cognitiveLevel: 'super_hard_unknown', prompt: 'Câu 1', expectedAnswer: 'A' },
        { type: 'oral', cognitiveLevel: 'understanding', prompt: 'Câu 2', expectedAnswer: 'B' },
      ],
    },
    input,
    makeVerifiedSource()
  );
  assertEquals(badEnumRes.ok, false);
  if (!badEnumRes.ok) assertEquals(badEnumRes.reasonCode, 'INVALID_COGNITIVE_LEVEL');

  // 4. Cognitive distribution mismatch rejected with exact counts in detail
  const wrongDistRes = validateAndNormalizeQuickQuestionsAiJson(
    {
      questions: [
        { type: 'oral', cognitiveLevel: 'recognition', prompt: 'Câu 1', expectedAnswer: 'A' },
        { type: 'oral', cognitiveLevel: 'recognition', prompt: 'Câu 2', expectedAnswer: 'B' },
      ],
    },
    input,
    makeVerifiedSource()
  );
  assertEquals(wrongDistRes.ok, false);
  if (!wrongDistRes.ok) assertEquals(wrongDistRes.reasonCode, 'COGNITIVE_DISTRIBUTION_MISMATCH');

  // 5. Missing answer rejected
  const missingAnsRes = validateAndNormalizeQuickQuestionsAiJson(
    {
      questions: [
        { type: 'short_answer', cognitiveLevel: 'recognition', prompt: 'Câu 1', correctAnswer: '' },
        { type: 'oral', cognitiveLevel: 'understanding', prompt: 'Câu 2', expectedAnswer: 'B' },
      ],
    },
    input,
    makeVerifiedSource()
  );
  assertEquals(missingAnsRes.ok, false);
  if (!missingAnsRes.ok) assertEquals(missingAnsRes.reasonCode, 'SHORT_ANSWER_MISSING_ANSWER');

  // 6. Regenerate one schema & desiredType mismatch rejected
  const regenSchema = buildQuickQuestionRegenerateResponseSchema({
    materialId: 'm1',
    questionId: 'q1',
    currentQuestion: { type: 'mcq', cognitiveLevel: 'recognition', prompt: 'Cũ' },
    lessonTitle: 'Cộng hai số nguyên',
    subject: 'Toán',
    grade: 'Lớp 6',
    educationLevel: 'lower_secondary',
    purpose: 'in_class_check',
    desiredType: 'true_false',
    desiredCognitiveLevel: 'understanding',
  });
  assertNoUnsupportedGeminiSchemaKeywords(regenSchema);

  const regenMismatch = validateAndNormalizeRegeneratedQuestionAiJson(
    { question: { type: 'oral', cognitiveLevel: 'understanding', prompt: 'Mới', expectedAnswer: 'OK' } },
    {
      materialId: 'm1',
      questionId: 'q1',
      currentQuestion: { type: 'mcq', cognitiveLevel: 'recognition', prompt: 'Cũ' },
      lessonTitle: 'Cộng hai số nguyên',
      subject: 'Toán',
      grade: 'Lớp 6',
      educationLevel: 'lower_secondary',
      purpose: 'in_class_check',
      desiredType: 'true_false',
    }
  );
  assertEquals(regenMismatch.ok, false);
  if (!regenMismatch.ok) assertEquals(regenMismatch.reasonCode, 'QUESTION_TYPE_MISMATCH');
});

Deno.test('Assessment task: multiset slot matching accepts out-of-order valid questions & preserves pointsEach', () => {
  const payloadRes = validateAssessmentGeneratePayload({
    title: 'Kiểm tra 15 phút Cộng trừ số nguyên',
    educationLevel: 'lower_secondary',
    grade: 'Lớp 6',
    subject: 'Toán học',
    assessmentType: 'min_15',
    generationMethod: 'hybrid',
    missingSlots: [
      { topic: 'Cộng số nguyên', questionType: 'mcq', level: 'recognition', count: 1, pointsEach: 0.5 },
      { topic: 'Trừ số nguyên', questionType: 'short_answer', level: 'understanding', count: 1, pointsEach: 1.0 },
      { topic: 'Vận dụng thực tế', questionType: 'essay', level: 'application', count: 1, pointsEach: 2.5 },
    ],
  });
  assertEquals(payloadRes.ok, true);
  if (!payloadRes.ok) return;

  const schema = buildAssessmentResponseSchema(payloadRes.data);
  assertNoUnsupportedGeminiSchemaKeywords(schema);

  // Return in REVERSE order compared to missingSlots -> multiset matching MUST accept and preserve slot points!
  const res = validateAndNormalizeAssessmentAiJson(
    {
      questions: [
        {
          type: 'essay',
          level: 'application',
          questionText: 'Một tàu ngầm ở độ sâu -120m, sau đó nổi lên 45m. Tìm độ sâu mới.',
          correctAnswer: '-75m',
          solutionExplanation: '(-120) + 45 = -75 (m).',
          answerRubric: { steps: [{ description: 'Viết phép tính và tính đúng -75m', points: 2.5 }] },
        },
        {
          type: 'short_answer',
          level: 'understanding',
          questionText: 'Tính (-8) - (-3).',
          correctAnswer: '-5',
          solutionExplanation: '(-8) + 3 = -5.',
        },
        {
          type: 'mcq',
          level: 'recognition',
          questionText: 'Kết quả của (-4) + (-6) là?',
          options: ['A. -10', 'B. -2', 'C. 2', 'D. 10'],
          correctAnswer: 'A. -10',
          solutionExplanation: 'Cộng hai số nguyên âm.',
        },
      ],
    },
    payloadRes.data
  );

  assertEquals(res.ok, true);
  if (res.ok) {
    assertEquals(res.questions.length, 3);
    assertEquals(res.questions[0].points, 2.5);
    assertEquals(res.questions[1].points, 1.0);
    assertEquals(res.questions[2].points, 0.5);
    assertEquals(res.questions[2].correctAnswer, 'A');
  }
});
