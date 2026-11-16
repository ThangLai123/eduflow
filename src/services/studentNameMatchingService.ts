/**
 * EDUFLOW - B1.4.2 & B1.4.3
 * Dịch vụ Chuẩn hóa Nhận diện & Ánh xạ Học sinh dùng chung cho:
 * 1. Nhập điểm bằng Giọng nói (Voice Recognition)
 * 2. Nhập điểm bằng Ảnh (OCR)
 * 3. Tái sử dụng cho Import Excel
 *
 * Nguyên tắc:
 * - Chuẩn hóa Unicode NFC, khoảng trắng, chữ hoa/thường.
 * - Khớp chính xác duy nhất: tự động ánh xạ với UUID của học sinh.
 * - Học sinh trùng họ tên (2 hoặc nhiều em cùng tên): Đánh dấu 'duplicate_name',
 *   hiển thị STT và Ngày sinh (DOB), KHÔNG tự động gán hoặc chọn trước.
 * - Nhận diện gần đúng (sai dấu OCR, lệch ký tự): Đề xuất gợi ý, KHÔNG tự ý gán điểm.
 * - Không tìm thấy: Báo rõ 'not_found', không tự ý thêm học sinh lên Supabase.
 * - Điểm không rõ: Đánh dấu 'unclear_score', giữ nguyên tên, cho phép nhập tay.
 */

export type MatchSource = 'voice' | 'ocr' | 'excel';

export type MatchStatus =
  | 'exact_match'        // Khớp chính xác 1 học sinh duy nhất trong lớp (tự động ánh xạ)
  | 'duplicate_name'     // Trùng họ tên (có từ 2 học sinh cùng tên trong lớp) -> Bắt buộc xác nhận
  | 'approximate_match'  // Gần giống (sai dấu OCR, lệch 1-2 ký tự) -> Gợi ý, cần xác nhận
  | 'not_found'          // Không tìm thấy học sinh trong danh sách lớp
  | 'unclear_score'      // Điểm số không nhận diện được hoặc chưa rõ
  | 'free_input';        // Chế độ tự do (không chọn lớp)

export interface ClassStudentTarget {
  id: string;            // ID hàng hoặc ID học sinh
  studentId?: string;    // UUID của class_students trên Supabase
  stt: number;           // Số thứ tự trong danh sách lớp
  name: string;          // Họ và tên học sinh
  dob?: string;          // Ngày sinh (dd/mm/yyyy)
  gender?: string;       // Giới tính
  currentScore?: string; // Điểm hiện tại trong bảng (nếu có)
}

export interface MatchCandidate {
  id: string;
  studentId?: string;
  stt: number;
  studentName: string;
  dob?: string;
  gender?: string;
  oldScoreRaw?: string;
  matchScore: number;    // Độ tương đồng từ 0 đến 1.0
  reason?: string;
}

export interface MatchResult {
  id: string;
  rawName: string;
  rawScore: string;
  source: MatchSource;
  status: MatchStatus;
  statusMessage: string;
  matchedStudent: MatchCandidate | null;
  candidates: MatchCandidate[];
  requiresConfirmation: boolean;
  hasExistingScoreDiff?: boolean;
  existingScore?: string;
  scoreWarning?: string;
}

/**
 * Chuẩn hóa họ tên tiếng Việt:
 * - Chuẩn Unicode NFC (tránh lỗi lệch tổ hợp ký tự)
 * - Chuyển chữ thường
 * - Xóa ký tự phân cách rác: .,;:!?-_"'/
 * - Gom cụm khoảng trắng liên tiếp
 */
export function normalizeVietnameseName(name: string): string {
  if (!name) return '';
  return name
    .normalize('NFC')
    .toLowerCase()
    .replace(/[.,;:!?'"/\-_\\()[\]{}]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Chuyển đổi bỏ toàn bộ dấu thanh và dấu mũ tiếng Việt để so sánh gần đúng
 */
export function removeVietnameseTones(str: string): string {
  if (!str) return '';
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .normalize('NFC')
    .toLowerCase()
    .trim();
}

/**
 * Tính khoảng cách Levenshtein giữa 2 chuỗi
 */
export function levenshteinDistance(a: string, b: string): number {
  const an = a ? a.length : 0;
  const bn = b ? b.length : 0;
  if (an === 0) return bn;
  if (bn === 0) return an;

  const matrix = Array.from({ length: bn + 1 }, () => new Array(an + 1).fill(0));

  for (let i = 0; i <= an; i++) matrix[0][i] = i;
  for (let j = 0; j <= bn; j++) matrix[j][0] = j;

  for (let j = 1; j <= bn; j++) {
    for (let i = 1; i <= an; i++) {
      if (a[i - 1] === b[j - 1]) {
        matrix[j][i] = matrix[j - 1][i - 1];
      } else {
        matrix[j][i] = Math.min(
          matrix[j - 1][i] + 1,     // deletion
          matrix[j][i - 1] + 1,     // insertion
          matrix[j - 1][i - 1] + 1  // substitution
        );
      }
    }
  }

  return matrix[bn][an];
}

/**
 * Tính điểm tương đồng họ tên tiếng Việt (0 đến 1.0)
 */
export function calculateNameSimilarity(nameA: string, nameB: string): number {
  const normA = normalizeVietnameseName(nameA);
  const normB = normalizeVietnameseName(nameB);

  // 1. Trùng tuyệt đối
  if (normA === normB) return 1.0;
  if (!normA || !normB) return 0;

  // 2. Trùng toàn bộ ký tự khi bỏ dấu (chỉ lệch dấu thanh hoặc dấu mũ)
  // Ví dụ: "Nguyễn Vãn An" vs "Nguyễn Văn An"
  const toneLessA = removeVietnameseTones(normA);
  const toneLessB = removeVietnameseTones(normB);
  if (toneLessA === toneLessB) {
    return 0.95;
  }

  // 3. Tính khoảng cách Levenshtein
  const maxLen = Math.max(normA.length, normB.length);
  const dist = levenshteinDistance(normA, normB);
  let score = 1 - dist / maxLen;

  // 4. Ưu tiên kiểm tra tên chính (từ cuối cùng) và họ (từ đầu tiên)
  const tokensA = normA.split(' ');
  const tokensB = normB.split(' ');

  const givenNameA = tokensA[tokensA.length - 1] || '';
  const givenNameB = tokensB[tokensB.length - 1] || '';

  const lastNameA = tokensA[0] || '';
  const lastNameB = tokensB[0] || '';

  const toneLessGivenA = removeVietnameseTones(givenNameA);
  const toneLessGivenB = removeVietnameseTones(givenNameB);

  if (givenNameA === givenNameB && lastNameA === lastNameB) {
    // Cùng họ và cùng tên chính, chỉ lệch từ đệm nhẹ
    score = Math.max(score, 0.88);
  } else if (givenNameA === givenNameB || toneLessGivenA === toneLessGivenB) {
    score = Math.max(score, 0.75);
  } else if (levenshteinDistance(toneLessGivenA, toneLessGivenB) > 1) {
    // Khác hẳn tên gọi chính (ví dụ "An" vs "Đức", "Bình" vs "Hùng") -> Tuyệt đối không nhầm lẫn
    score = Math.min(score, 0.40);
  }

  return Number(Math.max(0, Math.min(1, score)).toFixed(2));
}

/**
 * Kiểm tra xem tên gọi chính (từ cuối cùng) của 2 họ tên có tương đồng hay không
 */
export function isGivenNameSimilar(nameA: string, nameB: string): boolean {
  const normA = normalizeVietnameseName(nameA);
  const normB = normalizeVietnameseName(nameB);
  if (!normA || !normB) return false;
  const tokensA = normA.split(' ');
  const tokensB = normB.split(' ');
  const givenA = tokensA[tokensA.length - 1] || '';
  const givenB = tokensB[tokensB.length - 1] || '';

  if (givenA === givenB) return true;
  const toneLessA = removeVietnameseTones(givenA);
  const toneLessB = removeVietnameseTones(givenB);
  if (toneLessA === toneLessB) return true;
  return levenshteinDistance(toneLessA, toneLessB) <= 1;
}

/**
 * Kiểm tra xem chuỗi điểm số có rõ ràng hay không
 */
export function isScoreRecognized(scoreRaw: string | undefined | null): boolean {
  if (scoreRaw === undefined || scoreRaw === null) return false;
  const trimmed = String(scoreRaw).trim();
  if (!trimmed) return false;

  // Hỗ trợ điểm số: 8, 8.5, 8,5, 10, 0, 7.25, hoặc nhận xét
  const normalizedNum = trimmed.replace(',', '.');
  const num = Number(normalizedNum);

  if (!isNaN(num) && num >= 0 && num <= 10) {
    return true;
  }

  // Hỗ trợ các từ nhận xét phổ biến: Đạt, Chưa đạt, Miễn, Tốt...
  const lower = trimmed.toLowerCase();
  const validRemarks = ['đạt', 'chưa đạt', 'dat', 'chua dat', 'hoàn thành', 'tốt', 'miễn'];
  if (validRemarks.some(r => lower.includes(r))) {
    return true;
  }

  return false;
}

/**
 * ÁNH XẠ 1 MỤC NHẬN DIỆN VỚI DANH SÁCH LỚP HỌC
 * Tuân thủ đúng các quy tắc trong Section IV
 */
export function matchRecognizedStudent(
  rawName: string,
  rawScore: string,
  classStudents: ClassStudentTarget[],
  source: MatchSource = 'voice'
): MatchResult {
  const cleanName = rawName ? rawName.trim() : '';
  const cleanScore = rawScore ? rawScore.trim() : '';
  const resultId = `match-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  // 1. Trường hợp chế độ nhập trực tiếp (Không có danh sách lớp)
  if (!classStudents || classStudents.length === 0) {
    return {
      id: resultId,
      rawName: cleanName,
      rawScore: cleanScore,
      source,
      status: 'free_input',
      statusMessage: 'Chế độ nhập trực tiếp (không chọn lớp)',
      matchedStudent: null,
      candidates: [],
      requiresConfirmation: false
    };
  }

  // 2. Kiểm tra nếu họ tên trống
  if (!cleanName) {
    return {
      id: resultId,
      rawName: '',
      rawScore: cleanScore,
      source,
      status: 'not_found',
      statusMessage: 'Chưa có thông tin họ tên học sinh',
      matchedStudent: null,
      candidates: [],
      requiresConfirmation: true
    };
  }

  const scoreOk = isScoreRecognized(cleanScore);
  const normInput = normalizeVietnameseName(cleanName);

  // 3. Tìm các học sinh KHỚP CHÍNH XÁC họ tên (chuẩn hóa Unicode, hoa/thường, khoảng trắng)
  const exactMatches = classStudents.filter(
    (st) => normalizeVietnameseName(st.name) === normInput
  );

  // ============================================================================
  // TRƯỜNG HỢP 1: Khớp chính xác DUY NHẤT một học sinh
  // ============================================================================
  if (exactMatches.length === 1) {
    const target = exactMatches[0];
    const candidate: MatchCandidate = {
      id: target.id,
      studentId: target.studentId,
      stt: target.stt,
      studentName: target.name,
      dob: target.dob,
      gender: target.gender,
      oldScoreRaw: target.currentScore,
      matchScore: 1.0,
      reason: 'Khớp chính xác họ tên'
    };

    // Kiểm tra học sinh này đã có điểm nhập trước đó chưa
    const hasExistingScore = !!(target.currentScore && target.currentScore.trim());
    const hasScoreDiff = hasExistingScore && target.currentScore?.trim() !== cleanScore;

    if (!scoreOk) {
      return {
        id: resultId,
        rawName: cleanName,
        rawScore: cleanScore,
        source,
        status: 'unclear_score',
        statusMessage: `Đã tìm thấy học sinh (STT ${target.stt} - ${target.name}), nhưng điểm số "${cleanScore || 'trống'}" chưa rõ ràng. Thầy/Cô vui lòng nhập lại điểm.`,
        matchedStudent: candidate,
        candidates: [candidate],
        requiresConfirmation: true,
        hasExistingScoreDiff: false,
        existingScore: target.currentScore
      };
    }

    return {
      id: resultId,
      rawName: cleanName,
      rawScore: cleanScore,
      source,
      status: 'exact_match',
      statusMessage: hasScoreDiff
        ? `Điểm cũ khác điểm mới: ${target.currentScore} → ${cleanScore} (Khớp STT ${target.stt} - ${target.name})`
        : `Khớp chính xác: STT ${target.stt} - ${target.name}`,
      matchedStudent: candidate,
      candidates: [candidate],
      requiresConfirmation: hasScoreDiff, // Nếu điểm khác thì cần xác nhận ghi đè
      hasExistingScoreDiff: hasScoreDiff,
      existingScore: target.currentScore,
      scoreWarning: hasScoreDiff ? `Điểm cũ: ${target.currentScore} → Điểm mới: ${cleanScore}` : undefined
    };
  }

  // ============================================================================
  // TRƯỜNG HỢP 4: Có TỪ 2 HỌC SINH TRÙNG HỌ TÊN HOÀN TOÀN TRONG LỚP
  // ============================================================================
  if (exactMatches.length > 1) {
    const candidates: MatchCandidate[] = exactMatches.map((st) => ({
      id: st.id,
      studentId: st.studentId,
      stt: st.stt,
      studentName: st.name,
      dob: st.dob,
      gender: st.gender,
      oldScoreRaw: st.currentScore,
      matchScore: 1.0,
      reason: `STT ${sttWithDob(st)}`
    }));

    const descList = candidates.map((c) => `STT ${c.stt}${c.dob ? ` (${c.dob})` : ''}`).join(', ');

    return {
      id: resultId,
      rawName: cleanName,
      rawScore: cleanScore,
      source,
      status: 'duplicate_name',
      statusMessage: `Trùng họ tên: có ${exactMatches.length} học sinh "${cleanName}" trong lớp (${descList}). Vui lòng chọn chính xác học sinh để gán điểm.`,
      matchedStudent: null, // Tuyệt đối KHÔNG tự ý chọn học sinh đầu tiên
      candidates,
      requiresConfirmation: true,
      hasExistingScoreDiff: false
    };
  }

  // ============================================================================
  // TRƯỜNG HỢP 3: Nhận diện gần đúng (sai dấu OCR hoặc tương đồng cao)
  // ============================================================================
  const approximateCandidates: MatchCandidate[] = [];

  classStudents.forEach((st) => {
    // Với nguồn Giọng nói: Nếu tên gọi chính khác dấu (ví dụ "Ánh" vs "Anh"), đây là 2 người khác nhau
    if (source === 'voice') {
      const tokensClean = cleanName.trim().split(/\s+/);
      const tokensSt = st.name.trim().split(/\s+/);
      const givenClean = tokensClean[tokensClean.length - 1]?.toLowerCase();
      const givenSt = tokensSt[tokensSt.length - 1]?.toLowerCase();
      if (givenClean && givenSt && givenClean !== givenSt) {
        return;
      }
    }

    const sim = calculateNameSimilarity(cleanName, st.name);
    // Ngưỡng đề xuất: Tương đồng từ 0.75 trở lên hoặc trùng khi bỏ dấu
    if (sim >= 0.75) {
      approximateCandidates.push({
        id: st.id,
        studentId: st.studentId,
        stt: st.stt,
        studentName: st.name,
        dob: st.dob,
        gender: st.gender,
        oldScoreRaw: st.currentScore,
        matchScore: sim,
        reason: `Tương đồng ${Math.round(sim * 100)}% với STT ${st.stt} - ${st.name}`
      });
    }
  });

  // Sắp xếp độ tương đồng giảm dần
  approximateCandidates.sort((a, b) => b.matchScore - a.matchScore);

  if (approximateCandidates.length > 0) {
    const top = approximateCandidates[0];
    return {
      id: resultId,
      rawName: cleanName,
      rawScore: cleanScore,
      source,
      status: 'approximate_match',
      statusMessage: `Gần giống STT ${top.stt} - ${top.studentName} (${Math.round(top.matchScore * 100)}%). Thầy/Cô vui lòng xác nhận đúng học sinh.`,
      matchedStudent: null, // Không âm thầm gán điểm
      candidates: approximateCandidates.slice(0, 4), // Tối đa 4 gợi ý gần nhất
      requiresConfirmation: true,
      hasExistingScoreDiff: false
    };
  }

  // ============================================================================
  // TRƯỜNG HỢP 5: Không tìm thấy học sinh trong danh sách lớp / Chế độ tự do
  // ============================================================================
  const isClassList = classStudents.some((s) => !!s.studentId);
  if (!isClassList) {
    return {
      id: resultId,
      rawName: cleanName,
      rawScore: cleanScore,
      source,
      status: 'free_input',
      statusMessage: `Học sinh mới (chưa có trong bảng): ${cleanName}`,
      matchedStudent: null,
      candidates: [],
      requiresConfirmation: false
    };
  }

  return {
    id: resultId,
    rawName: cleanName,
    rawScore: cleanScore,
    source,
    status: 'not_found',
    statusMessage: `Không tìm thấy học sinh "${cleanName}" trong danh sách lớp (${classStudents.length} học sinh).`,
    matchedStudent: null,
    candidates: [],
    requiresConfirmation: true
  };
}

/**
 * Helper format hiển thị STT và Ngày sinh
 */
function sttWithDob(st: ClassStudentTarget): string {
  let res = String(st.stt);
  if (st.dob && st.dob.trim()) {
    res += ` - NS: ${st.dob.trim()}`;
  }
  return res;
}

/**
 * Ánh xạ hàng loạt danh sách nhận diện
 */
export function batchMatchRecognizedStudents(
  items: Array<{ name: string; score: string; id?: string }>,
  classStudents: ClassStudentTarget[],
  source: MatchSource = 'voice'
): MatchResult[] {
  return items.map((item) => {
    const res = matchRecognizedStudent(item.name, item.score, classStudents, source);
    if (item.id) {
      res.id = item.id;
    }
    return res;
  });
}

/**
 * Loại bỏ các mục đọc lặp lại từ giọng nói (Speech Recognition duplicate speech)
 */
export function deduplicateVoiceTranscripts<
  T extends { rawName?: string; studentName?: string; rawScore?: string; scoreParsed?: string }
>(results: T[]): T[] {
  const seen = new Set<string>();
  const deduped: T[] = [];

  for (const item of results) {
    const name = item.rawName ?? item.studentName ?? '';
    const score = item.rawScore ?? item.scoreParsed ?? '';
    const key = `${normalizeVietnameseName(name)}::${score.trim()}`;
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(item);
    }
  }

  return deduped;
}
