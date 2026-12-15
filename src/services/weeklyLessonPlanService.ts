import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { isValidUuid } from './subscriptionService';
import {
  clearBoundedLocalBackup,
  readBoundedLocalBackup,
  writeBoundedLocalBackup,
} from '../utils/localBackupStorage';
import {
  mapDbRowToLessonPlanMaterial,
  type LessonPlanErrorCode,
  type LessonPlanResult,
} from './lessonPlanService';
import {
  getCurriculumFrameworkForLevel,
  type LessonPlanMaterialStatus,
  type TeacherLessonPlanMaterial,
} from '../types/lessonPlan';
import {
  validateAndNormalizeWeeklyPlanContent,
  validateWeeklyLessonPlanInput,
  type TeacherLessonMaterial,
  type TeacherWeeklyLessonPlanMaterial,
  type WeeklyLessonPlanContent,
  type WeeklyLessonPlanGenerateInput,
  type WeeklyLessonPlanMetadata,
} from '../types/weeklyLessonPlan';
import { getCurrentSchoolYear } from '../utils/schoolYear';

// ==============================================================================
// EDUFLOW V2 – PHASE 03B – SERVICE KẾ HOẠCH TUẦN & KHO GIÁO ÁN HỢP NHẤT
// ==============================================================================
// - Tái sử dụng Edge Function `ai-teaching-assistant` với taskType `lesson_plan.generate_weekly`.
// - Tái sử dụng bảng `public.teacher_materials` (`material_type = 'lesson_plan_weekly'`).
// - Hỗ trợ Kho giáo án hợp nhất (giáo án tiết + kế hoạch tuần), sao chép có kiểm soát
//   quyền, cập nhật trạng thái (draft / confirmed / archived) và liên kết ID ổn định.
// ==============================================================================

const WEEKLY_LOCAL_BACKUP_PREFIX = 'eduflow_v2_wlp_backup_';

export function writeLocalWeeklyPlanBackup(
  userId: string,
  material: TeacherWeeklyLessonPlanMaterial
): void {
  writeBoundedLocalBackup(WEEKLY_LOCAL_BACKUP_PREFIX, userId, material);
}

export function readLocalWeeklyPlanBackup(
  userId: string,
  materialId: string
): { savedLocallyAt: string; material: TeacherWeeklyLessonPlanMaterial } | null {
  return readBoundedLocalBackup<TeacherWeeklyLessonPlanMaterial>(
    WEEKLY_LOCAL_BACKUP_PREFIX,
    userId,
    materialId
  );
}

export function clearLocalWeeklyPlanBackup(userId: string, materialId: string): void {
  clearBoundedLocalBackup(WEEKLY_LOCAL_BACKUP_PREFIX, userId, materialId);
}

export function mapDbRowToWeeklyLessonPlanMaterial(
  row: Record<string, unknown>
): TeacherWeeklyLessonPlanMaterial {
  const rawMeta = (row.metadata && typeof row.metadata === 'object'
    ? row.metadata
    : {}) as Record<string, unknown>;

  const eduLevel =
    rawMeta.education_level === 'primary' ||
    rawMeta.education_level === 'lower_secondary' ||
    rawMeta.education_level === 'upper_secondary'
      ? rawMeta.education_level
      : 'lower_secondary';

  const normalizedRes = validateAndNormalizeWeeklyPlanContent(
    row.content,
    {
      educationLevel: eduLevel,
      grade: String(rawMeta.grade || '6'),
      subject: String(rawMeta.subject || ''),
      textbookSeries: String(rawMeta.textbook || ''),
      academicYear: String(rawMeta.academic_year || getCurrentSchoolYear()),
      semester:
        rawMeta.semester === '2' || rawMeta.semester === 'full_year' ? rawMeta.semester : '1',
      weekNumber: Number(rawMeta.week_number || 1),
      plannedPeriodCount: Number(rawMeta.period_count || 1),
    },
    { preservePostTeachingReflection: true }
  );

  const fallbackContent: WeeklyLessonPlanContent = {
    schemaVersion: 1,
    curriculumFramework: getCurriculumFrameworkForLevel(eduLevel),
    curriculumNotice: 'Bản nháp kế hoạch dạy học theo tuần.',
    missingSourceInfo: [],
    educationLevel: eduLevel,
    grade: String(rawMeta.grade || '6'),
    subject: String(rawMeta.subject || ''),
    academicYear: String(rawMeta.academic_year || getCurrentSchoolYear()),
    semester:
      rawMeta.semester === '2' || rawMeta.semester === 'full_year' ? rawMeta.semester : '1',
    weekNumber: Number(rawMeta.week_number || 1),
    textbookSeries: String(rawMeta.textbook || ''),
    plannedPeriodCount: Number(rawMeta.period_count || 1),
    weeklyObjectives: [],
    weeklyPeriods: [],
    requiredMaterials: [],
    assessmentNotes: '',
    teacherNotes: '',
    postTeachingReflection: '',
  };

  const content = normalizedRes.ok ? normalizedRes.data : fallbackContent;
  const totalDur = content.weeklyPeriods.reduce(
    (sum, p) => sum + (Number(p.durationMinutes) || 0),
    0
  );

  const statusRaw = String(row.status || 'draft');
  const status: LessonPlanMaterialStatus =
    statusRaw === 'confirmed' || statusRaw === 'archived' ? statusRaw : 'draft';

  const metadata: WeeklyLessonPlanMetadata = {
    education_level: eduLevel,
    grade: content.grade,
    subject: content.subject,
    textbook: content.textbookSeries,
    academic_year: content.academicYear,
    semester: content.semester,
    week_number: content.weekNumber,
    period_count: content.weeklyPeriods.length || content.plannedPeriodCount,
    total_duration_minutes: totalDur || Number(rawMeta.total_duration_minutes || 0),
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
    materialType: 'lesson_plan_weekly',
    title: String(row.title || `Kế hoạch tuần ${content.weekNumber}`),
    content,
    status,
    metadata,
    createdAt: String(row.created_at || updatedAt),
    updatedAt,
    serverUpdatedAt: updatedAt,
  };
}

export function mapDbRowToUnifiedLessonMaterial(
  row: Record<string, unknown>
): TeacherLessonMaterial {
  if (row.material_type === 'lesson_plan_weekly') {
    return mapDbRowToWeeklyLessonPlanMaterial(row);
  }
  return mapDbRowToLessonPlanMaterial(row);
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
 * 1. Gọi Edge Function `ai-teaching-assistant` với taskType `lesson_plan.generate_weekly`.
 */
export async function generateWeeklyLessonPlan(
  input: WeeklyLessonPlanGenerateInput,
  requestId: string,
  customClient?: SupabaseClient | null
): Promise<LessonPlanResult<TeacherWeeklyLessonPlanMaterial>> {
  const check = validateWeeklyLessonPlanInput(input);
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
        taskType: 'lesson_plan.generate_weekly',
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
        return {
          ok: false,
          errorCode: mapEdgeErrorCode(serverPayload.errorCode, errWithCtx.context?.status),
          message:
            typeof serverPayload.message === 'string'
              ? serverPayload.message
              : 'Không thể tạo kế hoạch tuần từ máy chủ AI.',
        };
      }

      return {
        ok: false,
        errorCode: 'NETWORK_ERROR',
        message: error.message || 'Không thể kết nối tới Edge Function `ai-teaching-assistant`.',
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
            : 'Máy chủ không trả về dữ liệu kế hoạch tuần hợp lệ.',
      };
    }

    return {
      ok: true,
      data: mapDbRowToWeeklyLessonPlanMaterial(payload.material as Record<string, unknown>),
      idempotentReplay: Boolean(payload.idempotentReplay),
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      message: err instanceof Error ? err.message : 'Lỗi kết nối khi tạo kế hoạch tuần.',
    };
  }
}

/**
 * 2. Tải toàn bộ Kho giáo án hợp nhất (Giáo án theo tiết + Kế hoạch tuần) từ `public.teacher_materials`.
 * - Không gọi AI, không tốn lượt; hoạt động bình thường cả khi hết hạn gói (bảo toàn dữ liệu).
 */
export async function listAllMyLessonMaterials(
  customClient?: SupabaseClient | null
): Promise<LessonPlanResult<TeacherLessonMaterial[]>> {
  const auth = await getAuthenticatedDb(customClient);
  if (!auth.ok) return auth;

  try {
    const { data, error } = await auth.client
      .from('teacher_materials')
      .select('id, owner_user_id, material_type, title, content, status, metadata, created_at, updated_at')
      .eq('owner_user_id', auth.userId)
      .in('material_type', ['lesson_plan_period', 'lesson_plan_weekly'])
      .order('updated_at', { ascending: false });

    if (error) {
      return {
        ok: false,
        errorCode: error.code === '42501' ? 'RLS_DENIED' : 'UNKNOWN_ERROR',
        message: error.message || 'Không thể tải Kho giáo án của tôi.',
      };
    }

    const rows = Array.isArray(data) ? data : [];
    return {
      ok: true,
      data: rows.map((r) => mapDbRowToUnifiedLessonMaterial(r as Record<string, unknown>)),
    };
  } catch {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      message: 'Mất kết nối mạng khi tải Kho giáo án của tôi.',
    };
  }
}

/**
 * 3. Lưu thay đổi Kế hoạch tuần với khóa lạc quan `updated_at` và sao lưu cục bộ.
 */
export async function saveWeeklyLessonPlanChanges(
  material: TeacherWeeklyLessonPlanMaterial,
  options?: { forceOverwrite?: boolean; customClient?: SupabaseClient | null }
): Promise<LessonPlanResult<TeacherWeeklyLessonPlanMaterial>> {
  const auth = await getAuthenticatedDb(options?.customClient);
  if (!auth.ok) return auth;

  const trimmedTitle = material.title.trim();
  if (!trimmedTitle || trimmedTitle.length > 300) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: 'Tiêu đề kế hoạch tuần phải từ 1 đến 300 ký tự.',
    };
  }

  writeLocalWeeklyPlanBackup(auth.userId, material);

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
        message: error.message || 'Không thể lưu thay đổi kế hoạch tuần.',
      };
    }

    if (!data) {
      const { data: latest } = await auth.client
        .from('teacher_materials')
        .select('id, owner_user_id, material_type, title, content, status, metadata, created_at, updated_at')
        .eq('id', material.id)
        .eq('owner_user_id', auth.userId)
        .maybeSingle();

      return {
        ok: false,
        errorCode: 'CONFLICT',
        message:
          'Kế hoạch tuần này vừa được cập nhật ở tab hoặc thiết bị khác. Vui lòng chọn giữ bản hiện tại hoặc tải bản mới nhất.',
        remoteMaterial: latest
          ? (mapDbRowToWeeklyLessonPlanMaterial(latest as Record<string, unknown>) as unknown as TeacherLessonPlanMaterial)
          : undefined,
      };
    }

    const updated = mapDbRowToWeeklyLessonPlanMaterial(data as Record<string, unknown>);
    clearLocalWeeklyPlanBackup(auth.userId, material.id);
    return { ok: true, data: updated };
  } catch {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      message: 'Mất kết nối mạng khi lưu kế hoạch tuần. Dữ liệu đã được giữ tạm trên máy.',
    };
  }
}

/**
 * 4. Sao chép một giáo án (tiết hoặc tuần) thành bản nháp mới thuộc sở hữu giáo viên hiện tại.
 * - Kiểm tra quyền tạo tài liệu trả phí (`canCreateNew`) trước khi gửi yêu cầu;
 *   tầng PostgreSQL RLS Migration 05 tiếp tục kiểm soát `fn_v2_user_has_material_feature`.
 * - Không sửa bản gốc, không sao chép `owner_user_id` của người khác, loại bỏ `source_request_id` cũ.
 */
export async function duplicateLessonMaterial(
  source: TeacherLessonMaterial,
  options: { canCreateNew: boolean; customClient?: SupabaseClient | null }
): Promise<LessonPlanResult<TeacherLessonMaterial>> {
  if (!options.canCreateNew) {
    return {
      ok: false,
      errorCode: 'FEATURE_LOCKED',
      message:
        'Chức năng sao chép tạo bản giáo án mới yêu cầu gói BASIC hoặc PLUS còn hiệu lực.',
    };
  }

  const auth = await getAuthenticatedDb(options.customClient);
  if (!auth.ok) return auth;

  const baseTitle = source.title.replace(/\s*\(Bản sao(?:\s*\d+)?\)\s*$/i, '').trim();
  const copyTitle = `${baseTitle} (Bản sao)`.slice(0, 300);

  const clonedMetadata = { ...(source.metadata as unknown as Record<string, unknown>) };
  delete clonedMetadata.source_request_id;
  clonedMetadata.duplicated_from_id = source.id;

  const clonedContent = JSON.parse(JSON.stringify(source.content));
  if (source.materialType === 'lesson_plan_period' && clonedContent?.generalInfo) {
    clonedContent.generalInfo.lessonTitle = copyTitle;
  }

  try {
    const { data, error } = await auth.client
      .from('teacher_materials')
      .insert({
        owner_user_id: auth.userId,
        material_type: source.materialType,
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
            ? 'Tài khoản hiện tại không đủ quyền tạo bản sao giáo án mới.'
            : error?.message || 'Không thể sao chép giáo án.',
      };
    }

    return {
      ok: true,
      data: mapDbRowToUnifiedLessonMaterial(data as Record<string, unknown>),
    };
  } catch {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      message: 'Mất kết nối mạng khi sao chép giáo án.',
    };
  }
}

/**
 * 5. Cập nhật trạng thái tài liệu (`draft` | `confirmed` | `archived`).
 * - Chuyển sang `archived` KHÔNG bao giờ xóa dữ liệu.
 */
export async function updateLessonMaterialStatus(
  materialId: string,
  status: LessonPlanMaterialStatus,
  customClient?: SupabaseClient | null
): Promise<LessonPlanResult<TeacherLessonMaterial>> {
  const auth = await getAuthenticatedDb(customClient);
  if (!auth.ok) return auth;

  try {
    const { data, error } = await auth.client
      .from('teacher_materials')
      .update({ status })
      .eq('id', materialId)
      .eq('owner_user_id', auth.userId)
      .select('id, owner_user_id, material_type, title, content, status, metadata, created_at, updated_at')
      .single();

    if (error || !data) {
      return {
        ok: false,
        errorCode: error?.code === '42501' ? 'RLS_DENIED' : 'SAVE_FAILED',
        message: error?.message || 'Không thể cập nhật trạng thái giáo án.',
      };
    }

    return {
      ok: true,
      data: mapDbRowToUnifiedLessonMaterial(data as Record<string, unknown>),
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
 * 6. Liên kết 1 giáo án theo tiết đã lưu vào đúng `periodId` của Kế hoạch tuần.
 * - Thao tác 1 chiều có chủ đích, chỉ lưu tham chiếu ID & tiêu đề, KHÔNG tạo vòng lặp autosave.
 */
export async function linkPeriodPlanToWeeklyPeriod(
  weeklyMaterial: TeacherWeeklyLessonPlanMaterial,
  periodId: string,
  periodPlan: Pick<TeacherLessonPlanMaterial, 'id' | 'title'>,
  customClient?: SupabaseClient | null
): Promise<LessonPlanResult<TeacherWeeklyLessonPlanMaterial>> {
  const targetExists = weeklyMaterial.content.weeklyPeriods.some((p) => p.periodId === periodId);
  if (!targetExists) {
    return {
      ok: false,
      errorCode: 'INVALID_INPUT',
      message: 'Không tìm thấy tiết học mục tiêu trong kế hoạch tuần.',
    };
  }

  const nextWeekly: TeacherWeeklyLessonPlanMaterial = {
    ...weeklyMaterial,
    content: {
      ...weeklyMaterial.content,
      weeklyPeriods: weeklyMaterial.content.weeklyPeriods.map((p) =>
        p.periodId === periodId
          ? {
              ...p,
              linkedLessonPlanId: periodPlan.id,
              linkedLessonPlanTitle: periodPlan.title,
            }
          : p
      ),
    },
  };

  return saveWeeklyLessonPlanChanges(nextWeekly, { customClient });
}
