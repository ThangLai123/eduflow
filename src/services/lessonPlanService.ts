import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { isValidUuid } from './subscriptionService';
import {
  clearBoundedLocalBackup,
  readBoundedLocalBackup,
  writeBoundedLocalBackup,
} from '../utils/localBackupStorage';
import { sanitizeAiUserMessage } from '../utils/aiErrorUx';
import {
  validateLessonPlanInput,
  validateAndNormalizeLessonPlanContent,
  getCurriculumFrameworkForLevel,
  type LessonPlanGenerateInput,
  type LessonPlanMaterialMetadata,
  type LessonPlanMaterialStatus,
  type StructuredLessonPlanContent,
  type TeacherLessonPlanMaterial,
} from '../types/lessonPlan';

// ==============================================================================
// EDUFLOW V2 – PHASE 03A – LESSON PLAN SERVICE (EDGE FUNCTION + teacher_materials)
// ==============================================================================
// - Gọi Supabase Edge Function `ai-teaching-assistant` (KHÔNG gọi trực tiếp Gemini
//   từ trình duyệt, KHÔNG gửi user_id hay planCode để tự khai báo quyền).
// - Đọc / cập nhật / xóa giáo án cá nhân trên `public.teacher_materials`.
// - Chống ghi đè đồng thời bằng khóa lạc quan `updated_at`.
// - Lưu sao lưu cục bộ theo userId + materialId khi mất mạng (không coi là đã lưu server).
// ==============================================================================

const LOCAL_BACKUP_PREFIX = 'eduflow_v2_lp_backup_';

export type LessonPlanErrorCode =
  | 'INVALID_INPUT'
  | 'UNAUTHENTICATED'
  | 'DEMO_ACCOUNT'
  | 'SUPABASE_NOT_CONFIGURED'
  | 'FEATURE_LOCKED'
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

export type LessonPlanResult<T> =
  | { ok: true; data: T; idempotentReplay?: boolean }
  | {
      ok: false;
      errorCode: LessonPlanErrorCode;
      message: string;
      remoteMaterial?: TeacherLessonPlanMaterial;
    };

export function createClientRequestId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    // fallback below
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function writeLocalLessonPlanBackup(
  userId: string,
  material: TeacherLessonPlanMaterial
): void {
  writeBoundedLocalBackup(LOCAL_BACKUP_PREFIX, userId, material);
}

export function readLocalLessonPlanBackup(
  userId: string,
  materialId: string
): { savedLocallyAt: string; material: TeacherLessonPlanMaterial } | null {
  return readBoundedLocalBackup<TeacherLessonPlanMaterial>(LOCAL_BACKUP_PREFIX, userId, materialId);
}

export function clearLocalLessonPlanBackup(userId: string, materialId: string): void {
  clearBoundedLocalBackup(LOCAL_BACKUP_PREFIX, userId, materialId);
}

export function mapDbRowToLessonPlanMaterial(
  row: Record<string, unknown>
): TeacherLessonPlanMaterial {
  const rawMeta = (row.metadata && typeof row.metadata === 'object'
    ? row.metadata
    : {}) as Record<string, unknown>;

  const eduLevel =
    rawMeta.education_level === 'primary' ||
    rawMeta.education_level === 'lower_secondary' ||
    rawMeta.education_level === 'upper_secondary'
      ? rawMeta.education_level
      : 'lower_secondary';

  const normalizedRes = validateAndNormalizeLessonPlanContent(
    row.content,
    {
      educationLevel: eduLevel,
      grade: String(rawMeta.grade || '6'),
      subject: String(rawMeta.subject || ''),
      lessonTitle: String(row.title || 'Kế hoạch bài dạy'),
      textbookSeries: String(rawMeta.textbook || ''),
      periodCount: Number(rawMeta.period_count || 1),
      periodDurationMinutes: Number(rawMeta.period_duration_minutes || 45),
    },
    { preservePostLessonReflection: true }
  );

  const fallbackContent: StructuredLessonPlanContent = {
    schemaVersion: 1,
    curriculumFramework: getCurriculumFrameworkForLevel(eduLevel),
    curriculumNotice: 'Bản nháp giáo án cá nhân.',
    missingSourceInfo: [],
    generalInfo: {
      lessonTitle: String(row.title || 'Kế hoạch bài dạy'),
      subject: String(rawMeta.subject || ''),
      educationLevel: eduLevel,
      grade: String(rawMeta.grade || '6'),
      textbookSeries: String(rawMeta.textbook || ''),
      periodCount: Number(rawMeta.period_count || 1),
      periodDurationMinutes: Number(rawMeta.period_duration_minutes || 45),
      teachingDate: '',
    },
    objectives: {
      knowledge: [],
      requiredOutcomes: [],
      generalCompetencies: [],
      specificCompetencies: [],
      qualities: [],
    },
    equipmentAndMaterials: {
      teacherEquipment: [],
      referenceMaterials: [],
      studentMaterials: [],
      practicalTools: [],
      note: '',
    },
    activities: [],
    assessment: {
      checkQuestions: [],
      criteria: [],
      expectedTeacherFeedback: '',
    },
    postLessonReflection: '',
  };

  const statusRaw = String(row.status || 'draft');
  const status: LessonPlanMaterialStatus =
    statusRaw === 'confirmed' || statusRaw === 'archived' ? statusRaw : 'draft';

  const metadata: LessonPlanMaterialMetadata = {
    education_level: eduLevel,
    grade: String(rawMeta.grade || '6'),
    subject: String(rawMeta.subject || ''),
    textbook: typeof rawMeta.textbook === 'string' ? rawMeta.textbook : '',
    period_count: Number(rawMeta.period_count || 1),
    period_duration_minutes: Number(rawMeta.period_duration_minutes || 45),
    week_number: typeof rawMeta.week_number === 'number' ? rawMeta.week_number : null,
    detail_level:
      rawMeta.detail_level === 'concise' ||
      rawMeta.detail_level === 'standard' ||
      rawMeta.detail_level === 'detailed'
        ? rawMeta.detail_level
        : 'standard',
    teaching_method:
      rawMeta.teaching_method === 'individual' ||
      rawMeta.teaching_method === 'group' ||
      rawMeta.teaching_method === 'discussion' ||
      rawMeta.teaching_method === 'practice' ||
      rawMeta.teaching_method === 'blended'
        ? rawMeta.teaching_method
        : 'blended',
    curriculum_framework: getCurriculumFrameworkForLevel(eduLevel),
    source_mode: rawMeta.source_mode === 'manual' ? 'manual' : 'ai_assisted',
    source_request_id:
      typeof rawMeta.source_request_id === 'string' ? rawMeta.source_request_id : undefined,
    ai_model: typeof rawMeta.ai_model === 'string' ? rawMeta.ai_model : undefined,
    schema_version: 1,
  };

  const updatedAt = String(row.updated_at || new Date().toISOString());

  return {
    id: String(row.id),
    ownerUserId: String(row.owner_user_id || ''),
    materialType: 'lesson_plan_period',
    title: String(row.title || 'Kế hoạch bài dạy'),
    content: normalizedRes.ok ? normalizedRes.data : fallbackContent,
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
  | { ok: false; errorCode: LessonPlanErrorCode; message: string }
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

function mapEdgeErrorCode(rawCode: unknown, status?: number): LessonPlanErrorCode {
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
      if (status === 429) return 'DAILY_QUOTA_EXCEEDED';
      if (status === 503) return 'AI_NOT_CONFIGURED';
      if (status === 504) return 'AI_TIMEOUT';
      return 'UNKNOWN_ERROR';
  }
}

/**
 * 1. Gọi Supabase Edge Function `ai-teaching-assistant` để tạo giáo án theo tiết.
 * - KHÔNG gửi user_id hay planCode từ frontend; backend tự xác định từ JWT & DB.
 * - KHÔNG trả dữ liệu giả nếu lỗi.
 */
export async function generatePeriodLessonPlan(
  input: LessonPlanGenerateInput,
  requestId: string,
  customClient?: SupabaseClient | null
): Promise<LessonPlanResult<TeacherLessonPlanMaterial>> {
  const validation = validateLessonPlanInput(input);
  if (!validation.valid) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: validation.errors[0],
    };
  }

  const auth = await getAuthenticatedDb(customClient);
  if (!auth.ok) return auth;

  try {
    const { data, error } = await auth.client.functions.invoke('ai-teaching-assistant', {
      body: {
        requestId,
        taskType: 'lesson_plan.generate_period',
        input,
      },
    });

    if (error) {
      // Cố gắng đọc JSON lỗi chi tiết từ Edge Function response context nếu có
      let serverPayload: Record<string, unknown> | null = null;
      const errWithCtx = error as { context?: Response; message?: string; name?: string };
      if (errWithCtx.context && typeof errWithCtx.context.json === 'function') {
        try {
          serverPayload = (await errWithCtx.context.json()) as Record<string, unknown>;
        } catch {
          serverPayload = null;
        }
      }

      if (serverPayload) {
        const mappedCode = mapEdgeErrorCode(serverPayload.errorCode, errWithCtx.context?.status);
        return {
          ok: false,
          errorCode: mappedCode,
          message: sanitizeAiUserMessage(serverPayload.message, mappedCode),
        };
      }

      const msgLower = String(error.message || '').toLowerCase();
      if (msgLower.includes('failed to fetch') || msgLower.includes('network') || msgLower.includes('failed to send a request')) {
        return {
          ok: false,
          errorCode: 'NETWORK_ERROR',
          message: sanitizeAiUserMessage(error.message, 'NETWORK_ERROR'),
        };
      }

      return {
        ok: false,
        errorCode: 'UNKNOWN_ERROR',
        message: sanitizeAiUserMessage(error.message, 'UNKNOWN_ERROR'),
      };
    }

    const payload = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
    if (!payload.success || !payload.material || typeof payload.material !== 'object') {
      return {
        ok: false,
        errorCode: mapEdgeErrorCode(payload.errorCode),
        message:
          typeof payload.message === 'string'
            ? payload.message
            : 'Máy chủ không trả về dữ liệu giáo án hợp lệ.',
      };
    }

    const material = mapDbRowToLessonPlanMaterial(payload.material as Record<string, unknown>);
    return {
      ok: true,
      data: material,
      idempotentReplay: Boolean(payload.idempotentReplay),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Lỗi kết nối khi tạo giáo án.';
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      message: msg,
    };
  }
}

/**
 * 2. Tải danh sách giáo án theo tiết cá nhân của giáo viên hiện tại từ `public.teacher_materials`.
 * - Không gọi AI, không tốn lượt sử dụng.
 * - Hoạt động bình thường cả khi tài khoản hết hạn gói (chính sách bảo toàn dữ liệu).
 */
export async function listMyLessonPlans(
  customClient?: SupabaseClient | null
): Promise<LessonPlanResult<TeacherLessonPlanMaterial[]>> {
  const auth = await getAuthenticatedDb(customClient);
  if (!auth.ok) return auth;

  try {
    const { data, error } = await auth.client
      .from('teacher_materials')
      .select('id, owner_user_id, material_type, title, content, status, metadata, created_at, updated_at')
      .eq('owner_user_id', auth.userId)
      .eq('material_type', 'lesson_plan_period')
      .order('updated_at', { ascending: false });

    if (error) {
      return {
        ok: false,
        errorCode: error.code === '42501' ? 'RLS_DENIED' : 'UNKNOWN_ERROR',
        message: error.message || 'Không thể tải kho giáo án cá nhân.',
      };
    }

    const rows = Array.isArray(data) ? data : [];
    return {
      ok: true,
      data: rows.map((r) => mapDbRowToLessonPlanMaterial(r as Record<string, unknown>)),
    };
  } catch {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      message: 'Mất kết nối khi tải danh sách giáo án cá nhân.',
    };
  }
}

/**
 * 3. Tải chi tiết 1 giáo án theo ID (RLS đảm bảo chỉ chủ sở hữu đọc được).
 */
export async function getLessonPlanById(
  materialId: string,
  customClient?: SupabaseClient | null
): Promise<LessonPlanResult<TeacherLessonPlanMaterial>> {
  const auth = await getAuthenticatedDb(customClient);
  if (!auth.ok) return auth;

  try {
    const { data, error } = await auth.client
      .from('teacher_materials')
      .select('id, owner_user_id, material_type, title, content, status, metadata, created_at, updated_at')
      .eq('id', materialId)
      .eq('owner_user_id', auth.userId)
      .maybeSingle();

    if (error) {
      return {
        ok: false,
        errorCode: error.code === '42501' ? 'RLS_DENIED' : 'UNKNOWN_ERROR',
        message: error.message || 'Không thể mở giáo án.',
      };
    }

    if (!data) {
      return {
        ok: false,
        errorCode: 'UNKNOWN_ERROR',
        message: 'Không tìm thấy giáo án hoặc bạn không có quyền truy cập.',
      };
    }

    return {
      ok: true,
      data: mapDbRowToLessonPlanMaterial(data as Record<string, unknown>),
    };
  } catch {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      message: 'Mất kết nối khi tải giáo án.',
    };
  }
}

/**
 * 4. Cập nhật nội dung giáo án đã lưu với khóa lạc quan (Optimistic Concurrency trên `updated_at`).
 * - Chống ghi đè phiên bản mới bằng phiên bản cũ khi mở nhiều tab hoặc autosave chậm.
 * - KHÔNG cho phép thay đổi `owner_user_id`.
 */
export async function saveLessonPlanChanges(
  material: TeacherLessonPlanMaterial,
  options?: { forceOverwrite?: boolean; customClient?: SupabaseClient | null }
): Promise<LessonPlanResult<TeacherLessonPlanMaterial>> {
  const auth = await getAuthenticatedDb(options?.customClient);
  if (!auth.ok) return auth;

  const trimmedTitle = material.title.trim();
  if (!trimmedTitle || trimmedTitle.length > 300) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: 'Tiêu đề giáo án phải từ 1 đến 300 ký tự.',
    };
  }

  // Luôn lưu bản sao cục bộ trước khi gọi mạng để chống mất dữ liệu khi rớt mạng
  writeLocalLessonPlanBackup(auth.userId, material);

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
        message: error.message || 'Không thể lưu thay đổi giáo án.',
      };
    }

    // Không có dòng nào khớp updated_at -> đã có phiên bản mới hơn trên máy chủ (Xung đột cập nhật!)
    if (!data) {
      const latestRes = await getLessonPlanById(material.id, auth.client);
      return {
        ok: false,
        errorCode: 'CONFLICT',
        message:
          'Giáo án này vừa được cập nhật ở một tab hoặc thiết bị khác. Vui lòng chọn giữ bản hiện tại hoặc tải bản mới nhất.',
        remoteMaterial: latestRes.ok ? latestRes.data : undefined,
      };
    }

    const updated = mapDbRowToLessonPlanMaterial(data as Record<string, unknown>);
    clearLocalLessonPlanBackup(auth.userId, material.id);
    return { ok: true, data: updated };
  } catch {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      message: 'Mất kết nối mạng khi lưu giáo án. Nội dung chỉnh sửa đã được giữ tạm trên máy để tránh mất dữ liệu.',
    };
  }
}

/**
 * 5. Xóa một giáo án cá nhân thuộc sở hữu giáo viên hiện tại.
 */
export async function deleteLessonPlan(
  materialId: string,
  customClient?: SupabaseClient | null
): Promise<LessonPlanResult<{ deletedId: string }>> {
  const auth = await getAuthenticatedDb(customClient);
  if (!auth.ok) return auth;

  try {
    const { error } = await auth.client
      .from('teacher_materials')
      .delete()
      .eq('id', materialId)
      .eq('owner_user_id', auth.userId);

    if (error) {
      return {
        ok: false,
        errorCode: error.code === '42501' ? 'RLS_DENIED' : 'UNKNOWN_ERROR',
        message: error.message || 'Không thể xóa giáo án.',
      };
    }

    clearLocalLessonPlanBackup(auth.userId, materialId);
    return { ok: true, data: { deletedId: materialId } };
  } catch {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      message: 'Mất kết nối mạng khi xóa giáo án.',
    };
  }
}
