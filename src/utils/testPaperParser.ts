import type {
  StudentGradeRow,
  CandidateScore,
  TestPaperItem,
  DuplicateStudentCandidate,
  RoiBox,
  ScoreConfidence
} from '../types';
import { validateScore } from './gradeValidator';
import { normalizeVietnameseName } from './vietnameseSpeechParser';
import { 
  matchRecognizedStudent, 
  type ClassStudentTarget 
} from '../services/studentNameMatchingService';

export interface ParseTestPaperOptions {
  scoreCropImageSrc?: string;
  roiBox?: RoiBox | null;
  detectionSource?: 'red_ink' | 'blue_ink' | 'score_box' | 'full_text' | 'manual_roi' | 'vision_ai';
  overrideScore?: {
    scoreRaw: string;
    scoreNumeric?: number | null;
    confidence: ScoreConfidence;
    reason?: string;
  };
}

/**
 * Trích xuất Họ và tên học sinh từ văn bản bài kiểm tra
 */
export function extractNameFromTestPaper(
  rawText: string,
  roster: StudentGradeRow[] = []
): { studentName: string; isFound: boolean; confidence: ScoreConfidence } {
  if (!rawText) return { studentName: '', isFound: false, confidence: 'unreadable' };

  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  // 1. Tìm theo các tiền tố phổ biến trong bài kiểm tra
  const namePrefixPatterns = [
    /(?:họ\s*(?:và|v\.)?\s*tên\s*(?:học\s*sinh)?|họ\s*tên|tên\s*học\s*sinh|học\s*sinh)\s*[:;.\-]\s*([^\n\r]+)/i,
    /(?:họ\s*và\s*tên|họ\s*tên)\s*[:;.\-]?\s*$/i // Trường hợp tên ở dòng tiếp theo
  ];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Kiểm tra mẫu có tên trên cùng một dòng
    const match = line.match(namePrefixPatterns[0]);
    if (match && match[1]) {
      let candidate = match[1].trim();

      // Loại bỏ các thông tin đi kèm phía sau như Lớp, Môn, Ngày, SBD...
      candidate = candidate
        .replace(/\s*[-–—|]\s*(?:lớp|môn|ngày|trường|sbd|ms|stt).*$/i, '')
        .replace(/\s+(?:lớp|môn|ngày|trường|sbd|ms|stt)\s*[:;.\-].*$/i, '')
        .replace(/[.,;:_]+$/, '')
        .trim();

      if (/[a-zA-Zà-ỹÀ-Ỹ]/.test(candidate)) {
        const words = candidate.split(/\s+/).filter(Boolean);
        const confidence: ScoreConfidence = words.length >= 2 ? 'confident' : 'needs_review';
        return { studentName: candidate, isFound: true, confidence };
      }
    }

    // Kiểm tra trường hợp nhãn "Họ và tên:" ở dòng này, tên thực tế nằm ở dòng tiếp theo
    if (namePrefixPatterns[1].test(line) && i + 1 < lines.length) {
      let nextLine = lines[i + 1].trim();
      nextLine = nextLine
        .replace(/\s*[-–—|]\s*(?:lớp|môn|ngày|trường|sbd|ms|stt).*$/i, '')
        .replace(/\s+(?:lớp|môn|ngày|trường|sbd|ms|stt)\s*[:;.\-].*$/i, '')
        .trim();

      if (/[a-zA-Zà-ỹÀ-Ỹ]/.test(nextLine) && !nextLine.toLowerCase().includes('lớp') && !nextLine.toLowerCase().includes('môn')) {
        const words = nextLine.split(/\s+/).filter(Boolean);
        const confidence: ScoreConfidence = words.length >= 2 ? 'confident' : 'needs_review';
        return { studentName: nextLine, isFound: true, confidence };
      }
    }
  }

  // 2. Đối chiếu với danh sách học sinh hiện có trong lớp (nếu có roster)
  if (roster.length > 0) {
    for (const student of roster) {
      if (!student.studentName.trim()) continue;
      const studentNorm = normalizeVietnameseName(student.studentName);
      // Tìm xem tên học sinh có xuất hiện nguyên vẹn trong văn bản không
      const textNorm = normalizeVietnameseName(rawText);
      if (textNorm.includes(studentNorm)) {
        return { studentName: student.studentName, isFound: true, confidence: 'confident' };
      }
    }
  }

  return { studentName: '', isFound: false, confidence: 'unreadable' };
}

/**
 * Trích xuất danh sách điểm số ứng viên và xác định điểm tổng của bài kiểm tra
 */
export function extractScoresFromTestPaper(rawText: string): {
  candidateScores: CandidateScore[];
  selectedScore: string;
  isTotalFound: boolean;
  hasAmbiguousScores: boolean;
  confidence: ScoreConfidence;
  reason: string;
} {
  if (!rawText) {
    return {
      candidateScores: [],
      selectedScore: '',
      isTotalFound: false,
      hasAmbiguousScores: false,
      confidence: 'unreadable',
      reason: 'Văn bản trống'
    };
  }

  const lines = rawText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const candidates: CandidateScore[] = [];

  // Mẫu nhận diện điểm tổng chính thức
  const totalScorePrefixRegex = /(?:tổng\s*điểm|điểm\s*tổng|điểm\s*bài\s*(?:thi|kiểm\s*tra)|điểm\s*số|đ\s*i\s*ể\s*m|điểm)\s*[:;.\-]?\s*([0-9]+[.,]?[0-9]?)(?=[^\d]|$)/i;

  // Mẫu nhận diện điểm từng câu hỏi (Câu 1: 2đ, Bài 1: 1.5 điểm...)
  const questionScoreRegex = /(?:câu|bài)\s*\d+[^:]*[:;.\-]?\s*\(?([0-9]+[.,]?[0-9]?)\s*(?:đ|điểm)\)?/i;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Bỏ qua dòng ngày tháng năm: ví dụ "15/10/2024" hoặc "ngày 20 tháng 10"
    if (/\b\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}\b/.test(line) || /ngày\s+\d+\s+tháng\s+\d+/i.test(line)) {
      continue;
    }

    // 1. Kiểm tra điểm tổng có tiền tố "Điểm:", "ĐIỂM", "Tổng điểm:"
    const totalMatch = line.match(totalScorePrefixRegex);
    if (totalMatch && totalMatch[1]) {
      const val = totalMatch[1].replace(',', '.');
      const num = parseFloat(val);
      if (!isNaN(num) && num >= 0 && num <= 10) {
        candidates.push({
          value: totalMatch[1],
          numeric: num,
          context: line,
          isLikelyTotal: true
        });
      }
    }

    // 2. Kiểm tra ô Điểm dạng bảng (Dòng trước là "ĐIỂM", dòng sau là con số)
    if (/^(?:điểm|đ\s*i\s*ể\s*m|điểm\s*số)\s*[:;.\-]?$/i.test(line) && i + 1 < lines.length) {
      const nextLine = lines[i + 1].trim();
      const numMatch = nextLine.match(/^([0-9]+[.,]?[0-9]?)(?=[^\d]|$)/);
      if (numMatch) {
        const val = numMatch[1].replace(',', '.');
        const num = parseFloat(val);
        if (!isNaN(num) && num >= 0 && num <= 10) {
          candidates.push({
            value: numMatch[1],
            numeric: num,
            context: `Ô Điểm: ${numMatch[1]}`,
            isLikelyTotal: true
          });
        }
      }
    }

    // 3. Kiểm tra điểm từng câu hỏi (Câu 1: 2đ, Câu 2: 1.5...)
    const qMatch = line.match(questionScoreRegex);
    if (qMatch && qMatch[1]) {
      const val = qMatch[1].replace(',', '.');
      const num = parseFloat(val);
      if (!isNaN(num) && num >= 0 && num <= 10) {
        candidates.push({
          value: qMatch[1],
          numeric: num,
          context: line,
          isLikelyTotal: false
        });
      }
    } else {
      // Dạng câu/bài không có chữ đ: ví dụ "Câu 1: 3.5"
      const qGeneralMatch = line.match(/(?:câu|bài)\s*\d+[^:]*[:;.\-]?\s*\(?([0-9]+[.,]?[0-9]?)/i);
      if (qGeneralMatch && qGeneralMatch[1]) {
        const val = qGeneralMatch[1].replace(',', '.');
        const num = parseFloat(val);
        if (!isNaN(num) && num >= 0 && num <= 10) {
          candidates.push({
            value: qGeneralMatch[1],
            numeric: num,
            context: line,
            isLikelyTotal: false
          });
        }
      }
    }

    // 4. Kiểm tra điểm được khoanh tròn hoặc trong ngoặc: ví dụ (8.5) hoặc [9]
    const bracketMatch = line.match(/(?:^|[^\d])[\(\[\{]\s*([0-9]+[.,]?[0-9]?)\s*[\)\]\}](?:[^\d]|$)/);
    if (bracketMatch && bracketMatch[1] && !line.toLowerCase().includes('câu') && !line.toLowerCase().includes('bài')) {
      const val = bracketMatch[1].replace(',', '.');
      const num = parseFloat(val);
      if (!isNaN(num) && num >= 0 && num <= 10) {
        candidates.push({
          value: bracketMatch[1],
          numeric: num,
          context: `Điểm trong ngoặc/khoanh tròn: ${bracketMatch[1]}`,
          isLikelyTotal: true
        });
      }
    }

    // 5. Kiểm tra dòng chỉ là một con số đơn lẻ (ví dụ vùng cắt điểm hoặc điểm ghi góc bài)
    const standaloneMatch = line.match(/^[\(\[\{]?\s*([0-9]+[.,]?[0-9]?)\s*[\)\]\}]?$/);
    if (standaloneMatch && standaloneMatch[1]) {
      const val = standaloneMatch[1].replace(',', '.');
      const num = parseFloat(val);
      if (!isNaN(num) && num >= 0 && num <= 10) {
        candidates.push({
          value: standaloneMatch[1],
          numeric: num,
          context: line,
          isLikelyTotal: true
        });
      }
    }

    // 6. Quét các con số rời trong khoảng 0-10 trong dòng để phát hiện nguy cơ nhiều số gây nhầm lẫn
    const numberMatches = line.matchAll(/\b([0-9]+[.,]?[0-9]?)\b/g);
    for (const match of numberMatches) {
      const valStr = match[1];
      const val = valStr.replace(',', '.');
      const num = parseFloat(val);
      if (!isNaN(num) && num >= 0 && num <= 10) {
        const alreadyInLine = candidates.some((c) => c.value === valStr && c.context === line);
        if (!alreadyInLine) {
          candidates.push({
            value: valStr,
            numeric: num,
            context: line,
            isLikelyTotal: false
          });
        }
      }
    }

    // 7. Hỗ trợ phục hồi số thiếu dấu phẩy (ví dụ: dòng có "Điểm: 95" hoặc "95" đơn lẻ)
    const missingCommaMatch = line.match(/(?:điểm|tổng)?[:;\s]*\b([1-9])([05])\b/i);
    if (missingCommaMatch && !candidates.some((c) => c.isLikelyTotal)) {
      const intPart = missingCommaMatch[1];
      const fracPart = missingCommaMatch[2];
      const inferredVal = `${intPart},${fracPart}`;
      const inferredNum = parseFloat(`${intPart}.${fracPart}`);
      candidates.push({
        value: inferredVal,
        numeric: inferredNum,
        context: `Suy luận từ "${intPart}${fracPart}": ${line}`,
        isLikelyTotal: true
      });
    }
  }

  // Lọc bớt các ứng viên trùng giá trị và cùng là điểm tổng
  const uniqueCandidates: CandidateScore[] = [];
  const seenKeys = new Set<string>();

  for (const c of candidates) {
    const key = `${c.value}_${c.isLikelyTotal}`;
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      uniqueCandidates.push(c);
    }
  }

  // 1. Kiểm tra xem có điểm tổng được ghi nhãn rõ ràng (Điểm:, ĐIỂM, Tổng điểm...) không
  const labeledTotalCandidates = uniqueCandidates.filter(
    (c) =>
      c.isLikelyTotal &&
      (c.context.toLowerCase().includes('điểm') ||
        c.context.toLowerCase().includes('tổng') ||
        c.context.includes('ĐIỂM'))
  );

  if (labeledTotalCandidates.length === 1) {
    const selected = labeledTotalCandidates[0].value;
    const isHeuristic = labeledTotalCandidates[0].context.includes('Suy luận');
    return {
      candidateScores: uniqueCandidates,
      selectedScore: selected,
      isTotalFound: true,
      hasAmbiguousScores: false,
      confidence: isHeuristic ? 'needs_review' : 'confident',
      reason: isHeuristic
        ? `Tự động suy luận ${selected} từ số thiếu dấu phẩy (Cần kiểm tra)`
        : `Tìm thấy điểm tổng có nhãn rõ ràng: ${selected}`
    };
  }

  if (labeledTotalCandidates.length > 1) {
    // Có nhiều số đều được ghi nhãn là điểm tổng -> Yêu cầu giáo viên chọn
    return {
      candidateScores: uniqueCandidates,
      selectedScore: '',
      isTotalFound: false,
      hasAmbiguousScores: true,
      confidence: 'needs_review',
      reason: 'Có nhiều số ghi nhãn điểm tổng - Vui lòng bấm chọn điểm đúng'
    };
  }

  // 2. Không có nhãn điểm tổng rõ ràng:
  // Nếu chỉ có duy nhất 1 số trong toàn bộ văn bản (ví dụ vùng cắt điểm hoặc điểm khoanh tròn duy nhất)
  if (uniqueCandidates.length === 1) {
    const selected = uniqueCandidates[0].value;
    return {
      candidateScores: uniqueCandidates,
      selectedScore: selected,
      isTotalFound: true,
      hasAmbiguousScores: false,
      confidence: 'confident',
      reason: `Số duy nhất tìm thấy: ${selected}`
    };
  }

  // 3. Nếu có nhiều số mà không có nhãn điểm tổng rõ ràng -> Yêu cầu giáo viên chọn thủ công
  if (uniqueCandidates.length > 1) {
    return {
      candidateScores: uniqueCandidates,
      selectedScore: '',
      isTotalFound: false,
      hasAmbiguousScores: true,
      confidence: 'needs_review',
      reason: 'Có nhiều số trong bài nhưng chưa xác định được điểm tổng'
    };
  }

  return {
    candidateScores: [],
    selectedScore: '',
    isTotalFound: false,
    hasAmbiguousScores: false,
    confidence: 'unreadable',
    reason: 'Không tìm thấy số điểm nào trong bài'
  };
}

/**
 * Phân tích toàn bộ văn bản của một bài kiểm tra đã quét
 */
export function parseTestPaperText(
  rawText: string,
  fileId: string,
  fileName: string,
  imageSrc: string,
  currentRoster: StudentGradeRow[] = [],
  options?: ParseTestPaperOptions
): TestPaperItem {
  let { studentName, isFound: isNameFound, confidence: nameConfidence } = extractNameFromTestPaper(rawText, currentRoster);
  
  // Trích xuất điểm từ văn bản OCR hoặc nhận diện nâng cao từ options
  let selectedScore = '';
  let candidateScores: CandidateScore[] = [];
  let hasAmbiguousScores = false;
  let scoreConfidence: ScoreConfidence = 'unreadable';
  let scoreConfidenceReason = '';

  if (options?.overrideScore && options.overrideScore.scoreRaw) {
    selectedScore = options.overrideScore.scoreRaw;
    scoreConfidence = options.overrideScore.confidence;
    scoreConfidenceReason = options.overrideScore.reason || 'Nhận diện từ vùng điểm chuyên biệt';
    const valRes = validateScore(selectedScore);
    candidateScores = [
      {
        value: selectedScore,
        numeric: valRes.numericValue,
        context: scoreConfidenceReason,
        isLikelyTotal: true
      }
    ];
  } else {
    const scoreRes = extractScoresFromTestPaper(rawText);
    selectedScore = scoreRes.selectedScore;
    candidateScores = scoreRes.candidateScores;
    hasAmbiguousScores = scoreRes.hasAmbiguousScores;
    scoreConfidence = scoreRes.confidence;
    scoreConfidenceReason = scoreRes.reason;
  }

  // Khởi tạo các trạng thái mặc định
  let status: TestPaperItem['status'] = 'valid';
  let statusMessage = 'Hợp lệ';
  let targetRowId: string | null = null;
  let matchedStt: number | null = null;
  let scoreNumeric: number | null = null;
  let candidates: DuplicateStudentCandidate[] | undefined = undefined;

  // 1. Kiểm tra họ tên
  if (!isNameFound || !studentName.trim()) {
    status = 'unclear';
    statusMessage = 'Chưa nhận diện được họ tên học sinh - Hãy chọn từ danh sách';
  }

  // 2. Kiểm tra điểm số
  if (!selectedScore) {
    if (candidateScores.length > 0) {
      status = 'unclear';
      statusMessage = 'Nhiều điểm nghi vấn - Vui lòng chọn điểm tổng';
    } else if (status !== 'unclear') {
      status = 'missing_score';
      statusMessage = 'Thiếu điểm số';
    }
    scoreConfidence = 'unreadable';
  } else {
    const valRes = validateScore(selectedScore);
    if (!valRes.isValid) {
      status = 'invalid_score';
      statusMessage = valRes.errorMessage || 'Điểm số không hợp lệ';
      scoreConfidence = 'unreadable';
    } else {
      scoreNumeric = valRes.numericValue;
      if (hasAmbiguousScores && status !== 'unclear') {
        status = 'unclear';
        statusMessage = 'Có nhiều số trong bài - Vui lòng kiểm tra lại điểm tổng';
      }
    }
  }

  // Nếu điểm ở trạng thái needs_review thì không được coi là hoàn toàn valid ngay
  if (scoreConfidence === 'needs_review' && status === 'valid') {
    status = 'unclear';
    statusMessage = scoreConfidenceReason || 'Cần kiểm tra lại điểm số';
  }

  // 3. Đối chiếu với danh sách học sinh hiện có trong lớp qua studentNameMatchingService
  if (studentName.trim() && status !== 'invalid_score') {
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

      const matchRes = matchRecognizedStudent(studentName, selectedScore, classTargets, 'ocr');

      if (matchRes.status === 'exact_match') {
        const target = matchRes.matchedStudent!;
        targetRowId = target.id;
        matchedStt = target.stt;
        studentName = target.studentName;
        const oldScore = target.oldScoreRaw || '';
        const isDiff = matchRes.hasExistingScoreDiff;

        if (isDiff && selectedScore) {
          status = 'existing_score_diff';
          statusMessage = `Điểm cũ khác điểm mới: ${oldScore} → ${selectedScore} (cần xác nhận ghi đè)`;
        } else if (status !== 'unclear' && status !== 'missing_score') {
          status = 'valid';
          statusMessage = `Khớp STT ${matchedStt} - ${target.studentName}`;
        }
      } else if (matchRes.status === 'duplicate_name') {
        status = 'duplicate_name';
        statusMessage = matchRes.statusMessage;
        candidates = matchRes.candidates.map((c) => ({
          rowId: c.id,
          stt: c.stt,
          studentName: c.studentName,
          oldScoreRaw: c.oldScoreRaw || '',
          dob: c.dob,
          studentId: c.studentId
        }));
      } else if (matchRes.status === 'approximate_match') {
        status = 'approximate_match';
        statusMessage = matchRes.statusMessage;
        candidates = matchRes.candidates.map((c) => ({
          rowId: c.id,
          stt: c.stt,
          studentName: c.studentName,
          oldScoreRaw: c.oldScoreRaw || '',
          dob: c.dob,
          studentId: c.studentId,
          matchScore: c.matchScore,
          reason: c.reason
        }));
      } else if (matchRes.status === 'unclear_score') {
        const target = matchRes.matchedStudent!;
        targetRowId = target.id;
        matchedStt = target.stt;
        studentName = target.studentName;
        status = selectedScore ? 'invalid_score' : 'missing_score';
        statusMessage = matchRes.statusMessage;
      } else if (matchRes.status === 'free_input') {
        status = 'new_student';
        statusMessage = matchRes.statusMessage;
      } else {
        status = 'not_found';
        statusMessage = matchRes.statusMessage;
      }
    } else {
      // Tên chưa có trong bảng (chế độ tự do)
      if (status !== 'unclear' && status !== 'missing_score') {
        status = 'new_student';
        statusMessage = 'Chưa có trong bảng (sẽ thêm dòng mới khi xác nhận)';
      }
    }
  }

  // NGUYÊN TẮC AN TOÀN TUYỆT ĐỐI:
  // Chỉ tự động chọn (selected: true) khi CẢ điểm số VÀ họ tên đều tự tin (status === 'valid' hoặc 'new_student')
  // VÀ scoreConfidence === 'confident'.
  // Tuyệt đối KHÔNG tự động chọn khi status là 'unclear', 'missing_score', 'duplicate_name', hoặc scoreConfidence !== 'confident'.
  const isSafeToAutoSelect =
    (status === 'valid' || status === 'new_student') &&
    scoreConfidence === 'confident' &&
    nameConfidence === 'confident';

  return {
    id: `test-paper-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    fileId,
    fileName,
    imageSrc,
    studentName,
    scoreRaw: selectedScore,
    scoreNumeric,
    status,
    statusMessage,
    selected: isSafeToAutoSelect,
    candidateScores,
    targetRowId,
    matchedStt,
    rawText,
    candidates,
    roiBox: options?.roiBox || null,
    scoreConfidence,
    scoreConfidenceReason,
    scoreCropImageSrc: options?.scoreCropImageSrc,
    nameConfidence,
    detectionSource: options?.detectionSource || 'full_text'
  };
}

/**
 * Kiểm tra các học sinh bị trùng lặp trong đợt quét hàng loạt nhiều bài kiểm tra
 */
export function checkDuplicateStudentsInBatch(items: TestPaperItem[]): TestPaperItem[] {
  // Gom nhóm theo tên đã chuẩn hóa
  const nameMap = new Map<string, TestPaperItem[]>();

  for (const it of items) {
    const norm = normalizeVietnameseName(it.studentName);
    if (!norm) continue;
    if (!nameMap.has(norm)) {
      nameMap.set(norm, []);
    }
    nameMap.get(norm)!.push(it);
  }

  return items.map((item) => {
    const norm = normalizeVietnameseName(item.studentName);
    if (!norm) return item;

    const group = nameMap.get(norm) || [];
    if (group.length > 1) {
      const otherFileNames = group
        .filter((g) => g.id !== item.id)
        .map((g) => g.fileName);

      return {
        ...item,
        isDuplicateInBatch: true,
        duplicateFileNames: otherFileNames,
        status: item.status === 'valid' ? 'unclear' : item.status,
        selected: false,
        statusMessage: `Trùng học sinh (xuất hiện trong: ${otherFileNames.join(', ')})`
      };
    }

    return {
      ...item,
      isDuplicateInBatch: false,
      duplicateFileNames: []
    };
  });
}

/**
 * Cắt vùng ảnh (Region of Interest) sử dụng HTML Canvas
 */
export function cropImageCanvas(
  imageSrc: string,
  roi: RoiBox,
  rotationDeg: number = 0
): Promise<string> {
  const normalizedDeg = ((rotationDeg % 360) + 360) % 360;

  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      // 1. Tạo canvas gốc xoay nếu có xoay
      const fullCanvas = document.createElement('canvas');
      const is90or270 = normalizedDeg === 90 || normalizedDeg === 270;
      fullCanvas.width = is90or270 ? img.height : img.width;
      fullCanvas.height = is90or270 ? img.width : img.height;

      const fullCtx = fullCanvas.getContext('2d');
      if (!fullCtx) {
        resolve(imageSrc);
        return;
      }

      if (normalizedDeg !== 0) {
        const rads = (normalizedDeg * Math.PI) / 180;
        fullCtx.translate(fullCanvas.width / 2, fullCanvas.height / 2);
        fullCtx.rotate(rads);
        fullCtx.drawImage(img, -img.width / 2, -img.height / 2);
      } else {
        fullCtx.drawImage(img, 0, 0);
      }

      // 2. Tạo canvas cắt vùng chọn
      const cropCanvas = document.createElement('canvas');
      const cropWidth = Math.max(10, Math.min(roi.width, fullCanvas.width - roi.x));
      const cropHeight = Math.max(10, Math.min(roi.height, fullCanvas.height - roi.y));
      cropCanvas.width = cropWidth;
      cropCanvas.height = cropHeight;

      const cropCtx = cropCanvas.getContext('2d');
      if (!cropCtx) {
        resolve(imageSrc);
        return;
      }

      cropCtx.drawImage(
        fullCanvas,
        Math.max(0, roi.x),
        Math.max(0, roi.y),
        cropWidth,
        cropHeight,
        0,
        0,
        cropWidth,
        cropHeight
      );

      // Tăng tương phản nhẹ cho vùng cắt để OCR chữ/số rõ nét hơn
      try {
        const imgData = cropCtx.getImageData(0, 0, cropWidth, cropHeight);
        const data = imgData.data;
        for (let i = 0; i < data.length; i += 4) {
          const gray = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
          const contrast = Math.min(255, Math.max(0, 1.35 * (gray - 128) + 128));
          data[i] = contrast;
          data[i + 1] = contrast;
          data[i + 2] = contrast;
        }
        cropCtx.putImageData(imgData, 0, 0);
      } catch {
        // Bỏ qua nếu lỗi pixel context bảo mật
      }

      resolve(cropCanvas.toDataURL('image/jpeg', 0.95));
    };
    img.onerror = () => reject(new Error('Không thể tải ảnh để cắt'));
    img.src = imageSrc;
  });
}
