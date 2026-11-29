import { useCallback, useEffect, useRef, useState } from 'react';
import {
  clearLocalLessonPlanBackup,
  readLocalLessonPlanBackup,
  saveLessonPlanChanges,
  writeLocalLessonPlanBackup,
} from '../services/lessonPlanService';
import type {
  LessonPlanMaterialStatus,
  StructuredLessonPlanContent,
  TeacherLessonPlanMaterial,
} from '../types/lessonPlan';

export type LessonPlanAutosaveState =
  | 'idle'
  | 'dirty'
  | 'saving'
  | 'saved'
  | 'error'
  | 'conflict';

interface UseLessonPlanAutosaveOptions {
  userId?: string | null;
  debounceMs?: number;
  onSaved?: (updated: TeacherLessonPlanMaterial) => void;
}

/**
 * Hook tự động lưu giáo án cá nhân lên `public.teacher_materials`.
 * - Debounce hợp lý (1500ms), CHỈ lưu khi có thay đổi thực sự.
 * - KHÔNG bao giờ gọi lại AI khi giáo viên chỉnh sửa văn bản.
 * - Chống out-of-order response bằng revision counter (`editVersionRef`) + khóa lạc quan `serverUpdatedAt`.
 */
export function useLessonPlanAutosave(
  initialMaterial: TeacherLessonPlanMaterial | null,
  options: UseLessonPlanAutosaveOptions = {}
) {
  const { userId, debounceMs = 1500, onSaved } = options;

  const [material, setMaterial] = useState<TeacherLessonPlanMaterial | null>(initialMaterial);
  const [saveState, setSaveState] = useState<LessonPlanAutosaveState>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(
    initialMaterial?.updatedAt ?? null
  );
  const [conflictRemote, setConflictRemote] = useState<TeacherLessonPlanMaterial | null>(null);
  const [localRecovery, setLocalRecovery] = useState<TeacherLessonPlanMaterial | null>(null);

  const materialRef = useRef<TeacherLessonPlanMaterial | null>(initialMaterial);
  const editVersionRef = useRef<number>(0);
  const lastSavedVersionRef = useRef<number>(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onSavedRef = useRef(onSaved);
  onSavedRef.current = onSaved;

  // Đồng bộ khi giáo viên mở một giáo án khác
  useEffect(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    materialRef.current = initialMaterial;
    editVersionRef.current = 0;
    lastSavedVersionRef.current = 0;
    setMaterial(initialMaterial);
    setSaveState('idle');
    setErrorMessage(null);
    setConflictRemote(null);
    setLastSavedAt(initialMaterial?.updatedAt ?? null);

    // Kiểm tra có bản sao lưu cục bộ chưa đồng bộ từ lần rớt mạng trước không
    if (userId && initialMaterial) {
      const backup = readLocalLessonPlanBackup(userId, initialMaterial.id);
      if (backup && backup.material.updatedAt >= initialMaterial.updatedAt) {
        setLocalRecovery(backup.material);
      } else {
        setLocalRecovery(null);
      }
    } else {
      setLocalRecovery(null);
    }
  }, [initialMaterial?.id, userId]);

  const executeSave = useCallback(
    async (forceOverwrite = false) => {
      const snapshot = materialRef.current;
      if (!snapshot) return;

      const versionBeingSaved = editVersionRef.current;
      setSaveState('saving');
      setErrorMessage(null);

      const res = await saveLessonPlanChanges(snapshot, { forceOverwrite });

      // Nếu người dùng đã chuyển sang mở giáo án khác trong lúc đang lưu -> bỏ qua
      if (!materialRef.current || materialRef.current.id !== snapshot.id) {
        return;
      }

      if (!res.ok) {
        if (res.errorCode === 'CONFLICT') {
          setConflictRemote(res.remoteMaterial || null);
          setSaveState('conflict');
          setErrorMessage(res.message);
          return;
        }
        setSaveState('error');
        setErrorMessage(res.message);
        return;
      }

      // Cập nhật serverUpdatedAt mà KHÔNG ghi đè các chỉnh sửa mới hơn người dùng vừa gõ trong lúc chờ
      if (editVersionRef.current === versionBeingSaved) {
        lastSavedVersionRef.current = versionBeingSaved;
        materialRef.current = res.data;
        setMaterial(res.data);
        setSaveState('saved');
      } else {
        // Người dùng tiếp tục sửa trong lúc request trước đang bay -> chỉ cập nhật mốc serverUpdatedAt và để lần autosave tiếp theo lưu nốt
        const merged: TeacherLessonPlanMaterial = {
          ...materialRef.current,
          serverUpdatedAt: res.data.serverUpdatedAt,
          updatedAt: res.data.updatedAt,
        };
        materialRef.current = merged;
        setMaterial(merged);
        setSaveState('dirty');
      }

      setConflictRemote(null);
      setLastSavedAt(res.data.updatedAt);
      onSavedRef.current?.(res.data);
    },
    []
  );

  const scheduleAutosave = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      if (editVersionRef.current > lastSavedVersionRef.current) {
        void executeSave(false);
      }
    }, debounceMs);
  }, [debounceMs, executeSave]);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  const applyLocalEdit = useCallback(
    (updater: (prev: TeacherLessonPlanMaterial) => TeacherLessonPlanMaterial) => {
      setMaterial((prev) => {
        if (!prev) return prev;
        const next = updater(prev);
        materialRef.current = next;
        editVersionRef.current += 1;
        if (userId) {
          writeLocalLessonPlanBackup(userId, next);
        }
        setSaveState('dirty');
        setErrorMessage(null);
        scheduleAutosave();
        return next;
      });
    },
    [scheduleAutosave, userId]
  );

  const updateTitle = useCallback(
    (title: string) => {
      applyLocalEdit((prev) => ({
        ...prev,
        title,
        content: {
          ...prev.content,
          generalInfo: {
            ...prev.content.generalInfo,
            lessonTitle: title,
          },
        },
      }));
    },
    [applyLocalEdit]
  );

  const updateStatus = useCallback(
    (status: LessonPlanMaterialStatus) => {
      applyLocalEdit((prev) => ({ ...prev, status }));
    },
    [applyLocalEdit]
  );

  const updateContent = useCallback(
    (updater: (prev: StructuredLessonPlanContent) => StructuredLessonPlanContent) => {
      applyLocalEdit((prev) => {
        const nextContent = updater(prev.content);
        return {
          ...prev,
          content: nextContent,
          metadata: {
            ...prev.metadata,
            subject: nextContent.generalInfo.subject,
            textbook: nextContent.generalInfo.textbookSeries,
            period_count: nextContent.generalInfo.periodCount,
            period_duration_minutes: nextContent.generalInfo.periodDurationMinutes,
          },
        };
      });
    },
    [applyLocalEdit]
  );

  const saveNow = useCallback(async () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    await executeSave(false);
  }, [executeSave]);

  const resolveConflictKeepMine = useCallback(async () => {
    await executeSave(true);
  }, [executeSave]);

  const resolveConflictUseRemote = useCallback(() => {
    if (!conflictRemote) return;
    materialRef.current = conflictRemote;
    editVersionRef.current += 1;
    lastSavedVersionRef.current = editVersionRef.current;
    setMaterial(conflictRemote);
    setConflictRemote(null);
    setSaveState('saved');
    setErrorMessage(null);
    setLastSavedAt(conflictRemote.updatedAt);
    if (userId) {
      clearLocalLessonPlanBackup(userId, conflictRemote.id);
    }
    onSavedRef.current?.(conflictRemote);
  }, [conflictRemote, userId]);

  const applyLocalRecovery = useCallback(() => {
    if (!localRecovery) return;
    materialRef.current = localRecovery;
    editVersionRef.current += 1;
    setMaterial(localRecovery);
    setLocalRecovery(null);
    setSaveState('dirty');
    scheduleAutosave();
  }, [localRecovery, scheduleAutosave]);

  const dismissLocalRecovery = useCallback(() => {
    if (userId && materialRef.current) {
      clearLocalLessonPlanBackup(userId, materialRef.current.id);
    }
    setLocalRecovery(null);
  }, [userId]);

  return {
    material,
    saveState,
    errorMessage,
    lastSavedAt,
    conflictRemote,
    localRecovery,
    updateTitle,
    updateStatus,
    updateContent,
    saveNow,
    resolveConflictKeepMine,
    resolveConflictUseRemote,
    applyLocalRecovery,
    dismissLocalRecovery,
  };
}
