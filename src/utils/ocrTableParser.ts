import type { 
  StudentGradeRow, 
  ImagePreviewRow, 
  DetectedScoreColumn 
} from '../types';
import { validateScore } from './gradeValidator';
import { 
  matchRecognizedStudent, 
  type ClassStudentTarget 
} from '../services/studentNameMatchingService';

export interface ParsedOcrLineItem {
  id: string;
  rawLine: string;
  stt: number | null;
  studentName: string;
  scores: string[];
  hasName: boolean;
  hasScore: boolean;
}

export interface ParsedOcrTableResult {
  detectedColumns: DetectedScoreColumn[];
  selectedColumnIndex: number;
  items: ParsedOcrLineItem[];
  rawText: string;
  hasMultipleScoreColumns: boolean;
}

const BOILERPLATE_PATTERNS = [
  /cộng\s+hòa\s+xã\s+hội/i,
  /độc\s+lập\s+-\s+tự\s+do/i,
  /phòng\s+giáo\s+dục/i,
  /sở\s+giáo\s+dục/i,
  /trường\s+thcs/i,
  /trường\s+thpt/i,
  /trường\s+tiểu\s+học/i,
  /năm\s+học\s+\d{4}/i,
  /học\s+kỳ\s+[iI12]/i,
  /bảng\s+điểm\s+(?:môn|kiểm|tổng|chi)/i,
  /giáo\s+viên\s+(?:bộ\s+môn|chủ\s+nhiệm)/i,
  /chữ\s+ký\s+(?:giáo\s+viên|phụ\s+huynh)/i,
  /ngày\s+\d+\s+tháng\s+\d+/i,
  /trang\s+\d+\s*\/\s*\d+/i,
  /tổng\s+số\s+học\s+sinh/i,
];

/**
 * Kiểm tra xem một dòng có phải tiêu đề hành chính hoặc ký tự phân cách rác không
 */
export function isBoilerplateLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return true;
  // Dòng chỉ gồm ký tự gạch nối, bằng, dấu hoa thị...
  if (/^[-=_*#~|.\s]+$/.test(trimmed)) return true;
  return BOILERPLATE_PATTERNS.some((p) => p.test(trimmed));
}

/**
 * Kiểm tra xem một dòng có phải tiêu đề cột của bảng điểm hay không
 */
export function isTableHeaderLine(line: string): boolean {
  const lower = line.toLowerCase();
  const hasStt = lower.includes('stt') || lower.includes('số tt');
  const hasName = lower.includes('họ và tên') || lower.includes('họ tên') || lower.includes('tên học sinh');
  const hasScore = 
    lower.includes('điểm') || 
    lower.includes('đđg') || 
    lower.includes('tx') || 
    lower.includes('gk') || 
    lower.includes('ck') ||
    lower.includes('hệ số');

  return (hasStt && (hasName || hasScore)) || (hasName && hasScore);
}

/**
 * Trích xuất danh sách tên cột điểm từ dòng tiêu đề bảng
 */
export function extractScoreColumnsFromHeader(headerLine: string): DetectedScoreColumn[] {
  const trimmed = headerLine.trim().replace(/^\|+|\|+$/g, '').trim();
  
  if (trimmed.includes('|') || trimmed.includes('\t')) {
    const parts = trimmed.split(/[|\t]/).map((p) => p.trim()).filter(Boolean);
    // Tìm vị trí cột họ tên
    const nameIndex = parts.findIndex((p) => {
      const low = p.toLowerCase();
      return low.includes('họ và tên') || low.includes('họ tên') || low.includes('tên');
    });

    const scoreParts = nameIndex >= 0 ? parts.slice(nameIndex + 1) : parts.filter((p) => {
      const low = p.toLowerCase();
      return !low.includes('stt') && !low.includes('họ');
    });

    if (scoreParts.length > 0) {
      return scoreParts.map((name, idx) => ({
        index: idx,
        headerName: name || `Cột điểm ${idx + 1}`
      }));
    }
  }

  return [];
}

/**
 * Phân tích một dòng đơn lẻ từ kết quả OCR thành thông tin STT, Họ tên và Điểm số
 */
export function parseSingleOcrLine(line: string, index: number): ParsedOcrLineItem | null {
  const trimmed = line.trim().replace(/^\|+|\|+$/g, '').trim();
  if (!trimmed) return null;

  if (isBoilerplateLine(trimmed)) return null;
  if (isTableHeaderLine(trimmed)) return null;

  let stt: number | null = null;
  let name = '';
  let scores: string[] = [];

  // Trường hợp 1: Dòng được phân cách rõ ràng bằng dấu gạch đứng (|) hoặc tab (\t)
  if (trimmed.includes('|') || trimmed.includes('\t')) {
    const rawParts = trimmed.split(/[|\t]/).map((p) => p.trim());
    if (rawParts.length > 0 && rawParts[0] === '') rawParts.shift();
    if (rawParts.length > 0 && rawParts[rawParts.length - 1] === '') rawParts.pop();

    if (rawParts.length >= 3) {
      if (/^\d+$/.test(rawParts[0])) {
        stt = parseInt(rawParts[0], 10);
        name = rawParts[1];
        scores = rawParts.slice(2);
      } else {
        name = rawParts[0];
        scores = rawParts.slice(1);
      }
    } else if (rawParts.length === 2) {
      // Có 2 cột: có thể là (STT, Tên), (Tên, Điểm), hoặc (STT, Điểm)
      if (/^\d+$/.test(rawParts[0])) {
        stt = parseInt(rawParts[0], 10);
        if (/^[0-9]+([.,][0-9]+)?$/.test(rawParts[1])) {
          scores = [rawParts[1]];
        } else {
          name = rawParts[1];
        }
      } else {
        name = rawParts[0];
        scores = [rawParts[1]];
      }
    } else if (rawParts.length === 1) {
      if (/^[0-9]+([.,][0-9]+)?$/.test(rawParts[0])) {
        scores = [rawParts[0]];
      } else {
        name = rawParts[0];
      }
    }
  } else {
    // Trường hợp 2: Dòng văn bản thông thường (cách nhau bởi khoảng trắng hoặc dấu chấm)
    let restOfLine = trimmed;

    // Kiểm tra STT ở đầu dòng (Lưu ý: Không nhầm lẫn với số điểm thập phân như 8.5)
    if (!/^\d{1,2}[.,]\d/.test(trimmed)) {
      const sttMatch = trimmed.match(/^(\d{1,3})[.)\-:|\s]\s*(.*)$/);
      if (sttMatch) {
        stt = parseInt(sttMatch[1], 10);
        restOfLine = sttMatch[2].trim();
      }
    }

    // Tách các token điểm số từ phía cuối dòng sang trái
    const tokens = restOfLine.split(/\s+/).filter(Boolean);
    const extractedScores: string[] = [];

    while (tokens.length > 0) {
      const last = tokens[tokens.length - 1];
      const cleanLast = last.replace(/[;:,]+$/, '').trim();

      // Kiểm tra xem token cuối có phải dạng số điểm hay không (chấp nhận cả số nguyên hoặc thập phân)
      if (/^[0-9]+([.,][0-9]+)?$/.test(cleanLast)) {
        tokens.pop();
        extractedScores.unshift(cleanLast);
      } else {
        break;
      }
    }

    name = tokens.join(' ');
    scores = extractedScores;
  }

  // Dọn dẹp tên học sinh (loại bỏ ký tự gạch, hai chấm sót lại)
  name = name
    .replace(/^[-–—.:|\s]+/, '')
    .replace(/[-–—.:|\s]+$/, '')
    .trim();

  // Chuẩn hóa danh sách điểm: dọn dẹp ký tự thừa
  scores = scores
    .map((s) => s.replace(/[;:,]+$/, '').trim())
    .filter((s) => s.length > 0);

  const hasName = /[a-zA-Zà-ỹÀ-Ỹ]/.test(name);
  const hasScore = scores.length > 0;

  // Nếu dòng hoàn toàn không có chữ cái lẫn số điểm thì bỏ qua
  if (!hasName && !hasScore) {
    return null;
  }

  return {
    id: `ocr-item-${index}-${Math.random().toString(36).substring(2, 6)}`,
    rawLine: trimmed,
    stt,
    studentName: name,
    scores,
    hasName,
    hasScore
  };
}

/**
 * Phân tích toàn bộ văn bản OCR thành cấu trúc bảng
 */
export function parseOcrText(rawText: string): ParsedOcrTableResult {
  if (!rawText || !rawText.trim()) {
    return {
      detectedColumns: [],
      selectedColumnIndex: 0,
      items: [],
      rawText: '',
      hasMultipleScoreColumns: false
    };
  }

  const lines = rawText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let detectedColumns: DetectedScoreColumn[] = [];
  const items: ParsedOcrLineItem[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Phát hiện tiêu đề bảng để lấy tên các cột điểm
    if (isTableHeaderLine(line)) {
      const cols = extractScoreColumnsFromHeader(line);
      if (cols.length > 0) {
        detectedColumns = cols;
      }
      continue;
    }

    const parsedItem = parseSingleOcrLine(line, i);
    if (parsedItem) {
      items.push(parsedItem);
    }
  }

  // Xác định số lượng cột điểm tối đa tìm thấy trên các dòng
  const maxScoresInRow = items.reduce((max, it) => Math.max(max, it.scores.length), 0);
  const hasMultipleScoreColumns = maxScoresInRow > 1;

  // Nếu phát hiện nhiều cột điểm nhưng chưa có tên cột từ tiêu đề, tự tạo tên cột mặc định
  if (hasMultipleScoreColumns && detectedColumns.length === 0) {
    detectedColumns = Array.from({ length: maxScoresInRow }, (_, idx) => ({
      index: idx,
      headerName: `Cột điểm ${idx + 1}`
    }));
  } else if (detectedColumns.length === 0) {
    detectedColumns = [{ index: 0, headerName: 'Điểm số' }];
  }

  return {
    detectedColumns,
    selectedColumnIndex: 0,
    items,
    rawText,
    hasMultipleScoreColumns
  };
}

/**
 * Xây dựng danh sách hàng xem trước (ImagePreviewRow[]) từ kết quả OCR và danh sách học sinh hiện có
 * Áp dụng quy tắc đối chiếu:
 * - Trùng khớp chính xác: Khớp đúng học sinh trong bảng
 * - Trùng họ tên: Yêu cầu chọn học sinh
 * - Tên không khớp: Học sinh mới (thêm dòng)
 * - Điểm cũ khác điểm mới: Cảnh báo ghi đè
 * - KHÔNG sử dụng fuzzy matching
 */
export function buildImagePreviewRows(
  ocrResult: ParsedOcrTableResult,
  currentRoster: StudentGradeRow[],
  selectedColIndex: number = 0
): ImagePreviewRow[] {
  return ocrResult.items.map((item, idx) => {
    const rawLine = item.rawLine;

    // 1. Dòng chỉ có điểm mà thiếu họ tên
    if (!item.hasName && item.hasScore) {
      const scoreCandidate = item.scores[selectedColIndex] ?? item.scores[0] ?? '';
      const scoreVal = validateScore(scoreCandidate);
      return {
        id: `preview-img-${idx}-${item.id}`,
        stt: item.stt,
        studentName: '',
        targetRowId: null,
        matchedStt: null,
        oldScoreRaw: '',
        newScoreRaw: scoreCandidate,
        scoreNumeric: scoreVal.numericValue,
        status: 'unclear',
        statusMessage: 'Thiếu họ tên (chỉ nhận diện được điểm số)',
        selected: false,
        rawLine,
        allScores: item.scores
      };
    }

    // 2. Dòng có họ tên nhưng thiếu điểm số
    if (item.hasName && !item.hasScore) {
      return {
        id: `preview-img-${idx}-${item.id}`,
        stt: item.stt,
        studentName: item.studentName,
        targetRowId: null,
        matchedStt: null,
        oldScoreRaw: '',
        newScoreRaw: '',
        scoreNumeric: null,
        status: 'missing_score',
        statusMessage: 'Thiếu điểm số trong ảnh',
        selected: false,
        rawLine,
        allScores: []
      };
    }

    // 3. Có cả họ tên và điểm số
    const scoreCandidate = item.scores[selectedColIndex] ?? item.scores[0] ?? '';
    const scoreVal = validateScore(scoreCandidate);

    // Điểm số không hợp lệ theo quy tắc (âm, >10, >1 chữ số thập phân)
    if (!scoreVal.isValid) {
      return {
        id: `preview-img-${idx}-${item.id}`,
        stt: item.stt,
        studentName: item.studentName,
        targetRowId: null,
        matchedStt: null,
        oldScoreRaw: '',
        newScoreRaw: scoreCandidate,
        scoreNumeric: null,
        status: 'invalid_score',
        statusMessage: scoreVal.errorMessage || 'Điểm số không hợp lệ',
        selected: false,
        rawLine,
        allScores: item.scores
      };
    }

    // 4. Đối chiếu với danh sách học sinh hiện có trong lớp qua studentNameMatchingService
    const validCurrentRoster = currentRoster.filter(r => r.studentName.trim() !== '');

    if (validCurrentRoster.length > 0) {
      const classTargets: ClassStudentTarget[] = validCurrentRoster.map((r) => ({
        id: r.id,
        studentId: r.studentId,
        stt: r.stt || currentRoster.indexOf(r) + 1,
        name: r.studentName,
        dob: r.dob,
        gender: r.gender,
        currentScore: r.scoreRaw
      }));

      const matchRes = matchRecognizedStudent(item.studentName, scoreCandidate, classTargets, 'ocr');

      // 4.1. Khớp chính xác duy nhất một học sinh
      if (matchRes.status === 'exact_match') {
        const target = matchRes.matchedStudent!;
        return {
          id: `preview-img-${idx}-${item.id}`,
          stt: item.stt,
          studentName: target.studentName,
          targetRowId: target.id,
          matchedStt: target.stt,
          oldScoreRaw: target.oldScoreRaw || '',
          newScoreRaw: scoreCandidate,
          scoreNumeric: scoreVal.numericValue,
          status: matchRes.hasExistingScoreDiff ? 'existing_score_diff' : 'valid',
          statusMessage: matchRes.statusMessage,
          selected: !matchRes.hasExistingScoreDiff,
          rawLine,
          allScores: item.scores
        };
      }

      // 4.2. Trùng họ tên (có từ 2 học sinh cùng tên)
      if (matchRes.status === 'duplicate_name') {
        return {
          id: `preview-img-${idx}-${item.id}`,
          stt: item.stt,
          studentName: item.studentName,
          targetRowId: null,
          matchedStt: null,
          oldScoreRaw: '',
          newScoreRaw: scoreCandidate,
          scoreNumeric: scoreVal.numericValue,
          status: 'duplicate_name',
          statusMessage: matchRes.statusMessage,
          selected: false,
          rawLine,
          allScores: item.scores,
          candidates: matchRes.candidates.map((c) => ({
            rowId: c.id,
            stt: c.stt,
            studentName: c.studentName,
            oldScoreRaw: c.oldScoreRaw || '',
            dob: c.dob,
            studentId: c.studentId
          }))
        };
      }

      // 4.3. Gần giống (sai dấu OCR hoặc tương tự tên) -> Gợi ý
      if (matchRes.status === 'approximate_match') {
        return {
          id: `preview-img-${idx}-${item.id}`,
          stt: item.stt,
          studentName: item.studentName,
          targetRowId: null,
          matchedStt: null,
          oldScoreRaw: '',
          newScoreRaw: scoreCandidate,
          scoreNumeric: scoreVal.numericValue,
          status: 'approximate_match',
          statusMessage: matchRes.statusMessage,
          selected: false,
          rawLine,
          allScores: item.scores,
          candidates: matchRes.candidates.map((c) => ({
            rowId: c.id,
            stt: c.stt,
            studentName: c.studentName,
            oldScoreRaw: c.oldScoreRaw || '',
            dob: c.dob,
            studentId: c.studentId,
            matchScore: c.matchScore,
            reason: c.reason
          }))
        };
      }

      // 4.4. Chế độ tự do
      if (matchRes.status === 'free_input') {
        return {
          id: `preview-img-${idx}-${item.id}`,
          stt: item.stt,
          studentName: item.studentName,
          targetRowId: null,
          matchedStt: null,
          oldScoreRaw: '',
          newScoreRaw: scoreCandidate,
          scoreNumeric: scoreVal.numericValue,
          status: 'new_student',
          statusMessage: matchRes.statusMessage,
          selected: true,
          rawLine,
          allScores: item.scores
        };
      }

      // 4.5. Nhận diện không rõ điểm
      if (matchRes.status === 'unclear_score') {
        const target = matchRes.matchedStudent!;
        return {
          id: `preview-img-${idx}-${item.id}`,
          stt: item.stt,
          studentName: target.studentName,
          targetRowId: target.id,
          matchedStt: target.stt,
          oldScoreRaw: target.oldScoreRaw || '',
          newScoreRaw: scoreCandidate,
          scoreNumeric: scoreVal.numericValue,
          status: scoreCandidate ? 'invalid_score' : 'missing_score',
          statusMessage: matchRes.statusMessage,
          selected: false,
          rawLine,
          allScores: item.scores
        };
      }

      // 4.6. Không tìm thấy trong lớp
      return {
        id: `preview-img-${idx}-${item.id}`,
        stt: item.stt,
        studentName: item.studentName,
        targetRowId: null,
        matchedStt: null,
        oldScoreRaw: '',
        newScoreRaw: scoreCandidate,
        scoreNumeric: scoreVal.numericValue,
        status: 'not_found',
        statusMessage: matchRes.statusMessage,
        selected: false,
        rawLine,
        allScores: item.scores
      };
    }

    // 5. Chế độ tự do (chưa có danh sách lớp) -> Thêm dòng mới
    return {
      id: `preview-img-${idx}-${item.id}`,
      stt: item.stt,
      studentName: item.studentName,
      targetRowId: null,
      matchedStt: null,
      oldScoreRaw: '',
      newScoreRaw: scoreCandidate,
      scoreNumeric: scoreVal.numericValue,
      status: 'new_student',
      statusMessage: 'Chưa có trong bảng (sẽ thêm dòng mới khi xác nhận)',
      selected: true,
      rawLine,
      allScores: item.scores
    };
  });
}

/**
 * Xoay ảnh sử dụng HTML Canvas và trả về Data URL ảnh đã xoay ở góc thẳng đứng
 */
export function rotateImageCanvas(dataUrl: string, rotationDeg: number): Promise<string> {
  const normalizedDeg = ((rotationDeg % 360) + 360) % 360;
  if (normalizedDeg === 0) return Promise.resolve(dataUrl);

  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(dataUrl);
        return;
      }

      const is90or270 = normalizedDeg === 90 || normalizedDeg === 270;
      canvas.width = is90or270 ? img.height : img.width;
      canvas.height = is90or270 ? img.width : img.height;

      const rads = (normalizedDeg * Math.PI) / 180;
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate(rads);
      ctx.drawImage(img, -img.width / 2, -img.height / 2);

      resolve(canvas.toDataURL('image/jpeg', 0.95));
    };
    img.onerror = () => reject(new Error('Không thể tải ảnh để xoay'));
    img.src = dataUrl;
  });
}
