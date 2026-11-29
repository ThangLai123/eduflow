import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  FileEdit,
  FolderOpen,
  Info,
  Loader2,
  Lock,
  Plus,
  Presentation,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useEntitlements } from '../../hooks/useEntitlements';
import type { EducationLevel, NavTab } from '../../types';
import {
  TEXTBOOK_SERIES_OPTIONS,
  getDefaultPeriodDuration,
  type LessonPlanMaterialStatus,
} from '../../types/lessonPlan';
import type {
  TeacherLessonMaterial,
  TeacherWeeklyLessonPlanMaterial,
} from '../../types/weeklyLessonPlan';
import {
  LECTURE_DETAIL_LEVEL_OPTIONS,
  LECTURE_LIMITS,
  LECTURE_TEACHING_STYLE_OPTIONS,
  extractLecturePrefillFromPeriodPlan,
  extractLecturePrefillFromWeeklyPeriod,
  validateLectureGenerateInput,
  type LectureDetailLevel,
  type LectureDurationMode,
  type LectureGenerateInput,
  type LecturePresentationOptions,
  type LectureSourceMode,
  type LectureTeachingStyle,
  type TeacherLectureMaterial,
} from '../../types/lectureContent';
import { createClientRequestId } from '../../services/lessonPlanService';
import { listAllMyLessonMaterials } from '../../services/weeklyLessonPlanService';
import {
  deleteLectureMaterial,
  duplicateLectureMaterial,
  generateLectureContent,
  listMyLectures,
  updateLectureStatus,
} from '../../services/lectureService';
import {
  EDUCATION_LEVEL_OPTIONS,
  getDefaultGradeForLevel,
  getEducationLevelLabel,
  getEducationLevelShortLabel,
  getGradesForEducationLevel,
} from '../../utils/educationLevelHelper';
import {
  getSubjectsForEducationLevel,
  normalizeSubjectName,
} from '../../utils/subjectHelper';
import { LectureEditor } from './LectureEditor';
import { LectureLibraryView } from './LectureLibraryView';
import { LecturePresenterMode } from './LecturePresenterMode';

export interface IncomingLectureSourceSelection {
  material: TeacherLessonMaterial;
  periodId?: string | null;
  nonce: number;
}

interface LectureAssistantViewProps {
  onNavigate: (tab: NavTab) => void;
  incomingSource?: IncomingLectureSourceSelection | null;
  onOpenLessonPlanMaterial?: (materialId: string) => void;
  onPrepareQuickQuestionsFromLecture?: (
    lecture: TeacherLectureMaterial,
    sectionIds?: string[]
  ) => void;
  onPresenterModeChange?: (active: boolean) => void;
}

type LectureSubView = 'create' | 'library' | 'editor' | 'presenter';

export const LectureAssistantView: React.FC<LectureAssistantViewProps> = ({
  onNavigate,
  incomingSource,
  onOpenLessonPlanMaterial,
  onPrepareQuickQuestionsFromLecture,
  onPresenterModeChange,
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

  const canGenerateLecture = hasFeature('lecture.generate');
  const canExport = hasFeature('lesson_plan.export') || canGenerateLecture;

  const [subView, setSubView] = useState<LectureSubView>('create');
  const [activeLecture, setActiveLecture] = useState<TeacherLectureMaterial | null>(null);
  const [editorInitialMode, setEditorInitialMode] = useState<'edit' | 'preview'>('edit');

  useEffect(() => {
    onPresenterModeChange?.(subView === 'presenter');
    return () => {
      onPresenterModeChange?.(false);
    };
  }, [subView, onPresenterModeChange]);

  // Danh sách bài thuyết giảng cá nhân & kho giáo án nguồn để chọn
  const [savedLectures, setSavedLectures] = useState<TeacherLectureMaterial[]>([]);
  const [lecturesLoading, setLecturesLoading] = useState<boolean>(false);
  const [lecturesError, setLecturesError] = useState<string | null>(null);

  const [sourceLessonMaterials, setSourceLessonMaterials] = useState<TeacherLessonMaterial[]>([]);
  const [sourceMaterialsLoading, setSourceMaterialsLoading] = useState<boolean>(false);

  // 1. Trạng thái chọn nguồn nội dung (Cách A: Từ giáo án đã lưu / Cách B: Nhập thủ công)
  const [sourceMode, setSourceMode] = useState<LectureSourceMode>('saved_lesson_plan');
  const [selectedSourceId, setSelectedSourceId] = useState<string>('');
  const [selectedWeeklyPeriodId, setSelectedWeeklyPeriodId] = useState<string>('');

  // 2. Thông tin bài học & thiết lập bài thuyết giảng
  const initialLevel: EducationLevel = profile?.education_level || 'lower_secondary';
  const [educationLevel, setEducationLevel] = useState<EducationLevel>(initialLevel);
  const [grade, setGrade] = useState<string>(getDefaultGradeForLevel(initialLevel));
  const [subject, setSubject] = useState<string>(() => {
    if (profile?.subject) return normalizeSubjectName(profile.subject);
    return getSubjectsForEducationLevel(initialLevel)[0]?.name || 'Toán học';
  });
  const [lessonTitle, setLessonTitle] = useState<string>('');
  const [textbookSelect, setTextbookSelect] = useState<string>(TEXTBOOK_SERIES_OPTIONS[0]);
  const [customTextbook, setCustomTextbook] = useState<string>('');
  const [objectives, setObjectives] = useState<string>('');
  const [focusContent, setFocusContent] = useState<string>('');
  const [additionalNotes, setAdditionalNotes] = useState<string>('');

  const [durationMode, setDurationMode] = useState<LectureDurationMode>('from_lesson');
  const [sourceLessonDuration, setSourceLessonDuration] = useState<number>(
    getDefaultPeriodDuration(initialLevel)
  );
  const [customDurationMinutes, setCustomDurationMinutes] = useState<number>(
    getDefaultPeriodDuration(initialLevel)
  );
  const [teachingStyle, setTeachingStyle] =
    useState<LectureTeachingStyle>('theory_and_examples');
  const [detailLevel, setDetailLevel] = useState<LectureDetailLevel>('standard');
  const [presentationOptions, setPresentationOptions] = useState<LecturePresentationOptions>({
    includeExamples: true,
    includeRealWorldSituations: true,
    includeInteractiveActivities: true,
    includeTransitionScripts: true,
  });

  // Trạng thái gọi AI
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formNotice, setFormNotice] = useState<string | null>(null);
  const inFlightRef = useRef<boolean>(false);
  const pendingRequestIdRef = useRef<string | null>(null);
  const lastHandledSourceNonceRef = useRef<number>(0);

  // Đồng bộ cấp học & môn học từ hồ sơ khi nhập thủ công
  useEffect(() => {
    if (!profile?.education_level) return;
    const lvl = profile.education_level;
    setEducationLevel(lvl);
    const validGrades = getGradesForEducationLevel(lvl);
    setGrade((prev) => (validGrades.includes(prev) ? prev : getDefaultGradeForLevel(lvl)));
    const defaultDur = getDefaultPeriodDuration(lvl);
    setSourceLessonDuration(defaultDur);
    setCustomDurationMinutes(defaultDur);

    const validSubjects = getSubjectsForEducationLevel(lvl);
    if (profile.subject && lvl !== 'primary') {
      setSubject(normalizeSubjectName(profile.subject));
    } else {
      setSubject((prev) =>
        validSubjects.some((s) => s.name === prev) ? prev : validSubjects[0]?.name || ''
      );
    }
  }, [profile?.education_level, profile?.subject]);

  const loadMyLecturesAndSources = useCallback(async () => {
    if (!user?.id) {
      setSavedLectures([]);
      setSourceLessonMaterials([]);
      return;
    }

    setLecturesLoading(true);
    setSourceMaterialsLoading(true);
    setLecturesError(null);

    const [lecRes, srcRes] = await Promise.all([
      listMyLectures(),
      listAllMyLessonMaterials(),
    ]);

    setLecturesLoading(false);
    setSourceMaterialsLoading(false);

    if (!lecRes.ok) {
      if (lecRes.errorCode !== 'DEMO_ACCOUNT' && lecRes.errorCode !== 'UNAUTHENTICATED') {
        setLecturesError(lecRes.message);
      }
    } else {
      setSavedLectures(lecRes.data);
    }

    if (srcRes.ok) {
      setSourceLessonMaterials(srcRes.data);
      if (srcRes.data.length === 0) {
        setSourceMode('manual');
      }
    } else {
      setSourceMode('manual');
    }
  }, [user?.id]);

  useEffect(() => {
    setActiveLecture(null);
    setSubView('create');
    setFormError(null);
    setFormNotice(null);
    void loadMyLecturesAndSources();
  }, [user?.id, loadMyLecturesAndSources]);

  const applyTextbookValue = (tb: string) => {
    if (!tb) {
      setTextbookSelect('Không theo bộ sách cụ thể');
      setCustomTextbook('');
      return;
    }
    if ((TEXTBOOK_SERIES_OPTIONS as readonly string[]).includes(tb)) {
      setTextbookSelect(tb);
      setCustomTextbook('');
    } else {
      setTextbookSelect('Khác (Tự nhập)');
      setCustomTextbook(tb);
    }
  };

  // Hàm điền sẵn dữ liệu từ giáo án đã chọn (KHÔNG tự động gọi AI!)
  const prefillFromSourceSelection = useCallback(
    (material: TeacherLessonMaterial, periodId?: string | null) => {
      setSourceMode('saved_lesson_plan');
      setSelectedSourceId(material.id);
      setFormError(null);

      // Đảm bảo danh sách nguồn có bản ghi này nếu vừa được tạo ở tab Giáo án
      setSourceLessonMaterials((prev) =>
        prev.some((m) => m.id === material.id) ? prev : [material, ...prev]
      );

      if (material.materialType === 'lesson_plan_period') {
        setSelectedWeeklyPeriodId('');
        const extracted = extractLecturePrefillFromPeriodPlan(material);
        setEducationLevel(extracted.educationLevel);
        setGrade(extracted.grade);
        setSubject(extracted.subject);
        setLessonTitle(extracted.lessonTitle);
        applyTextbookValue(extracted.textbookSeries);
        setObjectives(extracted.objectives);
        setFocusContent(extracted.focusContent);
        setSourceLessonDuration(extracted.durationMinutes);
        setCustomDurationMinutes(extracted.durationMinutes);
        setDurationMode('from_lesson');
        setFormNotice(
          `Đã điền sẵn thông tin từ giáo án "${material.title}". Thầy/Cô có thể tùy chỉnh thêm trước khi nhấn tạo bài thuyết giảng.`
        );
        return;
      }

      // Nguồn là Kế hoạch tuần: KHÔNG tự gộp toàn bộ tuần; yêu cầu chọn 1 tiết cụ thể!
      if (periodId) {
        setSelectedWeeklyPeriodId(periodId);
        const extractedRes = extractLecturePrefillFromWeeklyPeriod(material, periodId);
        if (extractedRes.ok) {
          const ex = extractedRes.data;
          setEducationLevel(ex.educationLevel);
          setGrade(ex.grade);
          setSubject(ex.subject);
          setLessonTitle(ex.lessonTitle);
          applyTextbookValue(ex.textbookSeries);
          setObjectives(ex.objectives);
          setFocusContent(ex.focusContent);
          setSourceLessonDuration(ex.durationMinutes);
          setCustomDurationMinutes(ex.durationMinutes);
          setDurationMode('from_lesson');
          setFormNotice(
            `Đã trích xuất thông tin từ "${ex.lessonTitle}" thuộc "${material.title}". Thầy/Cô hãy kiểm tra thiết lập rồi bấm tạo AI.`
          );
        }
      } else {
        setSelectedWeeklyPeriodId('');
        setEducationLevel(material.content.educationLevel);
        setGrade(material.content.grade);
        setSubject(material.content.subject);
        applyTextbookValue(material.content.textbookSeries);
        setLessonTitle('');
        setObjectives('');
        setFocusContent('');
        setFormNotice(
          `Đã chọn "${material.title}". Vui lòng chọn cụ thể 1 tiết học trong tuần ở bên dưới để chuẩn bị nội dung thuyết giảng.`
        );
      }
    },
    []
  );

  // Nhận giáo án truyền trực tiếp từ Kho giáo án / Trình biên tập giáo án BASIC sang PLUS
  useEffect(() => {
    if (!incomingSource || incomingSource.nonce === lastHandledSourceNonceRef.current) return;
    lastHandledSourceNonceRef.current = incomingSource.nonce;
    prefillFromSourceSelection(incomingSource.material, incomingSource.periodId);
    setSubView('create');
  }, [incomingSource, prefillFromSourceSelection]);

  // Reset requestId khi bất kỳ tham số đầu vào nào thay đổi
  useEffect(() => {
    pendingRequestIdRef.current = null;
  }, [
    sourceMode,
    selectedSourceId,
    selectedWeeklyPeriodId,
    educationLevel,
    grade,
    subject,
    lessonTitle,
    textbookSelect,
    customTextbook,
    objectives,
    focusContent,
    additionalNotes,
    durationMode,
    sourceLessonDuration,
    customDurationMinutes,
    teachingStyle,
    detailLevel,
    presentationOptions,
  ]);

  const selectedSourceMaterial = useMemo(
    () => sourceLessonMaterials.find((m) => m.id === selectedSourceId) || null,
    [sourceLessonMaterials, selectedSourceId]
  );

  const selectedWeeklyPlan: TeacherWeeklyLessonPlanMaterial | null =
    selectedSourceMaterial?.materialType === 'lesson_plan_weekly'
      ? selectedSourceMaterial
      : null;

  const availableGrades = useMemo(
    () => getGradesForEducationLevel(educationLevel),
    [educationLevel]
  );
  const availableSubjects = useMemo(
    () => getSubjectsForEducationLevel(educationLevel),
    [educationLevel]
  );

  const resolvedTextbook =
    textbookSelect === 'Khác (Tự nhập)' ? customTextbook.trim() : textbookSelect;

  const effectiveDurationMinutes =
    durationMode === 'from_lesson' ? sourceLessonDuration : customDurationMinutes;

  const isDailyExhausted = aiDailyLimit > 0 && aiDailyRemaining <= 0;
  const isMonthlyExhausted = aiMonthlyLimit > 0 && aiMonthlyRemaining <= 0;
  const isQuotaExhausted = canGenerateLecture && (isDailyExhausted || isMonthlyExhausted);

  const handleEducationLevelChange = (nextLevel: EducationLevel) => {
    setEducationLevel(nextLevel);
    const grades = getGradesForEducationLevel(nextLevel);
    setGrade(grades[0] || getDefaultGradeForLevel(nextLevel));
    const dur = getDefaultPeriodDuration(nextLevel);
    setSourceLessonDuration(dur);
    setCustomDurationMinutes(dur);
    const subs = getSubjectsForEducationLevel(nextLevel);
    setSubject((prev) => (subs.some((s) => s.name === prev) ? prev : subs[0]?.name || ''));
  };

  const toggleOption = (key: keyof LecturePresentationOptions) => {
    setPresentationOptions((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSubmitGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inFlightRef.current || isGenerating || !canGenerateLecture) return;

    setFormError(null);
    setFormNotice(null);

    const payload: LectureGenerateInput = {
      sourceMode,
      sourceMaterialId:
        sourceMode === 'saved_lesson_plan' ? selectedSourceMaterial?.id || null : null,
      sourceType:
        sourceMode === 'saved_lesson_plan'
          ? selectedSourceMaterial?.materialType || null
          : null,
      sourcePeriodId:
        sourceMode === 'saved_lesson_plan' &&
        selectedSourceMaterial?.materialType === 'lesson_plan_weekly'
          ? selectedWeeklyPeriodId || null
          : null,
      educationLevel,
      grade,
      subject: subject.trim(),
      lessonTitle: lessonTitle.trim(),
      textbookSeries: resolvedTextbook,
      objectives: objectives.trim(),
      focusContent: focusContent.trim(),
      durationMode,
      durationMinutes: effectiveDurationMinutes,
      teachingStyle,
      detailLevel,
      presentationOptions,
      additionalNotes: additionalNotes.trim(),
    };

    const check = validateLectureGenerateInput(payload);
    if (!check.valid) {
      setFormError(check.errors[0]);
      return;
    }

    if (isQuotaExhausted) {
      setFormError(
        isDailyExhausted
          ? 'Thầy/Cô đã sử dụng hết lượt trợ lý AI trong ngày hôm nay. Vui lòng thử lại vào ngày mai.'
          : 'Thầy/Cô đã sử dụng hết hạn mức trợ lý AI trong tháng này.'
      );
      return;
    }

    const requestId = pendingRequestIdRef.current || createClientRequestId();
    pendingRequestIdRef.current = requestId;
    inFlightRef.current = true;
    setIsGenerating(true);

    try {
      const res = await generateLectureContent(payload, requestId);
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
      setSavedLectures((prev) => [created, ...prev.filter((item) => item.id !== created.id)]);
      setActiveLecture(created);
      setEditorInitialMode('edit');
      setSubView('editor');
      setFormNotice(
        res.idempotentReplay
          ? 'Đã mở lại bài thuyết giảng vừa khởi tạo trước đó (không trừ thêm lượt).'
          : 'Đã xây dựng nội dung thuyết giảng và lưu vào Bài thuyết giảng của tôi.'
      );
      void refreshEntitlements();
    } finally {
      inFlightRef.current = false;
      setIsGenerating(false);
    }
  };

  const handleLectureSaved = (updated: TeacherLectureMaterial) => {
    setActiveLecture(updated);
    setSavedLectures((prev) => {
      const exists = prev.some((m) => m.id === updated.id);
      if (!exists) return [updated, ...prev];
      return prev.map((m) => (m.id === updated.id ? updated : m));
    });
  };

  const handleDuplicateLecture = async (source: TeacherLectureMaterial) => {
    const res = await duplicateLectureMaterial(source, { canCreateNew: canGenerateLecture });
    if (!res.ok) throw new Error(res.message);
    setSavedLectures((prev) => [res.data, ...prev]);
  };

  const handleChangeStatus = async (materialId: string, status: LessonPlanMaterialStatus) => {
    const res = await updateLectureStatus(materialId, status);
    if (!res.ok) throw new Error(res.message);
    handleLectureSaved(res.data);
  };

  const handleDeleteLecture = async (materialId: string) => {
    const res = await deleteLectureMaterial(materialId);
    if (!res.ok) {
      setLecturesError(res.message);
      return;
    }
    setSavedLectures((prev) => prev.filter((m) => m.id !== materialId));
    if (activeLecture?.id === materialId) {
      setActiveLecture(null);
      setSubView('library');
    }
  };

  const handleOpenSourcePlan = (sourceMaterialId: string) => {
    if (onOpenLessonPlanMaterial) {
      onOpenLessonPlanMaterial(sourceMaterialId);
    } else {
      onNavigate('lesson_plans');
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-3 pb-8 animate-in fade-in duration-150">
      {/* Header phân hệ Trợ lý thuyết giảng AI (Compact UI) */}
      <div className="rounded-[10px] border border-border bg-surface px-3.5 py-2.5 sm:px-4 sm:py-3 shadow-2xs space-y-2.5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <Presentation className="h-4 w-4 text-primary shrink-0" />
              <h1 className="text-[17px] sm:text-[18px] font-bold text-textPrimary tracking-tight">
                Trợ lý thuyết giảng AI
              </h1>
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-primary border border-blue-200">
                PLUS
              </span>
              {planCode && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                  {planName || planCode.toUpperCase()}
                </span>
              )}
            </div>
            <p className="text-xs text-textSecondary mt-0.5 truncate">
              Soạn lời giảng, ví dụ minh họa, hoạt động tương tác và chuyển tiếp mạch lạc từ giáo án hoặc nhập mới.
            </p>
          </div>

          {!planLoading && !planError && canGenerateLecture && (
            <div className="rounded-lg border border-slate-200 bg-slate-50/80 px-3 py-1.5 text-xs shrink-0 flex items-center gap-2">
              <Sparkles className="h-3.5 w-3.5 text-primary shrink-0" />
              <span className="text-slate-700">
                Hôm nay <strong className="text-primary">{aiDailyRemaining}/{aiDailyLimit}</strong> • Tháng{' '}
                <strong className="text-primary">{aiMonthlyRemaining}/{aiMonthlyLimit}</strong>
              </span>
            </div>
          )}
        </div>

        {/* Thanh chuyển mục nội bộ */}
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
            <span>Tạo mới</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSubView('library');
              void loadMyLecturesAndSources();
            }}
            className={`min-h-[44px] sm:min-h-0 sm:h-8 inline-flex items-center gap-1.5 px-3 rounded-lg text-xs font-semibold transition cursor-pointer ${
              subView === 'library'
                ? 'bg-primary text-white shadow-2xs'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <FolderOpen className="h-3.5 w-3.5" />
            <span>Bài thuyết giảng ({savedLectures.length})</span>
          </button>

          {activeLecture && (
            <>
              <button
                type="button"
                onClick={() => setSubView('editor')}
                className={`min-h-[44px] sm:min-h-0 sm:h-8 inline-flex items-center gap-1.5 px-3 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  subView === 'editor'
                    ? 'bg-primary text-white shadow-2xs'
                    : 'border border-blue-200 bg-blue-50/70 text-primary hover:bg-blue-100/70'
                }`}
              >
                <FileEdit className="h-3.5 w-3.5" />
                <span className="max-w-[160px] truncate">{activeLecture.title}</span>
              </button>

              <button
                type="button"
                onClick={() => setSubView('presenter')}
                className={`min-h-[44px] sm:min-h-0 sm:h-8 inline-flex items-center gap-1.5 px-3 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  subView === 'presenter'
                    ? 'bg-primary text-white shadow-2xs'
                    : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Presentation className="h-3.5 w-3.5 text-primary" />
                <span>Trình chiếu</span>
              </button>
            </>
          )}
        </div>
      </div>

      {formNotice && (subView === 'create' || subView === 'editor') && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800 flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>{formNotice}</span>
          </span>
          <button
            type="button"
            onClick={() => setFormNotice(null)}
            className="text-emerald-700 hover:underline text-xs shrink-0 cursor-pointer"
          >
            Đóng
          </button>
        </div>
      )}

      {/* CHẾ ĐỘ 1: CHẾ ĐỘ THUYẾT GIẢNG TRÊN LỚP */}
      {subView === 'presenter' && activeLecture && (
        <LecturePresenterMode
          material={activeLecture}
          onExitPresenter={() => setSubView('editor')}
          onSwitchToEdit={() => {
            setEditorInitialMode('edit');
            setSubView('editor');
          }}
          onPrepareQuickQuestions={
            onPrepareQuickQuestionsFromLecture
              ? (sectionId) =>
                  onPrepareQuickQuestionsFromLecture(
                    activeLecture,
                    sectionId ? [sectionId] : undefined
                  )
              : undefined
          }
        />
      )}

      {/* CHẾ ĐỘ 2: TRÌNH BIÊN TẬP THUYẾT GIẢNG */}
      {subView === 'editor' && activeLecture && (
        <LectureEditor
          key={`${activeLecture.id}-${editorInitialMode}`}
          material={activeLecture}
          userId={user?.id}
          canExport={canExport}
          initialViewMode={editorInitialMode}
          onBackToList={() => {
            setSubView('library');
            void loadMyLecturesAndSources();
          }}
          onOpenPresenterMode={(latest) => {
            setActiveLecture(latest);
            setSubView('presenter');
          }}
          onOpenSourceLessonPlan={handleOpenSourcePlan}
          onPrepareQuickQuestions={
            onPrepareQuickQuestionsFromLecture
              ? (lec) => onPrepareQuickQuestionsFromLecture(lec)
              : undefined
          }
          onSaved={handleLectureSaved}
          onDelete={(id) => void handleDeleteLecture(id)}
        />
      )}

      {/* CHẾ ĐỘ 3: KHO BÀI THUYẾT GIẢNG CỦA TÔI */}
      {subView === 'library' && (
        <LectureLibraryView
          lectures={savedLectures}
          loading={lecturesLoading}
          error={lecturesError}
          canCreateLecture={canGenerateLecture}
          canExport={canExport}
          onRefresh={() => void loadMyLecturesAndSources()}
          onOpenLecture={(lec, mode) => {
            setActiveLecture(lec);
            if (mode === 'presenter') {
              setSubView('presenter');
            } else {
              setEditorInitialMode(mode);
              setSubView('editor');
            }
          }}
          onDuplicateLecture={handleDuplicateLecture}
          onChangeStatus={handleChangeStatus}
          onDeleteLecture={handleDeleteLecture}
          onOpenSourceLessonPlan={handleOpenSourcePlan}
          onGoCreateLecture={() => setSubView('create')}
        />
      )}

      {/* CHẾ ĐỘ 4: BIỂU MẪU CHUẨN BỊ BÀI THUYẾT GIẢNG MỚI */}
      {subView === 'create' && (
        <form onSubmit={(e) => void handleSubmitGenerate(e)} className="space-y-5">
          {/* BƯỚC 1: CHỌN NGUỒN NỘI DUNG (CÁCH A / CÁCH B) */}
          <section className="rounded-2xl border border-border bg-surface p-4 sm:p-5 shadow-xs space-y-4">
            <div className="border-b border-border pb-3">
              <h2 className="text-sm sm:text-base font-bold text-textPrimary">
                1. Chọn nguồn nội dung bài dạy
              </h2>
              <p className="text-xs text-textSecondary mt-0.5">
                Kế thừa trực tiếp từ giáo án Thầy/Cô đã lưu hoặc nhập mới thông tin bài học.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setSourceMode('saved_lesson_plan')}
                className={`min-h-[56px] rounded-2xl border p-3.5 text-left transition cursor-pointer flex items-start gap-3 ${
                  sourceMode === 'saved_lesson_plan'
                    ? 'border-primary bg-blue-50/70 shadow-2xs'
                    : 'border-border bg-white hover:bg-slate-50'
                }`}
              >
                <BookOpen
                  className={`h-5 w-5 shrink-0 mt-0.5 ${
                    sourceMode === 'saved_lesson_plan' ? 'text-primary' : 'text-textSecondary'
                  }`}
                />
                <div>
                  <span className="text-xs sm:text-sm font-bold text-textPrimary block">
                    Cách A – Từ giáo án đã lưu ({sourceLessonMaterials.length})
                  </span>
                  <span className="text-[11px] text-textSecondary">
                    Chọn Giáo án theo tiết hoặc 1 tiết trong Kế hoạch tuần của tôi
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSourceMode('manual');
                  setSelectedSourceId('');
                  setSelectedWeeklyPeriodId('');
                }}
                className={`min-h-[56px] rounded-2xl border p-3.5 text-left transition cursor-pointer flex items-start gap-3 ${
                  sourceMode === 'manual'
                    ? 'border-primary bg-blue-50/70 shadow-2xs'
                    : 'border-border bg-white hover:bg-slate-50'
                }`}
              >
                <FileEdit
                  className={`h-5 w-5 shrink-0 mt-0.5 ${
                    sourceMode === 'manual' ? 'text-primary' : 'text-textSecondary'
                  }`}
                />
                <div>
                  <span className="text-xs sm:text-sm font-bold text-textPrimary block">
                    Cách B – Nhập thủ công
                  </span>
                  <span className="text-[11px] text-textSecondary">
                    Nhập trực tiếp tên bài, mục tiêu và trọng tâm mà không cần có giáo án trước
                  </span>
                </div>
              </button>
            </div>

            {sourceMode === 'saved_lesson_plan' && (
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 sm:p-4 space-y-3.5">
                {sourceMaterialsLoading ? (
                  <div className="flex items-center gap-2 text-xs text-textSecondary">
                    <Loader2 className="h-4 w-4 animate-spin text-primary" />
                    <span>Đang tải danh sách giáo án cá nhân...</span>
                  </div>
                ) : sourceLessonMaterials.length === 0 ? (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <p className="text-textSecondary">
                      Kho giáo án của Thầy/Cô hiện chưa có tài liệu nào. Hãy chuyển sang <strong>Cách B – Nhập thủ công</strong> hoặc sang phân hệ Giáo án để tạo giáo án trước.
                    </p>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setSourceMode('manual')}
                        className="min-h-[40px] px-3 py-1.5 rounded-xl bg-primary text-white font-bold cursor-pointer"
                      >
                        Nhập thủ công
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigate('lesson_plans')}
                        className="min-h-[40px] px-3 py-1.5 rounded-xl border border-border bg-white text-textPrimary font-semibold cursor-pointer"
                      >
                        Mở Soạn giáo án
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="space-y-1.5">
                      <label htmlFor="lec-source-select" className="text-xs font-bold text-textPrimary">
                        Chọn giáo án từ Kho giáo án của tôi *
                      </label>
                      <select
                        id="lec-source-select"
                        value={selectedSourceId}
                        onChange={(e) => {
                          const nextId = e.target.value;
                          const found = sourceLessonMaterials.find((m) => m.id === nextId);
                          if (found) {
                            prefillFromSourceSelection(found, null);
                          } else {
                            setSelectedSourceId('');
                            setSelectedWeeklyPeriodId('');
                          }
                        }}
                        className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3.5 py-2 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none"
                      >
                        <option value="">-- Chọn Giáo án theo tiết hoặc Kế hoạch tuần --</option>
                        {sourceLessonMaterials.map((mat) => (
                          <option key={mat.id} value={mat.id}>
                            [{mat.materialType === 'lesson_plan_weekly' ? 'Kế hoạch tuần' : 'Giáo án tiết'}]{' '}
                            {mat.title} ({mat.metadata.subject} • Lớp {mat.metadata.grade})
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Nếu chọn Kế hoạch tuần -> hiển thị danh sách các tiết để chọn ĐÚNG 1 TIẾT */}
                    {selectedWeeklyPlan && (
                      <div className="space-y-2 pt-1">
                        <label className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
                          <Calendar className="h-3.5 w-3.5 text-indigo-700" />
                          <span>
                            Chọn tiết học trong tuần cần chuẩn bị thuyết giảng (không gộp cả tuần) *
                          </span>
                        </label>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          {selectedWeeklyPlan.content.weeklyPeriods.map((per) => {
                            const active = selectedWeeklyPeriodId === per.periodId;
                            return (
                              <button
                                key={per.periodId}
                                type="button"
                                onClick={() => prefillFromSourceSelection(selectedWeeklyPlan, per.periodId)}
                                className={`min-h-[48px] rounded-xl border p-3 text-left transition cursor-pointer ${
                                  active
                                    ? 'border-primary bg-blue-50 text-primary shadow-2xs'
                                    : 'border-border bg-white hover:bg-slate-50 text-textPrimary'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-extrabold">
                                    Tiết {per.periodNumber}: {per.lessonTitle}
                                  </span>
                                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700 shrink-0">
                                    {per.durationMinutes}p
                                  </span>
                                </div>
                                {per.teachingContent && (
                                  <p className="text-[11px] text-textSecondary line-clamp-1 mt-1">
                                    {per.teachingContent}
                                  </p>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </section>

          {/* BƯỚC 2: THÔNG TIN BÀI HỌC (TỰ ĐỘNG ĐIỀN KHI CHỌN GIÁO ÁN HOẶC NHẬP THỦ CÔNG) */}
          <section className="rounded-2xl border border-border bg-surface p-4 sm:p-5 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border pb-3">
              <div>
                <h2 className="text-sm sm:text-base font-bold text-textPrimary">
                  2. Thông tin bài học &amp; trọng tâm kiến thức
                </h2>
                <p className="text-xs text-textSecondary mt-0.5">
                  Rà soát hoặc nhập bổ sung mục tiêu, nội dung trọng tâm mà bài thuyết giảng cần làm rõ.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-semibold self-start sm:self-center">
                <Clock className="h-3.5 w-3.5" />
                <span>Thời lượng giảng: {effectiveDurationMinutes} phút</span>
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {/* Đối tượng / Cấp học */}
              <div className="space-y-1.5">
                <label htmlFor="lec-level" className="text-xs font-bold text-textPrimary">
                  Đối tượng cấp học *
                </label>
                <select
                  id="lec-level"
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
                {profile?.education_level && (
                  <p className="text-[11px] text-textSecondary">
                    Hồ sơ giáo viên: {getEducationLevelLabel(profile.education_level)}
                  </p>
                )}
              </div>

              {/* Khối lớp */}
              <div className="space-y-1.5">
                <label htmlFor="lec-grade" className="text-xs font-bold text-textPrimary">
                  Khối lớp *
                </label>
                <select
                  id="lec-grade"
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
                <label htmlFor="lec-subject" className="text-xs font-bold text-textPrimary">
                  Môn học *
                </label>
                <select
                  id="lec-subject"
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
                <label htmlFor="lec-title" className="text-xs font-bold text-textPrimary">
                  Tên bài học / Chủ đề thuyết giảng *
                </label>
                <input
                  id="lec-title"
                  type="text"
                  maxLength={LECTURE_LIMITS.MAX_TITLE_LENGTH}
                  value={lessonTitle}
                  onChange={(e) => setLessonTitle(e.target.value)}
                  placeholder="VD: Định lí Pythagore / Quang hợp ở thực vật / Vợ chồng A Phủ"
                  className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3.5 py-2 text-sm text-textPrimary focus:border-primary focus:outline-none"
                />
              </div>

              {/* Bộ sách giáo khoa */}
              <div className="space-y-1.5">
                <label htmlFor="lec-textbook" className="text-xs font-bold text-textPrimary">
                  Bộ sách giáo khoa
                </label>
                <select
                  id="lec-textbook"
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
                  <label htmlFor="lec-custom-tb" className="text-xs font-bold text-textPrimary">
                    Tên bộ sách / tài liệu giảng dạy
                  </label>
                  <input
                    id="lec-custom-tb"
                    type="text"
                    maxLength={LECTURE_LIMITS.MAX_TEXTBOOK_LENGTH}
                    value={customTextbook}
                    onChange={(e) => setCustomTextbook(e.target.value)}
                    placeholder="Nhập tên bộ sách hoặc chuyên đề..."
                    className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3.5 py-2 text-sm text-textPrimary focus:border-primary focus:outline-none"
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="lec-objectives" className="text-xs font-bold text-textPrimary">
                  Mục tiêu cần đạt của bài giảng
                </label>
                <textarea
                  id="lec-objectives"
                  rows={3}
                  maxLength={LECTURE_LIMITS.MAX_OBJECTIVES_LENGTH}
                  value={objectives}
                  onChange={(e) => setObjectives(e.target.value)}
                  placeholder="Kiến thức, kỹ năng hoặc yêu cầu cần đạt trọng tâm học sinh phải nắm được..."
                  className="w-full rounded-xl border border-border bg-white px-3.5 py-2.5 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="lec-focus" className="text-xs font-bold text-textPrimary">
                  Nội dung trọng tâm / Tiến trình chính
                </label>
                <textarea
                  id="lec-focus"
                  rows={3}
                  maxLength={LECTURE_LIMITS.MAX_FOCUS_CONTENT_LENGTH}
                  value={focusContent}
                  onChange={(e) => setFocusContent(e.target.value)}
                  placeholder="Các khái niệm, định lý, luận điểm hoặc hoạt động chính trong bài..."
                  className="w-full rounded-xl border border-border bg-white px-3.5 py-2.5 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none"
                />
              </div>
            </div>
          </section>

          {/* BƯỚC 3: THIẾT LẬP PHONG CÁCH & CẤU TRÚC THUYẾT GIẢNG */}
          <section className="rounded-2xl border border-border bg-surface p-4 sm:p-5 shadow-xs space-y-4">
            <div className="border-b border-border pb-3">
              <h2 className="text-sm sm:text-base font-bold text-textPrimary">
                3. Thiết lập bài thuyết giảng
              </h2>
              <p className="text-xs text-textSecondary mt-0.5">
                Tùy chỉnh thời lượng, phong cách truyền đạt, mức độ chi tiết và thành phần trình bày cho{' '}
                {getEducationLevelShortLabel(educationLevel)}.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Thời lượng */}
              <div className="space-y-2">
                <label className="text-xs font-bold text-textPrimary block">
                  Thời lượng bài thuyết giảng
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setDurationMode('from_lesson')}
                    className={`min-h-[44px] rounded-xl border px-3 py-2 text-xs font-bold transition cursor-pointer ${
                      durationMode === 'from_lesson'
                        ? 'border-primary bg-blue-50 text-primary'
                        : 'border-border bg-white text-textSecondary'
                    }`}
                  >
                    Theo thời lượng bài ({sourceLessonDuration} phút)
                  </button>
                  <button
                    type="button"
                    onClick={() => setDurationMode('custom')}
                    className={`min-h-[44px] rounded-xl border px-3 py-2 text-xs font-bold transition cursor-pointer ${
                      durationMode === 'custom'
                        ? 'border-primary bg-blue-50 text-primary'
                        : 'border-border bg-white text-textSecondary'
                    }`}
                  >
                    Thời lượng tùy chỉnh
                  </button>
                </div>

                {durationMode === 'custom' && (
                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="number"
                      min={LECTURE_LIMITS.MIN_DURATION_MINUTES}
                      max={LECTURE_LIMITS.MAX_DURATION_MINUTES}
                      value={customDurationMinutes}
                      onChange={(e) =>
                        setCustomDurationMinutes(
                          Math.max(
                            LECTURE_LIMITS.MIN_DURATION_MINUTES,
                            Math.min(
                              LECTURE_LIMITS.MAX_DURATION_MINUTES,
                              Number(e.target.value) || 45
                            )
                          )
                        )
                      }
                      className="w-28 min-h-[44px] rounded-xl border border-border bg-white px-3 py-2 text-sm font-bold text-textPrimary"
                    />
                    <span className="text-xs text-textSecondary">
                      phút ({LECTURE_LIMITS.MIN_DURATION_MINUTES}–{LECTURE_LIMITS.MAX_DURATION_MINUTES} phút)
                    </span>
                  </div>
                )}
              </div>

              {/* Phong cách giảng */}
              <div className="space-y-2">
                <label htmlFor="lec-style" className="text-xs font-bold text-textPrimary block">
                  Phong cách thuyết giảng
                </label>
                <select
                  id="lec-style"
                  value={teachingStyle}
                  onChange={(e) => setTeachingStyle(e.target.value as LectureTeachingStyle)}
                  className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3.5 py-2 text-sm text-textPrimary focus:border-primary focus:outline-none"
                >
                  {LECTURE_TEACHING_STYLE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label} — {opt.hint}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Mức độ chi tiết */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-textPrimary block">Mức độ chi tiết</label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {LECTURE_DETAIL_LEVEL_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setDetailLevel(opt.value)}
                    className={`min-h-[48px] rounded-xl border px-3.5 py-2.5 text-left transition cursor-pointer ${
                      detailLevel === opt.value
                        ? 'border-primary bg-blue-50 text-primary'
                        : 'border-border bg-white text-textPrimary hover:bg-slate-50'
                    }`}
                  >
                    <span className="text-xs font-extrabold block">{opt.label}</span>
                    <span className="text-[11px] text-textSecondary">{opt.hint}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Cách trình bày (gọn gàng đúng 4 tùy chọn) */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-textPrimary block">
                Thành phần đưa vào bài thuyết giảng
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {(
                  [
                    { key: 'includeExamples', label: 'Có ví dụ minh họa' },
                    { key: 'includeRealWorldSituations', label: 'Có tình huống thực tế' },
                    { key: 'includeInteractiveActivities', label: 'Có hoạt động tương tác' },
                    { key: 'includeTransitionScripts', label: 'Có lời dẫn giữa các phần' },
                  ] as Array<{ key: keyof LecturePresentationOptions; label: string }>
                ).map((item) => {
                  const checked = presentationOptions[item.key];
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => toggleOption(item.key)}
                      className={`min-h-[44px] rounded-xl border px-3 py-2 text-xs font-bold flex items-center gap-2 transition cursor-pointer ${
                        checked
                          ? 'border-primary bg-blue-50/80 text-primary'
                          : 'border-border bg-white text-textSecondary'
                      }`}
                    >
                      <span
                        className={`flex h-4 w-4 items-center justify-center rounded border shrink-0 ${
                          checked
                            ? 'bg-primary border-primary text-white'
                            : 'border-slate-300 bg-white'
                        }`}
                      >
                        {checked && <Check className="h-3 w-3" />}
                      </span>
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Yêu cầu bổ sung */}
            <div className="space-y-1.5">
              <label htmlFor="lec-notes" className="text-xs font-bold text-textPrimary">
                Yêu cầu bổ sung cho AI (tùy chọn)
              </label>
              <textarea
                id="lec-notes"
                rows={2}
                maxLength={LECTURE_LIMITS.MAX_ADDITIONAL_NOTES_LENGTH}
                value={additionalNotes}
                onChange={(e) => setAdditionalNotes(e.target.value)}
                placeholder="VD: Nhấn mạnh cách phân biệt cạnh huyền và cạnh góc vuông; phù hợp lớp có nhiều học sinh trung bình..."
                className="w-full rounded-xl border border-border bg-white px-3.5 py-2 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none"
              />
            </div>
          </section>

          {/* BƯỚC 4: PHÂN QUYỀN GÓI PLUS & NÚT YÊU CẦU AI XÂY DỰNG NỘI DUNG */}
          <section className="rounded-2xl border border-border bg-surface p-4 sm:p-5 shadow-xs space-y-4">
            <h2 className="text-sm sm:text-base font-bold text-textPrimary border-b border-border pb-2.5">
              4. Khởi tạo nội dung thuyết giảng bằng AI
            </h2>

            {planLoading ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex items-center gap-2 text-xs text-textSecondary">
                <Loader2 className="h-4 w-4 animate-spin text-primary" />
                <span>Đang kiểm tra quyền sử dụng gói PLUS...</span>
              </div>
            ) : planError ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-900">
                <span>Không thể xác minh trạng thái gói dịch vụ: {planError}</span>
                <button
                  type="button"
                  onClick={() => void refreshEntitlements()}
                  className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-700 text-white font-bold cursor-pointer self-start sm:self-center"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Thử lại</span>
                </button>
              </div>
            ) : !canGenerateLecture ? (
              <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white border border-indigo-200 text-indigo-700 shrink-0">
                    <Lock className="h-5 w-5" />
                  </span>
                  <div className="space-y-1">
                    <p className="text-sm font-bold text-textPrimary">
                      {isExpired
                        ? 'Gói PLUS của Thầy/Cô đã hết hạn'
                        : 'Trợ lý thuyết giảng AI là tính năng chuyên sâu thuộc gói PLUS'}
                    </p>
                    <p className="text-xs text-textSecondary leading-relaxed">
                      {planCode === 'basic'
                        ? 'Tài khoản gói BASIC của Thầy/Cô vẫn tiếp tục sử dụng đầy đủ Giáo án theo tiết, Kế hoạch tuần và Xuất Word/PDF. Nâng cấp lên gói PLUS để mở khóa Trợ lý thuyết giảng AI.'
                        : isExpired
                        ? 'Các bài thuyết giảng đã tạo trước đây vẫn được bảo toàn nguyên vẹn trong mục "Bài thuyết giảng của tôi". Gia hạn gói PLUS để tạo bài thuyết giảng AI mới.'
                        : 'Giúp giáo viên chuẩn bị lời dẫn giảng giải, ví dụ minh họa, gợi ý tương tác và chế độ thuyết giảng trực tiếp từ giáo án cá nhân. Xem bảng giá để tìm hiểu gói PLUS.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('pricing')}
                  className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-bold shrink-0 cursor-pointer"
                >
                  <span>Xem bảng giá PLUS</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {formError && (
                  <div
                    role="alert"
                    className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 flex items-start gap-2"
                  >
                    <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>{formError}</span>
                  </div>
                )}

                <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs text-textSecondary flex items-start gap-2">
                  <Info className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                  <span>
                    Nội dung do AI tạo là gợi ý hỗ trợ chuẩn bị giảng dạy. Thầy/Cô toàn quyền chỉnh sửa từng phần, ví dụ và lời giảng trước khi sử dụng trên lớp.
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                  <p className="text-xs text-textSecondary">
                    Bài thuyết giảng sẽ được lưu tự động vào <strong>Bài thuyết giảng của tôi</strong>.
                  </p>
                  <button
                    type="submit"
                    disabled={isGenerating || isQuotaExhausted}
                    className="min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-primary hover:bg-primary-hover disabled:opacity-50 text-white text-xs sm:text-sm font-extrabold shadow-xs cursor-pointer"
                  >
                    {isGenerating ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Đang xây dựng nội dung thuyết giảng...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-4 w-4" />
                        <span>Yêu cầu AI xây dựng nội dung thuyết giảng</span>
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
