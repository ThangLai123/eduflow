import type { GenerateExamRequest, GeneratedExam, ExamQuestion } from '../types';

/**
 * [DEPRECATED – EDUFLOW V2 SECURITY HARDENING]
 * Endpoint V1 `/api/generate-exam` và `/api/regenerate-question` đã bị ngừng hoạt động
 * hoàn toàn (HTTP 410) nhằm chống vượt kiểm soát gói PLUS và hạn mức AI.
 * Mọi yêu cầu sinh đề / đổi câu bằng AI bắt buộc đi qua Supabase Edge Function
 * `ai-teaching-assistant` với JWT xác thực, kiểm tra quyền `assessment.generate` và hạn mức DB.
 */
export async function requestGenerateExam(_req: GenerateExamRequest): Promise<GeneratedExam> {
  throw new Error(
    'V1_AI_API_DEPRECATED: API tạo đề V1 đã ngừng hỗ trợ. Vui lòng sử dụng Trình tạo bài kiểm tra thông minh EduFlow V2.'
  );
}

/**
 * [DEPRECATED – EDUFLOW V2 SECURITY HARDENING]
 */
export async function requestRegenerateQuestion(
  _question: ExamQuestion,
  _lessonTitle: string,
  _contentSnippet: string
): Promise<ExamQuestion> {
  throw new Error(
    'V1_AI_API_DEPRECATED: API tạo lại câu hỏi V1 đã ngừng hỗ trợ. Vui lòng sử dụng Trình tạo bài kiểm tra thông minh EduFlow V2.'
  );
}
