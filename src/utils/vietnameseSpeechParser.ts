import type { 
  ParsedVoiceItem, 
  VoicePreviewRow, 
  StudentGradeRow 
} from '../types';
import { validateScore } from './gradeValidator';
import { 
  matchRecognizedStudent, 
  normalizeVietnameseName as coreNormalizeName,
  type ClassStudentTarget 
} from '../services/studentNameMatchingService';

// Bản đồ từ số tiếng Việt sang giá trị số nguyên (0 - 99)
const VIETNAMESE_DIGITS: Record<string, number> = {
  'không': 0,
  'khong': 0,
  'một': 1,
  'mot': 1,
  'mốt': 1,
  'hai': 2,
  'ba': 3,
  'bốn': 4,
  'bon': 4,
  'tư': 4,
  'tu': 4,
  'năm': 5,
  'nam': 5,
  'lăm': 5,
  'lam': 5,
  'sáu': 6,
  'sau': 6,
  'bảy': 7,
  'bay': 7,
  'tám': 8,
  'tam': 8,
  'chín': 9,
  'chin': 9,
  'mười': 10,
  'muoi': 10,
};

const NUM_WORDS_PATTERN = 'không|khong|một|mot|mốt|hai|ba|bốn|bon|tư|tu|năm|nam|lăm|lam|sáu|sau|bảy|bay|tám|tam|chín|chin|mười|muoi|mười\\s+một';
const DIGITS_OR_WORDS = '(?:\\d+|' + NUM_WORDS_PATTERN + ')';

// Regex nhận diện cụm điểm số ở cuối câu đọc của một học sinh
const SCORE_SUFFIX_REGEX = new RegExp(
  '(?:' +
    '(?:\\b(?:được|đạt|là|điểm|cho|có|:|-)\\s+)?' +
    '(' +
      '(?:(?:trừ|âm|-)\\s*)?' +
      '(?:' +
        // Số thập phân (8 phẩy 5, 8.5, 10 phẩy 5, tám phẩy năm, 8,5)
        '(?:\\d+[.,]\\d+|' + DIGITS_OR_WORDS + '\\s*(?:phẩy|chấm|,|\\.)\\s*' + DIGITS_OR_WORDS + ')|' +
        // Số rưỡi (8 rưỡi, tám rưỡi)
        DIGITS_OR_WORDS + '\\s+(?:rưỡi|ruoi)|' +
        // Số từ thuần túy
        '(?:' + NUM_WORDS_PATTERN + ')|' +
        // Chữ số thuần túy
        '\\d+' +
      ')' +
    ')' +
    '(?:\\s*(?:điểm|diem))?' +
  ')$',
  'i'
);

// Regex quét tất cả các vị trí có thể là điểm số trong một chuỗi văn bản liên tục
const SCORE_GLOBAL_REGEX = new RegExp(
  '(?:\\b(?:được|đạt|là|điểm|cho|có|:|-)\\s+)?' +
  '(' +
    '(?:(?:trừ|âm|-)\\s*)?' +
    '(?:' +
      '(?:\\d+[.,]\\d+|' + DIGITS_OR_WORDS + '\\s*(?:phẩy|chấm|,|\\.)\\s*' + DIGITS_OR_WORDS + ')|' +
      DIGITS_OR_WORDS + '\\s+(?:rưỡi|ruoi)|' +
      '(?:' + NUM_WORDS_PATTERN + ')|' +
      '\\d+' +
    ')' +
  ')' +
  '(?:\\s*(?:điểm|diem))?(?=[.,;!?\\s]|$)',
  'gi'
);

/**
 * Chuẩn hóa họ tên tiếng Việt: chuyển chữ thường, bỏ khoảng trắng thừa
 */
export function normalizeVietnameseName(name: string): string {
  return coreNormalizeName(name);
}

/**
 * Chuyển đổi chuỗi số (bằng chữ hoặc bằng chữ số) tiếng Việt thành số nguyên.
 */
export function vietnameseWordToNumber(input: string): number | null {
  if (!input) return null;

  const text = input
    .toLowerCase()
    .trim()
    .replace(/^số\s+/, '')
    .replace(/[.,:;]/g, '')
    .trim();

  // 1. Chữ số thuần túy (e.g., "1", "12", "15", "50")
  if (/^\d+$/.test(text)) {
    return parseInt(text, 10);
  }

  // 2. Tra cứu trực tiếp từ đơn lẻ
  if (VIETNAMESE_DIGITS[text] !== undefined) {
    return VIETNAMESE_DIGITS[text];
  }

  // 3. Từ ghép hàng mười: mười một -> 11, mười lăm -> 15, mười chín -> 19
  if (text.startsWith('mười ') || text.startsWith('muoi ')) {
    const unitPart = text.replace(/^(mười|muoi)\s+/, '').trim();
    if (VIETNAMESE_DIGITS[unitPart] !== undefined) {
      return 10 + VIETNAMESE_DIGITS[unitPart];
    }
  }

  // 4. Từ ghép hàng chục (20 - 99)
  const tensMatch = text.match(/^(hai|ba|bốn|tư|năm|sáu|bảy|tám|chín)\s+(mươi|muoi)(?:\s+(.+))?$/);
  if (tensMatch) {
    const tenDigit = VIETNAMESE_DIGITS[tensMatch[1]];
    const unitText = tensMatch[3]?.trim();
    if (tenDigit !== undefined) {
      if (!unitText) {
        return tenDigit * 10;
      }
      const unitDigit = VIETNAMESE_DIGITS[unitText];
      if (unitDigit !== undefined) {
        return tenDigit * 10 + unitDigit;
      }
    }
  }

  // Xử lý từ "hăm" (ví dụ: "hăm lăm" -> 25)
  if (text.startsWith('hăm ') || text.startsWith('ham ')) {
    const unitPart = text.replace(/^(hăm|ham)\s+/, '').trim();
    if (VIETNAMESE_DIGITS[unitPart] !== undefined) {
      return 20 + VIETNAMESE_DIGITS[unitPart];
    }
  }

  if (text === 'một trăm' || text === 'mot tram' || text === 'trăm') {
    return 100;
  }

  return null;
}

/**
 * Chuẩn hóa chuỗi đọc điểm tiếng Việt sang chuỗi số chuẩn.
 * Hỗ trợ:
 * - "8 phẩy 5", "8,5", "8.5" -> "8.5"
 * - "tám phẩy năm", "tám phẩy 5", "8 phẩy năm" -> "8.5"
 * - "8 rưỡi", "tám rưỡi" -> "8.5"
 * - "10" / "mười" -> "10"
 * - "0" / "không" -> "0"
 * - "trừ 1" / "-1" / "âm 1" -> "-1"
 * - "10 phẩy 5" -> "10.5"
 */
export function vietnameseScoreToNumericString(scoreText: string): string | null {
  if (!scoreText) return null;

  let s = scoreText
    .toLowerCase()
    .trim()
    .replace(/[;:]/g, '')
    .trim();

  // Xử lý dấu âm
  let isNegative = false;
  if (/^(trừ|âm|-)\s*/.test(s)) {
    isNegative = true;
    s = s.replace(/^(trừ|âm|-)\s*/, '');
  }

  // 1. Xử lý "rưỡi"
  if (s.includes('rưỡi') || s.includes('ruoi')) {
    const wholePartText = s.replace(/\s*(rưỡi|ruoi)\s*/, '').trim();
    const wholeNum = vietnameseWordToNumber(wholePartText);
    if (wholeNum !== null) {
      const res = `${wholeNum}.5`;
      return isNegative ? `-${res}` : res;
    }
  }

  // 2. Xử lý phân cách thập phân ("phẩy", ",", ".", "chấm")
  const separatorMatch = s.match(/(.+?)\s*(?:phẩy|chấm|phay|cham|,|\.)\s*(.+)/);
  if (separatorMatch) {
    const wholePartRaw = separatorMatch[1].trim();
    const decimalPartRaw = separatorMatch[2].trim();

    let wholeNumStr = '';
    const wholeNum = vietnameseWordToNumber(wholePartRaw);
    if (wholeNum !== null) {
      wholeNumStr = String(wholeNum);
    } else if (/^\d+$/.test(wholePartRaw)) {
      wholeNumStr = wholePartRaw;
    } else {
      return null;
    }

    let decimalNumStr = '';
    const decimalNum = vietnameseWordToNumber(decimalPartRaw);
    if (decimalNum !== null) {
      decimalNumStr = String(decimalNum);
    } else if (/^\d+$/.test(decimalPartRaw)) {
      decimalNumStr = decimalPartRaw;
    } else {
      return null;
    }

    const res = `${wholeNumStr}.${decimalNumStr}`;
    return isNegative ? `-${res}` : res;
  }

  // 3. Số nguyên thuần túy (e.g. "10", "mười", "0", "không", "8", "tám")
  const wholeOnly = vietnameseWordToNumber(s);
  if (wholeOnly !== null) {
    const res = String(wholeOnly);
    return isNegative ? `-${res}` : res;
  }

  // Nếu là số thực thuần túy
  if (/^[-+]?[0-9]*\.?[0-9]+$/.test(s)) {
    const res = s.replace(',', '.');
    return isNegative ? `-${res}` : res;
  }

  return null;
}

/**
 * Trích xuất Họ tên và Điểm số từ một câu đọc đơn lẻ (không cần từ khóa "điểm" hay "STT")
 * Ví dụ: "Nguyễn Văn An tám phẩy năm" -> Name: "Nguyễn Văn An", Score: "tám phẩy năm"
 */
export function extractNameAndScore(phrase: string): {
  studentName: string;
  scoreRaw: string;
  scoreParsed: string | null;
  isRecognized: boolean;
  unclearReason?: string;
} {
  const trimmed = phrase.trim().replace(/[.,;!?]+$/, '');

  // 1. Kiểm tra mẫu có tiền tố STT cũ (ví dụ "Số thứ tự 1 điểm 8.5") để duy trì tương thích ngược
  const sttMatch = trimmed.match(
    /(?:số\s+thứ\s+tự|thứ\s+tự|\bstt\b|\bsố\b)\s*[:\s]*([0-9a-zA-Zàáảãạăắằẳẵặâấầẩẫậèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵđ\s]+?)\s*(?:điểm|được|đạt|:|-)\s*([0-9a-zA-Zàáảãạăắằẳẵặâấầẩẫậèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵđ,.\s+-]+)$/i
  );
  if (sttMatch) {
    const scoreRaw = sttMatch[2].trim();
    const scoreParsed = vietnameseScoreToNumericString(scoreRaw);
    return {
      studentName: `STT ${sttMatch[1].trim()}`,
      scoreRaw,
      scoreParsed,
      isRecognized: scoreParsed !== null
    };
  }

  // 2. Mẫu chính: [Họ và tên] + [Điểm số ở cuối]
  const match = trimmed.match(SCORE_SUFFIX_REGEX);

  if (!match || match.index === undefined || match.index === 0) {
    // Không tìm thấy điểm số ở cuối câu
    return {
      studentName: trimmed,
      scoreRaw: '',
      scoreParsed: null,
      isRecognized: false,
      unclearReason: 'Thiếu điểm số'
    };
  }

  const namePart = trimmed
    .slice(0, match.index)
    .trim()
    .replace(/\s*(?:được|đạt|là|điểm|cho|có|:|-)$/i, '')
    .trim();

  const scoreRaw = (match[1] || match[0]).trim();
  const scoreParsed = vietnameseScoreToNumericString(scoreRaw);

  if (!namePart) {
    return {
      studentName: '',
      scoreRaw,
      scoreParsed,
      isRecognized: false,
      unclearReason: 'Thiếu họ tên học sinh'
    };
  }

  return {
    studentName: namePart,
    scoreRaw,
    scoreParsed,
    isRecognized: scoreParsed !== null,
    unclearReason: scoreParsed === null ? 'Điểm số không nhận diện được' : undefined
  };
}

/**
 * Phân tách một đoạn văn bản có thể chứa nhiều học sinh đọc liên tiếp thành các phân đoạn.
 * Ưu tiên:
 * 1. Dấu câu, ngắt dòng từ SpeechRecognition (. \n ; ,)
 * 2. Vị trí các tên học sinh đã có trong bảng điểm
 * 3. Điểm chuyển giao giữa các cụm điểm số
 */
export function splitVoiceTranscriptIntoSegments(
  transcript: string,
  existingRows?: StudentGradeRow[]
): string[] {
  if (!transcript || !transcript.trim()) return [];

  const text = transcript.trim();

  // 1. Nếu có dấu câu hoặc xuống dòng rõ ràng, ưu tiên ngắt theo dấu câu
  // Lưu ý: Dấu chấm giữa 2 chữ số (ví dụ: 8.5, 9.25) là số thập phân, không phải ngắt câu
  const punctuationSplits = text
    .split(/(?:(?<!\d)\.|\.(?!\d)|[\n;!?])+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  if (punctuationSplits.length > 1) {
    return punctuationSplits;
  }

  // 2. Nếu có danh sách học sinh hiện có trong bảng điểm, tìm vị trí tên học sinh
  if (existingRows && existingRows.length > 0) {
    const validNames = existingRows
      .map((r) => r.studentName.trim())
      .filter((name) => name.length >= 3); // Lọc các tên có độ dài hợp lý

    if (validNames.length > 0) {
      // Tìm các vị trí xuất hiện của tên học sinh trong đoạn văn
      const foundPositions: { index: number; name: string }[] = [];
      const lowerText = text.toLowerCase();

      validNames.forEach((name) => {
        const lowerName = name.toLowerCase();
        let start = 0;
        let pos: number;
        while ((pos = lowerText.indexOf(lowerName, start)) !== -1) {
          foundPositions.push({ index: pos, name });
          start = pos + lowerName.length;
        }
      });

      if (foundPositions.length > 1) {
        foundPositions.sort((a, b) => a.index - b.index);

        const segments: string[] = [];
        for (let i = 0; i < foundPositions.length; i++) {
          const start = foundPositions[i].index;
          const end = i + 1 < foundPositions.length ? foundPositions[i + 1].index : text.length;
          const seg = text.slice(start, end).trim();
          if (seg) segments.push(seg);
        }
        return segments;
      }
    }
  }

  // 3. Phân tách theo điểm kết thúc của các cụm điểm số
  const matches: { end: number }[] = [];
  SCORE_GLOBAL_REGEX.lastIndex = 0;
  let m: RegExpExecArray | null;

  while ((m = SCORE_GLOBAL_REGEX.exec(text)) !== null) {
    matches.push({ end: m.index + m[0].length });
  }

  if (matches.length > 1) {
    const results: string[] = [];
    let prevEnd = 0;

    for (let i = 0; i < matches.length; i++) {
      const cur = matches[i];
      const segment = text.slice(prevEnd, cur.end).trim();
      if (segment) {
        results.push(segment);
      }
      prevEnd = cur.end;
    }

    // Nếu còn đoạn thừa sau cụm điểm cuối
    const remaining = text.slice(prevEnd).trim();
    if (remaining) {
      results.push(remaining);
    }

    return results;
  }

  return [text];
}

/**
 * Phân tích văn bản nhận dạng giọng nói thành danh sách các mục đọc điểm
 */
export function parseVietnameseVoiceTranscript(
  transcript: string,
  existingRows?: StudentGradeRow[]
): ParsedVoiceItem[] {
  const segments = splitVoiceTranscriptIntoSegments(transcript, existingRows);

  return segments.map((seg, idx) => {
    const res = extractNameAndScore(seg);
    const itemId = `voice-${Date.now()}-${idx}-${Math.random().toString(36).substring(2, 7)}`;

    return {
      id: itemId,
      rawSegment: seg,
      studentName: res.studentName,
      scoreRaw: res.scoreRaw,
      scoreParsed: res.scoreParsed || res.scoreRaw,
      isRecognized: res.isRecognized,
      unclearReason: res.unclearReason
    };
  });
}

/**
 * Đối chiếu danh sách đọc với bảng học sinh hiện có để tạo Bảng Xem Trước (Preview Table).
 * Hỗ trợ cả 2 tình huống:
 * - Trường hợp A: Bảng đã có học sinh (khớp chính xác, trùng tên, gợi ý gần giống, điểm cũ khác điểm mới)
 * - Trường hợp B: Bảng chưa có học sinh (cho phép thêm mới học sinh)
 */
export function buildVoicePreviewRows(
  parsedItems: ParsedVoiceItem[],
  currentRows: StudentGradeRow[]
): VoicePreviewRow[] {
  // Lọc danh sách học sinh hợp lệ hiện có trong bảng (có họ tên)
  const validCurrentRows = currentRows.filter((r) => r.studentName.trim() !== '');

  return parsedItems.map((item, index) => {
    const previewId = `preview-${item.id}-${index}`;

    // 1. Không nhận diện được hoặc thiếu điểm
    if (!item.isRecognized || !item.scoreParsed) {
      return {
        id: previewId,
        studentName: item.studentName || '(Chưa rõ họ tên)',
        targetRowId: null,
        matchedStt: null,
        oldScoreRaw: '',
        newScoreRaw: item.scoreParsed || item.scoreRaw || '',
        scoreNumeric: null,
        status: item.unclearReason === 'Thiếu điểm số' ? 'missing_score' : 'unclear',
        statusMessage: item.unclearReason || 'Chưa nhận diện rõ họ tên và điểm',
        selected: false,
        rawTranscript: item.rawSegment
      };
    }

    // 2. Kiểm tra tính hợp lệ của điểm mới qua validateScore (thang 0-10, tối đa 1 số lẻ)
    const scoreVal = validateScore(item.scoreParsed);
    if (!scoreVal.isValid) {
      return {
        id: previewId,
        studentName: item.studentName,
        targetRowId: null,
        matchedStt: null,
        oldScoreRaw: '',
        newScoreRaw: item.scoreParsed,
        scoreNumeric: null,
        status: 'invalid_score',
        statusMessage: scoreVal.errorMessage || 'Điểm không hợp lệ',
        selected: false,
        rawTranscript: item.rawSegment
      };
    }

    // 3. Trường hợp hỗ trợ tương thích ngược nếu đọc theo STT: "STT 1", "STT 12"
    const sttPrefixMatch = item.studentName.match(/^STT\s+(\d+)$/i);
    if (sttPrefixMatch) {
      const stt = parseInt(sttPrefixMatch[1], 10);
      if (stt >= 1 && stt <= currentRows.length) {
        const targetRow = currentRows[stt - 1];
        const oldScoreRaw = targetRow.scoreRaw.trim();
        const isDiff = oldScoreRaw !== '' && validateScore(oldScoreRaw).numericValue !== scoreVal.numericValue;

        return {
          id: previewId,
          studentName: targetRow.studentName || item.studentName,
          targetRowId: targetRow.id,
          matchedStt: stt,
          oldScoreRaw,
          newScoreRaw: item.scoreParsed,
          scoreNumeric: scoreVal.numericValue,
          status: isDiff ? 'existing_score_diff' : 'valid',
          statusMessage: isDiff
            ? `Điểm cũ khác điểm mới: ${oldScoreRaw} → ${item.scoreParsed}`
            : 'Hợp lệ',
          selected: true,
          rawTranscript: item.rawSegment
        };
      } else {
        return {
          id: previewId,
          studentName: item.studentName,
          targetRowId: null,
          matchedStt: null,
          oldScoreRaw: '',
          newScoreRaw: item.scoreParsed,
          scoreNumeric: scoreVal.numericValue,
          status: 'stt_not_found',
          statusMessage: `STT ${stt} không tồn tại trong danh sách (${currentRows.length} học sinh)`,
          selected: false,
          rawTranscript: item.rawSegment
        };
      }
    }

    // 4. TRƯỜNG HỢP A: Bảng đã có danh sách học sinh của lớp
    if (validCurrentRows.length > 0) {
      const classTargets: ClassStudentTarget[] = validCurrentRows.map((r) => ({
        id: r.id,
        studentId: r.studentId,
        stt: r.stt || currentRows.indexOf(r) + 1,
        name: r.studentName,
        dob: r.dob,
        gender: r.gender,
        currentScore: r.scoreRaw
      }));

      const matchRes = matchRecognizedStudent(item.studentName, item.scoreParsed, classTargets, 'voice');

      // 4.1. Khớp chính xác duy nhất một học sinh
      if (matchRes.status === 'exact_match') {
        const target = matchRes.matchedStudent!;
        return {
          id: previewId,
          studentName: target.studentName,
          targetRowId: target.id,
          matchedStt: target.stt,
          oldScoreRaw: target.oldScoreRaw || '',
          newScoreRaw: item.scoreParsed,
          scoreNumeric: scoreVal.numericValue,
          status: matchRes.hasExistingScoreDiff ? 'existing_score_diff' : 'valid',
          statusMessage: matchRes.statusMessage,
          selected: !matchRes.hasExistingScoreDiff,
          rawTranscript: item.rawSegment
        };
      }

      // 4.2. Trùng họ tên (có từ 2 học sinh cùng tên trở lên)
      if (matchRes.status === 'duplicate_name') {
        return {
          id: previewId,
          studentName: item.studentName,
          targetRowId: null,
          matchedStt: null,
          oldScoreRaw: '',
          newScoreRaw: item.scoreParsed,
          scoreNumeric: scoreVal.numericValue,
          status: 'duplicate_name',
          statusMessage: matchRes.statusMessage,
          selected: false,
          rawTranscript: item.rawSegment,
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
          id: previewId,
          studentName: item.studentName,
          targetRowId: null,
          matchedStt: null,
          oldScoreRaw: '',
          newScoreRaw: item.scoreParsed,
          scoreNumeric: scoreVal.numericValue,
          status: 'approximate_match',
          statusMessage: matchRes.statusMessage,
          selected: false,
          rawTranscript: item.rawSegment,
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
          id: previewId,
          studentName: item.studentName,
          targetRowId: null,
          matchedStt: null,
          oldScoreRaw: '',
          newScoreRaw: item.scoreParsed,
          scoreNumeric: scoreVal.numericValue,
          status: 'new_student',
          statusMessage: matchRes.statusMessage,
          selected: true,
          rawTranscript: item.rawSegment
        };
      }

      // 4.5. Nhận diện không rõ điểm
      if (matchRes.status === 'unclear_score') {
        const target = matchRes.matchedStudent!;
        return {
          id: previewId,
          studentName: target.studentName,
          targetRowId: target.id,
          matchedStt: target.stt,
          oldScoreRaw: target.oldScoreRaw || '',
          newScoreRaw: item.scoreParsed,
          scoreNumeric: scoreVal.numericValue,
          status: item.scoreParsed ? 'invalid_score' : 'missing_score',
          statusMessage: matchRes.statusMessage,
          selected: false,
          rawTranscript: item.rawSegment
        };
      }

      // 4.6. Không tìm thấy trong lớp
      return {
        id: previewId,
        studentName: item.studentName,
        targetRowId: null,
        matchedStt: null,
        oldScoreRaw: '',
        newScoreRaw: item.scoreParsed,
        scoreNumeric: scoreVal.numericValue,
        status: 'not_found',
        statusMessage: matchRes.statusMessage,
        selected: false,
        rawTranscript: item.rawSegment
      };
    }

    // 5. TRƯỜNG HỢP 2 / B: Chế độ tự do (bảng chưa có học sinh) -> Thêm dòng mới
    return {
      id: previewId,
      studentName: item.studentName,
      targetRowId: null,
      matchedStt: null,
      oldScoreRaw: '',
      newScoreRaw: item.scoreParsed,
      scoreNumeric: scoreVal.numericValue,
      status: 'new_student',
      statusMessage: 'Học sinh mới (thêm dòng). Sẽ thêm vào bảng khi xác nhận.',
      selected: true,
      rawTranscript: item.rawSegment
    };
  });
}
