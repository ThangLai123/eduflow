import { useCallback, useEffect, useRef, useState } from 'react';
import {
  clearLocalWeeklyPlanBackup,
  readLocalWeeklyPlanBackup,
  saveWeeklyLessonPlanChanges,
  writeLocalWeeklyPlanBackup,
} from '../services/weeklyLessonPlanService';
import type { LessonPlanAutosaveState } from './useLessonPlanAutosave';
import type { LessonPlanMaterialStatus } from '../types/lessonPlan';
import type {
  TeacherWeeklyLessonPlanMaterial,
  WeeklyLessonPlanContent,
} from '../types/weeklyLessonPlan';

interface UseWeeklyLessonPlanAutosaveOptions {
  userId?: string | null;
  debounceMs?: number;
  onSaved?: (updated: TeacherWeeklyLessonPlanMaterial) => void;
}

/**
 * Hook tự động lưu Kế hoạch dạy học theo tuần lên `public.teacher_materials`.
 * - Debounce 1500ms, chỉ lưu khi có thay đổi.
 * - KHÔNG bao giờ gọi lại AI khi giáo viên chỉnh sửa ô nhập.
 * - Đồng bộ metadata tuần (số tiết, tổng thời lượng, môn, tuần, bộ sách) tự động.
 */
export function useWeeklyLessonPlanAutosave(
  initialMaterial: TeacherWeeklyLessonPlanMaterial | null,
  options: UseWeeklyLessonPlanAutosaveOptions = {}
) {
  const { userId, debounceMs = 1500, onSaved } = options;

  const [material, setMaterial] = useState<TeacherWeeklyLessonPlanMaterial | null>(initialMaterial);
  const [saveState, setSaveState] = useState<LessonPlanAutosaveState>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(initialMaterial?.updatedAt ?? null);
  const [conflictRemote, setConflictRemote] = useState<TeacherWeeklyLessonPlanMaterial | null>(null);
  const [localRecovery, setLocalRecovery] = useState<TeacherWeeklyLessonPlanMaterial | null>(null);

  const materialRef = useRef<TeacherWeeklyLessonPlanMaterial | null>(initialMaterial);
  const editVersionRef = useRef<number>(0);
  const lastSavedVersionRef = useRef<number>(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onSavedRef = useRef(onSaved);
  onSavedRef.current = onSaved;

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

    if (userId && initialMaterial) {
      const backup = readLocalWeeklyPlanBackup(userId, initialMaterial.id);
      if (backup && backup.material.updatedAt >= initialMaterial.updatedAt) {
        setLocalRecovery(backup.material);
      } else {
        setLocalRecovery(null);
      }
    } else {
      setLocalRecovery(null);
    }
  }, [initialMaterial?.id, userId]);

  const executeSave = useCallback(async (forceOverwrite = false) => {
    const snapshot = materialRef.current;
    if (!snapshot) return;

    const versionBeingSaved = editVersionRef.current;
    setSaveState('saving');
    setErrorMessage(null);

    const res = await saveWeeklyLessonPlanChanges(snapshot, { forceOverwrite });
    if (!materialRef.current || materialRef.current.id !== snapshot.id) return;

    if (!res.ok) {
      if (res.errorCode === 'CONFLICT') {
        setConflictRemote(
          (res.remoteMaterial as unknown as TeacherWeeklyLessonPlanMaterial) || null
        );
        setSaveState('conflict');
        setErrorMessage(res.message);
        return;
      }
      setSaveState('error');
      setErrorMessage(res.message);
      return;
    }

    if (editVersionRef.current === versionBeingSaved) {
      lastSavedVersionRef.current = versionBeingSaved;
      materialRef.current = res.data;
      setMaterial(res.data);
      setSaveState('saved');
    } else {
      const merged: TeacherWeeklyLessonPlanMaterial = {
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
  }, []);

  const scheduleAutosave = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      if (editVersionRef.current > lastSavedVersionRef.current) {
        void executeSave(false);
      }
    }, debounceMs);
  }, [debounceMs, executeSave]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const applyLocalEdit = useCallback(
    (updater: (prev: TeacherWeeklyLessonPlanMaterial) => TeacherWeeklyLessonPlanMaterial) => {
      setMaterial((prev) => {
        if (!prev) return prev;
        const next = updater(prev);
        materialRef.current = next;
        editVersionRef.current += 1;
        if (userId) writeLocalWeeklyPlanBackup(userId, next);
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
      applyLocalEdit((prev) => ({ ...prev, title }));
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
    (updater: (prev: WeeklyLessonPlanContent) => WeeklyLessonPlanContent) => {
      applyLocalEdit((prev) => {
        const nextContent = updater(prev.content);
        const totalDuration = nextContent.weeklyPeriods.reduce(
          (sum, p) => sum + Math.max(0, Number(p.durationMinutes) || 0),
          0
        );
        return {
          ...prev,
          content: nextContent,
          metadata: {
            ...prev.metadata,
            subject: nextContent.subject,
            grade: nextContent.grade,
            textbook: nextContent.textbookSeries,
            academic_year: nextContent.academicYear,
            semester: nextContent.semester,
            week_number: nextContent.weekNumber,
            period_count: nextContent.weeklyPeriods.length,
            total_duration_minutes: totalDuration,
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
    if (userId) clearLocalWeeklyPlanBackup(userId, conflictRemote.id);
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
      clearLocalWeeklyPlanBackup(userId, materialRef.current.id);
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
