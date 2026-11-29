import { describe, expect, it } from 'vitest';
import {
  validateAndNormalizeQuickQuestionsContent,
  type TeacherQuickQuestionsMaterial,
} from '../../types/quickQuestions';
import { generateLessonMaterialDocxBuffer } from '../lessonPlanDocxExporter';
import { generateLessonMaterialPdfBinary } from '../lessonPlanPdfExporter';
import {
  buildQuickQuestionsResponseSchema,
  validateAndNormalizeQuickQuestionsAiJson,
  type QuickQuestionsInputPayload,
} from '../../../supabase/functions/ai-teaching-assistant/tasks/quickQuestionsTask';
import {
  buildGeminiGenerationConfig,
  extractJsonObjectText,
} from '../../../supabase/functions/ai-teaching-assistant/geminiConfig';
import {
  validateAndNormalizeAssessmentAiJson,
  validateAssessmentGeneratePayload,
} from '../../../supabase/functions/ai-teaching-assistant/tasks/assessmentTask';

describe('EduFlow V2 Hotfix PLUS – Quick Questions Structured Output & Validator Alignment', () => {
  it('normalizes exact production failure scenario (5 mixed questions, 2-2-1) end-to-end through Frontend validator and DOCX/PDF export', async () => {
    const input: QuickQuestionsInputPayload = {
      sourceMode: 'from_lesson_plan',
      sourceReference: {
        sourceMode: 'from_lesson_plan',
        lessonPlanId: 'ce4d66c3-59d6-4c98-a7c2-17137d13231c',
      },
      educationLevel: 'lower_secondary',
      grade: 'Lớp 6',
      subject: 'Toán học',
      textbookSeries: 'Kết nối tri thức với cuộc sống',
      lessonTitle: 'Cộng hai số nguyên',
      purpose: 'in_class_check',
      questionType: 'mixed',
      questionCount: 5,
      cognitiveLevel: 'mixed',
      cognitiveDistribution: { recognition: 2, understanding: 2, application: 1 },
    };

    const schema = buildQuickQuestionsResponseSchema(input);
    const cfg = buildGeminiGenerationConfig('gemini-3.5-flash-lite', 6144, schema);
    expect(cfg.responseMimeType).toBe('application/json');
    expect(cfg.responseSchema).toBeDefined();

    // Giả lập JSON thực tế Gemini trả về bọc trong markdown fence với các biến thể hợp lệ
    const rawGeminiText = `\`\`\`json
{
  "title": "Hỏi đáp trong bài – Cộng hai số nguyên",
  "teacherSummary": "Kiểm tra nhanh 5 câu giữa tiết Toán 6.",
  "questions": [
    {
      "type": "mcq",
      "cognitiveLevel": "recognition",
      "prompt": "Kết quả của phép tính (-5) + (-3) là bao nhiêu?",
      "options": ["A. -8", "B. -2", "C. 2", "D. 8"],
      "correctAnswer": "A. -8",
      "explanation": "Cộng hai phần số tự nhiên 5 + 3 = 8 rồi đặt dấu trừ."
    },
    {
      "type": "true_false",
      "cognitiveLevel": "Nhận biết",
      "prompt": "Tổng của hai số nguyên đối nhau luôn bằng 0.",
      "correctAnswer": true,
      "explanation": "a + (-a) = 0 với mọi số nguyên a."
    },
    {
      "type": "short_answer",
      "cognitiveLevel": "understanding",
      "prompt": "Tính (-14) + 9.",
      "correctAnswer": "-5",
      "acceptableAnswers": ["-5"],
      "explanation": "Lấy 14 - 9 = 5 và đặt dấu của số có phần số tự nhiên lớn hơn."
    },
    {
      "type": "oral",
      "cognitiveLevel": "Thông hiểu",
      "prompt": "Khi cộng hai số nguyên khác dấu, ta xác định dấu của tổng như thế nào?",
      "expectedAnswer": "Tổng mang dấu của số có phần số tự nhiên lớn hơn.",
      "followUpPrompt": "Hãy thử áp dụng với (-7) + 10.",
      "explanation": "Quy tắc cộng hai số nguyên khác dấu."
    },
    {
      "type": "open_ended",
      "cognitiveLevel": "application",
      "prompt": "Nêu một tình huống thực tế minh họa phép cộng (-15) + 20 = 5.",
      "keyPoints": ["Biểu diễn đại lượng âm là -15", "Biểu diễn tăng thêm +20", "Kết quả còn lại +5"],
      "sampleResponse": "Tài khoản nợ 15 nghìn đồng, nạp thêm 20 nghìn đồng thì còn dư 5 nghìn đồng.",
      "explanation": "Liên hệ thực tiễn của phép cộng số nguyên."
    }
  ]
}
\`\`\``;

    const extracted = extractJsonObjectText(rawGeminiText);
    const parsed = JSON.parse(extracted);
    const backendRes = validateAndNormalizeQuickQuestionsAiJson(parsed, input, {
      sourceMode: 'from_lesson_plan',
      sourceMaterialId: 'ce4d66c3-59d6-4c98-a7c2-17137d13231c',
      sourceTitle: 'Cộng hai số nguyên',
      sourceSummary: 'Quy tắc cộng hai số nguyên cùng dấu và khác dấu.',
      sectionIds: [],
      weeklyPeriodKeys: [],
    });

    expect(backendRes.ok).toBe(true);
    if (!backendRes.ok) return;

    // Kiểm tra tương thích tuyệt đối với Frontend validator
    const frontendContent = validateAndNormalizeQuickQuestionsContent(backendRes.data);
    expect(frontendContent.questions).toHaveLength(5);
    expect(frontendContent.questions[0].type).toBe('mcq');
    if (frontendContent.questions[0].type === 'mcq') {
      expect(frontendContent.questions[0].options).toEqual(['-8', '-2', '2', '8']);
      expect(frontendContent.questions[0].correctOptionIndex).toBe(0);
      expect(frontendContent.questions[0].correctAnswer).toBe('A');
    }

    // Xuất DOCX & PDF không lỗi với dữ liệu vừa chuẩn hóa
    const material: TeacherQuickQuestionsMaterial = {
      id: '99999999-9999-4999-8999-999999999999',
      owner_user_id: '28bfc741-c3d1-4067-93e3-db64bd8631e3',
      material_type: 'quick_questions',
      title: frontendContent.title,
      education_level: 'lower_secondary',
      grade: 'Lớp 6',
      subject: 'Toán học',
      textbook_series: 'Kết nối tri thức với cuộc sống',
      lesson_title: 'Cộng hai số nguyên',
      week_number: null,
      duration_minutes: null,
      status: 'draft',
      structured_content: frontendContent,
      plain_text: null,
      metadata: { source_mode: 'from_lesson_plan' },
      created_at: '2026-11-26T14:40:00Z',
      updated_at: '2026-11-26T14:40:00Z',
    };

    const docx = await generateLessonMaterialDocxBuffer(material, { exportVariant: 'teacher' });
    expect(docx.byteLength).toBeGreaterThan(2000);
    const pdf = await generateLessonMaterialPdfBinary(material, { exportVariant: 'teacher' });
    expect(pdf.bytes.byteLength).toBeGreaterThan(5000);
  });

  it('matches Hybrid assessment slots by multiset regardless of AI ordering and rejects mismatched totals', () => {
    const validPayload = validateAssessmentGeneratePayload({
      title: 'Kiểm tra Toán 6',
      educationLevel: 'lower_secondary',
      grade: 'Lớp 6',
      subject: 'Toán học',
      assessmentType: 'min_15',
      generationMethod: 'hybrid',
      missingSlots: [
        { topic: 'Cộng số nguyên', questionType: 'mcq', level: 'recognition', count: 1, pointsEach: 0.5 },
        { topic: 'Cộng số nguyên', questionType: 'short_answer', level: 'understanding', count: 1, pointsEach: 1.5 },
      ],
    });
    expect(validPayload.ok).toBe(true);
    if (!validPayload.ok) return;

    const okOut = validateAndNormalizeAssessmentAiJson(
      {
        questions: [
          {
            type: 'short_answer',
            level: 'understanding',
            questionText: 'Tính (-7) + 12.',
            correctAnswer: '5',
            solutionExplanation: '12 - 7 = 5',
          },
          {
            type: 'mcq',
            level: 'recognition',
            questionText: 'Số đối của 9 là?',
            options: ['-9', '9', '0', '1'],
            correctAnswer: 'A',
            solutionExplanation: 'Số đối của 9 là -9.',
          },
        ],
      },
      validPayload.data
    );
    expect(okOut.ok).toBe(true);
    if (okOut.ok) {
      expect(okOut.questions[0].points).toBe(1.5);
      expect(okOut.questions[1].points).toBe(0.5);
    }

    const badOut = validateAndNormalizeAssessmentAiJson(
      {
        questions: [
          {
            type: 'mcq',
            level: 'recognition',
            questionText: 'Câu 1',
            options: ['1', '2', '3', '4'],
            correctAnswer: 'A',
          },
          {
            type: 'mcq',
            level: 'recognition',
            questionText: 'Câu 2',
            options: ['1', '2', '3', '4'],
            correctAnswer: 'B',
          },
        ],
      },
      validPayload.data
    );
    expect(badOut.ok).toBe(false);
    if (!badOut.ok) {
      expect(badOut.reasonCode).toBe('MATRIX_SLOT_MISMATCH');
    }
  });
});
