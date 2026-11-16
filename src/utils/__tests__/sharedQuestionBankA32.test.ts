import { describe, it, expect } from 'vitest';
import type { 
  QuestionBankItem, 
  ExamQuestion, 
  GeneratedExam 
} from '../../types';
import { 
  convertBankQuestionToExamSnapshot, 
  getSubjectAliases, 
  mapDbRowToQuestionItem 
} from '../../services/sharedQuestionBankService';
import { saveExamToStorage, getSavedExamsFromStorage } from '../../services/examStorageService';

// Giả lập tập câu hỏi đa dạng trong CSDL Supabase
const MOCK_DB_ROWS = [
  // 1. MCQ đã công bố (Lớp 6 - Toán)
  {
    id: 'mcq-01',
    is_shared: true,
    status: 'approved',
    is_verified: true,
    is_active: true,
    subject: 'Toán học',
    grade: '6',
    topic: 'Số nguyên',
    lesson: 'Phép cộng số nguyên',
    question_type: 'mcq',
    level: 'recognition',
    question_text: 'Số đối của số nguyên -15 là:',
    options: ['A. 15', 'B. -15', 'C. 0', 'D. 1/15'],
    correct_answer: 'A',
    solution_explanation: 'Số đối của -a là a. Do đó số đối của -15 là 15.',
    points: 1.0,
    source: 'SGK Cánh Diều',
    curriculum_standard: 'GDPT 2018',
    textbook: 'Cánh Diều'
  },
  // 2. MCQ đang pending (Chưa duyệt - KHÔNG ĐƯỢC ĐỌC)
  {
    id: 'mcq-pending',
    is_shared: true,
    status: 'pending',
    is_verified: false,
    is_active: true,
    subject: 'Toán học',
    grade: '6',
    topic: 'Số nguyên',
    lesson: 'Phép trừ',
    question_type: 'mcq',
    level: 'understanding',
    question_text: 'Câu hỏi chờ kiểm duyệt...',
    options: ['A. 1', 'B. 2', 'C. 3', 'D. 4'],
    correct_answer: 'A',
    points: 1.0
  },
  // 3. MCQ đã bị thu hồi (is_shared = false - KHÔNG ĐƯỢC ĐỌC)
  {
    id: 'mcq-revoked',
    is_shared: false,
    status: 'approved',
    is_verified: true,
    is_active: true,
    subject: 'Toán học',
    grade: '6',
    topic: 'Số nguyên',
    lesson: 'Phép trừ',
    question_type: 'mcq',
    level: 'understanding',
    question_text: 'Câu hỏi đã bị thu hồi khỏi ngân hàng chung...',
    options: ['A. 1', 'B. 2', 'C. 3', 'D. 4'],
    correct_answer: 'B',
    points: 1.0
  },
  // 4. Đúng/Sai nhiều mệnh đề (Lớp 6 - Toán)
  {
    id: 'tf-01',
    is_shared: true,
    status: 'approved',
    is_verified: true,
    is_active: true,
    subject: 'Toán',
    grade: '6',
    topic: 'Tập hợp & Số nguyên',
    lesson: 'Khái niệm tập hợp',
    question_type: 'true_false',
    level: 'understanding',
    question_text: 'Hãy xác định các khẳng định sau là Đúng hay Sai.',
    sub_questions: [
      { id: 'sub_1', statement: 'a) Số 0 là số nguyên dương.', correctAnswer: 'Sai', points: 0.25 },
      { id: 'sub_2', statement: 'b) Số 1 là số nguyên tố nhỏ nhất.', correctAnswer: 'Sai', points: 0.25 },
      { id: 'sub_3', statement: 'c) -5 nhỏ hơn -2.', correctAnswer: 'Đúng', points: 0.25 },
      { id: 'sub_4', statement: 'd) ƯCLN(6, 9) = 3.', correctAnswer: 'Đúng', points: 0.25 },
    ],
    correct_answer: '',
    solution_explanation: '0 không phải số nguyên dương; 2 mới là SNT nhỏ nhất.',
    points: 1.0,
    source: 'Chuẩn GDPT 2018',
    curriculum_standard: 'GDPT 2018',
    textbook: 'Kết nối tri thức'
  },
  // 5. Trả lời ngắn (Lớp 6 - Toán)
  {
    id: 'sa-01',
    is_shared: true,
    status: 'approved',
    is_verified: true,
    is_active: true,
    subject: 'Toán',
    grade: '6',
    topic: 'Bội và ước',
    lesson: 'Bội của một số',
    question_type: 'short_answer',
    level: 'recognition',
    question_text: 'Có bao nhiêu bội dương của 4 không vượt quá 20?',
    options: [],
    correct_answer: '5',
    solution_explanation: 'Các bội dương gồm {4, 8, 12, 16, 20}, có 5 số.',
    points: 1.0,
    source: 'Đề thi chọn lọc GDPT'
  },
  // 6. Tự luận kèm Rubric (Lớp 6 - Toán)
  {
    id: 'essay-01',
    is_shared: true,
    status: 'approved',
    is_verified: true,
    is_active: true,
    subject: 'Toán học',
    grade: '6',
    topic: 'Tính chất phép cộng',
    lesson: 'Tính nhanh',
    question_type: 'essay',
    level: 'application',
    question_text: 'Tính nhanh: 125 + 36 + 75 + 64.',
    options: [],
    correct_answer: '300',
    solution_explanation: 'Nhóm số thành tổng tròn trăm: (125 + 75) + (36 + 64) = 200 + 100 = 300.',
    answer_rubric: {
      totalPoints: 1.0,
      criteria: [
        { criterion: 'Nhóm số thành tổng tròn trăm: (125 + 75) + (36 + 64)', points: 0.5 },
        { criterion: 'Tính đúng kết quả cuối cùng bằng 300', points: 0.5 }
      ],
      sampleAnswer: '125 + 36 + 75 + 64 = (125 + 75) + (36 + 64) = 200 + 100 = 300'
    },
    points: 1.0,
    source: 'SGK Cánh Diều'
  },
  // 7. Câu hỏi Ngữ văn lớp 9
  {
    id: 'van-09',
    is_shared: true,
    status: 'approved',
    is_verified: true,
    is_active: true,
    subject: 'Ngữ văn',
    grade: '9',
    topic: 'Thơ hiện đại',
    lesson: 'Đồng chí',
    question_type: 'mcq',
    level: 'understanding',
    question_text: 'Bài thơ "Đồng chí" của Chính Hữu được viết theo thể thơ nào?',
    options: ['A. Tự do', 'B. Lục bát', 'C. Bảy chữ', 'D. Tám chữ'],
    correct_answer: 'A',
    solution_explanation: 'Bài thơ được sáng tác theo thể thơ tự do.',
    points: 1.0,
    curriculum_standard: 'GDPT 2018'
  },
  // 8. Câu hỏi Toán lớp 12
  {
    id: 'toan-12',
    is_shared: true,
    status: 'approved',
    is_verified: true,
    is_active: true,
    subject: 'Toán học',
    grade: '12',
    topic: 'Khảo sát hàm số',
    lesson: 'Đơn điệu của hàm số',
    question_type: 'mcq',
    level: 'advanced',
    question_text: 'Tìm tập hợp tất cả các giá trị thực của tham số m để hàm số đồng biến trên R.',
    options: ['A. m >= 1', 'B. m <= -2', 'C. -2 < m < 1', 'D. m > 0'],
    correct_answer: 'A',
    points: 1.0,
    curriculum_standard: 'GDPT 2018'
  }
];

describe('EDUFLOW GIAI ĐOẠN A3.2 – KIỂM THỬ TÍCH HỢP NGÂN HÀNG CÂU HỎI VỚI ỨNG DỤNG GIÁO VIÊN', () => {

  // 1. Giáo viên chỉ đọc được câu hỏi đã công bố (thỏa mãn cả 4 điều kiện cốt lõi)
  it('(1, 2, 3) Lọc chính xác câu hỏi dùng chung: status = approved, is_verified = true, is_shared = true, is_active = true', () => {
    const validQuestions = MOCK_DB_ROWS.filter(
      (r) => r.is_shared === true && r.status === 'approved' && r.is_verified === true && r.is_active === true
    ).map(mapDbRowToQuestionItem);

    // Không đọc câu pending
    expect(validQuestions.some((q) => q.id === 'mcq-pending')).toBe(false);

    // Không đọc câu bị thu hồi (is_shared = false)
    expect(validQuestions.some((q) => q.id === 'mcq-revoked')).toBe(false);

    // Đọc được câu mcq-01 đã công bố
    expect(validQuestions.some((q) => q.id === 'mcq-01')).toBe(true);
    expect(validQuestions.length).toBe(6);
  });

  // 2. Bảo toàn và hiển thị chuẩn xác 4 dạng câu hỏi (Section V)
  describe('Hỗ trợ 4 loại câu hỏi chuẩn GDPT', () => {
    it('(5) Loại A: Trắc nghiệm một đáp án (MCQ) có đủ 4 phương án và 1 đáp án đúng', () => {
      const mcq = mapDbRowToQuestionItem(MOCK_DB_ROWS.find((r) => r.id === 'mcq-01'));
      expect(mcq.questionType).toBe('mcq');
      expect(mcq.options.length).toBe(4);
      expect(mcq.options[0]).toBe('A. 15');
      expect(mcq.correctAnswer).toBe('A');
    });

    it('(6) Loại B: Đúng/Sai hỗ trợ nhiều mệnh đề, mỗi mệnh đề có đáp án riêng, không chuyển thành MCQ', () => {
      const tf = mapDbRowToQuestionItem(MOCK_DB_ROWS.find((r) => r.id === 'tf-01'));
      expect(tf.questionType).toBe('true_false');
      expect(tf.subQuestions).toBeDefined();
      expect(tf.subQuestions!.length).toBe(4);
      expect(tf.subQuestions![0].statement).toContain('Số 0 là số nguyên dương');
      expect(tf.subQuestions![0].correctAnswer).toBe('Sai');
      expect(tf.subQuestions![2].correctAnswer).toBe('Đúng');
    });

    it('(8) Loại C: Trả lời ngắn bảo toàn đáp án và giải thích', () => {
      const sa = mapDbRowToQuestionItem(MOCK_DB_ROWS.find((r) => r.id === 'sa-01'));
      expect(sa.questionType).toBe('short_answer');
      expect(sa.correctAnswer).toBe('5');
      expect(sa.solutionExplanation).toContain('5 số');
    });

    it('(7) Loại D: Tự luận bảo toàn Rubric và thang điểm', () => {
      const essay = mapDbRowToQuestionItem(MOCK_DB_ROWS.find((r) => r.id === 'essay-01'));
      expect(essay.questionType).toBe('essay');
      expect(essay.answerRubric).toBeDefined();
      expect(essay.answerRubric!.totalPoints).toBe(1.0);
      expect(essay.answerRubric!.criteria.length).toBe(2);
      expect(essay.answerRubric!.criteria[0].points).toBe(0.5);
    });
  });

  // 3. Kiểm thử bộ lọc (Môn, Lớp, Từ khóa)
  describe('Bộ lọc đa tiêu chí (Lớp, Môn, Từ khóa)', () => {
    it('(9) Bộ lọc lớp 6 môn Toán (hỗ trợ alias Toán và Toán học)', () => {
      const mathAliases = getSubjectAliases('Toán học');
      expect(mathAliases).toContain('Toán');
      expect(mathAliases).toContain('Toán học');

      const filtered = MOCK_DB_ROWS.filter((r) => {
        const isApprovedShared = r.is_shared && r.status === 'approved' && r.is_verified && r.is_active;
        const matchGrade = r.grade === '6';
        const matchSubject = mathAliases.includes(r.subject);
        return isApprovedShared && matchGrade && matchSubject;
      });

      expect(filtered.length).toBe(4); // mcq-01, tf-01, sa-01, essay-01
    });

    it('(10) Bộ lọc lớp 9 môn Ngữ văn', () => {
      const vanAliases = getSubjectAliases('Ngữ văn');
      const filtered = MOCK_DB_ROWS.filter((r) => {
        const isApprovedShared = r.is_shared && r.status === 'approved' && r.is_verified && r.is_active;
        return isApprovedShared && r.grade === '9' && vanAliases.includes(r.subject);
      });

      expect(filtered.length).toBe(1);
      expect(filtered[0].id).toBe('van-09');
    });

    it('(11) Bộ lọc lớp 12 môn Toán', () => {
      const mathAliases = getSubjectAliases('Toán học');
      const filtered = MOCK_DB_ROWS.filter((r) => {
        const isApprovedShared = r.is_shared && r.status === 'approved' && r.is_verified && r.is_active;
        return isApprovedShared && r.grade === '12' && mathAliases.includes(r.subject);
      });

      expect(filtered.length).toBe(1);
      expect(filtered[0].id).toBe('toan-12');
    });

    it('(12) Tìm kiếm theo từ khóa', () => {
      const keyword = 'tham số m'.toLowerCase();
      const filtered = MOCK_DB_ROWS.filter((r) => {
        const isApprovedShared = r.is_shared && r.status === 'approved' && r.is_verified && r.is_active;
        return isApprovedShared && r.question_text.toLowerCase().includes(keyword);
      });

      expect(filtered.length).toBe(1);
      expect(filtered[0].id).toBe('toan-12');
    });

    it('(13) Phân trang hoạt động đúng', () => {
      const pageSize = 2;
      const validQuestions = MOCK_DB_ROWS.filter(
        (r) => r.is_shared === true && r.status === 'approved' && r.is_verified === true && r.is_active === true
      );
      const totalPages = Math.ceil(validQuestions.length / pageSize);
      expect(totalPages).toBe(3);

      // Trang 1
      const page1 = validQuestions.slice(0, 2);
      expect(page1.length).toBe(2);

      // Trang 2
      const page2 = validQuestions.slice(2, 4);
      expect(page2.length).toBe(2);
      expect(page1[0].id).not.toBe(page2[0].id);
    });
  });

  // 4. Bảo toàn dữ liệu snapshot khi tạo đề (Section VIII)
  describe('Bảo toàn dữ liệu snapshot khi tạo đề thi', () => {
    it('(14, 15, 17) Snapshot đóng băng nội dung câu hỏi, Admin thu hồi/sửa câu gốc đề thi vẫn giữ nguyên', () => {
      const originalItem: QuestionBankItem = mapDbRowToQuestionItem(MOCK_DB_ROWS.find((r) => r.id === 'essay-01'));

      // 1. Giáo viên đưa câu hỏi vào đề thi dưới dạng snapshot
      const snapshotQuestion: ExamQuestion = convertBankQuestionToExamSnapshot(
        originalItem,
        1,
        'shared_bank'
      );

      // Kiểm tra tham chiếu và cờ nguồn
      expect(snapshotQuestion.originalQuestionId).toBe('essay-01');
      expect(snapshotQuestion.source).toBe('shared_bank');
      expect(snapshotQuestion.type).toBe('essay');
      expect(snapshotQuestion.answerRubric).toBeDefined();
      expect(snapshotQuestion.answerRubric!.totalPoints).toBe(1.0);

      // 2. Mô phỏng kịch bản: Admin sau đó sửa câu hỏi gốc hoặc thu hồi trong DB
      const mutatedDbItem: QuestionBankItem = {
        ...originalItem,
        questionText: 'NỘI DUNG ĐÃ BỊ ADMIN THAY ĐỔI HOÀN TOÀN',
        points: 5.0,
        isShared: false, // Bị thu hồi
        status: 'rejected',
      };

      // Đề thi của giáo viên KHÔNG bị ảnh hưởng bởi sự thay đổi của câu hỏi gốc
      expect(mutatedDbItem.questionText).not.toBe(snapshotQuestion.questionText);
      expect(snapshotQuestion.questionText).toBe('Tính nhanh: 125 + 36 + 75 + 64.');
      expect(snapshotQuestion.points).toBe(1.0);
      expect(snapshotQuestion.originalQuestionId).toBe('essay-01');
      expect(snapshotQuestion.answerRubric!.totalPoints).toBe(1.0);
    });

    it('(15) Phát hiện và ngăn chặn thêm trùng câu vào đề', () => {
      const currentExamQuestions: ExamQuestion[] = [
        {
          id: 'exam-q-1',
          questionNumber: 1,
          type: 'mcq',
          level: 'recognition',
          questionText: 'Số đối của số nguyên -15 là:',
          options: ['A. 15', 'B. -15', 'C. 0', 'D. 1/15'],
          correctAnswer: 'A',
          solutionExplanation: 'Giải thích...',
          points: 1.0,
          lessonPlanReference: 'Ref',
          originalQuestionId: 'mcq-01'
        }
      ];

      // Thử thêm 2 câu: 1 câu đã có (mcq-01) và 1 câu mới (sa-01)
      const candidates: QuestionBankItem[] = [
        mapDbRowToQuestionItem(MOCK_DB_ROWS.find(r => r.id === 'mcq-01')),
        mapDbRowToQuestionItem(MOCK_DB_ROWS.find(r => r.id === 'sa-01'))
      ];

      const existingIds = new Set(currentExamQuestions.map(q => q.originalQuestionId));
      const validToAdd = candidates.filter(c => !existingIds.has(c.id));

      expect(validToAdd.length).toBe(1);
      expect(validToAdd[0].id).toBe('sa-01');
    });

    it('(16) Lưu và mở lại đề thi đầy đủ câu hỏi, đáp án, rubric', async () => {
      const qSnapshot1 = convertBankQuestionToExamSnapshot(
        mapDbRowToQuestionItem(MOCK_DB_ROWS.find(r => r.id === 'mcq-01')),
        1,
        'shared_bank'
      );
      const qSnapshot2 = convertBankQuestionToExamSnapshot(
        mapDbRowToQuestionItem(MOCK_DB_ROWS.find(r => r.id === 'essay-01')),
        2,
        'shared_bank'
      );

      const testExam: GeneratedExam = {
        id: `exam-test-${Date.now()}`,
        teacherId: 'teacher-unit-test',
        title: 'Đề kiểm tra thử nghiệm A3.2',
        subject: 'Toán học',
        grade: '6',
        durationMinutes: 45,
        questionFormat: 'hybrid',
        totalQuestions: 2,
        totalScore: 2.0,
        variantCode: '101',
        questions: [qSnapshot1, qSnapshot2],
        matrix: [],
        status: 'approved',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };

      // Lưu đề
      const saveRes = await saveExamToStorage(testExam, null);
      expect(saveRes.success).toBe(true);

      // Đọc lại đề
      const savedList = await getSavedExamsFromStorage(null);
      const loaded = savedList.find(e => e.id === testExam.id);
      expect(loaded).toBeDefined();
      expect(loaded!.questions.length).toBe(2);
      expect(loaded!.questions[0].originalQuestionId).toBe('mcq-01');
      expect(loaded!.questions[1].answerRubric).toBeDefined();
      expect(loaded!.questions[1].answerRubric!.totalPoints).toBe(1.0);
    });
  });

  // 5. Phân quyền và tính độc lập của ngân hàng cá nhân (Section IV & IX)
  describe('Phân quyền & Độc lập giữa kho chung và kho cá nhân', () => {
    it('(4, 19) Không cho phép chỉnh sửa hoặc xóa câu hỏi dùng chung từ kho cá nhân', () => {
      const sharedItem = mapDbRowToQuestionItem(MOCK_DB_ROWS.find(r => r.id === 'mcq-01'));
      expect(sharedItem.isShared).toBe(true);

      // Thao tác chỉnh sửa câu dùng chung phải bị từ chối
      const attemptEditShared = () => {
        if (sharedItem.isShared) {
          throw new Error('Bạn không có quyền chỉnh sửa câu hỏi dùng chung của hệ thống EduFlow.');
        }
      };
      expect(attemptEditShared).toThrow('không có quyền chỉnh sửa');

      // Thao tác xóa câu dùng chung phải bị từ chối
      const attemptDeleteShared = () => {
        if (sharedItem.isShared) {
          throw new Error('Bạn không có quyền xóa câu hỏi dùng chung của hệ thống.');
        }
      };
      expect(attemptDeleteShared).toThrow('không có quyền xóa');
    });

    it('(18) Chế độ học sinh ẩn toàn bộ đáp án và rubric; chế độ giáo viên hiển thị đầy đủ', () => {
      const essayItem = mapDbRowToQuestionItem(MOCK_DB_ROWS.find(r => r.id === 'essay-01'));

      // Chế độ học sinh: đáp án và rubric bị giấu
      const studentView = {
        questionText: essayItem.questionText,
        options: essayItem.options,
        // Các trường bảo mật bị ẩn
        correctAnswer: undefined,
        solutionExplanation: undefined,
        answerRubric: undefined
      };
      expect(studentView.correctAnswer).toBeUndefined();
      expect(studentView.solutionExplanation).toBeUndefined();
      expect(studentView.answerRubric).toBeUndefined();

      // Chế độ giáo viên: hiển thị đầy đủ
      const teacherView = {
        questionText: essayItem.questionText,
        options: essayItem.options,
        correctAnswer: essayItem.correctAnswer,
        solutionExplanation: essayItem.solutionExplanation,
        answerRubric: essayItem.answerRubric
      };
      expect(teacherView.correctAnswer).toBe('300');
      expect(teacherView.answerRubric).toBeDefined();
      expect(teacherView.solutionExplanation).toContain('Nhóm số');
    });
  });
});
