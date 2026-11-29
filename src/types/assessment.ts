import type {
  CognitiveLevel,
  EducationLevel,
  ExamMatrixItem,
  ExamQuestion,
  QuestionBankItem,
  QuestionType,
} from '../types';

export type AssessmentType =
  | 'quick_check'
  | 'regular'
  | 'min_15'
  | 'topic'
  | 'practice'
  | 'revision'
  | 'midterm'
  | 'final'
  | 'custom';

export type AssessmentGenerationMethod = 'bank_only' | 'ai_only' | 'hybrid';

export type AssessmentSourceMode =
  | 'from_lesson_plan'
  | 'from_weekly_plan'
  | 'from_lecture'
  | 'from_quick_questions'
  | 'manual_input'
  | 'uploaded_document';

export type AssessmentMatrixMode = 'by_count' | 'by_percentage' | 'by_topic';

export type AssessmentCognitive3 = 'recognition' | 'understanding' | 'application';

export interface AssessmentCognitiveCounts {
  recognition: number;
  understanding: number;
  application: number;
  advanced?: number;
}

export interface AssessmentTopicMatrixRow {
  id: string;
  topic: string;
  requiredOutcome?: string;
  questionType: QuestionType | 'mixed';
  recognitionCount: number;
  understandingCount: number;
  applicationCount: number;
  pointsPerQuestion?: number;
}

export interface AssessmentSourceReference {
  sourceMode: AssessmentSourceMode;
  sourceMaterialId?: string;
  sourceMaterialType?:
    | 'lesson_plan_period'
    | 'lesson_plan_weekly'
    | 'lecture_content'
    | 'quick_questions';
  sourceTitle?: string;
  sourceUpdatedAt?: string;
  weeklyPeriodIds?: string[];
  lectureSectionIds?: string[];
  selectedQuickQuestionIds?: string[];
  uploadedFileName?: string;
}

export interface AssessmentGenerationConfig {
  title: string;
  schoolName?: string;
  educationLevel: EducationLevel;
  grade: string;
  subject: string;
  textbookSeries: string;
  topic: string;
  lessonTitle: string;
  assessmentScope: string;
  requiredOutcomes: string;
  additionalNotes?: string;
  assessmentType: AssessmentType;
  generationMethod: AssessmentGenerationMethod;
  durationMinutes: number;
  totalQuestions: number;
  totalScore: number;
  allowedQuestionTypes: QuestionType[];
  matrixMode: AssessmentMatrixMode;
  cognitiveCounts: AssessmentCognitiveCounts;
  cognitivePercentages: {
    recognition: number;
    understanding: number;
    application: number;
  };
  topicRows: AssessmentTopicMatrixRow[];
  includePersonalBank: boolean;
  includeSharedBank: boolean;
  sourceReference: AssessmentSourceReference;
}

export interface MatrixSlotRequirement {
  topic: string;
  questionType: QuestionType;
  level: CognitiveLevel;
  count: number;
  pointsEach: number;
}

export interface HybridBankSelectionResult {
  selectedQuestions: ExamQuestion[];
  selectedBankIds: string[];
  missingSlots: MatrixSlotRequirement[];
  totalMatched: number;
  totalMissing: number;
  missingByLevel: {
    recognition: number;
    understanding: number;
    application: number;
    advanced: number;
  };
  missingSummary: string;
}

export interface SmartAssessmentCandidatePool {
  sharedQuestions: QuestionBankItem[];
  personalQuestions: QuestionBankItem[];
}

export interface AssessmentRegenerateQuestionInput {
  examId: string;
  question: ExamQuestion;
  subject: string;
  grade: string;
  educationLevel: EducationLevel;
  assessmentScope: string;
  desiredType?: QuestionType;
  desiredLevel?: CognitiveLevel;
  instruction?: string;
}

export type AssessmentExportDocumentKind =
  | 'student_exam'
  | 'answer_key'
  | 'grading_guide'
  | 'matrix';

export interface AssessmentTypeMeta {
  value: AssessmentType;
  label: string;
  defaultDuration: number;
  defaultQuestions: number;
  requiresBroadScope: boolean;
}

export const ASSESSMENT_TYPE_META: Record<AssessmentType, AssessmentTypeMeta> = {
  quick_check: {
    value: 'quick_check',
    label: 'Kiểm tra nhanh',
    defaultDuration: 10,
    defaultQuestions: 5,
    requiresBroadScope: false,
  },
  regular: {
    value: 'regular',
    label: 'Kiểm tra thường xuyên',
    defaultDuration: 15,
    defaultQuestions: 8,
    requiresBroadScope: false,
  },
  min_15: {
    value: 'min_15',
    label: 'Kiểm tra 15 phút',
    defaultDuration: 15,
    defaultQuestions: 10,
    requiresBroadScope: false,
  },
  topic: {
    value: 'topic',
    label: 'Kiểm tra theo chủ đề',
    defaultDuration: 30,
    defaultQuestions: 15,
    requiresBroadScope: false,
  },
  practice: {
    value: 'practice',
    label: 'Bài luyện tập',
    defaultDuration: 25,
    defaultQuestions: 12,
    requiresBroadScope: false,
  },
  revision: {
    value: 'revision',
    label: 'Bài ôn tập',
    defaultDuration: 45,
    defaultQuestions: 20,
    requiresBroadScope: true,
  },
  midterm: {
    value: 'midterm',
    label: 'Kiểm tra giữa kỳ',
    defaultDuration: 45,
    defaultQuestions: 20,
    requiresBroadScope: true,
  },
  final: {
    value: 'final',
    label: 'Kiểm tra cuối kỳ',
    defaultDuration: 60,
    defaultQuestions: 28,
    requiresBroadScope: true,
  },
  custom: {
    value: 'custom',
    label: 'Tùy chỉnh',
    defaultDuration: 45,
    defaultQuestions: 15,
    requiresBroadScope: false,
  },
};

export const ASSESSMENT_METHOD_META: Record<
  AssessmentGenerationMethod,
  { value: AssessmentGenerationMethod; label: string; description: string; badge?: string }
> = {
  hybrid: {
    value: 'hybrid',
    label: 'Hybrid thông minh',
    description:
      'Ưu tiên chọn câu hỏi đã duyệt từ ngân hàng theo ma trận, chỉ gọi AI tạo đúng phần còn thiếu.',
    badge: 'Khuyên dùng',
  },
  bank_only: {
    value: 'bank_only',
    label: 'Chỉ từ ngân hàng câu hỏi',
    description:
      'Truy xuất 100% từ ngân hàng EduFlow và ngân hàng cá nhân. Không gọi AI, không trừ quota AI.',
  },
  ai_only: {
    value: 'ai_only',
    label: 'Tạo mới bằng AI',
    description:
      'AI tạo toàn bộ câu hỏi theo nguồn kiến thức và ma trận đã cấu hình (gắn nhãn nguồn ai_generated).',
  },
};

export const ASSESSMENT_MAX_QUESTIONS = 50;
export const ASSESSMENT_MAX_AI_QUESTIONS_PER_REQUEST = 30;

export const ASSESSMENT_DISCLAIMER_TEXT =
  'Đề kiểm tra do EduFlow hỗ trợ tạo. Thầy/Cô cần rà soát câu hỏi, đáp án, ma trận và hướng dẫn chấm trước khi sử dụng.';

export interface ExamSnapshotAuditSummary {
  totalQuestions: number;
  totalScore: number;
  matrix: ExamMatrixItem[];
  bySource: Record<string, number>;
}
