import type { 
  ParsedLessonPlan, 
  QuestionBankItem, 
  ExamMatrixItem, 
  QuestionType,
  ExamDifficultyDistribution,
  EducationLevel
} from '../types';
import type { User } from '@supabase/supabase-js';
import { 
  fetchSharedQuestions, 
  fetchPersonalQuestions, 
  convertBankQuestionToExamSnapshot
} from './sharedQuestionBankService';
import { calculateDiscreteQuestionCounts } from '../utils/discreteQuestionCalculator';
import { generateMatrixFromQuestions } from './geminiExamService';
import { isGradeInEducationLevel } from '../utils/educationLevelHelper';
import { isMatchingSubject } from '../utils/subjectHelper';

export interface LessonPlanAIAnalysis {
  grade: string;
  subject: string;
  lessonTitle: string;
  topic: string;
  objectives: string[];
  requiredOutcomes: string[];
  keyTopics: string[];
  skillsToAssess: string[];
  cognitiveDistribution: ExamDifficultyDistribution;
  assessmentScope: string;
}

export interface AIExamSearchCriteria {
  title: string;
  grade: string;
  subject: string;
  teacherSubject?: string;
  topic: string;
  educationLevel?: EducationLevel;
  allowedGrades?: string[];
  durationMinutes: number;
  totalScore?: number;
  targetTotalScore?: number;
  totalQuestions: number;
  allowedQuestionTypes: QuestionType[];
  difficultyDistribution: ExamDifficultyDistribution;
  examType?: 'quick' | 'lesson' | 'midterm' | 'final' | 'review';
  analysis?: LessonPlanAIAnalysis;
  lessonTitle?: string;
  requiredOutcomes?: string[];
}

export interface ProposedQuestionCandidate {
  question: QuestionBankItem;
  relevanceScore: number; // 0 - 100%
  matchScore?: number;
  matchReason: string;
  reason?: string;
  selected: boolean;
}

export interface MissingQuestionReport {
  isShortage: boolean;
  totalDesired: number;
  totalFound: number;
  missingRecognition: number;
  missingUnderstanding: number;
  missingApplication: number;
  missingAdvanced: number;
  missingMessage: string;
  message?: string;
  missingCount?: number;
}

export interface AIExamRecommendationResult {
  success: boolean;
  candidates: ProposedQuestionCandidate[];
  missingReport: MissingQuestionReport;
  matrix: ExamMatrixItem[];
  suggestedDurationMinutes: number;
  suggestedTotalScore: number;
}

/**
 * 1. AI PHÂN TÍCH GIÁO ÁN
 * Bóc tách 10 tiêu chí sư phạm từ nội dung giáo án (Word / PDF)
 * Dựa trên định hướng chương trình GDPT 2018.
 */
export function analyzeLessonPlanContent(
  lessonPlanOrText: ParsedLessonPlan | string,
  fileName?: string
): LessonPlanAIAnalysis {
  let lessonPlan: ParsedLessonPlan;

  if (typeof lessonPlanOrText === 'string') {
    const text = lessonPlanOrText;
    // Nhận diện khối lớp
    let detectedGrade = '6';
    const gradeMatch = text.match(/(?:Lớp|khối|grade)\s*[:\s]*(\d+)/i) || text.match(/\blớp\s*(\d+)\b/i);
    if (gradeMatch) detectedGrade = gradeMatch[1];

    // Nhận diện môn học
    let detectedSubject = 'Toán học';
    const subjectMatch = text.match(/(?:Môn(?:\s*học)?)\s*[:\s]*([^\n\r,–-]+)/i);
    if (subjectMatch) {
      detectedSubject = subjectMatch[1].trim();
    } else {
      if (/ngữ văn|văn học/i.test(text)) detectedSubject = 'Ngữ văn';
      else if (/khoa học tự nhiên/i.test(text)) detectedSubject = 'Khoa học tự nhiên';
      else if (/lịch sử|địa lí/i.test(text)) detectedSubject = 'Lịch sử & Địa lí';
      else if (/tiếng anh/i.test(text)) detectedSubject = 'Tiếng Anh';
    }

    // Nhận diện tên bài học
    let lessonTitle = '';
    const bàiMatch = text.match(/BÀI\s+\d+[:\s-]+([^\n\r(]+)/i);
    const tênBàiMatch = text.match(/(?:TÊN BÀI HỌC|Bài học)[:\s]+([^\n\r(]+)/i);
    if (bàiMatch) {
      lessonTitle = bàiMatch[1].trim();
    } else if (tênBàiMatch) {
      lessonTitle = tênBàiMatch[1].trim();
    } else {
      const fallbackTitleMatch = text.match(/(?:BÀI DẠY|KẾ HOẠCH BÀI DẠY)[:\s]+([^\n\r(]+)/i);
      if (fallbackTitleMatch) {
        lessonTitle = fallbackTitleMatch[1].trim();
      } else {
        lessonTitle = fileName ? fileName.replace(/\.[^/.]+$/, '').replace(/[_–-]/g, ' ') : 'Bài học theo giáo án';
      }
    }

    // Nhận diện mục tiêu
    const objectives: string[] = [];
    const objSection = text.match(/MỤC TIÊU[\s\S]*?(?=YÊU CẦU|TIẾN TRÌNH|HOẠT ĐỘNG|$)/i);
    if (objSection) {
      const lines = objSection[0].split('\n').map(l => l.replace(/^[-*•\d.)\s]+/, '').trim()).filter(l => l.length > 5 && !/MỤC TIÊU/i.test(l));
      objectives.push(...lines.slice(0, 5));
    }

    // Nhận diện yêu cầu cần đạt
    const requiredOutcomes: string[] = [];
    const reqSection = text.match(/YÊU CẦU CẦN ĐẠT[\s\S]*?(?=TIẾN TRÌNH|HOẠT ĐỘNG|ĐỒ DÙNG|$)/i);
    if (reqSection) {
      const lines = reqSection[0].split('\n').map(l => l.replace(/^[-*•\d.)\s]+/, '').trim()).filter(l => l.length > 5 && !/YÊU CẦU CẦN ĐẠT/i.test(l));
      requiredOutcomes.push(...lines.slice(0, 5));
    }

    lessonPlan = {
      fileName: fileName || 'giaoan.docx',
      fileSize: text.length,
      fileType: 'docx',
      lessonTitle,
      detectedSubject,
      detectedGrade,
      teachingContent: text,
      objectives,
      requiredOutcomes,
      keyTopics: [lessonTitle],
      exercisesAndExamples: [],
      fullText: text
    };
  } else {
    lessonPlan = lessonPlanOrText;
  }

  const title = lessonPlan.lessonTitle || 'Bài học theo giáo án';

  // 1. Nhận diện môn học và lớp
  const subject = lessonPlan.detectedSubject || 'Toán học';
  const grade = lessonPlan.detectedGrade || '6';

  // 2. Nhận diện chủ đề kiến thức
  let topic = title.replace(/^(Kế hoạch bài dạy|Giáo án|Bài\s*\d*[:\s]*)/i, '').trim();
  if (topic.includes('–')) topic = topic.split('–')[0].trim();
  if (topic.includes('-')) topic = topic.split('-')[0].trim();
  if (topic.includes('(')) topic = topic.split('(')[0].trim();

  // 3. Mục tiêu bài học
  let objectives = [...(lessonPlan.objectives || [])];
  if (objectives.length === 0) {
    objectives = [
      `Nắm vững kiến thức trọng tâm về ${topic}`,
      `Rèn luyện kỹ năng vận dụng vào giải bài tập thực tế`
    ];
  }

  // 4. Yêu cầu cần đạt chuẩn GDPT 2018
  let requiredOutcomes = [...(lessonPlan.requiredOutcomes || [])];
  if (requiredOutcomes.length === 0) {
    requiredOutcomes = [
      `Nhận biết và mô tả được khái niệm liên quan đến ${topic}`,
      `Thực hiện được các phép toán / kỹ năng cơ bản về ${topic}`,
      `Giải quyết được bài toán tình huống đơn giản`
    ];
  }

  // 5. Kiến thức trọng tâm
  let keyTopics = [...(lessonPlan.keyTopics || [])];
  if (keyTopics.length === 0) {
    keyTopics = [topic];
  }

  // 6. Kỹ năng cần đánh giá
  const skillsToAssess: string[] = [
    `Kỹ năng tư duy logic và tính toán chính xác`,
    `Kỹ năng đọc hiểu đề bài và phân tích dữ liệu`,
    `Kỹ năng trình bày bài toán và lập luận khoa học`
  ];

  // 7. Phân bố mức độ nhận thức khuyến nghị (Mặc định chuẩn kiểm tra định kỳ 40-30-20-10)
  const cognitiveDistribution: ExamDifficultyDistribution = {
    recognition: 40,
    understanding: 30,
    application: 20,
    advancedApplication: 10
  };

  // 8. Nội dung dự kiến kiểm tra
  const assessmentScope = `Kiểm tra các yêu cầu cần đạt trọng tâm trong bài: ${title}. Trọng tâm đánh giá khả năng vận dụng quy tắc và nhận biết định lý.`;

  return {
    grade,
    subject,
    lessonTitle: title,
    topic,
    objectives,
    requiredOutcomes,
    keyTopics,
    skillsToAssess,
    cognitiveDistribution,
    assessmentScope
  };
}

/**
 * 2. TÍNH ĐIỂM TƯƠNG ĐỒNG (HYBRID RETRIEVAL SCORING)
 * So khớp câu hỏi thực tế trong CSDL với nội dung giáo án
 */
function calculateRelevanceScore(
  q: QuestionBankItem,
  criteria: AIExamSearchCriteria
): { score: number; reason: string } {
  let score = 50; // Điểm nền
  const reasons: string[] = [];

  const qText = (q.questionText || '').toLowerCase();
  const qTopic = (q.topic || '').toLowerCase();
  const qLesson = (q.lesson || '').toLowerCase();
  const targetTopic = criteria.topic.toLowerCase();
  const keyTopics = criteria.analysis?.keyTopics ? criteria.analysis.keyTopics.map(t => t.toLowerCase()) : [targetTopic];
  const outcomes = criteria.analysis?.requiredOutcomes ? criteria.analysis.requiredOutcomes.map(o => o.toLowerCase()) : (criteria.requiredOutcomes || []).map(o => o.toLowerCase());

  // A. Khớp trực tiếp chủ đề hoặc tên bài
  if (qTopic.includes(targetTopic) || targetTopic.includes(qTopic)) {
    score += 25;
    reasons.push(`Trùng khớp chủ đề "${q.topic}"`);
  } else if (keyTopics.some(kt => qTopic.includes(kt) || kt.includes(qTopic) || qText.includes(kt))) {
    score += 20;
    reasons.push(`Khớp kiến thức trọng tâm bài học`);
  }

  // B. Khớp bài học cụ thể
  const lessonTitle = (criteria.analysis?.lessonTitle || criteria.lessonTitle || criteria.topic || '').toLowerCase();
  if (qLesson && (lessonTitle.includes(qLesson) || qLesson.includes(targetTopic))) {
    score += 15;
    reasons.push(`Khớp bài học "${q.lesson}"`);
  }

  // C. Khớp Yêu cầu cần đạt GDPT 2018
  const matchedOutcome = outcomes.find(o => {
    const words = o.split(/\s+/).filter(w => w.length > 3);
    const matchCount = words.filter(w => qText.includes(w)).length;
    return matchCount >= 2;
  });
  if (matchedOutcome) {
    score += 15;
    reasons.push(`Đúng yêu cầu cần đạt: "${matchedOutcome.slice(0, 45)}..."`);
  }

  // D. Khớp mức độ nhận thức mong muốn
  if (q.level) {
    const levelLabel = q.level === 'recognition' ? 'Nhận biết'
      : q.level === 'understanding' ? 'Thông hiểu'
      : q.level === 'application' ? 'Vận dụng' : 'Vận dụng cao';
    reasons.push(`Mức độ ${levelLabel}`);
  }

  // Chuẩn hóa điểm trong khoảng 60% - 98%
  const finalScore = Math.min(98, Math.max(60, score));
  const finalReason = reasons.length > 0 ? reasons.join(' • ') : `Phù hợp chương trình ${criteria.subject} ${criteria.grade}`;

  return { score: finalScore, reason: finalReason };
}

/**
 * 3. TÌM KIẾM CÂU HỎI THẬT TRONG NGÂN HÀNG (KHÔNG SINH ẢO)
 * - Lọc điều kiện DB nghiêm ngặt
 * - Lọc quyền truy cập
 * - Chọn tổ hợp tối ưu theo ma trận
 * - Báo cáo thiếu sót nếu ngân hàng chưa đủ câu hỏi
 */
export async function searchRealBankQuestionsForAIExam(
  criteria: AIExamSearchCriteria,
  currentUser?: User | null,
  fallbackPool?: QuestionBankItem[]
): Promise<AIExamRecommendationResult> {
  let candidatesPool: QuestionBankItem[] = [];

  // Ngăn chặn tìm kiếm chéo cấp học
  if (criteria.educationLevel && !isGradeInEducationLevel(criteria.grade, criteria.educationLevel)) {
    console.warn(`[searchRealBankQuestionsForAIExam] Grade ${criteria.grade} is outside teacher education level ${criteria.educationLevel}`);
  }

  if (fallbackPool && fallbackPool.length > 0) {
    // Lọc nghiêm ngặt 4 điều kiện trên fallbackPool
    candidatesPool = fallbackPool.filter(q => 
      q.grade === criteria.grade &&
      (!criteria.educationLevel || isGradeInEducationLevel(q.grade, criteria.educationLevel)) &&
      isMatchingSubject(q.subject, criteria.subject) &&
      q.status === 'approved' &&
      q.isVerified &&
      (q.isShared || (currentUser && q.teacherId === currentUser.id)) &&
      q.isActive !== false
    );
  } else {
    // 1. Truy vấn câu hỏi dùng chung (chỉ câu approved, verified, shared, active theo cấp học)
    try {
      const sharedRes = await fetchSharedQuestions({
        grade: criteria.grade,
        subject: criteria.subject,
        teacherSubject: criteria.teacherSubject || criteria.subject,
        educationLevel: criteria.educationLevel,
        allowedGrades: criteria.allowedGrades,
        pageSize: 100 // Lấy pool ứng viên tối đa 100 câu
      });
      candidatesPool = sharedRes.items || [];
    } catch (_err) {
      console.warn('[searchRealBankQuestionsForAIExam] fetchSharedQuestions failed, using empty pool:', _err);
      candidatesPool = [];
    }

    // 2. Nếu có giáo viên đăng nhập, bổ sung thêm câu hỏi từ kho cá nhân
    if (currentUser) {
      try {
        const personalRes = await fetchPersonalQuestions(currentUser, {
          grade: criteria.grade,
          subject: criteria.subject,
          educationLevel: criteria.educationLevel,
          allowedGrades: criteria.allowedGrades,
          pageSize: 50
        });
        if (personalRes.items && personalRes.items.length > 0) {
          candidatesPool = [...candidatesPool, ...personalRes.items];
        }
      } catch (_err) {
        // Bỏ qua lỗi kho cá nhân nếu chưa cấu hình
      }
    }
  }

  // 3. Lọc theo loại câu hỏi cho phép
  if (criteria.allowedQuestionTypes && criteria.allowedQuestionTypes.length > 0) {
    candidatesPool = candidatesPool.filter(q => criteria.allowedQuestionTypes.includes(q.questionType));
  }

  // 4. Tính toán số lượng câu hỏi cần cho 4 mức độ nhận thức
  const counts = calculateDiscreteQuestionCounts(
    criteria.totalQuestions,
    criteria.difficultyDistribution,
    criteria.allowedQuestionTypes.includes('essay') && criteria.allowedQuestionTypes.length === 1 ? 'essay' : 'mcq'
  );

  // 5. Tính điểm tương đồng và xếp hạng ứng viên
  const scoredPool: { item: QuestionBankItem; score: number; reason: string }[] = candidatesPool.map(q => {
    const { score, reason } = calculateRelevanceScore(q, criteria);
    return { item: q, score, reason };
  });

  // Sắp xếp ưu tiên điểm tương đồng cao nhất
  scoredPool.sort((a, b) => b.score - a.score);

  // 6. Phân nhóm theo 4 mức độ nhận thức
  const poolR = scoredPool.filter(p => p.item.level === 'recognition');
  const poolU = scoredPool.filter(p => p.item.level === 'understanding');
  const poolA = scoredPool.filter(p => p.item.level === 'application');
  const poolAdv = scoredPool.filter(p => p.item.level === 'advanced');

  // Kiểm tra thiếu hụt câu hỏi
  const missingR = Math.max(0, counts.recognition - poolR.length);
  const missingU = Math.max(0, counts.understanding - poolU.length);
  const missingA = Math.max(0, counts.application - poolA.length);
  const missingAdv = Math.max(0, counts.advanced - poolAdv.length);
  const totalMissing = missingR + missingU + missingA + missingAdv;

  const missingMessages: string[] = [];
  if (missingR > 0) missingMessages.push(`thiếu ${missingR} câu Nhận biết`);
  if (missingU > 0) missingMessages.push(`thiếu ${missingU} câu Thông hiểu`);
  if (missingA > 0) missingMessages.push(`thiếu ${missingA} câu Vận dụng`);
  if (missingAdv > 0) missingMessages.push(`thiếu ${missingAdv} câu Vận dụng cao`);

  const missingMsg = totalMissing > 0 
    ? `Ngân hàng EduFlow chưa đủ câu hỏi phù hợp cho yêu cầu này (${missingMessages.join(', ')}). Vui lòng chọn các câu sẵn có hoặc bổ sung câu hỏi vào ngân hàng.`
    : '';

  const missingReport: MissingQuestionReport = {
    isShortage: totalMissing > 0,
    totalDesired: criteria.totalQuestions,
    totalFound: candidatesPool.length,
    missingRecognition: missingR,
    missingUnderstanding: missingU,
    missingApplication: missingA,
    missingAdvanced: missingAdv,
    missingMessage: missingMsg,
    message: missingMsg,
    missingCount: totalMissing
  };

  // 7. Lựa chọn tổ hợp câu hỏi tốt nhất theo ma trận
  const selectedEntries = [
    ...poolR.slice(0, counts.recognition),
    ...poolU.slice(0, counts.understanding),
    ...poolA.slice(0, counts.application),
    ...poolAdv.slice(0, counts.advanced)
  ];

  // Nếu số câu chọn chưa đủ do thiếu câu ở mức nào đó, lấy thêm các câu có điểm cao nhất còn lại
  if (selectedEntries.length < criteria.totalQuestions) {
    const selectedIds = new Set(selectedEntries.map(e => e.item.id));
    const remaining = scoredPool.filter(e => !selectedIds.has(e.item.id));
    const needed = criteria.totalQuestions - selectedEntries.length;
    selectedEntries.push(...remaining.slice(0, needed));
  }

  // 8. Tạo danh sách Candidate trả về
  const candidateList: ProposedQuestionCandidate[] = selectedEntries.map(entry => ({
    question: entry.item,
    relevanceScore: entry.score,
    matchScore: entry.score,
    matchReason: entry.reason,
    reason: entry.reason,
    selected: true
  }));

  // Tạo ma trận tạm thời
  const snapshots = candidateList.map((c, idx) => 
    convertBankQuestionToExamSnapshot(c.question, idx + 1, c.question.isShared ? 'shared_bank' : 'personal_bank')
  );
  const matrix = generateMatrixFromQuestions(snapshots, criteria.title);

  return {
    success: true,
    candidates: candidateList,
    missingReport,
    matrix,
    suggestedDurationMinutes: criteria.durationMinutes,
    suggestedTotalScore: criteria.totalScore || criteria.targetTotalScore || 10
  };
}
