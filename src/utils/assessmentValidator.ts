import type { ExamQuestion } from '../types';
import {
  ASSESSMENT_MAX_QUESTIONS,
  ASSESSMENT_TYPE_META,
  type AssessmentGenerationConfig,
} from '../types/assessment';
import { formatScoreClean } from './assessmentMatrix';

export function validateAssessmentConfig(config: AssessmentGenerationConfig): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  if (!config.title.trim()) errors.push('Vui lòng nhập tên bài kiểm tra.');
  if (!config.subject.trim()) errors.push('Vui lòng nhập môn học.');
  if (!config.grade.trim()) errors.push('Vui lòng nhập khối lớp.');
  if (
    !Number.isInteger(config.totalQuestions) ||
    config.totalQuestions < 1 ||
    config.totalQuestions > ASSESSMENT_MAX_QUESTIONS
  ) {
    errors.push(`Tổng số câu hỏi phải từ 1 đến ${ASSESSMENT_MAX_QUESTIONS}.`);
  }
  if (!Number.isFinite(config.durationMinutes) || config.durationMinutes < 5 || config.durationMinutes > 180) {
    errors.push('Thời gian làm bài phải từ 5 đến 180 phút.');
  }
  if (!Number.isFinite(config.totalScore) || config.totalScore <= 0 || config.totalScore > 100) {
    errors.push('Tổng điểm phải lớn hơn 0 và không quá 100.');
  }
  if (config.allowedQuestionTypes.length === 0) {
    errors.push('Vui lòng chọn ít nhất một dạng câu hỏi.');
  }

  const meta = ASSESSMENT_TYPE_META[config.assessmentType];
  if (
    meta?.requiresBroadScope &&
    !config.assessmentScope.trim() &&
    config.matrixMode !== 'by_topic'
  ) {
    errors.push(
      `Với loại "${meta.label}", vui lòng nhập phạm vi kiến thức kiểm tra hoặc cấu hình ma trận theo chủ đề.`
    );
  }

  if (config.matrixMode === 'by_count') {
    const { recognition, understanding, application, advanced = 0 } = config.cognitiveCounts;
    if (
      !Number.isInteger(recognition) ||
      !Number.isInteger(understanding) ||
      !Number.isInteger(application) ||
      recognition < 0 ||
      understanding < 0 ||
      application < 0
    ) {
      errors.push('Số lượng câu theo mức độ nhận thức phải là số nguyên không âm.');
    } else if (recognition + understanding + application + advanced !== config.totalQuestions) {
      errors.push(
        `Tổng số câu Nhận biết + Thông hiểu + Vận dụng (${recognition + understanding + application + advanced}) phải bằng ${config.totalQuestions}.`
      );
    }
  } else if (config.matrixMode === 'by_percentage') {
    const { recognition, understanding, application } = config.cognitivePercentages;
    if (recognition < 0 || understanding < 0 || application < 0) {
      errors.push('Tỷ lệ phần trăm không được âm.');
    } else if (Math.round(recognition + understanding + application) !== 100) {
      errors.push(
        `Tổng tỷ lệ phần trăm (${recognition + understanding + application}%) phải bằng 100%.`
      );
    }
  } else if (config.matrixMode === 'by_topic') {
    if (config.topicRows.length === 0) {
      errors.push('Vui lòng thêm ít nhất 1 chủ đề vào bảng ma trận.');
    } else {
      const sum = config.topicRows.reduce(
        (s, r) => s + r.recognitionCount + r.understandingCount + r.applicationCount,
        0
      );
      if (sum !== config.totalQuestions) {
        errors.push(`Tổng số câu trong các chủ đề (${sum}) phải bằng ${config.totalQuestions}.`);
      }
    }
  }

  if (config.generationMethod === 'bank_only' && !config.includeSharedBank && !config.includePersonalBank) {
    errors.push('Vui lòng chọn ít nhất một nguồn ngân hàng (Ngân hàng EduFlow hoặc Ngân hàng cá nhân).');
  }

  if (
    config.sourceReference.sourceMode === 'manual_input' &&
    !config.lessonTitle.trim() &&
    !config.assessmentScope.trim() &&
    !config.requiredOutcomes.trim()
  ) {
    errors.push('Vui lòng nhập tên bài học hoặc phạm vi kiến thức cần kiểm tra.');
  }

  return { valid: errors.length === 0, errors };
}

export function validateExamQuestionsAndScores(
  questions: ExamQuestion[],
  expectedTotalScore: number
): { valid: boolean; errors: string[]; actualTotalScore: number } {
  const errors: string[] = [];
  let totalCents = 0;

  questions.forEach((q, idx) => {
    const num = idx + 1;
    if (!q.questionText || !q.questionText.trim()) {
      errors.push(`Câu ${num} chưa có nội dung câu hỏi.`);
    }
    if (typeof q.points !== 'number' || Number.isNaN(q.points) || q.points < 0) {
      errors.push(`Câu ${num} có điểm không hợp lệ.`);
    } else {
      totalCents += Math.round(q.points * 100);
    }

    if (q.type === 'mcq') {
      const opts = (q.options || []).map((o) => String(o || '').trim());
      if (opts.length !== 4 || opts.some((o) => !o)) {
        errors.push(`Câu trắc nghiệm ${num} phải có đủ 4 phương án A, B, C, D.`);
      } else {
        const stripped = opts.map((o) => o.replace(/^[A-D]\.\s*/i, '').trim().toLowerCase());
        if (new Set(stripped).size !== 4) {
          errors.push(`Câu trắc nghiệm ${num} có phương án bị trùng lặp.`);
        }
      }
      const ans = String(q.correctAnswer || '').trim().toUpperCase();
      if (!['A', 'B', 'C', 'D'].includes(ans)) {
        errors.push(`Câu trắc nghiệm ${num} phải có đáp án đúng là A, B, C hoặc D.`);
      }
    } else if (q.type === 'true_false') {
      if (q.subQuestions && q.subQuestions.length > 0) {
        q.subQuestions.forEach((sq, sIdx) => {
          if (!sq.statement.trim()) {
            errors.push(`Câu Đúng/Sai ${num} (ý ${sIdx + 1}) chưa có nội dung.`);
          }
          if (!sq.correctAnswer.trim()) {
            errors.push(`Câu Đúng/Sai ${num} (ý ${sIdx + 1}) chưa có đáp án.`);
          }
        });
      } else if (!String(q.correctAnswer || '').trim()) {
        errors.push(`Câu Đúng/Sai ${num} chưa có đáp án.`);
      }
    } else if (q.type === 'short_answer') {
      if (!String(q.correctAnswer || '').trim()) {
        errors.push(`Câu trả lời ngắn ${num} chưa có đáp án.`);
      }
    } else if (q.type === 'essay') {
      if (!String(q.solutionExplanation || '').trim() && !String(q.correctAnswer || '').trim()) {
        errors.push(`Câu tự luận ${num} chưa có hướng dẫn chấm / đáp án.`);
      }
      if (Array.isArray(q.answerRubric?.steps) && q.answerRubric.steps.length > 0) {
        const rubricCents = q.answerRubric.steps.reduce(
          (s: number, st: { points?: number }) => s + Math.round((Number(st.points) || 0) * 100),
          0
        );
        const qCents = Math.round((Number(q.points) || 0) * 100);
        if (Math.abs(rubricCents - qCents) > 1) {
          errors.push(
            `Câu tự luận ${num}: tổng điểm rubric (${formatScoreClean(rubricCents / 100)}) không khớp điểm câu (${q.points}).`
          );
        }
      }
    }
  });

  const actualTotalScore = formatScoreClean(totalCents / 100);
  const expectedCents = Math.round(expectedTotalScore * 100);
  if (Math.abs(totalCents - expectedCents) > 1) {
    errors.push(
      `Tổng điểm các câu hiện tại (${actualTotalScore}) chưa khớp tổng điểm đề (${expectedTotalScore}).`
    );
  }

  return { valid: errors.length === 0, errors, actualTotalScore };
}
