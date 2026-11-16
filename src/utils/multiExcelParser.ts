import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import type {
  MultiExcelFileItem,
  SheetAnalysisConfig,
  ExcelColumnOption,
  ExcelRawRecord,
  AggregatedStats,
  ScoreDistribution,
  ClassBreakdownItem,
  SubjectBreakdownItem
} from '../types';
import { validateScore } from './gradeValidator';
import {
  detectGradeBlock,
  detectSchoolYear,
  detectSemester,
  classifyBenchmarkScore,
  classifyOfficialEvaluation,
  isRemarkEvaluation
} from './gradeClassifier';

// Giới hạn dung lượng file hợp lý: 25MB
export const MAX_EXCEL_FILE_SIZE = 25 * 1024 * 1024;

/**
 * Chuẩn hóa XML trong archive ZIP của file .xlsx
 * Khắc phục lỗi của openpyxl / các trình xuất Excel sử dụng namespace prefix (x:, ns0:, ...)
 * khiến ExcelJS không nhận diện được thẻ <workbook>, <sheets>, <worksheet>, <sheetData>, <row>, <c>, <v>, v.v.
 * dẫn đến crash: "Cannot read properties of undefined (reading 'sheets')"
 */
export async function sanitizeOpenPyXlArchive(buffer: ArrayBuffer): Promise<ArrayBuffer> {
  const zip = await JSZip.loadAsync(buffer);
  let hasModified = false;

  const entries = Object.keys(zip.files);
  for (const entryName of entries) {
    if (entryName.endsWith('.xml') || entryName.endsWith('.rels')) {
      const entry = zip.files[entryName];
      if (entry && !entry.dir) {
        let text = await entry.async('string');
        let modified = false;

        // Tìm các namespace prefix liên kết với spreadsheetml chính
        const prefixMatches = text.matchAll(/xmlns:([a-zA-Z0-9_-]+)="http:\/\/schemas\.openxmlformats\.org\/spreadsheetml\/2006\/main"/g);
        const prefixes = new Set<string>();
        for (const m of prefixMatches) {
          if (m[1]) prefixes.add(m[1]);
        }
        if (/<x:[a-zA-Z0-9_]+/i.test(text)) {
          prefixes.add('x');
        }

        for (const prefix of prefixes) {
          // 1. Chuyển xmlns:prefix="..." thành xmlns="..."
          const nsRegex = new RegExp(`xmlns:${prefix}="http:\\/\\/schemas\\.openxmlformats\\.org\\/spreadsheetml\\/2006\\/main"`, 'g');
          text = text.replace(nsRegex, 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"');

          // 2. Bỏ prefix ở các thẻ mở và đóng: <x:tag -> <tag, </x:tag> -> </tag>
          const tagRegex = new RegExp(`<(\\/?)${prefix}:([a-zA-Z0-9_]+)`, 'g');
          text = text.replace(tagRegex, '<$1$2');
          modified = true;
        }

        if (modified) {
          zip.file(entryName, text);
          hasModified = true;
        }
      }
    }
  }

  if (!hasModified) {
    return buffer;
  }

  return await zip.generateAsync({ type: 'arraybuffer' });
}

/**
 * Đọc file Excel dạng arrayBuffer và trả về ExcelJS.Workbook
 * Hỗ trợ các file tạo từ Microsoft Excel, openpyxl (Python), Google Sheets, LibreOffice, v.v.
 */
export async function readExcelWorkbook(file: File): Promise<ExcelJS.Workbook> {
  if (!file) {
    throw new Error('Không tìm thấy file để xử lý. Vui lòng chọn file.');
  }

  const fileName = file.name || '';
  const ext = fileName.split('.').pop()?.toLowerCase();
  if (ext === 'xls') {
    throw new Error('File .xls đời cũ chưa được hỗ trợ. Vui lòng mở file bằng Excel và lưu lại dưới định dạng .xlsx.');
  }

  if (ext !== 'xlsx') {
    throw new Error('Định dạng không được hỗ trợ. Vui lòng tải file định dạng .xlsx.');
  }

  if (file.size <= 0) {
    throw new Error('File Excel rỗng (dung lượng 0 byte).');
  }

  if (file.size > MAX_EXCEL_FILE_SIZE) {
    throw new Error(`Dung lượng file vượt quá giới hạn ${(MAX_EXCEL_FILE_SIZE / (1024 * 1024))}MB.`);
  }

  const rawBuffer = await file.arrayBuffer();

  // 1. Thử đọc trực tiếp bằng ExcelJS
  let workbook = new ExcelJS.Workbook();
  let loadSuccess = false;

  try {
    await workbook.xlsx.load(rawBuffer);
    if (workbook.worksheets && workbook.worksheets.length > 0) {
      loadSuccess = true;
    }
  } catch (initialErr: any) {
    console.warn(`[EduFlow] Direct ExcelJS load failed for "${fileName}", attempting archive sanitization:`, initialErr);
  }

  // 2. Nếu load trực tiếp thất bại (do openpyxl namespace prefix, v.v.), chuẩn hóa XML trong ZIP và load lại
  if (!loadSuccess) {
    try {
      const sanitizedBuffer = await sanitizeOpenPyXlArchive(rawBuffer);
      workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(sanitizedBuffer);
      if (workbook.worksheets && workbook.worksheets.length > 0) {
        loadSuccess = true;
      }
    } catch (sanitizeErr: any) {
      console.error(`[EduFlow] Sanitized ExcelJS load failed for "${fileName}":`, sanitizeErr);
      throw new Error(`Không thể đọc file Excel. Vui lòng kiểm tra định dạng file: ${sanitizeErr.message || 'File có thể bị hỏng hoặc lỗi định dạng.'}`);
    }
  }

  if (!workbook.worksheets || workbook.worksheets.length === 0) {
    throw new Error('File Excel không chứa trang tính (sheet) hợp lệ.');
  }

  return workbook;
}

/**
 * Lấy giá trị chuỗi và trạng thái công thức của một ô Excel
 */
export function extractCellValue(cell: ExcelJS.Cell): {
  text: string;
  isFormula: boolean;
  hasFormulaResult: boolean;
} {
  if (cell.value === null || cell.value === undefined) {
    return { text: '', isFormula: false, hasFormulaResult: true };
  }

  // Trường hợp ô chứa công thức Excel
  if (cell.type === ExcelJS.ValueType.Formula || (typeof cell.value === 'object' && cell.value !== null && 'formula' in cell.value)) {
    const formulaVal = cell.value as ExcelJS.CellFormulaValue;
    const result = formulaVal.result;

    if (result === undefined || result === null || result === '') {
      // Công thức Excel không có giá trị tính sẵn
      return { text: '', isFormula: true, hasFormulaResult: false };
    }

    return { text: String(result).trim(), isFormula: true, hasFormulaResult: true };
  }

  // Kiểu số
  if (cell.type === ExcelJS.ValueType.Number || typeof cell.value === 'number') {
    return { text: String(cell.value).trim(), isFormula: false, hasFormulaResult: true };
  }

  // Kiểu chuỗi hoặc RichText
  if (typeof cell.value === 'object' && cell.value !== null && 'richText' in cell.value) {
    const rt = cell.value as ExcelJS.CellRichTextValue;
    const combined = rt.richText.map((t) => t.text).join('');
    return { text: combined.trim(), isFormula: false, hasFormulaResult: true };
  }

  return { text: String(cell.text || cell.value).trim(), isFormula: false, hasFormulaResult: true };
}

/**
 * Kiểm tra xem một dòng có phải là dòng tổng cộng / thống kê / chữ ký / tiêu đề phụ không
 */
export function isSummaryOrNoiseRow(text: string): boolean {
  const normalized = text.toLowerCase().trim();
  if (!normalized) return false;

  const summaryKeywords = [
    'tổng cộng',
    'tong cong',
    'tổng số',
    'trung bình',
    'trung binh',
    'điểm tb',
    'diem tb',
    'sĩ số',
    'si so',
    'xếp loại',
    'xep loai',
    'thống kê',
    'thong ke',
    'ghi chú',
    'kết quả',
    'giáo viên',
    'hiệu trưởng',
    'ban giám hiệu',
    'tổng kết',
    'bảng điểm',
    'bảng điểm học sinh',
    'danh sách học sinh',
    'danh sách lớp'
  ];

  return summaryKeywords.some((kw) => normalized === kw || normalized.startsWith(kw + ':') || normalized.startsWith(kw + ' '));
}

/**
 * Kiểm tra xem một chuỗi có phải là tiêu đề cột họ tên học sinh không
 * (Tránh nhận nhầm 'Mã học sinh', 'Bảng điểm học sinh', v.v. thành họ tên)
 */
export function isStudentNameHeader(text: string): boolean {
  const norm = text.toLowerCase().trim();
  if (!norm) return false;
  // Bỏ qua nếu là mã học sinh, số báo danh, STT, banner hoặc tiêu đề chung
  if (/(mã|sbd|id|stt|số\s*tt|bảng|danh\s*sách|sổ|báo\s*cáo|kết\s*quả|thống\s*kê|học\s*kỳ|năm\s*học)/i.test(norm)) {
    return false;
  }
  return /^(họ\s*(và|&)?\s*tên(\s*học\s*sinh)?|tên\s*học\s*sinh|họ\s*tên|họ\s*đệm|tên)$/i.test(norm) ||
    (/(họ\s*(và|&)?\s*tên|tên\s*học\s*sinh)/i.test(norm) && !/(trường|lớp|môn|điểm|bảng|kỳ|mã)/i.test(norm));
}

/**
 * Kiểm tra xem một chuỗi có phải là tiêu đề cột điểm không
 */
export function isScoreHeader(text: string): boolean {
  const norm = text.toLowerCase().trim();
  if (!norm) return false;
  if (/(bảng\s*điểm|sổ\s*điểm|danh\s*sách|kết\s*quả\s*học\s*tập|thống\s*kê|mã\s*hs|mã\s*học\s*sinh|họ\s*tên)/i.test(norm)) {
    return false;
  }
  return /(điểm\s*(kiểm\s*tra|thi|tb|trung\s*bình|tx\d*|gk|ck|miệng|15p|15\s*phút|1\s*tiết|học\s*kỳ|môn)?|đtb|tx\d+|gk\d*|ck\d*)/i.test(norm) ||
    /^(toán|ngữ\s*văn|văn|tiếng\s*anh|tiếng\s*việt|vật\s*lý|hóa\s*học|sinh\s*học|lịch\s*sử|địa\s*lý|tin\s*học|gdcd)$/i.test(norm);
}

/**
 * Nhận diện cấu trúc của Sheet: tìm dòng tiêu đề, các cột họ tên và điểm
 */
export function inspectWorksheetStructure(
  worksheet: ExcelJS.Worksheet,
  fileName: string = ''
): {
  headerRowIndex: number;
  availableColumns: ExcelColumnOption[];
  suggestedNameCol: number | null;
  suggestedScoreCol: number | null;
  suggestedStudentIdCol: number | null;
  suggestedClassCol: number | null;
  suggestedEvaluationCol: number | null;
  detectedScoreColsCount: number;
  className: string;
  gradeBlock: string;
  subjectName: string;
  scoreType: string;
  schoolYear: string;
  semester: string;
  isLikelyAggregateReport: boolean;
} {
  let bestHeaderRow = 1;
  let maxScore = -1;
  const maxScanRows = Math.min(15, worksheet.rowCount || 15);

  const studentIdRegex = /(mã\s*hs|mã\s*học\s*sinh|mã\s*định\s*danh|sbd|mã\s*số|id)/i;
  const classColRegex = /^(lớp|tên\s*lớp|lớp\s*học)$/i;
  const evalRegex = /(xếp\s*loại|đánh\s*giá|kết\s*quả\s*học\s*tập|học\s*lực|danh\s*hiệu)/i;

  // 1. Quét tìm dòng tiêu đề tốt nhất
  for (let r = 1; r <= maxScanRows; r++) {
    const row = worksheet.getRow(r);
    let rowScore = 0;
    let hasNameCol = false;
    let hasScoreCol = false;
    let cellCount = 0;

    row.eachCell({ includeEmpty: false }, (cell) => {
      const { text } = extractCellValue(cell);
      if (text.length > 0) {
        cellCount++;
        const norm = text.toLowerCase().trim();

        // Nhận diện banner tiêu đề lớn (ví dụ: "BẢNG ĐIỂM HỌC SINH") -> phạt điểm dòng này
        if (/(bảng\s*điểm|danh\s*sách\s*học\s*sinh|báo\s*cáo\s*thống\s*kê|trường\s*thcs|sở\s*gd)/i.test(norm) && cellCount <= 2) {
          rowScore -= 30;
        }

        if (isStudentNameHeader(text)) {
          hasNameCol = true;
          rowScore += 25;
        }
        if (isScoreHeader(text)) {
          hasScoreCol = true;
          rowScore += 10;
        }
        if (/^(stt|số\s*tt|mã\s*hs|mã\s*học\s*sinh|sbd)$/i.test(norm)) {
          rowScore += 15;
        }
        if (/^(lớp|tên\s*lớp|khối)$/i.test(norm)) {
          rowScore += 10;
        }
        if (/^(môn\s*học|môn|năm\s*học|học\s*kỳ)$/i.test(norm)) {
          rowScore += 5;
        }
      }
    });

    if (hasNameCol && hasScoreCol) {
      rowScore += 30;
    }

    if (cellCount >= 2 && rowScore > maxScore) {
      maxScore = rowScore;
      bestHeaderRow = r;
    }
  }

  // 2. Lấy danh sách cột từ dòng tiêu đề tìm được
  const headerRow = worksheet.getRow(bestHeaderRow);
  const availableColumns: ExcelColumnOption[] = [];
  const candidateNameCols: number[] = [];
  const candidateScoreCols: { index: number; name: string }[] = [];
  let suggestedStudentIdCol: number | null = null;
  let suggestedClassCol: number | null = null;
  let suggestedEvaluationCol: number | null = null;

  headerRow.eachCell({ includeEmpty: false }, (cell, colNumber) => {
    const { text } = extractCellValue(cell);
    if (text) {
      availableColumns.push({ index: colNumber, name: text });

      if (isStudentNameHeader(text)) {
        candidateNameCols.push(colNumber);
      } else if (isScoreHeader(text)) {
        candidateScoreCols.push({ index: colNumber, name: text });
      }

      if (studentIdRegex.test(text) && !suggestedStudentIdCol) {
        suggestedStudentIdCol = colNumber;
      }
      if (classColRegex.test(text) && !suggestedClassCol) {
        suggestedClassCol = colNumber;
      }
      if (evalRegex.test(text) && !suggestedEvaluationCol) {
        suggestedEvaluationCol = colNumber;
      }
    }
  });

  // Tự gợi ý cột họ tên nếu có căn cứ rõ ràng
  let suggestedNameCol: number | null = candidateNameCols.length > 0 ? candidateNameCols[0] : null;

  // QUY TẮC CHỌN CỘT ĐIỂM:
  // Nếu có cột rõ ràng là "Điểm trung bình" hoặc "ĐTB" -> tự động gợi ý cột đó.
  // Nếu chỉ có đúng 1 cột điểm -> tự động gợi ý.
  // Nếu có nhiều cột điểm thành phần (TX1, TX2, Giữa kỳ, Cuối kỳ...) mà không có cột Điểm trung bình -> để null để người dùng chủ động chọn
  let suggestedScoreCol: number | null = null;
  const avgScoreCol = candidateScoreCols.find((c) =>
    /(điểm\s*(trung\s*bình|tb)|đtb|trung\s*bình\s*môn|tb\s*môn)/i.test(c.name)
  );
  if (avgScoreCol) {
    suggestedScoreCol = avgScoreCol.index;
  } else if (candidateScoreCols.length === 1) {
    suggestedScoreCol = candidateScoreCols[0].index;
  } else {
    // Không tự ý đoán giữa các cột điểm thành phần (TX1, TX2, Giữa kỳ, Cuối kỳ...)
    suggestedScoreCol = null;
  }

  // 3. Trích xuất thông tin Lớp, Môn học, Loại điểm, Năm học, Kỳ từ dữ liệu hoặc metadata
  let detectedClass = '';
  let detectedSubject = '';
  let detectedScoreType = '';
  let detectedSchoolYear = '';
  let detectedSemester = '';

  const sampleDataRow = worksheet.rowCount > bestHeaderRow ? worksheet.getRow(bestHeaderRow + 1) : null;

  // Trích xuất Lớp từ cột Lớp trong dòng mẫu
  if (suggestedClassCol && sampleDataRow) {
    const val = extractCellValue(sampleDataRow.getCell(suggestedClassCol)).text.trim();
    if (val && !isSummaryOrNoiseRow(val)) {
      detectedClass = val;
    }
  }

  // Trích xuất Môn học từ cột Môn học trong dòng mẫu
  const subjectCol = availableColumns.find((c) => /^(môn\s*học|môn)$/i.test(c.name.trim()));
  if (subjectCol && sampleDataRow) {
    const val = extractCellValue(sampleDataRow.getCell(subjectCol.index)).text.trim();
    if (val && !isSummaryOrNoiseRow(val)) {
      detectedSubject = val;
    }
  }

  // Trích xuất Năm học từ cột Năm học
  const yearCol = availableColumns.find((c) => /^(năm\s*học|niên\s*khóa)$/i.test(c.name.trim()));
  if (yearCol && sampleDataRow) {
    const val = extractCellValue(sampleDataRow.getCell(yearCol.index)).text.trim();
    if (val) {
      detectedSchoolYear = val;
    }
  }

  // Trích xuất Học kỳ từ cột Học kỳ
  const semesterCol = availableColumns.find((c) => /^(học\s*kỳ|kỳ)$/i.test(c.name.trim()));
  if (semesterCol && sampleDataRow) {
    const val = extractCellValue(sampleDataRow.getCell(semesterCol.index)).text.trim();
    if (val) {
      detectedSemester = detectSemester(val);
    }
  }

  const metaTextToScan = `${fileName} ${worksheet.name} ` +
    [1, 2, 3].map((r) => {
      let line = '';
      worksheet.getRow(r).eachCell({ includeEmpty: false }, (c) => {
        line += extractCellValue(c).text + ' ';
      });
      return line;
    }).join(' ');

  // Nếu chưa có lớp, tìm từ metadata/tên file (ví dụ: Lớp 10A1, 9A, 6A, 7B)
  if (!detectedClass) {
    const classMatch = metaTextToScan.match(/(?:lớp|lop)\s*:?\s*([0-9]{1,2}\s*[A-Za-z0-9_/-]*)/i) ||
      metaTextToScan.match(/_([0-9]{1,2}[A-Za-z0-9_-]*)_/i);
    if (classMatch) {
      detectedClass = classMatch[1].trim();
    }
  }

  // Nhận diện khối
  const detectedGradeBlock = detectGradeBlock(detectedClass || metaTextToScan);
  // Nhận diện năm học
  if (!detectedSchoolYear) {
    detectedSchoolYear = detectSchoolYear(metaTextToScan);
  }
  // Nhận diện học kỳ
  if (!detectedSemester) {
    detectedSemester = detectSemester(metaTextToScan);
  }

  // Nhận diện môn học nếu chưa có
  if (!detectedSubject) {
    const subjectMatch = metaTextToScan.match(/(?:môn|mon)\s*:?\s*([A-Za-zÀ-ỹ\s]+?)(?:[-|\n,;]|$)/i);
    if (subjectMatch) {
      detectedSubject = subjectMatch[1].trim();
    } else {
      const commonSubjects = ['Toán', 'Ngữ văn', 'Văn', 'Tiếng Anh', 'Anh', 'Vật lý', 'Hóa học', 'Sinh học', 'Lịch sử', 'Địa lý', 'Tin học', 'GDCD'];
      for (const sub of commonSubjects) {
        if (new RegExp(`\\b${sub}\\b`, 'i').test(metaTextToScan)) {
          detectedSubject = sub;
          break;
        }
      }
    }
  }

  // Nhận diện loại điểm (TX1, TX2, Giữa kỳ, Cuối kỳ, 15 phút, 1 tiết, Điểm trung bình)
  if (suggestedScoreCol) {
    const scoreCol = availableColumns.find((c) => c.index === suggestedScoreCol);
    if (scoreCol) {
      detectedScoreType = scoreCol.name;
    }
  }
  if (!detectedScoreType) {
    const typeMatch = metaTextToScan.match(/(tx\d*|giữa\s*kỳ|cuối\s*kỳ|15\s*phút|1\s*tiết|học\s*kỳ\s*\d*|điểm\s*trung\s*bình)/i);
    if (typeMatch) {
      detectedScoreType = typeMatch[1].trim();
    }
  }

  // Kiểm tra nếu file chỉ là báo cáo tổng kết không có cột học sinh
  let isLikelyAggregateReport = false;
  if (candidateNameCols.length === 0 && (
    metaTextToScan.toLowerCase().includes('báo cáo') ||
    metaTextToScan.toLowerCase().includes('thống kê') ||
    metaTextToScan.toLowerCase().includes('tổng kết')
  )) {
    isLikelyAggregateReport = true;
  }

  return {
    headerRowIndex: bestHeaderRow,
    availableColumns,
    suggestedNameCol,
    suggestedScoreCol,
    suggestedStudentIdCol,
    suggestedClassCol,
    suggestedEvaluationCol,
    detectedScoreColsCount: candidateScoreCols.length,
    className: detectedClass,
    gradeBlock: detectedGradeBlock,
    subjectName: detectedSubject,
    scoreType: detectedScoreType,
    schoolYear: detectedSchoolYear,
    semester: detectedSemester,
    isLikelyAggregateReport
  };
}

/**
 * Trích xuất và chuẩn hóa các bản ghi từ một Sheet theo cấu hình đã chọn
 */
export function parseSheetRecords(
  worksheet: ExcelJS.Worksheet,
  config: SheetAnalysisConfig,
  fileItem: { id: string; name: string }
): ExcelRawRecord[] {
  const records: ExcelRawRecord[] = [];
  const totalRows = worksheet.rowCount;

  if (!config.nameColumnIndex || !config.scoreColumnIndex) {
    return records;
  }

  const headerRow = worksheet.getRow(config.headerRowIndex);
  const scoreColHeader = extractCellValue(headerRow.getCell(config.scoreColumnIndex)).text || `Cột ${config.scoreColumnIndex}`;
  const nameColHeader = extractCellValue(headerRow.getCell(config.nameColumnIndex)).text || `Cột ${config.nameColumnIndex}`;

  const resolvedSchoolYear = config.schoolYear || detectSchoolYear(fileItem.name);
  const resolvedSemester = config.semester || detectSemester(fileItem.name);

  for (let r = config.headerRowIndex + 1; r <= totalRows; r++) {
    const row = worksheet.getRow(r);
    
    // Kiểm tra dòng hoàn toàn rỗng
    let hasAnyData = false;
    row.eachCell({ includeEmpty: false }, (cell) => {
      if (extractCellValue(cell).text.length > 0) hasAnyData = true;
    });
    if (!hasAnyData) continue;

    const nameCell = row.getCell(config.nameColumnIndex);
    const scoreCell = row.getCell(config.scoreColumnIndex);

    const nameResult = extractCellValue(nameCell);
    const scoreResult = extractCellValue(scoreCell);

    const studentName = nameResult.text.trim();
    const scoreRaw = scoreResult.text.trim();

    // 1. Tránh nhận nhầm dòng tiêu đề bị lặp lại thành học sinh
    if (studentName.toLowerCase() === nameColHeader.toLowerCase() || scoreRaw.toLowerCase() === scoreColHeader.toLowerCase()) {
      continue;
    }

    // 2. Tránh nhận nhầm dòng tổng cộng/thống kê thành học sinh
    if (isSummaryOrNoiseRow(studentName)) {
      continue;
    }

    // Đọc Mã học sinh nếu cột mã HS được chỉ định
    let studentId: string | undefined = undefined;
    if (config.studentIdColumnIndex) {
      const idCell = row.getCell(config.studentIdColumnIndex);
      const idText = extractCellValue(idCell).text.trim();
      if (idText) studentId = idText;
    }

    // Đọc Tên lớp nếu có cột lớp trong sheet
    let recordClass = config.className.trim();
    if (config.classColumnIndex) {
      const classCell = row.getCell(config.classColumnIndex);
      const clsText = extractCellValue(classCell).text.trim();
      if (clsText) recordClass = clsText;
    }

    // Nhận diện khối lớp
    const recordGradeBlock = config.gradeBlock || detectGradeBlock(recordClass);

    // Đọc kết quả đánh giá học tập chính thức nếu có cột đánh giá
    let officialEvaluation: any = undefined;
    if (config.evaluationColumnIndex) {
      const evalCell = row.getCell(config.evaluationColumnIndex);
      const evalText = extractCellValue(evalCell).text.trim();
      if (evalText) {
        officialEvaluation = classifyOfficialEvaluation(evalText);
      }
    }

    const recordId = `${fileItem.id}-${config.sheetName}-r${r}-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;

    // Tạo bản ghi ban đầu giữ đầy đủ lineage (nguồn gốc)
    const baseRecord: ExcelRawRecord = {
      id: recordId,
      fileId: fileItem.id,
      fileName: fileItem.name,
      sheetName: config.sheetName,
      excelRowIndex: r,
      studentId,
      className: recordClass,
      gradeBlock: recordGradeBlock,
      subjectName: config.subjectName.trim(),
      scoreType: config.scoreType.trim() || scoreColHeader,
      schoolYear: resolvedSchoolYear,
      semester: resolvedSemester,
      studentName,
      scoreRaw,
      scoreNumeric: null,
      scoreColumnName: scoreColHeader,
      officialEvaluation,
      benchmarkGroup: null,
      status: 'valid',
      statusMessage: 'Hợp lệ'
    };

    // 3. Kiểm tra công thức Excel chưa có giá trị tính sẵn
    if (scoreResult.isFormula && !scoreResult.hasFormulaResult) {
      baseRecord.status = 'unclear';
      baseRecord.statusMessage = 'Công thức Excel chưa có giá trị tính sẵn (cần kiểm tra)';
      baseRecord.isFormulaWithoutValue = true;
      records.push(baseRecord);
      continue;
    }

    // 4. Kiểm tra họ tên trống
    if (!studentName) {
      baseRecord.status = 'missing_name';
      baseRecord.statusMessage = 'Thiếu họ tên học sinh';
      records.push(baseRecord);
      continue;
    }

    // 5. Kiểm tra điểm trống (không tự biến thành 0)
    if (!scoreRaw) {
      baseRecord.status = 'missing_score';
      baseRecord.statusMessage = 'Chưa có điểm';
      baseRecord.scoreNumeric = null;
      records.push(baseRecord);
      continue;
    }

    // 6. Kiểm tra nếu là nhận xét đánh giá (Đạt / Chưa đạt / Hoàn thành / Tốt / Miễn) -> không ép thành số
    if (isRemarkEvaluation(scoreRaw)) {
      baseRecord.status = 'valid';
      baseRecord.statusMessage = `Nhận xét: ${scoreRaw}`;
      baseRecord.scoreNumeric = null;
      baseRecord.officialEvaluation = classifyOfficialEvaluation(scoreRaw);
      records.push(baseRecord);
      continue;
    }

    // 7. Kiểm tra tính hợp lệ của điểm số bằng validateScore chuẩn giáo dục
    const validation = validateScore(scoreRaw);
    if (validation.isValid && validation.numericValue !== null) {
      baseRecord.status = 'valid';
      baseRecord.scoreNumeric = validation.numericValue;
      baseRecord.benchmarkGroup = classifyBenchmarkScore(validation.numericValue);
      baseRecord.statusMessage = 'Hợp lệ';
    } else {
      baseRecord.status = 'invalid_score';
      baseRecord.statusMessage = validation.errorMessage || 'Điểm không hợp lệ';
      baseRecord.scoreNumeric = null;
    }

    records.push(baseRecord);
  }

  return records;
}

/**
 * Phát hiện các bản ghi có khả năng trùng và phát hiện file trùng dữ liệu
 */
export function detectDuplicates(
  records: ExcelRawRecord[],
  files: Array<MultiExcelFileItem | { id: string; name: string; isIdenticalToOtherFile?: boolean; identicalWithFileName?: string }>
): {
  processedRecords: ExcelRawRecord[];
  duplicateCount: number;
  identicalFiles: Array<{ file1: string; file2: string }>;
} {
  const result: ExcelRawRecord[] = records.map((r) => ({ ...r }));
  let duplicateCount = 0;

  // 1. Nhận diện các file có nội dung hoàn toàn trùng nhau
  const identicalFiles: Array<{ file1: string; file2: string }> = [];
  const fileSignatures: Record<string, string> = {};

  files.forEach((f) => {
    const fileRecords = result.filter((r) => r.fileId === f.id);
    if (fileRecords.length > 0) {
      const sig = fileRecords
        .map((r) => `${r.studentName.toLowerCase()}_${r.scoreRaw}`)
        .sort()
        .join('|');
      
      for (const [otherId, otherSig] of Object.entries(fileSignatures)) {
        if (sig === otherSig && sig.length > 0) {
          const otherFile = files.find((item) => item.id === otherId);
          if (otherFile) {
            identicalFiles.push({ file1: f.name, file2: otherFile.name });
            f.isIdenticalToOtherFile = true;
            f.identicalWithFileName = otherFile.name;
          }
        }
      }
      fileSignatures[f.id] = sig;
    }
  });

  // 2. Nhận diện học sinh có khả năng bị trùng trong cùng Lớp, Môn và Loại điểm
  // (Lưu ý: Không tự ý xóa vì học sinh có thể trùng tên nếu ở lớp khác nhau hoặc cùng lớp)
  const groupMap = new Map<string, number[]>();

  result.forEach((rec, idx) => {
    if (!rec.studentName) return;

    const studentId = (rec.studentId || '').trim().toLowerCase();
    const normName = rec.studentName.toLowerCase().replace(/\s+/g, ' ');
    const normClass = rec.className.toLowerCase().replace(/\s+/g, ' ');
    const normSubject = rec.subjectName.toLowerCase().replace(/\s+/g, ' ');
    const normType = rec.scoreType.toLowerCase().replace(/\s+/g, ' ');

    // Khóa nhận diện: ưu tiên mã HS; nếu không có mã HS thì đối chiếu theo tên trong cùng lớp + môn + loại điểm
    const key = studentId
      ? `id_${studentId}__${normClass}__${normSubject}__${normType}`
      : `name_${normClass}__${normSubject}__${normType}__${normName}`;

    const existing = groupMap.get(key) || [];
    existing.push(idx);
    groupMap.set(key, existing);
  });

  groupMap.forEach((indices) => {
    if (indices.length > 1) {
      duplicateCount += indices.length;
      indices.forEach((idx) => {
        const item = result[idx];
        item.isDuplicateWarning = true;
        item.duplicateReason = `Họ tên trùng lặp trong cùng lớp '${item.className || 'Chung'}' và môn '${item.subjectName || 'Chung'}' (${indices.length} lần xuất hiện)`;
        if (item.status === 'valid') {
          item.status = 'potential_duplicate';
          item.statusMessage = item.duplicateReason;
        }
      });
    }
  });

  return {
    processedRecords: result,
    duplicateCount,
    identicalFiles
  };
}

/**
 * Tính toán số liệu tổng hợp chính xác theo trọng số chuẩn toán học
 * QUY TẮC: Không lấy trung bình của các điểm trung bình từng file nếu số lượng bản ghi khác nhau!
 */
export function computeAggregatedStats(
  records: ExcelRawRecord[],
  totalFiles: number
): AggregatedStats {
  const totalRecords = records.length;
  const validRecords = records.filter((r) => r.status === 'valid' && r.scoreNumeric !== null);
  const validCount = validRecords.length;

  const errorRecords = records.filter(
    (r) =>
      r.status === 'missing_name' ||
      r.status === 'missing_score' ||
      r.status === 'invalid_score' ||
      r.status === 'unclear'
  );
  const errorCount = errorRecords.length;

  const duplicateRecords = records.filter((r) => r.isDuplicateWarning);
  const duplicateCount = duplicateRecords.length;

  let averageScore: number | null = null;
  let maxScore: number | null = null;
  let minScore: number | null = null;

  const distribution: ScoreDistribution = {
    under5: 0,
    from5To7: 0,
    from7To9: 0,
    from9To10: 0
  };

  if (validCount > 0) {
    let sumScore = 0;
    let currentMin = 10;
    let currentMax = 0;

    validRecords.forEach((r) => {
      const score = r.scoreNumeric as number;
      sumScore += score;
      if (score < currentMin) currentMin = score;
      if (score > currentMax) currentMax = score;

      // Phân bổ vào 4 khoảng chuẩn tham khảo
      if (score < 5) {
        distribution.under5++;
      } else if (score < 7) {
        distribution.from5To7++;
      } else if (score < 9) {
        distribution.from7To9++;
      } else {
        distribution.from9To10++;
      }
    });

    // Đúng chuẩn trọng số sum(score) / validCount
    averageScore = Number((sumScore / validCount).toFixed(2));
    minScore = currentMin;
    maxScore = currentMax;
  }

  const distributionPercentages = {
    under5: validCount > 0 ? Number(((distribution.under5 / validCount) * 100).toFixed(1)) : 0,
    from5To7: validCount > 0 ? Number(((distribution.from5To7 / validCount) * 100).toFixed(1)) : 0,
    from7To9: validCount > 0 ? Number(((distribution.from7To9 / validCount) * 100).toFixed(1)) : 0,
    from9To10: validCount > 0 ? Number(((distribution.from9To10 / validCount) * 100).toFixed(1)) : 0
  };

  // Phân tích theo Lớp
  const classMap = new Map<string, ExcelRawRecord[]>();
  validRecords.forEach((r) => {
    const cls = r.className.trim() || 'Chưa xác định';
    const list = classMap.get(cls) || [];
    list.push(r);
    classMap.set(cls, list);
  });

  const classBreakdown: ClassBreakdownItem[] = [];
  classMap.forEach((classRecs, clsName) => {
    let sum = 0;
    let cMin = 10;
    let cMax = 0;
    const dist: ScoreDistribution = { under5: 0, from5To7: 0, from7To9: 0, from9To10: 0 };

    classRecs.forEach((r) => {
      const s = r.scoreNumeric as number;
      sum += s;
      if (s < cMin) cMin = s;
      if (s > cMax) cMax = s;

      if (s < 5) dist.under5++;
      else if (s < 7) dist.from5To7++;
      else if (s < 9) dist.from7To9++;
      else dist.from9To10++;
    });

    classBreakdown.push({
      className: clsName,
      validCount: classRecs.length,
      averageScore: Number((sum / classRecs.length).toFixed(2)),
      minScore: cMin,
      maxScore: cMax,
      distribution: dist
    });
  });

  // Phân tích theo Môn học
  const subjectMap = new Map<string, ExcelRawRecord[]>();
  validRecords.forEach((r) => {
    const subj = r.subjectName.trim() || 'Chưa xác định';
    const list = subjectMap.get(subj) || [];
    list.push(r);
    subjectMap.set(subj, list);
  });

  const subjectBreakdown: SubjectBreakdownItem[] = [];
  subjectMap.forEach((subjRecs, subjName) => {
    let sum = 0;
    let sMin = 10;
    let sMax = 0;
    const dist: ScoreDistribution = { under5: 0, from5To7: 0, from7To9: 0, from9To10: 0 };

    subjRecs.forEach((r) => {
      const s = r.scoreNumeric as number;
      sum += s;
      if (s < sMin) sMin = s;
      if (s > sMax) sMax = s;

      if (s < 5) dist.under5++;
      else if (s < 7) dist.from5To7++;
      else if (s < 9) dist.from7To9++;
      else dist.from9To10++;
    });

    subjectBreakdown.push({
      subjectName: subjName,
      validCount: subjRecs.length,
      averageScore: Number((sum / subjRecs.length).toFixed(2)),
      minScore: sMin,
      maxScore: sMax,
      distribution: dist
    });
  });

  return {
    totalFiles,
    totalRecords,
    validCount,
    errorCount,
    duplicateCount,
    averageScore,
    maxScore,
    minScore,
    distribution,
    distributionPercentages,
    classBreakdown,
    subjectBreakdown
  };
}
