import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import type { GeneratedExam } from '../types';
import {
  saveExamToStorage,
  readLocalDraftBackup,
  canPersistToServer,
  setActiveDraftExamId,
  ensureValidUuid,
  type ExamSaveResult,
} from '../services/examStorageService';
import { cloneExamDraft, computeDraftSignature, computeTotalScore } from '../utils/examDraftUtils';
import { generateMatrixFromQuestions } from '../services/examMatrixService';

/**
 * ============================================================================
 * useExamDraftAutosave – Tự động lưu bản nháp đề cá nhân
 * ============================================================================
 * Nguyên tắc:
 *  1. Debounce: chỉ lưu sau khi giáo viên ngừng thao tác (mặc định 1200ms).
 *  2. Tuần tự: mỗi lần lưu có số thứ tự (seq). Phản hồi của yêu cầu cũ không
 *     bao giờ ghi đè kết quả của yêu cầu mới.
 *  3. Không reset nội dung đang nhập: hook chỉ cập nhật metadata đồng bộ
 *     (serverUpdatedAt, updatedAt, revision), không gọi setExam với dữ liệu server.
 *  4. Không tạo bản nháp mới mỗi lần lưu: ID đề được giữ nguyên sau lần INSERT đầu.
 *  5. Chỉ báo "Đã lưu" khi máy chủ xác nhận. Mất mạng -> "Chưa đồng bộ" và tự
 *     thử lại khi có sự kiện `online`.
 *  6. Khi phát hiện máy chủ đã có phiên bản mới hơn -> trả về trạng thái
 *     `conflict` kèm bản remote để UI cho giáo viên chọn.
 * ============================================================================
 */

export type DraftSaveState =
  | 'idle'
  | 'dirty'
  | 'saving'
  | 'saved'
  | 'unsynced'
  | 'error'
  | 'conflict';

export interface DraftConflictInfo {
  remoteExam: GeneratedExam;
  message: string;
}

export interface UseExamDraftAutosaveOptions {
  user: User | null;
  /** Thời gian debounce (ms) */
  debounceMs?: number;
  /** Tắt autosave (ví dụ khi đang chọn câu hỏi chưa tạo đề) */
  enabled?: boolean;
  /** Gọi khi phát hiện xung đột phiên bản */
  onConflict?: (info: DraftConflictInfo) => void;
}

export interface UseExamDraftAutosaveResult {
  exam: GeneratedExam | null;
  /** Thay đổi bản nháp (mọi chỉnh sửa đều nên đi qua hàm này) */
  updateDraft: (updater: (prev: GeneratedExam) => GeneratedExam) => void;
  /** Thay thế toàn bộ bản nháp (mở đề khác, khôi phục bản sao lưu) */
  replaceDraft: (exam: GeneratedExam, opts?: { markDirty?: boolean }) => void;
  /** Lưu ngay lập tức, bỏ qua debounce */
  saveNow: (options?: { status?: 'draft' | 'approved' }) => Promise<ExamSaveResult>;
  /** Trạng thái hiển thị trên UI */
  state: DraftSaveState;
  /** Mốc thời gian máy chủ xác nhận lần lưu thành công gần nhất */
  lastSavedAt: string | null;
  /** Thông báo lỗi / lý do chưa đồng bộ */
  errorMessage: string | null;
  /** Thông tin xung đột (nếu có) */
  conflict: DraftConflictInfo | null;
  /** Đang có thay đổi chưa đồng bộ hay không */
  hasUnsavedChanges: boolean;
  /** Bỏ qua ghi đè và nhận bản trên máy chủ */
  resolveConflictWithRemote: () => void;
  /** Giữ bản của tôi và ghi đè bản trên máy chủ */
  resolveConflictWithMine: () => Promise<ExamSaveResult>;
  /** Lưu bản của tôi thành đề mới (bản sao độc lập) để bảo toàn cả hai phiên bản */
  resolveConflictAsNewCopy: () => Promise<ExamSaveResult>;
  /** Bản sao lưu cục bộ mới hơn bản đang mở (nếu có) */
  localBackup: GeneratedExam | null;
  /** Áp dụng bản sao lưu cục bộ vào bản nháp đang mở */
  applyLocalBackup: () => void;
  /** Xóa cảnh báo sao lưu cục bộ */
  dismissLocalBackup: () => void;
}

/**
 * Bổ sung các trường dẫn xuất (tổng điểm, số câu, ma trận) trước khi gửi lưu.
 */
export function normalizeDraftForSave(exam: GeneratedExam): GeneratedExam {
  const questions = exam.questions || [];
  const totalScore = computeTotalScore(questions);
  const hasEssay = questions.some((q) => q.type === 'essay');
  const hasMcq = questions.some((q) => q.type !== 'essay');

  return {
    ...exam,
    totalQuestions: questions.length,
    totalScore,
    questionFormat:
      hasEssay && hasMcq ? 'hybrid' : hasEssay ? 'essay' : 'mcq',
    matrix:
      exam.matrix && exam.matrix.length > 0
        ? exam.matrix
        : generateMatrixFromQuestions(questions, exam.title),
  };
}

export function useExamDraftAutosave(
  initialExam: GeneratedExam | null,
  options: UseExamDraftAutosaveOptions
): UseExamDraftAutosaveResult {
  const { user, debounceMs = 1200, enabled = true, onConflict } = options;

  const [exam, setExam] = useState<GeneratedExam | null>(initialExam);
  const [state, setState] = useState<DraftSaveState>(initialExam ? 'idle' : 'idle');
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(
    initialExam?.serverUpdatedAt || null
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [conflict, setConflict] = useState<DraftConflictInfo | null>(null);
  const [localBackup, setLocalBackup] = useState<GeneratedExam | null>(null);

  // Refs giữ giá trị mới nhất mà không tạo vòng render
  const examRef = useRef<GeneratedExam | null>(initialExam);
  const savedSignatureRef = useRef<string>(
    initialExam ? computeDraftSignature(initialExam) : ''
  );
  const seqRef = useRef<number>(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isSavingRef = useRef<boolean>(false);
  const pendingSaveRef = useRef<boolean>(false);
  const mountedRef = useRef<boolean>(true);
  const onConflictRef = useRef(onConflict);

  useEffect(() => {
    onConflictRef.current = onConflict;
  }, [onConflict]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      // Lưu ngay các thay đổi dở dang khi rời trang / đổi chế độ
      const current = examRef.current;
      if (current && computeDraftSignature(current) !== savedSignatureRef.current) {
        void saveExamToStorage(normalizeDraftForSave(current), user);
      }
    };
  }, [user]);

  // Ghi nhớ ID bản nháp đang soạn để phục hồi nguyên vẹn khi nhấn F5
  useEffect(() => {
    if (exam && exam.id && exam.questions && exam.questions.length > 0 && exam.status !== 'approved') {
      setActiveDraftExamId(user, exam.id);
    }
  }, [user, exam?.id, exam?.questions?.length, exam?.status]);

  /* ------------------------------------------------------------------ */
  /* Đồng bộ khi mở đề khác (initialExam đổi tham chiếu)                 */
  /* ------------------------------------------------------------------ */
  const initialExamIdRef = useRef<string | null>(initialExam?.id || null);
  useEffect(() => {
    if (!initialExam) return;
    if (initialExamIdRef.current === initialExam.id) return;

    initialExamIdRef.current = initialExam.id;
    examRef.current = initialExam;
    savedSignatureRef.current = computeDraftSignature(initialExam);
    setExam(initialExam);
    setLastSavedAt(initialExam.serverUpdatedAt || null);
    setState('idle');
    setErrorMessage(null);
    setConflict(null);
    setLocalBackup(null);
  }, [initialExam]);

  /* ------------------------------------------------------------------ */
  /* Phát hiện bản sao lưu cục bộ mới hơn bản trên máy chủ                */
  /* ------------------------------------------------------------------ */
  useEffect(() => {
    const current = examRef.current;
    if (!current) return;

    const backup = readLocalDraftBackup(current.id, user);
    if (!backup) {
      setLocalBackup(null);
      return;
    }

    // Chỉ cảnh báo khi bản cục bộ được đánh dấu CHƯA đồng bộ và khác nội dung.
    // Không so sánh bằng đồng hồ (tránh lệch giờ máy khách / máy chủ).
    const isDifferent = computeDraftSignature(backup) !== computeDraftSignature(current);
    const needsRestore = backup.pendingSync === true;

    setLocalBackup(needsRestore && isDifferent ? backup : null);
  }, [user, exam?.id, exam?.serverUpdatedAt]);

  /* ------------------------------------------------------------------ */
  /* Thực thi lưu                                                        */
  /* ------------------------------------------------------------------ */
  const performSave = useCallback(
    async (options?: { status?: 'draft' | 'approved' }): Promise<ExamSaveResult> => {
      const current = examRef.current;
      if (!current) {
        return { success: false, id: '', error: 'Chưa có bản nháp để lưu.', reason: 'error' };
      }

      if (isSavingRef.current) {
        // Đã có yêu cầu đang chạy -> đánh dấu cần lưu tiếp sau khi xong
        pendingSaveRef.current = true;
        return {
          success: false,
          id: current.id,
          error: 'Đang có yêu cầu lưu khác, sẽ lưu tiếp sau khi hoàn tất.',
          reason: 'offline',
        };
      }

      isSavingRef.current = true;
      const mySeq = ++seqRef.current;
      const signatureAtSave = computeDraftSignature(current);

      if (mountedRef.current) {
        setState('saving');
        setErrorMessage(null);
      }

      const payloadBase: GeneratedExam = options?.status
        ? { ...current, status: options.status }
        : current;
      const toSave = normalizeDraftForSave(payloadBase);

      let result: ExamSaveResult;
      try {
        result = await saveExamToStorage(toSave, user);
      } catch (err: any) {
        result = {
          success: false,
          id: toSave.id,
          error: err?.message || 'Lỗi không xác định khi lưu đề',
          reason: 'error',
        };
      }

      // Phản hồi cũ -> bỏ qua hoàn toàn (không ghi đè trạng thái mới hơn)
      const isStale = mySeq !== seqRef.current;

      isSavingRef.current = false;

      if (!mountedRef.current) {
        return result;
      }

      if (!isStale) {
        if (result.success) {
          savedSignatureRef.current = signatureAtSave;
          const confirmedAt = result.serverUpdatedAt || new Date().toISOString();

          // Chỉ cập nhật metadata, KHÔNG thay nội dung giáo viên đang gõ
          examRef.current = examRef.current
            ? {
                ...examRef.current,
                id: result.id || examRef.current.id,
                status: options?.status || examRef.current.status,
                serverUpdatedAt: result.serverUpdatedAt || examRef.current.serverUpdatedAt,
                updatedAt: result.serverUpdatedAt || examRef.current.updatedAt,
                pendingSync: false,
              }
            : examRef.current;

          setExam((prev) =>
            prev
              ? {
                  ...prev,
                  id: result.id || prev.id,
                  status: options?.status || prev.status,
                  serverUpdatedAt: result.serverUpdatedAt || prev.serverUpdatedAt,
                  updatedAt: result.serverUpdatedAt || prev.updatedAt,
                  pendingSync: false,
                }
              : prev
          );

          setLastSavedAt(confirmedAt);
          setState(result.localOnly ? 'unsynced' : 'saved');
          setErrorMessage(
            result.localOnly
              ? 'Chưa cấu hình CSDL hoặc tài khoản demo: bản nháp chỉ được giữ trên thiết bị này.'
              : null
          );
        } else if (result.reason === 'conflict' && result.remoteExam) {
          const info: DraftConflictInfo = {
            remoteExam: result.remoteExam,
            message:
              result.error ||
              'Đề này vừa được cập nhật ở một phiên làm việc khác.',
          };
          setConflict(info);
          setState('conflict');
          setErrorMessage(info.message);
          onConflictRef.current?.(info);
        } else {
          setState(result.reason === 'offline' ? 'unsynced' : 'error');
          setErrorMessage(result.error || 'Lưu đề thất bại.');
        }
      }

      // Có yêu cầu dồn lại trong lúc đang lưu -> lưu tiếp
      if (pendingSaveRef.current) {
        pendingSaveRef.current = false;
        if (computeDraftSignature(examRef.current) !== savedSignatureRef.current) {
          void performSave(options);
        }
      }

      return result;
    },
    [user]
  );

  /* ------------------------------------------------------------------ */
  /* Đánh dấu thay đổi + hẹn giờ lưu                                     */
  /* ------------------------------------------------------------------ */
  const scheduleSave = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    if (!enabled) return;

    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      void performSave();
    }, debounceMs);
  }, [debounceMs, enabled, performSave]);

  const updateDraft = useCallback(
    (updater: (prev: GeneratedExam) => GeneratedExam) => {
      const prev = examRef.current;
      if (!prev) return;

      // Tính trạng thái mới ngoài setState để tránh side effect trong updater
      // (React StrictMode có thể gọi updater 2 lần).
      const next = updater(cloneExamDraft(prev));
      examRef.current = next;
      setExam(next);

      if (computeDraftSignature(next) !== savedSignatureRef.current) {
        setState('dirty');
        scheduleSave();
      }
    },
    [scheduleSave]
  );

  const replaceDraft = useCallback(
    (nextExam: GeneratedExam, opts?: { markDirty?: boolean }) => {
      const cloned = cloneExamDraft(nextExam);
      examRef.current = cloned;
      initialExamIdRef.current = cloned.id;
      setExam(cloned);
      setConflict(null);
      setErrorMessage(null);
      setLastSavedAt(cloned.serverUpdatedAt || null);

      if (opts?.markDirty) {
        // Bản nháp mới tạo (chưa có trên máy chủ) -> cần được lưu
        savedSignatureRef.current = '';
        setState('dirty');
        scheduleSave();
      } else {
        savedSignatureRef.current = computeDraftSignature(cloned);
        setState('idle');
      }
    },
    [scheduleSave]
  );

  /* ------------------------------------------------------------------ */
  /* Lưu ngay (nút "Lưu ngay" / trước khi đóng trang / trước khi xuất)    */
  /* ------------------------------------------------------------------ */
  const saveNow = useCallback(
    async (opts?: { status?: 'draft' | 'approved' }) => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      return performSave(opts);
    },
    [performSave]
  );

  /* ------------------------------------------------------------------ */
  /* Tự lưu khi trình duyệt sắp đóng / ẩn tab                            */
  /* ------------------------------------------------------------------ */
  useEffect(() => {
    if (!enabled) return;

    const flush = () => {
      const current = examRef.current;
      if (!current) return;
      if (computeDraftSignature(current) === savedSignatureRef.current) return;
      // Fire-and-forget: giữ bản cục bộ ngay lập tức, server sẽ nhận ở lần sau
      void saveExamToStorage(normalizeDraftForSave(current), user);
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };

    window.addEventListener('beforeunload', flush);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.removeEventListener('beforeunload', flush);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [enabled, user]);

  /* ------------------------------------------------------------------ */
  /* Tự thử lại khi mạng phục hồi                                        */
  /* ------------------------------------------------------------------ */
  useEffect(() => {
    if (!enabled) return;

    const handleOnline = () => {
      const current = examRef.current;
      if (!current) return;
      if (state !== 'unsynced' && state !== 'error') return;
      if (computeDraftSignature(current) === savedSignatureRef.current) return;
      void performSave();
    };

    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [enabled, state, performSave]);

  /* ------------------------------------------------------------------ */
  /* Xử lý xung đột                                                      */
  /* ------------------------------------------------------------------ */
  const resolveConflictWithRemote = useCallback(() => {
    if (!conflict) return;
    const remote = cloneExamDraft(conflict.remoteExam);
    examRef.current = remote;
    initialExamIdRef.current = remote.id;
    savedSignatureRef.current = computeDraftSignature(remote);
    setExam(remote);
    setLastSavedAt(remote.serverUpdatedAt || null);
    setConflict(null);
    setErrorMessage(null);
    setState('saved');
  }, [conflict]);

  const resolveConflictWithMine = useCallback(async () => {
    if (!conflict) {
      return { success: false, id: '', error: 'Không có xung đột để xử lý.', reason: 'error' as const };
    }

    // Nhận mốc phiên bản mới nhất của máy chủ rồi ghi đè bằng nội dung của tôi
    const mine = examRef.current;
    if (!mine) {
      return { success: false, id: '', error: 'Chưa có bản nháp.', reason: 'error' as const };
    }

    const rebased: GeneratedExam = {
      ...mine,
      serverUpdatedAt: conflict.remoteExam.serverUpdatedAt,
    };
    examRef.current = rebased;
    setExam(rebased);
    setConflict(null);
    setErrorMessage(null);

    return performSave();
  }, [conflict, performSave]);

  const resolveConflictAsNewCopy = useCallback(async () => {
    if (!conflict) {
      return { success: false, id: '', error: 'Không có xung đột để xử lý.', reason: 'error' as const };
    }

    const mine = examRef.current;
    if (!mine) {
      return { success: false, id: '', error: 'Chưa có bản nháp.', reason: 'error' as const };
    }

    // Bảo toàn cả 2 phiên bản: lưu bản hiện tại của tôi thành đề mới độc lập
    const duplicate: GeneratedExam = {
      ...cloneExamDraft(mine),
      id: ensureValidUuid(),
      title: `${mine.title} (Bản sao)`,
      serverUpdatedAt: undefined,
      parentExamId: conflict.remoteExam.id,
      revision: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      pendingSync: false,
    };

    examRef.current = duplicate;
    initialExamIdRef.current = duplicate.id;
    savedSignatureRef.current = '';
    setExam(duplicate);
    setConflict(null);
    setErrorMessage(null);

    return performSave();
  }, [conflict, performSave]);

  const applyLocalBackup = useCallback(() => {
    if (!localBackup) return;
    const restored = cloneExamDraft(localBackup);
    examRef.current = restored;
    setExam(restored);
    setState('dirty');
    setLocalBackup(null);
    scheduleSave();
  }, [localBackup, scheduleSave]);

  const dismissLocalBackup = useCallback(() => setLocalBackup(null), []);

  const hasUnsavedChanges = useMemo(() => {
    if (!exam) return false;
    return computeDraftSignature(exam) !== savedSignatureRef.current;
  }, [exam]);

  return {
    exam,
    updateDraft,
    replaceDraft,
    saveNow,
    state,
    lastSavedAt,
    errorMessage,
    conflict,
    hasUnsavedChanges,
    resolveConflictWithRemote,
    resolveConflictWithMine,
    resolveConflictAsNewCopy,
    localBackup,
    applyLocalBackup,
    dismissLocalBackup,
  };
}

export { canPersistToServer };
