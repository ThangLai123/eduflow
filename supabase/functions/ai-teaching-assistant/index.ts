// ==============================================================================
// EDUFLOW V2 – SUPABASE EDGE FUNCTION: ai-teaching-assistant (AI GATEWAY)
// FILE: supabase/functions/ai-teaching-assistant/index.ts
// TASKS SUPPORTED:
//   1. lesson_plan.generate_period  (BASIC / PLUS – khung tham khảo CV 2345 & CV 5512)
//   2. lesson_plan.generate_weekly  (BASIC / PLUS – kế hoạch tuần CV 2345 & CV 5512)
//   3. lecture.generate             (PLUS – Trợ lý thuyết giảng AI có kiểm chứng nguồn)
//   4. quick_questions.generate     (PLUS – Trợ lý tạo câu hỏi hỏi đáp nhanh trên lớp)
//   5. quick_questions.regenerate_one (PLUS – Đổi 1 câu hỏi bằng AI, xem trước trước khi thay)
// ==============================================================================
// LUỒNG XỬ LÝ 17 BƯỚC CHUẨN BẢO MẬT:
//  1. Nhận request POST & kiểm tra CORS
//  2. Kiểm tra kích thước body (MAX_BODY_BYTES) & JSON hợp lệ
//  3. Xác thực Supabase JWT -> lấy authUserId trực tiếp từ token (KHÔNG tin client)
//  4. Validate taskType & requestId (UUID hợp lệ chống xử lý trùng)
//  5. Validate dữ liệu đầu vào theo module từng tác vụ (thư mục tasks/)
//  6. Kiểm tra cấu hình nhà cung cấp trước khi giữ chỗ hạn mức
//  7. Nếu `lecture.generate` có `sourceMaterialId`: kiểm tra quyền sở hữu giáo án nguồn
//     (`owner_user_id === authUserId`) và trích xuất đúng tiết nếu nguồn là kế hoạch tuần
//  8. Giải phóng nhẹ các bản ghi `reserved` quá hạn (`rpc_release_stale_ai_reservations`)
//  9. Kiểm tra quyền gói + giữ chỗ quota nguyên tử qua `rpc_reserve_ai_quota`
// 10. Xử lý Idempotency (`IDEMPOTENT_REPLAY` / `PREVIOUS_ATTEMPT_FAILED`)
// 11. Xây dựng Prompt an toàn (tách biệt dữ liệu tham khảo người dùng chống Prompt Injection)
// 12. Gọi nhà cung cấp với thời hạn và ngân sách theo tác vụ
// 13. Thẩm định & chuẩn hóa JSON đầu ra
// 14. Lưu bản nháp vào `public.teacher_materials`
// 15. Hoàn tất hoặc hoàn trả quota qua `rpc_finalize_ai_usage` ('succeeded' / 'refunded')
// 16. Trả kết quả có cấu trúc cho Frontend
// ==============================================================================

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { mapQuotaDenial } from '../_shared/quota/quotaReasons.ts';
import {
  buildLessonPlanPrompt,
  buildPeriodMetadata,
  normalizeAiJson,
  validateInputPayload,
  type LessonPlanInputPayload,
} from './tasks/periodLessonTask.ts';
import {
  buildWeeklyLessonPlanPrompt,
  buildWeeklyMetadata,
  normalizeWeeklyAiJson,
  validateWeeklyInputPayload,
  type WeeklyPlanInputPayload,
} from './tasks/weeklyLessonTask.ts';
import {
  buildLectureMetadata,
  buildLecturePrompt,
  normalizeLectureAiJson,
  validateLectureInputPayload,
  verifyAndExtractLectureSource,
  type LectureInputPayload,
  type VerifiedLectureSourceData,
} from './tasks/lectureTask.ts';
import {
  buildQuickQuestionRegeneratePrompt,
  buildQuickQuestionRegenerateResponseSchema,
  buildQuickQuestionsMetadata,
  buildQuickQuestionsPrompt,
  buildQuickQuestionsResponseSchema,
  computeQuickQuestionInputHash,
  validateAndNormalizeQuickQuestionsAiJson,
  validateAndNormalizeRegeneratedQuestionAiJson,
  validateQuickQuestionRegeneratePayload,
  validateQuickQuestionsInputPayload,
  verifyAndExtractQuickQuestionSource,
  type QuickQuestionRegeneratePayload,
  type QuickQuestionsInputPayload,
  type VerifiedQuickQuestionSourceData,
} from './tasks/quickQuestionsTask.ts';
import {
  buildAssessmentPrompt,
  buildAssessmentRegeneratePrompt,
  buildAssessmentRegenerateResponseSchema,
  buildAssessmentResponseSchema,
  computeAssessmentInputHash,
  validateAndNormalizeAssessmentAiJson,
  validateAndNormalizeRegeneratedAssessmentQuestion,
  validateAssessmentGeneratePayload,
  validateAssessmentRegeneratePayload,
  verifyAndExtractAssessmentSource,
  type AssessmentGenerateInputPayload,
  type AssessmentRegenerateInputPayload,
  type VerifiedAssessmentSource,
} from './tasks/assessmentTask.ts';

import {
  buildGeminiGenerateEndpoint,
  buildGeminiGenerationConfig,
  classifyGeminiHttpError,
  extractGeminiResponseText,
  extractJsonObjectText,
  resolveGeminiModel,
} from './geminiConfig.ts';
import { applyCompactOpenAiOutput, OpenAiError, openAiMessage, type OpenAiTask } from '../_shared/ai/openai.ts';
import { checkIntegerAnswer } from './tasks/integerAnswers.ts';
import {
  auxiliaryFeatures, replyWithAiStatus, resolveOpenAiRequest, runAuxiliaryTask, runBudgetedOpenAi, selectedProvider,
} from './openAiTasks.ts';
import {
  compactPeriodSchedule, expectedWeeklyDurations, lectureFits, lectureSchema, matchesPeriodSchedule,
  periodFits, periodSchedulePrompt, periodSchema, weeklyFits, weeklySchema,
} from './tasks/teachingSchemas.ts';

const FEATURE_CODE_PERIOD_LESSON_PLAN = 'lesson_plan.create_period';
const FEATURE_CODE_WEEKLY_LESSON_PLAN = 'lesson_plan.create_weekly';
const FEATURE_CODE_LECTURE_GENERATE = 'lecture.generate';
const FEATURE_CODE_QUICK_QUESTIONS = 'quick_questions.generate';
const FEATURE_CODE_ASSESSMENT = 'assessment.generate';

const TASK_GENERATE_PERIOD = 'lesson_plan.generate_period';
const TASK_GENERATE_WEEKLY = 'lesson_plan.generate_weekly';
const TASK_GENERATE_LECTURE = 'lecture.generate';
const TASK_GENERATE_QUICK_QUESTIONS = 'quick_questions.generate';
const TASK_REGENERATE_ONE_QUICK_QUESTION = 'quick_questions.regenerate_one';
const TASK_GENERATE_ASSESSMENT = 'assessment.generate';
const TASK_REGENERATE_ASSESSMENT_QUESTION = 'assessment.regenerate_question';

const MAX_BODY_BYTES = 56 * 1024;
const MAX_VISION_BODY_BYTES = 420 * 1024;
const AI_TIMEOUT_MS = 45_000;
const GEMINI_MODEL = resolveGeminiModel(Deno.env.get('GEMINI_MODEL'));
const AI_MAX_OUTPUT_TOKENS = 6144;
const AI_WEEKLY_MAX_OUTPUT_TOKENS = 8192;
const AI_LECTURE_MAX_OUTPUT_TOKENS = 6144;
const AI_QUICK_QUESTIONS_MAX_OUTPUT_TOKENS = 6144;
const AI_ASSESSMENT_MAX_OUTPUT_TOKENS = 6144;

// Chính sách đơn vị quota có thể cấu hình qua ENV mà không thay đổi hạn mức gốc của BASIC/PLUS
const WEEKLY_QUOTA_UNITS = Math.max(1, Number(Deno.env.get('WEEKLY_PLAN_QUOTA_UNITS') || 1));
const LECTURE_QUOTA_UNITS = Math.max(1, Number(Deno.env.get('LECTURE_QUOTA_UNITS') || 1));
const QUICK_QUESTIONS_QUOTA_UNITS = Math.max(
  1,
  Number(Deno.env.get('QUICK_QUESTIONS_QUOTA_UNITS') || 1)
);
const QUICK_QUESTION_REGEN_QUOTA_UNITS = Math.max(
  1,
  Number(Deno.env.get('QUICK_QUESTION_REGEN_QUOTA_UNITS') || 1)
);
const ASSESSMENT_BASE_QUOTA_UNITS = Math.max(
  1,
  Number(Deno.env.get('ASSESSMENT_BASE_QUOTA_UNITS') || 1)
);
const ASSESSMENT_REGEN_QUOTA_UNITS = Math.max(
  1,
  Number(Deno.env.get('ASSESSMENT_REGEN_QUOTA_UNITS') || 1)
);

function buildCorsHeaders(origin: string | null): Record<string, string> {
  const allowedRaw = Deno.env.get('ALLOWED_ORIGINS') || '';
  const allowedList = allowedRaw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  let allowOrigin = '*';
  if (allowedList.length > 0 && origin && allowedList.includes(origin)) {
    allowOrigin = origin;
  } else if (allowedList.length > 0) {
    allowOrigin = allowedList[0];
  } else if (origin) {
    allowOrigin = origin;
  }

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
    'Content-Type': 'application/json; charset=utf-8',
  };
}

function jsonResponse(
  status: number,
  payload: Record<string, unknown>,
  corsHeaders: Record<string, string>
): Response {
  return new Response(JSON.stringify(payload), { status, headers: corsHeaders });
}

function isUuid(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
  );
}

serve(async (req) => {
  const requestStartedAt = Date.now();
  const corsHeaders = buildCorsHeaders(req.headers.get('origin'));

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse(
      405,
      { success: false, errorCode: 'METHOD_NOT_ALLOWED', message: 'Chỉ hỗ trợ phương thức POST.' },
      corsHeaders
    );
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') || '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  const geminiApiKey = Deno.env.get('GEMINI_API_KEY') || Deno.env.get('GOOGLE_API_KEY') || '';

  if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
    return jsonResponse(
      500,
      {
        success: false,
        errorCode: 'SERVER_MISCONFIGURED',
        message: 'Thiếu cấu hình kết nối máy chủ Supabase.',
      },
      corsHeaders
    );
  }

  // 1. Đọc & giới hạn kích thước request body
  let bodyText = '';
  try {
    const reader = req.body?.getReader();
    const decoder = new TextDecoder();
    let bytes = 0;
    if (reader) {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > MAX_VISION_BODY_BYTES) {
          await reader.cancel();
          return jsonResponse(413, { success: false, errorCode: 'PAYLOAD_TOO_LARGE' }, corsHeaders);
        }
        bodyText += decoder.decode(value, { stream: true });
      }
      bodyText += decoder.decode();
    }
  } catch {
    return jsonResponse(
      400,
      { success: false, errorCode: 'INVALID_BODY', message: 'Không đọc được nội dung yêu cầu.' },
      corsHeaders
    );
  }
  if (bodyText === '') {
    return jsonResponse(
      413,
      {
        success: false,
        errorCode: 'PAYLOAD_TOO_LARGE',
        message: 'Yêu cầu AI cần có nội dung.',
      },
      corsHeaders
    );
  }

  let parsedBody: Record<string, unknown>;
  try {
    parsedBody = JSON.parse(bodyText);
    if (!parsedBody || typeof parsedBody !== 'object' || Array.isArray(parsedBody)) throw new Error('Invalid body shape');
  } catch {
    return jsonResponse(
      400,
      { success: false, errorCode: 'INVALID_JSON', message: 'Định dạng JSON yêu cầu không hợp lệ.' },
      corsHeaders
    );
  }

  // 2. Xác thực Supabase JWT -> lấy user_id từ token hợp lệ (KHÔNG tin client gửi user_id/planCode)
  const authHeader = req.headers.get('Authorization') || '';
  const jwt = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!jwt) {
    return jsonResponse(
      401,
      {
        success: false,
        errorCode: 'UNAUTHENTICATED',
        message: 'Vui lòng đăng nhập để sử dụng trợ lý AI.',
      },
      corsHeaders
    );
  }

  const authClient = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: `Bearer ${jwt}` } },
    auth: { persistSession: false },
  });

  const { data: userData, error: userErr } = await authClient.auth.getUser(jwt);
  if (userErr || !userData?.user?.id) {
    return jsonResponse(
      401,
      {
        success: false,
        errorCode: 'INVALID_JWT',
        message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.',
      },
      corsHeaders
    );
  }
  const authUserId = userData.user.id;

  // 3. Validate taskType, requestId và dữ liệu đầu vào
  const taskType = String(parsedBody.taskType || '');
  const requestId = parsedBody.requestId;
  const reply = (status: number, body: Record<string, unknown>) => jsonResponse(status, body, corsHeaders);
  const adminClient = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
  if (taskType !== 'grading.read_score' && new TextEncoder().encode(bodyText).length > MAX_BODY_BYTES) {
    return reply(413, { success: false, errorCode: 'PAYLOAD_TOO_LARGE', message: 'Dữ liệu gửi lên vượt giới hạn.' });
  }
  if (taskType === 'admin.ai_status') return replyWithAiStatus(authClient, adminClient, parsedBody.checkModels === true, reply);
  if (Object.hasOwn(auxiliaryFeatures, taskType)) {
    if (!isUuid(requestId)) return reply(400, { success: false, errorCode: 'INVALID_REQUEST_ID' });
    return runAuxiliaryTask({
      db: adminClient, uid: authUserId, requestId, task: taskType as keyof typeof auxiliaryFeatures,
      input: parsedBody.input, signal: req.signal, reply,
    });
  }

  const isPeriodTask = taskType === TASK_GENERATE_PERIOD;
  const isWeeklyTask = taskType === TASK_GENERATE_WEEKLY;
  const isLectureTask = taskType === TASK_GENERATE_LECTURE;
  const isQuickQuestionsTask = taskType === TASK_GENERATE_QUICK_QUESTIONS;
  const isQuickQuestionRegenTask = taskType === TASK_REGENERATE_ONE_QUICK_QUESTION;
  const isAssessmentTask = taskType === TASK_GENERATE_ASSESSMENT;
  const isAssessmentRegenTask = taskType === TASK_REGENERATE_ASSESSMENT_QUESTION;

  if (
    !isPeriodTask &&
    !isWeeklyTask &&
    !isLectureTask &&
    !isQuickQuestionsTask &&
    !isQuickQuestionRegenTask &&
    !isAssessmentTask &&
    !isAssessmentRegenTask
  ) {
    return jsonResponse(
      400,
      {
        success: false,
        errorCode: 'UNSUPPORTED_TASK',
        message: `Tác vụ '${taskType}' chưa được hỗ trợ trong hệ thống EduFlow V2.`,
      },
      corsHeaders
    );
  }

  if (!isUuid(requestId)) {
    return jsonResponse(
      400,
      {
        success: false,
        errorCode: 'INVALID_REQUEST_ID',
        message: 'requestId phải là UUID hợp lệ để chống xử lý trùng.',
      },
      corsHeaders
    );
  }

  let lessonInput: LessonPlanInputPayload | null = null;
  let weeklyInput: WeeklyPlanInputPayload | null = null;
  let lectureInput: LectureInputPayload | null = null;
  let quickQuestionsInput: QuickQuestionsInputPayload | null = null;
  let quickQuestionRegenInput: QuickQuestionRegeneratePayload | null = null;
  let assessmentInput: AssessmentGenerateInputPayload | null = null;
  let assessmentRegenInput: AssessmentRegenerateInputPayload | null = null;

  if (isPeriodTask) {
    const inputCheck = validateInputPayload(parsedBody.input);
    if (!inputCheck.ok) {
      return jsonResponse(
        400,
        { success: false, errorCode: 'INVALID_INPUT', message: inputCheck.message },
        corsHeaders
      );
    }
    lessonInput = inputCheck.data;
  } else if (isWeeklyTask) {
    const weeklyCheck = validateWeeklyInputPayload(parsedBody.input);
    if (!weeklyCheck.ok) {
      return jsonResponse(
        400,
        { success: false, errorCode: 'INVALID_INPUT', message: weeklyCheck.message },
        corsHeaders
      );
    }
    weeklyInput = weeklyCheck.data;
  } else if (isLectureTask) {
    const lectureCheck = validateLectureInputPayload(parsedBody.input);
    if (!lectureCheck.ok) {
      return jsonResponse(
        400,
        { success: false, errorCode: 'INVALID_INPUT', message: lectureCheck.message },
        corsHeaders
      );
    }
    lectureInput = lectureCheck.data;
  } else if (isQuickQuestionsTask) {
    const qqCheck = validateQuickQuestionsInputPayload(parsedBody.input);
    if (!qqCheck.ok) {
      return jsonResponse(
        400,
        { success: false, errorCode: 'INVALID_INPUT', message: qqCheck.message },
        corsHeaders
      );
    }
    quickQuestionsInput = qqCheck.data;
  } else if (isQuickQuestionRegenTask) {
    const regenCheck = validateQuickQuestionRegeneratePayload(parsedBody.input);
    if (!regenCheck.ok) {
      return jsonResponse(
        400,
        { success: false, errorCode: 'INVALID_INPUT', message: regenCheck.message },
        corsHeaders
      );
    }
    quickQuestionRegenInput = regenCheck.data;
  } else if (isAssessmentTask) {
    const assCheck = validateAssessmentGeneratePayload(parsedBody.input);
    if (!assCheck.ok) {
      return jsonResponse(
        400,
        { success: false, errorCode: 'INVALID_INPUT', message: assCheck.message },
        corsHeaders
      );
    }
    assessmentInput = assCheck.data;
  } else {
    const assRegenCheck = validateAssessmentRegeneratePayload(parsedBody.input);
    if (!assRegenCheck.ok) {
      return jsonResponse(
        400,
        { success: false, errorCode: 'INVALID_INPUT', message: assRegenCheck.message },
        corsHeaders
      );
    }
    assessmentRegenInput = assRegenCheck.data;
  }

  // 4. Kiểm tra API key phía server trước khi giữ chỗ quota
  const provider = selectedProvider();
  if ((provider !== 'gemini' && provider !== 'openai') || (provider === 'gemini' && !geminiApiKey)) {
    return jsonResponse(
      503,
      {
        success: false,
        errorCode: 'AI_NOT_CONFIGURED',
        message: 'Máy chủ AI đang chờ quản trị viên cấu hình.',
      },
      corsHeaders
    );
  }

  const openAiTask = taskType as OpenAiTask;
  let openAi;
  if (provider === 'openai') {
    try {
      openAi = await resolveOpenAiRequest(adminClient, openAiTask);
    } catch (error) {
      const failure = error instanceof OpenAiError ? error : new OpenAiError('AI_NOT_CONFIGURED', 503);
      return reply(failure.status, { success: false, errorCode: failure.code, message: openAiMessage(failure) });
    }
  }
  const AI_MODEL = openAi?.model ?? GEMINI_MODEL;

  // 5. Nếu tạo bài thuyết giảng từ giáo án đã lưu -> kiểm tra quyền sở hữu nguồn TRƯỚC KHI trừ quota
  let verifiedLectureSource: VerifiedLectureSourceData | null = null;
  if (isLectureTask && lectureInput) {
    const srcVerify = await verifyAndExtractLectureSource(adminClient, authUserId, lectureInput);
    if (!srcVerify.ok) {
      return jsonResponse(
        srcVerify.status,
        {
          success: false,
          errorCode: srcVerify.errorCode,
          message: srcVerify.message,
        },
        corsHeaders
      );
    }
    verifiedLectureSource = srcVerify.sourceData;
  }

  let verifiedQuickQuestionSource: VerifiedQuickQuestionSourceData | null = null;
  if (isQuickQuestionsTask && quickQuestionsInput) {
    const qqVerify = await verifyAndExtractQuickQuestionSource(
      adminClient,
      authUserId,
      quickQuestionsInput
    );
    if (!qqVerify.ok) {
      return jsonResponse(
        qqVerify.status,
        {
          success: false,
          errorCode: qqVerify.errorCode,
          message: qqVerify.message,
        },
        corsHeaders
      );
    }
    verifiedQuickQuestionSource = qqVerify.data;
  }

  let verifiedAssessmentSource: VerifiedAssessmentSource | null = null;
  if (isAssessmentTask && assessmentInput) {
    const assVerify = await verifyAndExtractAssessmentSource(
      adminClient,
      authUserId,
      assessmentInput
    );
    if (!assVerify.ok) {
      return jsonResponse(
        assVerify.status,
        {
          success: false,
          errorCode: assVerify.errorCode,
          message: assVerify.message,
        },
        corsHeaders
      );
    }
    verifiedAssessmentSource = assVerify.data;
  }

  const featureCode = isPeriodTask
    ? FEATURE_CODE_PERIOD_LESSON_PLAN
    : isWeeklyTask
    ? FEATURE_CODE_WEEKLY_LESSON_PLAN
    : isLectureTask
    ? FEATURE_CODE_LECTURE_GENERATE
    : isQuickQuestionsTask || isQuickQuestionRegenTask
    ? FEATURE_CODE_QUICK_QUESTIONS
    : FEATURE_CODE_ASSESSMENT;

  const materialType = isPeriodTask
    ? 'lesson_plan_period'
    : isWeeklyTask
    ? 'lesson_plan_weekly'
    : isLectureTask
    ? 'lecture_content'
    : isQuickQuestionsTask || isQuickQuestionRegenTask
    ? 'quick_questions'
    : 'ai_assessment';

  const assessmentAiQuestionCount = assessmentInput
    ? assessmentInput.missingSlots.reduce((s, m) => s + m.count, 0)
    : 0;
  const computedAssessmentUnits = Math.max(
    ASSESSMENT_BASE_QUOTA_UNITS,
    Math.ceil(assessmentAiQuestionCount / 15) * ASSESSMENT_BASE_QUOTA_UNITS
  );

  const quotaUnits = isPeriodTask
    ? 1
    : isWeeklyTask
    ? WEEKLY_QUOTA_UNITS
    : isLectureTask
    ? LECTURE_QUOTA_UNITS
    : isQuickQuestionsTask
    ? QUICK_QUESTIONS_QUOTA_UNITS
    : isQuickQuestionRegenTask
    ? QUICK_QUESTION_REGEN_QUOTA_UNITS
    : isAssessmentTask
    ? computedAssessmentUnits
    : ASSESSMENT_REGEN_QUOTA_UNITS;

  const reqGrade = isPeriodTask
    ? lessonInput!.grade
    : isWeeklyTask
    ? weeklyInput!.grade
    : isLectureTask
    ? lectureInput!.grade
    : isQuickQuestionsTask
    ? quickQuestionsInput!.grade
    : isQuickQuestionRegenTask
    ? quickQuestionRegenInput!.grade
    : isAssessmentTask
    ? assessmentInput!.grade
    : assessmentRegenInput!.grade;

  const reqSubject = isPeriodTask
    ? lessonInput!.subject
    : isWeeklyTask
    ? weeklyInput!.subject
    : isLectureTask
    ? lectureInput!.subject
    : isQuickQuestionsTask
    ? quickQuestionsInput!.subject
    : isQuickQuestionRegenTask
    ? quickQuestionRegenInput!.subject
    : isAssessmentTask
    ? assessmentInput!.subject
    : assessmentRegenInput!.subject;

  const requestInputHash =
    isQuickQuestionsTask || isQuickQuestionRegenTask
      ? await computeQuickQuestionInputHash(taskType, parsedBody.input)
      : isAssessmentTask || isAssessmentRegenTask
      ? await computeAssessmentInputHash(taskType, parsedBody.input)
      : openAi ? await computeQuickQuestionInputHash(taskType, parsedBody.input) : null;

  // 6. Giải phóng các bản ghi reserved bị treo quá 10 phút (nếu hàm có sẵn)
  try {
    await adminClient.rpc('rpc_release_stale_ai_reservations', {
      p_user_id: authUserId,
      p_stale_minutes: 10,
    });
  } catch {
    // Bỏ qua nếu hàm chưa được chạy trên môi trường hiện tại
  }

  // 7. Kiểm tra quyền gói + Giữ chỗ hạn mức nguyên tử qua rpc_reserve_ai_quota
  const quotaStartedAt = Date.now();
  const { data: reserveRows, error: reserveErr } = await adminClient.rpc('rpc_reserve_ai_quota', {
    p_user_id: authUserId,
    p_feature_code: featureCode,
    p_request_id: requestId,
    p_units: quotaUnits,
    p_metadata: {
      task_type: taskType,
      material_type: materialType,
      provider,
      model_name: AI_MODEL,
      grade: reqGrade,
      subject: reqSubject,
      quota_units: quotaUnits,
      source_material_id:
        verifiedLectureSource?.sourceMaterialId ??
        verifiedQuickQuestionSource?.sourceMaterialId ??
        null,
      ...(requestInputHash ? { input_hash: requestInputHash } : {}),
    },
  });
  const quotaLatencyMs = Date.now() - quotaStartedAt;

  if (reserveErr) {
    console.error('[ai-teaching-assistant] reserve error code:', reserveErr.code);
    return jsonResponse(
      500,
      {
        success: false,
        errorCode: 'QUOTA_CHECK_FAILED',
        message: 'Không thể kiểm tra quyền và hạn mức AI lúc này.',
      },
      corsHeaders
    );
  }

  const reserve = Array.isArray(reserveRows) ? reserveRows[0] : reserveRows;
  if (!reserve) {
    return jsonResponse(
      500,
      {
        success: false,
        errorCode: 'QUOTA_EMPTY_RESPONSE',
        message: 'Không nhận được kết quả kiểm tra hạn mức.',
      },
      corsHeaders
    );
  }

  // 8. Xử lý idempotent replay: kiểm tra lệch task/input và trả lại bản ghi đã tạo nếu hợp lệ
  if (reserve.reason_code === 'IDEMPOTENT_REPLAY') {
    if (requestInputHash) {
      const { data: existingUsage } = await adminClient
        .from('ai_usage')
        .select('metadata')
        .eq('user_id', authUserId)
        .eq('request_id', requestId)
        .maybeSingle();
      const prevMeta = (existingUsage?.metadata || {}) as Record<string, unknown>;
      if (
        (prevMeta.task_type && prevMeta.task_type !== taskType) ||
        (prevMeta.input_hash && prevMeta.input_hash !== requestInputHash)
      ) {
        return jsonResponse(
          409,
          {
            success: false,
            errorCode: 'IDEMPOTENCY_CONFLICT',
            message: 'requestId đã được sử dụng cho một yêu cầu AI khác.',
          },
          corsHeaders
        );
      }
    }

    if (!isQuickQuestionRegenTask && !isAssessmentTask && !isAssessmentRegenTask) {
      const { data: existingMat } = await adminClient
        .from('teacher_materials')
        .select('*')
        .eq('owner_user_id', authUserId)
        .eq('material_type', materialType)
        .filter('metadata->>source_request_id', 'eq', requestId)
        .maybeSingle();

      if (existingMat) {
        return jsonResponse(
          200,
          {
            success: true,
            idempotentReplay: true,
            material: existingMat,
          },
          corsHeaders
        );
      }
    }

    if (!reserve.allowed) {
      return jsonResponse(
        409,
        {
          success: false,
          errorCode: 'PREVIOUS_ATTEMPT_FAILED',
          message:
            'Lần tạo trước đã không thành công và lượt sử dụng đã được hoàn trả. Vui lòng bấm tạo lại.',
        },
        corsHeaders
      );
    }

    return jsonResponse(
      409,
      {
        success: false,
        errorCode: 'DUPLICATE_REQUEST_IN_PROGRESS',
        message:
          'Yêu cầu tạo học liệu này đang được xử lý. Vui lòng đợi trong giây lát hoặc kiểm tra kho cá nhân.',
      },
      corsHeaders
    );
  }

  if (!reserve.allowed) {
    if (reserve.reason_code === 'FEATURE_NOT_IN_PLAN') {
      return jsonResponse(
        403,
        {
          success: false,
          errorCode: 'FEATURE_LOCKED',
          message: isLectureTask
            ? 'Tính năng Trợ lý thuyết giảng AI dành riêng cho gói PLUS còn hiệu lực. Vui lòng nâng cấp lên gói PLUS để sử dụng.'
            : isQuickQuestionsTask || isQuickQuestionRegenTask
            ? 'Tính năng Trợ lý tạo câu hỏi hỏi đáp nhanh dành riêng cho gói PLUS còn hiệu lực. Vui lòng nâng cấp lên gói PLUS để sử dụng.'
            : isAssessmentTask || isAssessmentRegenTask
            ? 'Tính năng Tạo bài kiểm tra thông minh Hybrid dành riêng cho gói PLUS còn hiệu lực. Vui lòng nâng cấp lên gói PLUS để sử dụng.'
            : isPeriodTask
            ? 'Tính năng Tạo giáo án theo tiết bằng AI dành cho gói BASIC trở lên. Vui lòng nâng cấp gói để sử dụng.'
            : 'Tính năng Lập kế hoạch dạy học theo tuần bằng AI dành cho gói BASIC trở lên. Vui lòng nâng cấp gói để sử dụng.',
          effectivePlanCode: reserve.effective_plan_code,
        },
        corsHeaders
      );
    }
    if (reserve.reason_code === 'TRIAL_QUOTA_EXCEEDED') {
      return jsonResponse(
        429,
        {
          success: false,
          errorCode: 'TRIAL_QUOTA_EXCEEDED',
          message: `Bạn đã sử dụng hết hạn mức AI của gói PLUS dùng thử (${reserve.daily_used}/${reserve.daily_limit} lượt). Bạn có thể đăng ký gói BASIC hoặc PLUS để tiếp tục sử dụng AI.`,
        },
        corsHeaders
      );
    }
    if (
      reserve.reason_code === 'TRIAL_GLOBAL_BUDGET_EXCEEDED' ||
      reserve.reason_code === 'TRIAL_BUDGET_PAUSED'
    ) {
      return jsonResponse(
        429,
        {
          success: false,
          errorCode: reserve.reason_code,
          message:
            'Hạn mức AI dùng thử của hệ thống tạm thời đạt giới hạn bảo vệ. Bạn vẫn có thể sử dụng đầy đủ EduFlow FREE hoặc đăng ký BASIC/PLUS để dùng AI không gián đoạn.',
        },
        corsHeaders
      );
    }
    if (reserve.reason_code === 'DAILY_QUOTA_EXCEEDED') {
      return jsonResponse(
        429,
        {
          success: false,
          errorCode: 'DAILY_QUOTA_EXCEEDED',
          message: `Thầy/Cô đã sử dụng hết hạn mức AI trong ngày (${reserve.daily_used}/${reserve.daily_limit} lượt). Vui lòng thử lại vào ngày mai.`,
        },
        corsHeaders
      );
    }
    if (reserve.reason_code === 'MONTHLY_QUOTA_EXCEEDED') {
      return jsonResponse(
        429,
        {
          success: false,
          errorCode: 'MONTHLY_QUOTA_EXCEEDED',
          message: `Thầy/Cô đã sử dụng hết hạn mức AI trong tháng (${reserve.monthly_used}/${reserve.monthly_limit} lượt).`,
        },
        corsHeaders
      );
    }
    // Migration 17: quota nhóm, rate limit, giới hạn tác vụ đồng thời
    const quotaDenial = mapQuotaDenial(reserve);
    if (quotaDenial) {
      return jsonResponse(
        quotaDenial.status,
        { success: false, errorCode: quotaDenial.errorCode, message: quotaDenial.message },
        corsHeaders
      );
    }
    return jsonResponse(
      403,
      {
        success: false,
        errorCode: reserve.reason_code || 'ACCESS_DENIED',
        message: 'Không được phép thực hiện yêu cầu AI.',
      },
      corsHeaders
    );
  }

  let providerMetadata: Record<string, unknown> = { provider };
  const settleRpc = openAi ? 'rpc_settle_openai_usage' : 'rpc_finalize_ai_usage';
  const finalizeFailed = async (
    errorCode: string,
    status: 'failed' | 'refunded' = 'failed',
    extraMetadata?: Record<string, unknown>
  ) => {
    try {
      const { error } = await adminClient.rpc(settleRpc, {
        p_user_id: authUserId,
        p_request_id: requestId,
        p_final_status: status,
        p_metadata: {
          error_code: errorCode,
          model_name: AI_MODEL,
          task_type: taskType,
          quota_latency_ms: quotaLatencyMs,
          latency_ms: Date.now() - requestStartedAt,
          // Nhà cung cấp đã trả kết quả (đã phát sinh chi phí) nhưng EduFlow không dùng được:
          // vẫn hoàn lượt cho giáo viên, đồng thời đánh dấu để Admin đối soát chi phí thực.
          provider_cost_incurred: errorCode === 'AI_INVALID_JSON' || errorCode === 'DB_SAVE_FAILED',
          ...providerMetadata,
          ...(extraMetadata || {}),
        },
      });
      if (error) console.error('[ai-teaching-assistant] settle error:', error.code, requestId);
    } catch (finErr) {
      console.error('[ai-teaching-assistant] settle transport error:', requestId, finErr instanceof Error ? finErr.name : 'unknown');
    }
  };

  // 9. Xây dựng Prompt & gọi Gemini API phía server với timeout cứng 45s
  const startedMs = Date.now();
  const prompt = isPeriodTask
    ? buildLessonPlanPrompt(lessonInput!)
    : isWeeklyTask
    ? buildWeeklyLessonPlanPrompt(weeklyInput!)
    : isLectureTask
    ? buildLecturePrompt(lectureInput!, verifiedLectureSource!)
    : isQuickQuestionsTask
    ? buildQuickQuestionsPrompt(quickQuestionsInput!, verifiedQuickQuestionSource!)
    : isQuickQuestionRegenTask
    ? buildQuickQuestionRegeneratePrompt(quickQuestionRegenInput!)
    : isAssessmentTask
    ? buildAssessmentPrompt(assessmentInput!, verifiedAssessmentSource!)
    : buildAssessmentRegeneratePrompt(assessmentRegenInput!);

  const maxTokens = isPeriodTask
    ? AI_MAX_OUTPUT_TOKENS
    : isWeeklyTask
    ? AI_WEEKLY_MAX_OUTPUT_TOKENS
    : isLectureTask
    ? AI_LECTURE_MAX_OUTPUT_TOKENS
    : isQuickQuestionsTask
    ? AI_QUICK_QUESTIONS_MAX_OUTPUT_TOKENS
    : isAssessmentTask
    ? AI_ASSESSMENT_MAX_OUTPUT_TOKENS
    : 1536;

  const responseSchema = isQuickQuestionsTask
    ? buildQuickQuestionsResponseSchema(quickQuestionsInput!)
    : isQuickQuestionRegenTask
    ? buildQuickQuestionRegenerateResponseSchema(quickQuestionRegenInput!)
    : isAssessmentTask
    ? buildAssessmentResponseSchema(assessmentInput!)
    : isAssessmentRegenTask
    ? buildAssessmentRegenerateResponseSchema(assessmentRegenInput!)
    : undefined;

  let aiText = '';
  let structuredOutput: unknown;
  let inputTokens = 0;
  let outputTokens = 0;
  let finishReason = '';
  let requiredPeriodSchedule: number[] | null = null;

  try {
    if (openAi) {
      const schema = responseSchema ?? (isPeriodTask ? periodSchema
        : isWeeklyTask ? weeklySchema(weeklyInput!.plannedPeriodCount) : lectureSchema);
      const exampleStart = (isPeriodTask || isWeeklyTask || isLectureTask)
        ? prompt.lastIndexOf('\nCẤU TRÚC JSON ') : -1;
      let compactPrompt = exampleStart < 0 ? prompt : prompt.slice(0, exampleStart);
      if (weeklyInput) compactPrompt += '\nThời lượng cố định từng tiết theo thứ tự: ' + expectedWeeklyDurations(weeklyInput).join(', ') + ' phút.';
      if (lectureInput) compactPrompt += '\nTổng số phút mở đầu, tất cả phần kiến thức và kết bài phải bằng ' + lectureInput.durationMinutes + '.';
      const maxOutputTokens = openAi.maxOutputTokens;
      const timeoutMs = isQuickQuestionRegenTask || isAssessmentRegenTask ? 25_000 : 60_000;
      const compactAllowed = (lessonInput && lessonInput.periodCount <= 2 && Number.isInteger(lessonInput.periodDurationMinutes)) ||
        (lectureInput && lectureInput.durationMinutes <= 45);
      const useCompact = compactAllowed && Deno.env.get('OPENAI_COMPACT_TASKS')?.split(',').map((task) => task.trim()).includes(taskType);
      if (useCompact && lessonInput) {
        requiredPeriodSchedule = compactPeriodSchedule(lessonInput.periodCount, lessonInput.periodDurationMinutes);
        compactPrompt += periodSchedulePrompt(requiredPeriodSchedule);
      }
      if (useCompact) compactPrompt = applyCompactOpenAiOutput(openAiTask, compactPrompt, maxOutputTokens, timeoutMs).prompt;
      const output = await runBudgetedOpenAi(adminClient, authUserId, {
        ...openAi, prompt: compactPrompt, maxOutputTokens, timeoutMs, task: openAiTask, schema, requestId, signal: req.signal,
      });
      structuredOutput = output.parsed;
      aiText = output.text;
      inputTokens = output.metadata.input_tokens;
      outputTokens = output.metadata.output_tokens;
      finishReason = 'completed';
      providerMetadata = output.metadata;
    } else {
      const aiRes = await fetch(buildGeminiGenerateEndpoint(AI_MODEL, geminiApiKey), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.any([req.signal, AbortSignal.timeout(AI_TIMEOUT_MS)]),
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: buildGeminiGenerationConfig(AI_MODEL, maxTokens, responseSchema),
        }),
      });

      if (!aiRes.ok) {
        const rawErrBody = await aiRes.text().catch(() => '');
        const classified = classifyGeminiHttpError(aiRes.status, rawErrBody);
        console.error('[ai-teaching-assistant] Gemini HTTP error:', {
          requestId,
          taskType,
          model: AI_MODEL,
          status: aiRes.status,
          providerStatus: classified.providerStatus,
        });

        await finalizeFailed(classified.usageErrorCode, 'refunded', {
          provider_status: classified.providerStatus || null,
        });
        return jsonResponse(
          classified.httpStatus,
          {
            success: false,
            errorCode: classified.clientErrorCode,
            message: classified.clientMessage,
          },
          corsHeaders
        );
      }

      const aiData = await aiRes.json();
      const extracted = extractGeminiResponseText(aiData);
      aiText = extracted.text;
      inputTokens = extracted.inputTokens;
      outputTokens = extracted.outputTokens;
      finishReason = extracted.finishReason;
      providerMetadata = {
        provider: 'gemini', provider_latency_ms: Date.now() - startedMs,
        input_tokens: inputTokens, output_tokens: outputTokens, retry_count: 0,
      };
      if (!aiText) {
        console.error('[ai-teaching-assistant] Gemini returned empty text:', {
          requestId,
          taskType,
          model: AI_MODEL,
          finishReason,
          inputTokens,
          outputTokens,
        });
      }
    }
  } catch (err: unknown) {
    if (err instanceof OpenAiError) {
      await finalizeFailed(err.code, 'refunded', err.metadata);
      return reply(err.status, { success: false, errorCode: err.code, message: openAiMessage(err) });
    }
    const isAbort = err instanceof Error && ['AbortError', 'TimeoutError'].includes(err.name);
    await finalizeFailed(isAbort ? 'AI_TIMEOUT' : 'AI_NETWORK_ERROR', 'refunded');
    return jsonResponse(
      504,
      {
        success: false,
        errorCode: isAbort ? 'AI_TIMEOUT' : 'AI_NETWORK_ERROR',
        message: isAbort
          ? 'Quá thời gian chờ phản hồi từ AI (45 giây). Lượt sử dụng không bị trừ, Thầy/Cô hãy chọn mức độ ngắn gọn hơn hoặc thử lại.'
          : 'Không kết nối được tới máy chủ AI. Lượt sử dụng không bị trừ.',
      },
      corsHeaders
    );
  }

  // 10. Parse & thẩm định JSON đầu ra từ AI (ghi log chẩn đoán an toàn không chứa secret)
  let normalizedContent: Record<string, unknown> | null = null;
  let regeneratedQuestion: Record<string, unknown> | null = null;
  let assessmentQuestions: Record<string, unknown>[] | null = null;
  let validationReasonCode = '';
  let rawQuestionCount: number | undefined;

  try {
    const cleaned = openAi ? aiText : extractJsonObjectText(aiText);
    if (!cleaned) {
      validationReasonCode = 'EMPTY_AI_TEXT';
    } else {
      const parsedAi = openAi ? structuredOutput : JSON.parse(cleaned);
      if (isPeriodTask) {
        const lesson = lessonInput!;
        const norm = !openAi || (periodFits(parsedAi, lesson.periodCount * lesson.periodDurationMinutes) &&
          (!requiredPeriodSchedule || matchesPeriodSchedule(parsedAi, requiredPeriodSchedule)))
          ? normalizeAiJson(parsedAi, lesson) : null;
        normalizedContent = norm ? { ...norm, postLessonReflection: '' } : null;
        if (!normalizedContent) {
          validationReasonCode = 'PERIOD_SCHEMA_INVALID';
        }
      } else if (isWeeklyTask) {
        const norm = !openAi || weeklyFits(parsedAi, weeklyInput!)
          ? normalizeWeeklyAiJson(parsedAi, weeklyInput!) : null;
        normalizedContent = norm ? { ...norm, postTeachingReflection: '' } : null;
        if (!normalizedContent) {
          validationReasonCode = 'WEEKLY_SCHEMA_INVALID';
        }
      } else if (isLectureTask) {
        normalizedContent = !openAi || lectureFits(parsedAi, lectureInput!.durationMinutes, lectureInput!.presentationOptions)
          ? normalizeLectureAiJson(parsedAi, lectureInput!, verifiedLectureSource!) : null;
        if (!normalizedContent) {
          validationReasonCode = 'LECTURE_SCHEMA_INVALID';
        }
      } else if (isQuickQuestionsTask) {
        const qqRes = validateAndNormalizeQuickQuestionsAiJson(
          parsedAi,
          quickQuestionsInput!,
          verifiedQuickQuestionSource!
        );
        if (qqRes.ok) {
          if (openAi && Array.isArray(qqRes.data.questions) && qqRes.data.questions.some((question) => checkIntegerAnswer(question) === false)) {
            validationReasonCode = 'MATH_ANSWER_MISMATCH';
          } else normalizedContent = qqRes.data;
        } else {
          validationReasonCode = qqRes.reasonCode;
          rawQuestionCount = qqRes.rawCount;
        }
      } else if (isQuickQuestionRegenTask) {
        const regenRes = validateAndNormalizeRegeneratedQuestionAiJson(
          parsedAi,
          quickQuestionRegenInput!
        );
        if (regenRes.ok) {
          if (openAi && checkIntegerAnswer(regenRes.data) === false) validationReasonCode = 'MATH_ANSWER_MISMATCH';
          else regeneratedQuestion = regenRes.data;
        } else {
          validationReasonCode = regenRes.reasonCode;
        }
      } else if (isAssessmentTask) {
        const assessRes = validateAndNormalizeAssessmentAiJson(parsedAi, assessmentInput!);
        if (assessRes.ok) {
          if (openAi && assessRes.questions.some((question) => checkIntegerAnswer(question) === false)) validationReasonCode = 'MATH_ANSWER_MISMATCH';
          else assessmentQuestions = assessRes.questions;
        } else {
          validationReasonCode = assessRes.reasonCode;
          rawQuestionCount = assessRes.rawCount;
        }
      } else {
        const assessRegenRes = validateAndNormalizeRegeneratedAssessmentQuestion(
          parsedAi,
          assessmentRegenInput!
        );
        if (assessRegenRes.ok) {
          if (openAi && checkIntegerAnswer(assessRegenRes.question) === false) validationReasonCode = 'MATH_ANSWER_MISMATCH';
          else regeneratedQuestion = assessRegenRes.question;
        } else {
          validationReasonCode = assessRegenRes.reasonCode;
        }
      }
    }
  } catch {
    normalizedContent = null;
    regeneratedQuestion = null;
    assessmentQuestions = null;
    validationReasonCode = finishReason === 'MAX_TOKENS' ? 'JSON_TRUNCATED_MAX_TOKENS' : 'JSON_PARSE_ERROR';
  }

  const buildInvalidOutputDiagnostics = (): Record<string, unknown> => ({
    finish_reason: finishReason || null,
    input_tokens: inputTokens,
    output_tokens: outputTokens,
    ai_text_length: aiText.length,
    validation_reason: validationReasonCode || 'UNKNOWN_VALIDATION_ERROR',
    ...(rawQuestionCount !== undefined ? { raw_question_count: rawQuestionCount } : {}),
  });

  if (isAssessmentTask) {
    if (!assessmentQuestions) {
      const diag = buildInvalidOutputDiagnostics();
      console.error('[ai-teaching-assistant] AI output validation failed:', {
        requestId,
        taskType,
        model: AI_MODEL,
        ...diag,
      });
      await finalizeFailed('AI_INVALID_JSON', 'refunded', diag);
      return jsonResponse(
        502,
        {
          success: false,
          errorCode: 'AI_INVALID_OUTPUT',
          message:
            'AI trả về cấu trúc câu hỏi kiểm tra chưa khớp ma trận. Lượt sử dụng đã được hoàn trả.',
        },
        corsHeaders
      );
    }
    const latencyMs = Date.now() - requestStartedAt;
    const { data: settled, error: finErr } = await adminClient.rpc(settleRpc, {
      p_user_id: authUserId,
      p_request_id: requestId,
      p_final_status: 'succeeded',
      p_metadata: {
        ...providerMetadata,
        model_name: AI_MODEL,
        task_type: taskType,
        input_tokens: inputTokens,
        output_tokens: outputTokens,
        finish_reason: finishReason || null,
        quota_latency_ms: quotaLatencyMs,
        latency_ms: latencyMs,
        question_count: assessmentQuestions.length,
        source_material_id: verifiedAssessmentSource?.sourceMaterialId ?? null,
      },
    });
    if (finErr) {
      console.error('[ai-teaching-assistant] finalize error on assessment.generate:', finErr.code);
    }
    if (openAi && (finErr || settled !== true)) {
      return reply(503, { success: false, errorCode: 'AI_SETTLE_FAILED', message: 'Kết quả chưa được máy chủ xác nhận.' });
    }
    return jsonResponse(
      200,
      {
        success: true,
        questions: assessmentQuestions,
        quota: {
          dailyUsed: reserve.daily_used,
          dailyLimit: reserve.daily_limit,
          monthlyUsed: reserve.monthly_used,
          monthlyLimit: reserve.monthly_limit,
        },
      },
      corsHeaders
    );
  }

  if (isQuickQuestionRegenTask || isAssessmentRegenTask) {
    if (!regeneratedQuestion) {
      const diag = buildInvalidOutputDiagnostics();
      console.error('[ai-teaching-assistant] AI output validation failed:', {
        requestId,
        taskType,
        model: AI_MODEL,
        ...diag,
      });
      await finalizeFailed('AI_INVALID_JSON', 'refunded', diag);
      return jsonResponse(
        502,
        {
          success: false,
          errorCode: 'AI_INVALID_OUTPUT',
          message:
            'AI trả về câu hỏi thay thế chưa hợp lệ. Lượt sử dụng đã được hoàn trả, vui lòng thử lại.',
        },
        corsHeaders
      );
    }
    const latencyMs = Date.now() - requestStartedAt;
    const { data: settled, error: finErr } = await adminClient.rpc(settleRpc, {
      p_user_id: authUserId,
      p_request_id: requestId,
      p_final_status: 'succeeded',
      p_metadata: {
        ...providerMetadata,
        model_name: AI_MODEL,
        task_type: taskType,
        input_tokens: inputTokens,
        output_tokens: outputTokens,
        finish_reason: finishReason || null,
        quota_latency_ms: quotaLatencyMs,
        latency_ms: latencyMs,
        material_id: isQuickQuestionRegenTask
          ? quickQuestionRegenInput!.materialId
          : assessmentRegenInput!.examId,
        question_id: isQuickQuestionRegenTask
          ? quickQuestionRegenInput!.questionId
          : String(assessmentRegenInput!.question.id || ''),
      },
    });
    if (finErr) {
      console.error('[ai-teaching-assistant] finalize error on regenerate_one:', finErr.code);
    }
    if (openAi && (finErr || settled !== true)) {
      return reply(503, { success: false, errorCode: 'AI_SETTLE_FAILED', message: 'Kết quả chưa được máy chủ xác nhận.' });
    }
    return jsonResponse(
      200,
      {
        success: true,
        question: regeneratedQuestion,
        quota: {
          dailyUsed: reserve.daily_used,
          dailyLimit: reserve.daily_limit,
          monthlyUsed: reserve.monthly_used,
          monthlyLimit: reserve.monthly_limit,
        },
      },
      corsHeaders
    );
  }

  if (!normalizedContent) {
    const diag = buildInvalidOutputDiagnostics();
    console.error('[ai-teaching-assistant] AI output validation failed:', {
      requestId,
      taskType,
      model: AI_MODEL,
      ...diag,
    });
    await finalizeFailed('AI_INVALID_JSON', 'refunded', diag);
    return jsonResponse(
      502,
      {
        success: false,
        errorCode: 'AI_INVALID_OUTPUT',
        message:
          'AI trả về cấu trúc dữ liệu chưa hợp lệ. Lượt sử dụng đã được hoàn trả, vui lòng thử lại.',
      },
      corsHeaders
    );
  }

  // 11. Lưu bản nháp vào public.teacher_materials (dùng authUserId từ JWT)
  const savedTitle = isPeriodTask
    ? lessonInput!.lessonTitle
    : isWeeklyTask
    ? `Kế hoạch tuần ${weeklyInput!.weekNumber} – ${weeklyInput!.subject} Lớp ${weeklyInput!.grade}`
    : isLectureTask
    ? String(
        (normalizedContent.generalInfo as Record<string, unknown> | undefined)?.lectureTitle ||
          lectureInput!.lessonTitle
      )
    : String(normalizedContent.title || `Hỏi đáp nhanh – ${quickQuestionsInput!.lessonTitle}`);

  const materialMetadata = isPeriodTask
    ? buildPeriodMetadata(lessonInput!, requestId, AI_MODEL)
    : isWeeklyTask
    ? buildWeeklyMetadata(weeklyInput!, normalizedContent, requestId, AI_MODEL)
    : isLectureTask
    ? buildLectureMetadata(
        lectureInput!,
        verifiedLectureSource!,
        normalizedContent,
        requestId,
        AI_MODEL
      )
    : buildQuickQuestionsMetadata(
        quickQuestionsInput!,
        verifiedQuickQuestionSource!,
        normalizedContent,
        requestId,
        AI_MODEL
      );

  const usageMetadata = {
    ...providerMetadata,
    model_name: AI_MODEL,
    task_type: taskType,
    input_tokens: inputTokens,
    output_tokens: outputTokens,
    latency_ms: Date.now() - requestStartedAt,
    quota_latency_ms: quotaLatencyMs,
  };
  const saved = openAi ? await adminClient.rpc('rpc_save_openai_material', {
    p_user_id: authUserId, p_request_id: requestId, p_material_type: materialType, p_title: savedTitle,
    p_content: normalizedContent, p_material_metadata: materialMetadata, p_usage_metadata: usageMetadata,
  }) : await adminClient
    .from('teacher_materials')
    .insert({
      owner_user_id: authUserId,
      material_type: materialType,
      title: savedTitle.slice(0, 300),
      content: normalizedContent,
      status: 'draft',
      metadata: materialMetadata,
    })
    .select('*')
    .single();
  const { error: saveErr } = saved;
  const savedMaterial = Array.isArray(saved.data) ? saved.data[0] : saved.data;

  if (saveErr || !savedMaterial) {
    console.error('[ai-teaching-assistant] save teacher_materials failed:', saveErr?.code);
    await finalizeFailed('DB_SAVE_FAILED', 'refunded');
    return jsonResponse(
      500,
      {
        success: false,
        errorCode: 'SAVE_FAILED',
        message:
          'Không thể lưu tài liệu vào kho cá nhân. Lượt sử dụng đã được hoàn trả, vui lòng thử lại.',
      },
      corsHeaders
    );
  }

  // 12. Hoàn tất ghi nhận lượt AI thành công
  if (!openAi) {
    await adminClient.rpc(settleRpc, {
      p_user_id: authUserId, p_request_id: requestId, p_final_status: 'succeeded',
      p_metadata: { ...usageMetadata, material_id: savedMaterial.id },
    });
  }

  return jsonResponse(
    200,
    {
      success: true,
      material: savedMaterial,
      quota: {
        dailyUsed: reserve.daily_used,
        dailyLimit: reserve.daily_limit,
        monthlyUsed: reserve.monthly_used,
        monthlyLimit: reserve.monthly_limit,
      },
    },
    corsHeaders
  );
});
