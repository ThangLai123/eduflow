import type { GenerateExamRequest, GeneratedExam, ExamQuestion } from '../types';

/**
 * Gọi API backend để sinh đề thi bằng AI
 */
export async function requestGenerateExam(req: GenerateExamRequest): Promise<GeneratedExam> {
  const response = await fetch('/api/generate-exam', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(req),
  });

  const data = await response.json();

  if (!response.ok || !data.success) {
    if (data.error === 'MISSING_API_KEY') {
      throw new Error(
        'CHƯA CẤU HÌNH API KEY: Vui lòng thêm GEMINI_API_KEY=your_key vào file .env.local trên máy chủ để kích hoạt tính năng tạo đề AI thực tế.'
      );
    }
    throw new Error(data.message || data.error || 'Lỗi không xác định khi tạo đề bằng AI.');
  }

  return data.exam;
}

/**
 * Yêu cầu AI tạo lại một câu hỏi cụ thể
 */
export async function requestRegenerateQuestion(
  question: ExamQuestion,
  lessonTitle: string,
  contentSnippet: string
): Promise<ExamQuestion> {
  const response = await fetch('/api/regenerate-question', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      question,
      lessonTitle,
      contentSnippet,
    }),
  });

  const data = await response.json();

  if (!response.ok || !data.success) {
    throw new Error(data.message || 'Không thể tạo lại câu hỏi.');
  }

  return data.question;
}
