import { useCallback, useEffect, useRef, useState } from 'react';
import type { LessonPlanAutosaveState } from './useLessonPlanAutosave';
import type { LessonPlanMaterialStatus } from '../types/lessonPlan';
import type {
  QuickQuestionsMetadata,
  StructuredQuickQuestionsContent,
  TeacherQuickQuestionsMaterial,
} from '../types/quickQuestions';
import {
  saveQuickQuestionsChanges,
  writeLocalQuickQuestionsBackup,
} from '../services/quickQuestionsService';

interface UseQuickQuestionsAutosaveOptions {
  userId?: string;
  material: TeacherQuickQuestionsMaterial | null;
  title: string;
  content: StructuredQuickQuestionsContent | null;
  status: LessonPlanMaterialStatus;
  metadata?: QuickQuestionsMetadata;
  isDirty: boolean;
  onSaveSuccess: (updated: TeacherQuickQuestionsMaterial) => void;
  debounceMs?: number;
}

export function useQuickQuestionsAutosave({
  userId,
  material,
  title,
  content,
  status,
  metadata,
  isDirty,
  onSaveSuccess,
  debounceMs = 1500,
}: UseQuickQuestionsAutosaveOptions) {
  const [autosaveState, setAutosaveState] = useState<LessonPlanAutosaveState>('idle');
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(material?.updated_at || null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [conflictRemote, setConflictRemote] = useState<TeacherQuickQuestionsMaterial | null>(null);

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMountedRef = useRef(true);
  const latestRevisionRef = useRef(0);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  useEffect(() => {
    setLastSavedAt(material?.updated_at || null);
    setConflictRemote(null);
    setErrorMessage(null);
    setAutosaveState(isDirty ? 'dirty' : 'saved');
  }, [material?.id]);

  const performSave = useCallback(
    async (forceOverwrite = false) => {
      if (!material || !content) return;
      const revisionAtStart = ++latestRevisionRef.current;

      if (userId) {
        writeLocalQuickQuestionsBackup(userId, {
          ...material,
          title,
          status,
          structured_content: content,
        });
      }

      if (isMountedRef.current) {
        setAutosaveState('saving');
        setErrorMessage(null);
      }

      const result = await saveQuickQuestionsChanges({
        materialId: material.id,
        title,
        content,
        status,
        metadata,
        expectedUpdatedAt: forceOverwrite ? undefined : material.updated_at,
      });

      if (!isMountedRef.current || revisionAtStart !== latestRevisionRef.current) {
        return;
      }

      if (result.ok) {
        setAutosaveState('saved');
        setLastSavedAt(result.data.updated_at);
        setConflictRemote(null);
        setErrorMessage(null);
        onSaveSuccess(result.data);
      } else if (result.errorCode === 'CONFLICT') {
        setAutosaveState('conflict');
        setConflictRemote(result.remoteMaterial || null);
        setErrorMessage(result.message);
      } else {
        setAutosaveState('error');
        setErrorMessage(result.message);
      }
    },
    [material, content, title, status, metadata, userId, onSaveSuccess]
  );

  useEffect(() => {
    if (!material || !content || !isDirty) return;
    if (autosaveState === 'conflict') return;

    setAutosaveState('dirty');
    if (userId) {
      writeLocalQuickQuestionsBackup(userId, {
        ...material,
        title,
        status,
        structured_content: content,
      });
    }

    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      void performSave(false);
    }, debounceMs);

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [material?.id, title, content, status, isDirty, debounceMs, performSave, userId, autosaveState]);

  const flushSave = useCallback(
    async (forceOverwrite = false) => {
      if (timerRef.current) clearTimeout(timerRef.current);
      await performSave(forceOverwrite);
    },
    [performSave]
  );

  const dismissConflict = useCallback(() => {
    setConflictRemote(null);
    setAutosaveState('dirty');
  }, []);

  return {
    autosaveState,
    lastSavedAt,
    errorMessage,
    conflictRemote,
    flushSave,
    dismissConflict,
  };
}
