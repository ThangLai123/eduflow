import { useCallback, useEffect, useRef, useState } from 'react';
import {
  clearLocalLectureBackup,
  readLocalLectureBackup,
  saveLectureChanges,
  writeLocalLectureBackup,
} from '../services/lectureService';
import type { LessonPlanAutosaveState } from './useLessonPlanAutosave';
import type { LessonPlanMaterialStatus } from '../types/lessonPlan';
import type {
  StructuredLectureContent,
  TeacherLectureMaterial,
} from '../types/lectureContent';

interface UseLectureAutosaveOptions {
  userId?: string | null;
  debounceMs?: number;
  onSaved?: (updated: TeacherLectureMaterial) => void;
}

/**
 * Hook tự động lưu Bài thuyết giảng AI (Gói PLUS) trên `public.teacher_materials`.
 * - Debounce 1500ms, không gửi request cho từng ký tự gõ.
 * - KHÔNG bao giờ tự gọi Gemini khi giáo viên chỉnh sửa nội dung.
 * - Phát hiện xung đột giữa hai tab bằng khóa lạc quan `serverUpdatedAt`.
 * - Độc lập hoàn toàn với bộ autosave của giáo án gốc (`eduflow_v2_lec_backup_*`).
 */
export function useLectureAutosave(
  initialMaterial: TeacherLectureMaterial | null,
  options: UseLectureAutosaveOptions = {}
) {
  const { userId, debounceMs = 1500, onSaved } = options;

  const [material, setMaterial] = useState<TeacherLectureMaterial | null>(initialMaterial);
  const [saveState, setSaveState] = useState<LessonPlanAutosaveState>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(initialMaterial?.updatedAt ?? null);
  const [conflictRemote, setConflictRemote] = useState<TeacherLectureMaterial | null>(null);
  const [localRecovery, setLocalRecovery] = useState<TeacherLectureMaterial | null>(null);

  const materialRef = useRef<TeacherLectureMaterial | null>(initialMaterial);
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
      const backup = readLocalLectureBackup(userId, initialMaterial.id);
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

    const res = await saveLectureChanges(snapshot, { forceOverwrite });
    if (!materialRef.current || materialRef.current.id !== snapshot.id) return;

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

    if (editVersionRef.current === versionBeingSaved) {
      lastSavedVersionRef.current = versionBeingSaved;
      materialRef.current = res.data;
      setMaterial(res.data);
      setSaveState('saved');
    } else {
      const merged: TeacherLectureMaterial = {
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
    (updater: (prev: TeacherLectureMaterial) => TeacherLectureMaterial) => {
      setMaterial((prev) => {
        if (!prev) return prev;
        const next: TeacherLectureMaterial = {
          ...updater(prev),
          updatedAt: new Date().toISOString(),
        };
        materialRef.current = next;
        editVersionRef.current += 1;
        if (userId) writeLocalLectureBackup(userId, next);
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
            lectureTitle: title,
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
    (updater: (prev: StructuredLectureContent) => StructuredLectureContent) => {
      applyLocalEdit((prev) => {
        const nextContent = updater(prev.content);
        return {
          ...prev,
          content: nextContent,
          metadata: {
            ...prev.metadata,
            education_level: nextContent.generalInfo.educationLevel,
            grade: nextContent.generalInfo.grade,
            subject: nextContent.generalInfo.subject,
            textbook: nextContent.generalInfo.textbookSeries,
            duration_minutes: nextContent.generalInfo.durationMinutes,
            teaching_style: nextContent.generalInfo.teachingStyle,
            detail_level: nextContent.generalInfo.detailLevel,
            section_count: nextContent.sections.length,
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
    if (userId) clearLocalLectureBackup(userId, conflictRemote.id);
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
      clearLocalLectureBackup(userId, materialRef.current.id);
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
