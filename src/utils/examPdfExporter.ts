import type { GeneratedExam } from '../types';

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
    'n': 'ⁿ', 'x': 'ˣ', 'y': 'ʸ'
  };
  text = text.replace(/\^{([^{}]+)\}/g, (_, exp) => {
    return Array.from(exp).map(c => superMap[c as string] || c).join('');
  });
  text = text.replace(/\^([0-9nxy+-])/g, (_, c) => superMap[c] || `^${c}`);

  // 4. Chỉ số dưới (subscript)
  const subMap: Record<string, string> = {
    '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄',
    '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉',
    '+': '₊', '-': '₋', '=': '₌', '(': '₍', ')': '₎',
    'a': 'ₐ', 'e': 'ₑ', 'o': 'ₒ', 'x': 'ₓ', 'h': 'ₕ',
    'k': 'ₖ', 'l': 'ₗ', 'm': 'ₘ', 'n': 'ₙ', 'p': 'ₚ', 's': 'ₛ', 't': 'ₜ'
  };
  text = text.replace(/_\{([^{}]+)\}/g, (_, sub) => {
    return Array.from(sub).map(c => subMap[c as string] || c).join('');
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
    [/\\vec\{([^{}]+)\}/g, 'vectơ $1']
  ];

  for (const [pattern, replacement] of symbolMap) {
    text = text.replace(pattern, replacement);
  }

  // 6. Xóa các macro LaTeX bao bọc như \text{...}, \mathrm{...}, \mathbf{...}
  text = text.replace(/\\(text|mathrm|mathbf|mathit)\{([^{}]+)\}/g, '$2');

  // 7. Loại bỏ ký tự phân cách công thức LaTeX ($ ... $ hoặc $$ ... $$)
  text = text.replace(/\$\$|\$/g, '');

  return text.trim();
}

/**
 * Chia nhỏ dòng văn bản theo độ rộng tối đa để ngắt dòng hợp lý trong trang A4
 */
function wrapTextToLines(text: string, maxCharsPerLine: number): string[] {
  if (!text) return [''];
  const lines: string[] = [];
  const paragraphs = text.split('\n');

  for (const para of paragraphs) {
    if (!para.trim()) {
      lines.push('');
      continue;
    }

    const words = para.trim().split(/\s+/);
    let currentLine = '';

    for (const word of words) {
      if (!currentLine) {
        currentLine = word;
      } else if ((currentLine + ' ' + word).length <= maxCharsPerLine) {
        currentLine += ' ' + word;
      } else {
        lines.push(currentLine);
        currentLine = word;
      }
    }

    if (currentLine) {
      lines.push(currentLine);
    }
  }

  return lines;
}

interface PdfRenderLine {
  text: string;
  x: number;
  y: number;
  size: number;
  bold?: boolean;
}

interface PdfRenderGraphic {
  type: 'line' | 'rect';
  x: number;
  y: number;
  w?: number;
  h?: number;
  x2?: number;
  y2?: number;
  strokeColor?: [number, number, number];
  fillColor?: [number, number, number];
  lineWidth?: number;
}

interface PdfPageContent {
  lines: PdfRenderLine[];
  graphics: PdfRenderGraphic[];
}

/**
 * TẠO BINARY PDF CHUẨN ISO 32000 (PDF 1.4) VỚI ĐẦY ĐỦ UNICODE TIẾNG VIỆT VÀ CÔNG THỨC TOÁN
 */
export function generateExamPdfBinary(
  exam: GeneratedExam,
  options: ExamPdfExportOptions = {}
): Uint8Array {
  const mode = options.mode || 'exam_only';
  const schoolName = options.schoolName || 'SỞ GIÁO DỤC VÀ ĐÀO TẠO';
  const departmentName = options.departmentName || 'TRƯỜNG THCS & THPT EDUFLOW';

  // Khổ A4 theo PostScript points (210mm x 297mm)
  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const marginX = 56.7; // ~20mm
  const contentWidth = pageWidth - 2 * marginX; // 481.88 pt

  const pages: PdfPageContent[] = [];
  let currentLines: PdfRenderLine[] = [];
  let currentGraphics: PdfRenderGraphic[] = [];

  let currentY = pageHeight - 56.7; // 785.19 pt

  const flushPage = () => {
    pages.push({
      lines: [...currentLines],
      graphics: [...currentGraphics]
    });
    currentLines = [];
    currentGraphics = [];
    currentY = pageHeight - 56.7;
  };

  const ensureSpace = (neededHeight: number) => {
    if (currentY - neededHeight < 75) {
      flushPage();
    }
  };

  const addText = (text: string, x: number, y: number, size: number, bold = false) => {
    currentLines.push({ text, x, y, size, bold });
  };

  const addLine = (x1: number, y1: number, x2: number, y2: number, color: [number, number, number] = [0.2, 0.2, 0.2], width = 0.75) => {
    currentGraphics.push({
      type: 'line',
      x: x1,
      y: y1,
      x2,
      y2,
      strokeColor: color,
      lineWidth: width
    });
  };

  const addRect = (x: number, y: number, w: number, h: number, fillColor?: [number, number, number], strokeColor?: [number, number, number]) => {
    currentGraphics.push({
      type: 'rect',
      x,
      y,
      w,
      h,
      fillColor,
      strokeColor,
      lineWidth: 0.75
    });
  };

  // 1. Phân nhóm câu hỏi theo 4 phần
  const mcqQuestions = exam.questions.filter(q => q.type === 'mcq');
  const tfQuestions = exam.questions.filter(q => q.type === 'true_false');
  const saQuestions = exam.questions.filter(q => q.type === 'short_answer');
  const essayQuestions = exam.questions.filter(q => q.type === 'essay');

  // =========================================================================
  // XÂY DỰNG NỘI DUNG ĐỀ THI CHO HỌC SINH (NẾU mode !== 'answers_only')
  // =========================================================================
  if (mode === 'exam_only' || mode === 'combined') {
    // HEADER TRƯỜNG & ĐỀ
    addText(schoolName, marginX, currentY, 9, true);
    addText(`BÀI KIỂM TRA MÔN: ${exam.subject.toUpperCase()} - LỚP ${exam.grade}`, marginX + 220, currentY, 11, true);
    currentY -= 14;

    addText(departmentName, marginX, currentY, 9, true);
    addText(`Thời gian làm bài: ${exam.durationMinutes} phút (Không kể phát đề)`, marginX + 220, currentY, 9);
    currentY -= 14;

    addText(`(Đề kiểm tra có ${exam.questions.length} câu)`, marginX, currentY, 8);
    addText(`Mã đề thi: [${exam.variantCode || '101'}]`, marginX + 220, currentY, 9, true);
    currentY -= 16;

    // KHUNG THÔNG TIN HỌC SINH
    addRect(marginX, currentY - 26, contentWidth, 30, [0.98, 0.98, 0.99], [0.7, 0.75, 0.8]);
    addText('Họ và tên thí sinh: ............................................................................', marginX + 8, currentY - 12, 9);
    addText('Lớp: ........................', marginX + 350, currentY - 12, 9);
    addText('Số báo danh: .....................................................................................', marginX + 8, currentY - 23, 9);
    addText('Phòng thi: .................', marginX + 350, currentY - 23, 9);
    currentY -= 36;

    addLine(marginX, currentY, marginX + contentWidth, currentY, [0.4, 0.4, 0.4], 1);
    currentY -= 14;

    // PHẦN I: TRẮC NGHIỆM NHIỀU PHƯƠNG ÁN LỰA CHỌN
    if (mcqQuestions.length > 0) {
      ensureSpace(35);
      addText(`PHẦN I. Câu trắc nghiệm nhiều phương án lựa chọn (${mcqQuestions.length} câu)`, marginX, currentY, 10, true);
      currentY -= 12;
      addText(`Thí sinh trả lời từ câu 1 đến câu ${mcqQuestions.length}. Mỗi câu hỏi thí sinh chỉ chọn một phương án.`, marginX, currentY, 8.5);
      currentY -= 14;

      mcqQuestions.forEach((q, idx) => {
        const qNumberStr = `Câu ${idx + 1} (${q.points}đ): `;
        const cleanText = normalizeMathText(q.questionText);
        const wrappedLines = wrapTextToLines(`${qNumberStr}${cleanText}`, 84);

        // Chiều cao cho câu hỏi + 4 phương án
        const qHeight = wrappedLines.length * 13 + 30;
        ensureSpace(qHeight);

        wrappedLines.forEach((line) => {
          addText(line, marginX, currentY, 9.5);
          currentY -= 13;
        });

        // 4 phương án
        if (q.options && q.options.length > 0) {
          const opts = q.options.map(opt => normalizeMathText(opt));
          // Kiểm tra nếu các phương án ngắn có thể đặt 2 phương án / hàng
          const isShort = opts.every(o => o.length <= 36);

          if (isShort && opts.length >= 2) {
            for (let i = 0; i < opts.length; i += 2) {
              addText(opts[i], marginX + 20, currentY, 9);
              if (opts[i + 1]) {
                addText(opts[i + 1], marginX + 240, currentY, 9);
              }
              currentY -= 12;
            }
          } else {
            opts.forEach(opt => {
              const optLines = wrapTextToLines(opt, 78);
              optLines.forEach(l => {
                addText(l, marginX + 20, currentY, 9);
                currentY -= 12;
              });
            });
          }
        }
        currentY -= 6;
      });
    }

    // PHẦN II: ĐÚNG / SAI NHIỀU MỆNH ĐỀ
    if (tfQuestions.length > 0) {
      ensureSpace(40);
      addText(`PHẦN II. Câu trắc nghiệm đúng sai (${tfQuestions.length} câu)`, marginX, currentY, 10, true);
      currentY -= 12;
      addText('Thí sinh chọn Đúng hoặc Sai cho mỗi ý a), b), c), d).', marginX, currentY, 8.5);
      currentY -= 14;

      tfQuestions.forEach((q, idx) => {
        const qNum = mcqQuestions.length + idx + 1;
        const cleanText = normalizeMathText(q.questionText);
        const wrapped = wrapTextToLines(`Câu ${qNum} (${q.points}đ): ${cleanText}`, 84);

        const subCount = q.subQuestions?.length || 0;
        const totalBlockHeight = wrapped.length * 13 + subCount * 18 + 24;
        ensureSpace(totalBlockHeight);

        wrapped.forEach((line) => {
          addText(line, marginX, currentY, 9.5);
          currentY -= 13;
        });

        if (q.subQuestions && q.subQuestions.length > 0) {
          // Bảng mệnh đề
          const tableX = marginX + 15;
          const tableW = contentWidth - 30;
          const colW = [35, tableW - 115, 40, 40];

          // Tiêu đề bảng
          addRect(tableX, currentY - 14, tableW, 16, [0.93, 0.94, 0.96], [0.6, 0.6, 0.6]);
          addText('Ý', tableX + 12, currentY - 10, 8.5, true);
          addText('Khẳng định / Mệnh đề', tableX + 45, currentY - 10, 8.5, true);
          addText('Đúng', tableX + colW[0] + colW[1] + 8, currentY - 10, 8.5, true);
          addText('Sai', tableX + colW[0] + colW[1] + colW[2] + 12, currentY - 10, 8.5, true);
          currentY -= 16;

          q.subQuestions.forEach(sub => {
            const statement = normalizeMathText(sub.statement);
            const stmtLines = wrapTextToLines(statement, 52);
            const rowH = Math.max(16, stmtLines.length * 12 + 4);

            addRect(tableX, currentY - rowH + 2, tableW, rowH, undefined, [0.75, 0.75, 0.75]);
            addText(sub.id || '', tableX + 12, currentY - 10, 9, true);

            stmtLines.forEach((sl, sIdx) => {
              addText(sl, tableX + 45, currentY - 10 - sIdx * 11, 8.5);
            });

            // Vòng tròn lựa chọn ○ cho học sinh
            addText('○', tableX + colW[0] + colW[1] + 14, currentY - 10, 9);
            addText('○', tableX + colW[0] + colW[1] + colW[2] + 16, currentY - 10, 9);

            currentY -= rowH;
          });
        }
        currentY -= 6;
      });
    }

    // PHẦN III: TRẢ LỜI NGẮN
    if (saQuestions.length > 0) {
      ensureSpace(35);
      addText(`PHẦN III. Câu trắc nghiệm trả lời ngắn (${saQuestions.length} câu)`, marginX, currentY, 10, true);
      currentY -= 12;
      addText('Thí sinh điền kết quả hoặc đáp số vào ô trống tương ứng.', marginX, currentY, 8.5);
      currentY -= 14;

      saQuestions.forEach((q, idx) => {
        const qNum = mcqQuestions.length + tfQuestions.length + idx + 1;
        const cleanText = normalizeMathText(q.questionText);
        const wrapped = wrapTextToLines(`Câu ${qNum} (${q.points}đ): ${cleanText}`, 84);

        ensureSpace(wrapped.length * 13 + 30);

        wrapped.forEach((line) => {
          addText(line, marginX, currentY, 9.5);
          currentY -= 13;
        });

        addRect(marginX + 20, currentY - 16, 220, 18, [0.97, 0.98, 0.99], [0.7, 0.7, 0.7]);
        addText('Đáp số: .....................................................', marginX + 28, currentY - 12, 8.5);
        currentY -= 24;
      });
    }

    // PHẦN IV: TỰ LUẬN
    if (essayQuestions.length > 0) {
      ensureSpace(35);
      addText(`PHẦN IV. Tự luận (${essayQuestions.length} câu)`, marginX, currentY, 10, true);
      currentY -= 12;
      addText('Thí sinh trình bày chi tiết lời giải vào giấy làm bài.', marginX, currentY, 8.5);
      currentY -= 14;

      essayQuestions.forEach((q, idx) => {
        const qNum = mcqQuestions.length + tfQuestions.length + saQuestions.length + idx + 1;
        const cleanText = normalizeMathText(q.questionText);
        const wrapped = wrapTextToLines(`Câu ${qNum} (${q.points}đ): ${cleanText}`, 84);

        ensureSpace(wrapped.length * 13 + 45);

        wrapped.forEach((line) => {
          addText(line, marginX, currentY, 9.5);
          currentY -= 13;
        });

        // Vùng dòng kẻ chấm cho bài làm của học sinh
        addText('Lời giải / Bài làm của thí sinh:', marginX + 20, currentY, 8.5, true);
        currentY -= 12;
        addLine(marginX + 20, currentY, marginX + contentWidth - 20, currentY, [0.8, 0.8, 0.8], 0.5);
        currentY -= 12;
        addLine(marginX + 20, currentY, marginX + contentWidth - 20, currentY, [0.8, 0.8, 0.8], 0.5);
        currentY -= 16;
      });
    }

    // CUỐI ĐỀ
    ensureSpace(35);
    addText('-------------------- HẾT --------------------', marginX + 175, currentY, 10, true);
    currentY -= 12;
    addText('(Cán bộ coi thi không giải thích gì thêm)', marginX + 175, currentY, 8.5);
    currentY -= 20;
  }

  // =========================================================================
  // XÂY DỰNG NỘI DUNG ĐÁP ÁN & HƯỚNG DẪN CHẤM (NẾU mode !== 'exam_only')
  // =========================================================================
  if (mode === 'answers_only' || mode === 'combined') {
    // Nếu là mode combined thì ngắt sang trang mới cho phần đáp án
    if (mode === 'combined') {
      flushPage();
    }

    // HEADER ĐÁP ÁN
    addText(departmentName, marginX, currentY, 9, true);
    addText('ĐÁP ÁN VÀ HƯỚNG DẪN CHẤM CHI TIẾT', marginX + 220, currentY, 11, true);
    currentY -= 14;

    addText(`TỔ BỘ MÔN: ${exam.subject.toUpperCase()}`, marginX, currentY, 9, true);
    addText(`Môn: ${exam.subject} - Lớp ${exam.grade} • Mã đề: [${exam.variantCode || '101'}]`, marginX + 220, currentY, 9);
    currentY -= 14;

    addText(`Thang điểm chuẩn: ${exam.totalScore} điểm`, marginX + 220, currentY, 9, true);
    currentY -= 10;

    addLine(marginX, currentY, marginX + contentWidth, currentY, [0.1, 0.3, 0.7], 1.5);
    currentY -= 16;

    // 1. BẢNG ĐÁP ÁN TRẮC NGHIỆM (PHẦN I)
    if (mcqQuestions.length > 0) {
      ensureSpace(45);
      addText('1. BẢNG ĐÁP ÁN PHẦN I (TRẮC NGHIỆM)', marginX, currentY, 10, true);
      currentY -= 14;

      const itemsPerRow = Math.min(10, mcqQuestions.length);
      const cellW = Math.floor(contentWidth / itemsPerRow);

      for (let rowStart = 0; rowStart < mcqQuestions.length; rowStart += itemsPerRow) {
        const rowItems = mcqQuestions.slice(rowStart, rowStart + itemsPerRow);

        // Hàng số câu
        addRect(marginX, currentY - 14, rowItems.length * cellW, 16, [0.92, 0.94, 0.98], [0.5, 0.5, 0.5]);
        rowItems.forEach((_, i) => {
          const qIdx = rowStart + i + 1;
          addText(`C${qIdx}`, marginX + i * cellW + Math.floor(cellW / 2) - 6, currentY - 10, 8.5, true);
        });
        currentY -= 16;

        // Hàng đáp án đúng
        addRect(marginX, currentY - 14, rowItems.length * cellW, 16, [1, 1, 1], [0.5, 0.5, 0.5]);
        rowItems.forEach((q, i) => {
          addText(q.correctAnswer || '-', marginX + i * cellW + Math.floor(cellW / 2) - 4, currentY - 10, 9.5, true);
        });
        currentY -= 20;
      }
    }

    // 2. HƯỚNG DẪN CHẤM CHI TIẾT TỪNG CÂU
    ensureSpace(35);
    addText('2. HƯỚNG DẪN CHẤM CHI TIẾT VÀ BAREM ĐIỂM', marginX, currentY, 10, true);
    currentY -= 16;

    exam.questions.forEach((q, idx) => {
      const qNum = idx + 1;
      const cleanText = normalizeMathText(q.questionText);
      const typeLabel = q.type === 'mcq' ? 'Trắc nghiệm' : q.type === 'true_false' ? 'Đúng/Sai' : q.type === 'short_answer' ? 'Trả lời ngắn' : 'Tự luận';
      const headerStr = `Câu ${qNum} (${q.points}đ) [${typeLabel} • ${q.level}]:`;
      const wrappedQ = wrapTextToLines(`${headerStr} ${cleanText}`, 84);

      ensureSpace(wrappedQ.length * 13 + 30);

      wrappedQ.forEach(line => {
        addText(line, marginX, currentY, 9);
        currentY -= 12;
      });

      // Hiển thị đáp án đúng
      if (q.type === 'mcq') {
        addText(`Đáp án đúng: ${q.correctAnswer}`, marginX + 15, currentY, 9, true);
        currentY -= 12;
      } else if (q.type === 'short_answer') {
        addText(`Đáp số chuẩn: ${normalizeMathText(q.correctAnswer)}`, marginX + 15, currentY, 9, true);
        currentY -= 12;
      } else if (q.type === 'true_false' && q.subQuestions) {
        q.subQuestions.forEach(sub => {
          const stmt = normalizeMathText(sub.statement);
          addText(`- Ý ${sub.id}: ${sub.correctAnswer} (${sub.points || 0.25}đ) • ${stmt}`, marginX + 15, currentY, 8.5);
          currentY -= 11;
        });
      }

      // Lời giải / giải thích
      if (q.solutionExplanation) {
        const cleanSol = normalizeMathText(q.solutionExplanation);
        const solLines = wrapTextToLines(`Lời giải chi tiết: ${cleanSol}`, 80);
        ensureSpace(solLines.length * 12 + 6);
        solLines.forEach(sl => {
          addText(sl, marginX + 15, currentY, 8.5);
          currentY -= 11;
        });
      }

      // Rubric chấm điểm tự luận
      if (q.answerRubric && Array.isArray(q.answerRubric.criteria)) {
        addText('Tiêu chí chấm Rubric:', marginX + 15, currentY, 8.5, true);
        currentY -= 12;
        q.answerRubric.criteria.forEach((crit: any) => {
          const stepText = normalizeMathText(crit.criterion || crit.step || '');
          addText(`+ ${stepText}: ${crit.points}đ`, marginX + 25, currentY, 8);
          currentY -= 11;
        });
      }

      currentY -= 6;
      addLine(marginX, currentY, marginX + contentWidth, currentY, [0.85, 0.85, 0.85], 0.5);
      currentY -= 8;
    });

    // 3. MA TRẬN ĐỀ THI GDPT 2018 (NẾU CÓ)
    if (exam.matrix && exam.matrix.length > 0) {
      ensureSpace(80);
      addText('3. MA TRẬN ĐỀ THI THEO CHUẨN GDPT 2018', marginX, currentY, 10, true);
      currentY -= 14;

      const matTableW = contentWidth;
      addRect(marginX, currentY - 14, matTableW, 16, [0.93, 0.94, 0.97], [0.6, 0.6, 0.6]);
      addText('Chủ đề / Đơn vị kiến thức', marginX + 8, currentY - 10, 8, true);
      addText('Nhận biết', marginX + 180, currentY - 10, 8, true);
      addText('Thông hiểu', marginX + 240, currentY - 10, 8, true);
      addText('Vận dụng', marginX + 300, currentY - 10, 8, true);
      addText('Vận dụng cao', marginX + 360, currentY - 10, 8, true);
      addText('Tổng điểm', marginX + 430, currentY - 10, 8, true);
      currentY -= 16;

      exam.matrix.forEach(m => {
        const rowH = 15;
        addRect(marginX, currentY - rowH + 2, matTableW, rowH, undefined, [0.8, 0.8, 0.8]);
        addText(m.topic.slice(0, 32), marginX + 8, currentY - 9, 8);
        addText(`${m.recognitionPoints}đ`, marginX + 188, currentY - 9, 8);
        addText(`${m.understandingPoints}đ`, marginX + 248, currentY - 9, 8);
        addText(`${m.applicationPoints}đ`, marginX + 308, currentY - 9, 8);
        addText(`${m.advancedPoints}đ`, marginX + 372, currentY - 9, 8);
        addText(`${m.totalPoints}đ`, marginX + 435, currentY - 9, 8, true);
        currentY -= rowH;
      });
    }
  }

  // Kết thúc trang cuối cùng
  if (currentLines.length > 0 || currentGraphics.length > 0) {
    flushPage();
  }

  // Đánh số trang "Trang X / Y" vào cuối mỗi trang
  const totalPages = pages.length;
  pages.forEach((p, pIdx) => {
    p.lines.push({
      text: `Trang ${pIdx + 1} / ${totalPages}`,
      x: Math.floor(pageWidth / 2) - 25,
      y: 35,
      size: 8.5,
      bold: false
    });
  });

  // =========================================================================
  // CHUYỂN ĐỔI SANG MÃ NHỊ PHÂN PDF 1.4 HOÀN CHỈNH
  // =========================================================================
  return serializeToIsoPdf(pages, pageWidth, pageHeight);
}

/**
 * Xây dựng chuỗi byte PDF 1.4 với Type0 Font & ToUnicode CMap
 */
function serializeToIsoPdf(
  pages: PdfPageContent[],
  pageWidth: number,
  pageHeight: number
): Uint8Array {
  const encoder = new TextEncoder();

  // 1. Tập hợp mọi ký tự trong tài liệu để tạo ToUnicode CMap ánh xạ glyph
  const glyphMap = new Map<string, number>();
  let nextId = 1;

  for (const page of pages) {
    for (const line of page.lines) {
      for (const ch of Array.from(line.text)) {
        if (!glyphMap.has(ch)) {
          glyphMap.set(ch, nextId++);
        }
      }
    }
  }

  // 2. Tạo ToUnicode CMap
  let bfrange = '';
  for (const [ch, id] of glyphMap.entries()) {
    const idHex = id.toString(16).padStart(4, '0');
    const uHex = ch.charCodeAt(0).toString(16).padStart(4, '0');
    bfrange += `<${idHex}> <${idHex}> <${uHex}>\n`;
  }

  const cmap = `/CIDInit /ProcSet findresource begin
12 dict begin
begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def
/CMapName /Custom-ToUnicode def
/CMapType 2 def
1 begincodespacerange
<0000> <FFFF>
endcodespacerange
${glyphMap.size} beginbfrange
${bfrange}endbfrange
endcmap
CMapName currentdict /CMap defineresource pop
end
end`;
  const cmapBytes = encoder.encode(cmap);

  // 3. Tạo Content Stream cho từng trang
  const pageStreamBytes: Uint8Array[] = pages.map(page => {
    let stream = '';

    // Vẽ hình họa (đường kẻ, hình chữ nhật)
    for (const g of page.graphics) {
      if (g.type === 'line' && g.x2 !== undefined && g.y2 !== undefined) {
        const [r, gr, b] = g.strokeColor || [0, 0, 0];
        stream += `${r.toFixed(2)} ${gr.toFixed(2)} ${b.toFixed(2)} RG\n`;
        stream += `${g.lineWidth || 1} w\n`;
        stream += `${g.x.toFixed(2)} ${g.y.toFixed(2)} m ${g.x2.toFixed(2)} ${g.y2.toFixed(2)} l S\n`;
      } else if (g.type === 'rect' && g.w !== undefined && g.h !== undefined) {
        stream += `${g.lineWidth || 1} w\n`;
        if (g.fillColor) {
          const [fr, fg, fb] = g.fillColor;
          stream += `${fr.toFixed(2)} ${fg.toFixed(2)} ${fb.toFixed(2)} rg\n`;
          stream += `${g.x.toFixed(2)} ${g.y.toFixed(2)} ${g.w.toFixed(2)} ${g.h.toFixed(2)} re f\n`;
        }
        if (g.strokeColor) {
          const [sr, sg, sb] = g.strokeColor;
          stream += `${sr.toFixed(2)} ${sg.toFixed(2)} ${sb.toFixed(2)} RG\n`;
          stream += `${g.x.toFixed(2)} ${g.y.toFixed(2)} ${g.w.toFixed(2)} ${g.h.toFixed(2)} re S\n`;
        }
      }
    }

    // Vẽ văn bản qua lệnh BT ... ET với font /F1
    if (page.lines.length > 0) {
      stream += 'BT\n';
      let curX = 0;
      let curY = 0;

      for (const line of page.lines) {
        const dx = line.x - curX;
        const dy = line.y - curY;
        curX = line.x;
        curY = line.y;

        const hexCodes = Array.from(line.text)
          .map(ch => (glyphMap.get(ch) || 0).toString(16).padStart(4, '0'))
          .join('');

        stream += `/F1 ${line.size} Tf\n`;
        stream += `${dx.toFixed(2)} ${dy.toFixed(2)} Td\n`;
        stream += `<${hexCodes}> Tj\n`;
      }
      stream += 'ET\n';
    }

    return encoder.encode(stream);
  });

  // 4. Bố trí các Object trong file PDF
  // 1: Catalog
  // 2: Pages
  // 3: Font Type0
  // 4: CIDFontType2
  // 5: CIDSystemInfo
  // 6: ToUnicode CMap
  // 7: FontDescriptor
  // Tiếp theo: Mỗi trang là PageObj và ContentObj
  const pageCount = pages.length;
  const pageObjIds: number[] = [];
  const contentObjIds: number[] = [];
  let nextObjId = 8;

  for (let i = 0; i < pageCount; i++) {
    pageObjIds.push(nextObjId++);
    contentObjIds.push(nextObjId++);
  }

  interface RawPdfObj {
    id: number;
    bytes: Uint8Array;
  }

  const objects: RawPdfObj[] = [];

  // Obj 1: Catalog
  objects.push({
    id: 1,
    bytes: encoder.encode(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`)
  });

  // Obj 2: Pages
  const kidsStr = pageObjIds.map(id => `${id} 0 R`).join(' ');
  objects.push({
    id: 2,
    bytes: encoder.encode(`2 0 obj\n<< /Type /Pages /Kids [${kidsStr}] /Count ${pageCount} >>\nendobj\n`)
  });

  // Obj 3: Type0 Font
  objects.push({
    id: 3,
    bytes: encoder.encode(`3 0 obj\n<< /Type /Font /Subtype /Type0 /BaseFont /Arial /Encoding /Identity-H /DescendantFonts [4 0 R] /ToUnicode 6 0 R >>\nendobj\n`)
  });

  // Obj 4: CIDFont
  objects.push({
    id: 4,
    bytes: encoder.encode(`4 0 obj\n<< /Type /Font /Subtype /CIDFontType2 /BaseFont /Arial /CIDSystemInfo 5 0 R /FontDescriptor 7 0 R /W [0 [1000]] >>\nendobj\n`)
  });

  // Obj 5: CIDSystemInfo
  objects.push({
    id: 5,
    bytes: encoder.encode(`5 0 obj\n<< /Registry (Adobe) /Ordering (Identity) /Supplement 0 >>\nendobj\n`)
  });

  // Obj 6: ToUnicode CMap
  const cmapHeader = `6 0 obj\n<< /Length ${cmapBytes.length} >>\nstream\n`;
  const cmapFooter = '\nendstream\nendobj\n';
  objects.push({
    id: 6,
    bytes: concatUint8Arrays(encoder.encode(cmapHeader), cmapBytes, encoder.encode(cmapFooter))
  });

  // Obj 7: FontDescriptor
  objects.push({
    id: 7,
    bytes: encoder.encode(`7 0 obj\n<< /Type /FontDescriptor /FontName /Arial /Flags 4 /FontBBox [-500 -300 1200 1000] /ItalicAngle 0 /Ascent 905 /Descent -212 /CapHeight 716 /StemV 80 >>\nendobj\n`)
  });

  // Các trang (Page) và dòng nội dung (Content)
  for (let i = 0; i < pageCount; i++) {
    const pId = pageObjIds[i];
    const cId = contentObjIds[i];
    const sBytes = pageStreamBytes[i];

    objects.push({
      id: pId,
      bytes: encoder.encode(`${pId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth.toFixed(2)} ${pageHeight.toFixed(2)}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${cId} 0 R >>\nendobj\n`)
    });

    const cHeader = `${cId} 0 obj\n<< /Length ${sBytes.length} >>\nstream\n`;
    const cFooter = '\nendstream\nendobj\n';
    objects.push({
      id: cId,
      bytes: concatUint8Arrays(encoder.encode(cHeader), sBytes, encoder.encode(cFooter))
    });
  }

  // Header PDF 1.4
  const headerBytes = encoder.encode('%PDF-1.4\n%âãÏÓ\n');

  // Sắp xếp các object theo ID
  objects.sort((a, b) => a.id - b.id);

  // Tính bảng tham chiếu chéo (xref)
  let currentOffset = headerBytes.length;
  const offsets = new Array(objects.length + 1).fill(0);
  for (const obj of objects) {
    offsets[obj.id] = currentOffset;
    currentOffset += obj.bytes.length;
  }

  const pad10 = (n: number) => n.toString().padStart(10, '0');
  let xref = `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    xref += `${pad10(offsets[i])} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${currentOffset}\n%%EOF\n`;
  const xrefBytes = encoder.encode(xref);

  // Gộp toàn bộ bytes
  const totalLength = currentOffset + xrefBytes.length;
  const finalPdf = new Uint8Array(totalLength);
  let pos = 0;

  finalPdf.set(headerBytes, pos);
  pos += headerBytes.length;

  for (const obj of objects) {
    finalPdf.set(obj.bytes, pos);
    pos += obj.bytes.length;
  }

  finalPdf.set(xrefBytes, pos);
  return finalPdf;
}

function concatUint8Arrays(...arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((acc, a) => acc + a.length, 0);
  const res = new Uint8Array(total);
  let off = 0;
  for (const a of arrays) {
    res.set(a, off);
    off += a.length;
  }
  return res;
}

/**
 * XUẤT ĐỀ THI RA FILE PDF THẬT (.PDF TẢI VỀ MÁY)
 */
export function exportExamToPdf(
  exam: GeneratedExam,
  options: ExamPdfExportOptions = {}
): void {
  const mode = options.mode || 'exam_only';
  const pdfBytes = generateExamPdfBinary(exam, options);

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

  const mode = options.mode || 'exam_only';
  const schoolName = options.schoolName || 'SỞ GIÁO DỤC VÀ ĐÀO TẠO';
  const departmentName = options.departmentName || 'TRƯỜNG THCS & THPT EDUFLOW';

  const mcqQuestions = exam.questions.filter(q => q.type === 'mcq');
  const tfQuestions = exam.questions.filter(q => q.type === 'true_false');
  const saQuestions = exam.questions.filter(q => q.type === 'short_answer');
  const essayQuestions = exam.questions.filter(q => q.type === 'essay');

  const sanitizeHtml = (str?: string) => {
    if (!str) return '';
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
      .replace(/\n/g, '<br/>');
  };

  const htmlDoc = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>${sanitizeHtml(exam.title)}</title>
  <style>
    @page {
      size: A4;
      margin: 20mm;
    }
    @media print {
      body {
        margin: 0;
        padding: 0;
      }
      .no-print {
        display: none !important;
      }
      .page-break {
        page-break-before: always;
      }
      .avoid-break {
        page-break-inside: avoid;
      }
    }
    body {
      font-family: 'Times New Roman', Times, serif;
      font-size: 13pt;
      line-height: 1.35;
      color: #000;
      background: #fff;
    }
    .header-table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 12px;
    }
    .header-table td {
      vertical-align: top;
      text-align: center;
      padding: 3px;
    }
    .exam-title {
      font-size: 14pt;
      font-weight: bold;
      text-transform: uppercase;
      margin: 4px 0;
    }
    .student-info {
      width: 100%;
      border: 1px dashed #666;
      padding: 6px 10px;
      margin: 8px 0 12px 0;
      font-size: 12pt;
    }
    .section-title {
      font-size: 13pt;
      font-weight: bold;
      margin-top: 14px;
      margin-bottom: 6px;
      text-transform: uppercase;
    }
    .q-block {
      margin-bottom: 12px;
      page-break-inside: avoid;
    }
    .mcq-opts {
      margin-left: 20px;
      margin-top: 4px;
    }
    .opt-col {
      display: inline-block;
      width: 48%;
      margin-bottom: 3px;
    }
    table.data-table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 6px;
      margin-bottom: 8px;
    }
    table.data-table th, table.data-table td {
      border: 1px solid #333;
      padding: 5px 8px;
    }
    table.data-table th {
      background-color: #f2f2f2;
      text-align: center;
      font-weight: bold;
    }
  </style>
</head>
<body>
  ${mode !== 'answers_only' ? `
    <table class="header-table">
      <tr>
        <td style="width: 45%;">
          <strong>${sanitizeHtml(schoolName)}</strong><br/>
          <strong>${sanitizeHtml(departmentName)}</strong><br/>
          <em>(Đề kiểm tra có ${exam.questions.length} câu)</em>
        </td>
        <td style="width: 55%;">
          <div class="exam-title">KIỂM TRA ${sanitizeHtml(exam.subject.toUpperCase())} – LỚP ${sanitizeHtml(exam.grade)}</div>
          <div><strong>Thời gian làm bài:</strong> ${exam.durationMinutes} phút <em>(Không kể phát đề)</em></div>
          <div><strong>Mã đề thi:</strong> [${exam.variantCode || '101'}]</div>
        </td>
      </tr>
    </table>

    <table class="student-info">
      <tr>
        <td style="width: 60%;">Họ và tên thí sinh: ............................................................................</td>
        <td style="width: 40%;">Lớp: ........................</td>
      </tr>
      <tr>
        <td>Số báo danh: .....................................................................................</td>
        <td>Phòng thi: .................</td>
      </tr>
    </table>
    <hr style="border: 0; border-top: 1px solid #333; margin-bottom: 12px;" />

    ${mcqQuestions.length > 0 ? `
      <div class="section-title">PHẦN I. Câu trắc nghiệm nhiều phương án lựa chọn (${mcqQuestions.length} câu)</div>
      <p style="font-style: italic; font-size: 11pt; margin-top: 0;">Thí sinh trả lời từ câu 1 đến câu ${mcqQuestions.length}. Mỗi câu hỏi thí sinh chỉ chọn một phương án.</p>
      ${mcqQuestions.map((q, idx) => `
        <div class="q-block">
          <div><strong>Câu ${idx + 1} (${q.points}đ):</strong> ${sanitizeHtml(normalizeMathText(q.questionText))}</div>
          ${q.options && q.options.length > 0 ? `
            <div class="mcq-opts">
              ${q.options.map(opt => `<div class="opt-col">${sanitizeHtml(normalizeMathText(opt))}</div>`).join('')}
            </div>
          ` : ''}
        </div>
      `).join('')}
    ` : ''}

    ${tfQuestions.length > 0 ? `
      <div class="section-title">PHẦN II. Câu trắc nghiệm đúng sai (${tfQuestions.length} câu)</div>
      <p style="font-style: italic; font-size: 11pt; margin-top: 0;">Thí sinh chọn Đúng hoặc Sai cho mỗi ý a), b), c), d).</p>
      ${tfQuestions.map((q, idx) => `
        <div class="q-block">
          <div><strong>Câu ${mcqQuestions.length + idx + 1} (${q.points}đ):</strong> ${sanitizeHtml(normalizeMathText(q.questionText))}</div>
          ${q.subQuestions && q.subQuestions.length > 0 ? `
            <table class="data-table">
              <thead>
                <tr>
                  <th style="width: 10%;">Ý</th>
                  <th style="width: 70%;">Khẳng định / Mệnh đề</th>
                  <th style="width: 10%;">Đúng</th>
                  <th style="width: 10%;">Sai</th>
                </tr>
              </thead>
              <tbody>
                ${q.subQuestions.map(sub => `
                  <tr>
                    <td style="text-align: center; font-weight: bold;">${sanitizeHtml(sub.id)}</td>
                    <td>${sanitizeHtml(normalizeMathText(sub.statement))}</td>
                    <td style="text-align: center;">○</td>
                    <td style="text-align: center;">○</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          ` : ''}
        </div>
      `).join('')}
    ` : ''}

    ${saQuestions.length > 0 ? `
      <div class="section-title">PHẦN III. Câu trắc nghiệm trả lời ngắn (${saQuestions.length} câu)</div>
      <p style="font-style: italic; font-size: 11pt; margin-top: 0;">Thí sinh điền kết quả hoặc đáp số vào ô tương ứng.</p>
      ${saQuestions.map((q, idx) => `
        <div class="q-block">
          <div><strong>Câu ${mcqQuestions.length + tfQuestions.length + idx + 1} (${q.points}đ):</strong> ${sanitizeHtml(normalizeMathText(q.questionText))}</div>
          <div style="margin-top: 4px; padding: 4px 8px; border: 1px solid #999; width: 220px; font-size: 11pt;">
            Đáp số: ................................................
          </div>
        </div>
      `).join('')}
    ` : ''}

    ${essayQuestions.length > 0 ? `
      <div class="section-title">PHẦN IV. Tự luận (${essayQuestions.length} câu)</div>
      <p style="font-style: italic; font-size: 11pt; margin-top: 0;">Thí sinh trình bày chi tiết lời giải vào giấy làm bài.</p>
      ${essayQuestions.map((q, idx) => `
        <div class="q-block">
          <div><strong>Câu ${mcqQuestions.length + tfQuestions.length + saQuestions.length + idx + 1} (${q.points}đ):</strong> ${sanitizeHtml(normalizeMathText(q.questionText))}</div>
          <div style="margin-top: 6px; min-height: 60px; border-bottom: 1px dotted #999;">
            <em>(Bài làm của thí sinh)</em>
          </div>
        </div>
      `).join('')}
    ` : ''}

    <div style="text-align: center; margin-top: 24px; font-weight: bold;">
      -------------------- HẾT --------------------<br/>
      <span style="font-size: 10pt; font-weight: normal; font-style: italic;">(Cán bộ coi thi không giải thích gì thêm)</span>
    </div>
  ` : ''}

  ${mode !== 'exam_only' ? `
    ${mode === 'combined' ? '<div class="page-break"></div>' : ''}
    <table class="header-table">
      <tr>
        <td style="width: 45%;">
          <strong>${sanitizeHtml(departmentName)}</strong><br/>
          <strong>TỔ BỘ MÔN: ${sanitizeHtml(exam.subject.toUpperCase())}</strong>
        </td>
        <td style="width: 55%;">
          <div class="exam-title">ĐÁP ÁN &amp; HƯỚNG DẪN CHẤM</div>
          <div>Môn: ${sanitizeHtml(exam.subject)} - Lớp ${sanitizeHtml(exam.grade)} | Mã đề: [${exam.variantCode || '101'}]</div>
          <div><strong>Thang điểm chuẩn:</strong> ${exam.totalScore} điểm</div>
        </td>
      </tr>
    </table>
    <hr style="border: 0; border-top: 2px solid #173B83; margin-bottom: 12px;" />

    ${mcqQuestions.length > 0 ? `
      <h3 style="color: #173B83; margin-bottom: 4px;">1. BẢNG ĐÁP ÁN PHẦN I (TRẮC NGHIỆM)</h3>
      <table class="data-table" style="text-align: center;">
        <thead>
          <tr>
            ${mcqQuestions.map((_, i) => `<th>Câu ${i + 1}</th>`).join('')}
          </tr>
        </thead>
        <tbody>
          <tr>
            ${mcqQuestions.map(q => `<td style="font-weight: bold; color: #0284c7;">${sanitizeHtml(q.correctAnswer)}</td>`).join('')}
          </tr>
        </tbody>
      </table>
    ` : ''}

    <h3 style="color: #173B83; margin-top: 16px; margin-bottom: 6px;">2. HƯỚNG DẪN CHẤM CHI TIẾT TỪNG CÂU</h3>
    ${exam.questions.map((q, idx) => `
      <div style="margin-bottom: 12px; padding-bottom: 8px; border-bottom: 1px solid #ddd;" class="avoid-break">
        <div><strong>Câu ${idx + 1} (${q.points}đ) [${q.type}]:</strong> ${sanitizeHtml(normalizeMathText(q.questionText))}</div>
        ${q.type === 'mcq' ? `<div><strong>Đáp án đúng:</strong> <span style="font-weight: bold; color: #059669;">${sanitizeHtml(q.correctAnswer)}</span></div>` : ''}
        ${q.type === 'short_answer' ? `<div><strong>Đáp số chuẩn:</strong> <span style="font-weight: bold; color: #0284c7;">${sanitizeHtml(normalizeMathText(q.correctAnswer))}</span></div>` : ''}
        ${q.type === 'true_false' && q.subQuestions ? `
          <ul style="margin: 4px 0 4px 20px; padding: 0;">
            ${q.subQuestions.map(sub => `<li>Ý ${sub.id}: <strong>${sub.correctAnswer}</strong> (${sub.points || 0.25}đ) - ${sanitizeHtml(normalizeMathText(sub.statement))}</li>`).join('')}
          </ul>
        ` : ''}
        ${q.solutionExplanation ? `<div style="margin-top: 4px; font-style: italic; background: #f8fafc; padding: 4px 8px; border-left: 3px solid #10b981;"><strong>Lời giải:</strong> ${sanitizeHtml(normalizeMathText(q.solutionExplanation))}</div>` : ''}
        ${q.answerRubric && q.answerRubric.criteria ? `
          <div style="margin-top: 4px;">
            <strong>Rubric chấm:</strong>
            <table class="data-table">
              <thead><tr><th>Tiêu chí / Bước giải</th><th style="width: 20%;">Điểm</th></tr></thead>
              <tbody>
                ${q.answerRubric.criteria.map((c: any) => `<tr><td>${sanitizeHtml(normalizeMathText(c.criterion || c.step || ''))}</td><td style="text-align: center; font-weight: bold;">${c.points}đ</td></tr>`).join('')}
              </tbody>
            </table>
          </div>
        ` : ''}
      </div>
    `).join('')}
  ` : ''}
</body>
</html>
  `;

  // Tạo iframe ẩn để in tài liệu sạch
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
