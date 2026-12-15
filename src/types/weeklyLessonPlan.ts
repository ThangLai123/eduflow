import type { EducationLevel } from '../types';
import { isGradeInEducationLevel } from '../utils/educationLevelHelper';
import {
  getCurriculumFrameworkForLevel,
  getDefaultPeriodDuration,
  type LessonPlanCurriculumFramework,
  type LessonPlanDetailLevel,
  type LessonPlanGenerateInput,
  type LessonPlanMaterialStatus,
  type LessonPlanTeachingMethod,
  type TeacherLessonPlanMaterial,
} from './lessonPlan';
import { getCurrentSchoolYear } from '../utils/schoolYear';

// ==============================================================================
// EDUFLOW V2 – PHASE 03B – MÔ HÌNH DỮ LIỆU KẾ HOẠCH DẠY HỌC THEO TUẦN (SCHEMA V1)
// ==============================================================================
// - Tái sử dụng bảng `public.teacher_materials` với:
//   material_type = 'lesson_plan_weekly'
//   status IN ('draft', 'confirmed', 'archived')
// - Thiết kế có version (`schemaVersion: 1`), ID ổn định cho từng tiết (`periodId`)
//   và khóa liên kết (`linkedLessonPlanId`) tới giáo án chi tiết theo tiết.
// - Tương thích tái sử dụng dữ liệu cho các phân hệ PLUS ở Phase 04+.
// ==============================================================================

export type AcademicSemester = '1' | '2' | 'full_year';

export const ACADEMIC_SEMESTER_OPTIONS: Array<{ value: AcademicSemester; label: string }> = [
  { value: '1', label: 'Học kỳ I' },
  { value: '2', label: 'Học kỳ II' },
  { value: 'full_year', label: 'Cả năm / Ôn tập' },
];

export const WEEKLY_PLAN_LIMITS = {
  MIN_WEEK: 1,
  MAX_WEEK: 40,
  MIN_PERIODS_PER_WEEK: 1,
  MAX_PERIODS_PER_WEEK: 20,
  MIN_PERIOD_DURATION: 25,
  MAX_PERIOD_DURATION: 90,
  MAX_LESSONS_IN_WEEK: 15,
  MAX_TEXT_LENGTH: 2000,
  MAX_ACADEMIC_YEAR_LENGTH: 20,
} as const;

export interface WeeklyLessonInputItem {
  id: string;
  lessonTitle: string;
  periodCount: number;
  durationMinutes: number;
  focusContent: string;
  specialNotes: string;
}

export interface WeeklyLessonPlanGenerateInput {
  educationLevel: EducationLevel;
  grade: string;
  subject: string;
  textbookSeries: string;
  academicYear: string;
  semester: AcademicSemester;
  weekNumber: number;
  plannedPeriodCount: number;
  defaultPeriodDurationMinutes: number;
  lessons: WeeklyLessonInputItem[];
  requiredOutcomes: string;
  additionalNotes: string;
  detailLevel: LessonPlanDetailLevel;
  teachingMethod: LessonPlanTeachingMethod;
}

export interface WeeklyPeriodItem {
  /** ID ổn định độc lập với thứ tự mảng, dùng làm khóa liên kết sang giáo án tiết & PLUS */
  periodId: string;
  periodNumber: number;
  lessonTitle: string;
  learningObjectives: string[];
  expectedOutcomes: string[];
  teachingContent: string;
  teacherActivities: string;
  studentActivities: string;
  assessment: string;
  durationMinutes: number;
  additionalNotes: string;
  /** Tham chiếu ổn định bằng UUID sang bản ghi `lesson_plan_period` (nếu đã soạn giáo án chi tiết) */
  linkedLessonPlanId?: string | null;
  linkedLessonPlanTitle?: string | null;
}

export interface WeeklyLessonPlanContent {
  schemaVersion: 1;
  curriculumFramework: LessonPlanCurriculumFramework;
  curriculumNotice: string;
  missingSourceInfo: string[];
  educationLevel: EducationLevel;
  grade: string;
  subject: string;
  academicYear: string;
  semester: AcademicSemester;
  weekNumber: number;
  textbookSeries: string;
  /** Số tiết dự kiến giáo viên nhập – không tự ý ghi đè khi cảnh báo chênh lệch */
  plannedPeriodCount: number;
  weeklyObjectives: string[];
  weeklyPeriods: WeeklyPeriodItem[];
  requiredMaterials: string[];
  assessmentNotes: string;
  teacherNotes: string;
  /** Luôn để trống khi AI mới tạo – giáo viên tự ghi chép sau tuần dạy thực tế */
  postTeachingReflection: string;
}

export interface WeeklyLessonPlanMetadata {
  education_level: EducationLevel;
  grade: string;
  subject: string;
  textbook?: string;
  academic_year: string;
  semester: AcademicSemester;
  week_number: number;
  period_count: number;
  total_duration_minutes: number;
  detail_level?: LessonPlanDetailLevel;
  teaching_method?: LessonPlanTeachingMethod;
  curriculum_framework: LessonPlanCurriculumFramework;
  source_mode: 'ai_assisted' | 'manual';
  source_request_id?: string;
  ai_model?: string;
  schema_version: 1;
}

export interface TeacherWeeklyLessonPlanMaterial {
  id: string;
  ownerUserId: string;
  materialType: 'lesson_plan_weekly';
  title: string;
  content: WeeklyLessonPlanContent;
  status: LessonPlanMaterialStatus;
  metadata: WeeklyLessonPlanMetadata;
  createdAt: string;
  updatedAt: string;
  serverUpdatedAt?: string;
}

export type TeacherLessonMaterial =
  | TeacherLessonPlanMaterial
  | TeacherWeeklyLessonPlanMaterial;

export interface PeriodPrefillFromWeekly {
  sourceWeeklyMaterialId: string;
  sourceWeeklyTitle: string;
  sourcePeriodId: string;
  sourcePeriodNumber: number;
  prefillInput: Partial<LessonPlanGenerateInput>;
}

export function createStableId(prefix = 'per'): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `${prefix}-${crypto.randomUUID()}`;
    }
  } catch {
    // fallback below
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createEmptyWeeklyLessonInput(
  _index: number,
  defaultDuration = 45
): WeeklyLessonInputItem {
  return {
    id: createStableId('les'),
    lessonTitle: '',
    periodCount: 1,
    durationMinutes: defaultDuration,
    focusContent: '',
    specialNotes: '',
  };
}

export function createEmptyWeeklyPeriod(
  periodNumber: number,
  defaultDuration = 45
): WeeklyPeriodItem {
  return {
    periodId: createStableId('per'),
    periodNumber,
    lessonTitle: `Tiết ${periodNumber}`,
    learningObjectives: [],
    expectedOutcomes: [],
    teachingContent: '',
    teacherActivities: '',
    studentActivities: '',
    assessment: '',
    durationMinutes: defaultDuration,
    additionalNotes: '',
    linkedLessonPlanId: null,
    linkedLessonPlanTitle: null,
  };
}

export function getSemesterLabel(semester: AcademicSemester): string {
  switch (semester) {
    case '1':
      return 'Học kỳ I';
    case '2':
      return 'Học kỳ II';
    default:
      return 'Cả năm / Ôn tập';
  }
}

export interface WeeklyTimingConsistencyReport {
  plannedPeriods: number;
  actualPeriods: number;
  totalDurationMinutes: number;
  hasMismatch: boolean;
  warnings: string[];
}

/**
 * Kiểm tra nhất quán số tiết và thời lượng trong kế hoạch tuần (chỉ cảnh báo, không tự ghi đè số tiết GV nhập).
 */
export function evaluateWeeklyPlanTiming(
  content: Pick<WeeklyLessonPlanContent, 'plannedPeriodCount' | 'weeklyPeriods'>
): WeeklyTimingConsistencyReport {
  const warnings: string[] = [];
  const actualPeriods = content.weeklyPeriods.length;
  const plannedPeriods = Math.max(1, Number(content.plannedPeriodCount) || actualPeriods || 1);

  const totalDurationMinutes = content.weeklyPeriods.reduce(
    (sum, p) => sum + Math.max(0, Number(p.durationMinutes) || 0),
    0
  );

  if (actualPeriods !== plannedPeriods) {
    warnings.push(
      `Số tiết thực tế trong kế hoạch (${actualPeriods} tiết) đang khác với số tiết dự kiến giáo viên nhập (${plannedPeriods} tiết).`
    );
  }

  content.weeklyPeriods.forEach((p, idx) => {
    const dur = Number(p.durationMinutes) || 0;
    if (dur < WEEKLY_PLAN_LIMITS.MIN_PERIOD_DURATION || dur > WEEKLY_PLAN_LIMITS.MAX_PERIOD_DURATION) {
      warnings.push(
        `Tiết ${idx + 1} (${p.lessonTitle || 'Chưa đặt tên'}) có thời lượng ${dur} phút nằm ngoài khoảng thông thường (${WEEKLY_PLAN_LIMITS.MIN_PERIOD_DURATION}–${WEEKLY_PLAN_LIMITS.MAX_PERIOD_DURATION} phút).`
      );
    }
  });

  return {
    plannedPeriods,
    actualPeriods,
    totalDurationMinutes,
    hasMismatch: warnings.length > 0,
    warnings,
  };
}

export interface WeeklyPlanValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

export function validateWeeklyLessonPlanInput(
  input: Partial<WeeklyLessonPlanGenerateInput>
): WeeklyPlanValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (
    !input.educationLevel ||
    !['primary', 'lower_secondary', 'upper_secondary'].includes(input.educationLevel)
  ) {
    errors.push('Vui lòng chọn cấp học hợp lệ (Tiểu học, THCS hoặc THPT).');
  }

  const grade = String(input.grade || '').trim();
  if (!grade || !/^([1-9]|1[0-2])$/.test(grade)) {
    errors.push('Vui lòng chọn khối lớp hợp lệ (từ lớp 1 đến lớp 12).');
  } else if (input.educationLevel && !isGradeInEducationLevel(grade, input.educationLevel)) {
    errors.push(`Khối lớp ${grade} không thuộc cấp học đã chọn.`);
  }

  const subject = String(input.subject || '').trim();
  if (!subject) {
    errors.push('Vui lòng chọn môn học.');
  } else if (subject.length > 100) {
    errors.push('Tên môn học không được vượt quá 100 ký tự.');
  }

  const academicYear = String(input.academicYear || '').trim();
  if (!academicYear || academicYear.length > WEEKLY_PLAN_LIMITS.MAX_ACADEMIC_YEAR_LENGTH) {
    errors.push('Vui lòng nhập năm học hợp lệ (VD: 2025-2026).');
  }

  const weekNum = Number(input.weekNumber);
  if (
    !Number.isInteger(weekNum) ||
    weekNum < WEEKLY_PLAN_LIMITS.MIN_WEEK ||
    weekNum > WEEKLY_PLAN_LIMITS.MAX_WEEK
  ) {
    errors.push(`Tuần học phải là số nguyên từ ${WEEKLY_PLAN_LIMITS.MIN_WEEK} đến ${WEEKLY_PLAN_LIMITS.MAX_WEEK}.`);
  }

  const planned = Number(input.plannedPeriodCount);
  if (
    !Number.isInteger(planned) ||
    planned < WEEKLY_PLAN_LIMITS.MIN_PERIODS_PER_WEEK ||
    planned > WEEKLY_PLAN_LIMITS.MAX_PERIODS_PER_WEEK
  ) {
    errors.push(
      `Số tiết dự kiến trong tuần phải là số nguyên từ ${WEEKLY_PLAN_LIMITS.MIN_PERIODS_PER_WEEK} đến ${WEEKLY_PLAN_LIMITS.MAX_PERIODS_PER_WEEK}.`
    );
  }

  const lessons = Array.isArray(input.lessons) ? input.lessons : [];
  if (lessons.length === 0) {
    errors.push('Vui lòng thêm ít nhất 1 bài học vào danh sách bài học trong tuần.');
  } else if (lessons.length > WEEKLY_PLAN_LIMITS.MAX_LESSONS_IN_WEEK) {
    errors.push(`Danh sách bài học trong tuần tối đa ${WEEKLY_PLAN_LIMITS.MAX_LESSONS_IN_WEEK} mục.`);
  } else {
    let sumLessonPeriods = 0;
    lessons.forEach((item, idx) => {
      if (!String(item.lessonTitle || '').trim()) {
        errors.push(`Bài học số ${idx + 1} chưa nhập tên bài.`);
      }
      const pCount = Number(item.periodCount);
      if (!Number.isInteger(pCount) || pCount < 1 || pCount > 10) {
        errors.push(`Bài học số ${idx + 1} có số tiết không hợp lệ (1–10).`);
      } else {
        sumLessonPeriods += pCount;
      }
      const dur = Number(item.durationMinutes);
      if (
        !Number.isFinite(dur) ||
        dur < WEEKLY_PLAN_LIMITS.MIN_PERIOD_DURATION ||
        dur > WEEKLY_PLAN_LIMITS.MAX_PERIOD_DURATION
      ) {
        errors.push(
          `Bài học số ${idx + 1} có thời lượng tiết không hợp lệ (${WEEKLY_PLAN_LIMITS.MIN_PERIOD_DURATION}–${WEEKLY_PLAN_LIMITS.MAX_PERIOD_DURATION} phút).`
        );
      }
    });

    if (Number.isInteger(planned) && sumLessonPeriods > 0 && sumLessonPeriods !== planned) {
      warnings.push(
        `Tổng số tiết của các bài (${sumLessonPeriods} tiết) đang khác số tiết dự kiến trong tuần (${planned} tiết). Hệ thống giữ nguyên số liệu bạn nhập và sẽ cảnh báo khi biên soạn.`
      );
    }
  }

  if (String(input.requiredOutcomes || '').length > WEEKLY_PLAN_LIMITS.MAX_TEXT_LENGTH) {
    errors.push(`Yêu cầu cần đạt vượt quá giới hạn ${WEEKLY_PLAN_LIMITS.MAX_TEXT_LENGTH} ký tự.`);
  }
  if (String(input.additionalNotes || '').length > WEEKLY_PLAN_LIMITS.MAX_TEXT_LENGTH) {
    errors.push(`Ghi chú bổ sung vượt quá giới hạn ${WEEKLY_PLAN_LIMITS.MAX_TEXT_LENGTH} ký tự.`);
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

function toStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter((s) => s.length > 0);
}

/**
 * Chuẩn hóa & kiểm định JSON Kế hoạch dạy học theo tuần từ AI hoặc PostgreSQL.
 * Luôn tạo `periodId` ổn định và ép trống `postTeachingReflection` khi AI mới tạo.
 */
export function validateAndNormalizeWeeklyPlanContent(
  raw: unknown,
  fallbackInput?: Partial<WeeklyLessonPlanGenerateInput>,
  options?: { preservePostTeachingReflection?: boolean }
): { ok: true; data: WeeklyLessonPlanContent } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Dữ liệu kế hoạch tuần không phải đối tượng JSON hợp lệ.' };
  }

  const obj = raw as Record<string, unknown>;
  const rawPeriods = Array.isArray(obj.weeklyPeriods) ? obj.weeklyPeriods : [];
  if (rawPeriods.length === 0) {
    return { ok: false, error: 'Kế hoạch tuần thiếu danh sách chi tiết các tiết học.' };
  }

  const educationLevel: EducationLevel =
    obj.educationLevel === 'primary' ||
    obj.educationLevel === 'lower_secondary' ||
    obj.educationLevel === 'upper_secondary'
      ? obj.educationLevel
      : fallbackInput?.educationLevel || 'lower_secondary';

  const defaultDur =
    fallbackInput?.defaultPeriodDurationMinutes || getDefaultPeriodDuration(educationLevel);
  const framework = getCurriculumFrameworkForLevel(educationLevel);

  const seenIds = new Set<string>();
  const weeklyPeriods: WeeklyPeriodItem[] = rawPeriods
    .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
    .map((p, idx) => {
      let pid =
        typeof p.periodId === 'string' && p.periodId.trim().length >= 3
          ? p.periodId.trim()
          : createStableId('per');
      while (seenIds.has(pid)) {
        pid = createStableId('per');
      }
      seenIds.add(pid);

      return {
        periodId: pid,
        periodNumber: idx + 1,
        lessonTitle:
          typeof p.lessonTitle === 'string' && p.lessonTitle.trim()
            ? p.lessonTitle.trim()
            : `Tiết ${idx + 1}`,
        learningObjectives: toStringArray(p.learningObjectives),
        expectedOutcomes: toStringArray(p.expectedOutcomes),
        teachingContent: typeof p.teachingContent === 'string' ? p.teachingContent.trim() : '',
        teacherActivities:
          typeof p.teacherActivities === 'string' ? p.teacherActivities.trim() : '',
        studentActivities:
          typeof p.studentActivities === 'string' ? p.studentActivities.trim() : '',
        assessment: typeof p.assessment === 'string' ? p.assessment.trim() : '',
        durationMinutes: Math.max(1, Number(p.durationMinutes) || defaultDur),
        additionalNotes: typeof p.additionalNotes === 'string' ? p.additionalNotes.trim() : '',
        linkedLessonPlanId:
          typeof p.linkedLessonPlanId === 'string' && p.linkedLessonPlanId.trim()
            ? p.linkedLessonPlanId.trim()
            : null,
        linkedLessonPlanTitle:
          typeof p.linkedLessonPlanTitle === 'string' && p.linkedLessonPlanTitle.trim()
            ? p.linkedLessonPlanTitle.trim()
            : null,
      };
    });

  if (weeklyPeriods.length === 0) {
    return { ok: false, error: 'Không có tiết học hợp lệ nào trong kế hoạch tuần.' };
  }

  const semesterRaw = String(obj.semester || fallbackInput?.semester || '1');
  const semester: AcademicSemester =
    semesterRaw === '2' || semesterRaw === 'full_year' ? semesterRaw : '1';

  const defaultNotice =
    framework === 'cv_2345_primary'
      ? 'Bản dự thảo kế hoạch tuần tham khảo khung Tiểu học (CV 2345). Giáo viên cần đối chiếu phân phối chương trình thực tế của nhà trường trước khi giảng dạy.'
      : 'Bản dự thảo kế hoạch tuần tham khảo khung THCS/THPT (CV 5512). Giáo viên cần đối chiếu phân phối chương trình thực tế của nhà trường trước khi giảng dạy.';

  const normalized: WeeklyLessonPlanContent = {
    schemaVersion: 1,
    curriculumFramework: framework,
    curriculumNotice:
      typeof obj.curriculumNotice === 'string' && obj.curriculumNotice.trim()
        ? obj.curriculumNotice.trim()
        : defaultNotice,
    missingSourceInfo: toStringArray(obj.missingSourceInfo),
    educationLevel,
    grade:
      typeof obj.grade === 'string' && obj.grade.trim()
        ? obj.grade.trim()
        : String(fallbackInput?.grade || '6'),
    subject:
      typeof obj.subject === 'string' && obj.subject.trim()
        ? obj.subject.trim()
        : String(fallbackInput?.subject || ''),
    academicYear:
      typeof obj.academicYear === 'string' && obj.academicYear.trim()
        ? obj.academicYear.trim()
        : String(fallbackInput?.academicYear || getCurrentSchoolYear()),
    semester,
    weekNumber: Math.max(1, Number(obj.weekNumber || fallbackInput?.weekNumber || 1)),
    textbookSeries:
      typeof obj.textbookSeries === 'string'
        ? obj.textbookSeries.trim()
        : String(fallbackInput?.textbookSeries || ''),
    plannedPeriodCount: Math.max(
      1,
      Number(obj.plannedPeriodCount || fallbackInput?.plannedPeriodCount || weeklyPeriods.length)
    ),
    weeklyObjectives: toStringArray(obj.weeklyObjectives),
    weeklyPeriods,
    requiredMaterials: toStringArray(obj.requiredMaterials),
    assessmentNotes: typeof obj.assessmentNotes === 'string' ? obj.assessmentNotes.trim() : '',
    teacherNotes: typeof obj.teacherNotes === 'string' ? obj.teacherNotes.trim() : '',
    postTeachingReflection:
      options?.preservePostTeachingReflection && typeof obj.postTeachingReflection === 'string'
        ? obj.postTeachingReflection
        : '',
  };

  return { ok: true, data: normalized };
}

/**
 * Chuyển đổi 1 tiết trong Kế hoạch tuần sang dữ liệu điền sẵn cho Biểu mẫu giáo án theo tiết.
 * KHÔNG gọi AI tự động – giáo viên xem và chỉnh sửa trước khi quyết định gọi AI.
 */
export function buildPeriodPrefillFromWeeklyPeriod(
  weeklyMaterial: TeacherWeeklyLessonPlanMaterial,
  period: WeeklyPeriodItem
): PeriodPrefillFromWeekly {
  const { content } = weeklyMaterial;
  const combinedOutcomes = [
    ...period.expectedOutcomes,
    ...period.learningObjectives.filter((obj) => !period.expectedOutcomes.includes(obj)),
  ].join('\n');

  const notesParts = [
    period.teachingContent ? `Nội dung trọng tâm (từ kế hoạch tuần ${content.weekNumber}): ${period.teachingContent}` : '',
    period.additionalNotes ? `Ghi chú tiết học: ${period.additionalNotes}` : '',
  ].filter(Boolean);

  return {
    sourceWeeklyMaterialId: weeklyMaterial.id,
    sourceWeeklyTitle: weeklyMaterial.title,
    sourcePeriodId: period.periodId,
    sourcePeriodNumber: period.periodNumber,
    prefillInput: {
      educationLevel: content.educationLevel,
      grade: content.grade,
      subject: content.subject,
      lessonTitle: period.lessonTitle,
      textbookSeries: content.textbookSeries,
      periodCount: 1,
      periodDurationMinutes: period.durationMinutes,
      weekNumber: content.weekNumber,
      requiredOutcomes: combinedOutcomes,
      additionalNotes: notesParts.join('\n'),
    },
  };
}
