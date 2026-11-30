import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Database,
  FileText,
  HelpCircle,
  Layers,
  Lock,
  Plus,
  Presentation,
  RefreshCw,
  Shuffle,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useEntitlements } from '../../hooks/useEntitlements';
import type { GeneratedExam, NavTab, QuestionBankItem, QuestionType } from '../../types';
import { TEXTBOOK_SERIES_OPTIONS, type TeacherLessonPlanMaterial } from '../../types/lessonPlan';
import type { TeacherWeeklyLessonPlanMaterial } from '../../types/weeklyLessonPlan';
import type { TeacherLectureMaterial } from '../../types/lectureContent';
import type { TeacherQuickQuestionsMaterial } from '../../types/quickQuestions';
import { createStableId } from '../../types/weeklyLessonPlan';
import { DocumentExportToolbar } from '../ui/DocumentExportToolbar';
import {
  ASSESSMENT_DISCLAIMER_TEXT,
  ASSESSMENT_MAX_QUESTIONS,
  ASSESSMENT_METHOD_META,
  ASSESSMENT_TYPE_META,
  type AssessmentGenerationConfig,
  type AssessmentGenerationMethod,
  type AssessmentMatrixMode,
  type AssessmentSourceMode,
  type AssessmentTopicMatrixRow,
  type AssessmentType,
} from '../../types/assessment';
import {
  allocateCountsByPercentage,
  computeActualExamMatrix,
  formatScoreClean,
  selectBankQuestionsForMatrix,
} from '../../utils/assessmentMatrix';
import { validateAssessmentConfig, validateExamQuestionsAndScores } from '../../utils/assessmentValidator';
import {
  convertQuickQuestionsToExamSnapshots,
  createShuffledExamVariant,
  extractAssessmentSourcePrefill,
  generateSmartAssessment,
  loadEligibleBankPool,
  regenerateSingleAssessmentQuestion,
} from '../../services/smartAssessmentService';
import { listAllMyLessonMaterials } from '../../services/weeklyLessonPlanService';
import { listMyLectures } from '../../services/lectureService';
import { listMyQuickQuestionSets } from '../../services/quickQuestionsService';
import { createClientRequestId } from '../../services/lessonPlanService';
import { saveExamToStorage } from '../../services/examStorageService';
import { exportAssessmentToDocx, exportAssessmentToPdf } from '../../utils/assessmentExportService';

export interface IncomingAssessmentSourceSelection {
  nonce: string;
  mode: AssessmentSourceMode;
  lessonPlan?: TeacherLessonPlanMaterial;
  weeklyPlan?: TeacherWeeklyLessonPlanMaterial;
  periodIds?: string[];
  lecture?: TeacherLectureMaterial;
  sectionIds?: string[];
  quickQuestions?: TeacherQuickQuestionsMaterial;
  selectedQuestionIds?: string[];
}

interface SmartAssessmentViewProps {
  onNavigate?: (tab: NavTab) => void;
  incomingSource?: IncomingAssessmentSourceSelection | null;
  onConsumeIncomingSource?: () => void;
  onOpenExamInEditor: (exam: GeneratedExam) => void;
}

export const SmartAssessmentView: React.FC<SmartAssessmentViewProps> = ({
  onNavigate,
  incomingSource,
  onConsumeIncomingSource,
  onOpenExamInEditor,
}) => {
  const { user, profile } = useAuth();
  const {
    hasFeature,
    aiDailyRemaining,
    aiDailyLimit,
    aiMonthlyRemaining,
    aiMonthlyLimit,
    refresh: refreshEntitlements,
  } = useEntitlements();

  const canUseAiAssessment = hasFeature('assessment.generate');

  // Nguồn học liệu V2 đã lưu
  const [periodPlans, setPeriodPlans] = useState<TeacherLessonPlanMaterial[]>([]);
  const [weeklyPlans, setWeeklyPlans] = useState<TeacherWeeklyLessonPlanMaterial[]>([]);
  const [lectures, setLectures] = useState<TeacherLectureMaterial[]>([]);
  const [quickQuestionSets, setQuickQuestionSets] = useState<TeacherQuickQuestionsMaterial[]>([]);

  const [sourceMode, setSourceMode] = useState<AssessmentSourceMode>('manual_input');
  const [selectedPeriodId, setSelectedPeriodId] = useState('');
  const [selectedWeeklyId, setSelectedWeeklyId] = useState('');
  const [selectedWeeklyPeriodIds, setSelectedWeeklyPeriodIds] = useState<string[]>([]);
  const [selectedLectureId, setSelectedLectureId] = useState('');
  const [selectedLectureSectionIds, setSelectedLectureSectionIds] = useState<string[]>([]);
  const [selectedQuickSetId, setSelectedQuickSetId] = useState('');
  const [selectedQuickQuestionIds, setSelectedQuickQuestionIds] = useState<string[]>([]);

  const [config, setConfig] = useState<AssessmentGenerationConfig>({
    title: 'Bài kiểm tra kiến thức',
    schoolName: profile?.school_name || '',
    educationLevel: profile?.education_level || 'lower_secondary',
    grade:
      profile?.education_level === 'primary'
        ? 'Lớp 1'
        : profile?.education_level === 'upper_secondary'
          ? 'Lớp 10'
          : 'Lớp 6',
    subject: profile?.subject || 'Toán học',
    textbookSeries: TEXTBOOK_SERIES_OPTIONS[0],
    topic: '',
    lessonTitle: '',
    assessmentScope: '',
    requiredOutcomes: '',
    additionalNotes: '',
    assessmentType: 'min_15',
    generationMethod: 'hybrid',
    durationMinutes: 15,
    totalQuestions: 10,
    totalScore: 10,
    allowedQuestionTypes: ['mcq', 'essay'],
    matrixMode: 'by_count',
    cognitiveCounts: { recognition: 4, understanding: 4, application: 2 },
    cognitivePercentages: { recognition: 40, understanding: 40, application: 20 },
    topicRows: [],
    includePersonalBank: true,
    includeSharedBank: true,
    sourceReference: { sourceMode: 'manual_input' },
  });

  const [totalQuestionsDraft, setTotalQuestionsDraft] = useState<string | null>(null);
  const [durationDraft, setDurationDraft] = useState<string | null>(null);
  const [totalScoreDraft, setTotalScoreDraft] = useState<string | null>(null);

  const [bankPool, setBankPool] = useState<QuestionBankItem[]>([]);
  const [bankLoading, setBankLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [noticeBanner, setNoticeBanner] = useState<string | null>(null);
  const [previewExam, setPreviewExam] = useState<GeneratedExam | null>(null);
  const [regenLoadingId, setRegenLoadingId] = useState<string | null>(null);
  const [regenCandidate, setRegenCandidate] = useState<{
    targetId: string;
    replacement: GeneratedExam['questions'][number];
  } | null>(null);

  // Tải danh sách nguồn V2
  useEffect(() => {
    let mounted = true;
    Promise.all([
      listAllMyLessonMaterials(),
      listMyLectures(),
      listMyQuickQuestionSets(),
    ]).then(([matRes, lecRes, qqRes]) => {
      if (!mounted) return;
      if (matRes.ok) {
        setPeriodPlans(
          matRes.data.filter((m): m is TeacherLessonPlanMaterial => m.materialType === 'lesson_plan_period')
        );
        setWeeklyPlans(
          matRes.data.filter(
            (m): m is TeacherWeeklyLessonPlanMaterial => m.materialType === 'lesson_plan_weekly'
          )
        );
      }
      if (lecRes.ok) setLectures(lecRes.data);
      if (qqRes.ok) setQuickQuestionSets(qqRes.data);
    });
    return () => {
      mounted = false;
    };
  }, []);

  // Tải ngân hàng câu hỏi phù hợp môn/lớp (không gọi AI)
  const refreshBankPool = useCallback(async () => {
    setBankLoading(true);
    const items = await loadEligibleBankPool(
      {
        subject: config.subject,
        grade: config.grade,
        includePersonalBank: config.includePersonalBank,
        includeSharedBank: config.includeSharedBank,
      },
      user
    );
    setBankPool(items);
    setBankLoading(false);
  }, [config.subject, config.grade, config.includePersonalBank, config.includeSharedBank, user]);

  useEffect(() => {
    void refreshBankPool();
  }, [refreshBankPool]);

  // Nhận nguồn điều hướng liên phân hệ (KHÔNG tự gọi AI)
  useEffect(() => {
    if (!incomingSource) return;
    setSourceMode(incomingSource.mode);
    if (incomingSource.mode === 'from_lesson_plan' && incomingSource.lessonPlan) {
      setSelectedPeriodId(incomingSource.lessonPlan.id);
      const pre = extractAssessmentSourcePrefill({
        mode: 'from_lesson_plan',
        lessonPlan: incomingSource.lessonPlan,
      });
      setConfig((prev) => ({ ...prev, ...pre, title: `Kiểm tra - ${pre.lessonTitle || prev.title}` }));
    } else if (incomingSource.mode === 'from_weekly_plan' && incomingSource.weeklyPlan) {
      setSelectedWeeklyId(incomingSource.weeklyPlan.id);
      const pIds = incomingSource.periodIds || [];
      setSelectedWeeklyPeriodIds(pIds);
      const pre = extractAssessmentSourcePrefill({
        mode: 'from_weekly_plan',
        weeklyPlan: incomingSource.weeklyPlan,
        periodIds: pIds,
      });
      setConfig((prev) => ({ ...prev, ...pre, title: `Kiểm tra - ${pre.lessonTitle || prev.title}` }));
    } else if (incomingSource.mode === 'from_lecture' && incomingSource.lecture) {
      setSelectedLectureId(incomingSource.lecture.id);
      const sIds = incomingSource.sectionIds || [];
      setSelectedLectureSectionIds(sIds);
      const pre = extractAssessmentSourcePrefill({
        mode: 'from_lecture',
        lecture: incomingSource.lecture,
        sectionIds: sIds,
      });
      setConfig((prev) => ({ ...prev, ...pre, title: `Kiểm tra - ${pre.lessonTitle || prev.title}` }));
    } else if (incomingSource.mode === 'from_quick_questions' && incomingSource.quickQuestions) {
      setSelectedQuickSetId(incomingSource.quickQuestions.id);
      const qIds =
        incomingSource.selectedQuestionIds ||
        incomingSource.quickQuestions.structured_content.questions.map((q) => q.id);
      setSelectedQuickQuestionIds(qIds);
      const pre = extractAssessmentSourcePrefill({
        mode: 'from_quick_questions',
        quickQuestions: incomingSource.quickQuestions,
        selectedQuestionIds: qIds,
      });
      setConfig((prev) => ({ ...prev, ...pre, title: `Kiểm tra - ${pre.lessonTitle || prev.title}` }));
    }
    onConsumeIncomingSource?.();
  }, [incomingSource, onConsumeIncomingSource]);

  const liveBankMatch = useMemo(
    () => selectBankQuestionsForMatrix(config, bankPool),
    [config, bankPool]
  );

  const selectedWeeklyPlan = useMemo(
    () => weeklyPlans.find((w) => w.id === selectedWeeklyId) || null,
    [weeklyPlans, selectedWeeklyId]
  );
  const selectedLecture = useMemo(
    () => lectures.find((l) => l.id === selectedLectureId) || null,
    [lectures, selectedLectureId]
  );
  const selectedQuickSet = useMemo(
    () => quickQuestionSets.find((q) => q.id === selectedQuickSetId) || null,
    [quickQuestionSets, selectedQuickSetId]
  );

  const handleAssessmentTypeChange = (nextType: AssessmentType) => {
    const meta = ASSESSMENT_TYPE_META[nextType];
    const counts = allocateCountsByPercentage(meta.defaultQuestions, config.cognitivePercentages);
    setConfig((prev) => ({
      ...prev,
      assessmentType: nextType,
      durationMinutes: meta.defaultDuration,
      totalQuestions: meta.defaultQuestions,
      cognitiveCounts: counts,
    }));
  };

  const handleTotalQuestionsChange = (nextTotal: number) => {
    const clamped = Math.max(1, Math.min(ASSESSMENT_MAX_QUESTIONS, Math.round(nextTotal || 1)));
    setConfig((prev) => ({
      ...prev,
      totalQuestions: clamped,
      cognitiveCounts: allocateCountsByPercentage(clamped, prev.cognitivePercentages),
    }));
  };

  const handleAddTopicRow = () => {
    const newRow: AssessmentTopicMatrixRow = {
      id: createStableId('topic'),
      topic: config.lessonTitle || config.topic || 'Chủ đề mới',
      questionType: config.allowedQuestionTypes[0] || 'mcq',
      recognitionCount: 2,
      understandingCount: 2,
      applicationCount: 1,
    };
    setConfig((prev) => ({ ...prev, topicRows: [...prev.topicRows, newRow] }));
  };

  const handleImportSelectedQuickQuestions = () => {
    if (!selectedQuickSet) return;
    const chosen = selectedQuickSet.structured_content.questions.filter((q) =>
      selectedQuickQuestionIds.includes(q.id)
    );
    const converted = convertQuickQuestionsToExamSnapshots(
      chosen,
      selectedQuickSet.structured_content.lessonTitle,
      formatScoreClean(config.totalScore / Math.max(1, chosen.length))
    );
    if (converted.length === 0) {
      setErrorBanner('Các câu được chọn đều là hỏi đáp miệng thuần túy hoặc chưa chọn câu nào.');
      return;
    }
    const now = new Date().toISOString();
    const exam: GeneratedExam = {
      id: createClientRequestId(),
      teacherId: user?.id,
      title: config.title || `Đề kiểm tra - ${selectedQuickSet.title}`,
      subject: config.subject,
      grade: config.grade,
      durationMinutes: config.durationMinutes,
      questionFormat: 'hybrid',
      totalQuestions: converted.length,
      totalScore: formatScoreClean(converted.reduce((s, q) => s + q.points, 0)),
      questions: converted,
      matrix: computeActualExamMatrix(converted),
      status: 'draft',
      createdAt: now,
      updatedAt: now,
    };
    setPreviewExam(exam);
    setNoticeBanner(`Đã đưa ${converted.length} câu hỏi phù hợp từ bộ câu hỏi nhanh vào bản xem trước đề.`);
  };

  const handleGenerate = async () => {
    setErrorBanner(null);
    setNoticeBanner(null);

    if (
      (config.generationMethod === 'ai_only' ||
        (config.generationMethod === 'hybrid' && liveBankMatch.totalMissing > 0)) &&
      !canUseAiAssessment
    ) {
      setErrorBanner(
        'Tính năng tạo đề bằng AI / Hybrid bổ sung thuộc gói PLUS còn hiệu lực. Thầy/Cô có thể chuyển sang phương thức "Chỉ từ ngân hàng" hoặc nâng cấp gói PLUS.'
      );
      return;
    }

    const check = validateAssessmentConfig(config);
    if (!check.valid) {
      setErrorBanner(check.errors[0]);
      return;
    }

    setGenerating(true);
    const res = await generateSmartAssessment({
      config,
      bankPool,
      user,
      requestId: createClientRequestId(),
    });
    setGenerating(false);

    if (!res.ok) {
      setErrorBanner(res.message);
      if (res.partialBankQuestions && res.partialBankQuestions.length > 0) {
        const now = new Date().toISOString();
        setPreviewExam({
          id: createClientRequestId(),
          teacherId: user?.id,
          title: config.title,
          subject: config.subject,
          grade: config.grade,
          durationMinutes: config.durationMinutes,
          questionFormat: 'hybrid',
          totalQuestions: res.partialBankQuestions.length,
          totalScore: formatScoreClean(
            res.partialBankQuestions.reduce((s, q) => s + q.points, 0)
          ),
          questions: res.partialBankQuestions,
          matrix: computeActualExamMatrix(res.partialBankQuestions),
          status: 'draft',
          createdAt: now,
          updatedAt: now,
        });
      }
      return;
    }

    setPreviewExam(res.data);
    await saveExamToStorage(res.data, user);
    setNoticeBanner(
      res.aiCalled
        ? `Đã tạo đề thành công (${res.bankSummary?.totalMatched || 0} câu từ ngân hàng + ${res.data.questions.length - (res.bankSummary?.totalMatched || 0)} câu AI bổ sung). Đã lưu bản nháp.`
        : `Ngân hàng đã đáp ứng đủ 100% (${res.data.questions.length} câu). Không tốn lượt AI!`
    );
    if (res.aiCalled) {
      void refreshEntitlements();
    }
  };

  const handleRequestRegenerateOne = async (q: GeneratedExam['questions'][number]) => {
    if (!previewExam || !canUseAiAssessment) return;
    setRegenLoadingId(q.id);
    setErrorBanner(null);
    const res = await regenerateSingleAssessmentQuestion({
      examId: previewExam.id,
      question: q,
      subject: previewExam.subject,
      grade: previewExam.grade,
      educationLevel: config.educationLevel,
      assessmentScope: config.assessmentScope || previewExam.title,
    });
    setRegenLoadingId(null);
    if (!res.ok) {
      setErrorBanner(res.message);
      return;
    }
    setRegenCandidate({ targetId: q.id, replacement: res.data });
    void refreshEntitlements();
  };

  const handleAcceptRegeneratedQuestion = async () => {
    if (!previewExam || !regenCandidate) return;
    const nextQs = previewExam.questions.map((q) =>
      q.id === regenCandidate.targetId ? regenCandidate.replacement : q
    );
    const updated: GeneratedExam = {
      ...previewExam,
      questions: nextQs,
      matrix: computeActualExamMatrix(nextQs),
      updatedAt: new Date().toISOString(),
    };
    setPreviewExam(updated);
    setRegenCandidate(null);
    await saveExamToStorage(updated, user);
  };

  const handleCreateShuffledCode = async () => {
    if (!previewExam) return;
    const code = String(101 + Math.floor(Math.random() * 899));
    const variant = createShuffledExamVariant(previewExam, code);
    setPreviewExam(variant);
    await saveExamToStorage(variant, user);
    setNoticeBanner(`Đã xáo trộn tạo Mã đề ${code} với đáp án ánh xạ chính xác.`);
  };

  const scoreValidation = useMemo(
    () =>
      previewExam
        ? validateExamQuestionsAndScores(previewExam.questions, config.totalScore)
        : null,
    [previewExam, config.totalScore]
  );

  return (
    <div className="space-y-3">
      {/* Banner PLUS & Quota (Compact UI) */}
      <div className="bg-white border border-slate-200/90 rounded-[10px] px-3.5 py-2.5 shadow-2xs flex flex-wrap items-center justify-between gap-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-[17px] sm:text-[18px] font-bold text-textPrimary tracking-tight">
              Tạo bài kiểm tra Hybrid
            </h2>
            <span className="px-2 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-primary text-[10px] font-bold">
              PLUS
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5 truncate">
            Ưu tiên câu hỏi đã duyệt từ ngân hàng EduFlow, chỉ gọi AI bổ sung phần còn thiếu theo ma trận.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {canUseAiAssessment ? (
            <span className="px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-slate-700 font-medium">
              AI: <strong className="text-primary">{aiDailyRemaining}/{aiDailyLimit}</strong> ngày •{' '}
              <strong className="text-primary">{aiMonthlyRemaining}/{aiMonthlyLimit}</strong> tháng
            </span>
          ) : (
            <button
              type="button"
              onClick={() => onNavigate?.('pricing')}
              className="min-h-[44px] sm:min-h-0 sm:h-8 px-3 rounded-lg bg-primary hover:bg-primary-hover text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Nâng cấp PLUS</span>
            </button>
          )}
        </div>
      </div>

      {/* 1. Nguồn kiến thức */}
      <section className="bg-white border border-slate-200/90 rounded-[10px] p-3.5 sm:p-4 shadow-2xs space-y-3">
        <h3 className="text-sm font-bold text-textPrimary">1. Nguồn kiến thức & phạm vi đề</h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
          {(
            [
              { mode: 'manual_input' as const, label: 'Nhập trực tiếp', icon: FileText },
              { mode: 'from_lesson_plan' as const, label: 'Giáo án tiết', icon: BookOpen },
              { mode: 'from_weekly_plan' as const, label: 'Kế hoạch tuần', icon: CalendarDays },
              { mode: 'from_lecture' as const, label: 'Bài thuyết giảng', icon: Presentation },
              { mode: 'from_quick_questions' as const, label: 'Hỏi đáp nhanh', icon: HelpCircle },
            ] as const
          ).map(({ mode, label, icon: Icon }) => {
            const active = sourceMode === mode;
            return (
              <button
                key={mode}
                type="button"
                onClick={() => setSourceMode(mode)}
                className={`min-h-[44px] sm:min-h-0 sm:h-9 px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  active
                    ? 'border-primary bg-blue-50/70 text-primary'
                    : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{label}</span>
              </button>
            );
          })}
        </div>

        {sourceMode === 'from_lesson_plan' && (
          <select
            value={selectedPeriodId}
            onChange={(e) => {
              const id = e.target.value;
              setSelectedPeriodId(id);
              const found = periodPlans.find((p) => p.id === id);
              if (found) {
                const pre = extractAssessmentSourcePrefill({ mode: 'from_lesson_plan', lessonPlan: found });
                setConfig((prev) => ({ ...prev, ...pre }));
              }
            }}
            className="w-full ef-select"
          >
            <option value="">-- Chọn giáo án theo tiết ({periodPlans.length}) --</option>
            {periodPlans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title} ({p.metadata.subject} • {p.metadata.grade})
              </option>
            ))}
          </select>
        )}

        {sourceMode === 'from_weekly_plan' && (
          <div className="space-y-2">
            <select
              value={selectedWeeklyId}
              onChange={(e) => {
                const id = e.target.value;
                setSelectedWeeklyId(id);
                const found = weeklyPlans.find((w) => w.id === id);
                if (found) {
                  const first = found.content?.weeklyPeriods?.[0]?.periodId;
                  const pIds = first ? [first] : [];
                  setSelectedWeeklyPeriodIds(pIds);
                  const pre = extractAssessmentSourcePrefill({
                    mode: 'from_weekly_plan',
                    weeklyPlan: found,
                    periodIds: pIds,
                  });
                  setConfig((prev) => ({ ...prev, ...pre }));
                }
              }}
              className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
            >
              <option value="">-- Chọn kế hoạch tuần ({weeklyPlans.length}) --</option>
              {weeklyPlans.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.title} ({w.metadata.subject} • {w.metadata.grade})
                </option>
              ))}
            </select>
            {selectedWeeklyPlan && (
              <div className="flex flex-wrap gap-2">
                {(selectedWeeklyPlan.content?.weeklyPeriods || []).map((p) => {
                  const checked = selectedWeeklyPeriodIds.includes(p.periodId);
                  return (
                    <label
                      key={p.periodId}
                      className="min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          const next = checked
                            ? selectedWeeklyPeriodIds.filter((id) => id !== p.periodId)
                            : [...selectedWeeklyPeriodIds, p.periodId];
                          setSelectedWeeklyPeriodIds(next);
                          const pre = extractAssessmentSourcePrefill({
                            mode: 'from_weekly_plan',
                            weeklyPlan: selectedWeeklyPlan,
                            periodIds: next,
                          });
                          setConfig((prev) => ({ ...prev, ...pre }));
                        }}
                      />
                      <span>
                        Tiết {p.periodNumber}: {p.lessonTitle}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {sourceMode === 'from_lecture' && (
          <div className="space-y-2">
            <select
              value={selectedLectureId}
              onChange={(e) => {
                const id = e.target.value;
                setSelectedLectureId(id);
                const found = lectures.find((l) => l.id === id);
                if (found) {
                  const sIds = (found.content?.sections || []).map((s) => s.sectionId);
                  setSelectedLectureSectionIds(sIds);
                  const pre = extractAssessmentSourcePrefill({
                    mode: 'from_lecture',
                    lecture: found,
                    sectionIds: sIds,
                  });
                  setConfig((prev) => ({ ...prev, ...pre }));
                }
              }}
              className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
            >
              <option value="">-- Chọn bài thuyết giảng ({lectures.length}) --</option>
              {lectures.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.title} ({l.metadata.subject} • {l.metadata.grade})
                </option>
              ))}
            </select>
            {selectedLecture && (
              <div className="flex flex-wrap gap-2">
                {(selectedLecture.content?.sections || []).map((s) => {
                  const checked = selectedLectureSectionIds.includes(s.sectionId);
                  return (
                    <label
                      key={s.sectionId}
                      className="min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          const next = checked
                            ? selectedLectureSectionIds.filter((id) => id !== s.sectionId)
                            : [...selectedLectureSectionIds, s.sectionId];
                          setSelectedLectureSectionIds(next);
                          const pre = extractAssessmentSourcePrefill({
                            mode: 'from_lecture',
                            lecture: selectedLecture,
                            sectionIds: next,
                          });
                          setConfig((prev) => ({ ...prev, ...pre }));
                        }}
                      />
                      <span>{s.title}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {sourceMode === 'from_quick_questions' && (
          <div className="space-y-3">
            <select
              value={selectedQuickSetId}
              onChange={(e) => {
                const id = e.target.value;
                setSelectedQuickSetId(id);
                const found = quickQuestionSets.find((q) => q.id === id);
                if (found) {
                  const qIds = found.structured_content.questions.map((q) => q.id);
                  setSelectedQuickQuestionIds(qIds);
                  const pre = extractAssessmentSourcePrefill({
                    mode: 'from_quick_questions',
                    quickQuestions: found,
                    selectedQuestionIds: qIds,
                  });
                  setConfig((prev) => ({ ...prev, ...pre }));
                }
              }}
              className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
            >
              <option value="">-- Chọn bộ câu hỏi nhanh ({quickQuestionSets.length}) --</option>
              {quickQuestionSets.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.title} ({q.structured_content.questions.length} câu)
                </option>
              ))}
            </select>
            {selectedQuickSet && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-700">
                    Chọn câu phù hợp để đưa vào đề (câu hỏi miệng thuần túy sẽ được bỏ qua):
                  </span>
                  <button
                    type="button"
                    onClick={handleImportSelectedQuickQuestions}
                    className="min-h-[40px] px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-bold"
                  >
                    Đưa câu đã chọn vào xem trước đề
                  </button>
                </div>
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {selectedQuickSet.structured_content.questions.map((q, idx) => (
                    <label
                      key={q.id}
                      className="flex items-start gap-2 text-xs text-slate-700 p-2 rounded-lg bg-white border border-slate-200 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        disabled={q.type === 'oral'}
                        checked={selectedQuickQuestionIds.includes(q.id) && q.type !== 'oral'}
                        onChange={() =>
                          setSelectedQuickQuestionIds((prev) =>
                            prev.includes(q.id) ? prev.filter((x) => x !== q.id) : [...prev, q.id]
                          )
                        }
                      />
                      <span>
                        <strong>Câu {idx + 1} [{q.type}]:</strong> {q.prompt}
                        {q.type === 'oral' && ' (Hỏi miệng – không tự đưa vào đề viết)'}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Tên bài kiểm tra *</label>
            <input
              type="text"
              value={config.title}
              onChange={(e) => setConfig((p) => ({ ...p, title: e.target.value }))}
              className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 text-sm font-semibold"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Loại bài kiểm tra</label>
            <select
              value={config.assessmentType}
              onChange={(e) => handleAssessmentTypeChange(e.target.value as AssessmentType)}
              className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
            >
              {Object.values(ASSESSMENT_TYPE_META).map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Môn học *</label>
            <input
              type="text"
              value={config.subject}
              onChange={(e) => setConfig((p) => ({ ...p, subject: e.target.value }))}
              className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Khối lớp *</label>
            <input
              type="text"
              value={config.grade}
              onChange={(e) => setConfig((p) => ({ ...p, grade: e.target.value }))}
              className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 text-sm"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Tên bài / Chủ đề trọng tâm
            </label>
            <input
              type="text"
              value={config.lessonTitle}
              onChange={(e) => setConfig((p) => ({ ...p, lessonTitle: e.target.value, topic: e.target.value }))}
              placeholder="Ví dụ: Chương II - Hàm số bậc nhất"
              className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Phạm vi kiến thức & yêu cầu cần đạt
            </label>
            <input
              type="text"
              value={config.assessmentScope}
              onChange={(e) => setConfig((p) => ({ ...p, assessmentScope: e.target.value }))}
              placeholder="Mô tả nội dung kiến thức cần kiểm tra..."
              className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 text-sm"
            />
          </div>
        </div>
      </section>

      {/* 2. Ba phương thức tạo đề & Ma trận */}
      <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4">
        <h3 className="text-base font-bold text-slate-900">2. Phương thức tạo đề & Ma trận nhận thức</h3>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {(['hybrid', 'bank_only', 'ai_only'] as AssessmentGenerationMethod[]).map((method) => {
            const meta = ASSESSMENT_METHOD_META[method];
            const active = config.generationMethod === method;
            return (
              <button
                key={method}
                type="button"
                onClick={() => setConfig((p) => ({ ...p, generationMethod: method }))}
                className={`min-h-[44px] p-3.5 rounded-xl border text-left transition-all ${
                  active
                    ? 'border-indigo-600 bg-indigo-50/70 ring-2 ring-indigo-500/20'
                    : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-slate-900">{meta.label}</span>
                  {meta.badge && (
                    <span className="px-2 py-0.5 rounded-full bg-indigo-600 text-white text-[10px] font-bold">
                      {meta.badge}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 mt-1">{meta.description}</p>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Số câu hỏi</label>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={ASSESSMENT_MAX_QUESTIONS}
              value={totalQuestionsDraft ?? String(config.totalQuestions)}
              onChange={(e) => {
                const raw = e.target.value;
                setTotalQuestionsDraft(raw);
                const parsed = parseInt(raw, 10);
                if (!Number.isNaN(parsed) && parsed >= 1) {
                  handleTotalQuestionsChange(parsed);
                }
              }}
              onBlur={() => setTotalQuestionsDraft(null)}
              className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 text-sm font-bold"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Thời gian (phút)</label>
            <input
              type="number"
              inputMode="numeric"
              min={5}
              max={180}
              value={durationDraft ?? String(config.durationMinutes)}
              onChange={(e) => {
                const raw = e.target.value;
                setDurationDraft(raw);
                const parsed = parseInt(raw, 10);
                if (!Number.isNaN(parsed) && parsed >= 5) {
                  setConfig((p) => ({ ...p, durationMinutes: Math.min(180, parsed) }));
                }
              }}
              onBlur={() => setDurationDraft(null)}
              className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 text-sm font-bold"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Tổng điểm</label>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={100}
              step={0.5}
              value={totalScoreDraft ?? String(config.totalScore)}
              onChange={(e) => {
                const raw = e.target.value;
                setTotalScoreDraft(raw);
                const parsed = parseFloat(raw);
                if (!Number.isNaN(parsed) && parsed >= 1) {
                  setConfig((p) => ({ ...p, totalScore: Math.min(100, parsed) }));
                }
              }}
              onBlur={() => setTotalScoreDraft(null)}
              className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 text-sm font-bold"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Kiểu thiết lập ma trận</label>
            <select
              value={config.matrixMode}
              onChange={(e) => setConfig((p) => ({ ...p, matrixMode: e.target.value as AssessmentMatrixMode }))}
              className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
            >
              <option value="by_count">Theo số câu</option>
              <option value="by_percentage">Theo tỷ lệ %</option>
              <option value="by_topic">Theo từng chủ đề</option>
            </select>
          </div>
        </div>

        {/* Dạng câu hỏi */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-slate-700 mr-1">Dạng câu hỏi:</span>
          {(
            [
              { type: 'mcq' as QuestionType, label: 'Trắc nghiệm (A-D)' },
              { type: 'true_false' as QuestionType, label: 'Đúng / Sai' },
              { type: 'short_answer' as QuestionType, label: 'Trả lời ngắn' },
              { type: 'essay' as QuestionType, label: 'Tự luận' },
            ] as const
          ).map((item) => {
            const checked = config.allowedQuestionTypes.includes(item.type);
            return (
              <label
                key={item.type}
                className={`min-h-[40px] px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                  checked ? 'bg-indigo-50 border-indigo-500 text-indigo-700' : 'bg-white border-slate-200'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() =>
                    setConfig((p) => ({
                      ...p,
                      allowedQuestionTypes: checked
                        ? p.allowedQuestionTypes.filter((t) => t !== item.type)
                        : [...p.allowedQuestionTypes, item.type],
                    }))
                  }
                />
                <span>{item.label}</span>
              </label>
            );
          })}
        </div>

        {/* Ma trận theo số câu / % / chủ đề */}
        {config.matrixMode === 'by_count' && (
          <div className="grid grid-cols-3 gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
            <div>
              <label className="block text-xs font-semibold text-emerald-700 mb-1">Nhận biết (câu)</label>
              <input
                type="number"
              inputMode="numeric"
                min={0}
                value={config.cognitiveCounts.recognition}
                onChange={(e) =>
                  setConfig((p) => ({
                    ...p,
                    cognitiveCounts: { ...p.cognitiveCounts, recognition: Math.max(0, Number(e.target.value) || 0) },
                  }))
                }
                className="w-full min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-200 text-sm font-bold bg-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-sky-700 mb-1">Thông hiểu (câu)</label>
              <input
                type="number"
              inputMode="numeric"
                min={0}
                value={config.cognitiveCounts.understanding}
                onChange={(e) =>
                  setConfig((p) => ({
                    ...p,
                    cognitiveCounts: {
                      ...p.cognitiveCounts,
                      understanding: Math.max(0, Number(e.target.value) || 0),
                    },
                  }))
                }
                className="w-full min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-200 text-sm font-bold bg-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-amber-800 mb-1">Vận dụng (câu)</label>
              <input
                type="number"
              inputMode="numeric"
                min={0}
                value={config.cognitiveCounts.application}
                onChange={(e) =>
                  setConfig((p) => ({
                    ...p,
                    cognitiveCounts: { ...p.cognitiveCounts, application: Math.max(0, Number(e.target.value) || 0) },
                  }))
                }
                className="w-full min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-200 text-sm font-bold bg-white"
              />
            </div>
          </div>
        )}

        {config.matrixMode === 'by_percentage' && (
          <div className="grid grid-cols-3 gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
            <div>
              <label className="block text-xs font-semibold text-emerald-700 mb-1">Nhận biết (%)</label>
              <input
                type="number"
              inputMode="numeric"
                min={0}
                max={100}
                value={config.cognitivePercentages.recognition}
                onChange={(e) =>
                  setConfig((p) => ({
                    ...p,
                    cognitivePercentages: {
                      ...p.cognitivePercentages,
                      recognition: Math.max(0, Number(e.target.value) || 0),
                    },
                  }))
                }
                className="w-full min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-200 text-sm font-bold bg-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-sky-700 mb-1">Thông hiểu (%)</label>
              <input
                type="number"
              inputMode="numeric"
                min={0}
                max={100}
                value={config.cognitivePercentages.understanding}
                onChange={(e) =>
                  setConfig((p) => ({
                    ...p,
                    cognitivePercentages: {
                      ...p.cognitivePercentages,
                      understanding: Math.max(0, Number(e.target.value) || 0),
                    },
                  }))
                }
                className="w-full min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-200 text-sm font-bold bg-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-amber-800 mb-1">Vận dụng (%)</label>
              <input
                type="number"
              inputMode="numeric"
                min={0}
                max={100}
                value={config.cognitivePercentages.application}
                onChange={(e) =>
                  setConfig((p) => ({
                    ...p,
                    cognitivePercentages: {
                      ...p.cognitivePercentages,
                      application: Math.max(0, Number(e.target.value) || 0),
                    },
                  }))
                }
                className="w-full min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-200 text-sm font-bold bg-white"
              />
            </div>
          </div>
        )}

        {config.matrixMode === 'by_topic' && (
          <div className="space-y-2.5 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-700">
                Bảng ma trận theo chủ đề &amp; trọng số điểm từng dạng câu
              </span>
              <button
                type="button"
                onClick={handleAddTopicRow}
                className="min-h-[36px] px-3 py-1 rounded-lg bg-white border border-slate-300 hover:bg-slate-50 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Thêm dòng ma trận</span>
              </button>
            </div>
            {config.topicRows.length > 0 && (
              <div className="hidden md:grid md:grid-cols-12 gap-2 px-2 text-[11px] font-bold text-slate-500">
                <span className="col-span-3">Chủ đề</span>
                <span className="col-span-2">Dạng câu</span>
                <span className="col-span-1 text-center">NB</span>
                <span className="col-span-1 text-center">TH</span>
                <span className="col-span-1 text-center">VD</span>
                <span className="col-span-2">Điểm / câu</span>
                <span className="col-span-2 text-right">Thao tác</span>
              </div>
            )}
            {config.topicRows.map((row, idx) => (
              <div
                key={row.id}
                className="grid grid-cols-2 md:grid-cols-12 gap-2 items-center bg-white p-2.5 rounded-lg border border-slate-200"
              >
                <input
                  type="text"
                  value={row.topic}
                  onChange={(e) =>
                    setConfig((p) => ({
                      ...p,
                      topicRows: p.topicRows.map((r, i) => (i === idx ? { ...r, topic: e.target.value } : r)),
                    }))
                  }
                  className="col-span-2 md:col-span-3 min-h-[38px] px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs"
                  placeholder="Tên chủ đề"
                />
                <select
                  aria-label="Dạng câu hỏi"
                  value={row.questionType}
                  onChange={(e) =>
                    setConfig((p) => ({
                      ...p,
                      topicRows: p.topicRows.map((r, i) =>
                        i === idx
                          ? { ...r, questionType: e.target.value as AssessmentTopicMatrixRow['questionType'] }
                          : r
                      ),
                    }))
                  }
                  className="col-span-2 md:col-span-2 min-h-[38px] px-2 py-1.5 rounded-lg border border-slate-200 text-xs bg-white"
                >
                  <option value="mcq">Trắc nghiệm</option>
                  <option value="true_false">Đúng / Sai</option>
                  <option value="short_answer">Trả lời ngắn</option>
                  <option value="essay">Tự luận</option>
                </select>
                <input
                  type="number"
              inputMode="numeric"
                  min={0}
                  value={row.recognitionCount}
                  onChange={(e) =>
                    setConfig((p) => ({
                      ...p,
                      topicRows: p.topicRows.map((r, i) =>
                        i === idx ? { ...r, recognitionCount: Math.max(0, Number(e.target.value) || 0) } : r
                      ),
                    }))
                  }
                  className="md:col-span-1 min-h-[38px] px-2 py-1.5 rounded-lg border border-slate-200 text-xs text-center"
                  title="Số câu Nhận biết"
                  placeholder="NB"
                />
                <input
                  type="number"
              inputMode="numeric"
                  min={0}
                  value={row.understandingCount}
                  onChange={(e) =>
                    setConfig((p) => ({
                      ...p,
                      topicRows: p.topicRows.map((r, i) =>
                        i === idx ? { ...r, understandingCount: Math.max(0, Number(e.target.value) || 0) } : r
                      ),
                    }))
                  }
                  className="md:col-span-1 min-h-[38px] px-2 py-1.5 rounded-lg border border-slate-200 text-xs text-center"
                  title="Số câu Thông hiểu"
                  placeholder="TH"
                />
                <input
                  type="number"
              inputMode="numeric"
                  min={0}
                  value={row.applicationCount}
                  onChange={(e) =>
                    setConfig((p) => ({
                      ...p,
                      topicRows: p.topicRows.map((r, i) =>
                        i === idx ? { ...r, applicationCount: Math.max(0, Number(e.target.value) || 0) } : r
                      ),
                    }))
                  }
                  className="md:col-span-1 min-h-[38px] px-2 py-1.5 rounded-lg border border-slate-200 text-xs text-center"
                  title="Số câu Vận dụng"
                  placeholder="VD"
                />
                <input
                  type="number"
              inputMode="numeric"
                  min={0.25}
                  max={10}
                  step={0.25}
                  value={row.pointsPerQuestion ?? ''}
                  onChange={(e) => {
                    const val = parseFloat(e.target.value);
                    setConfig((p) => ({
                      ...p,
                      topicRows: p.topicRows.map((r, i) =>
                        i === idx
                          ? { ...r, pointsPerQuestion: Number.isNaN(val) || val <= 0 ? undefined : val }
                          : r
                      ),
                    }));
                  }}
                  className="md:col-span-2 min-h-[38px] px-2 py-1.5 rounded-lg border border-slate-200 text-xs"
                  title="Điểm mỗi câu (tùy chọn)"
                  placeholder="Tự chia đều"
                />
                <div className="col-span-2 md:col-span-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() =>
                      setConfig((p) => ({ ...p, topicRows: p.topicRows.filter((r) => r.id !== row.id) }))
                    }
                    className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                    title="Xóa dòng"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Dự báo độ phủ ngân hàng câu hỏi */}
        {config.generationMethod !== 'ai_only' && (
          <div className="p-3.5 rounded-xl bg-sky-50 border border-sky-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-sky-900 font-medium">
              <Database className="w-4 h-4 text-sky-600 shrink-0" />
              <span>
                {bankLoading ? 'Đang kiểm tra ngân hàng câu hỏi...' : liveBankMatch.missingSummary}
              </span>
            </div>
            <div className="flex items-center gap-3">
              <label className="inline-flex items-center gap-1 font-semibold text-sky-900">
                <input
                  type="checkbox"
                  checked={config.includeSharedBank}
                  onChange={(e) => setConfig((p) => ({ ...p, includeSharedBank: e.target.checked }))}
                />
                <span>Ngân hàng EduFlow</span>
              </label>
              <label className="inline-flex items-center gap-1 font-semibold text-sky-900">
                <input
                  type="checkbox"
                  checked={config.includePersonalBank}
                  onChange={(e) => setConfig((p) => ({ ...p, includePersonalBank: e.target.checked }))}
                />
                <span>Ngân hàng cá nhân</span>
              </label>
            </div>
          </div>
        )}

        {errorBanner && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs sm:text-sm font-semibold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorBanner}</span>
          </div>
        )}

        {noticeBanner && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs sm:text-sm font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{noticeBanner}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
          <p className="text-[11px] text-slate-500">{ASSESSMENT_DISCLAIMER_TEXT}</p>
          <button
            type="button"
            disabled={generating}
            onClick={() => void handleGenerate()}
            className="ef-btn-primary shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{generating ? 'Đang tạo bài kiểm tra...' : 'Tạo bài kiểm tra'}</span>
          </button>
        </div>
      </section>

      {/* 3. Xem trước đề + Ma trận thực tế + Xuất 4 tài liệu (Dropdown gọn) + Xáo trộn */}
      {previewExam && (
        <section className="bg-white border border-slate-200/90 rounded-[10px] p-3.5 sm:p-4 shadow-2xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-textPrimary">{previewExam.title}</h3>
              <p className="text-xs text-slate-500">
                {previewExam.questions.length} câu • Tổng điểm:{' '}
                <strong>{scoreValidation?.actualTotalScore ?? previewExam.totalScore}</strong> điểm
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <DocumentExportToolbar
                wordActions={[
                  {
                    id: 'exam-docx-student',
                    label: 'Đề học sinh (.docx)',
                    onClick: () => exportAssessmentToDocx(previewExam, 'student_exam', config.schoolName),
                  },
                  {
                    id: 'exam-docx-key',
                    label: 'Đáp án (.docx)',
                    onClick: () => exportAssessmentToDocx(previewExam, 'answer_key', config.schoolName),
                  },
                  {
                    id: 'exam-docx-guide',
                    label: 'Hướng dẫn chấm (.docx)',
                    onClick: () => exportAssessmentToDocx(previewExam, 'grading_guide', config.schoolName),
                  },
                  {
                    id: 'exam-docx-matrix',
                    label: 'Ma trận đề (.docx)',
                    onClick: () => exportAssessmentToDocx(previewExam, 'matrix', config.schoolName),
                  },
                ]}
                pdfActions={[
                  {
                    id: 'exam-pdf-student',
                    label: 'Đề học sinh (.pdf)',
                    onClick: () => exportAssessmentToPdf(previewExam, 'student_exam'),
                  },
                  {
                    id: 'exam-pdf-key',
                    label: 'Đáp án (.pdf)',
                    onClick: () => exportAssessmentToPdf(previewExam, 'answer_key'),
                  },
                  {
                    id: 'exam-pdf-guide',
                    label: 'Hướng dẫn chấm (.pdf)',
                    onClick: () => exportAssessmentToPdf(previewExam, 'grading_guide'),
                  },
                  {
                    id: 'exam-pdf-matrix',
                    label: 'Ma trận đề (.pdf)',
                    onClick: () => exportAssessmentToPdf(previewExam, 'matrix'),
                  },
                ]}
              />
              <button
                type="button"
                onClick={() => void handleCreateShuffledCode()}
                className="ef-btn-secondary"
              >
                <Shuffle className="w-3.5 h-3.5 text-slate-500" />
                <span>Xáo mã đề</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenExamInEditor(previewExam)}
                className="min-h-[44px] sm:min-h-0 sm:h-8 px-3 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Mở trình soạn đề</span>
              </button>
            </div>
          </div>

          {scoreValidation && !scoreValidation.valid && (
            <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold flex items-center gap-2">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>{scoreValidation.errors[0]}</span>
            </div>
          )}

          {/* Ma trận thực tế (cuộn ngang riêng container trên mobile) */}
          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-700 font-semibold border-b border-slate-200">
                <tr>
                  <th className="px-2.5 py-2">Chủ đề</th>
                  <th className="px-2.5 py-2 text-center">Nhận biết</th>
                  <th className="px-2.5 py-2 text-center">Thông hiểu</th>
                  <th className="px-2.5 py-2 text-center">Vận dụng</th>
                  <th className="px-2.5 py-2 text-center">Tổng câu</th>
                  <th className="px-2.5 py-2 text-center">Tổng điểm</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {previewExam.matrix.map((row, rIdx) => (
                  <tr key={rIdx}>
                    <td className="px-2.5 py-2 font-medium text-slate-800">{row.topic}</td>
                    <td className="px-2.5 py-2 text-center">
                      {row.recognitionCount} ({row.recognitionPoints}đ)
                    </td>
                    <td className="px-2.5 py-2 text-center">
                      {row.understandingCount} ({row.understandingPoints}đ)
                    </td>
                    <td className="px-2.5 py-2 text-center">
                      {row.applicationCount} ({row.applicationPoints}đ)
                    </td>
                    <td className="px-2.5 py-2 text-center font-bold">{row.totalQuestions}</td>
                    <td className="px-2.5 py-2 text-center font-bold">{row.totalPoints}đ</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Danh sách câu hỏi kèm nguồn và nút Đổi câu AI */}
          <div className="space-y-2">
            {previewExam.questions.map((q, idx) => (
              <div key={q.id} className="p-3 rounded-lg border border-slate-200 bg-slate-50/40 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="px-2 py-0.5 rounded-md bg-primary text-white font-bold">
                      Câu {idx + 1}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 font-semibold text-slate-700">
                      {q.type === 'mcq'
                        ? 'Trắc nghiệm'
                        : q.type === 'true_false'
                          ? 'Đúng / Sai'
                          : q.type === 'short_answer'
                            ? 'Trả lời ngắn'
                            : 'Tự luận'}{' '}
                      •{' '}
                      {q.level === 'recognition'
                        ? 'Nhận biết'
                        : q.level === 'understanding'
                          ? 'Thông hiểu'
                          : q.level === 'application'
                            ? 'Vận dụng'
                            : 'Vận dụng cao'}{' '}
                      • {q.points}đ
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 font-medium">
                      {q.source === 'shared_bank'
                        ? 'Ngân hàng EduFlow'
                        : q.source === 'personal_bank'
                          ? 'Ngân hàng cá nhân'
                          : q.source === 'ai_generated'
                            ? 'AI tạo'
                            : q.source === 'quick_questions'
                              ? 'Hỏi đáp nhanh'
                              : 'Giáo viên tự nhập'}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={!canUseAiAssessment || regenLoadingId === q.id}
                    onClick={() => void handleRequestRegenerateOne(q)}
                    className="min-h-[44px] sm:min-h-0 sm:h-7 px-2 rounded-md border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 text-slate-700 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className={`w-3 h-3 text-primary ${regenLoadingId === q.id ? 'animate-spin' : ''}`} />
                    <span>Đổi câu AI</span>
                  </button>
                </div>
                <p className="text-[13px] font-medium text-slate-900 leading-snug">{q.questionText}</p>
                {regenCandidate && regenCandidate.targetId === q.id && (
                  <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 space-y-1.5">
                    <p className="text-[11px] font-bold text-emerald-700">Xem trước câu thay thế:</p>
                    <p className="text-[13px] text-slate-900">{regenCandidate.replacement.questionText}</p>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleAcceptRegeneratedQuestion()}
                        className="h-7 px-2.5 rounded-md bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                      >
                        Chấp nhận thay thế
                      </button>
                      <button
                        type="button"
                        onClick={() => setRegenCandidate(null)}
                        className="h-7 px-2.5 rounded-md bg-white border border-slate-300 text-xs font-semibold cursor-pointer"
                      >
                        Giữ câu cũ
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
