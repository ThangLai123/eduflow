import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Clock,
  Info,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useEntitlements } from '../../hooks/useEntitlements';
import type { EducationLevel, NavTab } from '../../types';
import {
  DETAIL_LEVEL_OPTIONS,
  TEACHING_METHOD_OPTIONS,
  TEXTBOOK_SERIES_OPTIONS,
  getCurriculumFrameworkForLevel,
  getCurriculumFrameworkLabel,
  getDefaultPeriodDuration,
  type LessonPlanDetailLevel,
  type LessonPlanTeachingMethod,
} from '../../types/lessonPlan';
import {
  ACADEMIC_SEMESTER_OPTIONS,
  WEEKLY_PLAN_LIMITS,
  createEmptyWeeklyLessonInput,
  validateWeeklyLessonPlanInput,
  type AcademicSemester,
  type TeacherWeeklyLessonPlanMaterial,
  type WeeklyLessonInputItem,
  type WeeklyLessonPlanGenerateInput,
} from '../../types/weeklyLessonPlan';
import { createClientRequestId } from '../../services/lessonPlanService';
import { generateWeeklyLessonPlan } from '../../services/weeklyLessonPlanService';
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
import { getCurrentSchoolYear } from '../../utils/schoolYear';

interface WeeklyLessonPlanCreatorViewProps {
  onNavigate: (tab: NavTab) => void;
  onCreatedWeeklyPlan: (created: TeacherWeeklyLessonPlanMaterial, idempotentReplay?: boolean) => void;
}

export const WeeklyLessonPlanCreatorView: React.FC<WeeklyLessonPlanCreatorViewProps> = ({
  onNavigate,
  onCreatedWeeklyPlan,
}) => {
  const { profile } = useAuth();
  const {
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

  const canCreateWeekly = hasFeature('lesson_plan.create_weekly');

  const initialLevel: EducationLevel = profile?.education_level || 'lower_secondary';
  const [educationLevel, setEducationLevel] = useState<EducationLevel>(initialLevel);
  const [grade, setGrade] = useState<string>(getDefaultGradeForLevel(initialLevel));
  const [subject, setSubject] = useState<string>(() => {
    if (profile?.subject) return normalizeSubjectName(profile.subject);
    return getSubjectsForEducationLevel(initialLevel)[0]?.name || 'Toán học';
  });
  const [textbookSelect, setTextbookSelect] = useState<string>(TEXTBOOK_SERIES_OPTIONS[0]);
  const [customTextbook, setCustomTextbook] = useState<string>('');
  const [academicYear, setAcademicYear] = useState<string>(getCurrentSchoolYear);
  const [semester, setSemester] = useState<AcademicSemester>('1');
  const [weekNumber, setWeekNumber] = useState<number>(1);
  const [weekNumberInput, setWeekNumberInput] = useState<string>('1');
  const [plannedPeriodCount, setPlannedPeriodCount] = useState<number>(3);
  const [plannedPeriodInput, setPlannedPeriodInput] = useState<string>('3');
  const [defaultDuration, setDefaultDuration] = useState<number>(
    getDefaultPeriodDuration(initialLevel)
  );
  const [defaultDurationInput, setDefaultDurationInput] = useState<string>(
    String(getDefaultPeriodDuration(initialLevel))
  );
  const [lessons, setLessons] = useState<WeeklyLessonInputItem[]>(() => [
    createEmptyWeeklyLessonInput(0, getDefaultPeriodDuration(initialLevel)),
  ]);
  const [requiredOutcomes, setRequiredOutcomes] = useState<string>('');
  const [additionalNotes, setAdditionalNotes] = useState<string>('');
  const [detailLevel, setDetailLevel] = useState<LessonPlanDetailLevel>('standard');
  const [teachingMethod, setTeachingMethod] = useState<LessonPlanTeachingMethod>('blended');

  const [isGenerating, setIsGenerating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const inFlightRef = useRef(false);
  const pendingRequestIdRef = useRef<string | null>(null);

  // Đồng bộ cấp học / môn theo hồ sơ giáo viên
  useEffect(() => {
    if (!profile?.education_level) return;
    const lvl = profile.education_level;
    setEducationLevel(lvl);
    const validGrades = getGradesForEducationLevel(lvl);
    setGrade((prev) => (validGrades.includes(prev) ? prev : getDefaultGradeForLevel(lvl)));
    const nextDur = getDefaultPeriodDuration(lvl);
    setDefaultDuration(nextDur);
    setDefaultDurationInput(String(nextDur));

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
    textbookSelect,
    customTextbook,
    academicYear,
    semester,
    weekNumber,
    plannedPeriodCount,
    defaultDuration,
    lessons,
    requiredOutcomes,
    additionalNotes,
    detailLevel,
    teachingMethod,
  ]);

  const availableGrades = useMemo(
    () => getGradesForEducationLevel(educationLevel),
    [educationLevel]
  );
  const availableSubjects = useMemo(
    () => getSubjectsForEducationLevel(educationLevel),
    [educationLevel]
  );

  const sumLessonPeriods = useMemo(
    () => lessons.reduce((sum, item) => sum + Math.max(0, Number(item.periodCount) || 0), 0),
    [lessons]
  );
  const totalLessonMinutes = useMemo(
    () =>
      lessons.reduce(
        (sum, item) =>
          sum + Math.max(0, Number(item.periodCount) || 0) * Math.max(0, Number(item.durationMinutes) || 0),
        0
      ),
    [lessons]
  );

  const resolvedTextbook =
    textbookSelect === 'Khác (Tự nhập)' ? customTextbook.trim() : textbookSelect;

  const isDailyExhausted = aiDailyLimit > 0 && aiDailyRemaining <= 0;
  const isMonthlyExhausted = aiMonthlyLimit > 0 && aiMonthlyRemaining <= 0;
  const isQuotaExhausted = canCreateWeekly && (isDailyExhausted || isMonthlyExhausted);

  const handleEducationLevelChange = (nextLevel: EducationLevel) => {
    setEducationLevel(nextLevel);
    const grades = getGradesForEducationLevel(nextLevel);
    setGrade(grades[0] || getDefaultGradeForLevel(nextLevel));
    const dur = getDefaultPeriodDuration(nextLevel);
    setDefaultDuration(dur);
    setDefaultDurationInput(String(dur));
    const subs = getSubjectsForEducationLevel(nextLevel);
    setSubject((prev) => (subs.some((s) => s.name === prev) ? prev : subs[0]?.name || ''));
  };

  const addLesson = () => {
    if (lessons.length >= WEEKLY_PLAN_LIMITS.MAX_LESSONS_IN_WEEK) return;
    setLessons((prev) => [...prev, createEmptyWeeklyLessonInput(prev.length, defaultDuration)]);
  };

  const updateLesson = (id: string, patch: Partial<WeeklyLessonInputItem>) => {
    setLessons((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };

  const removeLesson = (id: string) => {
    if (lessons.length <= 1) return;
    setLessons((prev) => prev.filter((item) => item.id !== id));
  };

  const moveLesson = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= lessons.length) return;
    setLessons((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inFlightRef.current || isGenerating || !canCreateWeekly) return;
    setFormError(null);

    const payload: WeeklyLessonPlanGenerateInput = {
      educationLevel,
      grade,
      subject: subject.trim(),
      textbookSeries: resolvedTextbook,
      academicYear: academicYear.trim(),
      semester,
      weekNumber,
      plannedPeriodCount,
      defaultPeriodDurationMinutes: defaultDuration,
      lessons: lessons.map((l) => ({
        ...l,
        lessonTitle: l.lessonTitle.trim(),
        focusContent: l.focusContent.trim(),
        specialNotes: l.specialNotes.trim(),
      })),
      requiredOutcomes: requiredOutcomes.trim(),
      additionalNotes: additionalNotes.trim(),
      detailLevel,
      teachingMethod,
    };

    const check = validateWeeklyLessonPlanInput(payload);
    if (!check.valid) {
      setFormError(check.errors[0]);
      return;
    }

    if (isQuotaExhausted) {
      setFormError(
        isDailyExhausted
          ? 'Bạn đã hết lượt trợ lý AI trong ngày hôm nay.'
          : 'Bạn đã hết hạn mức trợ lý AI trong tháng này.'
      );
      return;
    }

    const requestId = pendingRequestIdRef.current || createClientRequestId();
    pendingRequestIdRef.current = requestId;
    inFlightRef.current = true;
    setIsGenerating(true);

    try {
      const res = await generateWeeklyLessonPlan(payload, requestId);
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
      onCreatedWeeklyPlan(res.data, res.idempotentReplay);
      void refreshEntitlements();
    } finally {
      inFlightRef.current = false;
      setIsGenerating(false);
    }
  };

  const currentFramework = getCurriculumFrameworkForLevel(educationLevel);

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5 animate-in fade-in duration-150">
      {/* Khu vực A: Thông tin tuần học */}
      <section className="rounded-2xl border border-border bg-surface p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border pb-3">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-textPrimary">
              A. Thông tin kế hoạch dạy học theo tuần
            </h2>
            <p className="text-xs text-textSecondary mt-0.5">
              {getCurriculumFrameworkLabel(currentFramework)}
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-semibold self-start sm:self-center">
            <Clock className="h-3.5 w-3.5" />
            <span>
              Bài học đã nhập: {sumLessonPeriods} tiết ({totalLessonMinutes} phút)
            </span>
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {/* 1. Cấp học */}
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

          {/* 2. Khối lớp */}
          <div className="space-y-1.5">
            <label htmlFor="wlp-grade" className="text-xs font-bold text-textPrimary">
              Khối lớp *
            </label>
            <select
              id="wlp-grade"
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

          {/* 3. Môn học */}
          <div className="space-y-1.5">
            <label htmlFor="wlp-subject" className="text-xs font-bold text-textPrimary">
              Môn học *
            </label>
            <select
              id="wlp-subject"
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

          {/* 4. Bộ sách giáo khoa */}
          <div className="space-y-1.5">
            <label htmlFor="wlp-textbook" className="text-xs font-bold text-textPrimary">
              Bộ sách giáo khoa
            </label>
            <select
              id="wlp-textbook"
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

          {/* 5. Năm học */}
          <div className="space-y-1.5">
            <label htmlFor="wlp-year" className="text-xs font-bold text-textPrimary">
              Năm học *
            </label>
            <input
              id="wlp-year"
              type="text"
              maxLength={WEEKLY_PLAN_LIMITS.MAX_ACADEMIC_YEAR_LENGTH}
              value={academicYear}
              onChange={(e) => setAcademicYear(e.target.value)}
              placeholder="VD: 2025-2026"
              className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3.5 py-2 text-sm text-textPrimary focus:border-primary focus:outline-none"
            />
          </div>

          {/* 6. Học kỳ */}
          <div className="space-y-1.5">
            <label htmlFor="wlp-semester" className="text-xs font-bold text-textPrimary">
              Học kỳ *
            </label>
            <select
              id="wlp-semester"
              value={semester}
              onChange={(e) => setSemester(e.target.value as AcademicSemester)}
              className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3.5 py-2 text-sm text-textPrimary focus:border-primary focus:outline-none"
            >
              {ACADEMIC_SEMESTER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {textbookSelect === 'Khác (Tự nhập)' && (
            <div className="space-y-1.5 sm:col-span-2 lg:col-span-3">
              <label htmlFor="wlp-custom-tb" className="text-xs font-bold text-textPrimary">
                Tên bộ sách / tài liệu giảng dạy
              </label>
              <input
                id="wlp-custom-tb"
                type="text"
                value={customTextbook}
                onChange={(e) => setCustomTextbook(e.target.value)}
                placeholder="Nhập tên tài liệu..."
                className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3.5 py-2 text-sm text-textPrimary focus:border-primary focus:outline-none"
              />
            </div>
          )}

          {/* 7. Tuần học */}
          <div className="space-y-1.5">
            <label htmlFor="wlp-week" className="text-xs font-bold text-textPrimary">
              Tuần học (1–40) *
            </label>
            <input
              id="wlp-week"
              type="number"
              min={WEEKLY_PLAN_LIMITS.MIN_WEEK}
              max={WEEKLY_PLAN_LIMITS.MAX_WEEK}
              value={weekNumberInput}
              onChange={(e) => {
                const raw = e.target.value;
                setWeekNumberInput(raw);
                const parsed = parseInt(raw, 10);
                if (!Number.isNaN(parsed)) {
                  setWeekNumber(
                    Math.max(
                      WEEKLY_PLAN_LIMITS.MIN_WEEK,
                      Math.min(WEEKLY_PLAN_LIMITS.MAX_WEEK, parsed)
                    )
                  );
                }
              }}
              onBlur={() => {
                const parsed = parseInt(weekNumberInput, 10);
                const clamped = Number.isNaN(parsed)
                  ? weekNumber
                  : Math.max(
                      WEEKLY_PLAN_LIMITS.MIN_WEEK,
                      Math.min(WEEKLY_PLAN_LIMITS.MAX_WEEK, parsed)
                    );
                setWeekNumber(clamped);
                setWeekNumberInput(String(clamped));
              }}
              className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3.5 py-2 text-sm text-textPrimary focus:border-primary focus:outline-none"
            />
          </div>

          {/* 8. Số tiết dự kiến trong tuần */}
          <div className="space-y-1.5">
            <label htmlFor="wlp-planned-periods" className="text-xs font-bold text-textPrimary">
              Số tiết dự kiến trong tuần *
            </label>
            <input
              id="wlp-planned-periods"
              type="number"
              min={WEEKLY_PLAN_LIMITS.MIN_PERIODS_PER_WEEK}
              max={WEEKLY_PLAN_LIMITS.MAX_PERIODS_PER_WEEK}
              value={plannedPeriodInput}
              onChange={(e) => {
                const raw = e.target.value;
                setPlannedPeriodInput(raw);
                const parsed = parseInt(raw, 10);
                if (!Number.isNaN(parsed)) {
                  setPlannedPeriodCount(
                    Math.max(
                      WEEKLY_PLAN_LIMITS.MIN_PERIODS_PER_WEEK,
                      Math.min(WEEKLY_PLAN_LIMITS.MAX_PERIODS_PER_WEEK, parsed)
                    )
                  );
                }
              }}
              onBlur={() => {
                const parsed = parseInt(plannedPeriodInput, 10);
                const clamped = Number.isNaN(parsed)
                  ? plannedPeriodCount
                  : Math.max(
                      WEEKLY_PLAN_LIMITS.MIN_PERIODS_PER_WEEK,
                      Math.min(WEEKLY_PLAN_LIMITS.MAX_PERIODS_PER_WEEK, parsed)
                    );
                setPlannedPeriodCount(clamped);
                setPlannedPeriodInput(String(clamped));
              }}
              className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3.5 py-2 text-sm text-textPrimary focus:border-primary focus:outline-none"
            />
          </div>

          {/* Thời lượng mặc định mỗi tiết */}
          <div className="space-y-1.5">
            <label htmlFor="wlp-default-dur" className="text-xs font-bold text-textPrimary">
              Thời lượng mặc định mỗi tiết (phút)
            </label>
            <input
              id="wlp-default-dur"
              type="number"
              min={WEEKLY_PLAN_LIMITS.MIN_PERIOD_DURATION}
              max={WEEKLY_PLAN_LIMITS.MAX_PERIOD_DURATION}
              value={defaultDurationInput}
              onChange={(e) => {
                const raw = e.target.value;
                setDefaultDurationInput(raw);
                const parsed = parseInt(raw, 10);
                if (!Number.isNaN(parsed)) {
                  setDefaultDuration(
                    Math.max(
                      WEEKLY_PLAN_LIMITS.MIN_PERIOD_DURATION,
                      Math.min(WEEKLY_PLAN_LIMITS.MAX_PERIOD_DURATION, parsed)
                    )
                  );
                }
              }}
              onBlur={() => {
                const parsed = parseInt(defaultDurationInput, 10);
                const clamped = Number.isNaN(parsed)
                  ? defaultDuration
                  : Math.max(
                      WEEKLY_PLAN_LIMITS.MIN_PERIOD_DURATION,
                      Math.min(WEEKLY_PLAN_LIMITS.MAX_PERIOD_DURATION, parsed)
                    );
                setDefaultDuration(clamped);
                setDefaultDurationInput(String(clamped));
              }}
              className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3.5 py-2 text-sm text-textPrimary focus:border-primary focus:outline-none"
            />
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs text-textSecondary flex items-start gap-2">
          <Info className="h-4 w-4 text-primary shrink-0 mt-0.5" />
          <span>
            Hệ thống không tự suy luận phân phối chương trình chính thức. Thầy/Cô hãy nhập đúng danh sách các bài dự kiến dạy trong tuần ở mục B bên dưới.
          </span>
        </div>
      </section>

      {/* Khu vực B: Danh sách bài học trong tuần */}
      <section className="rounded-2xl border border-border bg-surface p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border pb-3">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-textPrimary">
              B. Danh sách bài học trong tuần ({lessons.length} bài • {sumLessonPeriods} tiết)
            </h2>
            <p className="text-xs text-textSecondary mt-0.5">
              Nếu 1 bài kéo dài nhiều tiết (VD: 2 tiết), AI sẽ tách rõ mục tiêu và nội dung của từng tiết.
            </p>
          </div>
          <button
            type="button"
            onClick={addLesson}
            disabled={lessons.length >= WEEKLY_PLAN_LIMITS.MAX_LESSONS_IN_WEEK}
            className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-primary hover:bg-primary-hover disabled:opacity-50 text-white text-xs font-bold shrink-0 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>Thêm bài học</span>
          </button>
        </div>

        {sumLessonPeriods !== plannedPeriodCount && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
              <span>
                Số tiết dự kiến ({plannedPeriodCount} tiết) đang khác tổng số tiết trong danh sách bài ({sumLessonPeriods} tiết).
              </span>
            </div>
            {sumLessonPeriods >= WEEKLY_PLAN_LIMITS.MIN_PERIODS_PER_WEEK &&
              sumLessonPeriods <= WEEKLY_PLAN_LIMITS.MAX_PERIODS_PER_WEEK && (
                <button
                  type="button"
                  onClick={() => {
                    setPlannedPeriodCount(sumLessonPeriods);
                    setPlannedPeriodInput(String(sumLessonPeriods));
                  }}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white font-bold text-xs shrink-0 self-start sm:self-center cursor-pointer"
                >
                  Đặt số tiết dự kiến thành {sumLessonPeriods}
                </button>
              )}
          </div>
        )}

        <div className="space-y-3">
          {lessons.map((item, idx) => (
            <div
              key={item.id}
              className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-primary">Bài học #{idx + 1}</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveLesson(idx, -1)}
                    className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-border bg-white text-textSecondary hover:text-primary disabled:opacity-40 cursor-pointer"
                    title="Chuyển lên"
                    aria-label="Chuyển bài lên"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === lessons.length - 1}
                    onClick={() => moveLesson(idx, 1)}
                    className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-border bg-white text-textSecondary hover:text-primary disabled:opacity-40 cursor-pointer"
                    title="Chuyển xuống"
                    aria-label="Chuyển bài xuống"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={lessons.length <= 1}
                    onClick={() => removeLesson(item.id)}
                    className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-rose-200 bg-white text-rose-600 hover:bg-rose-50 disabled:opacity-40 cursor-pointer"
                    title="Xóa bài học"
                    aria-label="Xóa bài học"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-6 space-y-1">
                  <label className="text-xs font-bold text-textPrimary">Tên bài học *</label>
                  <input
                    type="text"
                    value={item.lessonTitle}
                    onChange={(e) => updateLesson(item.id, { lessonTitle: e.target.value })}
                    placeholder="VD: Cộng hai số nguyên / Luyện tập tổng hợp"
                    className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3 py-2 text-sm text-textPrimary focus:border-primary focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-3 space-y-1">
                  <label className="text-xs font-bold text-textPrimary">Số tiết</label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={item.periodCount}
                    onChange={(e) =>
                      updateLesson(item.id, {
                        periodCount: Math.max(1, Math.min(10, Number(e.target.value) || 1)),
                      })
                    }
                    className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3 py-2 text-sm text-textPrimary focus:border-primary focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-3 space-y-1">
                  <label className="text-xs font-bold text-textPrimary">Phút / tiết</label>
                  <input
                    type="number"
                    min={25}
                    max={90}
                    value={item.durationMinutes}
                    onChange={(e) =>
                      updateLesson(item.id, {
                        durationMinutes: Math.max(25, Math.min(90, Number(e.target.value) || defaultDuration)),
                      })
                    }
                    className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3 py-2 text-sm text-textPrimary focus:border-primary focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-textPrimary">Nội dung trọng tâm (tùy chọn)</label>
                  <input
                    type="text"
                    value={item.focusContent}
                    onChange={(e) => updateLesson(item.id, { focusContent: e.target.value })}
                    placeholder="VD: Quy tắc cộng hai số nguyên cùng dấu, khác dấu..."
                    className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3 py-2 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold text-textPrimary">Ghi chú yêu cầu riêng (tùy chọn)</label>
                  <input
                    type="text"
                    value={item.specialNotes}
                    onChange={(e) => updateLesson(item.id, { specialNotes: e.target.value })}
                    placeholder="VD: Dành 15 phút kiểm tra thường xuyên..."
                    className="w-full min-h-[44px] rounded-xl border border-border bg-white px-3 py-2 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none"
                  />
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Yêu cầu cần đạt & Ghi chú bổ sung + Mức độ chi tiết */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
          <div className="space-y-1.5">
            <label htmlFor="wlp-outcomes" className="text-xs font-bold text-textPrimary">
              Yêu cầu cần đạt chung tuần học (tùy chọn)
            </label>
            <textarea
              id="wlp-outcomes"
              rows={3}
              maxLength={WEEKLY_PLAN_LIMITS.MAX_TEXT_LENGTH}
              value={requiredOutcomes}
              onChange={(e) => setRequiredOutcomes(e.target.value)}
              placeholder="Nhập yêu cầu cần đạt hoặc trọng tâm năng lực của tuần..."
              className="w-full rounded-xl border border-border bg-white px-3.5 py-2 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="wlp-notes" className="text-xs font-bold text-textPrimary">
              Ghi chú bổ sung (tùy chọn)
            </label>
            <textarea
              id="wlp-notes"
              rows={3}
              maxLength={WEEKLY_PLAN_LIMITS.MAX_TEXT_LENGTH}
              value={additionalNotes}
              onChange={(e) => setAdditionalNotes(e.target.value)}
              placeholder="Điều kiện dạy học, phân hóa học sinh... (Không nhập dữ liệu cá nhân của học sinh)"
              className="w-full rounded-xl border border-border bg-white px-3.5 py-2 text-xs sm:text-sm text-textPrimary focus:border-primary focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-textPrimary">Mức độ chi tiết</label>
            <div className="grid grid-cols-3 gap-2">
              {DETAIL_LEVEL_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setDetailLevel(opt.value)}
                  className={`min-h-[44px] rounded-xl border px-2.5 py-2 text-xs font-bold transition cursor-pointer ${
                    detailLevel === opt.value
                      ? 'border-primary bg-blue-50 text-primary'
                      : 'border-border bg-white text-textSecondary'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="wlp-method" className="text-xs font-bold text-textPrimary">
              Phương pháp dạy học chủ đạo
            </label>
            <select
              id="wlp-method"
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
        </div>
      </section>

      {/* Khu vực C: Phân quyền & Khởi tạo kế hoạch tuần bằng AI */}
      <section className="rounded-2xl border border-border bg-surface p-4 sm:p-5 shadow-xs space-y-4">
        <h2 className="text-sm sm:text-base font-bold text-textPrimary border-b border-border pb-2.5">
          C. Khởi tạo dự thảo kế hoạch dạy học theo tuần bằng AI
        </h2>

        {planLoading ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex items-center gap-2 text-xs text-textSecondary">
            <Loader2 className="h-4 w-4 animate-spin text-primary" />
            <span>Đang kiểm tra quyền gói dịch vụ...</span>
          </div>
        ) : planError ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-900">
            <span>Không thể xác minh trạng thái gói dịch vụ: {planError}</span>
            <button
              type="button"
              onClick={() => void refreshEntitlements()}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-700 text-white font-bold cursor-pointer self-start sm:self-center"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Thử lại</span>
            </button>
          </div>
        ) : !canCreateWeekly ? (
          <div className="rounded-2xl border border-blue-200 bg-blue-50/70 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white border border-blue-200 text-primary shrink-0">
                <Lock className="h-5 w-5" />
              </span>
              <div className="space-y-1">
                <p className="text-sm font-bold text-textPrimary">
                  {isExpired
                    ? 'Gói dịch vụ của bạn đã hết hạn'
                    : 'Lập kế hoạch dạy học theo tuần bằng AI dành cho gói BASIC và PLUS'}
                </p>
                <p className="text-xs text-textSecondary leading-relaxed">
                  Bạn có thể tham khảo trước cấu trúc lập kế hoạch tuần tại đây và mở lại các kế hoạch đã tạo trong Kho giáo án. Nâng cấp lên gói BASIC hoặc PLUS để khởi tạo dự thảo tuần bằng AI.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('pricing')}
              className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-bold shrink-0 cursor-pointer"
            >
              <span>Xem bảng giá</span>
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

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-textSecondary">
                AI sẽ tạo bản dự thảo có cấu trúc theo từng tiết và tự động lưu vào <strong>Kho giáo án của tôi</strong>.
              </p>
              <button
                type="submit"
                disabled={isGenerating || isQuotaExhausted}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-primary hover:bg-primary-hover disabled:opacity-60 text-white text-xs sm:text-sm font-bold shadow-xs shrink-0 cursor-pointer"
              >
                {isGenerating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Đang tạo kế hoạch tuần...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    <span>Tạo kế hoạch tuần bằng AI</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </section>
    </form>
  );
};
