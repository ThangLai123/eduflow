import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { isValidUuid } from './subscriptionService';
import {
  clearBoundedLocalBackup,
  readBoundedLocalBackup,
  writeBoundedLocalBackup,
} from '../utils/localBackupStorage';
import { sanitizeAiUserMessage } from '../utils/aiErrorUx';
import type { LessonPlanMaterialStatus } from '../types/lessonPlan';
import {
  validateAndNormalizeLectureContent,
  validateLectureGenerateInput,
  type LectureGenerateInput,
  type LectureMaterialMetadata,
  type StructuredLectureContent,
  type TeacherLectureMaterial,
} from '../types/lectureContent';

// ==============================================================================
// EDUFLOW V2 – PHASE 04A – LECTURE CONTENT SERVICE (GÓI PLUS)
// ==============================================================================
// - Gọi Edge Function `ai-teaching-assistant` với taskType `lecture.generate`.
// - Lưu trữ và truy xuất trên `public.teacher_materials` (`material_type = 'lecture_content'`).
// - Không bao giờ gửi `user_id` hay `planCode` từ frontend để tự khai báo quyền.
// - Bảo toàn dữ liệu khi hết hạn gói PLUS (cho phép xem/chỉnh sửa tài liệu cũ đã lưu,
//   chặn tạo mới và chặn sao chép tạo bản ghi mới khi không còn quyền `lecture.generate`).
// ==============================================================================

const LECTURE_LOCAL_BACKUP_PREFIX = 'eduflow_v2_lec_backup_';

export type LectureServiceErrorCode =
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
  | 'PREVIOUS_ATTEMPT_FAILED'
  | 'SAVE_FAILED'
  | 'CONFLICT'
  | 'RLS_DENIED'
  | 'NETWORK_ERROR'
  | 'UNKNOWN_ERROR';

export type LectureServiceResult<T> =
  | { ok: true; data: T; idempotentReplay?: boolean }
  | {
      ok: false;
      errorCode: LectureServiceErrorCode;
      message: string;
      remoteMaterial?: TeacherLectureMaterial;
    };

export function writeLocalLectureBackup(
  userId: string,
  material: TeacherLectureMaterial
): void {
  writeBoundedLocalBackup(LECTURE_LOCAL_BACKUP_PREFIX, userId, material);
}

export function readLocalLectureBackup(
  userId: string,
  materialId: string
): { savedLocallyAt: string; material: TeacherLectureMaterial } | null {
  return readBoundedLocalBackup<TeacherLectureMaterial>(
    LECTURE_LOCAL_BACKUP_PREFIX,
    userId,
    materialId
  );
}

export function clearLocalLectureBackup(userId: string, materialId: string): void {
  clearBoundedLocalBackup(LECTURE_LOCAL_BACKUP_PREFIX, userId, materialId);
}

export function mapDbRowToLectureMaterial(
  row: Record<string, unknown>
): TeacherLectureMaterial {
  const rawMeta = (row.metadata && typeof row.metadata === 'object'
    ? row.metadata
    : {}) as Record<string, unknown>;

  const eduLevel =
    rawMeta.education_level === 'primary' ||
    rawMeta.education_level === 'lower_secondary' ||
    rawMeta.education_level === 'upper_secondary'
      ? rawMeta.education_level
      : 'lower_secondary';

  const teachingStyle =
    rawMeta.teaching_style === 'concise_clear' ||
    rawMeta.teaching_style === 'step_by_step' ||
    rawMeta.teaching_style === 'inquiry_based' ||
    rawMeta.teaching_style === 'real_world' ||
    rawMeta.teaching_style === 'theory_and_examples'
      ? rawMeta.teaching_style
      : 'theory_and_examples';

  const detailLevel =
    rawMeta.detail_level === 'concise' ||
    rawMeta.detail_level === 'standard' ||
    rawMeta.detail_level === 'detailed'
      ? rawMeta.detail_level
      : 'standard';

  const sourceMode =
    rawMeta.source_mode === 'saved_lesson_plan' ? 'saved_lesson_plan' : 'manual';

  const normalizedRes = validateAndNormalizeLectureContent(row.content, {
    educationLevel: eduLevel,
    grade: String(rawMeta.grade || '6'),
    subject: String(rawMeta.subject || ''),
    lessonTitle: String(row.title || 'Bài thuyết giảng'),
    textbookSeries: String(rawMeta.textbook || ''),
    durationMinutes: Number(rawMeta.duration_minutes || 45),
    teachingStyle,
    detailLevel,
    sourceMode,
    sourceMaterialId:
      typeof rawMeta.source_material_id === 'string' ? rawMeta.source_material_id : null,
    sourceType:
      rawMeta.source_material_type === 'lesson_plan_period' ||
      rawMeta.source_material_type === 'lesson_plan_weekly'
        ? rawMeta.source_material_type
        : null,
    sourcePeriodId:
      typeof rawMeta.source_period_id === 'string' ? rawMeta.source_period_id : null,
  });

  const fallbackContent: StructuredLectureContent = {
    schemaVersion: 1,
    pedagogicalNotice:
      'Nội dung thuyết giảng hỗ trợ giáo viên chuẩn bị bài dạy. Vui lòng rà soát trước khi đứng lớp.',
    missingSourceInfo: [],
    generalInfo: {
      lectureTitle: String(row.title || 'Bài thuyết giảng'),
      subject: String(rawMeta.subject || ''),
      grade: String(rawMeta.grade || '6'),
      educationLevel: eduLevel,
      textbookSeries: String(rawMeta.textbook || ''),
      durationMinutes: Number(rawMeta.duration_minutes || 45),
      teachingStyle,
      detailLevel,
      learningObjectives: [],
      sourceReference: {
        sourceMode,
        sourceMaterialId:
          typeof rawMeta.source_material_id === 'string' ? rawMeta.source_material_id : null,
        sourceType:
          rawMeta.source_material_type === 'lesson_plan_period' ||
          rawMeta.source_material_type === 'lesson_plan_weekly'
            ? rawMeta.source_material_type
            : null,
        sourcePeriodId:
          typeof rawMeta.source_period_id === 'string' ? rawMeta.source_period_id : null,
        sourcePeriodNumber:
          typeof rawMeta.source_period_number === 'number' ? rawMeta.source_period_number : null,
        sourceTitle: typeof rawMeta.source_title === 'string' ? rawMeta.source_title : null,
        sourceUpdatedAt:
          typeof rawMeta.source_updated_at === 'string' ? rawMeta.source_updated_at : null,
        snapshot: null,
      },
    },
    opening: {
      greetingAndIntro: '',
      hookSituation: '',
      priorKnowledgeReview: [],
      teacherGoalStatement: '',
      leadInScript: '',
      durationMinutes: 5,
    },
    sections: [],
    closing: {
      knowledgeSummary: [],
      keyTakeaways: [],
      closingScript: '',
      nextStepSuggestion: '',
      teacherNotes: '',
      durationMinutes: 5,
    },
  };

  const content = normalizedRes.ok ? normalizedRes.data : fallbackContent;
  const statusRaw = String(row.status || 'draft');
  const status: LessonPlanMaterialStatus =
    statusRaw === 'confirmed' || statusRaw === 'archived' ? statusRaw : 'draft';

  const srcRef = content.generalInfo.sourceReference;
  const metadata: LectureMaterialMetadata = {
    education_level: content.generalInfo.educationLevel,
    grade: content.generalInfo.grade,
    subject: content.generalInfo.subject,
    textbook: content.generalInfo.textbookSeries,
    duration_minutes: content.generalInfo.durationMinutes,
    teaching_style: content.generalInfo.teachingStyle,
    detail_level: content.generalInfo.detailLevel,
    section_count: content.sections.length,
    source_mode: srcRef.sourceMode,
    source_material_id: srcRef.sourceMaterialId ?? (typeof rawMeta.source_material_id === 'string' ? rawMeta.source_material_id : null),
    source_material_type: srcRef.sourceType ?? (rawMeta.source_material_type === 'lesson_plan_period' || rawMeta.source_material_type === 'lesson_plan_weekly' ? rawMeta.source_material_type : null),
    source_period_id: srcRef.sourcePeriodId ?? (typeof rawMeta.source_period_id === 'string' ? rawMeta.source_period_id : null),
    source_period_number: srcRef.sourcePeriodNumber ?? (typeof rawMeta.source_period_number === 'number' ? rawMeta.source_period_number : null),
    source_title: srcRef.sourceTitle ?? (typeof rawMeta.source_title === 'string' ? rawMeta.source_title : null),
    source_updated_at: srcRef.sourceUpdatedAt ?? (typeof rawMeta.source_updated_at === 'string' ? rawMeta.source_updated_at : null),
    source_request_id:
      typeof rawMeta.source_request_id === 'string' ? rawMeta.source_request_id : undefined,
    duplicated_from_id:
      typeof rawMeta.duplicated_from_id === 'string' ? rawMeta.duplicated_from_id : undefined,
    ai_model: typeof rawMeta.ai_model === 'string' ? rawMeta.ai_model : undefined,
    schema_version: 1,
  };

  const updatedAt = String(row.updated_at || new Date().toISOString());

  return {
    id: String(row.id),
    ownerUserId: String(row.owner_user_id || ''),
    materialType: 'lecture_content',
    title: String(row.title || content.generalInfo.lectureTitle || 'Bài thuyết giảng'),
    content,
    status,
    metadata,
    createdAt: String(row.created_at || updatedAt),
    updatedAt,
    serverUpdatedAt: updatedAt,
  };
}

async function getAuthenticatedDb(
  customClient?: SupabaseClient | null
): Promise<
  | { ok: true; client: SupabaseClient; userId: string }
  | { ok: false; errorCode: LectureServiceErrorCode; message: string }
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
        message: 'Vui lòng đăng nhập bằng tài khoản giáo viên để tiếp tục.',
      };
    }

    if (!isValidUuid(session.user.id)) {
      return {
        ok: false,
        errorCode: 'DEMO_ACCOUNT',
        message: 'Tài khoản trải nghiệm cục bộ không thể gọi trợ lý AI hoặc lưu vào kho đám mây.',
      };
    }

    return { ok: true, client: db, userId: session.user.id };
  } catch {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      message: 'Không thể kết nối máy chủ xác thực. Vui lòng kiểm tra kết nối mạng.',
    };
  }
}

function mapLectureEdgeError(rawCode: unknown, status?: number): LectureServiceErrorCode {
  const code = typeof rawCode === 'string' ? rawCode : '';
  switch (code) {
    case 'INVALID_INPUT':
    case 'INVALID_REQUEST_ID':
    case 'PAYLOAD_TOO_LARGE':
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
    case 'PREVIOUS_ATTEMPT_FAILED':
      return 'PREVIOUS_ATTEMPT_FAILED';
    case 'SAVE_FAILED':
      return 'SAVE_FAILED';
    default:
      if (status === 401) return 'UNAUTHENTICATED';
      if (status === 403) return 'FEATURE_LOCKED';
      if (status === 404) return 'SOURCE_NOT_FOUND';
      if (status === 429) return 'DAILY_QUOTA_EXCEEDED';
      if (status === 503) return 'AI_NOT_CONFIGURED';
      if (status === 504) return 'AI_TIMEOUT';
      return 'UNKNOWN_ERROR';
  }
}

/**
 * 1. Gọi Edge Function `ai-teaching-assistant` với taskType `lecture.generate` (Gói PLUS).
 * - KHÔNG gửi `user_id` hay `planCode` từ client.
 * - KHÔNG trả dữ liệu giả nếu lỗi mạng hoặc chưa triển khai Edge Function.
 */
export async function generateLectureContent(
  input: LectureGenerateInput,
  requestId: string,
  customClient?: SupabaseClient | null
): Promise<LectureServiceResult<TeacherLectureMaterial>> {
  const check = validateLectureGenerateInput(input);
  if (!check.valid) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: check.errors[0],
    };
  }

  const auth = await getAuthenticatedDb(customClient);
  if (!auth.ok) return auth;

  try {
    const { data, error } = await auth.client.functions.invoke('ai-teaching-assistant', {
      body: {
        requestId,
        taskType: 'lecture.generate',
        input,
      },
    });

    if (error) {
      let serverPayload: Record<string, unknown> | null = null;
      const errWithCtx = error as { context?: Response; message?: string };
      if (errWithCtx.context && typeof errWithCtx.context.json === 'function') {
        try {
          serverPayload = (await errWithCtx.context.json()) as Record<string, unknown>;
        } catch {
          serverPayload = null;
        }
      }

      if (serverPayload) {
        const mappedCode = mapLectureEdgeError(serverPayload.errorCode, errWithCtx.context?.status);
        return {
          ok: false,
          errorCode: mappedCode,
          message: sanitizeAiUserMessage(serverPayload.message, mappedCode),
        };
      }

      const msgLower = String(error.message || '').toLowerCase();
      if (
        msgLower.includes('failed to fetch') ||
        msgLower.includes('network') ||
        msgLower.includes('failed to send a request')
      ) {
        return {
          ok: false,
          errorCode: 'NETWORK_ERROR',
          message: sanitizeAiUserMessage(error.message, 'NETWORK_ERROR'),
        };
      }

      return {
        ok: false,
        errorCode: 'UNKNOWN_ERROR',
        message: error.message || 'Không thể khởi tạo bài thuyết giảng bằng AI lúc này.',
      };
    }

    const payload = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
    if (!payload.success || !payload.material || typeof payload.material !== 'object') {
      return {
        ok: false,
        errorCode: mapLectureEdgeError(payload.errorCode),
        message:
          typeof payload.message === 'string'
            ? payload.message
            : 'Máy chủ không trả về dữ liệu bài thuyết giảng hợp lệ.',
      };
    }

    return {
      ok: true,
      data: mapDbRowToLectureMaterial(payload.material as Record<string, unknown>),
      idempotentReplay: Boolean(payload.idempotentReplay),
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      message: err instanceof Error ? err.message : 'Lỗi kết nối mạng khi tạo bài thuyết giảng.',
    };
  }
}

/**
 * 2. Tải danh sách Bài thuyết giảng của tôi (`material_type = 'lecture_content'`).
 * - Không tốn lượt AI; vẫn xem lại được đầy đủ khi gói PLUS hết hạn.
 */
export async function listMyLectures(
  customClient?: SupabaseClient | null
): Promise<LectureServiceResult<TeacherLectureMaterial[]>> {
  const auth = await getAuthenticatedDb(customClient);
  if (!auth.ok) return auth;

  try {
    const { data, error } = await auth.client
      .from('teacher_materials')
      .select('id, owner_user_id, material_type, title, content, status, metadata, created_at, updated_at')
      .eq('owner_user_id', auth.userId)
      .eq('material_type', 'lecture_content')
      .order('updated_at', { ascending: false });

    if (error) {
      return {
        ok: false,
        errorCode: error.code === '42501' ? 'RLS_DENIED' : 'UNKNOWN_ERROR',
        message: error.message || 'Không thể tải danh sách bài thuyết giảng cá nhân.',
      };
    }

    const rows = Array.isArray(data) ? data : [];
    return {
      ok: true,
      data: rows.map((r) => mapDbRowToLectureMaterial(r as Record<string, unknown>)),
    };
  } catch {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      message: 'Mất kết nối mạng khi tải danh sách bài thuyết giảng.',
    };
  }
}

/**
 * 3. Tải chi tiết một bài thuyết giảng thuộc sở hữu tài khoản hiện tại.
 */
export async function getLectureById(
  materialId: string,
  customClient?: SupabaseClient | null
): Promise<LectureServiceResult<TeacherLectureMaterial>> {
  const auth = await getAuthenticatedDb(customClient);
  if (!auth.ok) return auth;

  try {
    const { data, error } = await auth.client
      .from('teacher_materials')
      .select('id, owner_user_id, material_type, title, content, status, metadata, created_at, updated_at')
      .eq('id', materialId)
      .eq('owner_user_id', auth.userId)
      .eq('material_type', 'lecture_content')
      .maybeSingle();

    if (error) {
      return {
        ok: false,
        errorCode: error.code === '42501' ? 'RLS_DENIED' : 'UNKNOWN_ERROR',
        message: error.message || 'Không thể mở bài thuyết giảng.',
      };
    }

    if (!data) {
      return {
        ok: false,
        errorCode: 'SOURCE_NOT_FOUND',
        message: 'Không tìm thấy bài thuyết giảng hoặc bạn không có quyền truy cập.',
      };
    }

    return {
      ok: true,
      data: mapDbRowToLectureMaterial(data as Record<string, unknown>),
    };
  } catch {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      message: 'Mất kết nối mạng khi mở bài thuyết giảng.',
    };
  }
}

/**
 * 4. Lưu chỉnh sửa bài thuyết giảng với khóa lạc quan `updated_at` và sao lưu cục bộ.
 * - KHÔNG gọi lại AI khi lưu.
 * - KHÔNG đụng chạm tới bản ghi giáo án nguồn.
 */
export async function saveLectureChanges(
  material: TeacherLectureMaterial,
  options?: { forceOverwrite?: boolean; customClient?: SupabaseClient | null }
): Promise<LectureServiceResult<TeacherLectureMaterial>> {
  const auth = await getAuthenticatedDb(options?.customClient);
  if (!auth.ok) return auth;

  const trimmedTitle = material.title.trim();
  if (!trimmedTitle || trimmedTitle.length > 300) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: 'Tiêu đề bài thuyết giảng phải từ 1 đến 300 ký tự.',
    };
  }

  writeLocalLectureBackup(auth.userId, material);

  try {
    let query = auth.client
      .from('teacher_materials')
      .update({
        title: trimmedTitle,
        content: material.content,
        status: material.status,
        metadata: material.metadata,
      })
      .eq('id', material.id)
      .eq('owner_user_id', auth.userId);

    if (!options?.forceOverwrite && material.serverUpdatedAt) {
      query = query.eq('updated_at', material.serverUpdatedAt);
    }

    const { data, error } = await query
      .select('id, owner_user_id, material_type, title, content, status, metadata, created_at, updated_at')
      .maybeSingle();

    if (error) {
      return {
        ok: false,
        errorCode: error.code === '42501' ? 'RLS_DENIED' : 'SAVE_FAILED',
        message: error.message || 'Không thể lưu thay đổi bài thuyết giảng.',
      };
    }

    if (!data) {
      const latestRes = await getLectureById(material.id, auth.client);
      return {
        ok: false,
        errorCode: 'CONFLICT',
        message:
          'Bài thuyết giảng này vừa được cập nhật ở một tab hoặc thiết bị khác. Vui lòng chọn giữ bản hiện tại hoặc tải bản mới nhất.',
        remoteMaterial: latestRes.ok ? latestRes.data : undefined,
      };
    }

    const updated = mapDbRowToLectureMaterial(data as Record<string, unknown>);
    clearLocalLectureBackup(auth.userId, material.id);
    return { ok: true, data: updated };
  } catch {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      message:
        'Mất kết nối mạng khi lưu bài thuyết giảng. Nội dung chỉnh sửa đã được giữ tạm trên thiết bị để tránh mất dữ liệu.',
    };
  }
}

/**
 * 5. Sao chép một bài thuyết giảng thành bản nháp mới.
 * - BẮT BUỘC kiểm tra quyền `canCreateNew` (`lecture.generate`) để không cho tài khoản
 *   hết hạn gói PLUS / BASIC / FREE vượt qua kiểm soát entitlement (kết hợp RLS Migration 05).
 * - Không sửa bản gốc, loại bỏ `source_request_id` cũ.
 */
export async function duplicateLectureMaterial(
  source: TeacherLectureMaterial,
  options: { canCreateNew: boolean; customClient?: SupabaseClient | null }
): Promise<LectureServiceResult<TeacherLectureMaterial>> {
  if (!options.canCreateNew) {
    return {
      ok: false,
      errorCode: 'FEATURE_LOCKED',
      message:
        'Sao chép tạo bản ghi bài thuyết giảng mới yêu cầu gói PLUS đang còn hiệu lực.',
    };
  }

  const auth = await getAuthenticatedDb(options.customClient);
  if (!auth.ok) return auth;

  const baseTitle = source.title.replace(/\s*\(Bản sao(?:\s*\d+)?\)\s*$/i, '').trim();
  const copyTitle = `${baseTitle} (Bản sao)`.slice(0, 300);

  const clonedMetadata = { ...(source.metadata as unknown as Record<string, unknown>) };
  delete clonedMetadata.source_request_id;
  clonedMetadata.duplicated_from_id = source.id;

  const clonedContent: StructuredLectureContent = JSON.parse(JSON.stringify(source.content));
  clonedContent.generalInfo.lectureTitle = copyTitle;

  try {
    const { data, error } = await auth.client
      .from('teacher_materials')
      .insert({
        owner_user_id: auth.userId,
        material_type: 'lecture_content',
        title: copyTitle,
        content: clonedContent,
        status: 'draft',
        metadata: clonedMetadata,
      })
      .select('id, owner_user_id, material_type, title, content, status, metadata, created_at, updated_at')
      .single();

    if (error || !data) {
      return {
        ok: false,
        errorCode: error?.code === '42501' ? 'FEATURE_LOCKED' : 'SAVE_FAILED',
        message:
          error?.code === '42501'
            ? 'Tài khoản hiện tại không đủ quyền PLUS để tạo bản sao bài thuyết giảng mới.'
            : error?.message || 'Không thể sao chép bài thuyết giảng.',
      };
    }

    return {
      ok: true,
      data: mapDbRowToLectureMaterial(data as Record<string, unknown>),
    };
  } catch {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      message: 'Mất kết nối mạng khi sao chép bài thuyết giảng.',
    };
  }
}

/**
 * 6. Cập nhật trạng thái bài thuyết giảng (`draft` | `confirmed` | `archived`).
 */
export async function updateLectureStatus(
  materialId: string,
  status: LessonPlanMaterialStatus,
  customClient?: SupabaseClient | null
): Promise<LectureServiceResult<TeacherLectureMaterial>> {
  const auth = await getAuthenticatedDb(customClient);
  if (!auth.ok) return auth;

  try {
    const { data, error } = await auth.client
      .from('teacher_materials')
      .update({ status })
      .eq('id', materialId)
      .eq('owner_user_id', auth.userId)
      .eq('material_type', 'lecture_content')
      .select('id, owner_user_id, material_type, title, content, status, metadata, created_at, updated_at')
      .single();

    if (error || !data) {
      return {
        ok: false,
        errorCode: error?.code === '42501' ? 'RLS_DENIED' : 'SAVE_FAILED',
        message: error?.message || 'Không thể cập nhật trạng thái bài thuyết giảng.',
      };
    }

    return {
      ok: true,
      data: mapDbRowToLectureMaterial(data as Record<string, unknown>),
    };
  } catch {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      message: 'Mất kết nối mạng khi cập nhật trạng thái.',
    };
  }
}

/**
 * 7. Xóa một bài thuyết giảng thuộc sở hữu giáo viên hiện tại (không ảnh hưởng giáo án nguồn).
 */
export async function deleteLectureMaterial(
  materialId: string,
  customClient?: SupabaseClient | null
): Promise<LectureServiceResult<{ deletedId: string }>> {
  const auth = await getAuthenticatedDb(customClient);
  if (!auth.ok) return auth;

  try {
    const { error } = await auth.client
      .from('teacher_materials')
      .delete()
      .eq('id', materialId)
      .eq('owner_user_id', auth.userId)
      .eq('material_type', 'lecture_content');

    if (error) {
      return {
        ok: false,
        errorCode: error.code === '42501' ? 'RLS_DENIED' : 'UNKNOWN_ERROR',
        message: error.message || 'Không thể xóa bài thuyết giảng.',
      };
    }

    clearLocalLectureBackup(auth.userId, materialId);
    return { ok: true, data: { deletedId: materialId } };
  } catch {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      message: 'Mất kết nối mạng khi xóa bài thuyết giảng.',
    };
  }
}
