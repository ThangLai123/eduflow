import type { EducationLevel } from '../types';
import { isGradeInEducationLevel } from '../utils/educationLevelHelper';
import {
  getDefaultPeriodDuration,
  type LessonPlanMaterialStatus,
  type TeacherLessonPlanMaterial,
} from './lessonPlan';
import {
  createStableId,
  type TeacherWeeklyLessonPlanMaterial,
  type WeeklyPeriodItem,
} from './weeklyLessonPlan';

// ==============================================================================
// EDUFLOW V2 – PHASE 04A – MÔ HÌNH DỮ LIỆU TRỢ LÝ THUYẾT GIẢNG AI (GÓI PLUS)
// ==============================================================================
// - Lưu trữ trong `public.teacher_materials` với:
//   + material_type = 'lecture_content'
//   + status IN ('draft', 'confirmed', 'archived')
//   + feature_code = 'lecture.generate' (chỉ gói PLUS còn hiệu lực)
// - Hỗ trợ 2 nguồn đầu vào:
//   + Cách A: Từ giáo án đã lưu (Giáo án theo tiết hoặc 1 tiết cụ thể trong Kế hoạch tuần)
//   + Cách B: Nhập thông tin bài học thủ công
// - Bảo toàn snapshot nguồn gọn nhẹ và ID ổn định (`sectionId`, `exampleId`) độc lập chỉ số mảng.
// ==============================================================================

export type LectureTeachingStyle =
  | 'concise_clear'
  | 'step_by_step'
  | 'inquiry_based'
  | 'real_world'
  | 'theory_and_examples';

export type LectureDetailLevel = 'concise' | 'standard' | 'detailed';

export type LectureDurationMode = 'from_lesson' | 'custom';

export type LectureSourceMode = 'saved_lesson_plan' | 'manual';

export const LECTURE_TEACHING_STYLE_OPTIONS: Array<{
  value: LectureTeachingStyle;
  label: string;
  hint: string;
}> = [
  {
    value: 'concise_clear',
    label: 'Ngắn gọn, dễ hiểu',
    hint: 'Diễn đạt mạch lạc, súc tích, tập trung ý cốt lõi',
  },
  {
    value: 'step_by_step',
    label: 'Giải thích từng bước',
    hint: 'Phân rã khái niệm tuần tự từ dễ đến khó',
  },
  {
    value: 'inquiry_based',
    label: 'Gợi mở, đặt vấn đề',
    hint: 'Dẫn dắt bằng câu hỏi và tình huống khám phá',
  },
  {
    value: 'real_world',
    label: 'Liên hệ thực tế',
    hint: 'Gắn kiến thức với đời sống và ứng dụng gần gũi',
  },
  {
    value: 'theory_and_examples',
    label: 'Kết hợp lý thuyết và ví dụ',
    hint: 'Cân đối giữa định nghĩa, quy tắc và ví dụ mẫu',
  },
];

export const LECTURE_DETAIL_LEVEL_OPTIONS: Array<{
  value: LectureDetailLevel;
  label: string;
  hint: string;
}> = [
  { value: 'concise', label: 'Tóm tắt', hint: 'Dàn ý lời giảng cô đọng để theo dõi nhanh' },
  { value: 'standard', label: 'Tiêu chuẩn', hint: 'Đầy đủ lời dẫn, ví dụ và tương tác vừa phải' },
  { value: 'detailed', label: 'Chi tiết', hint: 'Kịch bản lời nói, phân tích bước giải và lưu ý kỹ' },
];

export const LECTURE_LIMITS = {
  MIN_TITLE_LENGTH: 2,
  MAX_TITLE_LENGTH: 200,
  MAX_TEXTBOOK_LENGTH: 120,
  MAX_OBJECTIVES_LENGTH: 2500,
  MAX_FOCUS_CONTENT_LENGTH: 3500,
  MAX_ADDITIONAL_NOTES_LENGTH: 2000,
  MAX_SNAPSHOT_TEXT_LENGTH: 3500,
  MIN_DURATION_MINUTES: 10,
  MAX_DURATION_MINUTES: 180,
  MAX_SECTIONS: 15,
} as const;

export interface LecturePresentationOptions {
  includeExamples: boolean;
  includeRealWorldSituations: boolean;
  includeInteractiveActivities: boolean;
  includeTransitionScripts: boolean;
}

export interface LectureSourceSnapshot {
  lessonTitle: string;
  subject: string;
  grade: string;
  educationLevel: EducationLevel;
  textbookSeries: string;
  durationMinutes: number;
  objectivesSummary: string;
  requiredOutcomesSummary: string;
  contentAndActivitiesSummary: string;
}

export interface LectureSourceReference {
  sourceMode: LectureSourceMode;
  sourceMaterialId: string | null;
  sourceType: 'lesson_plan_period' | 'lesson_plan_weekly' | null;
  /** Nếu nguồn là kế hoạch tuần, lưu periodId ổn định của đúng tiết đã chọn */
  sourcePeriodId: string | null;
  sourcePeriodNumber: number | null;
  sourceTitle: string | null;
  sourceUpdatedAt: string | null;
  snapshot: LectureSourceSnapshot | null;
}

export interface LectureGenerateInput {
  sourceMode: LectureSourceMode;
  sourceMaterialId?: string | null;
  sourceType?: 'lesson_plan_period' | 'lesson_plan_weekly' | null;
  sourcePeriodId?: string | null;
  educationLevel: EducationLevel;
  grade: string;
  subject: string;
  lessonTitle: string;
  textbookSeries: string;
  objectives: string;
  focusContent: string;
  durationMode: LectureDurationMode;
  durationMinutes: number;
  teachingStyle: LectureTeachingStyle;
  detailLevel: LectureDetailLevel;
  presentationOptions: LecturePresentationOptions;
  additionalNotes: string;
}

export interface LectureGeneralInfo {
  lectureTitle: string;
  subject: string;
  grade: string;
  educationLevel: EducationLevel;
  textbookSeries: string;
  durationMinutes: number;
  teachingStyle: LectureTeachingStyle;
  detailLevel: LectureDetailLevel;
  learningObjectives: string[];
  sourceReference: LectureSourceReference;
}

export interface LectureOpening {
  greetingAndIntro: string;
  hookSituation: string;
  priorKnowledgeReview: string[];
  teacherGoalStatement: string;
  leadInScript: string;
  durationMinutes: number;
}

export interface LectureExampleItem {
  /** ID ổn định cho từng ví dụ */
  exampleId: string;
  title: string;
  problemOrSituation: string;
  solutionOrExplanation: string;
  deliverySteps: string;
}

export interface LectureInteractionSuggestion {
  thinkingScenario: string;
  teacherFacilitation: string;
  shortClassActivity: string;
  expectedStudentResponses: string;
}

export interface LectureKnowledgeSection {
  /** ID ổn định độc lập chỉ số mảng – bắt buộc giữ nguyên khi đổi thứ tự */
  sectionId: string;
  title: string;
  durationMinutes: number;
  coreKnowledge: string[];
  explanationContent: string;
  suggestedTeacherScript: string;
  illustrativeExamples: LectureExampleItem[];
  exampleDeliveryGuide: string;
  commonMisconceptions: string[];
  interactionSuggestion: LectureInteractionSuggestion;
  transitionToNext: string;
}

export interface LectureClosing {
  knowledgeSummary: string[];
  keyTakeaways: string[];
  closingScript: string;
  nextStepSuggestion: string;
  teacherNotes: string;
  durationMinutes: number;
}

export interface StructuredLectureContent {
  schemaVersion: 1;
  pedagogicalNotice: string;
  missingSourceInfo: string[];
  generalInfo: LectureGeneralInfo;
  opening: LectureOpening;
  sections: LectureKnowledgeSection[];
  closing: LectureClosing;
}

export interface LectureMaterialMetadata {
  education_level: EducationLevel;
  grade: string;
  subject: string;
  textbook?: string;
  duration_minutes: number;
  teaching_style: LectureTeachingStyle;
  detail_level: LectureDetailLevel;
  section_count: number;
  source_mode: LectureSourceMode;
  source_material_id?: string | null;
  source_material_type?: 'lesson_plan_period' | 'lesson_plan_weekly' | null;
  source_period_id?: string | null;
  source_period_number?: number | null;
  source_title?: string | null;
  source_updated_at?: string | null;
  source_request_id?: string;
  duplicated_from_id?: string;
  ai_model?: string;
  schema_version: 1;
}

export interface TeacherLectureMaterial {
  id: string;
  ownerUserId: string;
  materialType: 'lecture_content';
  title: string;
  content: StructuredLectureContent;
  status: LessonPlanMaterialStatus;
  metadata: LectureMaterialMetadata;
  createdAt: string;
  updatedAt: string;
  serverUpdatedAt?: string;
}

export interface ExtractedLecturePrefill {
  sourceReference: LectureSourceReference;
  educationLevel: EducationLevel;
  grade: string;
  subject: string;
  lessonTitle: string;
  textbookSeries: string;
  durationMinutes: number;
  objectives: string;
  focusContent: string;
}

function truncateSafe(text: string, maxLen: number): string {
  const cleaned = String(text || '').trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 3).trim()}...`;
}

export function getLectureTeachingStyleLabel(style: LectureTeachingStyle): string {
  return (
    LECTURE_TEACHING_STYLE_OPTIONS.find((opt) => opt.value === style)?.label ||
    'Kết hợp lý thuyết và ví dụ'
  );
}

export function getLectureDetailLevelLabel(level: LectureDetailLevel): string {
  return LECTURE_DETAIL_LEVEL_OPTIONS.find((opt) => opt.value === level)?.label || 'Tiêu chuẩn';
}

export function createEmptyLectureExample(index = 0): LectureExampleItem {
  return {
    exampleId: createStableId('ex'),
    title: `Ví dụ ${index + 1}`,
    problemOrSituation: '',
    solutionOrExplanation: '',
    deliverySteps: '',
  };
}

export function createEmptyLectureSection(index = 0): LectureKnowledgeSection {
  return {
    sectionId: createStableId('sec'),
    title: `Phần ${index + 1}: Nội dung kiến thức mới`,
    durationMinutes: 10,
    coreKnowledge: [],
    explanationContent: '',
    suggestedTeacherScript: '',
    illustrativeExamples: [createEmptyLectureExample(0)],
    exampleDeliveryGuide: '',
    commonMisconceptions: [],
    interactionSuggestion: {
      thinkingScenario: '',
      teacherFacilitation: '',
      shortClassActivity: '',
      expectedStudentResponses: '',
    },
    transitionToNext: '',
  };
}

export function duplicateLectureSectionItem(
  section: LectureKnowledgeSection
): LectureKnowledgeSection {
  return {
    ...JSON.parse(JSON.stringify(section)),
    sectionId: createStableId('sec'),
    title: `${section.title.replace(/\s*\(Bản sao\)\s*$/i, '').trim()} (Bản sao)`,
    illustrativeExamples: section.illustrativeExamples.map((ex) => ({
      ...ex,
      exampleId: createStableId('ex'),
    })),
  };
}

/**
 * Trích xuất thông tin điền sẵn từ Giáo án theo tiết đã lưu (KHÔNG sửa bản gốc, KHÔNG gọi AI).
 */
export function extractLecturePrefillFromPeriodPlan(
  material: TeacherLessonPlanMaterial
): ExtractedLecturePrefill {
  const { content } = material;
  const g = content.generalInfo;
  const totalMinutes = Math.max(
    LECTURE_LIMITS.MIN_DURATION_MINUTES,
    Math.min(
      LECTURE_LIMITS.MAX_DURATION_MINUTES,
      (Number(g.periodCount) || 1) *
        (Number(g.periodDurationMinutes) || getDefaultPeriodDuration(g.educationLevel))
    )
  );

  const objectivesLines = [
    ...content.objectives.knowledge,
    ...content.objectives.requiredOutcomes,
  ].filter(Boolean);

  const objectivesText = truncateSafe(
    objectivesLines.join('\n'),
    LECTURE_LIMITS.MAX_OBJECTIVES_LENGTH
  );

  const activitiesSummary = content.activities
    .map(
      (act, idx) =>
        `${idx + 1}. ${act.title} (${act.durationMinutes} phút): ${[act.objective, act.content, act.teacherActivities]
          .filter(Boolean)
          .join(' — ')}`
    )
    .join('\n');

  const focusContent = truncateSafe(
    activitiesSummary,
    LECTURE_LIMITS.MAX_FOCUS_CONTENT_LENGTH
  );

  const snapshot: LectureSourceSnapshot = {
    lessonTitle: g.lessonTitle || material.title,
    subject: g.subject,
    grade: g.grade,
    educationLevel: g.educationLevel,
    textbookSeries: g.textbookSeries || '',
    durationMinutes: totalMinutes,
    objectivesSummary: truncateSafe(content.objectives.knowledge.join('; '), 900),
    requiredOutcomesSummary: truncateSafe(content.objectives.requiredOutcomes.join('; '), 900),
    contentAndActivitiesSummary: truncateSafe(activitiesSummary, 1600),
  };

  return {
    sourceReference: {
      sourceMode: 'saved_lesson_plan',
      sourceMaterialId: material.id,
      sourceType: 'lesson_plan_period',
      sourcePeriodId: null,
      sourcePeriodNumber: null,
      sourceTitle: material.title,
      sourceUpdatedAt: material.updatedAt,
      snapshot,
    },
    educationLevel: g.educationLevel,
    grade: g.grade,
    subject: g.subject,
    lessonTitle: g.lessonTitle || material.title,
    textbookSeries: g.textbookSeries || '',
    durationMinutes: totalMinutes,
    objectives: objectivesText,
    focusContent,
  };
}

/**
 * Trích xuất thông tin điền sẵn từ ĐÚNG 1 TIẾT được chọn trong Kế hoạch tuần.
 * TUYỆT ĐỐI không gộp cả tuần khi giáo viên chọn một tiết.
 */
export function extractLecturePrefillFromWeeklyPeriod(
  weeklyMaterial: TeacherWeeklyLessonPlanMaterial,
  periodId: string
): { ok: true; data: ExtractedLecturePrefill } | { ok: false; error: string } {
  const { content } = weeklyMaterial;
  const targetPeriod: WeeklyPeriodItem | undefined = content.weeklyPeriods.find(
    (p) => p.periodId === periodId
  );

  if (!targetPeriod) {
    return {
      ok: false,
      error: 'Không tìm thấy tiết học được chọn trong kế hoạch dạy học theo tuần.',
    };
  }

  const durationMinutes = Math.max(
    LECTURE_LIMITS.MIN_DURATION_MINUTES,
    Math.min(
      LECTURE_LIMITS.MAX_DURATION_MINUTES,
      Number(targetPeriod.durationMinutes) || getDefaultPeriodDuration(content.educationLevel)
    )
  );

  const objectivesLines = [
    ...targetPeriod.learningObjectives,
    ...targetPeriod.expectedOutcomes.filter((o) => !targetPeriod.learningObjectives.includes(o)),
  ].filter(Boolean);

  const focusParts = [
    targetPeriod.teachingContent ? `Nội dung trọng tâm: ${targetPeriod.teachingContent}` : '',
    targetPeriod.teacherActivities ? `Hoạt động giáo viên: ${targetPeriod.teacherActivities}` : '',
    targetPeriod.studentActivities ? `Hoạt động học sinh: ${targetPeriod.studentActivities}` : '',
    targetPeriod.assessment ? `Đánh giá dự kiến: ${targetPeriod.assessment}` : '',
  ].filter(Boolean);

  const snapshot: LectureSourceSnapshot = {
    lessonTitle: targetPeriod.lessonTitle,
    subject: content.subject,
    grade: content.grade,
    educationLevel: content.educationLevel,
    textbookSeries: content.textbookSeries || '',
    durationMinutes,
    objectivesSummary: truncateSafe(targetPeriod.learningObjectives.join('; '), 900),
    requiredOutcomesSummary: truncateSafe(targetPeriod.expectedOutcomes.join('; '), 900),
    contentAndActivitiesSummary: truncateSafe(focusParts.join('\n'), 1600),
  };

  return {
    ok: true,
    data: {
      sourceReference: {
        sourceMode: 'saved_lesson_plan',
        sourceMaterialId: weeklyMaterial.id,
        sourceType: 'lesson_plan_weekly',
        sourcePeriodId: targetPeriod.periodId,
        sourcePeriodNumber: targetPeriod.periodNumber,
        sourceTitle: `${weeklyMaterial.title} — Tiết ${targetPeriod.periodNumber}: ${targetPeriod.lessonTitle}`,
        sourceUpdatedAt: weeklyMaterial.updatedAt,
        snapshot,
      },
      educationLevel: content.educationLevel,
      grade: content.grade,
      subject: content.subject,
      lessonTitle: targetPeriod.lessonTitle,
      textbookSeries: content.textbookSeries || '',
      durationMinutes,
      objectives: truncateSafe(objectivesLines.join('\n'), LECTURE_LIMITS.MAX_OBJECTIVES_LENGTH),
      focusContent: truncateSafe(focusParts.join('\n'), LECTURE_LIMITS.MAX_FOCUS_CONTENT_LENGTH),
    },
  };
}

export interface LectureInputValidationResult {
  valid: boolean;
  errors: string[];
}

export function validateLectureGenerateInput(
  input: Partial<LectureGenerateInput>
): LectureInputValidationResult {
  const errors: string[] = [];

  if (input.sourceMode === 'saved_lesson_plan') {
    if (!input.sourceMaterialId || !String(input.sourceMaterialId).trim()) {
      errors.push('Vui lòng chọn một giáo án nguồn từ Kho giáo án của tôi.');
    }
    if (
      input.sourceType === 'lesson_plan_weekly' &&
      (!input.sourcePeriodId || !String(input.sourcePeriodId).trim())
    ) {
      errors.push('Với Kế hoạch dạy học theo tuần, vui lòng chọn cụ thể 1 tiết học cần soạn bài thuyết giảng.');
    }
  }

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
    errors.push('Vui lòng chọn hoặc nhập môn học.');
  } else if (subject.length > 100) {
    errors.push('Tên môn học không được vượt quá 100 ký tự.');
  }

  const lessonTitle = String(input.lessonTitle || '').trim();
  if (lessonTitle.length < LECTURE_LIMITS.MIN_TITLE_LENGTH) {
    errors.push('Vui lòng nhập tên bài học / chủ đề thuyết giảng (tối thiểu 2 ký tự).');
  } else if (lessonTitle.length > LECTURE_LIMITS.MAX_TITLE_LENGTH) {
    errors.push(`Tên bài học không được vượt quá ${LECTURE_LIMITS.MAX_TITLE_LENGTH} ký tự.`);
  }

  const textbook = String(input.textbookSeries || '').trim();
  if (textbook.length > LECTURE_LIMITS.MAX_TEXTBOOK_LENGTH) {
    errors.push(`Tên bộ sách không được vượt quá ${LECTURE_LIMITS.MAX_TEXTBOOK_LENGTH} ký tự.`);
  }

  const duration = Number(input.durationMinutes);
  if (
    !Number.isFinite(duration) ||
    duration < LECTURE_LIMITS.MIN_DURATION_MINUTES ||
    duration > LECTURE_LIMITS.MAX_DURATION_MINUTES
  ) {
    errors.push(
      `Thời lượng bài thuyết giảng phải từ ${LECTURE_LIMITS.MIN_DURATION_MINUTES} đến ${LECTURE_LIMITS.MAX_DURATION_MINUTES} phút.`
    );
  }

  if (String(input.objectives || '').length > LECTURE_LIMITS.MAX_OBJECTIVES_LENGTH) {
    errors.push(
      `Mục tiêu bài giảng vượt quá giới hạn ${LECTURE_LIMITS.MAX_OBJECTIVES_LENGTH} ký tự.`
    );
  }

  if (String(input.focusContent || '').length > LECTURE_LIMITS.MAX_FOCUS_CONTENT_LENGTH) {
    errors.push(
      `Nội dung trọng tâm vượt quá giới hạn ${LECTURE_LIMITS.MAX_FOCUS_CONTENT_LENGTH} ký tự.`
    );
  }

  if (String(input.additionalNotes || '').length > LECTURE_LIMITS.MAX_ADDITIONAL_NOTES_LENGTH) {
    errors.push(
      `Yêu cầu bổ sung vượt quá giới hạn ${LECTURE_LIMITS.MAX_ADDITIONAL_NOTES_LENGTH} ký tự.`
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
 * Thẩm định & chuẩn hóa JSON bài thuyết giảng từ AI hoặc PostgreSQL.
 * Đảm bảo ID ổn định (`sectionId`, `exampleId`) không trùng lặp và đầy đủ cấu trúc 6 khối.
 */
export function validateAndNormalizeLectureContent(
  raw: unknown,
  fallbackInput?: Partial<LectureGenerateInput>,
  fallbackSourceRef?: LectureSourceReference
): { ok: true; data: StructuredLectureContent } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Dữ liệu bài thuyết giảng không phải đối tượng JSON hợp lệ.' };
  }

  const obj = raw as Record<string, unknown>;
  const rawSections = Array.isArray(obj.sections) ? obj.sections : [];
  if (rawSections.length === 0) {
    return { ok: false, error: 'Nội dung bài thuyết giảng thiếu danh sách các phần kiến thức.' };
  }

  const rawGeneral = (obj.generalInfo && typeof obj.generalInfo === 'object'
    ? obj.generalInfo
    : {}) as Record<string, unknown>;
  const rawOpening = (obj.opening && typeof obj.opening === 'object'
    ? obj.opening
    : {}) as Record<string, unknown>;
  const rawClosing = (obj.closing && typeof obj.closing === 'object'
    ? obj.closing
    : {}) as Record<string, unknown>;

  const educationLevel: EducationLevel =
    rawGeneral.educationLevel === 'primary' ||
    rawGeneral.educationLevel === 'lower_secondary' ||
    rawGeneral.educationLevel === 'upper_secondary'
      ? rawGeneral.educationLevel
      : fallbackInput?.educationLevel || 'lower_secondary';

  const styleRaw = String(rawGeneral.teachingStyle || fallbackInput?.teachingStyle || 'theory_and_examples');
  const teachingStyle: LectureTeachingStyle =
    styleRaw === 'concise_clear' ||
    styleRaw === 'step_by_step' ||
    styleRaw === 'inquiry_based' ||
    styleRaw === 'real_world' ||
    styleRaw === 'theory_and_examples'
      ? styleRaw
      : 'theory_and_examples';

  const detailRaw = String(rawGeneral.detailLevel || fallbackInput?.detailLevel || 'standard');
  const detailLevel: LectureDetailLevel =
    detailRaw === 'concise' || detailRaw === 'standard' || detailRaw === 'detailed'
      ? detailRaw
      : 'standard';

  const seenSectionIds = new Set<string>();
  const seenExampleIds = new Set<string>();

  const sections: LectureKnowledgeSection[] = rawSections
    .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
    .slice(0, LECTURE_LIMITS.MAX_SECTIONS)
    .map((s, idx) => {
      let sid =
        typeof s.sectionId === 'string' && s.sectionId.trim().length >= 3
          ? s.sectionId.trim()
          : createStableId('sec');
      while (seenSectionIds.has(sid)) {
        sid = createStableId('sec');
      }
      seenSectionIds.add(sid);

      const rawExamples = Array.isArray(s.illustrativeExamples) ? s.illustrativeExamples : [];
      const examples: LectureExampleItem[] = rawExamples
        .filter((ex): ex is Record<string, unknown> => Boolean(ex && typeof ex === 'object'))
        .map((ex, exIdx) => {
          let eid =
            typeof ex.exampleId === 'string' && ex.exampleId.trim().length >= 3
              ? ex.exampleId.trim()
              : createStableId('ex');
          while (seenExampleIds.has(eid)) {
            eid = createStableId('ex');
          }
          seenExampleIds.add(eid);

          return {
            exampleId: eid,
            title:
              typeof ex.title === 'string' && ex.title.trim()
                ? ex.title.trim()
                : `Ví dụ ${exIdx + 1}`,
            problemOrSituation:
              typeof ex.problemOrSituation === 'string' ? ex.problemOrSituation.trim() : '',
            solutionOrExplanation:
              typeof ex.solutionOrExplanation === 'string' ? ex.solutionOrExplanation.trim() : '',
            deliverySteps:
              typeof ex.deliverySteps === 'string' ? ex.deliverySteps.trim() : '',
          };
        });

      const rawInter = (s.interactionSuggestion && typeof s.interactionSuggestion === 'object'
        ? s.interactionSuggestion
        : {}) as Record<string, unknown>;

      return {
        sectionId: sid,
        title:
          typeof s.title === 'string' && s.title.trim()
            ? s.title.trim()
            : `Phần ${idx + 1}`,
        durationMinutes: Math.max(1, Number(s.durationMinutes) || 10),
        coreKnowledge: toStringArray(s.coreKnowledge),
        explanationContent:
          typeof s.explanationContent === 'string' ? s.explanationContent.trim() : '',
        suggestedTeacherScript:
          typeof s.suggestedTeacherScript === 'string' ? s.suggestedTeacherScript.trim() : '',
        illustrativeExamples: examples,
        exampleDeliveryGuide:
          typeof s.exampleDeliveryGuide === 'string' ? s.exampleDeliveryGuide.trim() : '',
        commonMisconceptions: toStringArray(s.commonMisconceptions),
        interactionSuggestion: {
          thinkingScenario:
            typeof rawInter.thinkingScenario === 'string' ? rawInter.thinkingScenario.trim() : '',
          teacherFacilitation:
            typeof rawInter.teacherFacilitation === 'string'
              ? rawInter.teacherFacilitation.trim()
              : '',
          shortClassActivity:
            typeof rawInter.shortClassActivity === 'string'
              ? rawInter.shortClassActivity.trim()
              : '',
          expectedStudentResponses:
            typeof rawInter.expectedStudentResponses === 'string'
              ? rawInter.expectedStudentResponses.trim()
              : '',
        },
        transitionToNext:
          typeof s.transitionToNext === 'string' ? s.transitionToNext.trim() : '',
      };
    });

  if (sections.length === 0) {
    return { ok: false, error: 'Không có phần kiến thức hợp lệ nào trong nội dung bài thuyết giảng.' };
  }

  const rawSourceRef = (rawGeneral.sourceReference && typeof rawGeneral.sourceReference === 'object'
    ? rawGeneral.sourceReference
    : null) as Record<string, unknown> | null;

  const resolvedSourceRef: LectureSourceReference = fallbackSourceRef
    ? fallbackSourceRef
    : rawSourceRef
    ? {
        sourceMode:
          rawSourceRef.sourceMode === 'saved_lesson_plan' ? 'saved_lesson_plan' : 'manual',
        sourceMaterialId:
          typeof rawSourceRef.sourceMaterialId === 'string' && rawSourceRef.sourceMaterialId.trim()
            ? rawSourceRef.sourceMaterialId.trim()
            : null,
        sourceType:
          rawSourceRef.sourceType === 'lesson_plan_period' ||
          rawSourceRef.sourceType === 'lesson_plan_weekly'
            ? rawSourceRef.sourceType
            : null,
        sourcePeriodId:
          typeof rawSourceRef.sourcePeriodId === 'string' && rawSourceRef.sourcePeriodId.trim()
            ? rawSourceRef.sourcePeriodId.trim()
            : null,
        sourcePeriodNumber:
          typeof rawSourceRef.sourcePeriodNumber === 'number'
            ? rawSourceRef.sourcePeriodNumber
            : null,
        sourceTitle:
          typeof rawSourceRef.sourceTitle === 'string' && rawSourceRef.sourceTitle.trim()
            ? rawSourceRef.sourceTitle.trim()
            : null,
        sourceUpdatedAt:
          typeof rawSourceRef.sourceUpdatedAt === 'string' && rawSourceRef.sourceUpdatedAt.trim()
            ? rawSourceRef.sourceUpdatedAt.trim()
            : null,
        snapshot:
          rawSourceRef.snapshot && typeof rawSourceRef.snapshot === 'object'
            ? (rawSourceRef.snapshot as LectureSourceSnapshot)
            : null,
      }
    : {
        sourceMode: fallbackInput?.sourceMode || 'manual',
        sourceMaterialId: fallbackInput?.sourceMaterialId || null,
        sourceType: fallbackInput?.sourceType || null,
        sourcePeriodId: fallbackInput?.sourcePeriodId || null,
        sourcePeriodNumber: null,
        sourceTitle: null,
        sourceUpdatedAt: null,
        snapshot: null,
      };

  const totalDefaultDuration =
    Number(rawGeneral.durationMinutes) ||
    Number(fallbackInput?.durationMinutes) ||
    getDefaultPeriodDuration(educationLevel);

  const normalized: StructuredLectureContent = {
    schemaVersion: 1,
    pedagogicalNotice:
      typeof obj.pedagogicalNotice === 'string' && obj.pedagogicalNotice.trim()
        ? obj.pedagogicalNotice.trim()
        : 'Nội dung thuyết giảng do AI gợi ý hỗ trợ chuẩn bị bài dạy. Giáo viên vui lòng kiểm tra kiến thức, phép tính, dẫn chứng và điều chỉnh phù hợp với học sinh trước khi đứng lớp.',
    missingSourceInfo: toStringArray(obj.missingSourceInfo),
    generalInfo: {
      lectureTitle:
        typeof rawGeneral.lectureTitle === 'string' && rawGeneral.lectureTitle.trim()
          ? rawGeneral.lectureTitle.trim()
          : String(fallbackInput?.lessonTitle || '').trim() || 'Bài thuyết giảng',
      subject:
        typeof rawGeneral.subject === 'string' && rawGeneral.subject.trim()
          ? rawGeneral.subject.trim()
          : String(fallbackInput?.subject || '').trim(),
      grade:
        typeof rawGeneral.grade === 'string' && rawGeneral.grade.trim()
          ? rawGeneral.grade.trim()
          : String(fallbackInput?.grade || '6').trim(),
      educationLevel,
      textbookSeries:
        typeof rawGeneral.textbookSeries === 'string'
          ? rawGeneral.textbookSeries.trim()
          : String(fallbackInput?.textbookSeries || '').trim(),
      durationMinutes: Math.max(LECTURE_LIMITS.MIN_DURATION_MINUTES, totalDefaultDuration),
      teachingStyle,
      detailLevel,
      learningObjectives: toStringArray(rawGeneral.learningObjectives),
      sourceReference: resolvedSourceRef,
    },
    opening: {
      greetingAndIntro:
        typeof rawOpening.greetingAndIntro === 'string' ? rawOpening.greetingAndIntro.trim() : '',
      hookSituation:
        typeof rawOpening.hookSituation === 'string' ? rawOpening.hookSituation.trim() : '',
      priorKnowledgeReview: toStringArray(rawOpening.priorKnowledgeReview),
      teacherGoalStatement:
        typeof rawOpening.teacherGoalStatement === 'string'
          ? rawOpening.teacherGoalStatement.trim()
          : '',
      leadInScript:
        typeof rawOpening.leadInScript === 'string' ? rawOpening.leadInScript.trim() : '',
      durationMinutes: Math.max(1, Number(rawOpening.durationMinutes) || 5),
    },
    sections,
    closing: {
      knowledgeSummary: toStringArray(rawClosing.knowledgeSummary),
      keyTakeaways: toStringArray(rawClosing.keyTakeaways),
      closingScript:
        typeof rawClosing.closingScript === 'string' ? rawClosing.closingScript.trim() : '',
      nextStepSuggestion:
        typeof rawClosing.nextStepSuggestion === 'string'
          ? rawClosing.nextStepSuggestion.trim()
          : '',
      teacherNotes:
        typeof rawClosing.teacherNotes === 'string' ? rawClosing.teacherNotes.trim() : '',
      durationMinutes: Math.max(1, Number(rawClosing.durationMinutes) || 5),
    },
  };

  return { ok: true, data: normalized };
}

/**
 * Định dạng 1 phần kiến thức thành văn bản thuần dễ đọc để giáo viên sao chép nhanh.
 */
export function formatLectureSectionPlainText(
  section: LectureKnowledgeSection,
  index: number
): string {
  const lines: string[] = [
    `PHẦN ${index + 1}: ${section.title.toUpperCase()} (${section.durationMinutes} phút)`,
  ];
  if (section.coreKnowledge.length > 0) {
    lines.push('• Kiến thức trọng tâm:');
    section.coreKnowledge.forEach((k) => lines.push(`  - ${k}`));
  }
  if (section.explanationContent) {
    lines.push(`• Giải thích kiến thức:\n${section.explanationContent}`);
  }
  if (section.suggestedTeacherScript) {
    lines.push(`• Lời dẫn thuyết giảng gợi ý:\n"${section.suggestedTeacherScript}"`);
  }
  if (section.illustrativeExamples.length > 0) {
    lines.push('• Ví dụ minh họa:');
    section.illustrativeExamples.forEach((ex, i) => {
      lines.push(`  [${i + 1}] ${ex.title}: ${ex.problemOrSituation}`);
      if (ex.solutionOrExplanation) lines.push(`      Giải thích: ${ex.solutionOrExplanation}`);
      if (ex.deliverySteps) lines.push(`      Cách triển khai: ${ex.deliverySteps}`);
    });
  }
  if (section.exampleDeliveryGuide) {
    lines.push(`• Hướng dẫn triển khai ví dụ: ${section.exampleDeliveryGuide}`);
  }
  if (section.commonMisconceptions.length > 0) {
    lines.push('• Lưu ý / Lỗi học sinh thường gặp:');
    section.commonMisconceptions.forEach((m) => lines.push(`  - ${m}`));
  }
  const inter = section.interactionSuggestion;
  if (inter.thinkingScenario || inter.shortClassActivity) {
    lines.push('• Tương tác trên lớp:');
    if (inter.thinkingScenario) lines.push(`  - Tình huống suy nghĩ: ${inter.thinkingScenario}`);
    if (inter.teacherFacilitation) lines.push(`  - Cách gợi mở: ${inter.teacherFacilitation}`);
    if (inter.shortClassActivity) lines.push(`  - Hoạt động ngắn: ${inter.shortClassActivity}`);
    if (inter.expectedStudentResponses) {
      lines.push(`  - Dự kiến phản hồi HS: ${inter.expectedStudentResponses}`);
    }
  }
  if (section.transitionToNext) {
    lines.push(`• Chuyển tiếp sang phần sau: "${section.transitionToNext}"`);
  }
  return lines.join('\n');
}

/**
 * Định dạng toàn bộ bài thuyết giảng thành văn bản thuần sạch sẽ để sao chép toàn bài.
 */
export function formatFullLecturePlainText(material: TeacherLectureMaterial): string {
  const { content } = material;
  const g = content.generalInfo;
  const blocks: string[] = [
    `BÀI THUYẾT GIẢNG: ${material.title.toUpperCase()}`,
    `Môn: ${g.subject} | Lớp ${g.grade} | Thời lượng: ${g.durationMinutes} phút`,
    `Phong cách: ${getLectureTeachingStyleLabel(g.teachingStyle)} | Mức độ: ${getLectureDetailLevelLabel(g.detailLevel)}`,
  ];

  if (g.learningObjectives.length > 0) {
    blocks.push(
      `MỤC TIÊU CẦN ĐẠT:\n${g.learningObjectives.map((o) => `- ${o}`).join('\n')}`
    );
  }

  const op = content.opening;
  blocks.push(
    [
      `I. MỞ ĐẦU BÀI GIẢNG (${op.durationMinutes} phút)`,
      op.greetingAndIntro ? `• Lời giới thiệu: ${op.greetingAndIntro}` : '',
      op.hookSituation ? `• Tình huống gợi mở: ${op.hookSituation}` : '',
      op.priorKnowledgeReview.length > 0
        ? `• Kiến thức nhắc lại:\n${op.priorKnowledgeReview.map((r) => `  - ${r}`).join('\n')}`
        : '',
      op.teacherGoalStatement ? `• Mục tiêu truyền đạt: ${op.teacherGoalStatement}` : '',
      op.leadInScript ? `• Dẫn vào bài mới: "${op.leadInScript}"` : '',
    ]
      .filter(Boolean)
      .join('\n')
  );

  content.sections.forEach((sec, idx) => {
    blocks.push(formatLectureSectionPlainText(sec, idx));
  });

  const cl = content.closing;
  blocks.push(
    [
      `TỔNG KẾT & KẾT THÚC BÀI GIẢNG (${cl.durationMinutes} phút)`,
      cl.knowledgeSummary.length > 0
        ? `• Tóm tắt kiến thức:\n${cl.knowledgeSummary.map((s) => `  - ${s}`).join('\n')}`
        : '',
      cl.keyTakeaways.length > 0
        ? `• Ghi nhớ trọng tâm:\n${cl.keyTakeaways.map((k) => `  - ${k}`).join('\n')}`
        : '',
      cl.closingScript ? `• Lời kết: "${cl.closingScript}"` : '',
      cl.nextStepSuggestion ? `• Chuyển sang luyện tập / bài tiếp theo: ${cl.nextStepSuggestion}` : '',
      cl.teacherNotes ? `• Lưu ý cho giáo viên: ${cl.teacherNotes}` : '',
    ]
      .filter(Boolean)
      .join('\n')
  );

  blocks.push(`Lưu ý: ${content.pedagogicalNotice}`);
  return blocks.join('\n\n----------------------------------------\n\n');
}
