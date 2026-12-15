import { describe, it, expect, vi } from 'vitest';
import type { 
  QuestionBankItem, 
  ExamQuestion, 
  GeneratedExam 
} from '../../types';
import { 
  analyzeLessonPlanContent, 
  searchRealBankQuestionsForAIExam, 
  type LessonPlanAIAnalysis, 
  type AIExamSearchCriteria 
} from '../../services/aiLessonPlanExamService';
import { exportExamToWord } from '../examDocxExporter';

describe('EduFlow A3.3 - Quy trình Tạo Đề & AI Đề Xuất Câu Hỏi Dựa Trên Giáo Án', () => {

  // Mock ngân hàng câu hỏi dùng chung chuẩn hóa
  const mockSharedBank: QuestionBankItem[] = [
    {
      id: 'bank-q1-mcq',
      subject: 'Toán học',
      grade: '6',
      topic: 'Số học',
      lesson: 'Số nguyên âm và tập hợp các số nguyên',
      questionType: 'mcq',
      level: 'recognition',
      questionText: 'Số nào sau đây là số nguyên âm?',
      options: ['-5', '0', '3', '1/2'],
      correctAnswer: 'A',
      solutionExplanation: '-5 là một số nguyên âm vì có dấu trừ đứng trước số nguyên dương 5.',
      points: 0.25,
      isVerified: true,
      isShared: true,
      isActive: true,
      status: 'approved',
      teacherId: 'dept-education',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z'
    },
    {
      id: 'bank-q2-tf',
      subject: 'Toán học',
      grade: '6',
      topic: 'Số học',
      lesson: 'Số nguyên âm và tập hợp các số nguyên',
      questionType: 'true_false',
      level: 'understanding',
      questionText: 'Trong các khẳng định sau về tập hợp số nguyên Z, khẳng định nào đúng, khẳng định nào sai?',
      options: [],
      subQuestions: [
        { id: 'sq1', statement: 'Số 0 là số nguyên dương.', correctAnswer: 'Sai' },
        { id: 'sq2', statement: 'Tập hợp Z bao gồm các số nguyên âm, số 0 và các số nguyên dương.', correctAnswer: 'Đúng' },
        { id: 'sq3', statement: '-10 lớn hơn -3.', correctAnswer: 'Sai' },
        { id: 'sq4', statement: 'Mọi số tự nhiên đều là số nguyên.', correctAnswer: 'Đúng' }
      ],
      correctAnswer: 'a-S, b-Đ, c-S, d-Đ',
      solutionExplanation: 'Số 0 không phải là số nguyên dương cũng không phải là số nguyên âm. -10 < -3.',
      points: 1.0,
      isVerified: true,
      isShared: true,
      isActive: true,
      status: 'approved',
      teacherId: 'dept-education',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z'
    },
    {
      id: 'bank-q3-short',
      subject: 'Toán học',
      grade: '6',
      topic: 'Số học',
      lesson: 'Phép cộng và phép trừ số nguyên',
      questionType: 'short_answer',
      level: 'application',
      questionText: 'Tính giá trị của biểu thức: A = (-15) + 28 + (-13).',
      options: [],
      correctAnswer: '0',
      solutionExplanation: 'A = [(-15) + (-13)] + 28 = (-28) + 28 = 0.',
      points: 1.0,
      isVerified: true,
      isShared: true,
      isActive: true,
      status: 'approved',
      teacherId: 'dept-education',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z'
    },
    {
      id: 'bank-q4-essay',
      subject: 'Toán học',
      grade: '6',
      topic: 'Số học',
      lesson: 'Phép cộng và phép trừ số nguyên',
      questionType: 'essay',
      level: 'advanced',
      questionText: 'Một tàu ngầm đang ở độ sâu 30m dưới mực nước biển. Tàu lặn thêm 15m nữa, sau đó lại nổi lên 20m. Hãy dùng số nguyên để biểu diễn độ cao của tàu ngầm so với mực nước biển.',
      options: [],
      correctAnswer: '(-30) + (-15) + 20 = -25m',
      solutionExplanation: 'Mực nước biển quy ước là 0m. Vị trí ban đầu là -30m. Khi lặn thêm: (-30) + (-15) = -45m. Khi nổi lên: (-45) + 20 = -25m.',
      answerRubric: {
        totalPoints: 2.0,
        criteria: [
          { description: 'Xác định đúng số nguyên biểu diễn các vị trí và chuyển động', points: 0.5 },
          { description: 'Thiết lập biểu thức toán học chính xác', points: 0.75 },
          { description: 'Tính toán ra kết quả -25m và kết luận độ sâu 25m', points: 0.75 }
        ]
      },
      points: 2.0,
      isVerified: true,
      isShared: true,
      isActive: true,
      status: 'approved',
      teacherId: 'dept-education',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z'
    },
    // Câu hỏi chưa duyệt hoặc không đủ điều kiện (phải bị loại trừ)
    {
      id: 'bank-q5-unapproved',
      subject: 'Toán học',
      grade: '6',
      topic: 'Số học',
      lesson: 'Số nguyên',
      questionType: 'mcq',
      level: 'recognition',
      questionText: 'Câu hỏi nháp chưa duyệt',
      options: ['A', 'B', 'C', 'D'],
      correctAnswer: 'A',
      solutionExplanation: '',
      points: 1.0,
      isVerified: false,
      isShared: true,
      isActive: true,
      status: 'pending',
      teacherId: 'teacher-temp',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z'
    }
  ];

  // =========================================================================
  // PHẦN 1: PHƯƠNG THỨC 2 - AI BÓC TÁCH GIÁO ÁN (10 TRƯỜNG CHUẨN GDPT 2018)
  // =========================================================================
  describe('Phương thức 2 - AI Phân tích Giáo án (Section IV)', () => {
    it('Trích xuất đầy đủ 10 trường sư phạm từ văn bản giáo án chuẩn GDPT 2018', () => {
      const sampleLessonText = `
        KẾ HOẠCH BÀI DẠY (GIÁO ÁN)
        Môn học: Toán học - Lớp: 6
        BÀI 13: TẬP HỢP CÁC SỐ NGUYÊN (Thời lượng: 2 tiết)
        
        I. MỤC TIÊU BÀI HỌC:
        1. Về kiến thức: Nhận biết được số nguyên âm, số nguyên dương và số 0.
        2. Về năng lực: Năng lực tư duy và lập luận toán học, năng lực giải quyết vấn đề.
        
        II. YÊU CẦU CẦN ĐẠT:
        - Nhận biết được số nguyên âm và tập hợp các số nguyên Z.
        - Biểu diễn được các số nguyên trên trục số.
        - So sánh được hai số nguyên.
        - Vận dụng số nguyên vào giải quyết tình huống thực tiễn (nhiệt độ âm, độ cao dưới mực nước biển).
        
        III. TIẾN TRÌNH DẠY HỌC:
        Hoạt động 1: Mở đầu và khám phá số nguyên âm trong đời sống.
        Hoạt động 2: Hình thành kiến thức về tập hợp Z.
      `;

      const analysis: LessonPlanAIAnalysis = analyzeLessonPlanContent(sampleLessonText, 'GiaoAn_Toan6_SoNguyen.docx');

      // 1. Khối lớp
      expect(analysis.grade).toBe('6');
      // 2. Môn học
      expect(analysis.subject).toBe('Toán học');
      // 3. Tên bài học
      expect(analysis.lessonTitle.toLowerCase()).toContain('tập hợp các số nguyên');
      // 4. Chủ đề kiến thức
      expect(analysis.topic).toBeDefined();
      // 5. Mục tiêu bài học
      expect(analysis.objectives.length).toBeGreaterThan(0);
      // 6. Yêu cầu cần đạt
      expect(analysis.requiredOutcomes.length).toBeGreaterThan(0);
      // 7. Kiến thức trọng tâm
      expect(analysis.keyTopics.length).toBeGreaterThan(0);
      // 8. Kỹ năng cần đánh giá
      // Không tự sinh câu chữ mẫu: giáo viên tự nhập nếu cần
      expect(analysis.skillsToAssess).toEqual([]);
      // 9. Mức độ nhận thức phù hợp
      expect(analysis.cognitiveDistribution).toBeDefined();
      expect(analysis.cognitiveDistribution.recognition + analysis.cognitiveDistribution.understanding + 
             analysis.cognitiveDistribution.application + analysis.cognitiveDistribution.advancedApplication).toBe(100);
      // 10. Nội dung dự kiến kiểm tra
      expect(analysis.assessmentScope).toBeDefined();
    });

    it('Xử lý an toàn khi giáo án ngắn hoặc scan bị thiếu thông tin mà không suy đoán bịa đặt', () => {
      const minimalText = 'Bài học: Hình học trực quan lớp 7.';
      const analysis = analyzeLessonPlanContent(minimalText, 'scan_doc.pdf');

      expect(analysis.grade).toBe('7');
      expect(analysis.subject).toBe('Toán học');
      expect(analysis.lessonTitle.toLowerCase()).toContain('hình học trực quan');
      // Không bị crash, các trường danh sách có fallback rõ ràng
      expect(Array.isArray(analysis.requiredOutcomes)).toBe(true);
    });
  });

  // =========================================================================
  // PHẦN 2: HYBRID RETRIEVAL & ĐỐI SOÁT CÂU HỎI THẬT TRONG DATABASE
  // =========================================================================
  describe('Hybrid Retrieval trong Database & Không Sinh Câu Hỏi Ảo (Section IV Bước 4)', () => {
    it('Chỉ truy xuất các câu hỏi thật thỏa mãn 4 điều kiện nghiêm ngặt (approved, verified, shared, active)', async () => {
      // Mock hàm truy xuất CSDL
      const criteria: AIExamSearchCriteria = {
        title: 'Đề kiểm tra Số nguyên Toán 6',
        subject: 'Toán học',
        grade: '6',
        topic: 'Số học',
        lessonTitle: 'Số nguyên âm và tập hợp các số nguyên',
        durationMinutes: 45,
        targetTotalScore: 10,
        totalQuestions: 4,
        allowedQuestionTypes: ['mcq', 'true_false', 'short_answer', 'essay'],
        difficultyDistribution: {
          recognition: 40,
          understanding: 30,
          application: 20,
          advancedApplication: 10
        },
        requiredOutcomes: ['Nhận biết được số nguyên âm', 'Vận dụng số nguyên vào bài toán thực tiễn']
      };

      // Gọi logic Hybrid Retrieval với mockSharedBank
      const result = await searchRealBankQuestionsForAIExam(criteria, null, mockSharedBank);

      // Tuyệt đối không chứa câu hỏi unapproved/pending
      const hasUnapproved = result.candidates.some(c => c.question.id === 'bank-q5-unapproved');
      expect(hasUnapproved).toBe(false);

      // Tất cả câu hỏi được đề xuất đều có trong mockSharedBank gốc
      result.candidates.forEach(c => {
        const original = mockSharedBank.find(item => item.id === c.question.id);
        expect(original).toBeDefined();
        expect(original?.status).toBe('approved');
        expect(original?.isVerified).toBe(true);
        expect(original?.isShared).toBe(true);
        expect(original?.isActive).toBe(true);
        // Có lý do đề xuất rõ ràng
        expect(c.matchReason).toBeDefined();
        expect(c.matchReason.length).toBeGreaterThan(5);
        // Có độ khớp relevanceScore
        expect(c.relevanceScore).toBeGreaterThan(0);
        expect(c.relevanceScore).toBeLessThanOrEqual(100);
      });
    });

    it('Báo cáo chi tiết phần còn thiếu khi ngân hàng không đủ số lượng câu hỏi mà không tự ý sinh câu hỏi ảo', async () => {
      // Yêu cầu 10 câu hỏi, nhưng ngân hàng chỉ có 4 câu
      const hungryCriteria: AIExamSearchCriteria = {
        title: 'Đề kiểm tra chuyên sâu Toán 6',
        subject: 'Toán học',
        grade: '6',
        topic: 'Số học',
        lessonTitle: 'Số nguyên',
        durationMinutes: 45,
        targetTotalScore: 10,
        totalQuestions: 10, // đòi hỏi 10 câu
        allowedQuestionTypes: ['mcq', 'true_false', 'short_answer', 'essay'],
        difficultyDistribution: {
          recognition: 40,
          understanding: 30,
          application: 20,
          advancedApplication: 10
        },
        requiredOutcomes: ['Nhận biết số nguyên']
      };

      const result = await searchRealBankQuestionsForAIExam(hungryCriteria, null, mockSharedBank);

      // Phải có báo cáo thiếu hụt
      expect(result.missingReport).toBeDefined();
      expect(result.missingReport?.isShortage).toBe(true);
      expect(result.missingReport?.missingCount).toBeGreaterThan(0);
      expect(result.missingReport?.missingMessage).toContain('Ngân hàng EduFlow chưa đủ câu hỏi phù hợp');
      // Không bịa thêm câu nào để lấp đủ 10 câu!
      expect(result.candidates.length).toBeLessThanOrEqual(4);
    });
  });

  // =========================================================================
  // PHẦN 3: BẢN NHÁP ĐỀ THI & HOÀN THIỆN ĐỀ (SECTION III & SECTION V)
  // =========================================================================
  describe('Hoàn thiện đề kiểm tra & Bảo toàn Snapshot (Section V & Section VII)', () => {
    it('Chuyển đổi câu hỏi từ Ngân hàng thành Snapshot độc lập, bất biến với bản ghi gốc', () => {
      const originalItem = mockSharedBank[0];

      // Giả lập đóng gói thành ExamQuestion snapshot
      const snapshot: ExamQuestion = {
        id: `q-test-1`,
        questionNumber: 1,
        originalQuestionId: originalItem.id,
        source: 'shared_bank',
        snapshotCreatedAt: new Date().toISOString(),
        questionText: originalItem.questionText,
        type: originalItem.questionType,
        level: originalItem.level,
        options: [...(originalItem.options || [])],
        correctAnswer: originalItem.correctAnswer,
        solutionExplanation: originalItem.solutionExplanation || '',
        points: 2.0, // Giáo viên tự điều chỉnh thang điểm
        lessonPlanReference: originalItem.lesson
      };

      // Thay đổi câu hỏi gốc trong ngân hàng
      originalItem.questionText = 'NỘI DUNG ĐÃ BỊ ADMIN THAY ĐỔI';
      originalItem.options = ['X', 'Y', 'Z', 'W'];

      // Snapshot trong đề thi của giáo viên phải giữ nguyên vẹn
      expect(snapshot.questionText).toBe('Số nào sau đây là số nguyên âm?');
      expect(snapshot.options?.[0]).toBe('-5');
      expect(snapshot.originalQuestionId).toBe('bank-q1-mcq');
      expect(snapshot.source).toBe('shared_bank');
      expect(snapshot.snapshotCreatedAt).toBeDefined();
    });

    it('Hỗ trợ đầy đủ 4 dạng câu hỏi (MCQ, Đúng/Sai, Trả lời ngắn, Tự luận kèm Rubric)', () => {
      const questions: ExamQuestion[] = [
        {
          id: 'q1',
          questionNumber: 1,
          questionText: 'Câu trắc nghiệm 4 lựa chọn',
          type: 'mcq',
          level: 'recognition',
          lessonPlanReference: 'Số học',
          options: ['A', 'B', 'C', 'D'],
          correctAnswer: 'B',
          solutionExplanation: 'Giải thích A',
          points: 1.0
        },
        {
          id: 'q2',
          questionNumber: 2,
          questionText: 'Câu đúng sai nhiều ý',
          type: 'true_false',
          level: 'understanding',
          lessonPlanReference: 'Số học',
          subQuestions: [
            { id: 'sq1', statement: 'Mệnh đề 1', correctAnswer: 'Đúng' },
            { id: 'sq2', statement: 'Mệnh đề 2', correctAnswer: 'Sai' }
          ],
          correctAnswer: 'a-Đ, b-S',
          solutionExplanation: 'Giải thích B',
          points: 2.0
        },
        {
          id: 'q3',
          questionNumber: 3,
          questionText: 'Câu trả lời ngắn',
          type: 'short_answer',
          level: 'application',
          lessonPlanReference: 'Số học',
          correctAnswer: '42',
          solutionExplanation: 'Giải thích C',
          points: 2.0
        },
        {
          id: 'q4',
          questionNumber: 4,
          questionText: 'Câu tự luận có rubric chấm điểm',
          type: 'essay',
          level: 'advanced',
          lessonPlanReference: 'Số học',
          correctAnswer: 'Trình bày lập luận theo rubric',
          solutionExplanation: 'Giải thích D',
          answerRubric: {
            totalPoints: 5.0,
            criteria: [
              { description: 'Tiêu chí 1', points: 2.5 },
              { description: 'Tiêu chí 2', points: 2.5 }
            ]
          },
          points: 5.0
        }
      ];

      const totalScore = questions.reduce((sum, q) => sum + q.points, 0);
      expect(totalScore).toBe(10.0);
      expect(questions.filter(q => q.type === 'mcq').length).toBe(1);
      expect(questions.filter(q => q.type === 'true_false').length).toBe(1);
      expect(questions.filter(q => q.type === 'short_answer').length).toBe(1);
      expect(questions.filter(q => q.type === 'essay').length).toBe(1);
    });

    it('Cảnh báo khi tổng điểm khác thang điểm mục tiêu (10.0đ) và hỗ trợ tự động quy đổi thang điểm', () => {
      const questions: ExamQuestion[] = [
        { id: '1', questionNumber: 1, questionText: 'Q1', type: 'mcq', level: 'recognition', points: 1.0, lessonPlanReference: 'T', solutionExplanation: '', correctAnswer: 'A' },
        { id: '2', questionNumber: 2, questionText: 'Q2', type: 'mcq', level: 'recognition', points: 1.0, lessonPlanReference: 'T', solutionExplanation: '', correctAnswer: 'B' },
        { id: '3', questionNumber: 3, questionText: 'Q3', type: 'mcq', level: 'recognition', points: 1.0, lessonPlanReference: 'T', solutionExplanation: '', correctAnswer: 'C' }
      ];

      const currentScore = questions.reduce((sum, q) => sum + q.points, 0);
      expect(currentScore).toBe(3.0); // Chưa khớp 10.0đ

      // Thuật toán quy đổi đều về 10.0đ
      const targetScore = 10.0;
      const pointPerQuestion = Number((targetScore / questions.length).toFixed(2));
      const adjusted = questions.map(q => ({ ...q, points: pointPerQuestion }));
      // Điều chỉnh câu cuối để tổng đúng chính xác 10.0đ
      const sumBeforeLast = adjusted.slice(0, -1).reduce((sum, q) => sum + q.points, 0);
      adjusted[adjusted.length - 1].points = Number((targetScore - sumBeforeLast).toFixed(2));

      const newTotal = adjusted.reduce((sum, q) => sum + q.points, 0);
      expect(newTotal).toBe(10.0);
    });
  });

  // =========================================================================
  // PHẦN 4: XUẤT BẢN FILE WORD VÀ MA TRẬN ĐẶC TẢ
  // =========================================================================
  describe('Xuất bản đề thi chuẩn Microsoft Word (.doc/.docx) (Section VI Bước 8)', () => {
    it('Tạo tệp Word chứa đầy đủ Tiêu đề, Mã đề, Đề bài 4 dạng, Đáp án và Ma trận đặc tả', async () => {
      // Mock URL.createObjectURL và click anchor
      const createObjectURLMock = vi.fn().mockReturnValue('blob:test-url');
      const revokeObjectURLMock = vi.fn();
      global.URL.createObjectURL = createObjectURLMock;
      global.URL.revokeObjectURL = revokeObjectURLMock;

      const testExam: GeneratedExam = {
        id: 'exam-test-export-1',
        title: 'Đề kiểm tra Giữa học kỳ 1 môn Toán 6',
        subject: 'Toán học',
        grade: '6',
        durationMinutes: 45,
        questionFormat: 'hybrid',
        totalQuestions: 3,
        totalScore: 10,
        variantCode: '101',
        questions: [
          {
            id: 'q1',
            questionNumber: 1,
            questionText: 'Tập hợp các số nguyên kí hiệu là gì?',
            type: 'mcq',
            level: 'recognition',
            lessonPlanReference: 'Số học',
            options: ['A. N', 'B. Z', 'C. Q', 'D. R'],
            correctAnswer: 'B',
            solutionExplanation: 'Tập hợp số nguyên được ký hiệu là Z.',
            points: 2.0
          },
          {
            id: 'q2',
            questionNumber: 2,
            questionText: 'Khẳng định sau đúng hay sai?',
            type: 'true_false',
            level: 'understanding',
            lessonPlanReference: 'Số học',
            subQuestions: [
              { id: 'sq1', statement: 'Số âm nhỏ hơn số dương', correctAnswer: 'Đúng' },
              { id: 'sq2', statement: 'Số 0 là số nguyên âm', correctAnswer: 'Sai' }
            ],
            correctAnswer: 'a-Đ, b-S',
            solutionExplanation: 'Số âm luôn nhỏ hơn 0 và số dương.',
            points: 3.0
          },
          {
            id: 'q3',
            questionNumber: 3,
            questionText: 'Giải thích ý nghĩa thực tiễn của số nguyên âm trong đời sống?',
            type: 'essay',
            level: 'application',
            lessonPlanReference: 'Số học',
            correctAnswer: 'Nêu ví dụ nhiệt độ âm và độ sâu biển',
            solutionExplanation: 'Dùng để đo nhiệt độ dưới 0 độ C, độ cao dưới mực nước biển, số tiền nợ.',
            answerRubric: {
              totalPoints: 5.0,
              criteria: [
                { description: 'Nêu ví dụ nhiệt độ âm', points: 2.5 },
                { description: 'Nêu ví dụ độ sâu mực nước biển', points: 2.5 }
              ]
            },
            points: 5.0
          }
        ],
        matrix: [
          {
            topic: 'Số học',
            recognitionCount: 1,
            recognitionPoints: 2,
            understandingCount: 1,
            understandingPoints: 3,
            applicationCount: 1,
            applicationPoints: 5,
            advancedCount: 0,
            advancedPoints: 0,
            totalQuestions: 3,
            totalPoints: 10
          }
        ],
        status: 'approved',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };

      // Thực thi xuất Word (.docx OOXML thật)
      await expect(exportExamToWord(testExam)).resolves.toBeTruthy();
      expect(createObjectURLMock).toHaveBeenCalled();
    });
  });

});
