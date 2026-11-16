import { supabase, isSupabaseConfigured } from '../lib/supabase';
import type { GeneratedExam } from '../types';
import type { User } from '@supabase/supabase-js';

/**
 * ============================================================================
 * LƯU TRỮ ĐỀ KIỂM TRA CÁ NHÂN (BẢN NHÁP + ĐỀ ĐÃ HOÀN THIỆN)
 * ============================================================================
 * Nguồn dữ liệu bền vững: bảng public.exam_sets (đã tồn tại trong CSDL,
 * đã bật RLS theo teacher_id = auth.uid()). KHÔNG tạo bảng mới, KHÔNG ghi
 * vào public.question_bank.
 *
 * Đặc điểm:
 *  - Mỗi bản nháp là 1 dòng exam_sets, sở hữu bởi đúng teacher_id.
 *  - Nội dung câu hỏi được lưu DUY NHẤT trong cột jsonb `questions` dưới dạng
 *    bản sao độc lập (snapshot) -> sửa đề không đụng tới ngân hàng gốc.
 *  - Khóa lạc quan (optimistic lock) dùng cột `updated_at` để chống ghi đè
 *    âm thầm khi cùng một đề được mở ở 2 tab / 2 thiết bị.
 *  - Luôn có bản sao lưu cục bộ (localStorage) để không mất dữ liệu khi mất
 *    mạng hoặc đóng trình duyệt đột ngột. Bản cục bộ KHÔNG được coi là bằng
 *    chứng "đã lưu thành công" khi tài khoản đã đăng nhập.
 * ============================================================================
 */

const LOCAL_LIST_KEY_PREFIX = 'eduflow_saved_exams_';
const LOCAL_BACKUP_KEY_PREFIX = 'eduflow_exam_draft_backup_';
const ACTIVE_DRAFT_KEY_PREFIX = 'eduflow_active_draft_';
const memoryStore: Record<string, string> = {};

export type ExamSaveFailureReason =
  | 'conflict'      /** Máy chủ đã có phiên bản mới hơn (tab/thiết bị khác vừa lưu) */
  | 'offline'       /** Không gọi được Supabase (mất mạng / lỗi tạm thời) -> đã giữ bản cục bộ */
  | 'unauthorized'  /** RLS / phiên đăng nhập không hợp lệ */
  | 'error';        /** Lỗi khác từ Supabase */

export interface ExamSaveResult {
  success: boolean;
  id: string;
  error?: string;
  /** Lý do thất bại (để UI hiển thị đúng trạng thái) */
  reason?: ExamSaveFailureReason;
  /** Mốc updated_at máy chủ xác nhận sau khi lưu thành công */
  serverUpdatedAt?: string;
  /** Khi xung đột: bản đề hiện có trên máy chủ */
  remoteExam?: GeneratedExam;
  /** Chỉ lưu được cục bộ (khách/demo/mất mạng) */
  localOnly?: boolean;
}

/* ==========================================================================
 * TIỆN ÍCH CƠ BẢN
 * ========================================================================== */

export function isUuid(str?: string | null): boolean {
  if (!str) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str);
}

export function ensureValidUuid(id?: string): string {
  if (isUuid(id)) return id!;
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch (_e) {
    /* ignore */
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function safeGetStorage(key: string): string | null {
  try {
    if (typeof localStorage !== 'undefined') {
      return localStorage.getItem(key);
    }
  } catch (_e) {
    /* ignore */
  }
  return memoryStore[key] || null;
}

function safeSetStorage(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value);
    }
  } catch (_e) {
    /* ignore */
  }
  memoryStore[key] = value;
}

function safeRemoveStorage(key: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(key);
    }
  } catch (_e) {
    /* ignore */
  }
  delete memoryStore[key];
}

/**
 * Tài khoản có thể ghi thật vào Supabase hay không.
 * - Phải có cấu hình Supabase
 * - Phải là tài khoản Supabase Auth thật (UUID) — tài khoản demo `demo-teacher-001`
 *   không có auth.uid() nên RLS sẽ chặn, vì vậy chỉ lưu cục bộ.
 */
export function canPersistToServer(user: User | null | undefined): boolean {
  return Boolean(isSupabaseConfigured() && supabase && user && isUuid(user.id));
}

export function getTeacherScopeId(user: User | null | undefined): string {
  return user?.id || 'guest-teacher';
}

function listKey(user: User | null | undefined): string {
  return `${LOCAL_LIST_KEY_PREFIX}${getTeacherScopeId(user)}`;
}

function backupKey(user: User | null | undefined, examId: string): string {
  return `${LOCAL_BACKUP_KEY_PREFIX}${getTeacherScopeId(user)}_${examId}`;
}

export function getActiveDraftExamId(user: User | null | undefined): string | null {
  return safeGetStorage(`${ACTIVE_DRAFT_KEY_PREFIX}${getTeacherScopeId(user)}`);
}

export function setActiveDraftExamId(user: User | null | undefined, examId: string | null): void {
  const key = `${ACTIVE_DRAFT_KEY_PREFIX}${getTeacherScopeId(user)}`;
  if (!examId) {
    safeRemoveStorage(key);
  } else {
    safeSetStorage(key, examId);
  }
}

export function clearActiveDraftExamId(user: User | null | undefined): void {
  safeRemoveStorage(`${ACTIVE_DRAFT_KEY_PREFIX}${getTeacherScopeId(user)}`);
}

/* ==========================================================================
 * ÁNH XẠ DÒNG SUPABASE <-> GeneratedExam
 * ========================================================================== */

/** Khóa con lưu metadata riêng của EduFlow trong cột jsonb lesson_plan_info */
const META_KEY = '_eduflow';

export function mapDbRowToExam(row: any): GeneratedExam {
  const lessonPlanInfo = row?.lesson_plan_info;
  const meta = lessonPlanInfo && typeof lessonPlanInfo === 'object' ? lessonPlanInfo[META_KEY] : undefined;

  return {
    id: row.id,
    teacherId: row.teacher_id,
    title: row.title,
    subject: row.subject,
    grade: String(row.grade),
    durationMinutes: Number(row.duration_minutes) || 45,
    questionFormat: row.question_format || 'mcq',
    totalQuestions: Number(row.total_questions) || 0,
    totalScore: Number(row.total_score) || 0,
    variantCode: row.variant_code || '101',
    questions: Array.isArray(row.questions) ? row.questions : [],
    matrix: Array.isArray(row.matrix) ? row.matrix : [],
    lessonPlanSummary:
      lessonPlanInfo && (lessonPlanInfo.fileName || lessonPlanInfo.lessonTitle)
        ? {
            fileName: lessonPlanInfo.fileName || '',
            lessonTitle: lessonPlanInfo.lessonTitle || '',
            objectivesSummary: lessonPlanInfo.objectivesSummary,
          }
        : undefined,
    status: row.status === 'approved' ? 'approved' : 'draft',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    serverUpdatedAt: row.updated_at,
    revision: Number(meta?.revision) || 1,
    parentExamId: meta?.parentExamId || undefined,
    pendingSync: false,
  };
}

export function mapExamToDbPayload(exam: GeneratedExam, teacherId: string): Record<string, any> {
  const lessonPlanInfo: Record<string, any> = {
    ...(exam.lessonPlanSummary || {}),
    [META_KEY]: {
      revision: exam.revision || 1,
      parentExamId: exam.parentExamId || null,
      clientSavedAt: new Date().toISOString(),
    },
  };

  return {
    id: exam.id,
    teacher_id: teacherId,
    title: exam.title,
    subject: exam.subject,
    grade: exam.grade,
    duration_minutes: Math.max(1, Number(exam.durationMinutes) || 45),
    question_format: exam.questionFormat || 'mcq',
    total_questions: Math.max(0, Number(exam.totalQuestions) || exam.questions.length),
    total_score: Number(exam.totalScore) || 0,
    variant_code: exam.variantCode || '101',
    questions: exam.questions,
    matrix: exam.matrix,
    lesson_plan_info: lessonPlanInfo,
    status: exam.status || 'draft',
    // KHÔNG gửi updated_at: trigger `set_exam_sets_updated_at` tự sinh trên server.
  };
}

/* ==========================================================================
 * SAO LƯU CỤC BỘ
 * ========================================================================== */

function writeLocalBackup(exam: GeneratedExam, user: User | null | undefined, pendingSync: boolean): void {
  const snapshot: GeneratedExam = {
    ...exam,
    pendingSync,
    updatedAt: new Date().toISOString(),
  };
  try {
    safeSetStorage(backupKey(user, exam.id), JSON.stringify(snapshot));
  } catch (err) {
    console.warn('[ExamStorageService] Không ghi được bản sao lưu cục bộ:', err);
  }

  // Đồng thời cập nhật danh sách cache để thư viện hiển thị ngay
  try {
    const key = listKey(user);
    const raw = safeGetStorage(key);
    const existing: GeneratedExam[] = raw ? JSON.parse(raw) : [];
    const filtered = existing.filter((e) => e.id !== exam.id);
    filtered.unshift(snapshot);
    safeSetStorage(key, JSON.stringify(filtered.slice(0, 100)));
  } catch (err) {
    console.warn('[ExamStorageService] Không ghi được cache danh sách đề:', err);
  }
}

/**
 * Đọc bản sao lưu cục bộ của một đề (dùng để khôi phục sau khi trình duyệt
 * bị đóng đột ngột hoặc khi mất mạng chưa kịp đồng bộ).
 */
export function readLocalDraftBackup(
  examId: string,
  user: User | null | undefined
): GeneratedExam | null {
  try {
    const raw = safeGetStorage(backupKey(user, examId));
    if (!raw) return null;
    return JSON.parse(raw) as GeneratedExam;
  } catch {
    return null;
  }
}

export function clearLocalDraftBackup(examId: string, user: User | null | undefined): void {
  safeRemoveStorage(backupKey(user, examId));
}

/** Liệt kê toàn bộ bản sao lưu cục bộ đang có (phục vụ khôi phục / kiểm thử). */
export function listLocalDraftBackups(user: User | null | undefined): GeneratedExam[] {
  const scope = `${LOCAL_BACKUP_KEY_PREFIX}${getTeacherScopeId(user)}_`;
  const results: GeneratedExam[] = [];

  try {
    if (typeof localStorage !== 'undefined') {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key || !key.startsWith(scope)) continue;
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        try {
          results.push(JSON.parse(raw) as GeneratedExam);
        } catch {
          /* bỏ qua bản ghi hỏng */
        }
      }
    }
  } catch {
    /* ignore */
  }

  Object.keys(memoryStore).forEach((key) => {
    if (!key.startsWith(scope)) return;
    try {
      results.push(JSON.parse(memoryStore[key]) as GeneratedExam);
    } catch {
      /* ignore */
    }
  });

  return results;
}

/* ==========================================================================
 * LƯU ĐỀ (INSERT / UPDATE có kiểm soát xung đột)
 * ========================================================================== */

async function fetchRemoteExam(examId: string, teacherId: string): Promise<GeneratedExam | null> {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase
      .from('exam_sets')
      .select('*')
      .eq('id', examId)
      .eq('teacher_id', teacherId)
      .maybeSingle();

    if (error || !data) return null;
    return mapDbRowToExam(data);
  } catch {
    return null;
  }
}

function isNetworkError(error: any): boolean {
  if (!error) return false;
  const message = String(error.message || '').toLowerCase();
  return (
    error.code === 'NETWORK_ERROR' ||
    message.includes('failed to fetch') ||
    message.includes('networkerror') ||
    message.includes('network request failed') ||
    message.includes('load failed') ||
    message.includes('timeout')
  );
}

/**
 * Lưu đề vào Supabase theo cơ chế:
 *  - Chưa từng lưu (không có serverUpdatedAt) -> INSERT
 *  - Đã lưu -> UPDATE kèm điều kiện updated_at = bản đang có (optimistic lock)
 *  - Nếu điều kiện không khớp -> trả về `reason: 'conflict'` + bản remote để UI xử lý
 *
 * Dù thành công hay thất bại, bản cục bộ luôn được cập nhật để không mất dữ liệu.
 */
export async function saveExamToStorage(
  exam: GeneratedExam,
  user: User | null
): Promise<ExamSaveResult> {
  const teacherId = user?.id || null;
  const examId = teacherId && isUuid(teacherId) ? ensureValidUuid(exam.id) : (exam.id || ensureValidUuid());

  const preparedExam: GeneratedExam = {
    ...exam,
    id: examId,
    teacherId: teacherId || 'guest-teacher',
    status: exam.status === 'approved' ? 'approved' : 'draft',
    updatedAt: new Date().toISOString(),
  };

  // ---------------------------------------------------------------------
  // 1. Không thể ghi server (chưa đăng nhập / tài khoản demo / chưa cấu hình)
  // ---------------------------------------------------------------------
  if (!canPersistToServer(user) || !supabase || !teacherId) {
    writeLocalBackup(preparedExam, user, false);
    return {
      success: true,
      id: examId,
      localOnly: true,
    };
  }

  const payload = mapExamToDbPayload(preparedExam, teacherId);

  try {
    const baseVersion = exam.serverUpdatedAt;

    // -------------------------------------------------------------------
    // 2. INSERT (chưa từng đồng bộ lên server)
    // -------------------------------------------------------------------
    if (!baseVersion) {
      const { data, error } = await supabase
        .from('exam_sets')
        .insert(payload)
        .select('updated_at')
        .maybeSingle();

      if (!error && data) {
        writeLocalBackup({ ...preparedExam, serverUpdatedAt: data.updated_at }, user, false);
        return { success: true, id: examId, serverUpdatedAt: data.updated_at };
      }

      if (error) {
        // Trùng khóa: đề đã tồn tại (ví dụ tab khác vừa tạo) -> chuyển sang UPDATE có khóa
        const isDuplicate =
          error.code === '23505' ||
          String(error.message || '').toLowerCase().includes('duplicate key');

        if (!isDuplicate) {
          const localOnly = isNetworkError(error);
          writeLocalBackup(preparedExam, user, true);
          return {
            success: false,
            id: examId,
            error: error.message,
            reason: localOnly ? 'offline' : (error.code === '42501' ? 'unauthorized' : 'error'),
            localOnly,
          };
        }

        const remote = await fetchRemoteExam(examId, teacherId);
        if (!remote) {
          writeLocalBackup(preparedExam, user, true);
          return {
            success: false,
            id: examId,
            error: 'Không thể xác định bản ghi hiện có trên máy chủ.',
            reason: 'error',
          };
        }
        // Ghi đè có kiểm soát lên đúng phiên bản vừa đọc
        return updateExamWithLock(preparedExam, user, teacherId, remote.serverUpdatedAt!, payload);
      }
    } else {
      // ---------------------------------------------------------------
      // 3. UPDATE có khóa lạc quan
      // ---------------------------------------------------------------
      return updateExamWithLock(preparedExam, user, teacherId, baseVersion, payload);
    }
  } catch (err: any) {
    console.error('[ExamStorageService] Ngoại lệ khi lưu đề:', err);
    writeLocalBackup(preparedExam, user, true);
    return {
      success: false,
      id: examId,
      error: err?.message || 'Lỗi không xác định khi lưu đề',
      reason: isNetworkError(err) ? 'offline' : 'error',
      localOnly: isNetworkError(err),
    };
  }

  // Nhánh INSERT không lỗi nhưng không trả dữ liệu (RLS chặn SELECT sau insert)
  writeLocalBackup(preparedExam, user, true);
  return {
    success: false,
    id: examId,
    error: 'Máy chủ không xác nhận dữ liệu vừa lưu. Bản nháp đã được giữ trên thiết bị này.',
    reason: 'unauthorized',
    localOnly: true,
  };
}

async function updateExamWithLock(
  exam: GeneratedExam,
  user: User | null,
  teacherId: string,
  baseVersion: string,
  payload: Record<string, any>
): Promise<ExamSaveResult> {
  if (!supabase) {
    writeLocalBackup(exam, user, true);
    return { success: false, id: exam.id, error: 'Supabase chưa sẵn sàng.', reason: 'offline' };
  }

  const { data, error } = await supabase
    .from('exam_sets')
    .update(payload)
    .eq('id', exam.id)
    .eq('teacher_id', teacherId)
    .eq('updated_at', baseVersion)
    .select('updated_at')
    .maybeSingle();

  if (!error && data) {
    writeLocalBackup({ ...exam, serverUpdatedAt: data.updated_at }, user, false);
    return { success: true, id: exam.id, serverUpdatedAt: data.updated_at };
  }

  if (error) {
    const offline = isNetworkError(error);
    writeLocalBackup(exam, user, true);
    return {
      success: false,
      id: exam.id,
      error: error.message,
      reason: offline ? 'offline' : (error.code === '42501' ? 'unauthorized' : 'error'),
      localOnly: offline,
    };
  }

  // Không có error nhưng không có dòng nào khớp -> xảy ra 1 trong 2 tình huống:
  //  (a) có người vừa lưu bản mới (xung đột phiên bản)
  //  (b) đề đã bị xóa ở nơi khác
  const remote = await fetchRemoteExam(exam.id, teacherId);

  if (remote) {
    writeLocalBackup(exam, user, true);
    return {
      success: false,
      id: exam.id,
      error: 'Đề này vừa được cập nhật ở một phiên làm việc khác. Cần chọn bản cần giữ.',
      reason: 'conflict',
      remoteExam: remote,
      localOnly: true,
    };
  }

  // Đề không còn trên máy chủ -> tạo lại bản ghi mới với nội dung hiện tại
  const { data: inserted, error: insertError } = await supabase
    .from('exam_sets')
    .insert(payload)
    .select('updated_at')
    .maybeSingle();

  if (!insertError && inserted) {
    writeLocalBackup({ ...exam, serverUpdatedAt: inserted.updated_at }, user, false);
    return { success: true, id: exam.id, serverUpdatedAt: inserted.updated_at };
  }

  writeLocalBackup(exam, user, true);
  return {
    success: false,
    id: exam.id,
    error: insertError?.message || 'Không thể tạo lại đề trên máy chủ.',
    reason: isNetworkError(insertError) ? 'offline' : 'error',
    localOnly: isNetworkError(insertError),
  };
}

/* ==========================================================================
 * TẢI DANH SÁCH ĐỀ CÁ NHÂN
 * ========================================================================== */

/**
 * Tải danh sách đề của giáo viên.
 * - Ưu tiên dữ liệu Supabase
 * - Bản cục bộ chưa đồng bộ (pendingSync) được giữ lại và hiển thị
 * - Không bao giờ trả về đề của tài khoản khác
 */
export async function getSavedExamsFromStorage(user: User | null): Promise<GeneratedExam[]> {
  const localExams = readLocalList(user);

  if (canPersistToServer(user) && supabase && user) {
    try {
      const { data, error } = await supabase
        .from('exam_sets')
        .select('*')
        .eq('teacher_id', user.id)
        .order('updated_at', { ascending: false });

      if (!error && data) {
        const remoteList: GeneratedExam[] = data.map(mapDbRowToExam);
        const remoteIds = new Set(remoteList.map((e) => e.id));

        // Bản cục bộ chưa đồng bộ (hoặc mới hơn bản remote) được giữ lại
        const pendingLocal = localExams.filter((local) => {
          if (!remoteIds.has(local.id)) return true;
          if (!local.pendingSync) return false;
          const remote = remoteList.find((r) => r.id === local.id);
          if (!remote?.serverUpdatedAt || !local.serverUpdatedAt) return true;
          return new Date(local.updatedAt).getTime() > new Date(remote.serverUpdatedAt).getTime();
        });

        // Bản local đang pending thay thế bản remote tương ứng để không hiển thị trùng
        const pendingIds = new Set(pendingLocal.map((p) => p.id));
        const merged = [...remoteList.filter((r) => !pendingIds.has(r.id)), ...pendingLocal];

        merged.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

        safeSetStorage(listKey(user), JSON.stringify(merged.slice(0, 100)));
        return merged;
      }

      if (error) {
        console.warn('[ExamStorageService] Lỗi tải danh sách đề từ Supabase:', error.message);
      }
    } catch (err: any) {
      console.warn('[ExamStorageService] Không tải được từ Supabase, dùng bản cục bộ:', err?.message);
    }
  }

  return localExams;
}

export function readLocalList(user: User | null | undefined): GeneratedExam[] {
  try {
    const raw = safeGetStorage(listKey(user));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as GeneratedExam[]) : [];
  } catch {
    return [];
  }
}

/* ==========================================================================
 * ĐỔI TÊN / NHÂN BẢN / XÓA
 * ========================================================================== */

export async function renameExamInStorage(
  examId: string,
  newTitle: string,
  user: User | null
): Promise<{ success: boolean; error?: string }> {
  const title = newTitle.trim();
  if (!title) return { success: false, error: 'Tên đề không được để trống.' };

  const list = readLocalList(user);
  const target = list.find((e) => e.id === examId);
  if (!target) return { success: false, error: 'Không tìm thấy đề cần đổi tên.' };

  const updated: GeneratedExam = { ...target, title, updatedAt: new Date().toISOString() };
  const res = await saveExamToStorage(updated, user);
  return res.success ? { success: true } : { success: false, error: res.error };
}

/**
 * Nhân bản một đề thành bản nháp mới thuộc cùng giáo viên.
 * Bản sao có ID mới, không liên kết phiên bản với bản gốc (chỉ lưu parentExamId).
 */
export async function duplicateExamInStorage(
  exam: GeneratedExam,
  user: User | null,
  options: { titleSuffix?: string } = {}
): Promise<{ success: boolean; exam?: GeneratedExam; error?: string }> {
  const suffix = options.titleSuffix ?? ' (Bản sao)';
  const duplicate: GeneratedExam = {
    ...JSON.parse(JSON.stringify(exam)),
    id: ensureValidUuid(),
    title: `${exam.title}${suffix}`,
    status: 'draft',
    parentExamId: exam.id,
    revision: 1,
    serverUpdatedAt: undefined,
    pendingSync: false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const res = await saveExamToStorage(duplicate, user);
  if (!res.success) {
    return { success: false, error: res.error };
  }

  return {
    success: true,
    exam: { ...duplicate, id: res.id, serverUpdatedAt: res.serverUpdatedAt },
  };
}

export async function deleteExamFromStorage(examId: string, user: User | null): Promise<boolean> {
  let serverDeleted = true;

  if (canPersistToServer(user) && supabase && user) {
    try {
      const { error } = await supabase
        .from('exam_sets')
        .delete()
        .eq('id', examId)
        .eq('teacher_id', user.id);

      if (error) {
        console.warn('[ExamStorageService] Lỗi xóa đề trên Supabase:', error.message);
        serverDeleted = false;
      }
    } catch (err) {
      console.warn('[ExamStorageService] Không xóa được đề trên Supabase:', err);
      serverDeleted = false;
    }
  }

  try {
    const list = readLocalList(user).filter((e) => e.id !== examId);
    safeSetStorage(listKey(user), JSON.stringify(list));
  } catch {
    /* ignore */
  }

  clearLocalDraftBackup(examId, user);
  if (getActiveDraftExamId(user) === examId) {
    clearActiveDraftExamId(user);
  }
  return serverDeleted;
}

/** Xóa sạch cache cục bộ của một tài khoản (dùng cho kiểm thử / đăng xuất toàn bộ). */
export function clearLocalExamCache(user: User | null | undefined): void {
  safeRemoveStorage(listKey(user));
  clearActiveDraftExamId(user);
  listLocalDraftBackups(user).forEach((exam) => clearLocalDraftBackup(exam.id, user));
}
