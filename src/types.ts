export type NavTab = 
  | 'overview' 
  | 'home' 
  | 'grading' 
  | 'exam_grading' 
  | 'question_bank' 
  | 'paper_grading'
  | 'lesson_plans' 
  | 'lecture_assistant'
  | 'quick_questions'
  | 'classes_students' 
  | 'exam_practice'
  | 'ai_exam_creator'
  | 'analytics' 
  | 'saved_exams' 
  | 'pricing'
  | 'my_group'
  | 'offers'
  | 'help'
  | 'feedback'
  | 'settings';

export type ModuleStatus = 'ready' | 'building' | 'planned';

// Cấp học giảng dạy chính thức của giáo viên (UNESCO ISCED standards)
export type EducationLevel = 'primary' | 'lower_secondary' | 'upper_secondary';

export interface EducationLevelInfo {
  code: EducationLevel;
  value: EducationLevel; // Alias for code, convenient for standard HTML select/radio options
  label: string; // 'Tiểu học (Lớp 1–5)', 'Trung học cơ sở (Lớp 6–9)', 'Trung học phổ thông (Lớp 10–12)'
  shortLabel: string; // 'Tiểu học', 'THCS', 'THPT'
  grades: string[]; // ['1', '2', '3', '4', '5'], ['6', '7', '8', '9'], ['10', '11', '12']
  gradeRangeText: string; // 'Lớp 1–5', 'Lớp 6–9', 'Lớp 10–12'
  gradeRangeBadge: string; // Alias for gradeRangeText
}

export interface TeacherProfile {
  id: string;
  email?: string;
  full_name: string;
  school_name: string;
  subject: string;
  education_level?: EducationLevel | null;
  created_at?: string;
  updated_at?: string;
}

// ==============================================================================
// 1. CẤU TRÚC DỮ LIỆU: QUẢN LÝ LỚP HỌC & SỔ ĐIỂM
// ==============================================================================
export interface StudentRecord {
  id: string; // Khóa UUID hoặc mã định danh học sinh
  stt: number;
  studentCode?: string; // Mã học sinh (ví dụ HS0601)
  name: string;
  gender: 'Nam' | 'Nữ';
  dob: string; // dd/mm/yyyy
  scores?: Record<string, number | null>; // examId -> numeric score
  avgScore?: number;
  status: 'Đang học' | 'Nghỉ học' | 'Chuyển trường';
}

export interface LinkedExamInfo {
  examId: string;
  title: string;
  subject: string;
  date: string;
  totalQuestions: number;
  status: 'graded' | 'grading' | 'pending';
  averageScore?: number;
  examType?: string;
}

export interface ClassItem {
  id: string;
  name: string; // Lớp 6A1, 9A, 12A1
  grade: string; // 6, 9, 12
  schoolYear: string; // 2025-2026
  subject: string;
  teacherName: string;
  studentCount: number;
  students: StudentRecord[];
  linkedExams: LinkedExamInfo[];
  createdAt: string;
  updatedAt: string;
  isOffline?: boolean; // Đánh dấu lớp đang lưu trong bộ nhớ tạm (Chưa đồng bộ lên Supabase Cloud)
}

// ==============================================================================
// 2. CẤU TRÚC DỮ LIỆU: LUYỆN ĐỀ / TẢI ĐỀ CÓ SẴN
// ==============================================================================
export type ExamPracticeType = '15min' | 'midterm' | 'final' | 'tuyensinh10' | 'totnghiepthpt' | 'topic';

export interface AttachedExamFile {
  id: string;
  paperId: string;
  fileType: 'exam_paper' | 'answer_key' | 'rubric' | string;
  testCode?: string | null;
  fileName: string;
  storagePath: string;
  storageBucket: string;
  fileFormat: 'pdf' | 'docx' | 'doc' | string;
  fileSizeBytes?: number;
  isPrimary?: boolean;
}

export interface PracticeExamItem {
  id: string;
  paperCode?: string;
  title: string;
  subject: string;
  grade: string; // 1-12
  educationLevel?: EducationLevel;
  schoolYear: string;
  examType: ExamPracticeType;
  durationMinutes: number;
  totalQuestions: number;
  totalScore: number;
  description: string;
  source: string; // Sở GD&ĐT Hà Nội, THPT Chuyên, EduFlow Bank, Giáo viên upload
  isUploadedByTeacher?: boolean;
  isDemoSample?: boolean;
  isFromSupabase?: boolean;
  uploadedFileName?: string;
  hasAnswerKey: boolean;
  hasRubric: boolean;
  downloadWordUrl?: string;
  downloadPdfUrl?: string;
  contentSnippet?: string;
  questions?: ExamQuestion[];
  province?: string; // Hà Nội, TP.HCM, Đà Nẵng... (Đề tuyển sinh 10 & tốt nghiệp THPT)
  examYear?: number; // Năm tổ chức / năm học
  variantCode?: string; // Mã đề thi (ví dụ 101, 102)
  curriculumStandard?: string;
  textbook?: string;
  attachedFiles?: AttachedExamFile[];
  createdAt: string;
}


export type ExamModuleSection = 'create_exam' | 'saved_exams' | 'question_bank';

export type CognitiveLevel = 'recognition' | 'understanding' | 'application' | 'advanced';
export type QuestionType = 'mcq' | 'true_false' | 'short_answer' | 'essay';

export interface SubQuestionItem {
  id: string;
  statement: string; // Ý hoặc mệnh đề (ví dụ ý a, b, c, d trong câu đúng/sai)
  correctAnswer: 'Đúng' | 'Sai' | string;
  points?: number;
  explanation?: string;
}

export interface QuestionBankItem {
  id: string;
  teacherId?: string;
  isShared: boolean;
  educationLevel?: 'primary' | 'secondary' | 'high';
  grade: string;
  subject: string;
  chapter?: string;
  topic: string;
  lesson: string;
  curriculumStandard?: string; // 'GDPT 2018' | 'Thông tư 32/2018' | 'Thông tư 17/2025'
  textbook?: string; // 'Cánh Diều' | 'Kết nối tri thức' | 'Chân trời sáng tạo' | 'Chung'
  requiredOutcome?: string;
  questionText: string;
  questionType: QuestionType;
  level: CognitiveLevel;
  options: string[]; // 4 phương án cho trắc nghiệm: ["A. ...", "B. ...", "C. ...", "D. ..."]
  subQuestions?: SubQuestionItem[]; // Cho câu hỏi đúng/sai nhiều ý
  correctAnswer: string; // 'A' | 'B' | 'C' | 'D' hoặc nội dung đáp án chuẩn / giá trị số
  solutionExplanation?: string; // Hướng dẫn giải / Lời giải chi tiết
  answerRubric?: Record<string, any>; // Rubric chấm điểm cho câu tự luận
  points: number;
  source?: string;
  status: 'pending' | 'approved' | 'rejected' | 'deprecated';
  isVerified: boolean;
  isActive?: boolean;
  rejectionReason?: string;
  version?: number;
  imageUrl?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface QuestionBankFilter {
  bankSource?: 'shared' | 'personal'; // Nguồn: Dùng chung (Bank Admin) vs Cá nhân
  subject?: string;
  grade?: string;
  chapter?: string;
  topic?: string;
  lesson?: string;
  level?: CognitiveLevel | 'all';
  questionType?: QuestionType | 'all';
  curriculumStandard?: string | 'all';
  textbook?: string | 'all';
  status?: 'all' | 'pending' | 'approved' | 'rejected';
  searchQuery?: string;
  scope?: 'all' | 'my' | 'shared';
  educationLevel?: EducationLevel; // Cấp học của giáo viên (primary, lower_secondary, upper_secondary)
  allowedGrades?: string[];        // Dải khối lớp được phép lọc tự động
  teacherSubject?: string;         // Môn giảng dạy chính thức của giáo viên (THCS/THPT)
  isAdmin?: boolean;               // Quyền EduFlow Bank Admin quản trị toàn bộ ngân hàng (Section VI)
  page?: number;
  pageSize?: number;
}

export interface QuestionImportPreviewItem extends Omit<QuestionBankItem, 'id'> {
  tempId: string;
  isValid: boolean;
  validationErrors: string[];
  isDuplicate: boolean;
}

export interface ExamDifficultyDistribution {
  recognition: number;
  understanding: number;
  application: number;
  advancedApplication: number;
}

export interface ExamQuestion {
  id: string;
  questionNumber: number;
  type: QuestionType;
  level: CognitiveLevel;
  questionText: string;
  options?: string[]; // 4 phương án cho trắc nghiệm: ["A. ...", "B. ...", "C. ...", "D. ..."]
  subQuestions?: SubQuestionItem[]; // Cho câu đúng/sai nhiều ý
  correctAnswer: string; // 'A' | 'B' | 'C' | 'D' hoặc nội dung đáp án chuẩn
  solutionExplanation: string; // Lời giải ngắn gọn / Hướng dẫn chấm
  answerRubric?: Record<string, any>; // Rubric tự luận
  points: number;
  lessonPlanReference: string; // Căn cứ giáo án / Yêu cầu cần đạt GDPT
  isApproved?: boolean;
  // Snapshot dữ liệu bảo toàn khi tạo đề (Section VIII)
  originalQuestionId?: string; // ID câu hỏi gốc trong question_bank
  source?: 'shared_bank' | 'personal_bank' | 'ai_generated' | 'custom' | string;
  snapshotCreatedAt?: string;
}

export interface ExamMatrixItem {
  topic: string; // Nội dung kiến thức
  recognitionCount: number;
  recognitionPoints: number;
  understandingCount: number;
  understandingPoints: number;
  applicationCount: number;
  applicationPoints: number;
  advancedCount: number;
  advancedPoints: number;
  totalQuestions: number;
  totalPoints: number;
}

export interface ParsedLessonPlan {
  fileName: string;
  fileSize: number;
  fileType: 'docx' | 'pdf' | 'text';
  lessonTitle: string;
  detectedSubject?: string;
  detectedGrade?: string;
  objectives: string[];
  requiredOutcomes: string[]; // Yêu cầu cần đạt
  keyTopics: string[]; // Kiến thức trọng tâm
  teachingContent: string; // Tóm tắt nội dung bài dạy
  exercisesAndExamples: string[]; // Bài tập & ví dụ
  fullText: string;
  isScanned?: boolean;
}

export interface GeneratedExam {
  id: string;
  teacherId?: string;
  title: string;
  subject: string;
  grade: string;
  durationMinutes: number;
  questionFormat: 'mcq' | 'essay' | 'hybrid';
  totalQuestions: number;
  totalScore: number;
  variantCode?: string; // Ví dụ: "101"
  questions: ExamQuestion[];
  matrix: ExamMatrixItem[];
  lessonPlanSummary?: {
    fileName: string;
    lessonTitle: string;
    objectivesSummary?: string;
  };
  status: 'draft' | 'approved';
  createdAt: string;
  updatedAt: string;
  /**
   * Mốc thời gian cập nhật gần nhất đã được máy chủ Supabase xác nhận.
   * Dùng làm khóa lạc quan (optimistic lock) để phát hiện xung đột giữa nhiều thiết bị/tab.
   */
  serverUpdatedAt?: string;
  /** Cờ nội bộ: bản ghi cục bộ đang có thay đổi chưa đồng bộ được lên Supabase */
  pendingSync?: boolean;
  /** Phiên bản nội dung của đề cá nhân, tăng mỗi lần hoàn thiện / nhân bản */
  revision?: number;
  /** ID đề gốc nếu đề này được tạo ra từ "Tạo bản sao" */
  parentExamId?: string;
}

export interface GenerateExamRequest {
  title: string;
  subject: string;
  grade: string;
  durationMinutes: number;
  questionFormat: 'mcq' | 'essay' | 'hybrid';
  totalQuestions: number;
  difficultyDistribution: ExamDifficultyDistribution;
  lessonPlan: {
    fileName: string;
    lessonTitle: string;
    objectives: string[];
    requiredOutcomes: string[];
    keyTopics: string[];
    contentSnippet: string;
  };
  gdptGrounding?: string[];
}

export type GradingMethod = 'manual' | 'voice' | 'image';

export type RowStatus = 'valid' | 'missing_score' | 'missing_name' | 'invalid_score' | 'empty';

export interface StudentGradeRow {
  id: string;
  studentId?: string; // UUID liên kết trực tiếp với class_students.id
  stt?: number;       // Số thứ tự học sinh trong danh sách lớp
  studentName: string;
  scoreRaw: string;
  scoreNumeric: number | null;
  status?: RowStatus;
  statusMessage?: string;
  dob?: string;       // Ngày sinh (dd/mm/yyyy) để phân biệt học sinh trùng tên
  gender?: 'Nam' | 'Nữ';
}

export interface QuickStats {
  validCount: number;
  invalidOrIncompleteCount: number;
  emptyCount: number;
  totalCount: number;
  averageScore: number | null;
  maxScore: number | null;
  minScore: number | null;
  hasErrors: boolean;
  canExport: boolean;
}

export interface MetaInfo {
  className: string;
  subjectName: string;
}

export interface UploadedFileItem {
  id: string;
  name: string;
  size: number;
  type: string;
  status: 'ready' | 'processing' | 'error';
  uploadedAt: Date;
}

// Chức năng Nhận diện Giọng nói (Họ và Tên + Điểm số)
export type VoiceItemStatus = 
  | 'valid'               // Hợp lệ (khớp đúng 1 học sinh)
  | 'new_student'         // Học sinh mới (chưa có trong bảng, thêm mới khi xác nhận)
  | 'duplicate_name'      // Trùng họ tên trong bảng (cần chọn đúng học sinh)
  | 'approximate_match'   // Gần giống (sai dấu OCR hoặc tương tự tên) -> Gợi ý
  | 'not_found'           // Không tìm thấy trong danh sách lớp
  | 'existing_score_diff' // Điểm cũ khác điểm mới
  | 'invalid_score'       // Điểm không hợp lệ
  | 'missing_score'       // Thiếu điểm số
  | 'conflict'            // Xung đột điểm
  | 'stt_not_found'       // STT không tồn tại
  | 'unclear';            // Chưa nhận diện rõ

export interface DuplicateStudentCandidate {
  rowId: string;
  stt: number;
  studentName: string;
  oldScoreRaw: string;
  dob?: string;
  studentId?: string;
  matchScore?: number;
  reason?: string;
}

export interface ParsedVoiceItem {
  id: string;
  rawSegment: string;
  studentName: string;
  scoreRaw: string;
  scoreParsed: string;
  sttNumber?: number | null;
  isRecognized: boolean;
  unclearReason?: string;
}

export interface VoicePreviewRow {
  id: string;
  studentName: string;
  targetRowId: string | null;
  matchedStt: number | null;
  oldScoreRaw: string;
  newScoreRaw: string;
  scoreNumeric: number | null;
  status: VoiceItemStatus;
  statusMessage: string;
  selected: boolean;
  rawTranscript: string;
  candidates?: DuplicateStudentCandidate[];
}

export type MicState = 
  | 'idle' 
  | 'listening' 
  | 'processing' 
  | 'unsupported' 
  | 'permission_denied' 
  | 'error';

// Chức năng Nhập điểm bằng Hình ảnh (OCR Tesseract.js)
export type ImageItemStatus = 
  | 'valid'               // Hợp lệ (khớp đúng 1 học sinh)
  | 'new_student'         // Chưa có trong bảng (thêm dòng khi xác nhận)
  | 'duplicate_name'      // Trùng họ tên trong bảng (cần chọn đúng học sinh)
  | 'approximate_match'   // Gần giống (sai dấu OCR hoặc tương tự tên) -> Gợi ý
  | 'not_found'           // Không tìm thấy trong danh sách lớp
  | 'existing_score_diff' // Điểm cũ khác điểm mới (cần xác nhận ghi đè)
  | 'invalid_score'       // Điểm không hợp lệ (>10, âm, >1 chữ số thập phân)
  | 'missing_score'       // Thiếu điểm số
  | 'unclear';            // Thiếu họ tên hoặc dòng nhiễu không xác định rõ

export interface DetectedScoreColumn {
  index: number;
  headerName: string;
}

export interface ImagePreviewRow {
  id: string;
  stt?: number | null;
  studentName: string;
  targetRowId: string | null;
  matchedStt: number | null;
  oldScoreRaw: string;
  newScoreRaw: string;
  scoreNumeric: number | null;
  status: ImageItemStatus;
  statusMessage: string;
  selected: boolean;
  rawLine: string;
  allScores?: string[];
  candidates?: DuplicateStudentCandidate[];
}

export type OcrWorkerState = 
  | 'idle' 
  | 'loading_model' 
  | 'recognizing' 
  | 'done' 
  | 'error';

// Chế độ nhận diện hình ảnh
export type ImageGradingMode = 'test_paper' | 'grade_sheet';

// Ứng viên điểm số tìm thấy trên bài kiểm tra (giúp phân biệt điểm từng câu và điểm tổng)
export interface CandidateScore {
  value: string;
  numeric: number | null;
  context: string;
  isLikelyTotal: boolean;
}

// Vùng chọn ảnh (Region of Interest - ROI)
export interface RoiBox {
  x: number;
  y: number;
  width: number;
  height: number;
  type?: 'name' | 'score' | 'all';
}

// Mức độ tin cậy của nhận diện OCR bài kiểm tra
export type ScoreConfidence = 'confident' | 'needs_review' | 'unreadable';

// Dữ liệu của một bài kiểm tra đã quét
export interface TestPaperItem {
  id: string;
  fileId: string;
  fileName: string;
  imageSrc: string;
  studentName: string;
  scoreRaw: string;
  scoreNumeric: number | null;
  status: ImageItemStatus;
  statusMessage: string;
  selected: boolean;
  candidateScores: CandidateScore[];
  targetRowId: string | null;
  matchedStt: number | null;
  rawText: string;
  isDuplicateInBatch?: boolean;
  duplicateFileNames?: string[];
  candidates?: DuplicateStudentCandidate[];
  roiBox?: RoiBox | null;
  scoreConfidence?: ScoreConfidence;
  scoreConfidenceReason?: string;
  scoreCropImageSrc?: string;
  nameConfidence?: ScoreConfidence;
  detectionSource?: 'red_ink' | 'blue_ink' | 'score_box' | 'full_text' | 'manual_roi' | 'vision_ai';
}

// ==========================================
// BƯỚC 05: TỔNG HỢP & PHÂN TÍCH NHIỀU FILE EXCEL
// ==========================================

export type ExcelRecordStatus =
  | 'valid'               // Điểm hợp lệ, có đủ họ tên
  | 'missing_name'        // Thiếu họ tên
  | 'missing_score'       // Thiếu điểm số
  | 'invalid_score'       // Điểm không phải số, âm, >10, >1 chữ số thập phân
  | 'potential_duplicate' // Có khả năng bị trùng trong cùng lớp, môn
  | 'unclear';            // Công thức chưa có giá trị hoặc dòng không rõ ràng

export interface ExcelColumnOption {
  index: number;          // 1-based index (cột A = 1, B = 2...)
  name: string;           // Tên cột đọc từ dòng tiêu đề
}

export interface SheetAnalysisConfig {
  sheetName: string;
  headerRowIndex: number;          // 1-based dòng tiêu đề
  availableColumns: ExcelColumnOption[];
  nameColumnIndex: number | null;  // 1-based cột họ tên
  scoreColumnIndex: number | null; // 1-based cột điểm được chọn để phân tích
  studentIdColumnIndex?: number | null; // 1-based cột mã học sinh (nếu có)
  classColumnIndex?: number | null;     // 1-based cột lớp trong bảng (nếu có)
  evaluationColumnIndex?: number | null; // 1-based cột xếp loại / đánh giá chính thức (nếu có)
  className: string;               // Tên lớp (người dùng chọn/nhập hoặc gợi ý)
  gradeBlock?: string;             // Khối lớp (Khối 6, Khối 7, Khối 8, Khối 9, Khối 10, ...)
  subjectName: string;             // Môn học
  scoreType: string;               // Loại điểm (TX1, TX2, Giữa kỳ, Cuối kỳ...)
  schoolYear?: string;             // Năm học (ví dụ: 2025-2026)
  semester?: string;               // Học kỳ (Học kỳ 1, Học kỳ 2, Cả năm)
  isAnalyzed: boolean;
}

export interface MultiExcelFileItem {
  id: string;
  file: File;
  name: string;
  size: number;
  sheetNames: string[];
  selectedSheet: string;
  sheetConfigs: Record<string, SheetAnalysisConfig>;
  status: 'ready' | 'parsed' | 'error';
  errorMessage?: string;
  isLikelyAggregateReport?: boolean; // File chỉ có báo cáo thống kê, không có điểm từng học sinh
  isIdenticalToOtherFile?: boolean;  // Cảnh báo file trùng dữ liệu với file khác
  identicalWithFileName?: string;
}

// Phân nhóm điểm tham khảo (Chế độ A - Không phải xếp loại chính thức)
export type BenchmarkGroup = 'xuat_sac' | 'gioi' | 'kha' | 'trung_binh' | 'yeu';

// Kết quả đánh giá học tập chính thức (Chế độ B - Theo Thông tư 22/2021 hoặc xác nhận nhà trường)
export type OfficialEvaluationLevel = 'tot' | 'kha' | 'dat' | 'chua_dat' | 'chua_du_du_lieu';

export interface BenchmarkCutoffs {
  xuatSacMin: number;   // Mặc định 9.0 (9 đến 10)
  gioiMin: number;      // Mặc định 8.0 (8 đến <9)
  khaMin: number;       // Mặc định 6.5 (6.5 đến <8)
  trungBinhMin: number; // Mặc định 5.0 (5.0 đến <6.5)
}

export interface ExcelRawRecord {
  id: string;
  fileId: string;
  fileName: string;
  sheetName: string;
  excelRowIndex: number;           // Dòng thực tế trong file Excel (1-based)
  studentId?: string;              // Mã học sinh nếu có
  className: string;
  gradeBlock?: string;             // Khối lớp (Khối 6, Khối 7, ...)
  subjectName: string;
  scoreType: string;
  schoolYear?: string;             // Năm học
  semester?: string;               // Học kỳ
  studentName: string;
  scoreRaw: string;
  scoreNumeric: number | null;
  scoreColumnName: string;
  officialEvaluation?: OfficialEvaluationLevel; // Đánh giá chính thức
  benchmarkGroup?: BenchmarkGroup | null;       // Nhóm điểm tham khảo
  status: ExcelRecordStatus;
  statusMessage: string;
  isDuplicateWarning?: boolean;
  duplicateReason?: string;
  isFormulaWithoutValue?: boolean;
}

export interface ScoreDistribution {
  under5: number;       // Điểm < 5
  from5To7: number;     // 5 <= Điểm < 7
  from7To9: number;     // 7 <= Điểm < 9
  from9To10: number;    // 9 <= Điểm <= 10
}

export interface GroupItemStats {
  count: number;
  percentage: number; // 0..100 (%) tính trên số HS có kết quả hợp lệ
}

// Phân bố chi tiết theo nhóm (cho cả Mode A và Mode B)
export interface GroupDistribution {
  xuatSac: GroupItemStats;
  gioi: GroupItemStats;
  kha: GroupItemStats;
  trungBinh: GroupItemStats;
  yeu: GroupItemStats;
}

export interface OfficialDistribution {
  tot: GroupItemStats;
  kha: GroupItemStats;
  dat: GroupItemStats;
  chuaDat: GroupItemStats;
  chuaDuDuLieu: GroupItemStats;
}

export interface ClassBreakdownItem {
  className: string;
  gradeBlock?: string;
  validCount: number;
  averageScore: number;
  minScore: number;
  maxScore: number;
  distribution: ScoreDistribution;
  benchmarkDistribution?: GroupDistribution;
  officialDistribution?: OfficialDistribution;
  missingDataCount?: number;
  totalStudents?: number;
  isLowScoreAlert?: boolean;
  lowScoreRate?: number;
}

export interface SubjectBreakdownItem {
  subjectName: string;
  validCount: number;
  averageScore: number;
  minScore: number;
  maxScore: number;
  distribution: ScoreDistribution;
}

export interface AggregatedStats {
  totalFiles: number;
  totalRecords: number;
  validCount: number;
  errorCount: number;
  duplicateCount: number;
  averageScore: number | null; // Đúng chuẩn trọng số sum(score)/validCount
  maxScore: number | null;
  minScore: number | null;
  distribution: ScoreDistribution;
  distributionPercentages: {
    under5: number;
    from5To7: number;
    from7To9: number;
    from9To10: number;
  };
  classBreakdown: ClassBreakdownItem[];
  subjectBreakdown: SubjectBreakdownItem[];
}

// ==========================================
// BẬC NÂNG CẤP: THỐNG KÊ TOÀN TRƯỜNG, THEO KHỐI & THEO LỚP
// ==========================================

export type SchoolReportScope = 'school' | 'grade' | 'class';
export type AnalysisMode = 'score_benchmark' | 'official_evaluation';

export interface GradeBlockAggregateItem {
  gradeBlock: string;
  classesCount: number;
  totalUniqueStudents: number;
  validStudents: number;
  missingDataCount: number;
  averageScore: number | null;
  minScore: number | null;
  maxScore: number | null;
  benchmarkDistribution: GroupDistribution;
  officialDistribution: OfficialDistribution;
  classes: ClassBreakdownItem[];
  lowPerformingClasses: string[]; // Các lớp có tỷ lệ điểm dưới 5 đáng chú ý (> 15%)
  missingClassesNote?: string;
}

export interface SchoolWideStats {
  scope: SchoolReportScope;
  analysisMode: AnalysisMode;
  schoolYear: string;
  semester: string;
  subject: string;
  totalClasses: number;
  totalUniqueStudents: number;
  validStudents: number;
  missingDataCount: number;
  averageScore: number | null;
  minScore: number | null;
  maxScore: number | null;
  benchmarkDistribution: GroupDistribution;
  officialDistribution: OfficialDistribution;
  gradeBlocks: GradeBlockAggregateItem[];
  classes: ClassBreakdownItem[];
  hasSufficientOfficialData: boolean;
  cutoffs: BenchmarkCutoffs;
  missingClassesWarning?: string;
}

export interface AiCommentaryResult {
  scopeText: string;
  modeText: string;
  overview: string;         // 1. Tổng quan
  distribution: string;     // 2. Phân bố kết quả
  comparison: string;       // 3. So sánh tương quan
  highlights: string;       // 4. Điểm sáng nổi bật
  attentionAreas: string;   // 5. Đối tượng / nhóm cần quan tâm
  recommendations: string;  // 6. Định hướng giải pháp cho BGH
  isAiGenerated: boolean;   // true nếu gọi API ngoài, false nếu chạy bộ quy tắc EduFlow
  providerNote: string;
  fullMarkdown: string;
}

// ==========================================
// BƯỚC 06: ĐỌC, TRÍCH XUẤT & TỔNG HỢP FILE PDF
// ==========================================

export type PdfReportType = 
  | 'grade_sheet'       // Loại 1: Bảng điểm học sinh (họ tên + điểm)
  | 'aggregate_report'  // Loại 2: Báo cáo thống kê tổng hợp (tổng số, tham gia, đạt, chưa đạt, tỷ lệ)
  | 'unclear';          // Loại 3: Chưa xác định được cấu trúc

export interface PdfTextLine {
  y: number;
  text: string;
  items: Array<{ str: string; x: number; y: number; width: number; height: number }>;
}

export interface PdfPageData {
  pageNumber: number;
  lines: PdfTextLine[];
  fullText: string;
  isScanned: boolean;
}

export interface PdfAggregateReportItem {
  id: string;
  fileId: string;
  fileName: string;
  pageNumber: number;
  reportTitle: string;
  className: string;
  subjectName: string;
  totalStudents: number | null;          // Tổng số học sinh
  participatingStudents: number | null;  // Số học sinh tham gia kiểm tra
  passedStudents: number | null;         // Số học sinh đạt
  notPassedStudents: number | null;      // Số học sinh chưa đạt
  passRate: number | null;               // Tỷ lệ đạt (%) trích xuất từ báo cáo
  averageScore: number | null;           // Điểm trung bình (nếu có trong báo cáo)
  isConsistent: boolean;                 // Số liệu nhất quán (Đạt + Chưa đạt === Tham gia)
  consistencyMessage: string;
  status: 'valid' | 'inconsistent' | 'missing_info' | 'unclear';
  statusMessage: string;
  rawText: string;
  isDuplicate?: boolean;
}

export interface MultiPdfFileItem {
  id: string;
  file: File;
  name: string;
  size: number;
  pageCount: number;
  reportType: PdfReportType;             // Nhận diện tự động
  userSelectedType: PdfReportType;       // Người dùng có thể chọn lại
  pages: PdfPageData[];
  isScanned: boolean;
  needsOcr: boolean;
  ocrProgress?: number;
  status: 'ready' | 'processing' | 'parsed' | 'error';
  errorMessage?: string;
  extractedAggregateReports: PdfAggregateReportItem[];
  extractedGradeRecords: ExcelRawRecord[];
  isIdenticalToOtherFile?: boolean;
  isIdenticalToOtherPdf?: boolean;
  identicalWithFileName?: string;
}

export interface PdfSynthesizedStats {
  totalReports: number;
  totalClasses: number;
  sumTotalStudents: number;
  sumParticipatingStudents: number;
  sumPassedStudents: number;
  sumNotPassedStudents: number;
  synthesizedPassRate: number | null;    // Đúng chuẩn trọng số: sum(đạt)/sum(tham gia)*100
  inconsistentReportsCount: number;
  classReports: PdfAggregateReportItem[];
}
