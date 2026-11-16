import type { 
  GenerateExamRequest, 
  GeneratedExam, 
  ExamQuestion, 
  ExamMatrixItem,
  CognitiveLevel
} from '../types';
import { calculateDiscreteQuestionCounts } from '../utils/discreteQuestionCalculator';

/**
 * Gọi Gemini API phía Server/Proxy để tạo bộ đề thi bám sát giáo án và chuẩn GDPT 2018.
 * API Key được bảo vệ phía server, không lộ ra client.
 */
export async function callGeminiToGenerateExam(
  req: GenerateExamRequest,
  apiKey: string
): Promise<GeneratedExam> {
  if (!apiKey || apiKey.trim() === '') {
    throw new Error('MISSING_API_KEY: Chưa cấu hình GEMINI_API_KEY trong biến môi trường server (.env.local).');
  }

  // 1. Tính toán phân bổ số câu nguyên chính xác
  const counts = calculateDiscreteQuestionCounts(
    req.totalQuestions,
    req.difficultyDistribution,
    req.questionFormat
  );

  // 2. Chuẩn bị prompt với chỉ thị sư phạm GDPT nghiêm ngặt
  const prompt = buildGeminiExamPrompt(req, counts);

  // 3. Gọi Gemini API (Sử dụng gemini-2.5-flash hoặc gemini-1.5-flash)
  const models = ['gemini-2.5-flash', 'gemini-1.5-flash', 'gemini-1.5-pro'];
  let lastError: Error | null = null;
  let rawJsonText = '';

  for (const model of models) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 65000); // 65s timeout

      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.25, // Độ chuẩn xác học thuật cao, giảm thiểu sáng tạo sai lệch
            topP: 0.85,
            responseMimeType: 'application/json'
          }
        })
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        const errBody = await response.text();
        throw new Error(`Gemini API HTTP ${response.status}: ${errBody}`);
      }

      const resData = await response.json();
      const candidateText = resData.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!candidateText) {
        throw new Error('Gemini API trả về nội dung rỗng (No text candidate).');
      }

      rawJsonText = candidateText;
      break; // Thành công với model này
    } catch (err: any) {
      lastError = err;
      if (err.name === 'AbortError') {
        throw new Error('Quá thời gian chờ phản hồi từ Gemini API (Timeout 65s). Vui lòng thử lại với số câu ít hơn.');
      }
      console.warn(`Lỗi khi gọi model ${model}, đang thử model tiếp theo...`, err.message);
    }
  }

  if (!rawJsonText && lastError) {
    throw new Error(`Không thể kết nối đến Gemini AI: ${lastError.message}`);
  }

  // 4. Bóc tách và thẩm định cú pháp JSON
  let parsedData: any;
  try {
    parsedData = JSON.parse(rawJsonText);
  } catch (err: any) {
    throw new Error(`Dữ liệu AI trả về không đúng định dạng JSON: ${err.message}`);
  }

  // 5. Thẩm định và chuẩn hóa dữ liệu đề thi
  return validateAndFormatGeneratedExam(parsedData, req, counts);
}

/**
 * Xây dựng prompt chi tiết hướng dẫn AI tạo câu hỏi bám sát giáo án và GDPT
 */
function buildGeminiExamPrompt(
  req: GenerateExamRequest,
  counts: ReturnType<typeof calculateDiscreteQuestionCounts>
): string {
  const pointsPerQuestion = Number((10.0 / req.totalQuestions).toFixed(2));

  return `
Bạn là Chuyên gia Khảo thí và Giáo viên Giỏi Bộ Giáo dục và Đào tạo Việt Nam theo Chương trình GDPT 2018.
Nhiệm vụ của bạn là soạn một bộ đề kiểm tra CHÍNH THỨC, TUYỆT ĐỐI CHÍNH XÁC về kiến thức, bám sát 100% nội dung giáo án và yêu cầu cần đạt được cung cấp dưới đây.

================ THÔNG TIN ĐỀ KIỂM TRA ================
- Tên bài kiểm tra: ${req.title}
- Môn học: ${req.subject}
- Lớp: ${req.grade}
- Thời gian làm bài: ${req.durationMinutes} phút
- Dạng câu hỏi: ${req.questionFormat === 'mcq' ? '100% Trắc nghiệm khách quan 4 lựa chọn (A, B, C, D)' : req.questionFormat === 'essay' ? '100% Tự luận có lời giải và biểu điểm' : `Kết hợp (${counts.mcqCount} câu Trắc nghiệm + ${counts.essayCount} câu Tự luận)`}
- Tổng số câu hỏi: ĐÚNG ${req.totalQuestions} CÂU

================ CẤU TRÚC PHÂN BỔ MỨC ĐỘ BẮT BUỘC ================
1. Nhận biết (Recognition): ĐÚNG ${counts.recognition} CÂU (Kiểm tra định nghĩa, công thức, nhận diện trực tiếp từ giáo án).
2. Thông hiểu (Understanding): ĐÚNG ${counts.understanding} CÂU (Kiểm tra so sánh, phân biệt, phép tính cơ bản 1-2 bước).
3. Vận dụng (Application): ĐÚNG ${counts.application} CÂU (Tính toán tổng hợp, kết hợp quy tắc, bài toán thực tế đơn giản).
4. Vận dụng cao (Advanced): ĐÚNG ${counts.advanced} CÂU (Tính nhanh thông minh, tìm x nâng cao, bài toán thực tiễn phức tạp).

================ CĂN CỨ PHÁP LÝ & YÊU CẦU CẦN ĐẠT GDPT 2018 ================
${req.gdptGrounding && req.gdptGrounding.length > 0 ? req.gdptGrounding.map((g, i) => `${i + 1}. ${g}`).join('\n') : 'Bám sát Yêu cầu cần đạt chương trình môn học theo Thông tư 32/2018/TT-BGDĐT.'}

================ NỘI DUNG GIÁO ÁN GIÁO VIÊN TẢI LÊN (CĂN CỨ TỐI CAO) ================
Tên bài học: ${req.lessonPlan.lessonTitle}
Mục tiêu bài học:
${req.lessonPlan.objectives.map((o) => `• ${o}`).join('\n')}
Nội dung bài dạy & ví dụ:
${req.lessonPlan.contentSnippet.slice(0, 8000)}

================ QUY TẮC BẮT BUỘC KHÔNG ĐƯỢC VI PHẠM ================
1. Mọi câu hỏi PHẢI có căn cứ trực tiếp từ giáo án trên. KHÔNG tự ý bịa thêm kiến thức chưa học.
2. Với môn Toán: Độ chính xác toán học tuyệt đối. Ví dụ (-8) + 5 = -3 (không được tính nhầm).
3. Câu trắc nghiệm (MCQ): Bắt buộc có đúng 4 phương án bắt đầu bằng "A. ", "B. ", "C. ", "D. ". Duy nhất 1 phương án đúng. Các phương án nhiễu phải hợp lý, phản ánh sai sót phổ biến của học sinh.
4. Lời giải (solutionExplanation): Trình bày ngắn gọn, dễ hiểu để giáo viên dùng làm hướng dẫn chấm.
5. Căn cứ giáo án (lessonPlanReference): Ghi rõ dòng hoặc nội dung kiến thức trong giáo án làm cơ sở cho câu hỏi.
6. Thang điểm: Tổng điểm toàn bộ đề thi phải cộng lại đúng bằng 10.0 điểm. Điểm dự kiến mỗi câu khoảng ${pointsPerQuestion} điểm (có thể điều chỉnh tự luận cao hơn trắc nghiệm nhưng tổng phải là 10.0).

================ YÊU CẦU ĐỊNH DẠNG JSON TRẢ VỀ ================
Bắt buộc trả về duy nhất 1 JSON object theo đúng schema sau:
{
  "title": "${req.title}",
  "subject": "${req.subject}",
  "grade": "${req.grade}",
  "durationMinutes": ${req.durationMinutes},
  "totalQuestions": ${req.totalQuestions},
  "totalScore": 10.0,
  "matrix": [
    {
      "topic": "Tên chủ đề / nội dung kiến thức",
      "recognitionCount": 2,
      "recognitionPoints": 2.0,
      "understandingCount": 1,
      "understandingPoints": 1.0,
      "applicationCount": 1,
      "applicationPoints": 1.0,
      "advancedCount": 0,
      "advancedPoints": 0.0,
      "totalQuestions": 4,
      "totalPoints": 4.0
    }
  ],
  "questions": [
    {
      "questionNumber": 1,
      "type": "mcq",
      "level": "recognition",
      "questionText": "Nội dung câu hỏi...",
      "options": ["A. ...", "B. ...", "C. ...", "D. ..."],
      "correctAnswer": "A",
      "solutionExplanation": "Giải thích chi tiết...",
      "points": 1.0,
      "lessonPlanReference": "Mục I.1 giáo án..."
    }
  ]
}
`;
}

/**
 * Thẩm định dữ liệu JSON từ AI trước khi cho phép hiển thị hoặc lưu
 */
function validateAndFormatGeneratedExam(
  data: any,
  req: GenerateExamRequest,
  _counts: ReturnType<typeof calculateDiscreteQuestionCounts>
): GeneratedExam {
  if (!data || typeof data !== 'object') {
    throw new Error('Dữ liệu AI trả về không phải là một đối tượng hợp lệ.');
  }

  const rawQuestions: any[] = Array.isArray(data.questions) ? data.questions : [];
  if (rawQuestions.length === 0) {
    throw new Error('AI không sinh ra câu hỏi nào trong bộ đề.');
  }

  const formattedQuestions: ExamQuestion[] = [];
  let calculatedScore = 0;

  rawQuestions.forEach((q, idx) => {
    const qNum = idx + 1;
    const qType = q.type === 'essay' ? 'essay' : 'mcq';
    let qLevel: CognitiveLevel = 'recognition';
    if (['recognition', 'understanding', 'application', 'advanced'].includes(q.level)) {
      qLevel = q.level;
    }

    // Xử lý options cho câu trắc nghiệm
    let options: string[] | undefined = undefined;
    if (qType === 'mcq') {
      if (Array.isArray(q.options) && q.options.length >= 4) {
        options = q.options.slice(0, 4).map((opt: string, i: number) => {
          const prefix = ['A', 'B', 'C', 'D'][i];
          const cleanText = opt.replace(/^[A-D][.:)]\s*/i, '').trim();
          return `${prefix}. ${cleanText}`;
        });
      } else {
        // Dự phòng nếu AI quên 4 options
        options = [
          'A. Đáp án A',
          'B. Đáp án B',
          'C. Đáp án C',
          'D. Đáp án D'
        ];
      }
    }

    // Chuẩn hóa correctAnswer
    let correctAnswer = String(q.correctAnswer || 'A').trim().toUpperCase();
    if (qType === 'mcq' && !['A', 'B', 'C', 'D'].includes(correctAnswer)) {
      // Nếu AI trả về cả câu text, tìm ký tự đầu
      const firstChar = correctAnswer.charAt(0);
      correctAnswer = ['A', 'B', 'C', 'D'].includes(firstChar) ? firstChar : 'A';
    }

    const points = typeof q.points === 'number' && q.points > 0 
      ? Number(q.points.toFixed(2)) 
      : Number((10.0 / rawQuestions.length).toFixed(2));

    calculatedScore += points;

    formattedQuestions.push({
      id: `q-${Date.now()}-${qNum}`,
      questionNumber: qNum,
      type: qType,
      level: qLevel,
      questionText: q.questionText || `Câu ${qNum}: [Thiếu nội dung câu hỏi]`,
      options,
      correctAnswer,
      solutionExplanation: q.solutionExplanation || 'Không có giải thích chi tiết.',
      points,
      lessonPlanReference: q.lessonPlanReference || req.lessonPlan.lessonTitle,
      isApproved: true
    });
  });

  // Tự động tổng hợp ma trận đề nếu AI trả về thiếu
  let matrix: ExamMatrixItem[] = [];
  if (Array.isArray(data.matrix) && data.matrix.length > 0) {
    matrix = data.matrix.map((m: any) => ({
      topic: m.topic || req.lessonPlan.lessonTitle,
      recognitionCount: Number(m.recognitionCount) || 0,
      recognitionPoints: Number(m.recognitionPoints) || 0,
      understandingCount: Number(m.understandingCount) || 0,
      understandingPoints: Number(m.understandingPoints) || 0,
      applicationCount: Number(m.applicationCount) || 0,
      applicationPoints: Number(m.applicationPoints) || 0,
      advancedCount: Number(m.advancedCount) || 0,
      advancedPoints: Number(m.advancedPoints) || 0,
      totalQuestions: Number(m.totalQuestions) || 0,
      totalPoints: Number(m.totalPoints) || 0,
    }));
  } else {
    // Tự sinh ma trận từ danh sách câu hỏi thực tế
    matrix = generateMatrixFromQuestions(formattedQuestions, req.lessonPlan.lessonTitle);
  }

  return {
    id: `exam-${Date.now()}`,
    title: data.title || req.title,
    subject: data.subject || req.subject,
    grade: data.grade || req.grade,
    durationMinutes: Number(data.durationMinutes) || req.durationMinutes,
    questionFormat: req.questionFormat,
    totalQuestions: formattedQuestions.length,
    totalScore: Number(calculatedScore.toFixed(2)),
    variantCode: '101',
    questions: formattedQuestions,
    matrix,
    lessonPlanSummary: {
      fileName: req.lessonPlan.fileName,
      lessonTitle: req.lessonPlan.lessonTitle,
      objectivesSummary: req.lessonPlan.objectives.join('; ')
    },
    status: 'draft',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
}

/**
 * Tự động tổng hợp ma trận từ danh sách câu hỏi thực tế
 */
export function generateMatrixFromQuestions(
  questions: ExamQuestion[],
  defaultTopic: string
): ExamMatrixItem[] {
  const item: ExamMatrixItem = {
    topic: defaultTopic,
    recognitionCount: 0,
    recognitionPoints: 0,
    understandingCount: 0,
    understandingPoints: 0,
    applicationCount: 0,
    applicationPoints: 0,
    advancedCount: 0,
    advancedPoints: 0,
    totalQuestions: questions.length,
    totalPoints: 0
  };

  for (const q of questions) {
    item.totalPoints += q.points;
    if (q.level === 'recognition') {
      item.recognitionCount++;
      item.recognitionPoints += q.points;
    } else if (q.level === 'understanding') {
      item.understandingCount++;
      item.understandingPoints += q.points;
    } else if (q.level === 'application') {
      item.applicationCount++;
      item.applicationPoints += q.points;
    } else if (q.level === 'advanced') {
      item.advancedCount++;
      item.advancedPoints += q.points;
    }
  }

  item.recognitionPoints = Number(item.recognitionPoints.toFixed(2));
  item.understandingPoints = Number(item.understandingPoints.toFixed(2));
  item.applicationPoints = Number(item.applicationPoints.toFixed(2));
  item.advancedPoints = Number(item.advancedPoints.toFixed(2));
  item.totalPoints = Number(item.totalPoints.toFixed(2));

  return [item];
}

/**
 * Tạo lại một câu hỏi cụ thể bằng AI
 */
export async function callGeminiToRegenerateQuestion(
  targetQuestion: ExamQuestion,
  lessonTitle: string,
  contentSnippet: string,
  apiKey: string
): Promise<ExamQuestion> {
  if (!apiKey) {
    throw new Error('Chưa cấu hình GEMINI_API_KEY.');
  }

  const prompt = `
Bạn là giáo viên chuyên môn đang tạo lại Câu số ${targetQuestion.questionNumber} cho bài học: "${lessonTitle}".
Dạng câu hỏi: ${targetQuestion.type === 'mcq' ? 'Trắc nghiệm khách quan 4 lựa chọn (A, B, C, D)' : 'Tự luận'}.
Mức độ yêu cầu: ${targetQuestion.level}.
Số điểm: ${targetQuestion.points} điểm.
Nội dung giáo án làm căn cứ:
${contentSnippet.slice(0, 3000)}

YÊU CẦU:
1. Tạo 1 câu hỏi HOÀN TOÀN MỚI, khác câu hỏi cũ, đảm bảo đúng 100% kiến thức và có tính sư phạm cao.
2. Trả về định dạng JSON:
{
  "questionNumber": ${targetQuestion.questionNumber},
  "type": "${targetQuestion.type}",
  "level": "${targetQuestion.level}",
  "questionText": "Nội dung câu hỏi mới...",
  "options": ["A. ...", "B. ...", "C. ...", "D. ..."],
  "correctAnswer": "A",
  "solutionExplanation": "Lời giải ngắn gọn...",
  "points": ${targetQuestion.points},
  "lessonPlanReference": "Căn cứ giáo án..."
}
`;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.3,
        responseMimeType: 'application/json'
      }
    })
  });

  if (!response.ok) {
    throw new Error(`Lỗi Gemini API khi tạo lại câu: HTTP ${response.status}`);
  }

  const data = await response.json();
  const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
  const parsed = JSON.parse(rawText);

  let options: string[] | undefined = undefined;
  if (targetQuestion.type === 'mcq' && Array.isArray(parsed.options)) {
    options = parsed.options.map((opt: string, i: number) => {
      const prefix = ['A', 'B', 'C', 'D'][i];
      const clean = opt.replace(/^[A-D][.:)]\s*/i, '').trim();
      return `${prefix}. ${clean}`;
    });
  }

  return {
    ...targetQuestion,
    questionText: parsed.questionText || targetQuestion.questionText,
    options: options || targetQuestion.options,
    correctAnswer: String(parsed.correctAnswer || targetQuestion.correctAnswer).toUpperCase(),
    solutionExplanation: parsed.solutionExplanation || targetQuestion.solutionExplanation,
    lessonPlanReference: parsed.lessonPlanReference || targetQuestion.lessonPlanReference
  };
}
