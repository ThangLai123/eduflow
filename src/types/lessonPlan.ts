import type { EducationLevel } from '../types';
import { isGradeInEducationLevel } from '../utils/educationLevelHelper';

// ==============================================================================
// EDUFLOW V2 – PHASE 03A – MÔ HÌNH DỮ LIỆU GIÁO ÁN THEO TIẾT (SCHEMA VERSION 1)
// ==============================================================================
// - Khớp 100% ràng buộc cột của bảng `public.teacher_materials`:
//   material_type = 'lesson_plan_period'
//   status IN ('draft', 'confirmed', 'archived')
// - Hỗ trợ phân biệt cấu trúc theo cấp học Việt Nam:
//   + Tiểu học: tham khảo Công văn 2345/BGDĐT-GDTH
//   + THCS & THPT: tham khảo Công văn 5512/BGDĐT-GDTrH
// ==============================================================================

export type LessonPlanCurriculumFramework = 'cv_2345_primary' | 'cv_5512_secondary';

export type LessonPlanDetailLevel = 'concise' | 'standard' | 'detailed';

export type LessonPlanTeachingMethod =
  | 'individual'
  | 'group'
  | 'discussion'
  | 'practice'
  | 'blended';

/** Khớp chính xác CHECK constraint hiện hành của public.teacher_materials */
export type LessonPlanMaterialStatus = 'draft' | 'confirmed' | 'archived';

export type LessonPlanActivityStage =
  | 'warm_up'
  | 'knowledge_formation'
  | 'practice'
  | 'application'
  | 'custom';

export const TEXTBOOK_SERIES_OPTIONS = [
  'Kết nối tri thức với cuộc sống',
  'Chân trời sáng tạo',
  'Cánh Diều',
  'Cùng khám phá',
  'Không theo bộ sách cụ thể',
  'Khác (Tự nhập)',
] as const;

export const DETAIL_LEVEL_OPTIONS: Array<{
  value: LessonPlanDetailLevel;
  label: string;
  hint: string;
}> = [
  { value: 'concise', label: 'Ngắn gọn', hint: 'Trọng tâm, súc tích, dễ theo dõi trên lớp' },
  { value: 'standard', label: 'Đầy đủ', hint: 'Cân bằng giữa mục tiêu, hoạt động và đánh giá' },
  { value: 'detailed', label: 'Chi tiết', hint: 'Gợi ý rõ lời dẫn, câu hỏi gợi mở và sản phẩm học tập' },
];

export const TEACHING_METHOD_OPTIONS: Array<{
  value: LessonPlanTeachingMethod;
  label: string;
}> = [
  { value: 'blended', label: 'Kết hợp linh hoạt' },
  { value: 'group', label: 'Hoạt động nhóm' },
  { value: 'discussion', label: 'Thảo luận – vấn đáp' },
  { value: 'practice', label: 'Thực hành – luyện tập' },
  { value: 'individual', label: 'Làm việc cá nhân' },
];

export const LESSON_PLAN_LIMITS = {
  MIN_TITLE_LENGTH: 2,
  MAX_TITLE_LENGTH: 200,
  MAX_TEXTBOOK_LENGTH: 120,
  MAX_REQUIRED_OUTCOMES_LENGTH: 2000,
  MAX_ADDITIONAL_NOTES_LENGTH: 2000,
  MIN_PERIODS: 1,
  MAX_PERIODS: 6,
  MIN_DURATION_MINUTES: 25,
  MAX_DURATION_MINUTES: 90,
} as const;

export interface LessonPlanGenerateInput {
  educationLevel: EducationLevel;
  grade: string;
  subject: string;
  lessonTitle: string;
  textbookSeries: string;
  periodCount: number;
  periodDurationMinutes: number;
  weekNumber?: number | null;
  teachingDate?: string;
  requiredOutcomes: string;
  additionalNotes: string;
  detailLevel: LessonPlanDetailLevel;
  teachingMethod: LessonPlanTeachingMethod;
  includeInteractiveQuestions: boolean;
  includeConsolidationExercises: boolean;
}

export interface LessonPlanGeneralInfo {
  lessonTitle: string;
  subject: string;
  educationLevel: EducationLevel;
  grade: string;
  textbookSeries: string;
  periodCount: number;
  periodDurationMinutes: number;
  teachingDate: string;
}

export interface LessonPlanObjectives {
  knowledge: string[];
  requiredOutcomes: string[];
  generalCompetencies: string[];
  specificCompetencies: string[];
  qualities: string[];
}

export interface LessonPlanEquipment {
  teacherEquipment: string[];
  referenceMaterials: string[];
  studentMaterials: string[];
  practicalTools: string[];
  note: string;
}

export interface LessonPlanActivity {
  id: string;
  stageKey: LessonPlanActivityStage;
  title: string;
  durationMinutes: number;
  objective: string;
  content: string;
  teacherActivities: string;
  studentActivities: string;
  guidingQuestions: string[];
  expectedProduct: string;
  assessmentMethod: string;
}

export interface LessonPlanCheckQuestion {
  id: string;
  question: string;
  suggestedAnswer: string;
}

export interface LessonPlanAssessment {
  checkQuestions: LessonPlanCheckQuestion[];
  criteria: string[];
  expectedTeacherFeedback: string;
}

export interface StructuredLessonPlanContent {
  schemaVersion: 1;
  curriculumFramework: LessonPlanCurriculumFramework;
  curriculumNotice: string;
  missingSourceInfo: string[];
  generalInfo: LessonPlanGeneralInfo;
  objectives: LessonPlanObjectives;
  equipmentAndMaterials: LessonPlanEquipment;
  activities: LessonPlanActivity[];
  assessment: LessonPlanAssessment;
  /** Phần 6: Luôn để trống khi AI mới tạo – chỉ dành cho giáo viên tự ghi sau tiết dạy thực tế */
  postLessonReflection: string;
}

export interface LessonPlanMaterialMetadata {
  education_level: EducationLevel;
  grade: string;
  subject: string;
  textbook?: string;
  period_count: number;
  period_duration_minutes: number;
  week_number?: number | null;
  detail_level?: LessonPlanDetailLevel;
  teaching_method?: LessonPlanTeachingMethod;
  curriculum_framework: LessonPlanCurriculumFramework;
  source_mode: 'ai_assisted' | 'manual';
  source_request_id?: string;
  ai_model?: string;
  schema_version: 1;
}

export interface TeacherLessonPlanMaterial {
  id: string;
  ownerUserId: string;
  materialType: 'lesson_plan_period';
  title: string;
  content: StructuredLessonPlanContent;
  status: LessonPlanMaterialStatus;
  metadata: LessonPlanMaterialMetadata;
  createdAt: string;
  updatedAt: string;
  serverUpdatedAt?: string;
}

export function getCurriculumFrameworkForLevel(
  level: EducationLevel
): LessonPlanCurriculumFramework {
  return level === 'primary' ? 'cv_2345_primary' : 'cv_5512_secondary';
}

export function getCurriculumFrameworkLabel(framework: LessonPlanCurriculumFramework): string {
  return framework === 'cv_2345_primary'
    ? 'Khung tham khảo Tiểu học (CV 2345/BGDĐT-GDTH)'
    : 'Khung tham khảo THCS/THPT (CV 5512/BGDĐT-GDTrH)';
}

export function getDefaultPeriodDuration(level: EducationLevel): number {
  return level === 'primary' ? 35 : 45;
}

export function createEmptyActivity(index: number): LessonPlanActivity {
  return {
    id: `act-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`,
    stageKey: 'custom',
    title: `Hoạt động ${index + 1}`,
    durationMinutes: 10,
    objective: '',
    content: '',
    teacherActivities: '',
    studentActivities: '',
    guidingQuestions: [],
    expectedProduct: '',
    assessmentMethod: '',
  };
}

export interface LessonPlanInputValidationResult {
  valid: boolean;
  errors: string[];
}

export function validateLessonPlanInput(
  input: Partial<LessonPlanGenerateInput>
): LessonPlanInputValidationResult {
  const errors: string[] = [];

  if (
    !input.educationLevel ||
    !['primary', 'lower_secondary', 'upper_secondary'].includes(input.educationLevel)
  ) {
    errors.push('Vui lòng chọn cấp học hợp lệ (Tiểu học, THCS hoặc THPT).');
  }

  const grade = String(input.grade || '').trim();
  if (!grade || !/^([1-9]|1[0-2])$/.test(grade)) {
    errors.push('Vui lòng chọn khối lớp hợp lệ (từ lớp 1 đến lớp 12).');
  } else if (
    input.educationLevel &&
    !isGradeInEducationLevel(grade, input.educationLevel)
  ) {
    errors.push(`Khối lớp ${grade} không thuộc cấp học đã chọn.`);
  }

  const subject = String(input.subject || '').trim();
  if (!subject) {
    errors.push('Vui lòng chọn hoặc nhập môn học.');
  } else if (subject.length > 100) {
    errors.push('Tên môn học không được vượt quá 100 ký tự.');
  }

  const lessonTitle = String(input.lessonTitle || '').trim();
  if (lessonTitle.length < LESSON_PLAN_LIMITS.MIN_TITLE_LENGTH) {
    errors.push('Vui lòng nhập tên bài học (tối thiểu 2 ký tự).');
  } else if (lessonTitle.length > LESSON_PLAN_LIMITS.MAX_TITLE_LENGTH) {
    errors.push(`Tên bài học không được vượt quá ${LESSON_PLAN_LIMITS.MAX_TITLE_LENGTH} ký tự.`);
  }

  const textbook = String(input.textbookSeries || '').trim();
  if (textbook.length > LESSON_PLAN_LIMITS.MAX_TEXTBOOK_LENGTH) {
    errors.push(`Tên bộ sách giáo khoa không được vượt quá ${LESSON_PLAN_LIMITS.MAX_TEXTBOOK_LENGTH} ký tự.`);
  }

  const periods = Number(input.periodCount);
  if (
    !Number.isInteger(periods) ||
    periods < LESSON_PLAN_LIMITS.MIN_PERIODS ||
    periods > LESSON_PLAN_LIMITS.MAX_PERIODS
  ) {
    errors.push(`Số tiết phải là số nguyên từ ${LESSON_PLAN_LIMITS.MIN_PERIODS} đến ${LESSON_PLAN_LIMITS.MAX_PERIODS}.`);
  }

  const duration = Number(input.periodDurationMinutes);
  if (
    !Number.isFinite(duration) ||
    duration < LESSON_PLAN_LIMITS.MIN_DURATION_MINUTES ||
    duration > LESSON_PLAN_LIMITS.MAX_DURATION_MINUTES
  ) {
    errors.push(
      `Thời lượng một tiết phải từ ${LESSON_PLAN_LIMITS.MIN_DURATION_MINUTES} đến ${LESSON_PLAN_LIMITS.MAX_DURATION_MINUTES} phút.`
    );
  }

  const requiredOutcomes = String(input.requiredOutcomes || '');
  if (requiredOutcomes.length > LESSON_PLAN_LIMITS.MAX_REQUIRED_OUTCOMES_LENGTH) {
    errors.push(
      `Yêu cầu cần đạt vượt quá giới hạn ${LESSON_PLAN_LIMITS.MAX_REQUIRED_OUTCOMES_LENGTH} ký tự.`
    );
  }

  const additionalNotes = String(input.additionalNotes || '');
  if (additionalNotes.length > LESSON_PLAN_LIMITS.MAX_ADDITIONAL_NOTES_LENGTH) {
    errors.push(
      `Thông tin bổ sung vượt quá giới hạn ${LESSON_PLAN_LIMITS.MAX_ADDITIONAL_NOTES_LENGTH} ký tự.`
    );
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

function toStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter((s) => s.length > 0);
}

/**
 * Chuẩn hóa và thẩm định JSON giáo án trả về từ AI hoặc tải lên từ PostgreSQL.
 * Luôn đảm bảo đủ 6 phần cấu trúc và KHÔNG cho AI tự bịa phần Điều chỉnh sau bài dạy.
 */
export function validateAndNormalizeLessonPlanContent(
  raw: unknown,
  fallbackInput?: Partial<LessonPlanGenerateInput>,
  options?: { preservePostLessonReflection?: boolean }
): { ok: true; data: StructuredLessonPlanContent } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Nội dung giáo án trả về không phải đối tượng JSON hợp lệ.' };
  }

  const obj = raw as Record<string, unknown>;
  const rawGeneral = (obj.generalInfo && typeof obj.generalInfo === 'object'
    ? obj.generalInfo
    : {}) as Record<string, unknown>;
  const rawObjectives = (obj.objectives && typeof obj.objectives === 'object'
    ? obj.objectives
    : {}) as Record<string, unknown>;
  const rawEquipment = (obj.equipmentAndMaterials && typeof obj.equipmentAndMaterials === 'object'
    ? obj.equipmentAndMaterials
    : {}) as Record<string, unknown>;
  const rawAssessment = (obj.assessment && typeof obj.assessment === 'object'
    ? obj.assessment
    : {}) as Record<string, unknown>;

  const rawActivities = Array.isArray(obj.activities) ? obj.activities : [];
  if (rawActivities.length === 0) {
    return { ok: false, error: 'Nội dung giáo án thiếu tiến trình các hoạt động dạy học.' };
  }

  const educationLevel: EducationLevel =
    rawGeneral.educationLevel === 'primary' ||
    rawGeneral.educationLevel === 'lower_secondary' ||
    rawGeneral.educationLevel === 'upper_secondary'
      ? rawGeneral.educationLevel
      : fallbackInput?.educationLevel || 'lower_secondary';

  const framework = getCurriculumFrameworkForLevel(educationLevel);

  const activities: LessonPlanActivity[] = rawActivities
    .filter((a): a is Record<string, unknown> => Boolean(a && typeof a === 'object'))
    .map((a, idx) => {
      const stageRaw = String(a.stageKey || '');
      const stageKey: LessonPlanActivityStage =
        stageRaw === 'warm_up' ||
        stageRaw === 'knowledge_formation' ||
        stageRaw === 'practice' ||
        stageRaw === 'application' ||
        stageRaw === 'custom'
          ? stageRaw
          : idx === 0
          ? 'warm_up'
          : idx === 1
          ? 'knowledge_formation'
          : idx === 2
          ? 'practice'
          : idx === 3
          ? 'application'
          : 'custom';

      return {
        id: typeof a.id === 'string' && a.id.trim() ? a.id.trim() : `act-${idx + 1}`,
        stageKey,
        title: typeof a.title === 'string' && a.title.trim() ? a.title.trim() : `Hoạt động ${idx + 1}`,
        durationMinutes: Math.max(1, Number(a.durationMinutes) || 10),
        objective: typeof a.objective === 'string' ? a.objective.trim() : '',
        content: typeof a.content === 'string' ? a.content.trim() : '',
        teacherActivities: typeof a.teacherActivities === 'string' ? a.teacherActivities.trim() : '',
        studentActivities: typeof a.studentActivities === 'string' ? a.studentActivities.trim() : '',
        guidingQuestions: toStringArray(a.guidingQuestions),
        expectedProduct: typeof a.expectedProduct === 'string' ? a.expectedProduct.trim() : '',
        assessmentMethod: typeof a.assessmentMethod === 'string' ? a.assessmentMethod.trim() : '',
      };
    });

  if (activities.length === 0) {
    return { ok: false, error: 'Không có hoạt động dạy học hợp lệ nào trong kết quả trả về.' };
  }

  const rawCheckQuestions = Array.isArray(rawAssessment.checkQuestions)
    ? rawAssessment.checkQuestions
    : [];

  const checkQuestions: LessonPlanCheckQuestion[] = rawCheckQuestions
    .filter((q): q is Record<string, unknown> => Boolean(q && typeof q === 'object'))
    .map((q, idx) => ({
      id: typeof q.id === 'string' && q.id.trim() ? q.id.trim() : `chk-${idx + 1}`,
      question: typeof q.question === 'string' ? q.question.trim() : '',
      suggestedAnswer: typeof q.suggestedAnswer === 'string' ? q.suggestedAnswer.trim() : '',
    }))
    .filter((q) => q.question.length > 0);

  const defaultNotice =
    framework === 'cv_2345_primary'
      ? 'Bản dự thảo AI tham khảo cấu trúc Kế hoạch bài dạy Tiểu học (CV 2345/BGDĐT-GDTH). Giáo viên cần rà soát, đối chiếu chương trình/SGK thực tế trước khi giảng dạy.'
      : 'Bản dự thảo AI tham khảo cấu trúc Kế hoạch bài dạy THCS/THPT (CV 5512/BGDĐT-GDTrH). Giáo viên cần rà soát, đối chiếu chương trình/SGK thực tế trước khi giảng dạy.';

  const normalized: StructuredLessonPlanContent = {
    schemaVersion: 1,
    curriculumFramework: framework,
    curriculumNotice:
      typeof obj.curriculumNotice === 'string' && obj.curriculumNotice.trim()
        ? obj.curriculumNotice.trim()
        : defaultNotice,
    missingSourceInfo: toStringArray(obj.missingSourceInfo),
    generalInfo: {
      lessonTitle:
        typeof rawGeneral.lessonTitle === 'string' && rawGeneral.lessonTitle.trim()
          ? rawGeneral.lessonTitle.trim()
          : String(fallbackInput?.lessonTitle || '').trim() || 'Kế hoạch bài dạy',
      subject:
        typeof rawGeneral.subject === 'string' && rawGeneral.subject.trim()
          ? rawGeneral.subject.trim()
          : String(fallbackInput?.subject || '').trim(),
      educationLevel,
      grade:
        typeof rawGeneral.grade === 'string' && rawGeneral.grade.trim()
          ? rawGeneral.grade.trim()
          : String(fallbackInput?.grade || '').trim(),
      textbookSeries:
        typeof rawGeneral.textbookSeries === 'string'
          ? rawGeneral.textbookSeries.trim()
          : String(fallbackInput?.textbookSeries || '').trim(),
      periodCount: Math.max(1, Number(rawGeneral.periodCount || fallbackInput?.periodCount || 1)),
      periodDurationMinutes: Math.max(
        25,
        Number(
          rawGeneral.periodDurationMinutes ||
            fallbackInput?.periodDurationMinutes ||
            getDefaultPeriodDuration(educationLevel)
        )
      ),
      teachingDate:
        typeof rawGeneral.teachingDate === 'string'
          ? rawGeneral.teachingDate.trim()
          : String(fallbackInput?.teachingDate || '').trim(),
    },
    objectives: {
      knowledge: toStringArray(rawObjectives.knowledge),
      requiredOutcomes: toStringArray(rawObjectives.requiredOutcomes),
      generalCompetencies: toStringArray(rawObjectives.generalCompetencies),
      specificCompetencies: toStringArray(rawObjectives.specificCompetencies),
      qualities: toStringArray(rawObjectives.qualities),
    },
    equipmentAndMaterials: {
      teacherEquipment: toStringArray(rawEquipment.teacherEquipment),
      referenceMaterials: toStringArray(rawEquipment.referenceMaterials),
      studentMaterials: toStringArray(rawEquipment.studentMaterials),
      practicalTools: toStringArray(rawEquipment.practicalTools),
      note:
        typeof rawEquipment.note === 'string' && rawEquipment.note.trim()
          ? rawEquipment.note.trim()
          : 'Gợi ý thiết bị/học liệu mang tính tham khảo; giáo viên điều chỉnh theo điều kiện thực tế của nhà trường.',
    },
    activities,
    assessment: {
      checkQuestions,
      criteria: toStringArray(rawAssessment.criteria),
      expectedTeacherFeedback:
        typeof rawAssessment.expectedTeacherFeedback === 'string'
          ? rawAssessment.expectedTeacherFeedback.trim()
          : '',
    },
    // Khi mới sinh từ AI (preservePostLessonReflection = false): luôn để trống để tránh AI giả lập tiết dạy đã diễn ra
    postLessonReflection:
      options?.preservePostLessonReflection && typeof obj.postLessonReflection === 'string'
        ? obj.postLessonReflection
        : '',
  };

  return { ok: true, data: normalized };
}
