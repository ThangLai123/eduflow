import type { ExamQuestion, GeneratedExam } from '../types';
import { ensureValidUuid } from '../services/examStorageService';

/**
 * ============================================================================
 * TIỆN ÍCH LÀM VIỆC VỚI BẢN NHÁP ĐỀ CÁ NHÂN
 * ============================================================================
 * Toàn bộ hàm ở đây thao tác trên bản sao độc lập của đề. Không hàm nào truy
 * cập hay cập nhật public.question_bank.
 */

/**
 * Sao chép sâu một đề. Dùng JSON round-trip vì dữ liệu đề là cấu trúc JSON
 * thuần (string/number/array/object), bao gồm cả công thức, hình ảnh, rubric.
 */
export function cloneExamDraft(exam: GeneratedExam): GeneratedExam {
  return JSON.parse(JSON.stringify(exam)) as GeneratedExam;
}

/** Đánh lại số thứ tự câu hỏi liên tục từ 1 theo đúng thứ tự mảng hiện tại. */
export function renumberQuestions(questions: ExamQuestion[]): ExamQuestion[] {
  return questions.map((q, idx) => ({ ...q, questionNumber: idx + 1 }));
}

/** Tổng điểm của đề (làm tròn 2 chữ số thập phân). */
export function computeTotalScore(questions: ExamQuestion[]): number {
  return Number(
    questions.reduce((acc, q) => acc + (Number(q.points) || 0), 0).toFixed(2)
  );
}

/**
 * Chuyển toàn bộ lỗi nghiêm trọng thành danh sách cảnh báo.
 * Dùng cho bước "Hoàn thiện & Tạo đề" và cho panel cảnh báo bản nháp.
 */
export function validateDraftExam(exam: GeneratedExam): string[] {
  const errors: string[] = [];

  if (!exam.title || !exam.title.trim()) {
    errors.push('Đề chưa có tên. Vui lòng đặt tên cho đề kiểm tra.');
  }

  if (!exam.questions || exam.questions.length === 0) {
    errors.push('Đề thi chưa có câu hỏi nào.');
    return errors;
  }

  const textSet = new Set<string>();

  exam.questions.forEach((q, idx) => {
    const questionText = (q.questionText || '').trim();

    if (questionText.length < 5) {
      errors.push(`Câu ${idx + 1} thiếu nội dung câu hỏi.`);
    }

    const key = questionText.toLowerCase();
    if (key && textSet.has(key)) {
      errors.push(`Câu ${idx + 1} bị trùng lặp nội dung với câu khác trong đề.`);
    }
    if (key) textSet.add(key);

    const points = Number(q.points);
    if (!Number.isFinite(points) || points <= 0) {
      errors.push(`Câu ${idx + 1} chưa có điểm hợp lệ (phải lớn hơn 0).`);
    }

    if (q.type === 'mcq') {
      const options = q.options || [];
      if (options.filter((o) => String(o).trim()).length < 2) {
        errors.push(`Câu ${idx + 1} (Trắc nghiệm) chưa có đủ phương án trả lời.`);
      }
      if (!q.correctAnswer) {
        errors.push(`Câu ${idx + 1} (Trắc nghiệm) chưa chọn phương án đúng.`);
      }
    }

    if (q.type === 'true_false' && (!q.subQuestions || q.subQuestions.length === 0)) {
      errors.push(`Câu ${idx + 1} (Đúng/Sai) chưa có các mệnh đề con.`);
    }

    if (q.type === 'essay' && (!q.answerRubric || !(q.answerRubric as any).criteria)) {
      errors.push(`Câu ${idx + 1} (Tự luận) chưa có bảng tiêu chí Rubric chấm điểm.`);
    }

    if (q.type === 'short_answer' && !q.correctAnswer) {
      errors.push(`Câu ${idx + 1} (Trả lời ngắn) chưa có đáp số chuẩn.`);
    }
  });

  return errors;
}

/** Các trường nội dung thực sự ảnh hưởng tới bản nháp đã lưu. */
function draftContentSignature(exam: GeneratedExam): string {
  return JSON.stringify({
    title: exam.title,
    subject: exam.subject,
    grade: exam.grade,
    durationMinutes: exam.durationMinutes,
    questionFormat: exam.questionFormat,
    variantCode: exam.variantCode || '101',
    status: exam.status,
    questions: exam.questions,
    matrix: exam.matrix,
    lessonPlanSummary: exam.lessonPlanSummary || null,
  });
}

/**
 * Chữ ký nội dung bản nháp. Bỏ qua các trường mang tính hạ tầng
 * (serverUpdatedAt, updatedAt, pendingSync, revision...) để việc cập nhật
 * mốc đồng bộ không kích hoạt một vòng lưu mới.
 */
export function computeDraftSignature(exam: GeneratedExam | null | undefined): string {
  if (!exam) return '';
  return draftContentSignature(exam);
}

/**
 * Tạo bản sao câu hỏi độc lập từ dữ liệu ngân hàng, gán ID riêng cho bản nháp
 * nhưng vẫn giữ `originalQuestionId` để truy xuất nguồn.
 */
export function createDraftQuestionCopy(
  source: Omit<ExamQuestion, 'id' | 'questionNumber'>,
  questionNumber: number
): ExamQuestion {
  const copy = JSON.parse(JSON.stringify(source)) as Omit<ExamQuestion, 'id' | 'questionNumber'>;
  return {
    ...copy,
    id: `draft-q-${ensureValidUuid()}`,
    questionNumber,
  };
}

/**
 * Chuyển vị trí câu hỏi trong mảng (kéo-thả hoặc lên/xuống) và đánh lại số thứ tự.
 * Trả về mảng mới, không sửa mảng gốc.
 */
export function moveQuestion(
  questions: ExamQuestion[],
  fromIndex: number,
  toIndex: number
): ExamQuestion[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= questions.length ||
    toIndex >= questions.length
  ) {
    return renumberQuestions(questions);
  }

  const next = [...questions];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return renumberQuestions(next);
}

/**
 * Đặt lại tất cả điểm để tổng bằng đúng `targetTotal` (mặc định 10).
 * Câu cuối nhận phần dư để tổng chính xác tuyệt đối.
 */
export function distributePointsEvenly(
  questions: ExamQuestion[],
  targetTotal = 10
): ExamQuestion[] {
  if (questions.length === 0) return questions;

  const base = Number((targetTotal / questions.length).toFixed(2));
  const updated = questions.map((q) => ({ ...q, points: base }));
  const sumExceptLast = Number((base * (updated.length - 1)).toFixed(2));
  updated[updated.length - 1] = {
    ...updated[updated.length - 1],
    points: Number((targetTotal - sumExceptLast).toFixed(2)),
  };
  return updated;
}

/** Định dạng thời gian "Đã lưu lúc HH:mm" theo giờ máy người dùng. */
export function formatSavedTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}
