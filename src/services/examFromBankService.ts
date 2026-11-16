import type { 
  QuestionBankItem, 
  GeneratedExam, 
  ExamQuestion, 
  ExamMatrixItem, 
  ExamDifficultyDistribution
} from '../types';
import { calculateDiscreteQuestionCounts } from '../utils/discreteQuestionCalculator';
import { generateMatrixFromQuestions } from './geminiExamService';
import { isMatchingSubject } from '../utils/subjectHelper';

export interface ExamGenerationFromBankOptions {
  title: string;
  subject: string;
  grade: string;
  durationMinutes: number;
  questionFormat: 'mcq' | 'essay' | 'hybrid';
  totalQuestions: number;
  difficultyDistribution: ExamDifficultyDistribution;
  lessonTopicFilter?: string;
}

export interface ExamFromBankResult {
  success: boolean;
  exam?: GeneratedExam;
  missingReport?: {
    recognitionMissing: number;
    understandingMissing: number;
    applicationMissing: number;
    advancedMissing: number;
    totalMissing: number;
    totalAvailable: number;
    message: string;
  };
}

/**
 * Xáo trộn mảng ngẫu nhiên (Fisher-Yates shuffle)
 */
function shuffleArray<T>(array: T[]): T[] {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * TẠO ĐỀ THI TỪ NGÂN HÀNG CÂU HỎI ĐÃ ĐƯỢC DUYỆT
 * Tuân thủ nghiêm ngặt:
 * - Không tự ý sinh câu hỏi ngoài ngân hàng.
 * - Nếu thiếu câu hỏi ở mức độ nào, báo cáo chi tiết số lượng thiếu.
 * - Chỉ sử dụng câu hỏi có trạng thái 'approved'.
 */
export function generateExamFromQuestionBank(
  options: ExamGenerationFromBankOptions,
  bankQuestions: QuestionBankItem[]
): ExamFromBankResult {
  // 1. Lọc các câu hỏi trong ngân hàng phù hợp môn, lớp và đã được duyệt
  let candidateQuestions = bankQuestions.filter((q) => {
    const matchSubject = isMatchingSubject(q.subject, options.subject);
    const matchGrade = q.grade === options.grade;
    const isApproved = q.status === 'approved';
    return matchSubject && matchGrade && isApproved;
  });

  // Lọc thêm theo bài học / chủ đề nếu có
  if (options.lessonTopicFilter && options.lessonTopicFilter.trim()) {
    const filterKeyword = options.lessonTopicFilter.toLowerCase().trim();
    const specificCandidates = candidateQuestions.filter(
      (q) => q.lesson.toLowerCase().includes(filterKeyword) || q.topic.toLowerCase().includes(filterKeyword)
    );
    // Nếu có câu hỏi khớp bài học cụ thể thì ưu tiên
    if (specificCandidates.length > 0) {
      candidateQuestions = specificCandidates;
    }
  }

  // Lọc theo dạng câu hỏi nếu yêu cầu 100% trắc nghiệm hoặc 100% tự luận
  if (options.questionFormat === 'mcq') {
    candidateQuestions = candidateQuestions.filter((q) => q.questionType === 'mcq');
  } else if (options.questionFormat === 'essay') {
    candidateQuestions = candidateQuestions.filter((q) => q.questionType === 'essay');
  }

  // 2. Phân loại theo 4 mức độ nhận thức
  const poolRecognition = candidateQuestions.filter((q) => q.level === 'recognition');
  const poolUnderstanding = candidateQuestions.filter((q) => q.level === 'understanding');
  const poolApplication = candidateQuestions.filter((q) => q.level === 'application');
  const poolAdvanced = candidateQuestions.filter((q) => q.level === 'advanced');

  // 3. Tính số lượng câu yêu cầu cho từng mức độ
  const counts = calculateDiscreteQuestionCounts(
    options.totalQuestions,
    options.difficultyDistribution,
    options.questionFormat
  );

  // 4. Kiểm tra xem ngân hàng có đủ số câu theo từng mức độ hay không
  const missingR = Math.max(0, counts.recognition - poolRecognition.length);
  const missingU = Math.max(0, counts.understanding - poolUnderstanding.length);
  const missingA = Math.max(0, counts.application - poolApplication.length);
  const missingAdv = Math.max(0, counts.advanced - poolAdvanced.length);
  const totalMissing = missingR + missingU + missingA + missingAdv;

  if (totalMissing > 0) {
    const details: string[] = [];
    if (missingR > 0) details.push(`Nhận biết: thiếu ${missingR} câu (có ${poolRecognition.length}/${counts.recognition})`);
    if (missingU > 0) details.push(`Thông hiểu: thiếu ${missingU} câu (có ${poolUnderstanding.length}/${counts.understanding})`);
    if (missingA > 0) details.push(`Vận dụng: thiếu ${missingA} câu (có ${poolApplication.length}/${counts.application})`);
    if (missingAdv > 0) details.push(`Vận dụng cao: thiếu ${missingAdv} câu (có ${poolAdvanced.length}/${counts.advanced})`);

    return {
      success: false,
      missingReport: {
        recognitionMissing: missingR,
        understandingMissing: missingU,
        applicationMissing: missingA,
        advancedMissing: missingAdv,
        totalMissing,
        totalAvailable: candidateQuestions.length,
        message: `Ngân hàng câu hỏi hiện không đủ số lượng câu đã duyệt để tạo đề (${details.join(', ')}). Vui lòng import bổ sung thêm câu hỏi vào ngân hàng hoặc giảm bớt số lượng câu yêu cầu.`
      }
    };
  }

  // 5. Ngân hàng đủ câu hỏi: Lấy ngẫu nhiên các câu hỏi cho từng mức độ
  const selectedR = shuffleArray(poolRecognition).slice(0, counts.recognition);
  const selectedU = shuffleArray(poolUnderstanding).slice(0, counts.understanding);
  const selectedA = shuffleArray(poolApplication).slice(0, counts.application);
  const selectedAdv = shuffleArray(poolAdvanced).slice(0, counts.advanced);

  // Sắp xếp tuần tự từ dễ đến khó (Nhận biết -> Thông hiểu -> Vận dụng -> Vận dụng cao)
  const combinedRaw: QuestionBankItem[] = [...selectedR, ...selectedU, ...selectedA, ...selectedAdv];

  // Nếu là đề kết hợp, đảm bảo các câu trắc nghiệm đứng trước, tự luận đứng sau
  if (options.questionFormat === 'hybrid') {
    combinedRaw.sort((a, b) => {
      if (a.questionType === 'mcq' && b.questionType === 'essay') return -1;
      if (a.questionType === 'essay' && b.questionType === 'mcq') return 1;
      return 0;
    });
  }

  // 6. Tính điểm số cân bằng thang điểm 10.0
  const finalQuestions: ExamQuestion[] = [];
  let calculatedScore = 0;
  const pointsPerQuestion = Number((10.0 / combinedRaw.length).toFixed(2));

  combinedRaw.forEach((q, idx) => {
    const qNum = idx + 1;
    const pts = q.points && q.points > 0 ? q.points : pointsPerQuestion;
    calculatedScore += pts;

    finalQuestions.push({
      id: `exam-q-${idx + 1}-${q.id}`,
      questionNumber: qNum,
      type: q.questionType,
      level: q.level,
      questionText: q.questionText,
      options: q.questionType === 'mcq' ? q.options : undefined,
      correctAnswer: q.correctAnswer,
      solutionExplanation: q.solutionExplanation || 'Xem hướng dẫn chi tiết trong ngân hàng câu hỏi.',
      points: pts,
      lessonPlanReference: `${q.topic} – ${q.lesson} (${q.source || 'Ngân hàng đề'})`,
      isApproved: true
    });
  });

  // Tự động dựng ma trận đề thi
  const matrix: ExamMatrixItem[] = generateMatrixFromQuestions(
    finalQuestions,
    options.lessonTopicFilter || options.title
  );

  const exam: GeneratedExam = {
    id: `exam-${Date.now()}`,
    title: options.title,
    subject: options.subject,
    grade: options.grade,
    durationMinutes: options.durationMinutes,
    questionFormat: options.questionFormat,
    totalQuestions: finalQuestions.length,
    totalScore: Number(calculatedScore.toFixed(2)),
    variantCode: '101',
    questions: finalQuestions,
    matrix,
    lessonPlanSummary: {
      fileName: 'Ngân hàng câu hỏi EduFlow',
      lessonTitle: options.lessonTopicFilter || options.title,
      objectivesSummary: `Tạo từ ngân hàng câu hỏi đã kiểm duyệt (${candidateQuestions.length} câu khả dụng)`
    },
    status: 'draft',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };

  return {
    success: true,
    exam
  };
}
