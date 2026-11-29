import type { GeneratedExam } from '../types';
import type {
  ExportDocumentSection,
  ExportSectionBlock,
  NormalizedExportDocument,
} from './lessonMaterialExportModel';
import { DOCUMENT_EXPORT_THEME, normalizeExportUnicode } from './documentExportTheme';
import { renderNormalizedDocumentToPdfBytes } from './unifiedPdfEngine';

export interface ExamPdfExportOptions {
  mode?: 'exam_only' | 'answers_only' | 'combined';
  schoolName?: string;
  departmentName?: string;
}

/**
 * Chuẩn hóa các biểu thức công thức Toán LaTeX, ký hiệu đặc biệt sang Unicode hiển thị chuẩn
 */
export function normalizeMathText(rawText?: string): string {
  if (!rawText) return '';

  let text = rawText;

  // 1. Phân số \frac{a}{b} hoặc \dfrac{a}{b}
  text = text.replace(/\\d?frac\{([^{}]+)\}\{([^{}]+)\}/g, '$1/$2');

  // 2. Căn bậc hai \sqrt{x} và căn bậc n \sqrt[n]{x}
  text = text.replace(/\\sqrt\[([^{}]+)\]\{([^{}]+)\}/g, '$1√($2)');
  text = text.replace(/\\sqrt\{([0-9a-zA-Z]+)\}/g, '√$1');
  text = text.replace(/\\sqrt\{([^{}]+)\}/g, '√($1)');

  // 3. Số mũ / lũy thừa
  const superMap: Record<string, string> = {
    '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴',
    '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
    '+': '⁺', '-': '⁻', '=': '⁼', '(': '⁽', ')': '⁾',
    'n': 'ⁿ', 'x': 'ˣ', 'y': 'ʸ',
  };
  text = text.replace(/\^{([^{}]+)\}/g, (_, exp) => {
    return Array.from(exp).map((c) => superMap[c as string] || c).join('');
  });
  text = text.replace(/\^([0-9nxy+-])/g, (_, c) => superMap[c] || `^${c}`);

  // 4. Chỉ số dưới (subscript)
  const subMap: Record<string, string> = {
    '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄',
    '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉',
    '+': '₊', '-': '₋', '=': '₌', '(': '₍', ')': '₎',
    'a': 'ₐ', 'e': 'ₑ', 'o': 'ₒ', 'x': 'ₓ', 'h': 'ₕ',
    'k': 'ₖ', 'l': 'ₗ', 'm': 'ₘ', 'n': 'ₙ', 'p': 'ₚ', 's': 'ₛ', 't': 'ₜ',
  };
  text = text.replace(/_\{([^{}]+)\}/g, (_, sub) => {
    return Array.from(sub).map((c) => subMap[c as string] || c).join('');
  });
  text = text.replace(/_([0-9a-z+-])/gi, (_, c) => subMap[c.toLowerCase()] || `_${c}`);

  // 5. Ký hiệu toán học thông dụng
  const symbolMap: Array<[RegExp, string]> = [
    [/\\le(q)?\b/g, '≤'],
    [/\\ge(q)?\b/g, '≥'],
    [/\\ne(q)?\b/g, '≠'],
    [/\\approx\b/g, '≈'],
    [/\\pm\b/g, '±'],
    [/\\times\b/g, '×'],
    [/\\cdot\b/g, '·'],
    [/\\div\b/g, '÷'],
    [/\\in\b/g, '∈'],
    [/\\notin\b/g, '∉'],
    [/\\subset(eq)?\b/g, '⊂'],
    [/\\cup\b/g, '∪'],
    [/\\cap\b/g, '∩'],
    [/\\emptyset\b/g, '∅'],
    [/\\infty\b/g, '∞'],
    [/\\pi\b/g, 'π'],
    [/\\alpha\b/g, 'α'],
    [/\\beta\b/g, 'β'],
    [/\\gamma\b/g, 'γ'],
    [/\\delta\b/g, 'δ'],
    [/\\Delta\b/g, 'Δ'],
    [/\\theta\b/g, 'θ'],
    [/\\degree\b/g, '°'],
    [/\^\\circ\b/g, '°'],
    [/\\forall\b/g, '∀'],
    [/\\exists\b/g, '∃'],
    [/\\to\b|\\rightarrow\b/g, '→'],
    [/\\Leftarrow\b/g, '⇐'],
    [/\\Rightarrow\b/g, '⇒'],
    [/\\Leftrightarrow\b/g, '⇔'],
    [/\\vec\{([^{}]+)\}/g, 'vectơ $1'],
  ];

  for (const [pattern, replacement] of symbolMap) {
    text = text.replace(pattern, replacement);
  }

  // 6. Xóa các macro LaTeX bao bọc như \text{...}, \mathrm{...}, \mathbf{...}
  text = text.replace(/\\(text|mathrm|mathbf|mathit)\{([^{}]+)\}/g, '$2');

  // 7. Loại bỏ ký tự phân cách công thức LaTeX ($ ... $ hoặc $$ ... $$)
  text = text.replace(/\$\$|\$/g, '');

  return normalizeExportUnicode(text).trim();
}

/**
 * Xây dựng mô hình tài liệu thống nhất cho Đề kiểm tra / Đáp án / Kết hợp
 * để xuất đồng bộ ra cả PDF (Noto Serif tĩnh) và Word (.docx OOXML thật).
 */
export function buildExamExportDocument(
  exam: GeneratedExam,
  options: ExamPdfExportOptions = {}
): NormalizedExportDocument {
  const mode = options.mode || 'exam_only';
  const schoolName = options.schoolName || 'SỞ GIÁO DỤC VÀ ĐÀO TẠO';
  const departmentName = options.departmentName || 'TRƯỜNG THCS & THPT EDUFLOW';
  const variantCode = exam.variantCode || '101';

  const mcqQuestions = exam.questions.filter((q) => q.type === 'mcq');
  const tfQuestions = exam.questions.filter((q) => q.type === 'true_false');
  const saQuestions = exam.questions.filter((q) => q.type === 'short_answer');
  const essayQuestions = exam.questions.filter((q) => q.type === 'essay');

  const metadataRows: Array<{ label: string; value: string }> = [
    { label: 'Đơn vị', value: `${normalizeMathText(schoolName)} – ${normalizeMathText(departmentName)}` },
    { label: 'Môn học / Khối lớp', value: `${normalizeMathText(exam.subject)} – Lớp ${normalizeMathText(exam.grade)}` },
    {
      label: 'Thời gian làm bài',
      value: `${exam.durationMinutes} phút (Không kể thời gian phát đề) • Mã đề thi: [${variantCode}]`,
    },
    {
      label: 'Cấu trúc đề',
      value: `${exam.questions.length} câu hỏi • Tổng điểm: ${exam.totalScore} điểm`,
    },
  ];

  if (mode !== 'answers_only') {
    metadataRows.push({
      label: 'Thông tin thí sinh',
      value: 'Họ và tên: ..................................................   Lớp: ............   SBD: ..............',
    });
  }

  const sections: ExportDocumentSection[] = [];

  // =========================================================================
  // PHẦN ĐỀ KIỂM TRA (KHI mode === 'exam_only' || mode === 'combined')
  // =========================================================================
  if (mode === 'exam_only' || mode === 'combined') {
    if (mcqQuestions.length > 0) {
      const blocks: ExportSectionBlock[] = [
        {
          kind: 'paragraph',
          text: `Thí sinh trả lời từ câu 1 đến câu ${mcqQuestions.length}. Mỗi câu hỏi thí sinh chỉ chọn một phương án.`,
          italic: true,
        },
      ];

      mcqQuestions.forEach((q, idx) => {
        blocks.push({
          kind: 'paragraph',
          label: `Câu ${idx + 1} (${q.points}đ)`,
          text: normalizeMathText(q.questionText),
        });
        if (q.options && q.options.length > 0) {
          blocks.push({
            kind: 'bullet_list',
            items: q.options.map((opt) => normalizeMathText(opt)),
          });
        }
      });

      sections.push({
        heading: `PHẦN I. Câu trắc nghiệm nhiều phương án lựa chọn (${mcqQuestions.length} câu)`,
        blocks,
      });
    }

    if (tfQuestions.length > 0) {
      const blocks: ExportSectionBlock[] = [
        {
          kind: 'paragraph',
          text: 'Thí sinh chọn Đúng hoặc Sai cho mỗi ý a), b), c), d).',
          italic: true,
        },
      ];

      tfQuestions.forEach((q, idx) => {
        const qNum = mcqQuestions.length + idx + 1;
        blocks.push({
          kind: 'paragraph',
          label: `Câu ${qNum} (${q.points}đ)`,
          text: normalizeMathText(q.questionText),
        });
        if (q.subQuestions && q.subQuestions.length > 0) {
          blocks.push({
            kind: 'table',
            headers: ['Ý', 'Khẳng định / Mệnh đề', 'Đúng', 'Sai'],
            colWidthsPercent: [8, 72, 10, 10],
            rows: q.subQuestions.map((sub) => [
              sub.id || '',
              normalizeMathText(sub.statement),
              '○',
              '○',
            ]),
          });
        }
      });

      sections.push({
        heading: `PHẦN II. Câu trắc nghiệm đúng sai (${tfQuestions.length} câu)`,
        blocks,
      });
    }

    if (saQuestions.length > 0) {
      const blocks: ExportSectionBlock[] = [
        {
          kind: 'paragraph',
          text: 'Thí sinh điền kết quả hoặc đáp số vào ô trống tương ứng.',
          italic: true,
        },
      ];

      saQuestions.forEach((q, idx) => {
        const qNum = mcqQuestions.length + tfQuestions.length + idx + 1;
        blocks.push({
          kind: 'paragraph',
          label: `Câu ${qNum} (${q.points}đ)`,
          text: normalizeMathText(q.questionText),
        });
        blocks.push({
          kind: 'paragraph',
          text: 'Đáp số: .....................................................',
          italic: true,
        });
      });

      sections.push({
        heading: `PHẦN III. Câu trắc nghiệm trả lời ngắn (${saQuestions.length} câu)`,
        blocks,
      });
    }

    if (essayQuestions.length > 0) {
      const blocks: ExportSectionBlock[] = [
        {
          kind: 'paragraph',
          text: 'Thí sinh trình bày chi tiết lời giải vào giấy làm bài.',
          italic: true,
        },
      ];

      essayQuestions.forEach((q, idx) => {
        const qNum = mcqQuestions.length + tfQuestions.length + saQuestions.length + idx + 1;
        blocks.push({
          kind: 'paragraph',
          label: `Câu ${qNum} (${q.points}đ)`,
          text: normalizeMathText(q.questionText),
        });
        blocks.push({
          kind: 'paragraph',
          label: 'Lời giải / Bài làm của thí sinh',
          text: '..............................................................................................................',
          italic: true,
        });
      });

      sections.push({
        heading: `PHẦN IV. Tự luận (${essayQuestions.length} câu)`,
        blocks,
      });
    }

    sections.push({
      heading: '-------------------- HẾT --------------------',
      blocks: [
        {
          kind: 'paragraph',
          text: '(Cán bộ coi thi không giải thích gì thêm)',
          italic: true,
        },
      ],
    });
  }

  // =========================================================================
  // PHẦN ĐÁP ÁN & HƯỚNG DẪN CHẤM (CHỈ KHI mode !== 'exam_only')
  // =========================================================================
  if (mode === 'answers_only' || mode === 'combined') {
    const answerIntroBlocks: ExportSectionBlock[] = [
      {
        kind: 'paragraph',
        label: `TỔ BỘ MÔN: ${normalizeMathText(exam.subject).toUpperCase()}`,
        text: `Môn: ${normalizeMathText(exam.subject)} – Lớp ${normalizeMathText(exam.grade)} • Mã đề: [${variantCode}] • Thang điểm chuẩn: ${exam.totalScore} điểm`,
      },
    ];

    if (mcqQuestions.length > 0) {
      answerIntroBlocks.push({
        kind: 'paragraph',
        label: '1. BẢNG ĐÁP ÁN PHẦN I (TRẮC NGHIỆM)',
        text: `${mcqQuestions.length} câu trắc nghiệm nhiều phương án lựa chọn`,
      });
      answerIntroBlocks.push({
        kind: 'table',
        headers: ['Câu', 'Đáp án đúng', 'Điểm'],
        colWidthsPercent: [25, 50, 25],
        rows: mcqQuestions.map((q, idx) => [
          `Câu ${idx + 1}`,
          normalizeMathText(q.correctAnswer),
          `${q.points}đ`,
        ]),
      });
    }

    sections.push({
      heading: 'ĐÁP ÁN VÀ HƯỚNG DẪN CHẤM CHI TIẾT',
      blocks: answerIntroBlocks,
    });

    const guideBlocks: ExportSectionBlock[] = [];
    exam.questions.forEach((q, idx) => {
      guideBlocks.push({
        kind: 'paragraph',
        label: `Câu ${idx + 1} (${q.points}đ) [${q.type}]`,
        text: normalizeMathText(q.questionText),
      });

      if (q.type === 'mcq') {
        guideBlocks.push({
          kind: 'paragraph',
          label: 'Đáp án đúng',
          text: normalizeMathText(q.correctAnswer),
        });
      } else if (q.type === 'short_answer') {
        guideBlocks.push({
          kind: 'paragraph',
          label: 'Đáp số chuẩn',
          text: normalizeMathText(q.correctAnswer),
        });
      } else if (q.type === 'true_false' && q.subQuestions?.length) {
        guideBlocks.push({
          kind: 'table',
          headers: ['Ý', 'Mệnh đề', 'Đáp án', 'Điểm'],
          colWidthsPercent: [10, 62, 16, 12],
          rows: q.subQuestions.map((sub) => [
            sub.id || '',
            normalizeMathText(sub.statement),
            normalizeMathText(sub.correctAnswer),
            `${sub.points || 0.25}đ`,
          ]),
        });
      }

      if (q.solutionExplanation) {
        guideBlocks.push({
          kind: 'paragraph',
          label: 'Lời giải chi tiết',
          text: normalizeMathText(q.solutionExplanation),
        });
      }

      const rubricCriteria = q.answerRubric?.criteria;
      if (Array.isArray(rubricCriteria) && rubricCriteria.length > 0) {
        guideBlocks.push({
          kind: 'paragraph',
          label: 'Tiêu chí chấm Rubric',
          text: 'Chi tiết biểu điểm từng bước giải:',
        });
        guideBlocks.push({
          kind: 'table',
          headers: ['Tiêu chí đánh giá / Bước giải', 'Điểm'],
          colWidthsPercent: [80, 20],
          rows: rubricCriteria.map((c: { criterion?: string; step?: string; points?: number }) => [
            normalizeMathText(c.criterion || c.step || ''),
            `${c.points ?? 0}đ`,
          ]),
        });
      }
    });

    sections.push({
      heading: '2. HƯỚNG DẪN CHẤM CHI TIẾT TỪNG CÂU',
      blocks: guideBlocks,
    });

    if (exam.matrix && exam.matrix.length > 0) {
      sections.push({
        heading: '3. MA TRẬN ĐỀ THI THEO CHUẨN GDPT 2018',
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
            rows: exam.matrix.map((m) => [
              normalizeMathText(m.topic),
              `${m.recognitionCount} (${m.recognitionPoints}đ)`,
              `${m.understandingCount} (${m.understandingPoints}đ)`,
              `${m.applicationCount} (${m.applicationPoints}đ)`,
              `${m.advancedCount} (${m.advancedPoints}đ)`,
              `${m.totalQuestions}`,
              `${m.totalPoints}đ`,
            ]),
          },
        ],
      });
    }
  }

  return {
    docType: 'period',
    superTitle:
      mode === 'answers_only'
        ? 'ĐÁP ÁN VÀ HƯỚNG DẪN CHẤM CHI TIẾT'
        : `BÀI KIỂM TRA MÔN: ${normalizeMathText(exam.subject).toUpperCase()} - LỚP ${normalizeMathText(exam.grade)}`,
    documentTitle: normalizeMathText(exam.title) || `Kiểm tra ${exam.subject} Lớp ${exam.grade}`,
    frameworkLabel: `${normalizeMathText(schoolName)} • ${normalizeMathText(departmentName)}`,
    draftNotice:
      mode === 'exam_only'
        ? `Đề kiểm tra gồm ${exam.questions.length} câu, thời gian làm bài ${exam.durationMinutes} phút.`
        : 'Tài liệu đáp án và hướng dẫn chấm dành cho giáo viên rà soát trước khi sử dụng.',
    metadataRows,
    sections,
    footerNote: `EduFlow – ${normalizeMathText(exam.subject)} Lớp ${normalizeMathText(exam.grade)} • Mã đề ${variantCode}`,
  };
}

/**
 * TẠO BINARY PDF NHÚNG FONT TĨNH NOTO SERIF (CHUẨN ISO 32000) CHO ĐỀ KIỂM TRA
 */
export async function generateExamPdfBinary(
  exam: GeneratedExam,
  options: ExamPdfExportOptions = {}
): Promise<Uint8Array> {
  const model = buildExamExportDocument(exam, options);
  const { bytes } = await renderNormalizedDocumentToPdfBytes(model);
  return bytes;
}

/**
 * XUẤT ĐỀ THI RA FILE PDF THẬT (.PDF TẢI VỀ MÁY)
 */
export async function exportExamToPdf(
  exam: GeneratedExam,
  options: ExamPdfExportOptions = {}
): Promise<void> {
  const mode = options.mode || 'exam_only';
  const pdfBytes = await generateExamPdfBinary(exam, options);

  const sanitizedTitle = exam.title
    .trim()
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, '_');

  let suffix = 'DeKiemTra';
  if (mode === 'answers_only') suffix = 'DapAn_HuongDanCham';
  else if (mode === 'combined') suffix = 'De_Kem_DapAn';

  const fileName = `EduFlow_${suffix}_${sanitizedTitle}_${exam.grade}_Ma${exam.variantCode || '101'}.pdf`;

  const blob = new Blob([pdfBytes as unknown as BlobPart], { type: 'application/pdf' });

  if (typeof document !== 'undefined' && typeof window !== 'undefined') {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  } else if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    URL.createObjectURL(blob);
  }
}

/**
 * IN ĐỀ THI TRỰC TIẾP QUA TRÌNH DUYỆT (KHÔNG CHỨA BẤT KỲ GIAO DIỆN HEADER/SIDEBAR/MODAL NÀO CỦA EDUFLOW)
 */
export function printExamPdf(
  exam: GeneratedExam,
  options: ExamPdfExportOptions = {}
): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  const T = DOCUMENT_EXPORT_THEME;
  const model = buildExamExportDocument(exam, options);

  const sanitizeHtml = (str?: string) => {
    if (!str) return '';
    return normalizeExportUnicode(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/\n/g, '<br/>');
  };

  const bodySections = model.sections
    .map((sec) => {
      const blocksHtml = sec.blocks
        .map((b) => {
          if (b.kind === 'paragraph') {
            return `<p class="${b.italic ? 'italic' : ''}">${b.label ? `<strong>${sanitizeHtml(b.label)}:</strong> ` : ''}${sanitizeHtml(b.text)}</p>`;
          }
          if (b.kind === 'bullet_list') {
            return `${b.subHeading ? `<p><strong>${sanitizeHtml(b.subHeading)}</strong></p>` : ''}<ul>${b.items.map((it) => `<li>${sanitizeHtml(it)}</li>`).join('')}</ul>`;
          }
          return `<table><thead><tr>${b.headers.map((h) => `<th>${sanitizeHtml(h)}</th>`).join('')}</tr></thead><tbody>${b.rows.map((r) => `<tr>${r.map((c) => `<td>${sanitizeHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
        })
        .join('');
      return `<section><h2>${sanitizeHtml(sec.heading)}</h2>${blocksHtml}</section>`;
    })
    .join('');

  const htmlDoc = `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8" /><title>${sanitizeHtml(model.documentTitle)}</title><style>@page{size:A4 portrait;margin:${T.page.marginsMm.top}mm ${T.page.marginsMm.right}mm ${T.page.marginsMm.bottom}mm ${T.page.marginsMm.left}mm}body{font-family:'Times New Roman','Noto Serif',serif;font-size:${T.fontSizesPt.body}pt;line-height:${T.lineHeight.body};color:#000;margin:0;padding:0}.super-title{text-align:center;font-size:${T.fontSizesPt.superTitle}pt;font-weight:bold;text-transform:uppercase;margin:0 0 4pt 0}h1{text-align:center;font-size:${T.fontSizesPt.documentTitle}pt;font-weight:bold;text-transform:uppercase;margin:0 0 6pt 0}.subtitle{text-align:center;font-style:italic;font-size:${T.fontSizesPt.notice}pt;color:#333;margin:0 0 10pt 0;padding-bottom:6pt;border-bottom:0.75pt solid #222}h2{font-size:${T.fontSizesPt.sectionHeading}pt;font-weight:bold;margin:14pt 0 6pt 0;break-after:avoid}p{margin:0 0 5pt 0}ul{margin:0 0 6pt 18pt;padding:0}li{margin:0 0 3pt 0}table{width:100%;border-collapse:collapse;margin:6pt 0 10pt 0;font-size:${T.fontSizesPt.tableBody}pt}thead{display:table-header-group}th,td{border:0.75pt solid #222;padding:5pt 6pt;vertical-align:top;text-align:left}th{background:#f2f2f2;text-align:center;font-weight:bold}tr{break-inside:avoid}.italic{font-style:italic;color:#333}</style></head><body><p class="super-title">${sanitizeHtml(model.superTitle)}</p><h1>${sanitizeHtml(model.documentTitle)}</h1><p class="subtitle">${sanitizeHtml(model.frameworkLabel)}</p><table><tbody>${model.metadataRows.map((m) => `<tr><th style="width:32%;text-align:left;background:#f7f7f7">${sanitizeHtml(m.label)}</th><td>${sanitizeHtml(m.value)}</td></tr>`).join('')}</tbody></table>${bodySections}</body></html>`;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    window.print();
    return;
  }

  doc.open();
  doc.write(htmlDoc);
  doc.close();

  iframe.onload = () => {
    setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch (err) {
        console.error('Lỗi khi kích hoạt in:', err);
      } finally {
        setTimeout(() => {
          if (document.body.contains(iframe)) {
            document.body.removeChild(iframe);
          }
        }, 1000);
      }
    }, 250);
  };
}
