import { describe, it, expect } from 'vitest';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import { DOCUMENT_EXPORT_THEME, normalizeExportUnicode } from '../documentExportTheme';
import { renderNormalizedDocumentToPdfBytes } from '../unifiedPdfEngine';
import { generateAssessmentDocxBuffer, generateAssessmentPdfBinary } from '../assessmentExportService';
import { generateExamPdfBinary } from '../examPdfExporter';
import { generateExamDocxBuffer } from '../examDocxExporter';
import { generateLessonMaterialDocxBuffer } from '../lessonPlanDocxExporter';
import { generateLessonMaterialPdfBinary } from '../lessonPlanPdfExporter';
import type { NormalizedExportDocument } from '../lessonMaterialExportModel';
import type { TeacherLessonPlanMaterial } from '../../types/lessonPlan';
import type { GeneratedExam } from '../../types';

const VIETNAMESE_PANGRAM_AND_MATH =
  'Ắ Ằ Ẳ Ẵ Ặ Ă Â Ấ Ầ Ẩ Ẫ Ậ Đ Ê Ế Ề Ể Ễ Ệ Ô Ố Ồ Ổ Ỗ Ộ Ơ Ớ Ờ Ở Ỡ Ợ Ư Ứ Ừ Ử Ữ Ự ' +
  'ă â đ ê ô ơ ư á à ả ã ạ é è ẻ ẽ ẹ í ì ỉ ĩ ị ó ò ỏ õ ọ ú ù ủ ũ ụ ý ỳ ỷ ỹ ỵ ' +
  '| Toán học: 37°C, a + b - c × d ÷ e, x ≥ 0, y ≤ 10, a ≠ b, √49 = 7, π ≈ 3,14, x² + y³ ∈ ℝ ⇒ ⇔ ○ □';

async function extractPdfFullText(bytes: Uint8Array): Promise<{ numPages: number; text: string }> {
  const doc = await pdfjsLib.getDocument({ data: bytes.slice(0) }).promise;
  let text = '';
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    text += tc.items.map((it) => ('str' in it ? it.str : '')).join(' ') + '\n';
  }
  return { numPages: doc.numPages, text };
}

function makeLongPeriodMaterial(activityCount: number): TeacherLessonPlanMaterial {
  return {
    id: '99999999-9999-4999-8999-999999999999',
    ownerUserId: '11111111-1111-4111-8111-111111111111',
    materialType: 'lesson_plan_period',
    title: 'Cộng hai số nguyên và luyện tập mở rộng',
    status: 'draft',
    createdAt: '2026-11-26T00:00:00Z',
    updatedAt: '2026-11-26T00:00:00Z',
    metadata: {
      education_level: 'lower_secondary',
      grade: '6',
      subject: 'Toán học',
      textbook: 'Kết nối tri thức với cuộc sống',
      period_count: 2,
      period_duration_minutes: 45,
      detail_level: 'detailed',
      teaching_method: 'blended',
      curriculum_framework: 'cv_5512_secondary',
      source_mode: 'ai_assisted',
      schema_version: 1,
    },
    content: {
      schemaVersion: 1,
      curriculumFramework: 'cv_5512_secondary',
      curriculumNotice: 'Bản dự thảo hỗ trợ giáo viên rà soát trước khi dạy.',
      missingSourceInfo: [],
      generalInfo: {
        lessonTitle: 'Cộng hai số nguyên và luyện tập mở rộng',
        subject: 'Toán học',
        educationLevel: 'lower_secondary',
        grade: '6',
        textbookSeries: 'Kết nối tri thức với cuộc sống',
        periodCount: 2,
        periodDurationMinutes: 45,
        teachingDate: '26/11/2026',
      },
      objectives: {
        knowledge: [VIETNAMESE_PANGRAM_AND_MATH],
        requiredOutcomes: ['Thực hiện được phép cộng hai số nguyên cùng dấu và khác dấu.'],
        generalCompetencies: ['Giao tiếp và hợp tác nhóm hiệu quả.'],
        specificCompetencies: ['Tư duy và lập luận toán học trên trục số nguyên.'],
        qualities: ['Chăm chỉ, trung thực trong học tập.'],
      },
      equipmentAndMaterials: {
        teacherEquipment: ['Thước thẳng có vạch chia trục số', 'Phiếu học tập in sẵn'],
        referenceMaterials: ['SGK Toán 6 – Kết nối tri thức'],
        studentMaterials: ['Vở ghi, bút viết, thước kẻ'],
        practicalTools: ['Thẻ số nguyên âm và dương'],
        note: 'Thiết bị mang tính gợi ý theo điều kiện thực tế của nhà trường.',
      },
      activities: Array.from({ length: activityCount }, (_, i) => ({
        id: `act-${i + 1}`,
        stageKey: i === 0 ? 'warm_up' : i % 3 === 1 ? 'knowledge_formation' : i % 3 === 2 ? 'practice' : 'application',
        title: `Hoạt động ${i + 1}: Thực hành phép cộng số nguyên mức ${i + 1}`,
        durationMinutes: 10,
        objective: `Học sinh nắm vững quy tắc cộng hai số nguyên trong tình huống nhiệt độ giảm xuống -5°C rồi tăng thêm 8°C (mức ${i + 1}).`,
        content: `Bài toán thực tế số ${i + 1}: So sánh kết quả (-12) + 7 ≠ 5, kiểm tra điều kiện x ≥ -10 và y ≤ 15, tính biểu thức có √16 + π ≈ 7,14.`,
        teacherActivities: `Giáo viên tổ chức thảo luận nhóm đôi, hướng dẫn học sinh biểu diễn trên trục số và phân tích từng bước giải chi tiết cho hoạt động ${i + 1}. Đặt câu hỏi gợi mở giúp học sinh tự rút ra nhận xét về dấu của tổng hai số nguyên.`,
        studentActivities: `Học sinh đọc kỹ đề bài, trao đổi trong nhóm, trình bày kết quả lên bảng phụ và nhận xét bài làm của nhóm bạn cho hoạt động ${i + 1}.`,
        guidingQuestions: [
          `Khi cộng hai số nguyên âm, dấu của tổng như thế nào? (Câu ${i + 1})`,
          'Hãy nêu một ví dụ thực tế về nhiệt độ dưới 0°C hoặc độ sâu dưới mực nước biển.',
        ],
        expectedProduct: `Học sinh hoàn thành phiếu bài tập số ${i + 1} với kết quả đúng và giải thích rõ ràng.`,
        assessmentMethod: 'Quan sát hoạt động nhóm và chấm chữa trực tiếp trên lớp.',
      })),
      assessment: {
        checkQuestions: [
          {
            id: 'chk-1',
            question: 'Tính (-15) + 9 và cho biết kết quả thỏa mãn x ≤ 0 hay x ≥ 0?',
            suggestedAnswer: '(-15) + 9 = -6, thỏa mãn x ≤ 0.',
          },
        ],
        criteria: ['Thực hiện đúng quy tắc dấu', 'Trình bày mạch lạc, chính xác'],
        expectedTeacherFeedback: 'Giáo viên chốt lại quy tắc và nhắc tránh nhầm dấu.',
      },
      postLessonReflection: '',
    },
  };
}

describe('EDUFLOW V2 – UNIFIED WORD/PDF EXPORT ENGINE (NOTO SERIF + TIMES NEW ROMAN)', () => {
  it('1. Theme chuẩn A4 (lề trái 30mm, phải/trên/dưới 20mm, chữ 13pt, tiêu đề 16pt, mục 14pt, giãn dòng 1.15-1.3)', () => {
    expect(DOCUMENT_EXPORT_THEME.page.widthMm).toBe(210);
    expect(DOCUMENT_EXPORT_THEME.page.heightMm).toBe(297);
    expect(DOCUMENT_EXPORT_THEME.page.marginsMm).toEqual({
      top: 20,
      bottom: 20,
      left: 30,
      right: 20,
    });
    expect(DOCUMENT_EXPORT_THEME.fontSizesPt.body).toBe(13);
    expect(DOCUMENT_EXPORT_THEME.fontSizesPt.sectionHeading).toBe(14);
    expect(DOCUMENT_EXPORT_THEME.fontSizesPt.documentTitle).toBe(16);
    expect(DOCUMENT_EXPORT_THEME.fontSizesPt.superTitle).toBe(16);
    expect(DOCUMENT_EXPORT_THEME.lineHeight.body).toBeGreaterThanOrEqual(1.15);
    expect(DOCUMENT_EXPORT_THEME.lineHeight.body).toBeLessThanOrEqual(1.3);
    expect(normalizeExportUnicode('a\u0301')).toBe('á');
  });

  it('2. PDF nhúng trực tiếp font TrueType Noto Serif (/FontFile2 + /CIDToGIDMap) + Noto Sans Math fallback, KHÔNG dùng /Arial chưa nhúng', async () => {
    const doc: NormalizedExportDocument = {
      docType: 'period',
      superTitle: 'KẾ HOẠCH BÀI DẠY',
      documentTitle: 'Cộng hai số nguyên',
      frameworkLabel: 'Khung tham khảo THCS',
      draftNotice: 'Tài liệu kiểm thử tiếng Việt và toán học.',
      metadataRows: [
        { label: 'Môn học', value: 'Toán học – Lớp 6' },
        { label: 'Ký hiệu', value: '37°C • ≥ • ≤ • ≠ • √ • π' },
      ],
      sections: [
        {
          heading: 'I. KIỂM TRA DẤU TIẾNG VIỆT & TOÁN HỌC',
          blocks: [{ kind: 'paragraph', label: 'Đầy đủ dấu', text: VIETNAMESE_PANGRAM_AND_MATH }],
        },
      ],
      footerNote: 'EduFlow – Kiểm thử font nhúng.',
    };

    const pdfRes = await renderNormalizedDocumentToPdfBytes(doc);
    expect(pdfRes.pageCount).toBeGreaterThanOrEqual(1);
    const rawLatin1 = Buffer.from(pdfRes.bytes).toString('latin1');

    // PHẢI nhúng font TrueType thật và CIDToGIDMap thật
    expect(rawLatin1).toContain('/FontFile2');
    expect(rawLatin1).toContain('/CIDToGIDMap');
    expect(rawLatin1).toContain('NotoSerif');
    expect(rawLatin1).toContain('NotoSansMath');
    // Tuyệt đối không dùng font /Arial giả chưa nhúng
    expect(rawLatin1).not.toContain('/BaseFont /Arial');

    const extracted = await extractPdfFullText(pdfRes.bytes);
    expect(extracted.text).toContain('KẾ HOẠCH BÀI DẠY');
    expect(extracted.text).toContain('CỘNG HAI SỐ NGUYÊN');
    expect(extracted.text).toContain('37°C');
    expect(extracted.text).toContain('≥');
    expect(extracted.text).toContain('≤');
    expect(extracted.text).toContain('≠');
    expect(extracted.text).toContain('√');
    expect(extracted.text.replace(/\s+/g, '')).toContain('√49=7');
    expect(extracted.text).toContain('π');
  });

  it('3. Xuất tài liệu nhiều trang (giáo án dài 10 hoạt động) phân trang tự nhiên, lặp tiêu đề bảng, không trang trắng, đồng bộ PDF & DOCX', async () => {
    const longMat = makeLongPeriodMaterial(10);

    const pdfRes = await generateLessonMaterialPdfBinary(longMat, {
      schoolName: 'Trường THCS Nguyễn Du',
      teacherName: 'Hoàng Minh Thắng',
    });
    expect(pdfRes.pageCount).toBeGreaterThanOrEqual(4);

    const extractedPdf = await extractPdfFullText(pdfRes.bytes);
    expect(extractedPdf.numPages).toBe(pdfRes.pageCount);
    expect(extractedPdf.text).toContain('Trường THCS Nguyễn Du');
    expect(extractedPdf.text).toContain('Hoàng Minh Thắng');
    expect(extractedPdf.text).toContain('Hoạt động 1: Thực hành phép cộng số nguyên mức 1');
    expect(extractedPdf.text).toContain('Hoạt động 10: Thực hành phép cộng số nguyên mức 10');
    expect(extractedPdf.text).toContain(`Trang ${pdfRes.pageCount} / ${pdfRes.pageCount}`);
    // Không lộ UUID vào nội dung xuất
    expect(extractedPdf.text).not.toContain('99999999-9999');

    const docxBytes = await generateLessonMaterialDocxBuffer(longMat, {
      schoolName: 'Trường THCS Nguyễn Du',
      teacherName: 'Hoàng Minh Thắng',
    });
    expect(docxBytes[0]).toBe(0x50);
    expect(docxBytes[1]).toBe(0x4b);

    const zip = await JSZip.loadAsync(docxBytes);
    const docXml = await zip.file('word/document.xml')!.async('string');
    // Kiểm tra lề trái 30mm (~1701 twips) & phải/trên/dưới 20mm (~1134 twips) & Times New Roman
    expect(docXml).toContain('w:left="1701"');
    expect(docXml).toContain('w:right="1134"');
    expect(docXml).toContain('Times New Roman');
    expect(docXml).toContain('<w:tblHeader');

    const docxText = (await mammoth.extractRawText({ buffer: Buffer.from(docxBytes) })).value;
    expect(docxText).toContain('KẾ HOẠCH BÀI DẠY');
    expect(docxText).toContain('Hoạt động 10: Thực hành phép cộng số nguyên mức 10');
    expect(docxText).not.toContain('99999999-9999');
  });

  it('4. Xuất đủ 4 loại tài liệu Kiểm tra (Đề học sinh, Đáp án, Hướng dẫn chấm, Ma trận) ra cả PDF nhúng font và DOCX OOXML thật, tuyệt đối không lộ đáp án vào đề học sinh', async () => {
    const exam: GeneratedExam = {
      id: 'exam-unified-1',
      title: 'Kiểm tra giữa học kỳ I – Toán 6',
      subject: 'Toán học',
      grade: '6',
      durationMinutes: 45,
      questionFormat: 'hybrid',
      totalQuestions: 2,
      totalScore: 10,
      variantCode: '202',
      status: 'approved',
      createdAt: '2026-11-26T00:00:00Z',
      updatedAt: '2026-11-26T00:00:00Z',
      matrix: [],
      questions: [
        {
          id: 'q1',
          questionNumber: 1,
          type: 'mcq',
          level: 'recognition',
          questionText: 'Kết quả của (-7) + 12 bằng bao nhiêu?',
          options: ['A. 5', 'B. -5', 'C. 19', 'D. -19'],
          correctAnswer: 'A',
          solutionExplanation: 'BI-MAT-LOI-GIAI-Q1: 12 - 7 = 5.',
          points: 4,
          lessonPlanReference: 'Số nguyên',
        },
        {
          id: 'q2',
          questionNumber: 2,
          type: 'essay',
          level: 'application',
          questionText: 'Nhiệt độ buổi sáng là -3°C, buổi trưa tăng 9°C. Hỏi nhiệt độ buổi trưa là bao nhiêu độ C?',
          correctAnswer: '6°C',
          solutionExplanation: 'BI-MAT-LOI-GIAI-Q2: (-3) + 9 = 6°C.',
          answerRubric: {
            steps: [{ description: 'BI-MAT-RUBRIC-BUOC-1: Viết đúng phép cộng (-3) + 9', points: 6 }],
          },
          points: 6,
          lessonPlanReference: 'Số nguyên',
        },
      ],
    };

    const kinds = ['student_exam', 'answer_key', 'grading_guide', 'matrix'] as const;
    for (const kind of kinds) {
      const pdf = await generateAssessmentPdfBinary(exam, kind, 'THCS Chu Văn An');
      const raw = Buffer.from(pdf.bytes).toString('latin1');
      expect(raw).toContain('/FontFile2');
      expect(raw).toContain('NotoSerif');
      const pdfText = (await extractPdfFullText(pdf.bytes)).text;

      const docx = await generateAssessmentDocxBuffer(exam, kind, 'THCS Chu Văn An');
      expect(docx[0]).toBe(0x50);
      expect(docx[1]).toBe(0x4b);
      const docxText = (await mammoth.extractRawText({ buffer: Buffer.from(docx) })).value;

      if (kind === 'student_exam') {
        expect(pdfText).toContain('(-7) + 12');
        expect(pdfText).not.toContain('BI-MAT-');
        expect(docxText).not.toContain('BI-MAT-');
      } else if (kind === 'grading_guide') {
        expect(pdfText).toContain('BI-MAT-LOI-GIAI-Q2');
        expect(pdfText).toContain('BI-MAT-RUBRIC-BUOC-1');
        expect(docxText).toContain('BI-MAT-RUBRIC-BUOC-1');
      } else if (kind === 'matrix') {
        expect(pdfText).toContain('MA TRẬN ĐỀ KIỂM TRA');
        expect(docxText).toContain('MA TRẬN ĐỀ KIỂM TRA');
      }
    }

    // Kiểm tra thêm legacy examDocxExporter & examPdfExporter đều ra OOXML/PDF thật
    const legacyDocx = await generateExamDocxBuffer(exam, { mode: 'combined' });
    expect(legacyDocx[0]).toBe(0x50);
    expect(legacyDocx[1]).toBe(0x4b);
    const legacyPdf = await generateExamPdfBinary(exam, { mode: 'exam_only' });
    expect(Buffer.from(legacyPdf).toString('latin1')).toContain('/FontFile2');
  });
});
