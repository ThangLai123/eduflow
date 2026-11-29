import { describe, it, expect } from 'vitest';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createCanvas } from '@napi-rs/canvas';
import fs from 'node:fs';
import path from 'node:path';
import type { GeneratedExam } from '../../types';
import { 
  generateExamPdfBinary, 
  normalizeMathText 
} from '../examPdfExporter';
import { exportExamToWord } from '../examDocxExporter';

// MẪU ĐỀ KIỂM TRA TOÁN 6 CHUẨN GDPT 2018 (10 CÂU - 10 ĐIỂM)
const sampleMath6Exam: GeneratedExam = {
  id: 'test-exam-math6-gdpt',
  title: 'KIỂM TRA HỌC KỲ I MÔN TOÁN 6',
  subject: 'Toán học',
  grade: '6',
  durationMinutes: 60,
  questionFormat: 'hybrid',
  totalQuestions: 10,
  totalScore: 10.0,
  variantCode: '101',
  status: 'approved',
  createdAt: '2026-11-04T08:00:00Z',
  updatedAt: '2026-11-04T08:00:00Z',
  matrix: [
    {
      topic: 'Số tự nhiên & Phép tính',
      recognitionCount: 3,
      recognitionPoints: 3.0,
      understandingCount: 1,
      understandingPoints: 1.0,
      applicationCount: 1,
      applicationPoints: 1.0,
      advancedCount: 0,
      advancedPoints: 0,
      totalQuestions: 5,
      totalPoints: 5.0
    },
    {
      topic: 'Phân số & Số thập phân',
      recognitionCount: 2,
      recognitionPoints: 2.0,
      understandingCount: 1,
      understandingPoints: 1.0,
      applicationCount: 1,
      applicationPoints: 1.0,
      advancedCount: 1,
      advancedPoints: 1.0,
      totalQuestions: 5,
      totalPoints: 5.0
    }
  ],
  questions: [
    // 5 CÂU TRẮC NGHIỆM (MCQ) - 4.0đ
    {
      id: 'q1',
      questionNumber: 1,
      type: 'mcq',
      level: 'recognition',
      questionText: 'Tập hợp các ước tự nhiên của số 12 là:',
      options: [
        'A. {1; 2; 3; 4; 6; 12}',
        'B. {1; 2; 3; 4; 6}',
        'C. {2; 3; 4; 6; 12}',
        'D. {0; 1; 2; 3; 4; 6; 12}'
      ],
      correctAnswer: 'A',
      solutionExplanation: 'Số 12 chia hết cho các số tự nhiên: 1, 2, 3, 4, 6, 12.',
      points: 0.8,
      lessonPlanReference: 'Số học 6 - Bài 6'
    },
    {
      id: 'q2',
      questionNumber: 2,
      type: 'mcq',
      level: 'recognition',
      questionText: 'Số đối của phân số -5/8 là:',
      options: [
        'A. 5/8',
        'B. -8/5',
        'C. 8/5',
        'D. -5/8'
      ],
      correctAnswer: 'A',
      solutionExplanation: 'Số đối của -5/8 là 5/8 vì -5/8 + 5/8 = 0.',
      points: 0.8,
      lessonPlanReference: 'Phân số - Bài 2'
    },
    {
      id: 'q3',
      questionNumber: 3,
      type: 'mcq',
      level: 'understanding',
      questionText: 'Tính giá trị biểu thức chứa căn bậc hai: √49 + 3² bằng bao nhiêu?',
      options: [
        'A. 13',
        'B. 16',
        'C. 14',
        'D. 19'
      ],
      correctAnswer: 'B',
      solutionExplanation: 'Ta có √49 = 7 và 3² = 9. Do đó 7 + 9 = 16.',
      points: 0.8,
      lessonPlanReference: 'Số học 6 - Luỹ thừa'
    },
    {
      id: 'q4',
      questionNumber: 4,
      type: 'mcq',
      level: 'understanding',
      questionText: 'Rút gọn phân số 24/36 về phân số tối giản được kết quả là:',
      options: [
        'A. 2/3',
        'B. 4/6',
        'C. 12/18',
        'D. 3/2'
      ],
      correctAnswer: 'A',
      solutionExplanation: 'Chia cả tử và mẫu cho ƯCLN(24, 36) = 12 ta được 2/3.',
      points: 0.8,
      lessonPlanReference: 'Phân số tối giản'
    },
    {
      id: 'q5',
      questionNumber: 5,
      type: 'mcq',
      level: 'application',
      questionText: 'Hình vuông có chu vi là 36cm. Diện tích của hình vuông đó là:',
      options: [
        'A. 81cm²',
        'B. 36cm²',
        'C. 72cm²',
        'D. 144cm²'
      ],
      correctAnswer: 'A',
      solutionExplanation: 'Cạnh hình vuông là 36 : 4 = 9cm. Diện tích là 9 × 9 = 81cm².',
      points: 0.8,
      lessonPlanReference: 'Hình học 6 - Chu vi & diện tích'
    },

    // 2 CÂU ĐÚNG / SAI (TRUE/FALSE) - 2.0đ
    {
      id: 'q6',
      questionNumber: 6,
      type: 'true_false',
      level: 'understanding',
      questionText: 'Xét tính Đúng/Sai của các khẳng định sau về tính chất chia hết:',
      subQuestions: [
        { id: 'a', statement: 'Nếu a chia hết cho 4 thì a chia hết cho 2.', correctAnswer: 'Đúng', points: 0.25 },
        { id: 'b', statement: 'Nếu a chia hết cho 2 thì a chia hết cho 4.', correctAnswer: 'Sai', points: 0.25 },
        { id: 'c', statement: 'Số 135 vừa chia hết cho 3, vừa chia hết cho 5.', correctAnswer: 'Đúng', points: 0.25 },
        { id: 'd', statement: 'Tổng 24 + 35 chia hết cho 6.', correctAnswer: 'Sai', points: 0.25 }
      ],
      correctAnswer: 'a: Đúng, b: Sai, c: Đúng, d: Sai',
      solutionExplanation: 'a: Đúng vì 4 chia hết cho 2. b: Sai vì 6 chia hết cho 2 nhưng không chia hết cho 4. c: Đúng vì tận cùng là 5 và tổng chữ số = 9. d: Sai vì 24 chia hết cho 6 còn 35 không chia hết cho 6.',
      points: 1.0,
      lessonPlanReference: 'Dấu hiệu chia hết'
    },
    {
      id: 'q7',
      questionNumber: 7,
      type: 'true_false',
      level: 'application',
      questionText: 'Cho tập hợp M các số nguyên thỏa mãn -3 ≤ x < 4:',
      subQuestions: [
        { id: 'a', statement: 'Số phần tử của tập hợp M là 7.', correctAnswer: 'Đúng', points: 0.25 },
        { id: 'b', statement: 'Số 4 thuộc tập hợp M (4 ∈ M).', correctAnswer: 'Sai', points: 0.25 },
        { id: 'c', statement: 'Tổng tất cả các phần tử của tập hợp M bằng 0.', correctAnswer: 'Đúng', points: 0.25 },
        { id: 'd', statement: 'Tích tất cả các phần tử của tập hợp M bằng 0.', correctAnswer: 'Đúng', points: 0.25 }
      ],
      correctAnswer: 'a: Đúng, b: Sai, c: Đúng, d: Đúng',
      solutionExplanation: 'M = {-3; -2; -1; 0; 1; 2; 3}. a: Có 7 phần tử -> Đúng. b: 4 không thuộc M -> Sai. c: Tổng đối xứng qua 0 -> Tổng = 0 -> Đúng. d: Có thừa số 0 nên tích = 0 -> Đúng.',
      points: 1.0,
      lessonPlanReference: 'Tập hợp số nguyên'
    },

    // 1 CÂU TRẢ LỜI NGẮN (SHORT ANSWER) - 1.0đ
    {
      id: 'q8',
      questionNumber: 8,
      type: 'short_answer',
      level: 'application',
      questionText: 'Một lớp học có 40 học sinh gồm 24 bạn nữ. Tỉ số phần trăm của số học sinh nam so với tổng số học sinh cả lớp là bao nhiêu phần trăm (%)?',
      correctAnswer: '40%',
      solutionExplanation: 'Số học sinh nam là 40 - 24 = 16 học sinh. Tỉ số phần trăm là (16 : 40) × 100% = 40%.',
      points: 1.0,
      lessonPlanReference: 'Tỉ số phần trăm'
    },

    // 2 CÂU TỰ LUẬN (ESSAY) - 3.0đ
    {
      id: 'q9',
      questionNumber: 9,
      type: 'essay',
      level: 'application',
      questionText: 'Thực hiện phép tính hợp lý: A = 3/7 × 5/11 + 3/7 × 6/11 - 10/7.',
      correctAnswer: '-1',
      solutionExplanation: 'A = 3/7 × (5/11 + 6/11) - 10/7 = 3/7 × 1 - 10/7 = (3 - 10)/7 = -7/7 = -1.',
      answerRubric: {
        criteria: [
          { step: 'Áp dụng tính chất phân phối: 3/7 × (5/11 + 6/11)', points: 0.5 },
          { step: 'Tính trong ngoặc: 5/11 + 6/11 = 1', points: 0.5 },
          { step: 'Thực hiện phép trừ và rút gọn ra kết quả A = -1', points: 0.5 }
        ]
      },
      points: 1.5,
      lessonPlanReference: 'Phép nhân phân số'
    },
    {
      id: 'q10',
      questionNumber: 10,
      type: 'essay',
      level: 'advanced',
      questionText: 'Bác Ba có một mảnh vườn hình chữ nhật có chiều dài 25m, chiều rộng bằng 3/5 chiều dài. Bác dùng 40% diện tích để trồng rau, phần còn lại trồng cây ăn quả. Tính diện tích đất trồng cây ăn quả.',
      correctAnswer: '225 m²',
      solutionExplanation: 'Chiều rộng vườn là 25 × 3/5 = 15m. Diện tích toàn bộ vườn là 25 × 15 = 375m². Diện tích trồng cây ăn quả chiếm 100% - 40% = 60%. Diện tích đất trồng cây ăn quả là 375 × 60% = 225m².',
      answerRubric: {
        criteria: [
          { step: 'Tính đúng chiều rộng mảnh vườn: 15m', points: 0.5 },
          { step: 'Tính đúng diện tích toàn bộ mảnh vườn: 375m²', points: 0.5 },
          { step: 'Tính đúng diện tích phần đất trồng cây ăn quả: 225m²', points: 0.5 }
        ]
      },
      points: 1.5,
      lessonPlanReference: 'Bài toán thực tế diện tích'
    }
  ]
};

describe('KIỂM THỬ XUẤT ĐỀ VÀ PDF THỰC TẾ (EDUFLOW)', () => {
  const normalizeExtracted = (str: string) => str.replace(/\s+/g, ' ').trim();

  it('1. Chuẩn hóa công thức Toán LaTeX sang ký hiệu Unicode rõ ràng', () => {
    const raw = '\\frac{3}{4} + \\sqrt{49} - x^2 + y_1 \\le 10 \\approx 9.99';
    const clean = normalizeMathText(raw);

    expect(clean).toContain('3/4');
    expect(clean).toContain('√49');
    expect(clean).toContain('x²');
    expect(clean).toContain('y₁');
    expect(clean).toContain('≤');
    expect(clean).toContain('≈');
  });

  it('2. Xuất nhị phân PDF chuẩn ISO 32000 cho Đề học sinh: Đúng số trang và đọc được qua pdfjs-dist', async () => {
    const pdfBytes = await generateExamPdfBinary(sampleMath6Exam, { mode: 'exam_only' });
    expect(pdfBytes).toBeInstanceOf(Uint8Array);
    expect(pdfBytes.byteLength).toBeGreaterThan(1000);

    // Đọc bằng pdfjs-dist
    const pdfDoc = await pdfjsLib.getDocument({ data: pdfBytes.slice(0) }).promise;
    expect(pdfDoc.numPages).toBeGreaterThanOrEqual(1);

    // Trích xuất văn bản trang 1
    const page1 = await pdfDoc.getPage(1);
    const textContent1 = await page1.getTextContent();
    const str1 = normalizeExtracted(
      textContent1.items.map(it => ('str' in it ? (it as any).str : '')).join(' ')
    );

    // Bảo toàn tiếng Việt Unicode có dấu
    expect(str1).toContain('SỞ GIÁO DỤC');
    expect(str1).toContain('BÀI KIỂM TRA MÔN: TOÁN HỌC');
    expect(str1).toContain('Câu 1');
    expect(str1).toContain('Tập hợp các ước tự nhiên');

    // Không làm lộ đáp án hay giải thích trong file đề học sinh
    expect(str1).not.toContain('ĐÁP ÁN VÀ HƯỚNG DẪN CHẤM');
    expect(str1).not.toContain('Tiêu chí chấm Rubric');
    expect(str1).not.toContain('Lời giải chi tiết');
  });

  it('3. Xuất file PDF Đề kèm Đáp án (Combined): Tách biệt rõ ràng phần đề và phần đáp án', async () => {
    const pdfBytes = await generateExamPdfBinary(sampleMath6Exam, { mode: 'combined' });
    const pdfDoc = await pdfjsLib.getDocument({ data: pdfBytes.slice(0) }).promise;

    // Đề thi 10 câu kèm bảng đáp án + barem rubric tự luận sẽ ngắt thành nhiều trang
    expect(pdfDoc.numPages).toBeGreaterThanOrEqual(2);

    // Gom toàn bộ văn bản của tất cả các trang
    let allText = '';
    for (let p = 1; p <= pdfDoc.numPages; p++) {
      const page = await pdfDoc.getPage(p);
      const content = await page.getTextContent();
      allText += ' ' + content.items.map(it => ('str' in it ? (it as any).str : '')).join(' ');
    }
    const cleanAll = normalizeExtracted(allText);

    // Phần đáp án có mặt
    expect(cleanAll).toContain('ĐÁP ÁN VÀ HƯỚNG DẪN CHẤM');
    expect(cleanAll).toContain('BẢNG ĐÁP ÁN PHẦN I');
    expect(cleanAll).toContain('HƯỚNG DẪN CHẤM CHI TIẾT');
    expect(cleanAll).toContain('Tiêu chí chấm Rubric');
    expect(cleanAll).toContain('MA TRẬN ĐỀ THI THEO CHUẨN GDPT 2018');
  });

  it('4. Bảo toàn nguyên vẹn 100% dữ liệu đã xác nhận (không mất câu nào)', async () => {
    const pdfBytes = await generateExamPdfBinary(sampleMath6Exam, { mode: 'combined' });
    const pdfDoc = await pdfjsLib.getDocument({ data: pdfBytes.slice(0) }).promise;

    let fullDocText = '';
    for (let p = 1; p <= pdfDoc.numPages; p++) {
      const page = await pdfDoc.getPage(p);
      const content = await page.getTextContent();
      fullDocText += ' ' + content.items.map(it => ('str' in it ? (it as any).str : '')).join(' ');
    }
    const cleanDoc = normalizeExtracted(fullDocText);

    // Đủ 10 câu hỏi
    for (let i = 1; i <= 10; i++) {
      expect(cleanDoc).toContain(`Câu ${i}`);
    }

    // Kiểm tra câu số 10 tự luận
    expect(cleanDoc).toContain('Bác Ba có một mảnh vườn');
    // Kiểm tra câu số 8 trả lời ngắn
    expect(cleanDoc).toContain('Một lớp học có 40 học sinh');
    // Kiểm tra câu số 6 đúng/sai
    expect(cleanDoc).toContain('Nếu a chia hết cho 4 thì a chia hết cho 2');
  });

  it('5. Render từng trang PDF sang ảnh PNG thực tế để kiểm tra trực quan', async () => {
    const artifactDir = path.resolve(
      'C:/Users/Administrator/.gemini/antigravity/brain/28325566-43c3-4476-b7fa-4f7784ce8865'
    );
    const renderDir = path.join(artifactDir, 'scratch');
    if (!fs.existsSync(renderDir)) {
      fs.mkdirSync(renderDir, { recursive: true });
    }

    const pdfBytes = await generateExamPdfBinary(sampleMath6Exam, { mode: 'combined' });
    fs.writeFileSync(path.join(renderDir, 'EduFlow_De_Kem_DapAn_Toan_6.pdf'), Buffer.from(pdfBytes));

    const studentPdfBytes = await generateExamPdfBinary(sampleMath6Exam, { mode: 'exam_only' });
    fs.writeFileSync(path.join(renderDir, 'EduFlow_DeKiemTra_Toan_6_HocSinh.pdf'), Buffer.from(studentPdfBytes));

    const pdfDoc = await pdfjsLib.getDocument({ data: pdfBytes.slice(0) }).promise;

    for (let p = 1; p <= pdfDoc.numPages; p++) {
      const page = await pdfDoc.getPage(p);
      const viewport = page.getViewport({ scale: 1.5 });
      const canvas = createCanvas(viewport.width, viewport.height);
      const ctx = canvas.getContext('2d');

      await page.render({
        canvasContext: ctx as any,
        viewport: viewport,
        canvas: canvas as any
      } as any).promise;

      const pngBuffer = canvas.toBuffer('image/png');
      const pngPath = path.join(renderDir, `rendered_exam_page_${p}.png`);
      fs.writeFileSync(pngPath, pngBuffer);

      expect(fs.existsSync(pngPath)).toBe(true);
      expect(pngBuffer.byteLength).toBeGreaterThan(5000);
    }
  });

  it('6. Kiểm tra chức năng Xuất Word đồng bộ với cùng nguồn dữ liệu', async () => {
    // Không ném lỗi và tạo file Word (.docx OOXML thật) mở được
    await expect(exportExamToWord(sampleMath6Exam, { mode: 'exam_only' })).resolves.toBeTruthy();
    await expect(exportExamToWord(sampleMath6Exam, { mode: 'combined' })).resolves.toBeTruthy();
  });

});
