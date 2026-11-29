import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { QuestionBankItem } from '../../types';
import type { AssessmentGenerationConfig } from '../../types/assessment';
import { selectBankQuestionsForMatrix } from '../assessmentMatrix';
import { validateExamQuestionsAndScores } from '../assessmentValidator';
import {
  generateSmartAssessment,
  regenerateSingleAssessmentQuestion,
} from '../../services/smartAssessmentService';

const ROOT = path.resolve(__dirname, '../../..');

// Bản sao dữ liệu thật 10 câu trong public.question_bank (Production) để kiểm thử cục bộ không sửa DB
const PROD_LIKE_GRADE6_BANK: QuestionBankItem[] = [
  {
    id: 'qb-tap-hop',
    isShared: true,
    grade: '6',
    subject: 'Toán',
    topic: 'Tập hợp',
    lesson: 'Tập hợp',
    questionText: 'Cho tập hợp A = {2; 4; 6; 8}. Tập hợp A có bao nhiêu phần tử?',
    questionType: 'mcq',
    level: 'recognition',
    options: ['A. 3', 'B. 4', 'C. 5', 'D. 6'],
    correctAnswer: 'B',
    solutionExplanation: 'Có 4 phần tử.',
    points: 0.5,
    source: 'Ngân hàng EduFlow',
    status: 'approved',
    isVerified: true,
    isActive: true,
  },
  {
    id: 'qb-so-nguyen',
    isShared: true,
    grade: '6',
    subject: 'Toán',
    topic: 'Số nguyên',
    lesson: 'Số nguyên âm và tập hợp số nguyên',
    questionText: 'Số đối của -9 là số nào?',
    questionType: 'mcq',
    level: 'recognition',
    options: ['A. -9', 'B. 9', 'C. 0', 'D. 1/9'],
    correctAnswer: 'B',
    solutionExplanation: 'Hai số đối nhau có tổng bằng 0.',
    points: 0.5,
    source: 'Ngân hàng EduFlow',
    status: 'approved',
    isVerified: true,
    isActive: true,
  },
  {
    id: 'qb-bcnn',
    isShared: true,
    grade: '6',
    subject: 'Toán',
    topic: 'BCNN',
    lesson: 'Bội chung nhỏ nhất',
    questionText: 'Bội chung nhỏ nhất của 8 và 12 là số nào?',
    questionType: 'mcq',
    level: 'understanding',
    options: ['A. 12', 'B. 16', 'C. 24', 'D. 48'],
    correctAnswer: 'C',
    solutionExplanation: 'BCNN(8, 12) = 24.',
    points: 0.5,
    source: 'Ngân hàng EduFlow',
    status: 'approved',
    isVerified: true,
    isActive: true,
  },
  {
    id: 'qb-chu-vi',
    isShared: true,
    grade: '6',
    subject: 'Toán',
    topic: 'Chu vi',
    lesson: 'Tam giác đều',
    questionText: 'Một tam giác đều có cạnh dài 7 cm. Chu vi của tam giác đó bằng bao nhiêu?',
    questionType: 'mcq',
    level: 'application',
    options: ['A. 14 cm', 'B. 21 cm', 'C. 28 cm', 'D. 49 cm'],
    correctAnswer: 'B',
    solutionExplanation: '3 x 7 = 21 cm.',
    points: 0.5,
    source: 'Ngân hàng EduFlow',
    status: 'approved',
    isVerified: true,
    isActive: true,
  },
  {
    id: 'qb-generic-essay',
    isShared: true,
    grade: '6',
    subject: 'Toán',
    topic: 'Chủ đề chung',
    lesson: '',
    questionText: 'Một lớp có 40 học sinh, trong đó 3/5 số học sinh tham gia câu lạc bộ thể thao.',
    questionType: 'essay',
    level: 'application',
    options: [],
    correctAnswer: '24 học sinh',
    solutionExplanation: '40 x 3/5 = 24.',
    points: 2.5,
    source: 'Ngân hàng EduFlow',
    status: 'approved',
    isVerified: true,
    isActive: true,
  },
  {
    id: 'qb-generic-sa',
    isShared: true,
    grade: '6',
    subject: 'Toán',
    topic: 'Chủ đề chung',
    lesson: '',
    questionText: 'Có bao nhiêu bội dương của 4 không vượt quá 20?',
    questionType: 'short_answer',
    level: 'recognition',
    options: [],
    correctAnswer: '5',
    solutionExplanation: '4, 8, 12, 16, 20.',
    points: 1,
    source: 'Ngân hàng EduFlow',
    status: 'approved',
    isVerified: true,
    isActive: true,
  },
];

describe('Phase 05D.3B – PLUS Strict Topic Filtering, Weighted Hybrid Scoring & UI Hardening', () => {
  it('filters bank strictly by topic (rejects off-topic Tap hop / BCNN / Chu vi) and preserves 3d+2d+5d = 10d weighting', async () => {
    const config: AssessmentGenerationConfig = {
      title: 'Kiểm tra 15 phút – Cộng và trừ số nguyên',
      educationLevel: 'lower_secondary',
      grade: 'Lớp 6',
      subject: 'Toán học',
      textbookSeries: 'Kết nối tri thức với cuộc sống',
      topic: 'Cộng và trừ số nguyên',
      lessonTitle: 'Cộng và trừ số nguyên',
      assessmentScope: 'Phép cộng và phép trừ số nguyên lớp 6',
      requiredOutcomes: 'Thực hiện đúng quy tắc cộng và trừ số nguyên',
      assessmentType: 'min_15',
      generationMethod: 'hybrid',
      durationMinutes: 15,
      totalQuestions: 10,
      totalScore: 10,
      allowedQuestionTypes: ['mcq', 'short_answer', 'essay'],
      matrixMode: 'by_topic',
      cognitiveCounts: { recognition: 4, understanding: 4, application: 2 },
      cognitivePercentages: { recognition: 40, understanding: 40, application: 20 },
      topicRows: [
        {
          id: 'row-mcq',
          topic: 'Cộng và trừ số nguyên',
          questionType: 'mcq',
          recognitionCount: 4,
          understandingCount: 2,
          applicationCount: 0,
          pointsPerQuestion: 0.5, // 6 x 0.5 = 3.0đ
        },
        {
          id: 'row-sa',
          topic: 'Cộng và trừ số nguyên',
          questionType: 'short_answer',
          recognitionCount: 0,
          understandingCount: 2,
          applicationCount: 0,
          pointsPerQuestion: 1, // 2 x 1.0 = 2.0đ
        },
        {
          id: 'row-essay',
          topic: 'Cộng và trừ số nguyên',
          questionType: 'essay',
          recognitionCount: 0,
          understandingCount: 0,
          applicationCount: 2,
          pointsPerQuestion: 2.5, // 2 x 2.5 = 5.0đ
        },
      ],
      includePersonalBank: false,
      includeSharedBank: true,
      sourceReference: { sourceMode: 'manual_input' },
    };

    // 1. Chỉ lấy đúng 1 câu thuộc chủ đề "Số nguyên", loại sạch 5 câu lệch chủ đề!
    const sel = selectBankQuestionsForMatrix(config, PROD_LIKE_GRADE6_BANK);
    expect(sel.totalMatched).toBe(1);
    expect(sel.selectedBankIds).toEqual(['qb-so-nguyen']);
    expect(sel.totalMissing).toBe(9);
    expect(sel.missingByLevel).toEqual({
      recognition: 3,
      understanding: 4,
      application: 2,
      advanced: 0,
    });

    // 2. Hybrid mock chỉ nhận đúng 9 câu thiếu và bảo toàn trọn vẹn trọng số 3đ + 2đ + 5đ = 10đ
    const mockClient = {
      auth: {
        getSession: async () => ({
          data: { session: { user: { id: '28bfc741-c3d1-4067-93e3-db64bd8631e3' } } },
          error: null,
        }),
      },
      functions: {
        invoke: async (_fn: string, opts: { body: { input: { missingSlots: Array<{ questionType: string; level: string; count: number; pointsEach: number }> } } }) => {
          const generated = [];
          let idx = 1;
          for (const slot of opts.body.input.missingSlots) {
            for (let c = 0; c < slot.count; c++) {
              generated.push({
                id: `mock_ai_${idx}`,
                questionNumber: idx,
                type: slot.questionType,
                level: slot.level,
                questionText: `Câu AI ${idx} (${slot.questionType})`,
                ...(slot.questionType === 'mcq'
                  ? { options: ['A. 1', 'B. 2', 'C. 3', 'D. 4'], correctAnswer: 'A' }
                  : { correctAnswer: '-5' }),
                solutionExplanation: 'Giải thích chuẩn lớp 6',
                ...(slot.questionType === 'essay'
                  ? { answerRubric: { steps: [{ description: 'Bước 1', points: 2.5 }] } }
                  : {}),
                points: slot.pointsEach,
                lessonPlanReference: 'Cộng và trừ số nguyên',
              });
              idx += 1;
            }
          }
          return { data: { success: true, questions: generated }, error: null };
        },
      },
    };

    const res = await generateSmartAssessment({
      config,
      bankPool: PROD_LIKE_GRADE6_BANK,
      customClient: mockClient as never,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.aiCalled).toBe(true);
      expect(res.data.questions).toHaveLength(10);
      const mcqPts = res.data.questions
        .filter((q) => q.type === 'mcq')
        .reduce((s, q) => s + q.points, 0);
      const saPts = res.data.questions
        .filter((q) => q.type === 'short_answer')
        .reduce((s, q) => s + q.points, 0);
      const essayPts = res.data.questions
        .filter((q) => q.type === 'essay')
        .reduce((s, q) => s + q.points, 0);
      expect(mcqPts).toBe(3);
      expect(saPts).toBe(2);
      expect(essayPts).toBe(5);
      expect(validateExamQuestionsAndScores(res.data.questions, 10).valid).toBe(true);
    }
  });

  it('mocks single-question AI regeneration cleanly without calling real Gemini', async () => {
    const mockClient = {
      auth: {
        getSession: async () => ({
          data: { session: { user: { id: '28bfc741-c3d1-4067-93e3-db64bd8631e3' } } },
          error: null,
        }),
      },
      functions: {
        invoke: async () => ({
          data: {
            success: true,
            question: {
              id: 'ai-replaced',
              questionNumber: 2,
              type: 'mcq',
              level: 'understanding',
              questionText: 'Tính (-12) + 7:',
              options: ['A. -5', 'B. 5', 'C. -19', 'D. 19'],
              correctAnswer: 'A',
              solutionExplanation: '|-12| - |7| = 5, mang dấu âm -> -5.',
              points: 0.5,
              lessonPlanReference: 'Cộng và trừ số nguyên',
            },
          },
          error: null,
        }),
      },
    };

    const regen = await regenerateSingleAssessmentQuestion(
      {
        examId: '11111111-1111-4111-8111-111111111111',
        question: {
          id: 'orig-q-2',
          questionNumber: 2,
          type: 'mcq',
          level: 'understanding',
          questionText: 'Câu cũ',
          options: ['A. 1', 'B. 2', 'C. 3', 'D. 4'],
          correctAnswer: 'A',
          solutionExplanation: '',
          points: 0.5,
          lessonPlanReference: 'Cộng và trừ số nguyên',
        },
        subject: 'Toán học',
        grade: 'Lớp 6',
        educationLevel: 'lower_secondary',
        assessmentScope: 'Cộng và trừ số nguyên',
      },
      '22222222-2222-4222-8222-222222222222',
      mockClient as never
    );

    expect(regen.ok).toBe(true);
    if (regen.ok) {
      expect(regen.data.id).toBe('orig-q-2');
      expect(regen.data.points).toBe(0.5);
      expect(regen.data.correctAnswer).toBe('A');
    }
  });

  it('SmartAssessmentView exposes all 4 PDF export modes, Vietnamese labels, and includeSharedBank dependency', () => {
    const src = fs.readFileSync(
      path.join(ROOT, 'src/components/exam-creator/SmartAssessmentView.tsx'),
      'utf8'
    );
    expect(src).toContain("exportAssessmentToPdf(previewExam, 'student_exam')");
    expect(src).toContain("exportAssessmentToPdf(previewExam, 'answer_key')");
    expect(src).toContain("exportAssessmentToPdf(previewExam, 'grading_guide')");
    expect(src).toContain("exportAssessmentToPdf(previewExam, 'matrix')");
    expect(src).not.toContain('{q.type} • {q.level}');
    expect(src).toContain('config.includeSharedBank');
  });
});
