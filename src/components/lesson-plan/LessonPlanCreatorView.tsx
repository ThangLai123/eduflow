import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  FolderOpen,
  Info,
  Link2,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useEntitlements } from '../../hooks/useEntitlements';
import type { EducationLevel, NavTab } from '../../types';
import {
  DETAIL_LEVEL_OPTIONS,
  LESSON_PLAN_LIMITS,
  TEACHING_METHOD_OPTIONS,
  TEXTBOOK_SERIES_OPTIONS,
  getCurriculumFrameworkForLevel,
  getCurriculumFrameworkLabel,
  getDefaultPeriodDuration,
  validateLessonPlanInput,
  type LessonPlanDetailLevel,
  type LessonPlanGenerateInput,
  type LessonPlanMaterialStatus,
  type LessonPlanTeachingMethod,
  type TeacherLessonPlanMaterial,
} from '../../types/lessonPlan';
import {
  buildPeriodPrefillFromWeeklyPeriod,
  type PeriodPrefillFromWeekly,
  type TeacherLessonMaterial,
  type TeacherWeeklyLessonPlanMaterial,
  type WeeklyPeriodItem,
} from '../../types/weeklyLessonPlan';
import {
  createClientRequestId,
  deleteLessonPlan,
  generatePeriodLessonPlan,
} from '../../services/lessonPlanService';
import {
  duplicateLessonMaterial,
  linkPeriodPlanToWeeklyPeriod,
  listAllMyLessonMaterials,
  updateLessonMaterialStatus,
} from '../../services/weeklyLessonPlanService';
import {
  EDUCATION_LEVEL_OPTIONS,
  getDefaultGradeForLevel,
  getEducationLevelLabel,
  getGradesForEducationLevel,
} from '../../utils/educationLevelHelper';
import {
  getSubjectsForEducationLevel,
  normalizeSubjectName,
} from '../../utils/subjectHelper';
import { LessonPlanEditor } from './LessonPlanEditor';
import { WeeklyLessonPlanCreatorView } from './WeeklyLessonPlanCreatorView';
import { WeeklyLessonPlanEditor } from './WeeklyLessonPlanEditor';
import { LessonMaterialLibraryView } from './LessonMaterialLibraryView';

interface LessonPlanCreatorViewProps {
  onNavigate: (tab: NavTab) => void;
  onPrepareLectureFromSource?: (
    material: TeacherLessonMaterial,
    periodId?: string | null
  ) => void;
  onPrepareQuickQuestionsFromSource?: (source: {
    mode: 'from_lesson_plan' | 'from_weekly_plan';
    lessonPlan?: TeacherLessonPlanMaterial;
    weeklyPlan?: TeacherWeeklyLessonPlanMaterial;
    weeklyPeriodKeys?: string[];
  }) => void;
  externalOpenRequest?: { materialId: string; nonce: number } | null;
}

type LessonPlanSubView = 'create' | 'create_weekly' | 'library' | 'editor';

export const LessonPlanCreatorView: React.FC<LessonPlanCreatorViewProps> = ({
  onNavigate,
  onPrepareLectureFromSource,
  onPrepareQuickQuestionsFromSource,
  externalOpenRequest,
}) => {
  const { user, profile } = useAuth();
  const {
    planCode,
    planName,
    loading: planLoading,
    error: planError,
    isExpired,
    aiDailyLimit,
    aiMonthlyLimit,
    aiDailyRemaining,
    aiMonthlyRemaining,
    hasFeature,
    refresh: refreshEntitlements,
  } = useEntitlements();

  const canCreateWithAi = hasFeature('lesson_plan.create_period');
  const canCreateWeekly = hasFeature('lesson_plan.create_weekly');
  const canExport = hasFeature('lesson_plan.export');
  const canUseLecture = hasFeature('lecture.generate');
  const canUseQuickQuestions = hasFeature('quick_questions.generate');

  // Chế độ xem hợp nhất cho gói BASIC: Giáo án tiết / Kế hoạch tuần / Kho giáo án / Trình chỉnh sửa
  const [subView, setSubView] = useState<LessonPlanSubView>('create');
  const [activeMaterial, setActiveMaterial] = useState<TeacherLessonMaterial | null>(null);
  const [editorInitialPreview, setEditorInitialPreview] = useState<boolean>(false);

  // Liên kết chờ gắn từ 1 tiết của Kế hoạch tuần sang biểu mẫu Giáo án theo tiết (Mục XII)
  const [pendingWeeklyLink, setPendingWeeklyLink] = useState<PeriodPrefillFromWeekly | null>(null);

  // Kho giáo án hợp nhất (Giáo án theo tiết + Kế hoạch tuần)
  const [savedMaterials, setSavedMaterials] = useState<TeacherLessonMaterial[]>([]);
  const [libraryLoading, setLibraryLoading] = useState<boolean>(false);
  const [libraryError, setLibraryError] = useState<string | null>(null);

  // Trạng thái biểu mẫu tạo giáo án theo tiết (Phase 03A)
  const initialLevel: EducationLevel = profile?.education_level || 'lower_secondary';
  const [educationLevel, setEducationLevel] = useState<EducationLevel>(initialLevel);
  const [grade, setGrade] = useState<string>(getDefaultGradeForLevel(initialLevel));
  const [subject, setSubject] = useState<string>(() => {
    if (profile?.subject) return normalizeSubjectName(profile.subject);
    const list = getSubjectsForEducationLevel(initialLevel);
    return list[0]?.name || 'Toán học';
  });
  const [lessonTitle, setLessonTitle] = useState<string>('');
  const [textbookSelect, setTextbookSelect] = useState<string>(TEXTBOOK_SERIES_OPTIONS[0]);
  const [customTextbook, setCustomTextbook] = useState<string>('');
  const [periodCount, setPeriodCount] = useState<number>(1);
  const [periodDurationMinutes, setPeriodDurationMinutes] = useState<number>(
    getDefaultPeriodDuration(initialLevel)
  );
  const [weekNumber, setWeekNumber] = useState<string>('');
  const [teachingDate, setTeachingDate] = useState<string>('');
  const [requiredOutcomes, setRequiredOutcomes] = useState<string>('');
  const [additionalNotes, setAdditionalNotes] = useState<string>('');
  const [detailLevel, setDetailLevel] = useState<LessonPlanDetailLevel>('standard');
  const [teachingMethod, setTeachingMethod] = useState<LessonPlanTeachingMethod>('blended');
  const [includeInteractiveQuestions, setIncludeInteractiveQuestions] = useState<boolean>(true);
  const [includeConsolidationExercises, setIncludeConsolidationExercises] = useState<boolean>(true);

  // Trạng thái gọi AI giáo án theo tiết
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formNotice, setFormNotice] = useState<string | null>(null);
  const inFlightRef = useRef<boolean>(false);
  const pendingRequestIdRef = useRef<string | null>(null);
  const lastExternalOpenNonceRef = useRef<number>(0);

  // Đồng bộ cấp học và môn theo hồ sơ giáo viên
  useEffect(() => {
    if (!profile?.education_level) return;
    const lvl = profile.education_level;
    setEducationLevel(lvl);
    const validGrades = getGradesForEducationLevel(lvl);
    setGrade((prev) => (validGrades.includes(prev) ? prev : getDefaultGradeForLevel(lvl)));
    setPeriodDurationMinutes(getDefaultPeriodDuration(lvl));

    const validSubjects = getSubjectsForEducationLevel(lvl);
    if (profile.subject && lvl !== 'primary') {
      setSubject(normalizeSubjectName(profile.subject));
    } else {
      setSubject((prev) =>
        validSubjects.some((s) => s.name === prev) ? prev : validSubjects[0]?.name || ''
      );
    }
  }, [profile?.education_level, profile?.subject]);

  useEffect(() => {
    pendingRequestIdRef.current = null;
  }, [
    educationLevel,
    grade,
    subject,
    lessonTitle,
    textbookSelect,
    customTextbook,
    periodCount,
    periodDurationMinutes,
    weekNumber,
    teachingDate,
    requiredOutcomes,
    additionalNotes,
    detailLevel,
    teachingMethod,
    includeInteractiveQuestions,
    includeConsolidationExercises,
  ]);

  const loadLibrary = useCallback(async () => {
    if (!user?.id) {
      setSavedMaterials([]);
      return;
    }
    setLibraryLoading(true);
    setLibraryError(null);
    const res = await listAllMyLessonMaterials();
    setLibraryLoading(false);
    if (!res.ok) {
      if (res.errorCode !== 'DEMO_ACCOUNT' && res.errorCode !== 'UNAUTHENTICATED') {
        setLibraryError(res.message);
      }
      return;
    }
    setSavedMaterials(res.data);
  }, [user?.id]);

  useEffect(() => {
    setActiveMaterial(null);
    setPendingWeeklyLink(null);
    setSubView('create');
    setFormError(null);
    setFormNotice(null);
    void loadLibrary();
  }, [user?.id, loadLibrary]);

  const availableGrades = useMemo(
    () => getGradesForEducationLevel(educationLevel),
    [educationLevel]
  );
  const availableSubjects = useMemo(
    () => getSubjectsForEducationLevel(educationLevel),
    [educationLevel]
  );
  const savedPeriodPlans = useMemo(
    () =>
      savedMaterials.filter(
        (m): m is TeacherLessonPlanMaterial => m.materialType === 'lesson_plan_period'
      ),
    [savedMaterials]
  );

  const handleEducationLevelChange = (nextLevel: EducationLevel) => {
    setEducationLevel(nextLevel);
    const grades = getGradesForEducationLevel(nextLevel);
    setGrade(grades[0] || getDefaultGradeForLevel(nextLevel));
    setPeriodDurationMinutes(getDefaultPeriodDuration(nextLevel));
    const subjects = getSubjectsForEducationLevel(nextLevel);
    setSubject((prev) => (subjects.some((s) => s.name === prev) ? prev : subjects[0]?.name || ''));
  };

  const resolvedTextbookSeries =
    textbookSelect === 'Khác (Tự nhập)' ? customTextbook.trim() : textbookSelect;

  const isDailyExhausted = aiDailyLimit > 0 && aiDailyRemaining <= 0;
  const isMonthlyExhausted = aiMonthlyLimit > 0 && aiMonthlyRemaining <= 0;
  const isQuotaExhausted = canCreateWithAi && (isDailyExhausted || isMonthlyExhausted);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inFlightRef.current || isGenerating) return;
    if (!canCreateWithAi) return;

    setFormError(null);
    setFormNotice(null);

    const parsedWeek = weekNumber.trim() ? Number(weekNumber.trim()) : null;
    const payload: LessonPlanGenerateInput = {
      educationLevel,
      grade,
      subject: subject.trim(),
      lessonTitle: lessonTitle.trim(),
      textbookSeries: resolvedTextbookSeries,
      periodCount,
      periodDurationMinutes,
      weekNumber:
        parsedWeek && Number.isInteger(parsedWeek) && parsedWeek >= 1 && parsedWeek <= 40
          ? parsedWeek
          : null,
      teachingDate: teachingDate.trim(),
      requiredOutcomes: requiredOutcomes.trim(),
      additionalNotes: additionalNotes.trim(),
      detailLevel,
      teachingMethod,
      includeInteractiveQuestions,
      includeConsolidationExercises,
    };

    const check = validateLessonPlanInput(payload);
    if (!check.valid) {
      setFormError(check.errors[0]);
      return;
    }

    if (isQuotaExhausted) {
      setFormError(
        isDailyExhausted
          ? 'Bạn đã hết lượt sử dụng trợ lý AI trong hôm nay. Vui lòng thử lại vào ngày mai.'
          : 'Bạn đã hết hạn mức sử dụng trợ lý AI trong tháng này.'
      );
      return;
    }

    const requestId = pendingRequestIdRef.current || createClientRequestId();
    pendingRequestIdRef.current = requestId;
    inFlightRef.current = true;
    setIsGenerating(true);

    try {
      const res = await generatePeriodLessonPlan(payload, requestId);

      if (!res.ok) {
        if (
          res.errorCode !== 'NETWORK_ERROR' &&
          res.errorCode !== 'DUPLICATE_REQUEST_IN_PROGRESS'
        ) {
          pendingRequestIdRef.current = null;
        }
        setFormError(res.message);
        return;
      }

      pendingRequestIdRef.current = null;
      const created = res.data;

      // Nếu giáo viên đi từ một tiết của Kế hoạch tuần -> tự gắn tham chiếu 1 chiều bằng periodId ổn định
      if (pendingWeeklyLink) {
        const sourceWeekly = savedMaterials.find(
          (m): m is TeacherWeeklyLessonPlanMaterial =>
            m.materialType === 'lesson_plan_weekly' &&
            m.id === pendingWeeklyLink.sourceWeeklyMaterialId
        );
        if (sourceWeekly) {
          const linkRes = await linkPeriodPlanToWeeklyPeriod(
            sourceWeekly,
            pendingWeeklyLink.sourcePeriodId,
            created
          );
          if (linkRes.ok) {
            setSavedMaterials((prev) =>
              prev.map((m) => (m.id === linkRes.data.id ? linkRes.data : m))
            );
          }
        }
        setPendingWeeklyLink(null);
      }

      setSavedMaterials((prev) => {
        const filtered = prev.filter((item) => item.id !== created.id);
        return [created, ...filtered];
      });
      setActiveMaterial(created);
      setEditorInitialPreview(false);
      setSubView('editor');
      setFormNotice(
        res.idempotentReplay
          ? 'Đã mở lại bản giáo án vừa tạo trước đó (không trừ thêm lượt).'
          : 'Đã khởi tạo dự thảo giáo án và lưu vào kho cá nhân.'
      );
      void refreshEntitlements();
    } finally {
      inFlightRef.current = false;
      setIsGenerating(false);
    }
  };

  const handleMaterialSaved = (updated: TeacherLessonMaterial) => {
    setActiveMaterial(updated);
    setSavedMaterials((prev) => {
      const exists = prev.some((m) => m.id === updated.id);
      if (!exists) return [updated, ...prev];
      return prev.map((m) => (m.id === updated.id ? updated : m));
    });
  };

  const handleDeleteMaterial = async (materialId: string) => {
    const res = await deleteLessonPlan(materialId);
    if (!res.ok) {
      setLibraryError(res.message);
      return;
    }
    setSavedMaterials((prev) => prev.filter((m) => m.id !== materialId));
    if (activeMaterial?.id === materialId) {
      setActiveMaterial(null);
      setSubView('library');
    }
  };

  const handleDuplicateMaterial = async (source: TeacherLessonMaterial) => {
    const canDup =
      source.materialType === 'lesson_plan_weekly' ? canCreateWeekly : canCreateWithAi;
    const res = await duplicateLessonMaterial(source, { canCreateNew: canDup });
    if (!res.ok) {
      throw new Error(res.message);
    }
    setSavedMaterials((prev) => [res.data, ...prev]);
  };

  const handleChangeMaterialStatus = async (
    materialId: string,
    status: LessonPlanMaterialStatus
  ) => {
    const res = await updateLessonMaterialStatus(materialId, status);
    if (!res.ok) {
      throw new Error(res.message);
    }
    handleMaterialSaved(res.data);
  };

  const handleCreateDetailedPeriodFromWeekly = (
    weeklyMaterial: TeacherWeeklyLessonPlanMaterial,
    period: WeeklyPeriodItem
  ) => {
    const prefill = buildPeriodPrefillFromWeeklyPeriod(weeklyMaterial, period);
    const p = prefill.prefillInput;

    if (p.educationLevel && !profile?.education_level) {
      setEducationLevel(p.educationLevel);
    }
    if (p.grade) setGrade(p.grade);
    if (p.subject) setSubject(p.subject);
    if (p.lessonTitle) setLessonTitle(p.lessonTitle);
    if (p.textbookSeries) {
      if ((TEXTBOOK_SERIES_OPTIONS as readonly string[]).includes(p.textbookSeries)) {
        setTextbookSelect(p.textbookSeries);
      } else {
        setTextbookSelect('Khác (Tự nhập)');
        setCustomTextbook(p.textbookSeries);
      }
    }
    setPeriodCount(1);
    if (p.periodDurationMinutes) setPeriodDurationMinutes(p.periodDurationMinutes);
    if (p.weekNumber) setWeekNumber(String(p.weekNumber));
    setRequiredOutcomes(p.requiredOutcomes || '');
    setAdditionalNotes(p.additionalNotes || '');

    setPendingWeeklyLink(prefill);
    setFormError(null);
    setFormNotice(null);
    setSubView('create');
  };

  const handleOpenLinkedPeriodPlan = (lessonPlanId: string) => {
    const found = savedMaterials.find((m) => m.id === lessonPlanId);
    if (found) {
      setActiveMaterial(found);
      setEditorInitialPreview(false);
      setSubView('editor');
    } else {
      setSubView('library');
    }
  };

  useEffect(() => {
    if (
      !externalOpenRequest ||
      externalOpenRequest.nonce === lastExternalOpenNonceRef.current
    ) {
      return;
    }
    lastExternalOpenNonceRef.current = externalOpenRequest.nonce;
    const found = savedMaterials.find((m) => m.id === externalOpenRequest.materialId);
    if (found) {
      setActiveMaterial(found);
      setEditorInitialPreview(false);
      setSubView('editor');
    } else {
      setSubView('library');
      void loadLibrary();
    }
  }, [externalOpenRequest, savedMaterials, loadLibrary]);

  const currentFramework = getCurriculumFrameworkForLevel(educationLevel);

  return (
    <div className="mx-auto max-w-6xl space-y-3 pb-8 animate-in fade-in duration-150">
      {/* Header phân hệ hợp nhất gói BASIC (Compact UI) */}
      <div className="rounded-[10px] border border-border bg-surface px-3.5 py-2.5 sm:px-4 sm:py-3 shadow-2xs space-y-2.5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <BookOpen className="h-4 w-4 text-primary shrink-0" />
              <h1 className="text-[17px] sm:text-[18px] font-bold text-textPrimary tracking-tight">
                Soạn giáo án AI
              </h1>
              {planCode && (
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                    planCode === 'plus'
                      ? 'bg-primary text-white border-primary'
                      : planCode === 'basic'
                      ? 'bg-blue-50 text-primary border-blue-200'
                      : 'bg-slate-100 text-slate-700 border-slate-200'
                  }`}
                >
                  {planCode === 'plus' && <Sparkles className="h-2.5 w-2.5" />}
                  <span>{planName || planCode.toUpperCase()}</span>
                </span>
              )}
            </div>
            <p className="text-xs text-textSecondary mt-0.5 truncate">
              Soạn giáo án theo tiết, lập kế hoạch tuần (CV 2345 &amp; CV 5512), lưu tự động và xuất Word/PDF.
            </p>
          </div>

          {!planLoading && !planError && (canCreateWithAi || canCreateWeekly) && (
            <div className="rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-1.5 text-xs shrink-0 flex items-center gap-2">
              <Sparkles className="h-3.5 w-3.5 text-primary shrink-0" />
              <span className="text-slate-700">
                Hôm nay <strong className="text-primary">{aiDailyRemaining}/{aiDailyLimit}</strong> • Tháng{' '}
                <strong className="text-primary">{aiMonthlyRemaining}/{aiMonthlyLimit}</strong>
              </span>
            </div>
          )}
        </div>

        {/* Thanh chuyển phân hệ nội bộ: Giáo án theo tiết / Kế hoạch tuần / Kho giáo án */}
        <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2">
          <button
            type="button"
            onClick={() => setSubView('create')}
            className={`min-h-[44px] sm:min-h-0 sm:h-8 inline-flex items-center gap-1.5 px-3 rounded-lg text-xs font-semibold transition cursor-pointer ${
              subView === 'create'
                ? 'bg-primary text-white shadow-2xs'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Giáo án theo tiết</span>
          </button>

          <button
            type="button"
            onClick={() => setSubView('create_weekly')}
            className={`min-h-[44px] sm:min-h-0 sm:h-8 inline-flex items-center gap-1.5 px-3 rounded-lg text-xs font-semibold transition cursor-pointer ${
              subView === 'create_weekly'
                ? 'bg-primary text-white shadow-2xs'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Calendar className="h-3.5 w-3.5" />
            <span>Kế hoạch tuần</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSubView('library');
              void loadLibrary();
            }}
            className={`min-h-[44px] sm:min-h-0 sm:h-8 inline-flex items-center gap-1.5 px-3 rounded-lg text-xs font-semibold transition cursor-pointer ${
              subView === 'library'
                ? 'bg-primary text-white shadow-2xs'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <FolderOpen className="h-3.5 w-3.5" />
            <span>Kho giáo án ({savedMaterials.length})</span>
          </button>

          {activeMaterial && (
            <button
              type="button"
              onClick={() => setSubView('editor')}
              className={`min-h-[44px] sm:min-h-0 sm:h-8 inline-flex items-center gap-1.5 px-3 rounded-lg text-xs font-semibold transition cursor-pointer ${
                subView === 'editor'
                  ? 'bg-primary text-white shadow-2xs'
                  : 'border border-blue-200 bg-blue-50/70 text-primary hover:bg-blue-100/70'
              }`}
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span className="max-w-[160px] truncate">{activeMaterial.title}</span>
            </button>
          )}
        </div>
      </div>

      {/* Thông báo vừa khởi tạo thành công */}
      {formNotice && subView === 'editor' && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800 flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>{formNotice}</span>
          </span>
          <button
            type="button"
            onClick={() => setFormNotice(null)}
            className="text-emerald-700 hover:underline text-xs cursor-pointer"
          >
            Đóng
          </button>
        </div>
      )}

      {/* CHẾ ĐỘ 1: TRÌNH CHỈNH SỬA (GIÁO ÁN TIẾT HOẶC KẾ HOẠCH TUẦN) */}
      {subView === 'editor' && activeMaterial && (
        activeMaterial.materialType === 'lesson_plan_weekly' ? (
          <WeeklyLessonPlanEditor
            key={activeMaterial.id}
            material={activeMaterial}
            userId={user?.id}
            canEdit={true}
            canExport={canExport}
            canUseLecture={canUseLecture}
            canUseQuickQuestions={canUseQuickQuestions}
            availablePeriodPlans={savedPeriodPlans}
            onBackToList={() => {
              setSubView('library');
              void loadLibrary();
            }}
            onSaved={handleMaterialSaved}
            onDelete={(id) => void handleDeleteMaterial(id)}
            onCreateDetailedPeriodPlan={handleCreateDetailedPeriodFromWeekly}
            onOpenLinkedPeriodPlan={handleOpenLinkedPeriodPlan}
            onPrepareLectureForPeriod={
              onPrepareLectureFromSource
                ? (weeklyMat, perId) => onPrepareLectureFromSource(weeklyMat, perId)
                : undefined
            }
            onPrepareQuickQuestionsForPeriod={
              onPrepareQuickQuestionsFromSource
                ? (weeklyMat, periodKey) =>
                    onPrepareQuickQuestionsFromSource({
                      mode: 'from_weekly_plan',
                      weeklyPlan: weeklyMat,
                      weeklyPeriodKeys: periodKey ? [periodKey] : undefined,
                    })
                : undefined
            }
          />
        ) : (
          <LessonPlanEditor
            key={`${activeMaterial.id}-${editorInitialPreview ? 'preview' : 'edit'}`}
            material={activeMaterial}
            userId={user?.id}
            canEdit={true}
            canExport={canExport}
            canUseLecture={canUseLecture}
            canUseQuickQuestions={canUseQuickQuestions}
            initialViewMode={editorInitialPreview ? 'preview' : 'edit'}
            onBackToList={() => {
              setSubView('library');
              void loadLibrary();
            }}
            onSaved={handleMaterialSaved}
            onDelete={(id) => void handleDeleteMaterial(id)}
            onPrepareLecture={
              onPrepareLectureFromSource
                ? (periodMat) => onPrepareLectureFromSource(periodMat, null)
                : undefined
            }
            onPrepareQuickQuestions={
              onPrepareQuickQuestionsFromSource
                ? (periodMat) =>
                    onPrepareQuickQuestionsFromSource({
                      mode: 'from_lesson_plan',
                      lessonPlan: periodMat,
                    })
                : undefined
            }
          />
        )
      )}

      {/* CHẾ ĐỘ 2: LẬP KẾ HOẠCH DẠY HỌC THEO TUẦN */}
      {subView === 'create_weekly' && (
        <WeeklyLessonPlanCreatorView
          onNavigate={onNavigate}
          onCreatedWeeklyPlan={(created, replay) => {
            setSavedMaterials((prev) => [
              created,
              ...prev.filter((item) => item.id !== created.id),
            ]);
            setActiveMaterial(created);
            setEditorInitialPreview(false);
            setSubView('editor');
            setFormNotice(
              replay
                ? 'Đã mở lại bản kế hoạch tuần vừa tạo trước đó (không trừ thêm lượt).'
                : 'Đã khởi tạo dự thảo kế hoạch dạy học theo tuần và lưu vào Kho giáo án.'
            );
          }}
        />
      )}

      {/* CHẾ ĐỘ 3: KHO GIÁO ÁN CỦA TÔI (HỢP NHẤT TIẾT + TUẦN) */}
      {subView === 'library' && (
        <LessonMaterialLibraryView
          materials={savedMaterials}
          loading={libraryLoading}
          error={libraryError}
          canCreatePeriod={canCreateWithAi}
          canCreateWeekly={canCreateWeekly}
          canExport={canExport}
          canUseLecture={canUseLecture}
          canUseQuickQuestions={canUseQuickQuestions}
          onRefresh={() => void loadLibrary()}
          onOpenMaterial={(mat, preview) => {
            setActiveMaterial(mat);
            setEditorInitialPreview(Boolean(preview));
            setSubView('editor');
          }}
          onDuplicateMaterial={handleDuplicateMaterial}
          onChangeStatus={handleChangeMaterialStatus}
          onDeleteMaterial={handleDeleteMaterial}
          onGoCreatePeriod={() => setSubView('create')}
          onGoCreateWeekly={() => setSubView('create_weekly')}
          onPrepareLecture={
            onPrepareLectureFromSource
              ? (mat) => onPrepareLectureFromSource(mat, null)
              : undefined
          }
          onPrepareQuickQuestions={
            onPrepareQuickQuestionsFromSource
              ? (mat) =>
                  mat.materialType === 'lesson_plan_weekly'
                    ? onPrepareQuickQuestionsFromSource({
                        mode: 'from_weekly_plan',
                        weeklyPlan: mat,
                      })
                    : onPrepareQuickQuestionsFromSource({
                        mode: 'from_lesson_plan',
                        lessonPlan: mat,
                      })
              : undefined
          }
        />
      )}

      {/* CHẾ ĐỘ 4: BIỂU MẪU TẠO GIÁO ÁN THEO TIẾT (PHASE 03A) */}
      {subView === 'create' && (
        <form onSubmit={(e) => void handleGenerate(e)} className="space-y-5">
          {pendingWeeklyLink && (
            <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 text-xs text-indigo-950 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-start gap-2">
                <Link2 className="h-4 w-4 text-indigo-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">
                    Đã chuyển thông tin từ Tiết {pendingWeeklyLink.sourcePeriodNumber} của &ldquo;{pendingWeeklyLink.sourceWeeklyTitle}&rdquo;
                  </p>
                  <p className="text-indigo-800 mt-0.5">
                    Thầy/Cô hãy rà soát hoặc chỉnh sửa biểu mẫu bên dưới trước khi bấm tạo AI. Sau khi lưu, giáo án chi tiết sẽ tự liên kết về đúng tiết này trong kế hoạch tuần.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPendingWeeklyLink(null)}
                className="min-h-[36px] px-3 rounded-xl border border-indigo-200 bg-white text-indigo-900 font-semibold shrink-0 self-start sm:self-center cursor-pointer"
              >
                Bỏ liên kết
              </button>
            </div>
          )}

          {/* KHU VỰC A: THÔNG TIN BÀI HỌC */}
          <section className="rounded-2xl border border-border bg-surface p-4 sm:p-5 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border pb-3">
              <div>
                <h2 className="text-sm sm:text-base font-bold text-textPrimary">
                  A. Thông tin bài học
                </h2>
                <p className="text-xs text-textSecondary mt-0.5">
                  {getCurriculumFrameworkLabel(currentFramework)}
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-semibold self-start sm:self-center">
                <Clock className="h-3.5 w-3.5" />
                <span>Tổng thời lượng: {periodCount * periodDurationMinutes} phút</span>
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {/* Cấp học */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-textPrimary">Cấp học *</label>
                {profile?.education_level ? (
                  <div className="min-h-[44px] rounded-xl border border-border bg-slate-50 px-3.5 py-2.5 text-sm font-semibold text-textPrimary flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate">
                      {getEducationLevelLabel(profile.education_level)}
                    </span>
                    <span className="text-[10px] font-bold text-primary bg-blue-50 px-2 py-0.5 rounded-full whitespace-nowrap shrink-0">
                      Theo hồ sơ
                    </span>
                  </div>
                ) : (
                  <select
                    value={educationLevel}
                    onChange={(e) => handleEducationLevelChange(e.target.value as EducationLevel)}
                    className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3.5 py-2 text-sm text-textPrimary focus:border-primary focus:outline-none"
                  >
                    {EDUCATION_LEVEL_OPTIONS.map((opt) => (
                      <option key={opt.code} value={opt.code}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* Khối lớp */}
              <div className="space-y-1.5">
                <label htmlFor="lp-grade" className="text-xs font-bold text-textPrimary">
                  Khối lớp *
                </label>
                <select
                  id="lp-grade"
                  value={grade}
                  onChange={(e) => setGrade(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3.5 py-2 text-sm text-textPrimary focus:border-primary focus:outline-none"
                >
                  {availableGrades.map((g) => (
                    <option key={g} value={g}>
                      Lớp {g}
                    </option>
                  ))}
                </select>
              </div>

              {/* Môn học */}
              <div className="space-y-1.5">
                <label htmlFor="lp-subject" className="text-xs font-bold text-textPrimary">
                  Môn học *
                </label>
                <select
                  id="lp-subject"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3.5 py-2 text-sm text-textPrimary focus:border-primary focus:outline-none"
                >
                  {availableSubjects.map((sub) => (
                    <option key={sub.id} value={sub.name}>
                      {sub.name}
                    </option>
                  ))}
                  {subject && !availableSubjects.some((s) => s.name === subject) && (
                    <option value={subject}>{subject}</option>
                  )}
                </select>
              </div>

              {/* Tên bài học */}
              <div className="space-y-1.5 sm:col-span-2">
                <label htmlFor="lp-title" className="text-xs font-bold text-textPrimary">
                  Tên bài học *
                </label>
                <input
                  id="lp-title"
                  type="text"
                  maxLength={LESSON_PLAN_LIMITS.MAX_TITLE_LENGTH}
                  value={lessonTitle}
                  onChange={(e) => setLessonTitle(e.target.value)}
                  placeholder="Ví dụ: Phép cộng các phân số khác mẫu số / Định lí Pythagore"
                  className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3.5 py-2 text-sm text-textPrimary focus:border-primary focus:outline-none"
                />
              </div>

              {/* Bộ sách giáo khoa */}
              <div className="space-y-1.5">
                <label htmlFor="lp-textbook" className="text-xs font-bold text-textPrimary">
                  Bộ sách giáo khoa
                </label>
                <select
                  id="lp-textbook"
                  value={textbookSelect}
                  onChange={(e) => setTextbookSelect(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3.5 py-2 text-sm text-textPrimary focus:border-primary focus:outline-none"
                >
                  {TEXTBOOK_SERIES_OPTIONS.map((tb) => (
                    <option key={tb} value={tb}>
                      {tb}
                    </option>
                  ))}
                </select>
              </div>

              {textbookSelect === 'Khác (Tự nhập)' && (
                <div className="space-y-1.5 sm:col-span-2 lg:col-span-3">
                  <label htmlFor="lp-custom-tb" className="text-xs font-bold text-textPrimary">
                    Nhập tên bộ sách / tài liệu giảng dạy
                  </label>
                  <input
                    id="lp-custom-tb"
                    type="text"
                    maxLength={LESSON_PLAN_LIMITS.MAX_TEXTBOOK_LENGTH}
                    value={customTextbook}
                    onChange={(e) => setCustomTextbook(e.target.value)}
                    placeholder="Ví dụ: Tài liệu giáo dục địa phương..."
                    className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3.5 py-2 text-sm text-textPrimary focus:border-primary focus:outline-none"
                  />
                </div>
              )}

              {/* Số tiết */}
              <div className="space-y-1.5">
                <label htmlFor="lp-periods" className="text-xs font-bold text-textPrimary">
                  Số tiết ({LESSON_PLAN_LIMITS.MIN_PERIODS}–{LESSON_PLAN_LIMITS.MAX_PERIODS}) *
                </label>
                <input
                  id="lp-periods"
                  type="number"
                  min={LESSON_PLAN_LIMITS.MIN_PERIODS}
                  max={LESSON_PLAN_LIMITS.MAX_PERIODS}
                  value={periodCount}
                  onChange={(e) =>
                    setPeriodCount(
                      Math.max(
                        LESSON_PLAN_LIMITS.MIN_PERIODS,
                        Math.min(LESSON_PLAN_LIMITS.MAX_PERIODS, Number(e.target.value) || 1)
                      )
                    )
                  }
                  className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3.5 py-2 text-sm text-textPrimary focus:border-primary focus:outline-none"
                />
              </div>

              {/* Thời lượng một tiết */}
              <div className="space-y-1.5">
                <label htmlFor="lp-duration" className="text-xs font-bold text-textPrimary">
                  Thời lượng mỗi tiết (phút) *
                </label>
                <input
                  id="lp-duration"
                  type="number"
                  min={LESSON_PLAN_LIMITS.MIN_DURATION_MINUTES}
                  max={LESSON_PLAN_LIMITS.MAX_DURATION_MINUTES}
                  value={periodDurationMinutes}
                  onChange={(e) =>
                    setPeriodDurationMinutes(
                      Math.max(
                        LESSON_PLAN_LIMITS.MIN_DURATION_MINUTES,
                        Math.min(
                          LESSON_PLAN_LIMITS.MAX_DURATION_MINUTES,
                          Number(e.target.value) || getDefaultPeriodDuration(educationLevel)
                        )
                      )
                    )
                  }
                  className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3.5 py-2 text-sm text-textPrimary focus:border-primary focus:outline-none"
                />
              </div>

              {/* Tuần dạy & Ngày dạy */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1.5">
                  <label htmlFor="lp-week" className="text-xs font-bold text-textPrimary">
                    Tuần (tùy chọn)
                  </label>
                  <input
                    id="lp-week"
                    type="number"
                    min={1}
                    max={40}
                    value={weekNumber}
                    onChange={(e) => setWeekNumber(e.target.value)}
                    placeholder="VD: 12"
                    className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3 py-2 text-sm text-textPrimary focus:border-primary focus:outline-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="lp-date" className="text-xs font-bold text-textPrimary">
                    Ngày dạy
                  </label>
                  <input
                    id="lp-date"
                    type="date"
                    value={teachingDate}
                    onChange={(e) => setTeachingDate(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-border bg-white px-2.5 py-2 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs text-textSecondary flex items-start gap-2">
              <Info className="h-4 w-4 text-primary shrink-0 mt-0.5" />
              <span>
                EduFlow không lưu trữ toàn văn sách giáo khoa. Thầy/Cô nên nhập thêm <strong>Yêu cầu cần đạt</strong> hoặc trọng tâm bài học bên dưới để bản dự thảo sát với tiết dạy thực tế nhất.
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="lp-outcomes" className="text-xs font-bold text-textPrimary">
                    Yêu cầu cần đạt / Trọng tâm bài học (tùy chọn)
                  </label>
                  <span className="text-[11px] text-textSecondary">
                    {requiredOutcomes.length}/{LESSON_PLAN_LIMITS.MAX_REQUIRED_OUTCOMES_LENGTH}
                  </span>
                </div>
                <textarea
                  id="lp-outcomes"
                  rows={4}
                  maxLength={LESSON_PLAN_LIMITS.MAX_REQUIRED_OUTCOMES_LENGTH}
                  value={requiredOutcomes}
                  onChange={(e) => setRequiredOutcomes(e.target.value)}
                  placeholder="Dán yêu cầu cần đạt hoặc các mục kiến thức chính Thầy/Cô muốn đưa vào tiết dạy..."
                  className="w-full rounded-xl border border-border bg-white px-3.5 py-2.5 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="lp-notes" className="text-xs font-bold text-textPrimary">
                    Thông tin bổ sung về lớp học / điều kiện dạy (tùy chọn)
                  </label>
                  <span className="text-[11px] text-textSecondary">
                    {additionalNotes.length}/{LESSON_PLAN_LIMITS.MAX_ADDITIONAL_NOTES_LENGTH}
                  </span>
                </div>
                <textarea
                  id="lp-notes"
                  rows={4}
                  maxLength={LESSON_PLAN_LIMITS.MAX_ADDITIONAL_NOTES_LENGTH}
                  value={additionalNotes}
                  onChange={(e) => setAdditionalNotes(e.target.value)}
                  placeholder="VD: Lớp có máy chiếu, nhiều HS cần bài tập phân hóa cơ bản... (Không nhập họ tên thật hay thông tin cá nhân của học sinh)"
                  className="w-full rounded-xl border border-border bg-white px-3.5 py-2.5 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none"
                />
              </div>
            </div>
          </section>

          {/* KHU VỰC B: THIẾT LẬP NỘI DUNG */}
          <section className="rounded-2xl border border-border bg-surface p-4 sm:p-5 shadow-xs space-y-4">
            <h2 className="text-sm sm:text-base font-bold text-textPrimary border-b border-border pb-2.5">
              B. Thiết lập mức độ chi tiết và hình thức tổ chức
            </h2>

            <div className="space-y-2">
              <span className="text-xs font-bold text-textPrimary block">Mức độ chi tiết của dự thảo</span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {DETAIL_LEVEL_OPTIONS.map((opt) => {
                  const selected = detailLevel === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setDetailLevel(opt.value)}
                      className={`min-h-[44px] rounded-xl border p-3 text-left transition cursor-pointer ${
                        selected
                          ? 'border-primary bg-blue-50/70 ring-1 ring-primary'
                          : 'border-border bg-white hover:bg-slate-50'
                      }`}
                    >
                      <p className={`text-xs font-bold ${selected ? 'text-primary' : 'text-textPrimary'}`}>
                        {opt.label}
                      </p>
                      <p className="text-[11px] text-textSecondary mt-0.5 leading-snug">{opt.hint}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
              <div className="space-y-1.5">
                <label htmlFor="lp-method" className="text-xs font-bold text-textPrimary">
                  Hình thức tổ chức hoạt động chủ đạo
                </label>
                <select
                  id="lp-method"
                  value={teachingMethod}
                  onChange={(e) => setTeachingMethod(e.target.value as LessonPlanTeachingMethod)}
                  className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3.5 py-2 text-sm text-textPrimary focus:border-primary focus:outline-none"
                >
                  {TEACHING_METHOD_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2.5 pt-1">
                <label className="flex items-start gap-2.5 cursor-pointer min-h-[44px] p-2 rounded-xl border border-border bg-white hover:bg-slate-50">
                  <input
                    type="checkbox"
                    checked={includeInteractiveQuestions}
                    onChange={(e) => setIncludeInteractiveQuestions(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary"
                  />
                  <span className="text-xs text-textPrimary font-medium">
                    Bổ sung câu hỏi gợi mở, tương tác nhanh trên lớp cho từng hoạt động
                  </span>
                </label>

                <label className="flex items-start gap-2.5 cursor-pointer min-h-[44px] p-2 rounded-xl border border-border bg-white hover:bg-slate-50">
                  <input
                    type="checkbox"
                    checked={includeConsolidationExercises}
                    onChange={(e) => setIncludeConsolidationExercises(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary"
                  />
                  <span className="text-xs text-textPrimary font-medium">
                    Bổ sung câu hỏi kiểm tra và bài tập củng cố cuối tiết kèm gợi ý trả lời
                  </span>
                </label>
              </div>
            </div>
          </section>

          {/* KHU VỰC C: PHÂN QUYỀN & GỌI AI TẠO GIÁO ÁN */}
          <section className="rounded-2xl border border-border bg-surface p-4 sm:p-5 shadow-xs space-y-4">
            <h2 className="text-sm sm:text-base font-bold text-textPrimary border-b border-border pb-2.5">
              C. Khởi tạo dự thảo giáo án bằng AI
            </h2>

            {planLoading ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex items-center gap-2.5 text-xs text-textSecondary">
                <Loader2 className="h-4 w-4 animate-spin text-primary shrink-0" />
                <span>Đang kiểm tra quyền gói dịch vụ và hạn mức AI từ hệ thống...</span>
              </div>
            ) : planError ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-900">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                  <span>Không thể xác minh trạng thái gói dịch vụ: {planError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void refreshEntitlements()}
                  className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-700 hover:bg-amber-800 text-white font-bold shrink-0 self-start sm:self-center cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Thử lại</span>
                </button>
              </div>
            ) : !canCreateWithAi ? (
              <div className="rounded-2xl border border-blue-200 bg-blue-50/70 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white border border-blue-200 text-primary shrink-0">
                    <Lock className="h-5 w-5" />
                  </span>
                  <div className="space-y-1">
                    <p className="text-sm font-bold text-textPrimary">
                      {isExpired
                        ? 'Gói dịch vụ của bạn đã hết hạn'
                        : 'Tính năng tạo giáo án AI dành cho gói BASIC và PLUS'}
                    </p>
                    <p className="text-xs text-textSecondary leading-relaxed">
                      {isExpired
                        ? 'Toàn bộ giáo án cũ trong Kho giáo án vẫn được giữ nguyên để bạn xem và chỉnh sửa. Để tiếp tục khởi tạo dự thảo mới bằng AI, vui lòng gia hạn gói BASIC hoặc PLUS.'
                        : 'Bạn có thể tham khảo trước biểu mẫu cấu trúc giáo án tại đây và mở lại các giáo án đã có. Nâng cấp lên gói BASIC hoặc PLUS để khởi tạo dự thảo giáo án theo tiết tự động bằng AI.'}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onNavigate('pricing')}
                  className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-bold shadow-xs shrink-0 transition cursor-pointer"
                >
                  <span>Xem bảng giá</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <div className="space-y-3.5">
                {formError && (
                  <div
                    role="alert"
                    className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 flex items-start gap-2.5"
                  >
                    <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <p className="font-bold">Chưa thể tạo giáo án</p>
                      <p>{formError}</p>
                    </div>
                  </div>
                )}

                {isQuotaExhausted && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 flex items-start gap-2">
                    <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                    <span>
                      {isDailyExhausted
                        ? `Bạn đã sử dụng hết ${aiDailyLimit} lượt AI trong ngày hôm nay. Hạn mức sẽ tự làm mới vào ngày mai (giờ Việt Nam).`
                        : `Bạn đã sử dụng hết ${aiMonthlyLimit} lượt AI trong tháng này.`}
                    </span>
                  </div>
                )}

                {isGenerating && (
                  <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs text-primary flex items-center gap-2.5">
                    <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                    <span>
                      Đang khởi tạo dự thảo Kế hoạch bài dạy và lưu vào kho cá nhân... Quá trình có thể mất 10–30 giây, vui lòng giữ kết nối.
                    </span>
                  </div>
                )}

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <p className="text-xs text-textSecondary">
                    Mỗi lần khởi tạo thành công tính <strong>1 lượt AI</strong> và tự động lưu thành bản nháp trong Kho giáo án cá nhân.
                  </p>

                  <button
                    type="submit"
                    disabled={isGenerating || isQuotaExhausted}
                    className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-primary hover:bg-primary-hover disabled:opacity-60 text-white text-xs sm:text-sm font-bold shadow-xs transition cursor-pointer shrink-0"
                  >
                    {isGenerating ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Đang tạo giáo án...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-4 w-4" />
                        <span>Tạo dự thảo giáo án bằng AI</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </section>
        </form>
      )}
    </div>
  );
};
