import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { isValidUuid } from './subscriptionService';
import { createClientRequestId } from './lessonPlanService';
import {
  clearBoundedLocalBackup,
  readBoundedLocalBackup,
  writeBoundedLocalBackup,
} from '../utils/localBackupStorage';
import { sanitizeAiUserMessage } from '../utils/aiErrorUx';
import type { LessonPlanMaterialStatus } from '../types/lessonPlan';
import {
  normalizeSingleQuickQuestion,
  validateAndNormalizeQuickQuestionsContent,
  validateQuickQuestionInput,
  type QuickQuestionGenerateInput,
  type QuickQuestionItem,
  type QuickQuestionRegenerateOneInput,
  type QuickQuestionsMetadata,
  type StructuredQuickQuestionsContent,
  type TeacherQuickQuestionsMaterial,
} from '../types/quickQuestions';

// ==============================================================================
// EDUFLOW V2 – PHASE 04B – QUICK QUESTIONS SERVICE (GÓI PLUS)
// ==============================================================================
// - Gọi Edge Function `ai-teaching-assistant` với taskType:
//   + `quick_questions.generate`
//   + `quick_questions.regenerate_one`
// - Lưu trữ và truy xuất trên `public.teacher_materials` (`material_type = 'quick_questions'`).
// - Không bao giờ tự gửi `user_id` hay `planCode` từ frontend để tự khai báo quyền.
// - Khi hết hạn PLUS: vẫn cho phép xem, chỉnh sửa, xuất file và trình chiếu bộ đã lưu;
//   chặn tạo mới AI, đổi câu bằng AI và sao chép tạo bản mới.
// ==============================================================================

const QQ_LOCAL_BACKUP_PREFIX = 'eduflow_v2_qq_backup_';

export type QuickQuestionsServiceErrorCode =
  | 'INVALID_INPUT'
  | 'UNAUTHENTICATED'
  | 'DEMO_ACCOUNT'
  | 'SUPABASE_NOT_CONFIGURED'
  | 'FEATURE_LOCKED'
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
  | 'SAVE_FAILED'
  | 'CONFLICT'
  | 'RLS_DENIED'
  | 'NETWORK_ERROR'
  | 'UNKNOWN_ERROR';

export type QuickQuestionsServiceResult<T> =
  | { ok: true; data: T; idempotentReplay?: boolean }
  | {
      ok: false;
      errorCode: QuickQuestionsServiceErrorCode;
      message: string;
      remoteMaterial?: TeacherQuickQuestionsMaterial;
    };

export function writeLocalQuickQuestionsBackup(
  userId: string,
  material: TeacherQuickQuestionsMaterial
): void {
  writeBoundedLocalBackup(QQ_LOCAL_BACKUP_PREFIX, userId, material);
}

export function readLocalQuickQuestionsBackup(
  userId: string,
  materialId: string
): { savedLocallyAt: string; material: TeacherQuickQuestionsMaterial } | null {
  return readBoundedLocalBackup<TeacherQuickQuestionsMaterial>(
    QQ_LOCAL_BACKUP_PREFIX,
    userId,
    materialId
  );
}

export function clearLocalQuickQuestionsBackup(userId: string, materialId: string): void {
  clearBoundedLocalBackup(QQ_LOCAL_BACKUP_PREFIX, userId, materialId);
}

export function mapQuickQuestionsRow(row: Record<string, unknown>): TeacherQuickQuestionsMaterial {
  const rawMeta =
    typeof row.metadata === 'object' && row.metadata !== null
      ? (row.metadata as Record<string, unknown>)
      : {};
  const fallbackContent: StructuredQuickQuestionsContent = {
    schemaVersion: '1.0',
    title: String(row.title || 'Bộ câu hỏi hỏi đáp nhanh'),
    educationLevel:
      row.education_level === 'primary' ||
      row.education_level === 'lower_secondary' ||
      row.education_level === 'upper_secondary'
        ? row.education_level
        : 'lower_secondary',
    grade: String(row.grade || ''),
    subject: String(row.subject || ''),
    textbookSeries: String(row.textbook_series || 'Kết nối tri thức với cuộc sống'),
    lessonTitle: String(row.lesson_title || row.title || ''),
    purpose: 'in_class_check',
    requestedQuestionType: 'mixed',
    requestedCognitiveLevel: 'mixed',
    sourceReference: { sourceMode: 'manual_input' },
    questions: [],
  };

  let structured = fallbackContent;
  try {
    const rawContent = row.content ?? row.structured_content;
    structured = validateAndNormalizeQuickQuestionsContent(rawContent, {
      lessonTitle: fallbackContent.lessonTitle,
      subject: fallbackContent.subject,
      grade: fallbackContent.grade,
      textbookSeries: fallbackContent.textbookSeries,
      educationLevel: fallbackContent.educationLevel,
    });
  } catch {
    // keep fallbackContent if legacy/partial row
  }

  const statusRaw = String(row.status || 'draft');
  const status: LessonPlanMaterialStatus =
    statusRaw === 'confirmed' || statusRaw === 'archived' ? statusRaw : 'draft';

  const metadata: QuickQuestionsMetadata = {
    ...rawMeta,
    source_request_id:
      typeof rawMeta.source_request_id === 'string' ? rawMeta.source_request_id : undefined,
    ai_model: typeof rawMeta.ai_model === 'string' ? rawMeta.ai_model : undefined,
    purpose: structured.purpose,
    question_count: structured.questions.length,
  };

  const updatedAt = String(row.updated_at || new Date().toISOString());
  return {
    id: String(row.id),
    owner_user_id: String(row.owner_user_id || ''),
    material_type: 'quick_questions',
    title: String(row.title || structured.title || 'Bộ câu hỏi hỏi đáp nhanh'),
    education_level: structured.educationLevel,
    grade: structured.grade,
    subject: structured.subject,
    textbook_series: structured.textbookSeries,
    lesson_title: structured.lessonTitle,
    week_number: typeof row.week_number === 'number' ? row.week_number : null,
    duration_minutes: typeof row.duration_minutes === 'number' ? row.duration_minutes : null,
    status,
    structured_content: structured,
    plain_text: typeof row.plain_text === 'string' ? row.plain_text : null,
    metadata,
    created_at: String(row.created_at || updatedAt),
    updated_at: updatedAt,
  };
}

async function getAuthenticatedDb(
  customClient?: SupabaseClient | null
): Promise<
  | { ok: true; client: SupabaseClient; userId: string }
  | { ok: false; errorCode: QuickQuestionsServiceErrorCode; message: string }
> {
  const db = customClient !== undefined ? customClient : isSupabaseConfigured() ? supabase : null;
  if (!db) {
    return {
      ok: false,
      errorCode: 'SUPABASE_NOT_CONFIGURED',
      message: 'Ứng dụng chưa được cấu hình kết nối Supabase.',
    };
  }

  try {
    const {
      data: { session },
      error,
    } = await db.auth.getSession();

    if (error || !session?.user) {
      return {
        ok: false,
        errorCode: 'UNAUTHENTICATED',
        message: 'Phiên đăng nhập đã hết hạn hoặc chưa đăng nhập. Vui lòng đăng nhập lại.',
      };
    }

    if (!isValidUuid(session.user.id)) {
      return {
        ok: false,
        errorCode: 'DEMO_ACCOUNT',
        message:
          'Tài khoản demo cục bộ không hỗ trợ gọi AI thực tế và lưu trữ máy chủ. Vui lòng đăng nhập tài khoản giáo viên thật.',
      };
    }

    return { ok: true, client: db, userId: session.user.id };
  } catch {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      message: 'Không thể xác minh phiên đăng nhập lúc này.',
    };
  }
}

function mapEdgeErrorCode(code: string | undefined): QuickQuestionsServiceErrorCode {
  switch (code) {
    case 'INVALID_INPUT':
      return 'INVALID_INPUT';
    case 'UNAUTHENTICATED':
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

async function extractEdgeErrorPayload(error: unknown): Promise<{ code?: string; message?: string }> {
  const errObj = error as { message?: string; context?: { json?: () => Promise<unknown> } } | null;
  if (errObj?.context && typeof errObj.context.json === 'function') {
    try {
      const parsed = (await errObj.context.json()) as {
        code?: string;
        errorCode?: string;
        message?: string;
      };
      return {
        code: parsed?.errorCode || parsed?.code,
        message: parsed?.message,
      };
    } catch {
      // ignore json parse failure
    }
  }
  return { message: errObj?.message };
}

export async function generateQuickQuestions(
  input: QuickQuestionGenerateInput,
  requestId: string = createClientRequestId(),
  customClient?: SupabaseClient | null
): Promise<QuickQuestionsServiceResult<TeacherQuickQuestionsMaterial>> {
  const validation = validateQuickQuestionInput(input);
  if (!validation.valid) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: validation.errors[0] || 'Thông tin tạo bộ câu hỏi chưa hợp lệ.',
    };
  }

  const auth = await getAuthenticatedDb(customClient);
  if (!auth.ok) {
    return { ok: false, errorCode: auth.errorCode, message: auth.message };
  }

  try {
    const { data, error } = await auth.client.functions.invoke('ai-teaching-assistant', {
      body: {
        taskType: 'quick_questions.generate',
        requestId,
        input,
      },
    });

    if (error) {
      const payload = await extractEdgeErrorPayload(error);
      const mappedCode = mapEdgeErrorCode(payload.code);
      return {
        ok: false,
        errorCode: mappedCode,
        message: sanitizeAiUserMessage(payload.message, mappedCode),
      };
    }

    const res = data as {
      ok?: boolean;
      success?: boolean;
      code?: string;
      errorCode?: string;
      message?: string;
      material?: Record<string, unknown>;
      idempotentReplay?: boolean;
    };

    const isOk = Boolean((res?.success ?? res?.ok) && res.material);
    if (!isOk || !res.material) {
      return {
        ok: false,
        errorCode: mapEdgeErrorCode(res?.errorCode || res?.code),
        message: res?.message || 'AI không trả về dữ liệu bộ câu hỏi hợp lệ.',
      };
    }

    const mapped = mapQuickQuestionsRow(res.material);
    writeLocalQuickQuestionsBackup(auth.userId, mapped);
    return {
      ok: true,
      data: mapped,
      idempotentReplay: Boolean(res.idempotentReplay),
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      message: err instanceof Error ? err.message : 'Lỗi kết nối khi gọi trợ lý AI.',
    };
  }
}

export async function regenerateSingleQuickQuestion(
  input: QuickQuestionRegenerateOneInput,
  requestId: string = createClientRequestId(),
  customClient?: SupabaseClient | null
): Promise<QuickQuestionsServiceResult<{ question: QuickQuestionItem }>> {
  if (!input.lessonTitle.trim() || !input.currentQuestion.prompt.trim()) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: 'Thiếu thông tin câu hỏi hiện tại hoặc bài học để tạo lại.',
    };
  }

  const auth = await getAuthenticatedDb(customClient);
  if (!auth.ok) {
    return { ok: false, errorCode: auth.errorCode, message: auth.message };
  }

  try {
    const { data, error } = await auth.client.functions.invoke('ai-teaching-assistant', {
      body: {
        taskType: 'quick_questions.regenerate_one',
        requestId,
        input,
      },
    });

    if (error) {
      const payload = await extractEdgeErrorPayload(error);
      const mappedCode = mapEdgeErrorCode(payload.code);
      return {
        ok: false,
        errorCode: mappedCode,
        message: sanitizeAiUserMessage(payload.message, mappedCode),
      };
    }

    const res = data as {
      ok?: boolean;
      success?: boolean;
      code?: string;
      errorCode?: string;
      message?: string;
      question?: unknown;
      idempotentReplay?: boolean;
    };

    const isOk = Boolean((res?.success ?? res?.ok) && res.question);
    if (!isOk || !res.question) {
      return {
        ok: false,
        errorCode: mapEdgeErrorCode(res?.errorCode || res?.code),
        message: res?.message || 'AI không trả về câu hỏi thay thế hợp lệ.',
      };
    }

    const normalized = normalizeSingleQuickQuestion(
      res.question,
      input.currentQuestion.orderIndex,
      input.desiredType || input.currentQuestion.type,
      input.desiredCognitiveLevel || input.currentQuestion.cognitiveLevel
    );

    return {
      ok: true,
      data: { question: { ...normalized, id: input.currentQuestion.id } },
      idempotentReplay: Boolean(res.idempotentReplay),
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      message: err instanceof Error ? err.message : 'Lỗi kết nối khi gọi trợ lý AI.',
    };
  }
}

export async function listMyQuickQuestionSets(
  customClient?: SupabaseClient | null
): Promise<QuickQuestionsServiceResult<TeacherQuickQuestionsMaterial[]>> {
  const auth = await getAuthenticatedDb(customClient);
  if (!auth.ok) {
    return { ok: false, errorCode: auth.errorCode, message: auth.message };
  }

  try {
    const { data, error } = await auth.client
      .from('teacher_materials')
      .select('*')
      .eq('owner_user_id', auth.userId)
      .eq('material_type', 'quick_questions')
      .order('updated_at', { ascending: false });

    if (error) {
      return {
        ok: false,
        errorCode: error.code === '42501' ? 'RLS_DENIED' : 'SAVE_FAILED',
        message: error.message || 'Không thể tải danh sách bộ câu hỏi.',
      };
    }

    const mapped = (data || []).map((row) => mapQuickQuestionsRow(row as Record<string, unknown>));
    return { ok: true, data: mapped };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      message: err instanceof Error ? err.message : 'Lỗi mạng khi tải danh sách bộ câu hỏi.',
    };
  }
}

export async function getQuickQuestionSetById(
  materialId: string,
  customClient?: SupabaseClient | null
): Promise<QuickQuestionsServiceResult<TeacherQuickQuestionsMaterial>> {
  const auth = await getAuthenticatedDb(customClient);
  if (!auth.ok) {
    return { ok: false, errorCode: auth.errorCode, message: auth.message };
  }

  try {
    const { data, error } = await auth.client
      .from('teacher_materials')
      .select('*')
      .eq('id', materialId)
      .eq('owner_user_id', auth.userId)
      .eq('material_type', 'quick_questions')
      .maybeSingle();

    if (error) {
      return {
        ok: false,
        errorCode: error.code === '42501' ? 'RLS_DENIED' : 'SAVE_FAILED',
        message: error.message || 'Không thể tải chi tiết bộ câu hỏi.',
      };
    }
    if (!data) {
      return {
        ok: false,
        errorCode: 'SOURCE_NOT_FOUND',
        message: 'Không tìm thấy bộ câu hỏi hoặc bạn không có quyền truy cập.',
      };
    }
    return { ok: true, data: mapQuickQuestionsRow(data as Record<string, unknown>) };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      message: err instanceof Error ? err.message : 'Lỗi mạng khi tải bộ câu hỏi.',
    };
  }
}

export async function saveQuickQuestionsChanges(
  params: {
    materialId: string;
    title: string;
    content: StructuredQuickQuestionsContent;
    status: LessonPlanMaterialStatus;
    expectedUpdatedAt?: string;
    metadata?: QuickQuestionsMetadata;
  },
  customClient?: SupabaseClient | null
): Promise<QuickQuestionsServiceResult<TeacherQuickQuestionsMaterial>> {
  const auth = await getAuthenticatedDb(customClient);
  if (!auth.ok) {
    return { ok: false, errorCode: auth.errorCode, message: auth.message };
  }

  try {
    const normalizedQuestions = params.content.questions.map((q, idx) => ({
      ...q,
      orderIndex: idx,
    }));
    const nextContent: StructuredQuickQuestionsContent = {
      ...params.content,
      title: params.title.trim() || params.content.title,
      questions: normalizedQuestions,
    };

    const nextMetadata: QuickQuestionsMetadata = {
      ...(params.metadata || {}),
      purpose: nextContent.purpose,
      requested_question_type: nextContent.requestedQuestionType,
      cognitive_level: nextContent.requestedCognitiveLevel,
      question_count: nextContent.questions.length,
    };

    let query = auth.client
      .from('teacher_materials')
      .update({
        title: nextContent.title,
        status: params.status,
        content: nextContent,
        metadata: nextMetadata,
      })
      .eq('id', params.materialId)
      .eq('owner_user_id', auth.userId)
      .eq('material_type', 'quick_questions');

    if (params.expectedUpdatedAt) {
      query = query.eq('updated_at', params.expectedUpdatedAt);
    }

    const { data, error } = await query.select('*').maybeSingle();

    if (error) {
      return {
        ok: false,
        errorCode: error.code === '42501' ? 'RLS_DENIED' : 'SAVE_FAILED',
        message: error.message || 'Không thể lưu bộ câu hỏi.',
      };
    }

    if (!data) {
      const remoteRes = await getQuickQuestionSetById(params.materialId, auth.client);
      if (remoteRes.ok) {
        return {
          ok: false,
          errorCode: 'CONFLICT',
          message: 'Bộ câu hỏi đã được cập nhật ở phiên hoặc tab khác.',
          remoteMaterial: remoteRes.data,
        };
      }
      return {
        ok: false,
        errorCode: 'SAVE_FAILED',
        message: 'Không tìm thấy bản ghi để lưu.',
      };
    }

    const mapped = mapQuickQuestionsRow(data as Record<string, unknown>);
    writeLocalQuickQuestionsBackup(auth.userId, mapped);
    return { ok: true, data: mapped };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      message: err instanceof Error ? err.message : 'Lỗi mạng khi lưu bộ câu hỏi.',
    };
  }
}

export async function duplicateQuickQuestionSet(
  source: TeacherQuickQuestionsMaterial,
  canCreateNew: boolean,
  customClient?: SupabaseClient | null
): Promise<QuickQuestionsServiceResult<TeacherQuickQuestionsMaterial>> {
  if (!canCreateNew) {
    return {
      ok: false,
      errorCode: 'FEATURE_LOCKED',
      message:
        'Gói hiện tại không có quyền tạo mới bộ câu hỏi hỏi đáp nhanh. Vui lòng nâng cấp hoặc gia hạn gói PLUS.',
    };
  }

  const auth = await getAuthenticatedDb(customClient);
  if (!auth.ok) {
    return { ok: false, errorCode: auth.errorCode, message: auth.message };
  }

  try {
    const clonedTitle = `Bản sao - ${source.title}`;
    const clonedContent: StructuredQuickQuestionsContent = {
      ...source.structured_content,
      title: clonedTitle,
    };

    const { data, error } = await auth.client
      .from('teacher_materials')
      .insert({
        owner_user_id: auth.userId,
        material_type: 'quick_questions',
        title: clonedTitle,
        status: 'draft',
        content: clonedContent,
        metadata: {
          ...source.metadata,
          duplicated_from_id: source.id,
          question_count: clonedContent.questions.length,
        },
      })
      .select('*')
      .single();

    if (error || !data) {
      return {
        ok: false,
        errorCode: error?.code === '42501' ? 'RLS_DENIED' : 'SAVE_FAILED',
        message: error?.message || 'Không thể nhân bản bộ câu hỏi.',
      };
    }

    return { ok: true, data: mapQuickQuestionsRow(data as Record<string, unknown>) };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      message: err instanceof Error ? err.message : 'Lỗi mạng khi nhân bản bộ câu hỏi.',
    };
  }
}

export async function updateQuickQuestionsStatus(
  materialId: string,
  status: LessonPlanMaterialStatus,
  expectedUpdatedAt?: string,
  customClient?: SupabaseClient | null
): Promise<QuickQuestionsServiceResult<TeacherQuickQuestionsMaterial>> {
  const auth = await getAuthenticatedDb(customClient);
  if (!auth.ok) {
    return { ok: false, errorCode: auth.errorCode, message: auth.message };
  }

  try {
    let query = auth.client
      .from('teacher_materials')
      .update({ status })
      .eq('id', materialId)
      .eq('owner_user_id', auth.userId)
      .eq('material_type', 'quick_questions');

    if (expectedUpdatedAt) {
      query = query.eq('updated_at', expectedUpdatedAt);
    }

    const { data, error } = await query.select('*').maybeSingle();
    if (error) {
      return {
        ok: false,
        errorCode: error.code === '42501' ? 'RLS_DENIED' : 'SAVE_FAILED',
        message: error.message || 'Không thể cập nhật trạng thái.',
      };
    }
    if (!data) {
      const remoteRes = await getQuickQuestionSetById(materialId, auth.client);
      if (remoteRes.ok) {
        return {
          ok: false,
          errorCode: 'CONFLICT',
          message: 'Bộ câu hỏi đã thay đổi ở phiên khác.',
          remoteMaterial: remoteRes.data,
        };
      }
      return { ok: false, errorCode: 'SAVE_FAILED', message: 'Không tìm thấy bộ câu hỏi.' };
    }
    return { ok: true, data: mapQuickQuestionsRow(data as Record<string, unknown>) };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      message: err instanceof Error ? err.message : 'Lỗi mạng khi cập nhật trạng thái.',
    };
  }
}

export async function deleteQuickQuestionSet(
  materialId: string,
  customClient?: SupabaseClient | null
): Promise<QuickQuestionsServiceResult<{ id: string }>> {
  const auth = await getAuthenticatedDb(customClient);
  if (!auth.ok) {
    return { ok: false, errorCode: auth.errorCode, message: auth.message };
  }

  try {
    const { error } = await auth.client
      .from('teacher_materials')
      .delete()
      .eq('id', materialId)
      .eq('owner_user_id', auth.userId)
      .eq('material_type', 'quick_questions');

    if (error) {
      return {
        ok: false,
        errorCode: error.code === '42501' ? 'RLS_DENIED' : 'SAVE_FAILED',
        message: error.message || 'Không thể xóa bộ câu hỏi.',
      };
    }
    clearLocalQuickQuestionsBackup(auth.userId, materialId);
    return { ok: true, data: { id: materialId } };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      message: err instanceof Error ? err.message : 'Lỗi mạng khi xóa bộ câu hỏi.',
    };
  }
}
