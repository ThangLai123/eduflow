import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CalendarDays,
  FolderKanban,
  Lock,
  MessageSquarePlus,
  Presentation,
  Sparkles,
} from 'lucide-react';
import type { EducationLevel, TeacherProfile } from '../../types';
import type { LessonPlanMaterialStatus, TeacherLessonPlanMaterial } from '../../types/lessonPlan';
import type { TeacherWeeklyLessonPlanMaterial } from '../../types/weeklyLessonPlan';
import type { TeacherLectureMaterial } from '../../types/lectureContent';
import { TEXTBOOK_SERIES_OPTIONS } from '../../types/lessonPlan';
import {
  COGNITIVE_LEVEL_META,
  QUICK_QUESTION_DEFAULT_COUNT,
  QUICK_QUESTION_MAX_COUNT,
  QUICK_QUESTION_PURPOSE_META,
  QUICK_QUESTION_SOURCE_META,
  QUICK_QUESTION_TYPE_META,
  computeDefaultCognitiveDistribution,
  extractQuickQuestionSourcePrefill,
  validateQuickQuestionInput,
  type CognitiveDistribution,
  type CognitiveLevel,
  type CognitiveLevelSelection,
  type QuickQuestionGenerateInput,
  type QuickQuestionItem,
  type QuickQuestionPurpose,
  type QuickQuestionRequestedType,
  type QuickQuestionSourceMode,
  type QuickQuestionSourceReference,
  type QuickQuestionType,
  type StructuredQuickQuestionsContent,
  type TeacherQuickQuestionsMaterial,
} from '../../types/quickQuestions';
import { useEntitlements } from '../../hooks/useEntitlements';
import { listAllMyLessonMaterials } from '../../services/weeklyLessonPlanService';
import { listMyLectures } from '../../services/lectureService';
import { createClientRequestId } from '../../services/lessonPlanService';
import {
  deleteQuickQuestionSet,
  duplicateQuickQuestionSet,
  generateQuickQuestions,
  listMyQuickQuestionSets,
  readLocalQuickQuestionsBackup,
  regenerateSingleQuickQuestion,
  updateQuickQuestionsStatus,
} from '../../services/quickQuestionsService';
import { useQuickQuestionsAutosave } from '../../hooks/useQuickQuestionsAutosave';
import { QuickQuestionsEditor } from './QuickQuestionsEditor';
import { QuickQuestionsLibraryView } from './QuickQuestionsLibraryView';
import { QuickQuestionsPresenterMode } from './QuickQuestionsPresenterMode';

export interface PendingQuickQuestionSource {
  nonce: string;
  mode: QuickQuestionSourceMode;
  lessonPlan?: TeacherLessonPlanMaterial;
  weeklyPlan?: TeacherWeeklyLessonPlanMaterial;
  weeklyPeriodKeys?: string[];
  lecture?: TeacherLectureMaterial;
  lectureScope?: 'full' | 'sections';
  sectionIds?: string[];
  suggestedPurpose?: QuickQuestionPurpose;
}

interface QuickQuestionsViewProps {
  userId?: string;
  teacherProfile?: TeacherProfile;
  pendingSource?: PendingQuickQuestionSource | null;
  onConsumePendingSource?: () => void;
  onUpgradeClick: () => void;
  onOpenSourceMaterial?: (ref: QuickQuestionSourceReference) => void;
  onCreateAssessmentFromQuestions?: (material: TeacherQuickQuestionsMaterial) => void;
  onPresenterModeChange?: (active: boolean) => void;
}

type ViewTab = 'create' | 'library' | 'editor';

export const QuickQuestionsView: React.FC<QuickQuestionsViewProps> = ({
  userId,
  teacherProfile,
  pendingSource,
  onConsumePendingSource,
  onUpgradeClick,
  onOpenSourceMaterial,
  onCreateAssessmentFromQuestions,
  onPresenterModeChange,
}) => {
  const {
    hasFeature,
    aiDailyRemaining,
    aiDailyLimit,
    aiMonthlyRemaining,
    aiMonthlyLimit,
    loading: entitlementLoading,
    refresh: refreshEntitlements,
  } = useEntitlements();

  const canUseQuickQuestions = hasFeature('quick_questions.generate');

  const [activeTab, setActiveTab] = useState<ViewTab>('create');
  const [libraryItems, setLibraryItems] = useState<TeacherQuickQuestionsMaterial[]>([]);
  const [libraryLoading, setLibraryLoading] = useState(false);

  // Nguồn liên kết (giáo án tiết, kế hoạch tuần, bài thuyết giảng)
  const [savedPeriodPlans, setSavedPeriodPlans] = useState<TeacherLessonPlanMaterial[]>([]);
  const [savedWeeklyPlans, setSavedWeeklyPlans] = useState<TeacherWeeklyLessonPlanMaterial[]>([]);
  const [savedLectures, setSavedLectures] = useState<TeacherLectureMaterial[]>([]);

  // Form state
  const [sourceMode, setSourceMode] = useState<QuickQuestionSourceMode>('manual_input');
  const [selectedLessonPlanId, setSelectedLessonPlanId] = useState('');
  const [selectedWeeklyPlanId, setSelectedWeeklyPlanId] = useState('');
  const [selectedWeeklyPeriodKeys, setSelectedWeeklyPeriodKeys] = useState<string[]>([]);
  const [selectedLectureId, setSelectedLectureId] = useState('');
  const [lectureScope, setLectureScope] = useState<'full' | 'sections'>('full');
  const [selectedSectionIds, setSelectedSectionIds] = useState<string[]>([]);

  const defaultEducationLevel: EducationLevel = teacherProfile?.education_level || 'lower_secondary';
  const [educationLevel, setEducationLevel] = useState<EducationLevel>(defaultEducationLevel);
  const [grade, setGrade] = useState(
    defaultEducationLevel === 'primary'
      ? 'Lớp 1'
      : defaultEducationLevel === 'upper_secondary'
        ? 'Lớp 10'
        : 'Lớp 6'
  );
  const [subject, setSubject] = useState(teacherProfile?.subject || 'Toán học');
  const [textbookSeries, setTextbookSeries] = useState<string>(TEXTBOOK_SERIES_OPTIONS[0]);
  const [lessonTitle, setLessonTitle] = useState('');
  const [previousLessonTitle, setPreviousLessonTitle] = useState('');
  const [purpose, setPurpose] = useState<QuickQuestionPurpose>('in_class_check');
  const [questionType, setQuestionType] = useState<QuickQuestionRequestedType>('mixed');
  const [questionCount, setQuestionCount] = useState<number>(QUICK_QUESTION_DEFAULT_COUNT);
  const [cognitiveLevel, setCognitiveLevel] = useState<CognitiveLevelSelection>('mixed');
  const [cognitiveDistribution, setCognitiveDistribution] = useState<CognitiveDistribution>(
    computeDefaultCognitiveDistribution(QUICK_QUESTION_DEFAULT_COUNT, 'mixed')
  );
  const [keyContentSummary, setKeyContentSummary] = useState('');
  const [additionalNotes, setAdditionalNotes] = useState('');

  const [generating, setGenerating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);

  // Active editor state
  const [activeMaterial, setActiveMaterial] = useState<TeacherQuickQuestionsMaterial | null>(null);
  const [editorTitle, setEditorTitle] = useState('');
  const [editorContent, setEditorContent] = useState<StructuredQuickQuestionsContent | null>(null);
  const [editorStatus, setEditorStatus] = useState<LessonPlanMaterialStatus>('draft');
  const [isDirty, setIsDirty] = useState(false);
  const [presenterItem, setPresenterItem] = useState<TeacherQuickQuestionsMaterial | null>(null);

  useEffect(() => {
    onPresenterModeChange?.(Boolean(presenterItem));
    return () => {
      onPresenterModeChange?.(false);
    };
  }, [presenterItem, onPresenterModeChange]);

  const loadSourcesAndLibrary = useCallback(async () => {
    setLibraryLoading(true);
    const [qqRes, matRes, lecRes] = await Promise.all([
      listMyQuickQuestionSets(),
      listAllMyLessonMaterials(),
      listMyLectures(),
    ]);
    if (qqRes.ok) {
      setLibraryItems(qqRes.data);
    }
    if (matRes.ok) {
      setSavedPeriodPlans(
        matRes.data.filter(
          (m): m is TeacherLessonPlanMaterial => m.materialType === 'lesson_plan_period'
        )
      );
      setSavedWeeklyPlans(
        matRes.data.filter(
          (m): m is TeacherWeeklyLessonPlanMaterial => m.materialType === 'lesson_plan_weekly'
        )
      );
    }
    if (lecRes.ok) {
      setSavedLectures(lecRes.data);
    }
    setLibraryLoading(false);
  }, []);

  useEffect(() => {
    void loadSourcesAndLibrary();
  }, [loadSourcesAndLibrary]);

  // Apply cross-module prefill cleanly WITHOUT auto-calling AI
  useEffect(() => {
    if (!pendingSource) return;
    setActiveTab('create');
    setFormError(null);
    if (pendingSource.suggestedPurpose) {
      setPurpose(pendingSource.suggestedPurpose);
    }

    if (pendingSource.mode === 'from_lesson_plan' && pendingSource.lessonPlan) {
      const prefill = extractQuickQuestionSourcePrefill({
        mode: 'from_lesson_plan',
        lessonPlan: pendingSource.lessonPlan,
      });
      setSourceMode('from_lesson_plan');
      setSelectedLessonPlanId(pendingSource.lessonPlan.id);
      if (prefill.educationLevel) setEducationLevel(prefill.educationLevel);
      if (prefill.grade) setGrade(prefill.grade);
      if (prefill.subject) setSubject(prefill.subject);
      if (prefill.textbookSeries) setTextbookSeries(prefill.textbookSeries);
      if (prefill.lessonTitle) setLessonTitle(prefill.lessonTitle);
      if (prefill.keyContentSummary !== undefined) setKeyContentSummary(prefill.keyContentSummary);
    } else if (pendingSource.mode === 'from_weekly_plan' && pendingSource.weeklyPlan) {
      const prefill = extractQuickQuestionSourcePrefill({
        mode: 'from_weekly_plan',
        weeklyPlan: pendingSource.weeklyPlan,
        periodKeys: pendingSource.weeklyPeriodKeys,
      });
      setSourceMode('from_weekly_plan');
      setSelectedWeeklyPlanId(pendingSource.weeklyPlan.id);
      setSelectedWeeklyPeriodKeys(prefill.sourceReference?.weeklyPeriodKeys || []);
      if (prefill.educationLevel) setEducationLevel(prefill.educationLevel);
      if (prefill.grade) setGrade(prefill.grade);
      if (prefill.subject) setSubject(prefill.subject);
      if (prefill.textbookSeries) setTextbookSeries(prefill.textbookSeries);
      if (prefill.lessonTitle) setLessonTitle(prefill.lessonTitle);
      if (prefill.keyContentSummary !== undefined) setKeyContentSummary(prefill.keyContentSummary);
    } else if (pendingSource.mode === 'from_lecture' && pendingSource.lecture) {
      const prefill = extractQuickQuestionSourcePrefill({
        mode: 'from_lecture',
        lecture: pendingSource.lecture,
        scope: pendingSource.lectureScope,
        sectionIds: pendingSource.sectionIds,
      });
      setSourceMode('from_lecture');
      setSelectedLectureId(pendingSource.lecture.id);
      setLectureScope(pendingSource.lectureScope || (pendingSource.sectionIds?.length ? 'sections' : 'full'));
      setSelectedSectionIds(prefill.sourceReference?.sectionIds || []);
      if (prefill.educationLevel) setEducationLevel(prefill.educationLevel);
      if (prefill.grade) setGrade(prefill.grade);
      if (prefill.subject) setSubject(prefill.subject);
      if (prefill.textbookSeries) setTextbookSeries(prefill.textbookSeries);
      if (prefill.lessonTitle) setLessonTitle(prefill.lessonTitle);
      if (prefill.keyContentSummary !== undefined) setKeyContentSummary(prefill.keyContentSummary);
    }

    onConsumePendingSource?.();
  }, [pendingSource, onConsumePendingSource]);

  const selectedWeeklyPlan = useMemo(
    () => savedWeeklyPlans.find((w) => w.id === selectedWeeklyPlanId) || null,
    [savedWeeklyPlans, selectedWeeklyPlanId]
  );

  const selectedLecture = useMemo(
    () => savedLectures.find((l) => l.id === selectedLectureId) || null,
    [savedLectures, selectedLectureId]
  );

  const handleSelectPeriodPlan = (planId: string) => {
    setSelectedLessonPlanId(planId);
    const plan = savedPeriodPlans.find((p) => p.id === planId);
    if (!plan) return;
    const prefill = extractQuickQuestionSourcePrefill({ mode: 'from_lesson_plan', lessonPlan: plan });
    if (prefill.educationLevel) setEducationLevel(prefill.educationLevel);
    if (prefill.grade) setGrade(prefill.grade);
    if (prefill.subject) setSubject(prefill.subject);
    if (prefill.textbookSeries) setTextbookSeries(prefill.textbookSeries);
    if (prefill.lessonTitle) setLessonTitle(prefill.lessonTitle);
    setKeyContentSummary(prefill.keyContentSummary || '');
  };

  const handleSelectWeeklyPlan = (planId: string, nextPeriodKeys?: string[]) => {
    setSelectedWeeklyPlanId(planId);
    const wp = savedWeeklyPlans.find((w) => w.id === planId);
    if (!wp) return;
    const keys =
      nextPeriodKeys !== undefined
        ? nextPeriodKeys
        : wp.content?.weeklyPeriods?.[0]?.periodId
          ? [wp.content.weeklyPeriods[0].periodId]
          : [];
    setSelectedWeeklyPeriodKeys(keys);
    const prefill = extractQuickQuestionSourcePrefill({
      mode: 'from_weekly_plan',
      weeklyPlan: wp,
      periodKeys: keys,
    });
    if (prefill.educationLevel) setEducationLevel(prefill.educationLevel);
    if (prefill.grade) setGrade(prefill.grade);
    if (prefill.subject) setSubject(prefill.subject);
    if (prefill.textbookSeries) setTextbookSeries(prefill.textbookSeries);
    if (prefill.lessonTitle) setLessonTitle(prefill.lessonTitle);
    setKeyContentSummary(prefill.keyContentSummary || '');
  };

  const handleSelectLecture = (lecId: string, nextScope?: 'full' | 'sections', nextIds?: string[]) => {
    setSelectedLectureId(lecId);
    const lec = savedLectures.find((l) => l.id === lecId);
    if (!lec) return;
    const scope = nextScope ?? lectureScope;
    const ids = nextIds ?? selectedSectionIds;
    const prefill = extractQuickQuestionSourcePrefill({
      mode: 'from_lecture',
      lecture: lec,
      scope,
      sectionIds: ids,
    });
    if (prefill.educationLevel) setEducationLevel(prefill.educationLevel);
    if (prefill.grade) setGrade(prefill.grade);
    if (prefill.subject) setSubject(prefill.subject);
    if (prefill.textbookSeries) setTextbookSeries(prefill.textbookSeries);
    if (prefill.lessonTitle) setLessonTitle(prefill.lessonTitle);
    setKeyContentSummary(prefill.keyContentSummary || '');
  };

  const handleCountChange = (nextCount: number) => {
    const clamped = Math.max(1, Math.min(QUICK_QUESTION_MAX_COUNT, Math.round(nextCount || 1)));
    setQuestionCount(clamped);
    setCognitiveDistribution(computeDefaultCognitiveDistribution(clamped, cognitiveLevel));
  };

  const handleCognitiveLevelChange = (nextLevel: CognitiveLevelSelection) => {
    setCognitiveLevel(nextLevel);
    setCognitiveDistribution(computeDefaultCognitiveDistribution(questionCount, nextLevel));
  };

  const openMaterialInEditor = useCallback(
    (item: TeacherQuickQuestionsMaterial) => {
      let chosen = item;
      if (userId) {
        const localBackup = readLocalQuickQuestionsBackup(userId, item.id);
        if (
          localBackup &&
          new Date(localBackup.savedLocallyAt).getTime() > new Date(item.updated_at).getTime()
        ) {
          chosen = localBackup.material;
          setBannerNotice('Đã khôi phục bản nháp cục bộ mới hơn của bộ câu hỏi này.');
        }
      }
      setActiveMaterial(chosen);
      setEditorTitle(chosen.title);
      setEditorContent(chosen.structured_content);
      setEditorStatus(chosen.status);
      setIsDirty(false);
      setActiveTab('editor');
    },
    [userId]
  );

  const {
    autosaveState,
    lastSavedAt,
    errorMessage: autosaveError,
    conflictRemote,
    flushSave,
    dismissConflict,
  } = useQuickQuestionsAutosave({
    userId,
    material: activeMaterial,
    title: editorTitle,
    content: editorContent,
    status: editorStatus,
    metadata: activeMaterial?.metadata,
    isDirty,
    onSaveSuccess: (updated) => {
      setActiveMaterial(updated);
      setIsDirty(false);
      setLibraryItems((prev) => {
        const exists = prev.some((it) => it.id === updated.id);
        return exists ? prev.map((it) => (it.id === updated.id ? updated : it)) : [updated, ...prev];
      });
    },
  });

  const buildCurrentSourceReference = (): QuickQuestionSourceReference => {
    if (sourceMode === 'from_lesson_plan') {
      const lp = savedPeriodPlans.find((p) => p.id === selectedLessonPlanId);
      return {
        sourceMode,
        lessonPlanId: selectedLessonPlanId || undefined,
        lessonPlanTitle: lp?.title,
      };
    }
    if (sourceMode === 'from_weekly_plan') {
      return {
        sourceMode,
        weeklyPlanId: selectedWeeklyPlanId || undefined,
        weeklyPlanTitle: selectedWeeklyPlan?.title,
        weeklyPeriodKeys: selectedWeeklyPeriodKeys,
      };
    }
    if (sourceMode === 'from_lecture') {
      return {
        sourceMode,
        lectureId: selectedLectureId || undefined,
        lectureTitle: selectedLecture?.title,
        lectureScope,
        sectionIds: lectureScope === 'sections' ? selectedSectionIds : undefined,
      };
    }
    return { sourceMode: 'manual_input' };
  };

  const handleGenerate = async () => {
    setFormError(null);
    setBannerNotice(null);

    if (!canUseQuickQuestions) {
      setFormError('Tính năng Trợ lý hỏi đáp nhanh thuộc gói PLUS còn hiệu lực.');
      return;
    }

    const payload: QuickQuestionGenerateInput = {
      sourceMode,
      sourceReference: buildCurrentSourceReference(),
      educationLevel,
      grade,
      subject,
      textbookSeries,
      lessonTitle,
      previousLessonTitle: purpose === 'review_previous' ? previousLessonTitle : undefined,
      purpose,
      questionType,
      questionCount,
      cognitiveLevel,
      cognitiveDistribution: cognitiveLevel === 'mixed' ? cognitiveDistribution : undefined,
      keyContentSummary,
      additionalNotes,
    };

    const check = validateQuickQuestionInput(payload);
    if (!check.valid) {
      setFormError(check.errors[0]);
      return;
    }

    setGenerating(true);
    const res = await generateQuickQuestions(payload, createClientRequestId());
    setGenerating(false);

    if (!res.ok) {
      setFormError(res.message);
      return;
    }

    setLibraryItems((prev) => [res.data, ...prev]);
    openMaterialInEditor(res.data);
    void refreshEntitlements();
  };

  const handleRegenerateOne = async (
    question: QuickQuestionItem,
    options: {
      desiredType?: QuickQuestionType;
      desiredCognitiveLevel?: CognitiveLevel;
      instruction?: string;
    }
  ): Promise<QuickQuestionItem | null> => {
    if (!activeMaterial || !editorContent) return null;
    const res = await regenerateSingleQuickQuestion(
      {
        materialId: activeMaterial.id,
        questionId: question.id,
        currentQuestion: question,
        lessonTitle: editorContent.lessonTitle,
        subject: editorContent.subject,
        grade: editorContent.grade,
        educationLevel: editorContent.educationLevel,
        purpose: editorContent.purpose,
        desiredType: options.desiredType,
        desiredCognitiveLevel: options.desiredCognitiveLevel,
        instruction: options.instruction,
        keyContentSummary,
      },
      createClientRequestId()
    );
    if (!res.ok) {
      setBannerNotice(res.message);
      return null;
    }
    void refreshEntitlements();
    return res.data.question;
  };

  const handleDuplicate = async (item: TeacherQuickQuestionsMaterial) => {
    const res = await duplicateQuickQuestionSet(item, canUseQuickQuestions);
    if (!res.ok) {
      setBannerNotice(res.message);
      return;
    }
    setLibraryItems((prev) => [res.data, ...prev]);
    openMaterialInEditor(res.data);
  };

  const handleUpdateStatus = async (
    item: TeacherQuickQuestionsMaterial,
    nextStatus: LessonPlanMaterialStatus
  ) => {
    const res = await updateQuickQuestionsStatus(item.id, nextStatus, item.updated_at);
    if (!res.ok) {
      setBannerNotice(res.message);
      return;
    }
    setLibraryItems((prev) => prev.map((it) => (it.id === res.data.id ? res.data : it)));
  };

  const handleDelete = async (item: TeacherQuickQuestionsMaterial) => {
    const res = await deleteQuickQuestionSet(item.id);
    if (!res.ok) {
      setBannerNotice(res.message);
      return;
    }
    setLibraryItems((prev) => prev.filter((it) => it.id !== item.id));
    if (activeMaterial?.id === item.id) {
      setActiveMaterial(null);
      setEditorContent(null);
      setActiveTab('library');
    }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-3 pb-6">
      {presenterItem && (
        <QuickQuestionsPresenterMode
          title={presenterItem.title}
          content={presenterItem.structured_content}
          onExit={() => setPresenterItem(null)}
        />
      )}

      {/* Header & Navigation Tabs (Compact UI) */}
      <div className="bg-white border border-slate-200/90 rounded-[10px] px-3.5 py-2.5 shadow-2xs flex flex-wrap items-center justify-between gap-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-[17px] sm:text-[18px] font-bold text-textPrimary tracking-tight leading-snug">
              Trợ lý hỏi đáp nhanh
            </h2>
            <span className="px-2 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-primary text-[10px] font-bold">
              PLUS
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5 truncate">
            Tạo câu hỏi khởi động, hỏi đáp trong tiết, củng cố và trình chiếu trên lớp.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTab('create')}
            className={`min-h-[44px] sm:min-h-0 sm:h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer ${
              activeTab === 'create'
                ? 'bg-primary text-white shadow-2xs'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            <span>Tạo mới</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('library')}
            className={`min-h-[44px] sm:min-h-0 sm:h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer ${
              activeTab === 'library'
                ? 'bg-primary text-white shadow-2xs'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <FolderKanban className="w-3.5 h-3.5" />
            <span>Câu hỏi của tôi ({libraryItems.length})</span>
          </button>
          {activeMaterial && editorContent && (
            <button
              type="button"
              onClick={() => setActiveTab('editor')}
              className={`min-h-[44px] sm:min-h-0 sm:h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer ${
                activeTab === 'editor'
                  ? 'bg-primary text-white shadow-2xs'
                  : 'border border-blue-200 bg-blue-50/70 text-primary hover:bg-blue-100/70'
              }`}
            >
              <span>Chỉnh sửa</span>
            </button>
          )}
        </div>
      </div>

      {bannerNotice && (
        <div className="px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium flex items-center justify-between gap-2">
          <span className="min-w-0">{bannerNotice}</span>
          <button
            type="button"
            onClick={() => setBannerNotice(null)}
            className="text-xs font-semibold text-amber-800 hover:text-amber-950 underline shrink-0 cursor-pointer"
          >
            Đóng
          </button>
        </div>
      )}

      {activeTab === 'library' && (
        <QuickQuestionsLibraryView
          items={libraryItems}
          loading={libraryLoading}
          canCreateNew={canUseQuickQuestions}
          onOpenEditor={openMaterialInEditor}
          onOpenPresenter={(item) => setPresenterItem(item)}
          onDuplicate={handleDuplicate}
          onUpdateStatus={handleUpdateStatus}
          onDelete={handleDelete}
          onCreateNewClick={() => setActiveTab('create')}
        />
      )}

      {activeTab === 'editor' && activeMaterial && editorContent && (
        <QuickQuestionsEditor
          material={activeMaterial}
          title={editorTitle}
          content={editorContent}
          status={editorStatus}
          autosaveState={autosaveState}
          lastSavedAt={lastSavedAt}
          errorMessage={autosaveError}
          conflictRemote={conflictRemote}
          canUseAiRegenerate={canUseQuickQuestions}
          onChangeTitle={(t) => {
            setEditorTitle(t);
            setIsDirty(true);
          }}
          onChangeContent={(next) => {
            setEditorContent(next);
            setIsDirty(true);
          }}
          onChangeStatus={(s) => {
            setEditorStatus(s);
            setIsDirty(true);
          }}
          onFlushSave={flushSave}
          onResolveConflictUseRemote={() => {
            if (!conflictRemote) return;
            setActiveMaterial(conflictRemote);
            setEditorTitle(conflictRemote.title);
            setEditorContent(conflictRemote.structured_content);
            setEditorStatus(conflictRemote.status);
            setIsDirty(false);
            dismissConflict();
          }}
          onRegenerateOne={handleRegenerateOne}
          onBackToLibrary={() => setActiveTab('library')}
          onOpenSourceMaterial={
            onOpenSourceMaterial && activeMaterial.structured_content.sourceReference.sourceMode !== 'manual_input'
              ? () => onOpenSourceMaterial(activeMaterial.structured_content.sourceReference)
              : undefined
          }
          onCreateAssessment={
            onCreateAssessmentFromQuestions
              ? () => onCreateAssessmentFromQuestions(activeMaterial)
              : undefined
          }
        />
      )}

      {activeTab === 'create' && (
        <div className="space-y-3">
          {!entitlementLoading && !canUseQuickQuestions && (
            <div className="bg-blue-50/70 border border-blue-200 rounded-[10px] p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <div className="p-2 rounded-lg bg-primary text-white shrink-0">
                  <Lock className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-textPrimary">
                    Trợ lý hỏi đáp nhanh thuộc gói PLUS
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Nâng cấp gói PLUS để tạo bộ câu hỏi từ giáo án, kế hoạch tuần hoặc bài thuyết giảng. Bộ câu hỏi đã lưu vẫn mở và trình chiếu bình thường.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onUpgradeClick}
                className="min-h-[44px] sm:min-h-0 sm:h-8 px-3.5 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-semibold shrink-0 cursor-pointer"
              >
                Xem gói PLUS
              </button>
            </div>
          )}

          {/* Quota Info */}
          {canUseQuickQuestions && (
            <div className="bg-white border border-slate-200/90 rounded-[10px] px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-slate-700">
                Hạn mức AI: <strong className="text-primary">{aiDailyRemaining}/{aiDailyLimit}</strong> lượt hôm nay •{' '}
                <strong className="text-primary">{aiMonthlyRemaining}/{aiMonthlyLimit}</strong> lượt tháng này
              </span>
              <span className="text-slate-500">Tối đa {QUICK_QUESTION_MAX_COUNT} câu / lần tạo</span>
            </div>
          )}

          {/* 1. Source Mode Selection */}
          <section className="bg-white border border-slate-200/90 rounded-[10px] p-3.5 sm:p-4 shadow-2xs space-y-3">
            <h3 className="text-sm font-bold text-textPrimary">1. Nguồn nội dung bài học</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              {(
                [
                  { mode: 'from_lesson_plan' as const, icon: BookOpen },
                  { mode: 'from_weekly_plan' as const, icon: CalendarDays },
                  { mode: 'from_lecture' as const, icon: Presentation },
                  { mode: 'manual_input' as const, icon: MessageSquarePlus },
                ] as const
              ).map(({ mode, icon: Icon }) => {
                const meta = QUICK_QUESTION_SOURCE_META[mode];
                const active = sourceMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setSourceMode(mode)}
                    className={`min-h-[44px] sm:min-h-0 p-2.5 rounded-lg border text-left transition-all flex flex-col gap-0.5 cursor-pointer ${
                      active
                        ? 'border-primary bg-blue-50/70 ring-1 ring-primary/20'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-primary' : 'text-slate-500'}`} />
                      <span className="text-[13px] font-semibold text-textPrimary leading-snug">{meta.label}</span>
                    </div>
                    <p className="text-[11px] text-slate-500 line-clamp-2 leading-snug">{meta.description}</p>
                  </button>
                );
              })}
            </div>

            {sourceMode === 'from_lesson_plan' && (
              <div>
                <label className="ef-label">
                  Giáo án theo tiết đã lưu ({savedPeriodPlans.length})
                </label>
                <select
                  value={selectedLessonPlanId}
                  onChange={(e) => handleSelectPeriodPlan(e.target.value)}
                  className="w-full ef-select"
                >
                  <option value="">-- Chọn giáo án --</option>
                  {savedPeriodPlans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title} ({p.metadata.subject} • {p.metadata.grade})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {sourceMode === 'from_weekly_plan' && (
              <div className="space-y-2.5">
                <div>
                  <label className="ef-label">
                    Kế hoạch tuần ({savedWeeklyPlans.length})
                  </label>
                  <select
                    value={selectedWeeklyPlanId}
                    onChange={(e) => handleSelectWeeklyPlan(e.target.value)}
                    className="w-full ef-select"
                  >
                    <option value="">-- Chọn kế hoạch tuần --</option>
                    {savedWeeklyPlans.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.title} ({w.metadata.subject} • {w.metadata.grade})
                      </option>
                    ))}
                  </select>
                </div>

                {selectedWeeklyPlan && (
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5">
                    <p className="text-xs font-semibold text-slate-700">Chọn tiết học:</p>
                    <div className="flex flex-wrap gap-1.5">
                      {(selectedWeeklyPlan.content?.weeklyPeriods || []).map((period) => {
                        const checked = selectedWeeklyPeriodKeys.includes(period.periodId);
                        return (
                          <label
                            key={period.periodId}
                            className={`px-2.5 py-1 rounded-md border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                              checked
                                ? 'bg-blue-50 border-primary text-primary'
                                : 'bg-white border-slate-200 text-slate-700'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                const next = checked
                                  ? selectedWeeklyPeriodKeys.filter((k) => k !== period.periodId)
                                  : [...selectedWeeklyPeriodKeys, period.periodId];
                                handleSelectWeeklyPlan(selectedWeeklyPlan.id, next);
                              }}
                            />
                            <span>
                              Tiết {period.periodNumber}: {period.lessonTitle}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {sourceMode === 'from_lecture' && (
              <div className="space-y-2.5">
                <div>
                  <label className="ef-label">
                    Bài thuyết giảng đã lưu ({savedLectures.length})
                  </label>
                  <select
                    value={selectedLectureId}
                    onChange={(e) => handleSelectLecture(e.target.value)}
                    className="w-full ef-select"
                  >
                    <option value="">-- Chọn bài thuyết giảng --</option>
                    {savedLectures.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.title} ({l.metadata.subject} • {l.metadata.grade})
                      </option>
                    ))}
                  </select>
                </div>

                {selectedLecture && (
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="inline-flex items-center gap-1.5 text-xs font-medium">
                        <input
                          type="radio"
                          checked={lectureScope === 'full'}
                          onChange={() => {
                            setLectureScope('full');
                            handleSelectLecture(selectedLecture.id, 'full', []);
                          }}
                        />
                        <span>Toàn bộ bài thuyết giảng</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 text-xs font-medium">
                        <input
                          type="radio"
                          checked={lectureScope === 'sections'}
                          onChange={() => {
                            setLectureScope('sections');
                            const firstId = selectedLecture.content?.sections?.[0]?.sectionId;
                            const nextIds = selectedSectionIds.length > 0 ? selectedSectionIds : firstId ? [firstId] : [];
                            setSelectedSectionIds(nextIds);
                            handleSelectLecture(selectedLecture.id, 'sections', nextIds);
                          }}
                        />
                        <span>Chọn mục kiến thức cụ thể</span>
                      </label>
                    </div>

                    {lectureScope === 'sections' && (
                      <div className="flex flex-wrap gap-1.5">
                        {(selectedLecture.content?.sections || []).map((sec) => {
                          const checked = selectedSectionIds.includes(sec.sectionId);
                          return (
                            <label
                              key={sec.sectionId}
                              className={`px-2.5 py-1 rounded-md border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                                checked
                                  ? 'bg-blue-50 border-primary text-primary'
                                  : 'bg-white border-slate-200 text-slate-700'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => {
                                  const next = checked
                                    ? selectedSectionIds.filter((id) => id !== sec.sectionId)
                                    : [...selectedSectionIds, sec.sectionId];
                                  setSelectedSectionIds(next);
                                  handleSelectLecture(selectedLecture.id, 'sections', next);
                                }}
                              />
                              <span>{sec.title}</span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Common lesson metadata fields */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <div>
                <label className="ef-label">Cấp học</label>
                <select
                  value={educationLevel}
                  onChange={(e) => setEducationLevel(e.target.value as EducationLevel)}
                  className="w-full ef-select"
                >
                  <option value="primary">Tiểu học</option>
                  <option value="lower_secondary">THCS</option>
                  <option value="upper_secondary">THPT</option>
                </select>
              </div>
              <div>
                <label className="ef-label">Khối lớp</label>
                <input
                  type="text"
                  value={grade}
                  onChange={(e) => setGrade(e.target.value)}
                  className="ef-input"
                />
              </div>
              <div>
                <label className="ef-label">Môn học</label>
                <input
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="ef-input"
                />
              </div>
              <div>
                <label className="ef-label">Bộ sách</label>
                <select
                  value={textbookSeries}
                  onChange={(e) => setTextbookSeries(e.target.value)}
                  className="w-full ef-select"
                >
                  {TEXTBOOK_SERIES_OPTIONS.map((tb) => (
                    <option key={tb} value={tb}>
                      {tb}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5">
              <div className="lg:col-span-5">
                <label className="ef-label">Tên bài học *</label>
                <input
                  type="text"
                  value={lessonTitle}
                  onChange={(e) => setLessonTitle(e.target.value)}
                  placeholder="Ví dụ: Cộng hai số nguyên"
                  className="ef-input font-medium"
                />
              </div>
              <div className="lg:col-span-7">
                <label className="ef-label">Nội dung trọng tâm (tùy chọn)</label>
                <textarea
                  rows={2}
                  value={keyContentSummary}
                  onChange={(e) => setKeyContentSummary(e.target.value)}
                  placeholder="Tóm tắt các ý kiến thức cốt lõi hoặc yêu cầu cần đạt..."
                  className="ef-textarea"
                />
              </div>
            </div>
          </section>

          {/* 2. Purpose & Question Configuration */}
          <section className="bg-white border border-slate-200/90 rounded-[10px] p-3.5 sm:p-4 shadow-2xs space-y-3">
            <h3 className="text-sm font-bold text-textPrimary">2. Mục đích & cấu hình câu hỏi</h3>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
              {Object.values(QUICK_QUESTION_PURPOSE_META).map((p) => {
                const active = purpose === p.value;
                return (
                  <button
                    key={p.value}
                    type="button"
                    onClick={() => {
                      setPurpose(p.value);
                      handleCountChange(p.defaultCount);
                    }}
                    className={`min-h-[44px] sm:min-h-0 p-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                      active
                        ? 'border-primary bg-blue-50/70 ring-1 ring-primary/20'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <p className="text-[13px] font-semibold text-textPrimary leading-snug">{p.shortLabel}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-2 leading-snug">{p.description}</p>
                  </button>
                );
              })}
            </div>

            {purpose === 'review_previous' && (
              <div className="p-2.5 rounded-lg bg-amber-50/70 border border-amber-200">
                <label className="block text-xs font-semibold text-amber-900 mb-1">
                  Tên bài học trước (kiểm tra bài cũ)
                </label>
                <input
                  type="text"
                  value={previousLessonTitle}
                  onChange={(e) => setPreviousLessonTitle(e.target.value)}
                  placeholder="Ví dụ: Bài 12: Tập hợp số nguyên"
                  className="ef-input border-amber-300"
                />
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              <div>
                <label className="ef-label">Loại câu hỏi</label>
                <select
                  value={questionType}
                  onChange={(e) => setQuestionType(e.target.value as QuickQuestionRequestedType)}
                  className="w-full ef-select"
                >
                  {Object.values(QUICK_QUESTION_TYPE_META).map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="ef-label">
                  Số lượng câu (1 – {QUICK_QUESTION_MAX_COUNT})
                </label>
                <input
                  type="number"
                  min={1}
                  max={QUICK_QUESTION_MAX_COUNT}
                  value={questionCount}
                  onChange={(e) => handleCountChange(Number(e.target.value))}
                  className="ef-input font-semibold"
                />
              </div>

              <div>
                <label className="ef-label">Mức độ nhận thức</label>
                <select
                  value={cognitiveLevel}
                  onChange={(e) => handleCognitiveLevelChange(e.target.value as CognitiveLevelSelection)}
                  className="w-full ef-select"
                >
                  {Object.values(COGNITIVE_LEVEL_META).map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {cognitiveLevel === 'mixed' && (
              <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5">
                <p className="text-xs font-semibold text-slate-700">
                  Phân bổ số câu theo mức độ (tổng = {questionCount} câu):
                </p>
                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-emerald-700 mb-0.5">Nhận biết</label>
                    <input
                      type="number"
                      min={0}
                      max={questionCount}
                      value={cognitiveDistribution.recognition}
                      onChange={(e) =>
                        setCognitiveDistribution((d) => ({
                          ...d,
                          recognition: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="ef-input sm:h-8 font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-sky-700 mb-0.5">Thông hiểu</label>
                    <input
                      type="number"
                      min={0}
                      max={questionCount}
                      value={cognitiveDistribution.understanding}
                      onChange={(e) =>
                        setCognitiveDistribution((d) => ({
                          ...d,
                          understanding: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="ef-input sm:h-8 font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-amber-800 mb-0.5">Vận dụng</label>
                    <input
                      type="number"
                      min={0}
                      max={questionCount}
                      value={cognitiveDistribution.application}
                      onChange={(e) =>
                        setCognitiveDistribution((d) => ({
                          ...d,
                          application: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="ef-input sm:h-8 font-semibold"
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2.5 pt-1">
              <div className="flex-1 min-w-0">
                <label className="ef-label">Ghi chú thêm cho AI (tùy chọn)</label>
                <input
                  type="text"
                  value={additionalNotes}
                  onChange={(e) => setAdditionalNotes(e.target.value)}
                  placeholder="Ví dụ: Ưu tiên ví dụ thực tế gần gũi với học sinh..."
                  className="ef-input"
                />
              </div>
              <button
                type="button"
                disabled={generating || !canUseQuickQuestions}
                onClick={() => void handleGenerate()}
                className="ef-btn-primary shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{generating ? 'Đang tạo câu hỏi...' : 'Tạo bộ câu hỏi AI'}</span>
              </button>
            </div>

            {formError && (
              <div className="px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{formError}</span>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
