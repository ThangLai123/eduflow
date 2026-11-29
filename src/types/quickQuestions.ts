import type { EducationLevel } from '../types';
import type { LessonPlanMaterialStatus, TeacherLessonPlanMaterial } from './lessonPlan';
import type { TeacherLectureMaterial } from './lectureContent';
import { createStableId, type TeacherWeeklyLessonPlanMaterial } from './weeklyLessonPlan';

export const QUICK_QUESTION_MAX_COUNT = 30;
export const QUICK_QUESTION_DEFAULT_COUNT = 5;

export type QuickQuestionPurpose =
  | 'warm_up'
  | 'review_previous'
  | 'in_class_check'
  | 'consolidation'
  | 'revision';

export type QuickQuestionType =
  | 'oral'
  | 'mcq'
  | 'true_false'
  | 'short_answer'
  | 'open_ended';

export type QuickQuestionRequestedType = QuickQuestionType | 'mixed';

export type CognitiveLevel = 'recognition' | 'understanding' | 'application';
export type CognitiveLevelSelection = CognitiveLevel | 'mixed';

export type QuickQuestionSourceMode =
  | 'from_lesson_plan'
  | 'from_weekly_plan'
  | 'from_lecture'
  | 'manual_input';

export interface WeeklyPeriodSummaryRef {
  key: string;
  periodNumber?: number;
  lessonTitle: string;
}

export interface QuickQuestionSourceReference {
  sourceMode: QuickQuestionSourceMode;
  lessonPlanId?: string;
  lessonPlanTitle?: string;
  weeklyPlanId?: string;
  weeklyPlanTitle?: string;
  weeklyPeriodKeys?: string[];
  weeklyPeriodSummaries?: WeeklyPeriodSummaryRef[];
  lectureId?: string;
  lectureTitle?: string;
  lectureScope?: 'full' | 'sections';
  sectionIds?: string[];
  sectionTitles?: string[];
}

export interface QuickQuestionBase {
  id: string;
  orderIndex: number;
  cognitiveLevel: CognitiveLevel;
  prompt: string;
  explanation: string;
  hint?: string;
  teacherNote?: string;
  estimatedSeconds?: number;
  sourceSectionId?: string;
}

export interface OralQuickQuestionItem extends QuickQuestionBase {
  type: 'oral';
  expectedAnswer: string;
  followUpPrompt?: string;
}

export interface McqQuickQuestionItem extends QuickQuestionBase {
  type: 'mcq';
  options: [string, string, string, string];
  correctOptionIndex: 0 | 1 | 2 | 3;
  correctAnswer: 'A' | 'B' | 'C' | 'D';
}

export interface TrueFalseQuickQuestionItem extends QuickQuestionBase {
  type: 'true_false';
  correctAnswer: 'true' | 'false';
}

export interface ShortAnswerQuickQuestionItem extends QuickQuestionBase {
  type: 'short_answer';
  correctAnswer: string;
  acceptableAnswers: string[];
  unitOrCondition?: string;
}

export interface OpenEndedQuickQuestionItem extends QuickQuestionBase {
  type: 'open_ended';
  keyPoints: string[];
  sampleResponse: string;
}

export type QuickQuestionItem =
  | OralQuickQuestionItem
  | McqQuickQuestionItem
  | TrueFalseQuickQuestionItem
  | ShortAnswerQuickQuestionItem
  | OpenEndedQuickQuestionItem;

export interface CognitiveDistribution {
  recognition: number;
  understanding: number;
  application: number;
}

export interface QuickQuestionGenerateInput {
  sourceMode: QuickQuestionSourceMode;
  sourceReference?: QuickQuestionSourceReference;
  educationLevel: EducationLevel;
  grade: string;
  subject: string;
  textbookSeries: string;
  lessonTitle: string;
  previousLessonTitle?: string;
  purpose: QuickQuestionPurpose;
  questionType: QuickQuestionRequestedType;
  questionCount: number;
  cognitiveLevel: CognitiveLevelSelection;
  cognitiveDistribution?: CognitiveDistribution;
  keyContentSummary?: string;
  additionalNotes?: string;
}

export interface QuickQuestionRegenerateOneInput {
  materialId: string;
  questionId: string;
  currentQuestion: QuickQuestionItem;
  lessonTitle: string;
  subject: string;
  grade: string;
  educationLevel: EducationLevel;
  purpose: QuickQuestionPurpose;
  desiredType?: QuickQuestionType;
  desiredCognitiveLevel?: CognitiveLevel;
  instruction?: string;
  keyContentSummary?: string;
}

export interface StructuredQuickQuestionsContent {
  schemaVersion: '1.0';
  title: string;
  educationLevel: EducationLevel;
  grade: string;
  subject: string;
  textbookSeries: string;
  lessonTitle: string;
  previousLessonTitle?: string;
  purpose: QuickQuestionPurpose;
  requestedQuestionType: QuickQuestionRequestedType;
  requestedCognitiveLevel: CognitiveLevelSelection;
  sourceReference: QuickQuestionSourceReference;
  teacherSummary?: string;
  questions: QuickQuestionItem[];
}

export interface QuickQuestionsMetadata {
  source_request_id?: string;
  ai_model?: string;
  source_mode?: QuickQuestionSourceMode;
  purpose?: QuickQuestionPurpose;
  requested_question_type?: QuickQuestionRequestedType;
  cognitive_level?: CognitiveLevelSelection;
  source_lesson_plan_id?: string;
  source_weekly_plan_id?: string;
  source_lecture_id?: string;
  source_section_ids?: string[];
  question_count?: number;
  duplicated_from_id?: string;
  regenerated_question_ids?: string[];
  [key: string]: unknown;
}

export interface TeacherQuickQuestionsMaterial {
  id: string;
  owner_user_id: string;
  material_type: 'quick_questions';
  title: string;
  education_level: EducationLevel | null;
  grade: string | null;
  subject: string | null;
  textbook_series: string | null;
  lesson_title: string | null;
  week_number: number | null;
  duration_minutes: number | null;
  status: LessonPlanMaterialStatus;
  structured_content: StructuredQuickQuestionsContent;
  plain_text: string | null;
  metadata: QuickQuestionsMetadata;
  created_at: string;
  updated_at: string;
}

export interface QuickQuestionPurposeMeta {
  value: QuickQuestionPurpose;
  label: string;
  shortLabel: string;
  description: string;
  defaultCount: number;
}

export const QUICK_QUESTION_PURPOSE_META: Record<QuickQuestionPurpose, QuickQuestionPurposeMeta> = {
  warm_up: {
    value: 'warm_up',
    label: 'Khởi động đầu tiết',
    shortLabel: 'Khởi động',
    description: 'Gợi mở hứng thú, kết nối trải nghiệm thực tế và kiến thức nền trước khi vào bài mới.',
    defaultCount: 3,
  },
  review_previous: {
    value: 'review_previous',
    label: 'Kiểm tra bài cũ',
    shortLabel: 'Kiểm tra bài cũ',
    description: 'Tập trung kiểm tra kiến thức bài học trước đó, tách biệt với nội dung bài mới.',
    defaultCount: 4,
  },
  in_class_check: {
    value: 'in_class_check',
    label: 'Hỏi đáp trong bài',
    shortLabel: 'Hỏi đáp trong bài',
    description: 'Kiểm tra nhanh mức độ hiểu bài ngay giữa tiết theo từng phần kiến thức.',
    defaultCount: 5,
  },
  consolidation: {
    value: 'consolidation',
    label: 'Củng cố cuối tiết',
    shortLabel: 'Củng cố',
    description: 'Hệ thống hóa trọng tâm bài học và vận dụng nhanh trước khi kết thúc tiết.',
    defaultCount: 5,
  },
  revision: {
    value: 'revision',
    label: 'Ôn tập / Luyện tập',
    shortLabel: 'Ôn tập',
    description: 'Tổng hợp nhiều mức độ nhận thức để ôn tập chương, chủ đề hoặc chuẩn bị kiểm tra.',
    defaultCount: 10,
  },
};

export const QUICK_QUESTION_TYPE_META: Record<
  QuickQuestionRequestedType,
  { value: QuickQuestionRequestedType; label: string; description: string }
> = {
  mixed: {
    value: 'mixed',
    label: 'Kết hợp đa dạng',
    description: 'Phối hợp trắc nghiệm, hỏi đáp miệng, đúng/sai, trả lời ngắn và câu hỏi mở.',
  },
  oral: {
    value: 'oral',
    label: 'Hỏi đáp miệng',
    description: 'Câu hỏi vấn đáp nhanh kèm đáp án mong đợi và câu hỏi gợi mở tiếp.',
  },
  mcq: {
    value: 'mcq',
    label: 'Trắc nghiệm 4 lựa chọn',
    description: '4 phương án A, B, C, D với đúng 1 đáp án chính xác và giải thích ngắn.',
  },
  true_false: {
    value: 'true_false',
    label: 'Đúng / Sai',
    description: 'Phát biểu ngắn giúp học sinh phản xạ nhanh Đúng hoặc Sai và giải thích vì sao.',
  },
  short_answer: {
    value: 'short_answer',
    label: 'Trả lời ngắn',
    description: 'Đáp án ngắn gọn kèm các biến thể chấp nhận được và đơn vị/điều kiện.',
  },
  open_ended: {
    value: 'open_ended',
    label: 'Câu hỏi mở',
    description: 'Khuyến khích học sinh lập luận, nêu quan điểm theo các ý chính cần đạt.',
  },
};

export const COGNITIVE_LEVEL_META: Record<
  CognitiveLevelSelection,
  { value: CognitiveLevelSelection; label: string; badgeClass: string }
> = {
  mixed: {
    value: 'mixed',
    label: 'Phân bổ kết hợp',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  recognition: {
    value: 'recognition',
    label: 'Nhận biết',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  understanding: {
    value: 'understanding',
    label: 'Thông hiểu',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  application: {
    value: 'application',
    label: 'Vận dụng',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
};

export const QUICK_QUESTION_SOURCE_META: Record<
  QuickQuestionSourceMode,
  { value: QuickQuestionSourceMode; label: string; description: string }
> = {
  from_lesson_plan: {
    value: 'from_lesson_plan',
    label: 'Từ giáo án theo tiết',
    description: 'Lấy mục tiêu, kiến thức trọng tâm và tiến trình dạy học từ giáo án đã lưu.',
  },
  from_weekly_plan: {
    value: 'from_weekly_plan',
    label: 'Từ kế hoạch dạy học tuần',
    description: 'Chọn một hoặc nhiều tiết cụ thể trong kế hoạch tuần.',
  },
  from_lecture: {
    value: 'from_lecture',
    label: 'Từ bài thuyết giảng AI',
    description: 'Tạo câu hỏi cho toàn bộ bài giảng hoặc chọn đúng các mục kiến thức cần hỏi.',
  },
  manual_input: {
    value: 'manual_input',
    label: 'Nhập thông tin bài học thủ công',
    description: 'Tự nhập tên bài, nội dung trọng tâm và ghi chú lớp học.',
  },
};

export const QUICK_QUESTION_OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

export function computeDefaultCognitiveDistribution(
  count: number,
  level: CognitiveLevelSelection
): CognitiveDistribution {
  const safeCount = Math.max(1, Math.min(QUICK_QUESTION_MAX_COUNT, Math.round(count || 1)));
  if (level === 'recognition') {
    return { recognition: safeCount, understanding: 0, application: 0 };
  }
  if (level === 'understanding') {
    return { recognition: 0, understanding: safeCount, application: 0 };
  }
  if (level === 'application') {
    return { recognition: 0, understanding: 0, application: safeCount };
  }

  const recognition = Math.max(1, Math.round(safeCount * 0.4));
  const application = safeCount >= 3 ? Math.max(1, Math.floor(safeCount * 0.25)) : 0;
  const understanding = Math.max(0, safeCount - recognition - application);
  const overflow = recognition + understanding + application - safeCount;
  return {
    recognition: Math.max(0, recognition - Math.max(0, overflow)),
    understanding,
    application,
  };
}

export function validateQuickQuestionInput(input: QuickQuestionGenerateInput): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  if (!input.lessonTitle.trim()) {
    errors.push('Vui lòng nhập tên bài học hoặc chọn nguồn bài học.');
  }
  if (!input.subject.trim()) {
    errors.push('Vui lòng nhập môn học.');
  }
  if (!input.grade.trim()) {
    errors.push('Vui lòng nhập khối lớp.');
  }
  if (
    !Number.isInteger(input.questionCount) ||
    input.questionCount < 1 ||
    input.questionCount > QUICK_QUESTION_MAX_COUNT
  ) {
    errors.push(`Số lượng câu hỏi phải nằm trong khoảng từ 1 đến ${QUICK_QUESTION_MAX_COUNT}.`);
  }

  if (input.cognitiveLevel === 'mixed' && input.cognitiveDistribution) {
    const { recognition, understanding, application } = input.cognitiveDistribution;
    if (recognition < 0 || understanding < 0 || application < 0) {
      errors.push('Số lượng câu hỏi theo từng mức độ nhận thức không được âm.');
    } else if (recognition + understanding + application !== input.questionCount) {
      errors.push(
        `Tổng số câu Nhận biết + Thông hiểu + Vận dụng (${recognition + understanding + application}) phải bằng tổng số câu hỏi (${input.questionCount}).`
      );
    }
  }

  if (input.sourceMode === 'from_lesson_plan' && !input.sourceReference?.lessonPlanId) {
    errors.push('Vui lòng chọn một giáo án theo tiết đã lưu.');
  }
  if (
    input.sourceMode === 'from_weekly_plan' &&
    (!input.sourceReference?.weeklyPlanId || !input.sourceReference.weeklyPeriodKeys?.length)
  ) {
    errors.push('Vui lòng chọn kế hoạch tuần và ít nhất một tiết học cụ thể.');
  }
  if (input.sourceMode === 'from_lecture') {
    if (!input.sourceReference?.lectureId) {
      errors.push('Vui lòng chọn một bài thuyết giảng đã lưu.');
    } else if (
      input.sourceReference.lectureScope === 'sections' &&
      !input.sourceReference.sectionIds?.length
    ) {
      errors.push('Vui lòng chọn ít nhất một mục kiến thức trong bài thuyết giảng.');
    }
  }
  if (
    input.purpose === 'review_previous' &&
    input.sourceMode === 'manual_input' &&
    !input.previousLessonTitle?.trim() &&
    !input.keyContentSummary?.trim()
  ) {
    errors.push('Với mục đích Kiểm tra bài cũ, vui lòng nhập tên bài học trước hoặc tóm tắt kiến thức cần kiểm tra.');
  }

  return { valid: errors.length === 0, errors };
}

function normalizeText(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value.trim() : fallback;
}

function normalizeCognitiveLevel(value: unknown, fallback: CognitiveLevel = 'understanding'): CognitiveLevel {
  if (value === 'recognition' || value === 'understanding' || value === 'application') {
    return value;
  }
  return fallback;
}

function normalizeQuestionType(value: unknown, fallback: QuickQuestionType = 'oral'): QuickQuestionType {
  if (
    value === 'oral' ||
    value === 'mcq' ||
    value === 'true_false' ||
    value === 'short_answer' ||
    value === 'open_ended'
  ) {
    return value;
  }
  return fallback;
}

export function normalizeSingleQuickQuestion(
  raw: unknown,
  orderIndex: number,
  fallbackType: QuickQuestionType = 'oral',
  fallbackLevel: CognitiveLevel = 'understanding'
): QuickQuestionItem {
  const obj = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const id = normalizeText(obj.id) || createStableId('qq');
  const type = normalizeQuestionType(obj.type, fallbackType);
  const cognitiveLevel = normalizeCognitiveLevel(obj.cognitiveLevel, fallbackLevel);
  const prompt = normalizeText(obj.prompt);
  const explanation = normalizeText(obj.explanation) || 'Giải thích ngắn cho học sinh dựa trên trọng tâm bài học.';
  const hint = normalizeText(obj.hint) || undefined;
  const teacherNote = normalizeText(obj.teacherNote) || undefined;
  const sourceSectionId = normalizeText(obj.sourceSectionId) || undefined;
  const estimatedSeconds =
    typeof obj.estimatedSeconds === 'number' && obj.estimatedSeconds > 0
      ? Math.round(obj.estimatedSeconds)
      : type === 'open_ended'
        ? 90
        : 45;

  if (!prompt) {
    throw new Error(`Câu hỏi #${orderIndex + 1} đang thiếu nội dung câu hỏi.`);
  }

  const base: QuickQuestionBase = {
    id,
    orderIndex,
    cognitiveLevel,
    prompt,
    explanation,
    ...(hint ? { hint } : {}),
    ...(teacherNote ? { teacherNote } : {}),
    ...(sourceSectionId ? { sourceSectionId } : {}),
    estimatedSeconds,
  };

  if (type === 'mcq') {
    const rawOptions = Array.isArray(obj.options) ? obj.options.map((opt) => normalizeText(opt)) : [];
    if (rawOptions.length !== 4 || rawOptions.some((opt) => !opt)) {
      throw new Error(`Câu trắc nghiệm #${orderIndex + 1} phải có đủ 4 lựa chọn A, B, C, D không rỗng.`);
    }
    const normalizedSet = new Set(rawOptions.map((opt) => opt.toLowerCase()));
    if (normalizedSet.size !== 4) {
      throw new Error(`Câu trắc nghiệm #${orderIndex + 1} có phương án bị trùng lặp.`);
    }

    let correctIndex: 0 | 1 | 2 | 3 | null = null;
    if (
      typeof obj.correctOptionIndex === 'number' &&
      [0, 1, 2, 3].includes(obj.correctOptionIndex)
    ) {
      correctIndex = obj.correctOptionIndex as 0 | 1 | 2 | 3;
    } else {
      const letter = normalizeText(obj.correctAnswer).toUpperCase();
      const letterIdx = QUICK_QUESTION_OPTION_LETTERS.indexOf(
        letter as (typeof QUICK_QUESTION_OPTION_LETTERS)[number]
      );
      if (letterIdx >= 0) {
        correctIndex = letterIdx as 0 | 1 | 2 | 3;
      }
    }
    if (correctIndex === null) {
      throw new Error(`Câu trắc nghiệm #${orderIndex + 1} chưa xác định đáp án đúng hợp lệ (A/B/C/D).`);
    }

    return {
      ...base,
      type: 'mcq',
      options: [rawOptions[0], rawOptions[1], rawOptions[2], rawOptions[3]],
      correctOptionIndex: correctIndex,
      correctAnswer: QUICK_QUESTION_OPTION_LETTERS[correctIndex],
    };
  }

  if (type === 'true_false') {
    const rawBool =
      typeof obj.correctAnswer === 'boolean'
        ? obj.correctAnswer
          ? 'true'
          : 'false'
        : normalizeText(obj.correctAnswer).toLowerCase();
    const mapped =
      rawBool === 'true' || rawBool === 'đúng' || rawBool === 'dung'
        ? 'true'
        : rawBool === 'false' || rawBool === 'sai'
          ? 'false'
          : null;
    if (!mapped) {
      throw new Error(`Câu Đúng/Sai #${orderIndex + 1} phải có đáp án 'true' hoặc 'false'.`);
    }
    return {
      ...base,
      type: 'true_false',
      correctAnswer: mapped,
    };
  }

  if (type === 'short_answer') {
    const correctAnswer = normalizeText(obj.correctAnswer) || normalizeText(obj.expectedAnswer);
    if (!correctAnswer) {
      throw new Error(`Câu trả lời ngắn #${orderIndex + 1} đang thiếu đáp án chuẩn.`);
    }
    const acceptableRaw = Array.isArray(obj.acceptableAnswers)
      ? obj.acceptableAnswers.map((a) => normalizeText(a)).filter(Boolean)
      : [];
    const acceptableAnswers = Array.from(new Set([correctAnswer, ...acceptableRaw]));
    const unitOrCondition = normalizeText(obj.unitOrCondition) || undefined;
    return {
      ...base,
      type: 'short_answer',
      correctAnswer,
      acceptableAnswers,
      ...(unitOrCondition ? { unitOrCondition } : {}),
    };
  }

  if (type === 'open_ended') {
    const keyPoints = Array.isArray(obj.keyPoints)
      ? obj.keyPoints.map((kp) => normalizeText(kp)).filter(Boolean)
      : [];
    const sampleResponse = normalizeText(obj.sampleResponse) || normalizeText(obj.expectedAnswer);
    if (keyPoints.length === 0 && !sampleResponse) {
      throw new Error(`Câu hỏi mở #${orderIndex + 1} phải có ít nhất một ý chính cần đạt.`);
    }
    return {
      ...base,
      type: 'open_ended',
      keyPoints: keyPoints.length > 0 ? keyPoints : [sampleResponse],
      sampleResponse: sampleResponse || keyPoints.join(' '),
    };
  }

  const expectedAnswer =
    normalizeText(obj.expectedAnswer) || normalizeText(obj.correctAnswer) || normalizeText(obj.sampleResponse);
  if (!expectedAnswer) {
    throw new Error(`Câu hỏi đáp miệng #${orderIndex + 1} đang thiếu câu trả lời mong đợi.`);
  }
  const followUpPrompt = normalizeText(obj.followUpPrompt) || undefined;
  return {
    ...base,
    type: 'oral',
    expectedAnswer,
    ...(followUpPrompt ? { followUpPrompt } : {}),
  };
}

export function validateAndNormalizeQuickQuestionsContent(
  raw: unknown,
  fallback?: Partial<QuickQuestionGenerateInput>
): StructuredQuickQuestionsContent {
  const obj = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const rawQuestions = Array.isArray(obj.questions) ? obj.questions : [];
  if (rawQuestions.length === 0) {
    throw new Error('Dữ liệu bộ câu hỏi không có câu hỏi nào.');
  }

  const fallbackType: QuickQuestionType =
    fallback?.questionType && fallback.questionType !== 'mixed' ? fallback.questionType : 'oral';
  const fallbackLevel: CognitiveLevel =
    fallback?.cognitiveLevel && fallback.cognitiveLevel !== 'mixed'
      ? fallback.cognitiveLevel
      : 'understanding';

  const questions = rawQuestions.map((item, idx) =>
    normalizeSingleQuickQuestion(item, idx, fallbackType, fallbackLevel)
  );

  const purpose: QuickQuestionPurpose =
    obj.purpose === 'warm_up' ||
    obj.purpose === 'review_previous' ||
    obj.purpose === 'in_class_check' ||
    obj.purpose === 'consolidation' ||
    obj.purpose === 'revision'
      ? obj.purpose
      : fallback?.purpose || 'in_class_check';

  const lessonTitle = normalizeText(obj.lessonTitle) || fallback?.lessonTitle || 'Bộ câu hỏi hỏi đáp nhanh';
  const subject = normalizeText(obj.subject) || fallback?.subject || 'Môn học';
  const grade = normalizeText(obj.grade) || fallback?.grade || 'Lớp';
  const textbookSeries = normalizeText(obj.textbookSeries) || fallback?.textbookSeries || 'Kết nối tri thức với cuộc sống';
  const educationLevel: EducationLevel =
    obj.educationLevel === 'primary' ||
    obj.educationLevel === 'lower_secondary' ||
    obj.educationLevel === 'upper_secondary'
      ? obj.educationLevel
      : fallback?.educationLevel || 'lower_secondary';

  const sourceRefRaw =
    typeof obj.sourceReference === 'object' && obj.sourceReference !== null
      ? (obj.sourceReference as QuickQuestionSourceReference)
      : fallback?.sourceReference || { sourceMode: fallback?.sourceMode || 'manual_input' };

  return {
    schemaVersion: '1.0',
    title:
      normalizeText(obj.title) ||
      `${QUICK_QUESTION_PURPOSE_META[purpose].shortLabel} – ${lessonTitle}`,
    educationLevel,
    grade,
    subject,
    textbookSeries,
    lessonTitle,
    ...(normalizeText(obj.previousLessonTitle) || fallback?.previousLessonTitle
      ? { previousLessonTitle: normalizeText(obj.previousLessonTitle) || fallback?.previousLessonTitle }
      : {}),
    purpose,
    requestedQuestionType:
      (obj.requestedQuestionType as QuickQuestionRequestedType) || fallback?.questionType || 'mixed',
    requestedCognitiveLevel:
      (obj.requestedCognitiveLevel as CognitiveLevelSelection) || fallback?.cognitiveLevel || 'mixed',
    sourceReference: sourceRefRaw,
    ...(normalizeText(obj.teacherSummary) ? { teacherSummary: normalizeText(obj.teacherSummary) } : {}),
    questions,
  };
}

export function getQuestionDisplayAnswer(question: QuickQuestionItem): string {
  switch (question.type) {
    case 'mcq':
      return `${question.correctAnswer}. ${question.options[question.correctOptionIndex]}`;
    case 'true_false':
      return question.correctAnswer === 'true' ? 'Đúng' : 'Sai';
    case 'short_answer':
      return question.unitOrCondition
        ? `${question.correctAnswer} (${question.unitOrCondition})`
        : question.correctAnswer;
    case 'open_ended':
      return question.keyPoints.map((kp) => `• ${kp}`).join('\n');
    case 'oral':
      return question.expectedAnswer;
  }
}

export function formatQuickQuestionsPlainText(
  content: StructuredQuickQuestionsContent,
  includeAnswers: boolean
): string {
  const lines: string[] = [
    content.title.toUpperCase(),
    `Môn: ${content.subject} | Khối: ${content.grade} | Mục đích: ${QUICK_QUESTION_PURPOSE_META[content.purpose].label}`,
    `Bài học: ${content.lessonTitle}`,
  ];
  if (content.previousLessonTitle) {
    lines.push(`Bài học trước (kiểm tra bài cũ): ${content.previousLessonTitle}`);
  }
  lines.push('');

  content.questions.forEach((q, idx) => {
    const levelLabel = COGNITIVE_LEVEL_META[q.cognitiveLevel].label;
    const typeLabel = QUICK_QUESTION_TYPE_META[q.type].label;
    lines.push(
      includeAnswers
        ? `Câu ${idx + 1} [${typeLabel} • ${levelLabel}]: ${q.prompt}`
        : `Câu ${idx + 1}: ${q.prompt}`
    );

    if (q.type === 'mcq') {
      q.options.forEach((opt, optIdx) => {
        lines.push(`  ${QUICK_QUESTION_OPTION_LETTERS[optIdx]}. ${opt}`);
      });
    } else if (q.type === 'true_false') {
      lines.push('  [ ] Đúng    [ ] Sai');
    }

    if (includeAnswers) {
      lines.push(`  -> Đáp án: ${getQuestionDisplayAnswer(q)}`);
      if (q.type === 'short_answer' && q.acceptableAnswers.length > 1) {
        lines.push(`  -> Chấp nhận thêm: ${q.acceptableAnswers.slice(1).join('; ')}`);
      }
      if (q.type === 'oral' && q.followUpPrompt) {
        lines.push(`  -> Hỏi thêm: ${q.followUpPrompt}`);
      }
      if (q.explanation) {
        lines.push(`  -> Giải thích: ${q.explanation}`);
      }
      if (q.hint) {
        lines.push(`  -> Gợi ý: ${q.hint}`);
      }
      if (q.teacherNote) {
        lines.push(`  -> Ghi chú GV: ${q.teacherNote}`);
      }
    }

    lines.push('');
  });

  return lines.join('\n').trim();
}

export function shuffleQuickQuestionsWithCorrectMapping(
  questions: QuickQuestionItem[],
  randomFn: () => number = Math.random
): QuickQuestionItem[] {
  const cloned = questions.map((item) => {
    if (item.type !== 'mcq') {
      return { ...item };
    }
    const tagged = item.options.map((text, idx) => ({
      text,
      isCorrect: idx === item.correctOptionIndex,
    }));
    for (let i = tagged.length - 1; i > 0; i--) {
      const j = Math.floor(randomFn() * (i + 1));
      const tmp = tagged[i];
      tagged[i] = tagged[j];
      tagged[j] = tmp;
    }
    const newCorrectIdx = tagged.findIndex((entry) => entry.isCorrect) as 0 | 1 | 2 | 3;
    return {
      ...item,
      options: [tagged[0].text, tagged[1].text, tagged[2].text, tagged[3].text] as [
        string,
        string,
        string,
        string,
      ],
      correctOptionIndex: newCorrectIdx,
      correctAnswer: QUICK_QUESTION_OPTION_LETTERS[newCorrectIdx],
    };
  });

  for (let i = cloned.length - 1; i > 0; i--) {
    const j = Math.floor(randomFn() * (i + 1));
    const tmp = cloned[i];
    cloned[i] = cloned[j];
    cloned[j] = tmp;
  }

  return cloned.map((item, idx) => ({ ...item, orderIndex: idx }));
}

export function extractQuickQuestionSourcePrefill(params:
  | { mode: 'from_lesson_plan'; lessonPlan: TeacherLessonPlanMaterial }
  | { mode: 'from_weekly_plan'; weeklyPlan: TeacherWeeklyLessonPlanMaterial; periodKeys?: string[] }
  | {
      mode: 'from_lecture';
      lecture: TeacherLectureMaterial;
      scope?: 'full' | 'sections';
      sectionIds?: string[];
    }
): Partial<QuickQuestionGenerateInput> {
  if (params.mode === 'from_lesson_plan') {
    const lp = params.lessonPlan;
    const sc = lp.content;
    const g = sc?.generalInfo;
    const keyTopics = [
      ...(sc?.objectives?.knowledge || []),
      ...(sc?.activities || []).map((a) => `${a.title}: ${a.objective || ''}`).slice(0, 4),
    ]
      .filter(Boolean)
      .join('\n');

    return {
      sourceMode: 'from_lesson_plan',
      educationLevel: lp.metadata?.education_level || g?.educationLevel || 'lower_secondary',
      grade: lp.metadata?.grade || g?.grade || '',
      subject: lp.metadata?.subject || g?.subject || '',
      textbookSeries: lp.metadata?.textbook || g?.textbookSeries || '',
      lessonTitle: g?.lessonTitle || lp.title,
      keyContentSummary: keyTopics,
      sourceReference: {
        sourceMode: 'from_lesson_plan',
        lessonPlanId: lp.id,
        lessonPlanTitle: lp.title,
      },
    };
  }

  if (params.mode === 'from_weekly_plan') {
    const wp = params.weeklyPlan;
    const sc = wp.content;
    const allPeriods = sc?.weeklyPeriods || [];
    const chosenKeys =
      params.periodKeys && params.periodKeys.length > 0
        ? params.periodKeys
        : allPeriods.length > 0
          ? [allPeriods[0].periodId]
          : [];
    const matched = allPeriods.filter((p) => chosenKeys.includes(p.periodId));
    const lessonTitle =
      matched.map((p) => `Tiết ${p.periodNumber}: ${p.lessonTitle}`).join(' | ') || wp.title;
    const keyContentSummary = matched
      .map((p) =>
        [
          `Tiết ${p.periodNumber} (${p.lessonTitle}):`,
          ...(p.learningObjectives || []),
          p.teachingContent,
          p.assessment,
        ]
          .filter(Boolean)
          .join(' ')
      )
      .join('\n');

    return {
      sourceMode: 'from_weekly_plan',
      educationLevel: wp.metadata?.education_level || sc?.educationLevel || 'lower_secondary',
      grade: wp.metadata?.grade || sc?.grade || '',
      subject: wp.metadata?.subject || sc?.subject || '',
      textbookSeries: wp.metadata?.textbook || sc?.textbookSeries || '',
      lessonTitle,
      keyContentSummary,
      sourceReference: {
        sourceMode: 'from_weekly_plan',
        weeklyPlanId: wp.id,
        weeklyPlanTitle: wp.title,
        weeklyPeriodKeys: chosenKeys,
        weeklyPeriodSummaries: matched.map((p) => ({
          key: p.periodId,
          periodNumber: p.periodNumber,
          lessonTitle: p.lessonTitle,
        })),
      },
    };
  }

  const lec = params.lecture;
  const sc = lec.content;
  const g = sc?.generalInfo;
  const allSections = sc?.sections || [];
  const scope = params.scope || (params.sectionIds?.length ? 'sections' : 'full');
  const selectedIds =
    scope === 'sections' && params.sectionIds?.length
      ? params.sectionIds
      : allSections.map((s) => s.sectionId);
  const selectedSections = allSections.filter((s) => selectedIds.includes(s.sectionId));
  const summaryParts = selectedSections.map(
    (s) => `${s.title}: ${s.explanationContent} ${(s.coreKnowledge || []).join('; ')}`
  );

  return {
    sourceMode: 'from_lecture',
    educationLevel: lec.metadata?.education_level || g?.educationLevel || 'lower_secondary',
    grade: lec.metadata?.grade || g?.grade || '',
    subject: lec.metadata?.subject || g?.subject || '',
    textbookSeries: lec.metadata?.textbook || g?.textbookSeries || '',
    lessonTitle: g?.lectureTitle || lec.title,
    keyContentSummary: summaryParts.join('\n'),
    sourceReference: {
      sourceMode: 'from_lecture',
      lectureId: lec.id,
      lectureTitle: lec.title,
      lectureScope: scope,
      sectionIds: selectedSections.map((s) => s.sectionId),
      sectionTitles: selectedSections.map((s) => s.title),
    },
  };
}
