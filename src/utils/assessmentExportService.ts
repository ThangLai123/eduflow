import type { GeneratedExam } from '../types';
import {
  ASSESSMENT_DISCLAIMER_TEXT,
  type AssessmentExportDocumentKind,
} from '../types/assessment';
import { computeActualExamMatrix, formatScoreClean } from './assessmentMatrix';
import {
  slugifyFilenameSegment,
  type ExportDocumentSection,
  type ExportSectionBlock,
  type NormalizedExportDocument,
} from './lessonMaterialExportModel';
import { normalizeMathText } from './examPdfExporter';
import { normalizeExportUnicode } from './documentExportTheme';
import { renderNormalizedDocumentToDocxBytes } from './unifiedDocxEngine';
import { renderNormalizedDocumentToPdfBytes } from './unifiedPdfEngine';

function clean(raw?: string | null): string {
  if (!raw) return '';
  return normalizeExportUnicode(normalizeMathText(String(raw))).trim();
}

export function buildAssessmentExportFilename(
  exam: GeneratedExam,
  kind: AssessmentExportDocumentKind,
  ext: 'docx' | 'pdf'
): string {
  const kindLabel =
    kind === 'student_exam'
      ? 'DeHocSinh'
      : kind === 'answer_key'
        ? 'DapAn'
        : kind === 'grading_guide'
          ? 'HuongDanCham'
          : 'MaTranDe';
  const subjectPart = slugifyFilenameSegment(exam.subject || 'MonHoc', 20);
  const gradePart = `Lop${slugifyFilenameSegment(exam.grade || '', 8)}`;
  const codePart = exam.variantCode ? `_Ma${slugifyFilenameSegment(exam.variantCode, 10)}` : '';
  return `EduFlow_DeKiemTra_${kindLabel}_${subjectPart}_${gradePart}${codePart}.${ext}`;
}

export function buildAssessmentExportModel(
  exam: GeneratedExam,
  kind: AssessmentExportDocumentKind,
  schoolName?: string
): NormalizedExportDocument {
  const actualMatrix = computeActualExamMatrix(exam.questions);
  const actualTotalScore = formatScoreClean(
    exam.questions.reduce((s, q) => s + (Number(q.points) || 0), 0)
  );

  const metadataRows: Array<{ label: string; value: string }> = [
    ...(schoolName?.trim() ? [{ label: 'Đơn vị / Trường', value: clean(schoolName) }] : []),
    { label: 'Môn học', value: clean(exam.subject) },
    { label: 'Khối / Lớp', value: clean(exam.grade) },
    { label: 'Thời gian làm bài', value: `${exam.durationMinutes} phút` },
    {
      label: 'Số câu hỏi / Thang điểm',
      value: `${exam.questions.length} câu • ${actualTotalScore} điểm`,
    },
    ...(exam.variantCode ? [{ label: 'Mã đề', value: clean(exam.variantCode) }] : []),
  ];

  if (kind === 'student_exam') {
    metadataRows.push({
      label: 'Họ và tên học sinh',
      value: '...................................................................   Lớp: ...........',
    });

    const blocks: ExportSectionBlock[] = [];
    exam.questions.forEach((q, idx) => {
      blocks.push({
        kind: 'paragraph',
        label: `Câu ${idx + 1} (${formatScoreClean(q.points)} điểm)`,
        text: clean(q.questionText),
      });

      if (q.type === 'mcq' && Array.isArray(q.options)) {
        blocks.push({
          kind: 'bullet_list',
          items: q.options.map((opt) => clean(opt)),
        });
      } else if (q.type === 'true_false') {
        if (q.subQuestions && q.subQuestions.length > 0) {
          blocks.push({
            kind: 'table',
            headers: ['Ý', 'Khẳng định / Mệnh đề', 'Đúng', 'Sai'],
            colWidthsPercent: [8, 72, 10, 10],
            rows: q.subQuestions.map((sq, sIdx) => [
              `${String.fromCharCode(97 + sIdx)})`,
              clean(sq.statement),
              '□',
              '□',
            ]),
          });
        } else {
          blocks.push({ kind: 'paragraph', text: '□ Đúng      □ Sai' });
        }
      } else if (q.type === 'short_answer') {
        blocks.push({
          kind: 'paragraph',
          text: 'Trả lời: ........................................................................',
          italic: true,
        });
      } else {
        blocks.push({
          kind: 'paragraph',
          text: 'Bài làm: .......................................................................................................',
          italic: true,
        });
      }
    });

    return {
      docType: 'period',
      superTitle: 'ĐỀ KIỂM TRA (BẢN HỌC SINH)',
      documentTitle: clean(exam.title),
      frameworkLabel: `Thời gian làm bài: ${exam.durationMinutes} phút${exam.variantCode ? ` • Mã đề: ${exam.variantCode}` : ''}`,
      draftNotice: 'Học sinh làm bài trực tiếp vào giấy thi hoặc phiếu trả lời.',
      metadataRows,
      sections: [{ heading: 'NỘI DUNG ĐỀ KIỂM TRA', blocks }],
      footerNote: '--- HẾT ---',
    };
  }

  if (kind === 'answer_key') {
    const rows = exam.questions.map((q, idx) => {
      const ans =
        q.type === 'true_false' && q.subQuestions?.length
          ? q.subQuestions
              .map((sq, sIdx) => `${String.fromCharCode(97 + sIdx)}) ${clean(sq.correctAnswer)}`)
              .join('; ')
          : clean(q.correctAnswer);
      const equivalents = Array.isArray(q.answerRubric?.acceptableAnswers)
        ? q.answerRubric.acceptableAnswers.join('; ')
        : '';
      return [
        `Câu ${idx + 1}`,
        ans || '(Xem hướng dẫn chấm)',
        equivalents || '—',
        `${formatScoreClean(q.points)} đ`,
      ];
    });

    return {
      docType: 'period',
      superTitle: 'ĐÁP ÁN BÀI KIỂM TRA',
      documentTitle: clean(exam.title),
      frameworkLabel: `${clean(exam.subject)} • ${clean(exam.grade)}`,
      draftNotice: ASSESSMENT_DISCLAIMER_TEXT,
      metadataRows,
      sections: [
        {
          heading: 'BẢNG ĐÁP ÁN CHÍNH THỨC',
          blocks: [
            {
              kind: 'table',
              headers: ['Câu', 'Đáp án đúng', 'Đáp án tương đương', 'Điểm'],
              colWidthsPercent: [14, 38, 34, 14],
              rows,
            },
          ],
        },
      ],
      footerNote: 'Xuất từ EduFlow – Bản đáp án dành cho giáo viên.',
    };
  }

  if (kind === 'grading_guide') {
    const blocks: ExportSectionBlock[] = [];
    exam.questions.forEach((q, idx) => {
      blocks.push({
        kind: 'paragraph',
        label: `Câu ${idx + 1} (${formatScoreClean(q.points)} điểm)`,
        text: clean(q.questionText),
      });
      blocks.push({
        kind: 'paragraph',
        label: 'Đáp án chuẩn',
        text:
          q.type === 'true_false' && q.subQuestions?.length
            ? q.subQuestions
                .map((sq, sIdx) => `${String.fromCharCode(97 + sIdx)}) ${clean(sq.correctAnswer)}`)
                .join('; ')
            : clean(q.correctAnswer),
      });
      if (q.solutionExplanation) {
        blocks.push({
          kind: 'paragraph',
          label: 'Hướng dẫn giải / chấm',
          text: clean(q.solutionExplanation),
        });
      }
      if (Array.isArray(q.answerRubric?.steps) && q.answerRubric.steps.length > 0) {
        blocks.push({
          kind: 'bullet_list',
          subHeading: 'Biểu điểm chi tiết (Rubric)',
          items: q.answerRubric.steps.map(
            (st: { description?: string; points?: number }) =>
              `${clean(st.description)} — ${formatScoreClean(Number(st.points) || 0)} điểm`
          ),
        });
      }
    });

    return {
      docType: 'period',
      superTitle: 'HƯỚNG DẪN CHẤM & BIỂU ĐIỂM CHI TIẾT',
      documentTitle: clean(exam.title),
      frameworkLabel: `${clean(exam.subject)} • ${clean(exam.grade)} • Tổng điểm: ${actualTotalScore}`,
      draftNotice: ASSESSMENT_DISCLAIMER_TEXT,
      metadataRows,
      sections: [{ heading: 'CHI TIẾT ĐÁP ÁN & BIỂU ĐIỂM', blocks }],
      footerNote: 'Xuất từ EduFlow – Hướng dẫn chấm dành cho giáo viên.',
    };
  }

  // kind === 'matrix'
  const matrixRows = actualMatrix.map((row) => [
    clean(row.topic),
    `${row.recognitionCount} (${formatScoreClean(row.recognitionPoints)}đ)`,
    `${row.understandingCount} (${formatScoreClean(row.understandingPoints)}đ)`,
    `${row.applicationCount} (${formatScoreClean(row.applicationPoints)}đ)`,
    `${row.advancedCount} (${formatScoreClean(row.advancedPoints)}đ)`,
    `${row.totalQuestions}`,
    `${formatScoreClean(row.totalPoints)} đ`,
  ]);

  const totalR = actualMatrix.reduce((s, r) => s + r.recognitionCount, 0);
  const totalU = actualMatrix.reduce((s, r) => s + r.understandingCount, 0);
  const totalA = actualMatrix.reduce((s, r) => s + r.applicationCount, 0);
  const totalAdv = actualMatrix.reduce((s, r) => s + r.advancedCount, 0);
  matrixRows.push([
    'TỔNG CỘNG',
    `${totalR}`,
    `${totalU}`,
    `${totalA}`,
    `${totalAdv}`,
    `${exam.questions.length}`,
    `${actualTotalScore} đ`,
  ]);

  const sections: ExportDocumentSection[] = [
    {
      heading: 'MA TRẬN ĐỀ KIỂM TRA THỰC TẾ',
      blocks: [
        {
          kind: 'table',
          headers: [
            'Chủ đề / Nội dung',
            'Nhận biết',
            'Thông hiểu',
            'Vận dụng',
            'VD Cao',
            'Tổng câu',
            'Tổng điểm',
          ],
          colWidthsPercent: [28, 13, 13, 13, 11, 10, 12],
          rows: matrixRows,
        },
      ],
    },
  ];

  return {
    docType: 'period',
    superTitle: 'MA TRẬN ĐỀ KIỂM TRA',
    documentTitle: clean(exam.title),
    frameworkLabel: `${clean(exam.subject)} • ${clean(exam.grade)} • Tổng: ${exam.questions.length} câu (${actualTotalScore} điểm)`,
    draftNotice: ASSESSMENT_DISCLAIMER_TEXT,
    metadataRows,
    sections,
    footerNote: 'Ma trận được tổng hợp trực tiếp từ danh sách câu hỏi thực tế trong đề.',
  };
}

export async function generateAssessmentDocxBuffer(
  exam: GeneratedExam,
  kind: AssessmentExportDocumentKind,
  schoolName?: string
): Promise<Uint8Array> {
  const model = buildAssessmentExportModel(exam, kind, schoolName);
  return renderNormalizedDocumentToDocxBytes(model);
}

export async function exportAssessmentToDocx(
  exam: GeneratedExam,
  kind: AssessmentExportDocumentKind,
  schoolName?: string
): Promise<{ fileName: string; byteLength: number }> {
  const bytes = await generateAssessmentDocxBuffer(exam, kind, schoolName);
  const fileName = buildAssessmentExportFilename(exam, kind, 'docx');
  const blob = new Blob([bytes.buffer as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { fileName, byteLength: bytes.byteLength };
}

/**
 * Tạo PDF nhị phân nhúng font Noto Serif tĩnh cho 4 loại tài liệu kiểm tra:
 * Đề học sinh (tuyệt đối không lộ đáp án), Đáp án, Hướng dẫn chấm, Ma trận đề.
 */
export async function generateAssessmentPdfBinary(
  exam: GeneratedExam,
  kind: AssessmentExportDocumentKind,
  schoolName?: string
): Promise<{ bytes: Uint8Array; fileName: string; pageCount: number }> {
  const fileName = buildAssessmentExportFilename(exam, kind, 'pdf');

  // Nếu là bản học sinh -> tẩy sạch tuyệt đối mọi trường đáp án/rubric trước khi dựng model
  const safeExam: GeneratedExam =
    kind === 'student_exam'
      ? {
          ...exam,
          questions: exam.questions.map((q) => ({
            ...q,
            correctAnswer: '',
            solutionExplanation: '',
            answerRubric: undefined,
            subQuestions: q.subQuestions?.map((sq) => ({
              ...sq,
              correctAnswer: '',
              explanation: undefined,
            })),
          })),
        }
      : exam;

  const model = buildAssessmentExportModel(safeExam, kind, schoolName);
  const { bytes, pageCount } = await renderNormalizedDocumentToPdfBytes(model);
  return { bytes, fileName, pageCount };
}

export async function exportAssessmentToPdf(
  exam: GeneratedExam,
  kind: AssessmentExportDocumentKind,
  schoolName?: string
): Promise<{ fileName: string; byteLength: number; pageCount: number }> {
  const { bytes, fileName, pageCount } = await generateAssessmentPdfBinary(exam, kind, schoolName);
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { fileName, byteLength: bytes.byteLength, pageCount };
}
