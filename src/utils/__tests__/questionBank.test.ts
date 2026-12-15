import { describe, it, expect, vi } from 'vitest';
import { 
  normalizeQuestionText, 
  calculateTextSimilarity, 
  parseCognitiveLevel, 
  parseQuestionType,
  parseQuestionsFromDocument
} from '../questionBankImporter';
import { 
  generateExamFromQuestionBank, 
  type ExamGenerationFromBankOptions 
} from '../../services/examFromBankService';
import { DEFAULT_VERIFIED_QUESTIONS } from './fixtures/questionBankFixtures';
import { 
  QuestionBankLoadError,
  fetchQuestionBank,
  createQuestionInBank,
  updateQuestionInBank,
  deleteQuestionFromBank
} from '../../services/questionBankService';
import type { QuestionBankItem } from '../../types';

describe('Hệ thống Ngân hàng câu hỏi & Tạo đề EduFlow', () => {
  // =========================================================================
  // 1. CHUẨN HÓA VĂN BẢN & PHÁT HIỆN CÂU HỎI TRÙNG LẶP
  // =========================================================================
  describe('Thuật toán đối soát độ tương đồng & Phát hiện trùng lặp', () => {
    it('chuẩn hóa văn bản, loại bỏ dấu câu, chữ hoa thường và khoảng trắng thừa', () => {
      const raw = '  Số đối của số nguyên -15 là: ???  ';
      const norm = normalizeQuestionText(raw);
      expect(norm).toBe('số đối của số nguyên 15 là');
    });

    it('nhận diện hai câu hỏi giống hệt nhau có độ tương đồng bằng 1.0 (100%)', () => {
      const q1 = 'Kết quả của phép tính (-12) + (-8) là:';
      const q2 = 'kết quả của phép tính (-12) + (-8) là:';
      const sim = calculateTextSimilarity(q1, q2);
      expect(sim).toBe(1.0);
    });

    it('phát hiện câu hỏi tương đồng cao (> 85%) khi chỉ đổi vài từ thứ yếu', () => {
      const q1 = 'Tìm số đối của số nguyên dương 25 trong các phương án sau:';
      const q2 = 'Tìm số đối của số nguyên 25 trong các phương án sau';
      const sim = calculateTextSimilarity(q1, q2);
      expect(sim).toBeGreaterThanOrEqual(0.85);
    });

    it('nhận định hai câu hỏi khác nhau có độ tương đồng thấp', () => {
      const q1 = 'Số đối của số nguyên âm -15 là bao nhiêu?';
      const q2 = 'Hình thang cân có hai góc kề một đáy bằng nhau không?';
      const sim = calculateTextSimilarity(q1, q2);
      expect(sim).toBeLessThan(0.3);
    });
  });

  // =========================================================================
  // 2. PARSE MỨC ĐỘ & DẠNG CÂU HỎI
  // =========================================================================
  describe('Nhận diện mức độ nhận thức & dạng câu hỏi', () => {
    it('nhận diện đúng 4 mức độ nhận thức chuẩn GDPT', () => {
      expect(parseCognitiveLevel('Nhận biết')).toBe('recognition');
      expect(parseCognitiveLevel('Thông hiểu kiến thức')).toBe('understanding');
      expect(parseCognitiveLevel('Vận dụng thực tế')).toBe('application');
      expect(parseCognitiveLevel('Vận dụng cao (VDC)')).toBe('advanced');
      expect(parseCognitiveLevel(undefined)).toBe('recognition');
    });

    it('nhận diện dạng trắc nghiệm (mcq) và tự luận (essay)', () => {
      expect(parseQuestionType('Trắc nghiệm khách quan', 4)).toBe('mcq');
      expect(parseQuestionType('Tự luận', 0)).toBe('essay');
      expect(parseQuestionType(undefined, 4)).toBe('mcq');
      expect(parseQuestionType(undefined, 0)).toBe('essay');
    });
  });

  // =========================================================================
  // 3. NGUYÊN TẮC: KHÔNG TỰ ĐOÁN ĐÁP ÁN & KHÔNG TỰ ĐÁNH DẤU KIỂM DUYỆT
  // =========================================================================
  describe('Quy tắc kiểm tra dữ liệu Import & Thẩm định', () => {
    it('báo lỗi khi câu trắc nghiệm thiếu đáp án và không tự suy đoán', async () => {
      // Giả lập tài liệu văn bản không có đáp án đúng
      const rawContent = `
Câu 1: Số nào sau đây là số nguyên âm?
A. 5
B. 0
C. -7
D. 9
      `;
      const file = new File([rawContent], 'test_no_answer.txt', { type: 'text/plain' });
      const preview = await parseQuestionsFromDocument(file, { subject: 'Toán học', grade: '6' });

      expect(preview.length).toBe(1);
      const q = preview[0];
      expect(q.correctAnswer).toBe('');
      expect(q.isValid).toBe(false);
      expect(q.validationErrors.some(e => e.includes('Thiếu đáp án đúng'))).toBe(true);
      // Tuyệt đối không tự phong chuẩn GDPT nếu chưa qua kiểm duyệt
      expect(q.isVerified).toBe(false);
      expect(q.status).toBe('pending');
    });

    it('báo lỗi khi câu hỏi có nội dung trùng lặp với câu đã có trong ngân hàng', async () => {
      const existing: QuestionBankItem = {
        id: 'ex-01',
        isShared: true,
        subject: 'Toán học',
        grade: '6',
        topic: 'Số nguyên',
        lesson: 'Phép cộng số nguyên',
        questionText: 'Số đối của số nguyên âm -15 là:',
        questionType: 'mcq',
        level: 'recognition',
        options: ['A. 15', 'B. -15', 'C. 0', 'D. 1'],
        correctAnswer: 'A',
        points: 1.0,
        status: 'approved',
        isVerified: true
      };

      const docText = `
Câu 1: Số đối của số nguyên âm -15 là:
A. 15
B. -15
C. 0
D. 1
Đáp án: A
      `;
      const file = new File([docText], 'test_duplicate.txt', { type: 'text/plain' });
      const preview = await parseQuestionsFromDocument(
        file, 
        { subject: 'Toán học', grade: '6' }, 
        [existing]
      );

      expect(preview.length).toBe(1);
      expect(preview[0].isDuplicate).toBe(true);
      expect(preview[0].isValid).toBe(false);
      expect(preview[0].validationErrors.some(e => e.includes('trùng lặp'))).toBe(true);
    });
  });

  // =========================================================================
  // 4. TẠO ĐỀ TỪ NGÂN HÀNG CÂU HỎI ĐÃ ĐƯỢC KIỂM DUYỆT
  // =========================================================================
  describe('Engine tạo đề từ Ngân hàng câu hỏi (generateExamFromQuestionBank)', () => {
    it('tạo thành công đề thi 10 câu bám sát ma trận khi ngân hàng có đủ dữ liệu', () => {
      // 12 câu mẫu Toán 6 đã duyệt trong DEFAULT_VERIFIED_QUESTIONS
      const options: ExamGenerationFromBankOptions = {
        title: 'Đề kiểm tra 15 phút Toán 6 - Số nguyên',
        subject: 'Toán học',
        grade: '6',
        durationMinutes: 15,
        questionFormat: 'mcq',
        totalQuestions: 10,
        difficultyDistribution: {
          recognition: 40, // 4 câu
          understanding: 30, // 3 câu
          application: 20, // 2 câu
          advancedApplication: 10 // 1 câu
        },
        lessonTopicFilter: 'Phép cộng và phép trừ số nguyên'
      };

      const result = generateExamFromQuestionBank(options, DEFAULT_VERIFIED_QUESTIONS);
      expect(result.success).toBe(true);
      expect(result.exam).toBeDefined();

      if (result.exam) {
        expect(result.exam.questions.length).toBe(10);
        expect(result.exam.subject).toBe('Toán học');
        expect(result.exam.grade).toBe('6');
        expect(result.exam.durationMinutes).toBe(15);
        expect(result.exam.matrix.length).toBeGreaterThan(0);

        // Kiểm tra phân bố câu hỏi
        const rCount = result.exam.questions.filter(q => q.level === 'recognition').length;
        const uCount = result.exam.questions.filter(q => q.level === 'understanding').length;
        const aCount = result.exam.questions.filter(q => q.level === 'application').length;
        const advCount = result.exam.questions.filter(q => q.level === 'advanced').length;

        expect(rCount).toBe(4);
        expect(uCount).toBe(3);
        expect(aCount).toBe(2);
        expect(advCount).toBe(1);

        // Tổng điểm đúng thang 10.0
        const totalScore = result.exam.questions.reduce((sum, q) => sum + q.points, 0);
        expect(Number(totalScore.toFixed(1))).toBe(10.0);
      }
    });

    it('từ chối tạo đề và báo rõ số câu thiếu khi ngân hàng không đủ dữ liệu (KHÔNG tạo câu giả)', () => {
      // Yêu cầu đề thi 15 câu, trong đó cần 5 câu vận dụng cao, nhưng ngân hàng chỉ có 1 câu
      const options: ExamGenerationFromBankOptions = {
        title: 'Đề kiểm tra học kỳ Toán 6',
        subject: 'Toán học',
        grade: '6',
        durationMinutes: 45,
        questionFormat: 'mcq',
        totalQuestions: 15,
        difficultyDistribution: {
          recognition: 20, // 3 câu
          understanding: 20, // 3 câu
          application: 20, // 3 câu
          advancedApplication: 40 // 6 câu (ngân hàng chỉ có 1 câu VDC!)
        }
      };

      const result = generateExamFromQuestionBank(options, DEFAULT_VERIFIED_QUESTIONS);
      expect(result.success).toBe(false);
      expect(result.exam).toBeUndefined();
      expect(result.missingReport).toBeDefined();

      if (result.missingReport) {
        expect(result.missingReport.totalMissing).toBeGreaterThan(0);
        expect(result.missingReport.advancedMissing).toBeGreaterThan(0);
        // Thông báo phải chỉ rõ mức độ thiếu và số lượng hiện có
        expect(result.missingReport.message).toContain('Ngân hàng câu hỏi hiện không đủ');
        expect(result.missingReport.message).toContain('Vận dụng cao');
      }
    });

    it('loại trừ các câu hỏi chưa được phê duyệt (status !== approved)', () => {
      const bankWithPending: QuestionBankItem[] = [
        ...DEFAULT_VERIFIED_QUESTIONS,
        {
          id: 'pending-01',
          isShared: true,
          subject: 'Toán học',
          grade: '6',
          topic: 'Số nguyên',
          lesson: 'Phép cộng và phép trừ số nguyên',
          questionText: 'Câu chưa được duyệt',
          questionType: 'mcq',
          level: 'recognition',
          options: ['A. 1', 'B. 2', 'C. 3', 'D. 4'],
          correctAnswer: 'A',
          points: 1.0,
          isVerified: false,
          status: 'pending' // Chưa duyệt
        }
      ];

      const options: ExamGenerationFromBankOptions = {
        title: 'Đề test',
        subject: 'Toán học',
        grade: '6',
        durationMinutes: 15,
        questionFormat: 'mcq',
        totalQuestions: 4,
        difficultyDistribution: {
          recognition: 100,
          understanding: 0,
          application: 0,
          advancedApplication: 0
        }
      };

      const result = generateExamFromQuestionBank(options, bankWithPending);
      expect(result.success).toBe(true);
      if (result.exam) {
        // Đảm bảo không câu nào có status pending lọt vào đề
        const hasPending = result.exam.questions.some(q => q.id.includes('pending-01'));
        expect(hasPending).toBe(false);
      }
    });
  });

  // =========================================================================
  // 5. QUẢN LÝ DỮ LIỆU & BẢO VỆ QUYỀN RIÊNG TƯ (RLS)
  // =========================================================================
  describe('Dịch vụ Ngân hàng câu hỏi & Thao tác CRUD', () => {
    it('lỗi Supabase: báo lỗi, KHÔNG trả về câu hỏi mẫu', async () => {
      const { supabase } = await import('../../lib/supabase');
      if (!supabase) return; // môi trường không cấu hình Supabase: nhánh cục bộ được kiểm ở test dưới
      const failing: any = new Proxy({}, {
        get: (_t, prop) => prop === 'then'
          ? (resolve: (v: unknown) => void) => resolve({ data: null, error: { message: 'network down' } })
          : () => failing,
      });
      const spy = vi.spyOn(supabase, 'from').mockReturnValue(failing);
      await expect(fetchQuestionBank(null)).rejects.toBeInstanceOf(QuestionBankLoadError);
      spy.mockRestore();
    });

    it('Supabase trả về rỗng: danh sách rỗng, không chèn câu hỏi mẫu', async () => {
      const { supabase } = await import('../../lib/supabase');
      if (!supabase) return;
      const empty: any = new Proxy({}, {
        get: (_t, prop) => prop === 'then'
          ? (resolve: (v: unknown) => void) => resolve({ data: [], error: null })
          : () => empty,
      });
      const spy = vi.spyOn(supabase, 'from').mockReturnValue(empty);
      await expect(fetchQuestionBank(null)).resolves.toEqual([]);
      spy.mockRestore();
    });

    it('thêm, sửa và xóa câu hỏi cá nhân của giáo viên', async () => {
      const mockTeacher = { id: 'teacher-abc-123', email: 'teacher@school.edu.vn' } as any;

      // 1. Tạo câu hỏi mới
      const newQ = await createQuestionInBank(
        {
          subject: 'Ngữ văn',
          grade: '6',
          topic: 'Thơ lục bát',
          lesson: 'Bài học đường đời đầu tiên',
          questionText: 'Nhân vật Dế Mèn có bài học đường đời đầu tiên từ cái chết của ai?',
          questionType: 'mcq',
          level: 'recognition',
          options: ['A. Dế Choắt', 'B. Chị Cốc', 'C. Bọ Ngựa', 'D. Xiến Tóc'],
          correctAnswer: 'A',
          solutionExplanation: 'Dế Mèn trêu chị Cốc dẫn đến cái chết oan uổng của Dế Choắt.',
          points: 1.0,
          source: 'SGK Ngữ văn 6',
          status: 'approved',
          isShared: false,
          isVerified: true
        },
        mockTeacher
      );

      expect(newQ.id).toBeDefined();
      expect(newQ.subject).toBe('Ngữ văn');
      expect(newQ.teacherId).toBe(mockTeacher.id);

      // 2. Cập nhật câu hỏi
      const updated = await updateQuestionInBank(
        newQ.id,
        { points: 2.0, level: 'understanding' },
        mockTeacher
      );
      expect(updated.points).toBe(2.0);
      expect(updated.level).toBe('understanding');

      // 3. Xóa câu hỏi
      const deleted = await deleteQuestionFromBank(newQ.id, mockTeacher);
      expect(deleted).toBe(true);
    }, 20000);

    it('bảo vệ ngân hàng dùng chung: không cho phép tài khoản thông thường xóa câu hỏi chung hệ thống', async () => {
      const mockTeacher = { id: 'teacher-xyz-789', email: 'regular@school.edu.vn' } as any;

      // Thử xóa câu hỏi mẫu hệ thống (id: 'seed-01' là isShared: true và không có teacherId của mockTeacher)
      await expect(deleteQuestionFromBank('seed-01', mockTeacher)).rejects.toThrow(
        /không có quyền xóa câu hỏi dùng chung/i
      );
    });
  });
});
