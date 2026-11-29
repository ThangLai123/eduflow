import type { SupabaseClient, User } from '@supabase/supabase-js';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import type {
  ExamQuestion,
  GeneratedExam,
  QuestionBankItem,
} from '../types';
import type { TeacherLessonPlanMaterial } from '../types/lessonPlan';
import type { TeacherWeeklyLessonPlanMaterial } from '../types/weeklyLessonPlan';
import type { TeacherLectureMaterial } from '../types/lectureContent';
import type { QuickQuestionItem, TeacherQuickQuestionsMaterial } from '../types/quickQuestions';
import {
  ASSESSMENT_MAX_AI_QUESTIONS_PER_REQUEST,
  type AssessmentGenerationConfig,
  type AssessmentRegenerateQuestionInput,
  type HybridBankSelectionResult,
  type MatrixSlotRequirement,
} from '../types/assessment';
import {
  buildMatrixSlotRequirements,
  computeActualExamMatrix,
  distributePointsEvenly,
  formatScoreClean,
  selectBankQuestionsForMatrix,
} from '../utils/assessmentMatrix';
import { validateAssessmentConfig } from '../utils/assessmentValidator';
import { createClientRequestId } from './lessonPlanService';
import { isValidUuid } from './subscriptionService';
import { fetchPersonalQuestions, fetchSharedQuestions } from './sharedQuestionBankService';
import { ensureValidUuid } from './examStorageService';

// ==============================================================================
// EDUFLOW V2 – PHASE 04C – SMART ASSESSMENT SERVICE (GÓI PLUS)
// ==============================================================================
// - Hỗ trợ 3 phương thức: bank_only (0 AI), ai_only, và hybrid (ưu tiên ngân hàng,
//   chỉ gọi AI tạo phần còn thiếu).
// - Đề kiểm tra được lưu bền vững vào `public.exam_sets` (nguồn dữ liệu chính thống
//   duy nhất của EduFlow, giữ nguyên toàn bộ snapshot và tương thích đề V1).
// - Mọi tác vụ AI đi qua Edge Function `ai-teaching-assistant` với feature code
//   `assessment.generate`.
// ==============================================================================

export type SmartAssessmentErrorCode =
  | 'INVALID_INPUT'
  | 'UNAUTHENTICATED'
  | 'DEMO_ACCOUNT'
  | 'SUPABASE_NOT_CONFIGURED'
  | 'FEATURE_LOCKED'
  | 'BANK_INSUFFICIENT'
  | 'SOURCE_NOT_FOUND'
  | 'SOURCE_FORBIDDEN'
  | 'INVALID_SOURCE_PERIOD'
  | 'DAILY_QUOTA_EXCEEDED'
  | 'MONTHLY_QUOTA_EXCEEDED'
  | 'AI_NOT_CONFIGURED'
  | 'AI_TIMEOUT'
  | 'AI_INVALID_OUTPUT'
  | 'AI_PROVIDER_ERROR'
  | 'DUPLICATE_REQUEST_IN_PROGRESS'
  | 'IDEMPOTENCY_CONFLICT'
  | 'PREVIOUS_ATTEMPT_FAILED'
  | 'NETWORK_ERROR'
  | 'UNKNOWN_ERROR';

export type SmartAssessmentResult<T> =
  | { ok: true; data: T; aiCalled: boolean; bankSummary?: HybridBankSelectionResult }
  | {
      ok: false;
      errorCode: SmartAssessmentErrorCode;
      message: string;
      bankSummary?: HybridBankSelectionResult;
      partialBankQuestions?: ExamQuestion[];
    };

export function extractAssessmentSourcePrefill(params:
  | { mode: 'from_lesson_plan'; lessonPlan: TeacherLessonPlanMaterial }
  | { mode: 'from_weekly_plan'; weeklyPlan: TeacherWeeklyLessonPlanMaterial; periodIds?: string[] }
  | {
      mode: 'from_lecture';
      lecture: TeacherLectureMaterial;
      sectionIds?: string[];
    }
  | {
      mode: 'from_quick_questions';
      quickQuestions: TeacherQuickQuestionsMaterial;
      selectedQuestionIds?: string[];
    }
): Partial<AssessmentGenerationConfig> {
  if (params.mode === 'from_lesson_plan') {
    const lp = params.lessonPlan;
    const g = lp.content?.generalInfo;
    const obj = lp.content?.objectives;
    const outcomes = [...(obj?.knowledge || []), ...(obj?.requiredOutcomes || [])]
      .filter(Boolean)
      .join('; ');
    const scope = (lp.content?.activities || [])
      .map((a) => `${a.title}: ${a.objective || a.content || ''}`.trim())
      .filter(Boolean)
      .join('\n');

    return {
      educationLevel: lp.metadata?.education_level || g?.educationLevel || 'lower_secondary',
      grade: lp.metadata?.grade || g?.grade || '',
      subject: lp.metadata?.subject || g?.subject || '',
      textbookSeries: lp.metadata?.textbook || g?.textbookSeries || '',
      lessonTitle: g?.lessonTitle || lp.title,
      topic: g?.lessonTitle || lp.title,
      requiredOutcomes: outcomes,
      assessmentScope: scope,
      sourceReference: {
        sourceMode: 'from_lesson_plan',
        sourceMaterialId: lp.id,
        sourceMaterialType: 'lesson_plan_period',
        sourceTitle: lp.title,
        sourceUpdatedAt: lp.updatedAt,
      },
    };
  }

  if (params.mode === 'from_weekly_plan') {
    const wp = params.weeklyPlan;
    const allPeriods = wp.content?.weeklyPeriods || [];
    const chosenIds =
      params.periodIds && params.periodIds.length > 0
        ? params.periodIds
        : allPeriods.length > 0
          ? [allPeriods[0].periodId]
          : [];
    const matched = allPeriods.filter((p) => chosenIds.includes(p.periodId));

    return {
      educationLevel: wp.metadata?.education_level || wp.content?.educationLevel || 'lower_secondary',
      grade: wp.metadata?.grade || wp.content?.grade || '',
      subject: wp.metadata?.subject || wp.content?.subject || '',
      textbookSeries: wp.metadata?.textbook || wp.content?.textbookSeries || '',
      lessonTitle: matched.map((p) => `Tiết ${p.periodNumber}: ${p.lessonTitle}`).join(' | ') || wp.title,
      topic: matched.map((p) => p.lessonTitle).join(', ') || wp.title,
      requiredOutcomes: matched.flatMap((p) => p.learningObjectives || []).join('; '),
      assessmentScope: matched
        .map((p) => `Tiết ${p.periodNumber} (${p.lessonTitle}): ${p.teachingContent || ''}`)
        .join('\n'),
      sourceReference: {
        sourceMode: 'from_weekly_plan',
        sourceMaterialId: wp.id,
        sourceMaterialType: 'lesson_plan_weekly',
        sourceTitle: wp.title,
        sourceUpdatedAt: wp.updatedAt,
        weeklyPeriodIds: chosenIds,
      },
    };
  }

  if (params.mode === 'from_lecture') {
    const lec = params.lecture;
    const g = lec.content?.generalInfo;
    const allSections = lec.content?.sections || [];
    const chosenIds =
      params.sectionIds && params.sectionIds.length > 0
        ? params.sectionIds
        : allSections.map((s) => s.sectionId);
    const matched = allSections.filter((s) => chosenIds.includes(s.sectionId));

    return {
      educationLevel: lec.metadata?.education_level || g?.educationLevel || 'lower_secondary',
      grade: lec.metadata?.grade || g?.grade || '',
      subject: lec.metadata?.subject || g?.subject || '',
      textbookSeries: lec.metadata?.textbook || g?.textbookSeries || '',
      lessonTitle: g?.lectureTitle || lec.title,
      topic: matched.map((s) => s.title).join(', ') || lec.title,
      requiredOutcomes: matched.flatMap((s) => s.coreKnowledge || []).join('; '),
      assessmentScope: matched.map((s) => `${s.title}: ${s.explanationContent}`).join('\n'),
      sourceReference: {
        sourceMode: 'from_lecture',
        sourceMaterialId: lec.id,
        sourceMaterialType: 'lecture_content',
        sourceTitle: lec.title,
        sourceUpdatedAt: lec.updatedAt,
        lectureSectionIds: chosenIds,
      },
    };
  }

  const qq = params.quickQuestions;
  const sc = qq.structured_content;
  const chosenIds =
    params.selectedQuestionIds && params.selectedQuestionIds.length > 0
      ? params.selectedQuestionIds
      : sc.questions.map((q) => q.id);

  return {
    educationLevel: sc.educationLevel,
    grade: sc.grade,
    subject: sc.subject,
    textbookSeries: sc.textbookSeries,
    lessonTitle: sc.lessonTitle,
    topic: sc.lessonTitle,
    assessmentScope: `Kế thừa từ bộ câu hỏi hỏi đáp nhanh "${qq.title}" (${chosenIds.length} câu đã chọn).`,
    sourceReference: {
      sourceMode: 'from_quick_questions',
      sourceMaterialId: qq.id,
      sourceMaterialType: 'quick_questions',
      sourceTitle: qq.title,
      sourceUpdatedAt: qq.updated_at,
      selectedQuickQuestionIds: chosenIds,
    },
  };
}

/**
 * Chuyển đổi các câu hỏi nhanh đã chọn sang định dạng ExamQuestion cho đề kiểm tra.
 * Câu hỏi mở (`open_ended`) bắt buộc kèm hướng dẫn chấm / keyPoints phù hợp làm tự luận.
 */
export function convertQuickQuestionsToExamSnapshots(
  items: QuickQuestionItem[],
  lessonTitle: string,
  pointsEach = 1
): ExamQuestion[] {
  return items
    .filter((item) => item.type !== 'oral')
    .map((item, idx) => {
      if (item.type === 'mcq') {
        return {
          id: `qq_snap_${item.id}_${idx + 1}`,
          questionNumber: idx + 1,
          type: 'mcq',
          level: item.cognitiveLevel,
          questionText: item.prompt,
          options: item.options.map((opt, oIdx) => `${['A', 'B', 'C', 'D'][oIdx]}. ${opt}`),
          correctAnswer: item.correctAnswer,
          solutionExplanation: item.explanation || '',
          points: formatScoreClean(pointsEach),
          lessonPlanReference: lessonTitle,
          originalQuestionId: item.id,
          source: 'quick_questions',
          snapshotCreatedAt: new Date().toISOString(),
        };
      }

      if (item.type === 'true_false') {
        return {
          id: `qq_snap_${item.id}_${idx + 1}`,
          questionNumber: idx + 1,
          type: 'true_false',
          level: item.cognitiveLevel,
          questionText: item.prompt,
          correctAnswer: item.correctAnswer === 'true' ? 'Đúng' : 'Sai',
          solutionExplanation: item.explanation || '',
          points: formatScoreClean(pointsEach),
          lessonPlanReference: lessonTitle,
          originalQuestionId: item.id,
          source: 'quick_questions',
          snapshotCreatedAt: new Date().toISOString(),
        };
      }

      if (item.type === 'short_answer') {
        return {
          id: `qq_snap_${item.id}_${idx + 1}`,
          questionNumber: idx + 1,
          type: 'short_answer',
          level: item.cognitiveLevel,
          questionText: item.prompt,
          correctAnswer: item.correctAnswer,
          solutionExplanation: item.explanation || '',
          answerRubric: {
            acceptableAnswers: item.acceptableAnswers,
            unitOrCondition: item.unitOrCondition,
          },
          points: formatScoreClean(pointsEach),
          lessonPlanReference: lessonTitle,
          originalQuestionId: item.id,
          source: 'quick_questions',
          snapshotCreatedAt: new Date().toISOString(),
        };
      }

      const stepPts = distributePointsEvenly(pointsEach, Math.max(1, item.keyPoints.length));
      return {
        id: `qq_snap_${item.id}_${idx + 1}`,
        questionNumber: idx + 1,
        type: 'essay',
        level: item.cognitiveLevel,
        questionText: item.prompt,
        correctAnswer: item.sampleResponse || item.keyPoints.join('; '),
        solutionExplanation:
          item.explanation || `Ý chính cần đạt: ${item.keyPoints.join('; ')}`,
        answerRubric: {
          steps: item.keyPoints.map((kp, kIdx) => ({
            description: kp,
            points: stepPts[kIdx] ?? 0.5,
          })),
        },
        points: formatScoreClean(pointsEach),
        lessonPlanReference: lessonTitle,
        originalQuestionId: item.id,
        source: 'quick_questions',
        snapshotCreatedAt: new Date().toISOString(),
      };
    });
}

export async function loadEligibleBankPool(
  config: Pick<
    AssessmentGenerationConfig,
    'subject' | 'grade' | 'includeSharedBank' | 'includePersonalBank'
  >,
  user?: User | null
): Promise<QuestionBankItem[]> {
  const pool: QuestionBankItem[] = [];

  if (config.includeSharedBank) {
    try {
      const res = await fetchSharedQuestions({
        subject: config.subject,
        grade: config.grade,
        page: 1,
        pageSize: 100,
      });
      pool.push(...res.items);
    } catch {
      // Nếu lỗi mạng hoặc chưa cấu hình Supabase, giữ danh sách rỗng thay vì nhồi dữ liệu giả
    }
  }

  if (config.includePersonalBank && user && isValidUuid(user.id)) {
    try {
      const res = await fetchPersonalQuestions(user, {
        subject: config.subject,
        grade: config.grade,
        page: 1,
        pageSize: 100,
      });
      pool.push(...res.items);
    } catch {
      // ignore
    }
  }

  return pool;
}

function mapEdgeErrorCode(code: string | undefined): SmartAssessmentErrorCode {
  switch (code) {
    case 'INVALID_INPUT':
      return 'INVALID_INPUT';
    case 'UNAUTHENTICATED':
    case 'INVALID_JWT':
      return 'UNAUTHENTICATED';
    case 'FEATURE_LOCKED':
      return 'FEATURE_LOCKED';
    case 'SOURCE_NOT_FOUND':
      return 'SOURCE_NOT_FOUND';
    case 'SOURCE_FORBIDDEN':
      return 'SOURCE_FORBIDDEN';
    case 'INVALID_SOURCE_PERIOD':
      return 'INVALID_SOURCE_PERIOD';
    case 'DAILY_QUOTA_EXCEEDED':
      return 'DAILY_QUOTA_EXCEEDED';
    case 'MONTHLY_QUOTA_EXCEEDED':
      return 'MONTHLY_QUOTA_EXCEEDED';
    case 'AI_NOT_CONFIGURED':
      return 'AI_NOT_CONFIGURED';
    case 'AI_TIMEOUT':
      return 'AI_TIMEOUT';
    case 'AI_INVALID_OUTPUT':
      return 'AI_INVALID_OUTPUT';
    case 'AI_PROVIDER_ERROR':
      return 'AI_PROVIDER_ERROR';
    case 'DUPLICATE_REQUEST_IN_PROGRESS':
      return 'DUPLICATE_REQUEST_IN_PROGRESS';
    case 'IDEMPOTENCY_CONFLICT':
      return 'IDEMPOTENCY_CONFLICT';
    case 'PREVIOUS_ATTEMPT_FAILED':
      return 'PREVIOUS_ATTEMPT_FAILED';
    default:
      return 'UNKNOWN_ERROR';
  }
}

async function extractEdgeError(error: unknown): Promise<{ code?: string; message?: string }> {
  const errObj = error as { message?: string; context?: { json?: () => Promise<unknown> } } | null;
  if (errObj?.context && typeof errObj.context.json === 'function') {
    try {
      const parsed = (await errObj.context.json()) as {
        errorCode?: string;
        code?: string;
        message?: string;
      };
      return { code: parsed?.errorCode || parsed?.code, message: parsed?.message };
    } catch {
      // ignore
    }
  }
  return { message: errObj?.message };
}

function buildGeneratedExamObject(
  config: AssessmentGenerationConfig,
  questions: ExamQuestion[],
  user?: User | null
): GeneratedExam {
  const numbered = questions.map((q, idx) => ({ ...q, questionNumber: idx + 1 }));
  const matrix = computeActualExamMatrix(numbered);
  const actualScore = formatScoreClean(
    numbered.reduce((sum, q) => sum + (Number(q.points) || 0), 0)
  );
  const hasMcq = numbered.some((q) => q.type === 'mcq');
  const hasEssay = numbered.some((q) => q.type === 'essay' || q.type === 'short_answer');
  const questionFormat: GeneratedExam['questionFormat'] =
    hasMcq && hasEssay ? 'hybrid' : hasEssay ? 'essay' : 'mcq';
  const now = new Date().toISOString();

  return {
    id: ensureValidUuid(),
    teacherId: user?.id,
    title: config.title.trim(),
    subject: config.subject.trim(),
    grade: config.grade.trim(),
    durationMinutes: config.durationMinutes,
    questionFormat,
    totalQuestions: numbered.length,
    totalScore: actualScore || config.totalScore,
    questions: numbered,
    matrix,
    lessonPlanSummary: {
      fileName: config.sourceReference.sourceTitle || config.sourceReference.uploadedFileName || 'SmartAssessment',
      lessonTitle: config.lessonTitle || config.topic || config.title,
      objectivesSummary: config.requiredOutcomes || config.assessmentScope,
    },
    status: 'draft',
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Tạo bài kiểm tra thông minh theo 1 trong 3 phương thức:
 * - bank_only: 100% từ ngân hàng, không gọi AI, không trừ quota.
 * - hybrid: ưu tiên ngân hàng, chỉ yêu cầu AI tạo đúng các ô còn thiếu.
 * - ai_only: AI tạo toàn bộ theo ma trận.
 */
export async function generateSmartAssessment(params: {
  config: AssessmentGenerationConfig;
  bankPool: QuestionBankItem[];
  user?: User | null;
  requestId?: string;
  customClient?: SupabaseClient | null;
}): Promise<SmartAssessmentResult<GeneratedExam>> {
  const { config, bankPool, user, customClient } = params;
  const check = validateAssessmentConfig(config);
  if (!check.valid) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: check.errors[0] || 'Cấu hình đề kiểm tra chưa hợp lệ.',
    };
  }

  let preselectedQuestions: ExamQuestion[] = [];
  let missingSlots: MatrixSlotRequirement[] = [];
  let bankSummary: HybridBankSelectionResult | undefined;

  if (config.generationMethod === 'bank_only' || config.generationMethod === 'hybrid') {
    bankSummary = selectBankQuestionsForMatrix(config, bankPool);
    preselectedQuestions = bankSummary.selectedQuestions;
    missingSlots = bankSummary.missingSlots;

    if (config.generationMethod === 'bank_only') {
      if (bankSummary.totalMissing > 0) {
        return {
          ok: false,
          errorCode: 'BANK_INSUFFICIENT',
          message: bankSummary.missingSummary,
          bankSummary,
          partialBankQuestions: preselectedQuestions,
        };
      }
      const exam = buildGeneratedExamObject(config, preselectedQuestions, user);
      return { ok: true, data: exam, aiCalled: false, bankSummary };
    }

    // Hybrid nhưng ngân hàng đã đủ 100% -> KHÔNG gọi AI, KHÔNG trừ quota AI
    if (missingSlots.length === 0) {
      const exam = buildGeneratedExamObject(config, preselectedQuestions, user);
      return { ok: true, data: exam, aiCalled: false, bankSummary };
    }
  } else {
    missingSlots = buildMatrixSlotRequirements(config);
  }

  const aiCountNeeded = missingSlots.reduce((s, m) => s + m.count, 0);
  if (aiCountNeeded > ASSESSMENT_MAX_AI_QUESTIONS_PER_REQUEST) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: `Số câu cần AI tạo bổ sung (${aiCountNeeded}) vượt giới hạn tối đa ${ASSESSMENT_MAX_AI_QUESTIONS_PER_REQUEST} câu mỗi lượt.`,
      bankSummary,
      partialBankQuestions: preselectedQuestions,
    };
  }

  const db = customClient !== undefined ? customClient : isSupabaseConfigured() ? supabase : null;
  if (!db) {
    return {
      ok: false,
      errorCode: 'SUPABASE_NOT_CONFIGURED',
      message: 'Ứng dụng chưa được cấu hình kết nối Supabase.',
      bankSummary,
      partialBankQuestions: preselectedQuestions,
    };
  }

  const {
    data: { session },
    error: sessionErr,
  } = await db.auth.getSession();

  if (sessionErr || !session?.user) {
    return {
      ok: false,
      errorCode: 'UNAUTHENTICATED',
      message: 'Vui lòng đăng nhập tài khoản giáo viên thật để gọi trợ lý AI.',
      bankSummary,
      partialBankQuestions: preselectedQuestions,
    };
  }

  if (!isValidUuid(session.user.id)) {
    return {
      ok: false,
      errorCode: 'DEMO_ACCOUNT',
      message:
        'Tài khoản demo cục bộ không hỗ trợ gọi AI thực tế. Thầy/Cô có thể dùng chế độ Ngân hàng câu hỏi hoặc đăng nhập tài khoản thật.',
      bankSummary,
      partialBankQuestions: preselectedQuestions,
    };
  }

  const requestId = params.requestId || createClientRequestId();
  try {
    const { data, error } = await db.functions.invoke('ai-teaching-assistant', {
      body: {
        taskType: 'assessment.generate',
        requestId,
        input: {
          title: config.title,
          educationLevel: config.educationLevel,
          grade: config.grade,
          subject: config.subject,
          textbookSeries: config.textbookSeries,
          topic: config.topic,
          lessonTitle: config.lessonTitle,
          assessmentScope: config.assessmentScope,
          requiredOutcomes: config.requiredOutcomes,
          additionalNotes: config.additionalNotes,
          assessmentType: config.assessmentType,
          generationMethod: config.generationMethod,
          sourceReference: config.sourceReference,
          missingSlots,
          excludePrompts: preselectedQuestions.map((q) => q.questionText.slice(0, 120)),
        },
      },
    });

    if (error) {
      const payload = await extractEdgeError(error);
      return {
        ok: false,
        errorCode: mapEdgeErrorCode(payload.code),
        message:
          payload.message ||
          'Không thể tạo phần câu hỏi AI bổ sung lúc này. Các câu đã chọn từ ngân hàng vẫn được giữ nguyên.',
        bankSummary,
        partialBankQuestions: preselectedQuestions,
      };
    }

    const res = data as {
      success?: boolean;
      errorCode?: string;
      message?: string;
      questions?: ExamQuestion[];
    };

    if (!res?.success || !Array.isArray(res.questions) || res.questions.length !== aiCountNeeded) {
      return {
        ok: false,
        errorCode: mapEdgeErrorCode(res?.errorCode) || 'AI_INVALID_OUTPUT',
        message:
          res?.message ||
          `AI trả về ${Array.isArray(res?.questions) ? res.questions.length : 0}/${aiCountNeeded} câu bổ sung. Giữ nguyên các câu từ ngân hàng để Thầy/Cô xử lý tiếp.`,
        bankSummary,
        partialBankQuestions: preselectedQuestions,
      };
    }

    const aiQuestions: ExamQuestion[] = res.questions.map((q, idx) => ({
      ...q,
      id: q.id || `ai_q_${Date.now()}_${idx + 1}`,
      source: 'ai_generated',
      snapshotCreatedAt: new Date().toISOString(),
    }));

    const combined = [...preselectedQuestions, ...aiQuestions];
    const currentSum = formatScoreClean(
      combined.reduce((sum, q) => sum + (Number(q.points) || 0), 0)
    );
    const keepCustomWeights = Math.abs(currentSum - config.totalScore) <= 0.01;
    const pts = keepCustomWeights
      ? combined.map((q) => formatScoreClean(Number(q.points) || 0))
      : distributePointsEvenly(config.totalScore, combined.length);
    const scored = combined.map((q, idx) => ({
      ...q,
      questionNumber: idx + 1,
      points: pts[idx],
    }));

    const exam = buildGeneratedExamObject(config, scored, user);
    return { ok: true, data: exam, aiCalled: true, bankSummary };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      message: err instanceof Error ? err.message : 'Lỗi kết nối khi gọi trợ lý AI.',
      bankSummary,
      partialBankQuestions: preselectedQuestions,
    };
  }
}

export async function regenerateSingleAssessmentQuestion(
  input: AssessmentRegenerateQuestionInput,
  requestId: string = createClientRequestId(),
  customClient?: SupabaseClient | null
): Promise<SmartAssessmentResult<ExamQuestion>> {
  const db = customClient !== undefined ? customClient : isSupabaseConfigured() ? supabase : null;
  if (!db) {
    return {
      ok: false,
      errorCode: 'SUPABASE_NOT_CONFIGURED',
      message: 'Ứng dụng chưa được cấu hình kết nối Supabase.',
    };
  }

  const {
    data: { session },
    error: sessionErr,
  } = await db.auth.getSession();

  if (sessionErr || !session?.user) {
    return {
      ok: false,
      errorCode: 'UNAUTHENTICATED',
      message: 'Vui lòng đăng nhập để tạo lại câu hỏi bằng AI.',
    };
  }

  if (!isValidUuid(session.user.id)) {
    return {
      ok: false,
      errorCode: 'DEMO_ACCOUNT',
      message: 'Tài khoản demo cục bộ không hỗ trợ gọi AI thực tế.',
    };
  }

  try {
    const { data, error } = await db.functions.invoke('ai-teaching-assistant', {
      body: {
        taskType: 'assessment.regenerate_question',
        requestId,
        input,
      },
    });

    if (error) {
      const payload = await extractEdgeError(error);
      return {
        ok: false,
        errorCode: mapEdgeErrorCode(payload.code),
        message: payload.message || 'Không thể tạo lại câu hỏi lúc này.',
      };
    }

    const res = data as {
      success?: boolean;
      errorCode?: string;
      message?: string;
      question?: ExamQuestion;
    };

    if (!res?.success || !res.question) {
      return {
        ok: false,
        errorCode: mapEdgeErrorCode(res?.errorCode) || 'AI_INVALID_OUTPUT',
        message: res?.message || 'AI không trả về câu hỏi thay thế hợp lệ.',
      };
    }

    return {
      ok: true,
      aiCalled: true,
      data: {
        ...res.question,
        id: input.question.id,
        questionNumber: input.question.questionNumber,
        points: input.question.points,
        source: 'ai_generated',
        snapshotCreatedAt: new Date().toISOString(),
      },
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      message: err instanceof Error ? err.message : 'Lỗi kết nối khi tạo lại câu hỏi.',
    };
  }
}

/**
 * Xáo trộn câu hỏi và phương án MCQ để tạo mã đề mới mà KHÔNG làm sai đáp án
 * và KHÔNG gọi lại AI.
 */
export function createShuffledExamVariant(
  exam: GeneratedExam,
  variantCode: string,
  randomFn: () => number = Math.random
): GeneratedExam {
  const letters = ['A', 'B', 'C', 'D'] as const;
  const clonedQuestions = exam.questions.map((q) => {
    if (q.type !== 'mcq' || !Array.isArray(q.options) || q.options.length !== 4) {
      return { ...q };
    }
    const currentAns = String(q.correctAnswer || 'A').trim().toUpperCase();
    const currentIdx = letters.indexOf(currentAns as (typeof letters)[number]);
    const safeIdx = currentIdx >= 0 ? currentIdx : 0;

    const tagged = q.options.map((opt, idx) => ({
      text: String(opt).replace(/^[A-D]\.\s*/i, '').trim(),
      isCorrect: idx === safeIdx,
    }));

    for (let i = tagged.length - 1; i > 0; i--) {
      const j = Math.floor(randomFn() * (i + 1));
      const tmp = tagged[i];
      tagged[i] = tagged[j];
      tagged[j] = tmp;
    }

    const newCorrectIdx = tagged.findIndex((item) => item.isCorrect);
    return {
      ...q,
      options: tagged.map((item, idx) => `${letters[idx]}. ${item.text}`),
      correctAnswer: letters[newCorrectIdx >= 0 ? newCorrectIdx : 0],
    };
  });

  for (let i = clonedQuestions.length - 1; i > 0; i--) {
    const j = Math.floor(randomFn() * (i + 1));
    const tmp = clonedQuestions[i];
    clonedQuestions[i] = clonedQuestions[j];
    clonedQuestions[j] = tmp;
  }

  const renumbered = clonedQuestions.map((q, idx) => ({
    ...q,
    questionNumber: idx + 1,
  }));

  return {
    ...exam,
    id: ensureValidUuid(),
    variantCode,
    title: `${exam.title} (Mã đề ${variantCode})`,
    questions: renumbered,
    matrix: computeActualExamMatrix(renumbered),
    status: 'draft',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    serverUpdatedAt: undefined,
  };
}
