import ExcelJS from 'exceljs';
import mammoth from 'mammoth';
import { readPdfDocument } from './pdfParser';
import type { 
  QuestionBankItem, 
  QuestionImportPreviewItem, 
  CognitiveLevel, 
  QuestionType 
} from '../types';

/**
 * Chuẩn hóa chuỗi văn bản để phát hiện câu hỏi trùng lặp
 */
export function normalizeQuestionText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[.,\/#!$%\^&\*;:{}=\-_`~()?"'’“”]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Tính toán độ tương đồng giữa hai chuỗi câu hỏi (Jaccard Similarity trên n-grams)
 */
export function calculateTextSimilarity(text1: string, text2: string): number {
  const norm1 = normalizeQuestionText(text1);
  const norm2 = normalizeQuestionText(text2);

  if (norm1 === norm2) return 1.0;
  if (!norm1 || !norm2) return 0.0;

  const words1 = new Set(norm1.split(' '));
  const words2 = new Set(norm2.split(' '));

  let intersectionCount = 0;
  for (const w of words1) {
    if (words2.has(w)) intersectionCount++;
  }

  const unionCount = new Set([...words1, ...words2]).size;
  return unionCount === 0 ? 0 : intersectionCount / unionCount;
}

/**
 * Nhận diện mức độ nhận thức từ chuỗi văn bản
 */
export function parseCognitiveLevel(levelStr?: string): CognitiveLevel {
  if (!levelStr) return 'recognition';
  const lower = levelStr.toLowerCase().trim();
  if (lower.includes('cao') || lower.includes('adv') || lower.includes('vdc')) {
    return 'advanced';
  }
  if (lower.includes('vận dụng') || lower.includes('van dung') || lower.includes('app')) {
    return 'application';
  }
  if (lower.includes('thông hiểu') || lower.includes('thong hieu') || lower.includes('und')) {
    return 'understanding';
  }
  return 'recognition';
}

/**
 * Nhận diện dạng câu hỏi (Trắc nghiệm hoặc Tự luận)
 */
export function parseQuestionType(typeStr?: string, optionsCount: number = 0): QuestionType {
  if (typeStr) {
    const lower = typeStr.toLowerCase().trim();
    if (lower.includes('tự luận') || lower.includes('tu luan') || lower.includes('essay')) {
      return 'essay';
    }
    if (lower.includes('trắc nghiệm') || lower.includes('trac nghiem') || lower.includes('mcq')) {
      return 'mcq';
    }
  }
  return optionsCount >= 2 ? 'mcq' : 'essay';
}

/**
 * 1. IMPORT CÂU HỎI TỪ FILE EXCEL (.XLSX)
 */
export async function parseQuestionsFromExcel(
  file: File | ArrayBuffer,
  defaultMeta: { subject?: string; grade?: string; topic?: string; lesson?: string } = {},
  existingQuestions: QuestionBankItem[] = []
): Promise<QuestionImportPreviewItem[]> {
  const workbook = new ExcelJS.Workbook();
  const buffer = file instanceof ArrayBuffer ? file : await file.arrayBuffer();
  await workbook.xlsx.load(buffer);

  const worksheet = workbook.worksheets[0];
  if (!worksheet) {
    throw new Error('File Excel không có Sheet dữ liệu hợp lệ.');
  }

  // 1. Tìm dòng tiêu đề (Header row)
  let headerRowIndex = 1;
  const colMap: Record<string, number> = {};

  for (let r = 1; r <= Math.min(10, worksheet.rowCount); r++) {
    const row = worksheet.getRow(r);
    let foundKeywords = 0;

    row.eachCell((cell, colNumber) => {
      const val = String(cell.value || '').toLowerCase().trim();
      if (val.includes('câu hỏi') || val.includes('noi dung') || val.includes('nội dung')) {
        colMap['questionText'] = colNumber;
        foundKeywords++;
      }
      if (val === 'a' || val.includes('phương án a') || val.includes('đáp án a')) {
        colMap['optA'] = colNumber;
        foundKeywords++;
      }
      if (val === 'b' || val.includes('phương án b') || val.includes('đáp án b')) {
        colMap['optB'] = colNumber;
        foundKeywords++;
      }
      if (val === 'c' || val.includes('phương án c') || val.includes('đáp án c')) {
        colMap['optC'] = colNumber;
        foundKeywords++;
      }
      if (val === 'd' || val.includes('phương án d') || val.includes('đáp án d')) {
        colMap['optD'] = colNumber;
        foundKeywords++;
      }
      if (val.includes('đáp án đúng') || val === 'đáp án' || val === 'dap an' || val === 'key') {
        colMap['correctAnswer'] = colNumber;
        foundKeywords++;
      }
      if (val.includes('mức độ') || val.includes('độ khó') || val.includes('level')) {
        colMap['level'] = colNumber;
        foundKeywords++;
      }
      if (val.includes('lời giải') || val.includes('hướng dẫn') || val.includes('giải thích')) {
        colMap['solution'] = colNumber;
      }
      if (val.includes('môn') || val.includes('subject')) colMap['subject'] = colNumber;
      if (val.includes('lớp') || val.includes('khối') || val.includes('grade')) colMap['grade'] = colNumber;
      if (val.includes('chủ đề') || val.includes('chương') || val.includes('topic')) colMap['topic'] = colNumber;
      if (val.includes('bài') || val.includes('lesson')) colMap['lesson'] = colNumber;
      if (val.includes('yêu cầu') || val.includes('yccd')) colMap['requiredOutcome'] = colNumber;
      if (val.includes('điểm') || val.includes('points')) colMap['points'] = colNumber;
      if (val.includes('nguồn') || val.includes('source')) colMap['source'] = colNumber;
      if (val.includes('dạng') || val.includes('loại')) colMap['type'] = colNumber;
    });

    if (colMap['questionText']) {
      headerRowIndex = r;
      break;
    }
  }

  if (!colMap['questionText']) {
    throw new Error(
      'Không tìm thấy cột "Nội dung câu hỏi" trong file Excel. Vui lòng kiểm tra lại định dạng tệp.'
    );
  }

  // 2. Đọc từng dòng câu hỏi
  const result: QuestionImportPreviewItem[] = [];

  for (let r = headerRowIndex + 1; r <= worksheet.rowCount; r++) {
    const row = worksheet.getRow(r);
    const qText = String(row.getCell(colMap['questionText'] || 1).value || '').trim();
    if (!qText) continue; // Bỏ qua dòng trống

    const optA = colMap['optA'] ? String(row.getCell(colMap['optA']).value || '').trim() : '';
    const optB = colMap['optB'] ? String(row.getCell(colMap['optB']).value || '').trim() : '';
    const optC = colMap['optC'] ? String(row.getCell(colMap['optC']).value || '').trim() : '';
    const optD = colMap['optD'] ? String(row.getCell(colMap['optD']).value || '').trim() : '';

    const options: string[] = [];
    if (optA) options.push(`A. ${optA.replace(/^[A-D][.:)]\s*/i, '')}`);
    if (optB) options.push(`B. ${optB.replace(/^[A-D][.:)]\s*/i, '')}`);
    if (optC) options.push(`C. ${optC.replace(/^[A-D][.:)]\s*/i, '')}`);
    if (optD) options.push(`D. ${optD.replace(/^[A-D][.:)]\s*/i, '')}`);

    const rawAns = colMap['correctAnswer'] ? String(row.getCell(colMap['correctAnswer']).value || '').trim() : '';
    const rawLevel = colMap['level'] ? String(row.getCell(colMap['level']).value || '').trim() : '';
    const rawType = colMap['type'] ? String(row.getCell(colMap['type']).value || '').trim() : '';
    const rawPoints = colMap['points'] ? Number(row.getCell(colMap['points']).value) : 1.0;

    const subject = (colMap['subject'] ? String(row.getCell(colMap['subject']).value || '').trim() : '') || defaultMeta.subject || 'Toán học';
    const grade = (colMap['grade'] ? String(row.getCell(colMap['grade']).value || '').trim() : '') || defaultMeta.grade || '6';
    const topic = (colMap['topic'] ? String(row.getCell(colMap['topic']).value || '').trim() : '') || defaultMeta.topic || 'Số nguyên';
    const lesson = (colMap['lesson'] ? String(row.getCell(colMap['lesson']).value || '').trim() : '') || defaultMeta.lesson || 'Phép cộng và phép trừ số nguyên';
    const requiredOutcome = colMap['requiredOutcome'] ? String(row.getCell(colMap['requiredOutcome']).value || '').trim() : defaultMeta.lesson;
    const source = (colMap['source'] ? String(row.getCell(colMap['source']).value || '').trim() : '') || 'Import từ Excel';
    const solution = colMap['solution'] ? String(row.getCell(colMap['solution']).value || '').trim() : '';

    const qType = parseQuestionType(rawType, options.length);
    const level = parseCognitiveLevel(rawLevel);

    // Validate
    const validationErrors: string[] = [];
    let cleanAnswer = rawAns.toUpperCase();

    if (!cleanAnswer) {
      validationErrors.push('Thiếu đáp án đúng. Hệ thống không tự đoán đáp án.');
    } else if (qType === 'mcq' && !['A', 'B', 'C', 'D'].includes(cleanAnswer)) {
      // Tìm ký tự A, B, C, D trong đáp án
      const match = cleanAnswer.match(/\b([A-D])\b/);
      if (match) {
        cleanAnswer = match[1];
      } else {
        validationErrors.push(`Đáp án "${cleanAnswer}" không hợp lệ (Phải là A, B, C hoặc D).`);
      }
    }

    if (qType === 'mcq' && options.length < 4) {
      validationErrors.push(`Thiếu phương án trắc nghiệm (mới có ${options.length}/4 phương án).`);
    }

    // Kiểm tra câu trùng lặp
    const isDuplicate = existingQuestions.some((eq) => {
      if (eq.subject === subject && eq.grade === grade) {
        return calculateTextSimilarity(eq.questionText, qText) > 0.85;
      }
      return false;
    });

    if (isDuplicate) {
      validationErrors.push('Phát hiện câu hỏi có nội dung trùng lặp với câu đã có trong ngân hàng.');
    }

    result.push({
      tempId: `imp-excel-${r}`,
      isShared: false,
      subject,
      grade,
      topic,
      lesson,
      requiredOutcome,
      questionText: qText,
      questionType: qType,
      level,
      options,
      correctAnswer: cleanAnswer,
      solutionExplanation: solution,
      points: Number.isNaN(rawPoints) || rawPoints <= 0 ? 1.0 : rawPoints,
      source,
      status: validationErrors.length === 0 ? 'approved' : 'pending',
      isVerified: false,
      isValid: validationErrors.length === 0,
      validationErrors,
      isDuplicate
    });
  }

  return result;
}

/**
 * 2. IMPORT CÂU HỎI TỪ VĂN BẢN THÔ HOẶC WORD (.DOCX) / PDF (.PDF)
 */
export async function parseQuestionsFromDocument(
  file: File,
  defaultMeta: { subject?: string; grade?: string; topic?: string; lesson?: string } = {},
  existingQuestions: QuestionBankItem[] = []
): Promise<QuestionImportPreviewItem[]> {
  let rawText = '';
  const lowerName = file.name.toLowerCase();

  if (lowerName.endsWith('.docx')) {
    const arrayBuffer = await file.arrayBuffer();
    const res = await mammoth.extractRawText({ arrayBuffer });
    rawText = res.value || '';
  } else if (lowerName.endsWith('.pdf')) {
    const pdfData = await readPdfDocument(file);
    const pagesText: string[] = [];
    for (const p of pdfData.pages) {
      pagesText.push(p.lines.map((l) => l.text).join('\n'));
    }
    rawText = pagesText.join('\n\n');
  } else {
    rawText = await file.text();
  }

  if (!rawText.trim()) {
    throw new Error('Tài liệu rỗng hoặc không thể trích xuất văn bản.');
  }

  return parseQuestionsFromTextContent(rawText, defaultMeta, file.name, existingQuestions);
}

/**
 * Phân tích cú pháp văn bản trắc nghiệm giáo viên Việt Nam
 */
export function parseQuestionsFromTextContent(
  text: string,
  defaultMeta: { subject?: string; grade?: string; topic?: string; lesson?: string } = {},
  sourceFileName: string = 'Tài liệu tải lên',
  existingQuestions: QuestionBankItem[] = []
): QuestionImportPreviewItem[] {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const items: QuestionImportPreviewItem[] = [];

  // 1. Tách các khối câu hỏi dựa trên pattern "Câu 1:", "Câu 1.", "Bài 1:"
  const questionBlocks: string[][] = [];
  let currentBlock: string[] = [];

  const qStartRegex = /^(?:Câu|Bài|CÂU|BÀI)\s*(\d+)[\s.:]/i;

  for (const line of lines) {
    if (qStartRegex.test(line)) {
      if (currentBlock.length > 0) {
        questionBlocks.push(currentBlock);
      }
      currentBlock = [line];
    } else {
      if (currentBlock.length > 0) {
        currentBlock.push(line);
      }
    }
  }

  if (currentBlock.length > 0) {
    questionBlocks.push(currentBlock);
  }

  // 2. Bóc tách từng khối câu hỏi
  questionBlocks.forEach((block, idx) => {
    let qText = '';
    const options: string[] = [];
    let detectedAnswer = '';
    let solution = '';
    let rawLevel = 'recognition';

    // Đọc từng dòng trong khối câu hỏi
    let inSolution = false;
    const bodyLines: string[] = [];

    for (const line of block) {
      if (/^(?:Lời giải|Hướng dẫn giải|Giải thích|HD|Giải)[\s.:]/i.test(line)) {
        inSolution = true;
        solution = line.replace(/^(?:Lời giải|Hướng dẫn giải|Giải thích|HD|Giải)[\s.:]*/i, '').trim();
        continue;
      }

      if (inSolution) {
        solution += '\n' + line;
        continue;
      }

      // Nhận diện đáp án ghim trực tiếp: [Đáp án: A] hoặc Chọn A
      const ansMatch = line.match(/(?:Đáp án|Chọn|ĐA)\s*[:.-]?\s*([A-D])\b/i);
      if (ansMatch) {
        detectedAnswer = ansMatch[1].toUpperCase();
        continue;
      }

      // Nhận diện mức độ nếu có ghi chú: [Mức độ: Vận dụng]
      const levelMatch = line.match(/(?:Mức độ|Độ khó)[\s.:]+(Nhận biết|Thông hiểu|Vận dụng cao|Vận dụng)/i);
      if (levelMatch) {
        rawLevel = levelMatch[1];
        continue;
      }

      // Nhận diện phương án A, B, C, D
      // Kiểm tra có đánh dấu sao (*A hoặc [A] là đáp án đúng)
      const optMatch = line.match(/^([*]?)\s*([A-D])[.:)]\s*(.+)/);
      if (optMatch) {
        const isStar = optMatch[1] === '*';
        const optLetter = optMatch[2].toUpperCase();
        const optContent = optMatch[3].trim();
        if (isStar && !detectedAnswer) {
          detectedAnswer = optLetter;
        }
        options.push(`${optLetter}. ${optContent}`);
      } else {
        // Có thể có nhiều phương án trên 1 dòng: A. 15    B. -15    C. 0    D. 1/15
        const inlineOpts = line.match(/([A-D])[.:)]\s*([^A-D]+)/g);
        if (inlineOpts && inlineOpts.length >= 2) {
          for (const io of inlineOpts) {
            const m = io.match(/([A-D])[.:)]\s*(.+)/);
            if (m) {
              options.push(`${m[1].toUpperCase()}. ${m[2].trim()}`);
            }
          }
        } else {
          bodyLines.push(line);
        }
      }
    }

    // Câu hỏi là phần lời dẫn ban đầu (loại bỏ "Câu 1:")
    const rawHead = bodyLines.join('\n');
    qText = rawHead.replace(/^(?:Câu|Bài|CÂU|BÀI)\s*\d+[\s.:]*/i, '').trim();

    if (!qText && options.length > 0) {
      qText = `Câu hỏi trắc nghiệm số ${idx + 1}`;
    }

    const qType: QuestionType = options.length >= 2 ? 'mcq' : 'essay';
    const level: CognitiveLevel = parseCognitiveLevel(rawLevel);

    // Validation
    const validationErrors: string[] = [];
    if (!qText) {
      validationErrors.push('Nội dung câu hỏi không được để trống.');
    }

    if (!detectedAnswer) {
      validationErrors.push('Thiếu đáp án đúng. Hệ thống không tự đoán đáp án khi tài liệu không có đáp án.');
    }

    if (qType === 'mcq' && options.length < 4) {
      validationErrors.push(`Câu hỏi trắc nghiệm chưa đủ 4 phương án (mới tìm thấy ${options.length} phương án).`);
    }

    // Trùng lặp
    const isDuplicate = existingQuestions.some((eq) => {
      return calculateTextSimilarity(eq.questionText, qText) > 0.85;
    });

    if (isDuplicate) {
      validationErrors.push('Phát hiện câu hỏi có nội dung trùng lặp với câu đã có trong ngân hàng.');
    }

    items.push({
      tempId: `imp-doc-${idx + 1}`,
      isShared: false,
      subject: defaultMeta.subject || 'Toán học',
      grade: defaultMeta.grade || '6',
      topic: defaultMeta.topic || 'Số nguyên',
      lesson: defaultMeta.lesson || 'Phép cộng và phép trừ số nguyên',
      requiredOutcome: defaultMeta.lesson || '',
      questionText: qText,
      questionType: qType,
      level,
      options,
      correctAnswer: detectedAnswer,
      solutionExplanation: solution,
      points: 1.0,
      source: sourceFileName,
      status: validationErrors.length === 0 ? 'approved' : 'pending',
      isVerified: false,
      isValid: validationErrors.length === 0,
      validationErrors,
      isDuplicate
    });
  });

  return items;
}
