import { assertEquals, assertMatch, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import {
  DEFAULT_GEMINI_MODEL,
  buildGeminiGenerateEndpoint,
  buildGeminiGenerationConfig,
  classifyGeminiHttpError,
  extractGeminiResponseText,
  resolveGeminiModel,
  sanitizeProviderErrorMessage,
} from './geminiConfig.ts';
import { normalizeAiJson, validateInputPayload } from './tasks/periodLessonTask.ts';
import { normalizeWeeklyAiJson, validateWeeklyInputPayload } from './tasks/weeklyLessonTask.ts';

Deno.test('resolveGeminiModel uses safe default gemini-3.5-flash-lite and rejects unsafe env values', () => {
  assertEquals(resolveGeminiModel(undefined), DEFAULT_GEMINI_MODEL);
  assertEquals(resolveGeminiModel(''), 'gemini-3.5-flash-lite');
  assertEquals(resolveGeminiModel('gemini-2.5-flash-lite'), 'gemini-2.5-flash-lite');
  assertEquals(resolveGeminiModel('gemini-3.5-flash-lite'), 'gemini-3.5-flash-lite');
  // Reject path traversal / injection attempts
  assertEquals(resolveGeminiModel('../evil?key=abc'), DEFAULT_GEMINI_MODEL);
  assertEquals(resolveGeminiModel('gemini 3 flash'), DEFAULT_GEMINI_MODEL);
});

Deno.test('buildGeminiGenerateEndpoint targets v1beta with URL-encoded key', () => {
  const url = buildGeminiGenerateEndpoint('gemini-3.5-flash-lite', 'test-key+123');
  assertEquals(
    url,
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=test-key%2B123'
  );
});

Deno.test('buildGeminiGenerationConfig adapts Gemini 3.x thinkingConfig vs Gemini 2.x sampling', () => {
  const g3 = buildGeminiGenerationConfig('gemini-3.5-flash-lite', 6144);
  assertEquals(g3.responseMimeType, 'application/json');
  assertEquals(g3.maxOutputTokens, 6144);
  assertEquals(g3.temperature, undefined);
  assertEquals(g3.topP, undefined);
  assertEquals((g3.thinkingConfig as Record<string, unknown>).thinkingLevel, 'MINIMAL');

  const g2 = buildGeminiGenerationConfig('gemini-2.5-flash-lite', 4096);
  assertEquals(g2.responseMimeType, 'application/json');
  assertEquals(g2.maxOutputTokens, 4096);
  assertEquals(g2.temperature, 0.3);
  assertEquals(g2.topP, 0.85);
});

Deno.test('extractGeminiResponseText skips Gemini 3 thought parts and extracts JSON cleanly', () => {
  const mockApiResponse = {
    candidates: [
      {
        finishReason: 'STOP',
        content: {
          parts: [
            { thought: true, text: 'Internal reasoning text should be ignored' },
            { text: '{"activities":[{"id":"act-1","title":"Khởi động"}]}' },
          ],
        },
      },
    ],
    usageMetadata: {
      promptTokenCount: 412,
      candidatesTokenCount: 1280,
    },
  };

  const extracted = extractGeminiResponseText(mockApiResponse);
  assertEquals(extracted.text, '{"activities":[{"id":"act-1","title":"Khởi động"}]}');
  assertEquals(extracted.inputTokens, 412);
  assertEquals(extracted.outputTokens, 1280);
  assertEquals(extracted.finishReason, 'STOP');
});

Deno.test('classifyGeminiHttpError handles 400/401/403/404/429/500/503 and redacts API keys', () => {
  const cases = [
    { status: 400, expectedHttp: 502 },
    { status: 401, expectedHttp: 502 },
    { status: 403, expectedHttp: 502 },
    { status: 404, expectedHttp: 502 },
    { status: 429, expectedHttp: 503 },
    { status: 500, expectedHttp: 503 },
    { status: 503, expectedHttp: 503 },
  ];

  for (const c of cases) {
    const body = JSON.stringify({
      error: {
        code: c.status,
        status: 'ERROR',
        message: `Failed for key=AIzaSySecret12345678901234567890 at models/gemini-2.5-flash`,
      },
    });
    const res = classifyGeminiHttpError(c.status, body);
    assertEquals(res.usageErrorCode, `AI_HTTP_${c.status}`);
    assertEquals(res.httpStatus, c.expectedHttp);
    assertEquals(res.clientErrorCode, 'AI_PROVIDER_ERROR');
    assertEquals(res.safeLogMessage.includes('AIzaSy'), false);
    assertStringIncludes(res.safeLogMessage, '[REDACTED]');
  }

  assertEquals(
    sanitizeProviderErrorMessage('Error with AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz123'),
    'Error with [REDACTED_KEY]'
  );
});

Deno.test('Mock end-to-end period and weekly lesson plan validation + JSON normalization', () => {
  const periodCheck = validateInputPayload({
    educationLevel: 'lower_secondary',
    grade: '6',
    subject: 'Toán học',
    lessonTitle: 'Cộng hai số nguyên',
    textbookSeries: 'Kết nối tri thức',
    periodCount: 1,
    periodDurationMinutes: 45,
    detailLevel: 'standard',
    teachingMethod: 'blended',
    includeInteractiveQuestions: true,
    includeConsolidationExercises: true,
  });
  assertEquals(periodCheck.ok, true);
  if (periodCheck.ok) {
    const normalized = normalizeAiJson(
      {
        activities: [{ id: 'act-1', stageKey: 'warm_up', title: 'Khởi động', durationMinutes: 5 }],
        postLessonReflection: 'Should be wiped',
      },
      periodCheck.data
    );
    assertEquals(normalized !== null, true);
    assertEquals(normalized?.postLessonReflection, '');
    assertEquals(normalized?.curriculumFramework, 'cv_5512_secondary');
  }

  const weeklyCheck = validateWeeklyInputPayload({
    educationLevel: 'lower_secondary',
    grade: '6',
    subject: 'Toán học',
    textbookSeries: 'Kết nối tri thức',
    academicYear: '2026-2027',
    semester: '1',
    weekNumber: 12,
    plannedPeriodCount: 3,
    defaultPeriodDurationMinutes: 45,
    lessons: [
      { id: 'l1', lessonTitle: 'Cộng hai số nguyên', periodCount: 2, durationMinutes: 45, focusContent: '', specialNotes: '' },
      { id: 'l2', lessonTitle: 'Luyện tập cộng số nguyên', periodCount: 1, durationMinutes: 45, focusContent: '', specialNotes: '' },
    ],
    detailLevel: 'standard',
    teachingMethod: 'blended',
  });
  assertEquals(weeklyCheck.ok, true);
  if (weeklyCheck.ok) {
    const weeklyNorm = normalizeWeeklyAiJson(
      {
        weeklyPeriods: [
          { periodNumber: 1, lessonTitle: 'Cộng hai số nguyên (Tiết 1)', durationMinutes: 45 },
          { periodNumber: 2, lessonTitle: 'Cộng hai số nguyên (Tiết 2)', durationMinutes: 45 },
          { periodNumber: 3, lessonTitle: 'Luyện tập cộng số nguyên', durationMinutes: 45 },
        ],
        postTeachingReflection: 'Should be wiped',
      },
      weeklyCheck.data
    );
    assertEquals(weeklyNorm !== null, true);
    assertEquals(weeklyNorm?.postTeachingReflection, '');
    assertMatch(String((weeklyNorm?.weeklyPeriods as Array<{ periodId: string }>)[0].periodId), /^per-/);
  }
});
