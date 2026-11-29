import type {
  CognitiveLevel,
  ExamMatrixItem,
  ExamQuestion,
  QuestionBankItem,
  QuestionType,
} from '../types';
import type {
  AssessmentCognitiveCounts,
  AssessmentGenerationConfig,
  HybridBankSelectionResult,
  MatrixSlotRequirement,
} from '../types/assessment';
import { isMatchingSubject } from './subjectHelper';

export function formatScoreClean(value: number): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}

/**
 * Chia tổng số câu theo tỷ lệ % bằng thuật toán Largest Remainder Method
 * Đảm bảo tổng số câu trả về luôn bằng chính xác totalQuestions, không bao giờ mất câu do làm tròn.
 */
export function allocateCountsByPercentage(
  totalQuestions: number,
  percentages: { recognition: number; understanding: number; application: number }
): AssessmentCognitiveCounts {
  const safeTotal = Math.max(0, Math.round(totalQuestions));
  const keys = ['recognition', 'understanding', 'application'] as const;
  const raw = keys.map((k) => {
    const exact = (safeTotal * Math.max(0, Number(percentages[k]) || 0)) / 100;
    const floor = Math.floor(exact);
    return { key: k, floor, remainder: exact - floor };
  });

  let remaining = safeTotal - raw.reduce((s, r) => s + r.floor, 0);
  const sortedByRem = [...raw].sort((a, b) => b.remainder - a.remainder);
  const out: AssessmentCognitiveCounts = { recognition: 0, understanding: 0, application: 0 };
  for (const r of raw) {
    out[r.key] = r.floor;
  }
  let idx = 0;
  while (remaining > 0 && sortedByRem.length > 0) {
    out[sortedByRem[idx % sortedByRem.length].key] += 1;
    remaining -= 1;
    idx += 1;
  }
  return out;
}

/**
 * Chia đều tổng điểm cho N câu hỏi theo đơn vị 0.01 điểm để tổng điểm chính xác tuyệt đối.
 */
export function distributePointsEvenly(totalScore: number, count: number): number[] {
  if (count <= 0) return [];
  const totalCents = Math.max(0, Math.round(totalScore * 100));
  const baseCents = Math.floor(totalCents / count);
  let remainder = totalCents - baseCents * count;
  const result: number[] = [];
  for (let i = 0; i < count; i++) {
    const extra = remainder > 0 ? 1 : 0;
    if (remainder > 0) remainder -= 1;
    result.push((baseCents + extra) / 100);
  }
  return result;
}

/**
 * Tính ma trận đề thực tế từ danh sách câu hỏi hiện có (dùng số nguyên cent để tránh sai số float).
 */
export function computeActualExamMatrix(questions: ExamQuestion[]): ExamMatrixItem[] {
  const byTopic = new Map<
    string,
    {
      topic: string;
      recognitionCount: number;
      recognitionCents: number;
      understandingCount: number;
      understandingCents: number;
      applicationCount: number;
      applicationCents: number;
      advancedCount: number;
      advancedCents: number;
      totalQuestions: number;
      totalCents: number;
    }
  >();

  for (const q of questions) {
    const topicName = (q.lessonPlanReference || 'Kiến thức chung').trim();
    if (!byTopic.has(topicName)) {
      byTopic.set(topicName, {
        topic: topicName,
        recognitionCount: 0,
        recognitionCents: 0,
        understandingCount: 0,
        understandingCents: 0,
        applicationCount: 0,
        applicationCents: 0,
        advancedCount: 0,
        advancedCents: 0,
        totalQuestions: 0,
        totalCents: 0,
      });
    }
    const row = byTopic.get(topicName)!;
    const cents = Math.max(0, Math.round((Number(q.points) || 0) * 100));
    row.totalQuestions += 1;
    row.totalCents += cents;

    if (q.level === 'recognition') {
      row.recognitionCount += 1;
      row.recognitionCents += cents;
    } else if (q.level === 'understanding') {
      row.understandingCount += 1;
      row.understandingCents += cents;
    } else if (q.level === 'application') {
      row.applicationCount += 1;
      row.applicationCents += cents;
    } else {
      row.advancedCount += 1;
      row.advancedCents += cents;
    }
  }

  return Array.from(byTopic.values()).map((r) => ({
    topic: r.topic,
    recognitionCount: r.recognitionCount,
    recognitionPoints: r.recognitionCents / 100,
    understandingCount: r.understandingCount,
    understandingPoints: r.understandingCents / 100,
    applicationCount: r.applicationCount,
    applicationPoints: r.applicationCents / 100,
    advancedCount: r.advancedCount,
    advancedPoints: r.advancedCents / 100,
    totalQuestions: r.totalQuestions,
    totalPoints: r.totalCents / 100,
  }));
}

export function buildMatrixSlotRequirements(
  config: AssessmentGenerationConfig
): MatrixSlotRequirement[] {
  const allowedTypes: QuestionType[] =
    config.allowedQuestionTypes.length > 0 ? config.allowedQuestionTypes : ['mcq'];

  if (config.matrixMode === 'by_topic' && config.topicRows.length > 0) {
    const slots: MatrixSlotRequirement[] = [];
    const totalReq = config.topicRows.reduce(
      (s, r) => s + r.recognitionCount + r.understandingCount + r.applicationCount,
      0
    );
    const evenPoints = distributePointsEvenly(config.totalScore, Math.max(1, totalReq));
    let ptIdx = 0;

    for (const row of config.topicRows) {
      const qType: QuestionType =
        row.questionType === 'mixed' ? allowedTypes[0] : row.questionType;
      const levels: Array<{ level: CognitiveLevel; count: number }> = [
        { level: 'recognition', count: row.recognitionCount },
        { level: 'understanding', count: row.understandingCount },
        { level: 'application', count: row.applicationCount },
      ];
      for (const lv of levels) {
        if (lv.count > 0) {
          const pts = row.pointsPerQuestion ?? evenPoints[ptIdx] ?? 0.5;
          ptIdx += lv.count;
          slots.push({
            topic: row.topic.trim() || config.topic || config.lessonTitle || 'Chủ đề chung',
            questionType: qType,
            level: lv.level,
            count: lv.count,
            pointsEach: formatScoreClean(pts),
          });
        }
      }
    }
    return slots;
  }

  const effectiveCounts =
    config.matrixMode === 'by_percentage'
      ? allocateCountsByPercentage(config.totalQuestions, config.cognitivePercentages)
      : config.cognitiveCounts;

  const totalCount =
    effectiveCounts.recognition +
    effectiveCounts.understanding +
    effectiveCounts.application +
    (effectiveCounts.advanced || 0);
  const pointList = distributePointsEvenly(config.totalScore, Math.max(1, totalCount));
  const defaultPts = pointList[0] ?? 0.5;
  const topicLabel = config.topic.trim() || config.lessonTitle.trim() || 'Kiến thức bài học';

  const slots: MatrixSlotRequirement[] = [];
  const levels: Array<{ level: CognitiveLevel; count: number }> = [
    { level: 'recognition', count: effectiveCounts.recognition },
    { level: 'understanding', count: effectiveCounts.understanding },
    { level: 'application', count: effectiveCounts.application },
    ...(effectiveCounts.advanced ? [{ level: 'advanced' as const, count: effectiveCounts.advanced }] : []),
  ];

  let typeCursor = 0;
  for (const lv of levels) {
    if (lv.count <= 0) continue;
    // Phân bổ đều các dạng câu hỏi trong allowedTypes nếu có nhiều hơn 1 dạng
    if (allowedTypes.length === 1) {
      slots.push({
        topic: topicLabel,
        questionType: allowedTypes[0],
        level: lv.level,
        count: lv.count,
        pointsEach: formatScoreClean(defaultPts),
      });
    } else {
      const countsPerType = new Map<QuestionType, number>();
      for (let i = 0; i < lv.count; i++) {
        const t = allowedTypes[typeCursor % allowedTypes.length];
        typeCursor += 1;
        countsPerType.set(t, (countsPerType.get(t) || 0) + 1);
      }
      for (const [qType, cnt] of countsPerType.entries()) {
        slots.push({
          topic: topicLabel,
          questionType: qType,
          level: lv.level,
          count: cnt,
          pointsEach: formatScoreClean(defaultPts),
        });
      }
    }
  }

  return slots;
}

function normalizeGradeDigits(raw: string): string {
  return String(raw || '').replace(/[^0-9]/g, '').trim() || String(raw || '').trim();
}

const GENERIC_TOPICS = new Set([
  '',
  'chu de chung',
  'kien thuc chung',
  'kien thuc bai hoc',
  'tong hop',
  'on tap',
  'bai kiem tra kien thuc',
  'de kiem tra',
]);

const TOPIC_STOPWORDS = new Set([
  'va',
  'cua',
  'cac',
  'cho',
  'voi',
  'trong',
  've',
  'tu',
  'den',
  'bai',
  'chu',
  'de',
  'kiem',
  'tra',
  'mon',
  'lop',
  'toan',
  'hoc',
  'tiet',
  'tuan',
  'phep',
  'tinh',
]);

function stripDiacriticsLower(text: string): string {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTopicPhrasesAndTokens(rawTopic: string): {
  isSpecific: boolean;
  normalized: string;
  bigrams: string[];
  tokens: string[];
} {
  const normalized = stripDiacriticsLower(rawTopic);
  if (!normalized || GENERIC_TOPICS.has(normalized)) {
    return { isSpecific: false, normalized, bigrams: [], tokens: [] };
  }
  const words = normalized.split(' ').filter((w) => w.length >= 2 && !TOPIC_STOPWORDS.has(w));
  const bigrams: string[] = [];
  for (let i = 0; i < words.length - 1; i++) {
    bigrams.push(`${words[i]} ${words[i + 1]}`);
  }
  return { isSpecific: words.length > 0, normalized, bigrams, tokens: words };
}

function scoreQuestionTopicRelevance(q: QuestionBankItem, wantedTopic: string): number {
  const parsed = extractTopicPhrasesAndTokens(wantedTopic);
  if (!parsed.isSpecific) return 1; // Không lọc chặt khi giáo viên không nhập chủ đề cụ thể

  const metaHaystack = stripDiacriticsLower(`${q.topic || ''} ${q.lesson || ''} ${q.chapter || ''}`);
  const textHaystack = stripDiacriticsLower(q.questionText || '');

  // Tránh gán sai câu hỏi "Chủ đề chung" vào chủ đề cụ thể trừ khi đề bài khớp trực tiếp cụm từ khóa
  const isGenericBankRow = !metaHaystack || GENERIC_TOPICS.has(metaHaystack);

  if (!isGenericBankRow) {
    if (metaHaystack.includes(parsed.normalized) || parsed.normalized.includes(metaHaystack)) {
      return 3;
    }
    if (parsed.bigrams.some((bg) => metaHaystack.includes(bg))) {
      return 2;
    }
    const matchedTokens = parsed.tokens.filter((tk) => metaHaystack.includes(tk));
    if (matchedTokens.length >= Math.min(2, parsed.tokens.length)) {
      return 2;
    }
  }

  // Fallback kiểm tra cụm 2 từ đặc trưng trong nội dung câu hỏi (VD: "so nguyen", "so huu ti")
  if (parsed.bigrams.some((bg) => textHaystack.includes(bg))) {
    return 1;
  }

  return 0;
}

export function createSnapshotFromBankQuestion(
  q: QuestionBankItem,
  questionNumber: number,
  pointsOverride?: number,
  topicOverride?: string
): ExamQuestion {
  const cleanOptions =
    q.questionType === 'mcq' && Array.isArray(q.options) && q.options.length === 4
      ? [...q.options]
      : q.options;

  return {
    id: `snap_${q.id}_${questionNumber}`,
    questionNumber,
    type: q.questionType,
    level: q.level,
    questionText: q.questionText,
    ...(cleanOptions ? { options: cleanOptions } : {}),
    ...(q.subQuestions?.length ? { subQuestions: q.subQuestions.map((s) => ({ ...s })) } : {}),
    correctAnswer: q.correctAnswer,
    solutionExplanation: q.solutionExplanation || '',
    ...(q.answerRubric ? { answerRubric: { ...q.answerRubric } } : {}),
    points: formatScoreClean(pointsOverride ?? q.points ?? 1),
    lessonPlanReference: topicOverride || q.lesson || q.topic || 'Ngân hàng câu hỏi',
    originalQuestionId: q.id,
    source: q.isShared ? 'shared_bank' : 'personal_bank',
    snapshotCreatedAt: new Date().toISOString(),
  };
}

/**
 * Tuyển chọn câu hỏi từ ngân hàng khớp đúng ma trận (không trùng lặp, không chọn câu dùng chung chưa duyệt).
 */
export function selectBankQuestionsForMatrix(
  config: AssessmentGenerationConfig,
  pool: QuestionBankItem[]
): HybridBankSelectionResult {
  const wantedGrade = normalizeGradeDigits(config.grade);
  const eligible = pool.filter((q) => {
    if (q.isShared) {
      if (q.status !== 'approved' || !q.isVerified || !q.isActive) return false;
      if (!config.includeSharedBank) return false;
    } else if (!config.includePersonalBank) {
      return false;
    }

    if (!isMatchingSubject(q.subject, config.subject)) return false;
    if (wantedGrade && normalizeGradeDigits(q.grade) !== wantedGrade) return false;
    return true;
  });

  const slots = buildMatrixSlotRequirements(config);
  const usedIds = new Set<string>();
  const selectedQuestions: ExamQuestion[] = [];
  const missingSlots: MatrixSlotRequirement[] = [];
  const missingByLevel = { recognition: 0, understanding: 0, application: 0, advanced: 0 };

  const keyword = (config.topic || config.lessonTitle || '').trim();

  for (const slot of slots) {
    const slotTopic = (slot.topic || keyword || '').trim();
    const matching = eligible
      .filter((q) => {
        if (usedIds.has(q.id)) return false;
        if (q.questionType !== slot.questionType || q.level !== slot.level) return false;
        return scoreQuestionTopicRelevance(q, slotTopic) > 0;
      })
      .sort(
        (a, b) =>
          scoreQuestionTopicRelevance(b, slotTopic) - scoreQuestionTopicRelevance(a, slotTopic)
      );

    const take = matching.slice(0, slot.count);
    for (const item of take) {
      usedIds.add(item.id);
      selectedQuestions.push(
        createSnapshotFromBankQuestion(
          item,
          selectedQuestions.length + 1,
          slot.pointsEach,
          slot.topic
        )
      );
    }

    const deficit = slot.count - take.length;
    if (deficit > 0) {
      missingSlots.push({ ...slot, count: deficit });
      if (slot.level === 'recognition') missingByLevel.recognition += deficit;
      else if (slot.level === 'understanding') missingByLevel.understanding += deficit;
      else if (slot.level === 'application') missingByLevel.application += deficit;
      else missingByLevel.advanced += deficit;
    }
  }

  // Chỉ chia đều lại điểm nếu tổng điểm hiện tại chưa khớp config.totalScore (bảo toàn trọng số từng dạng câu!)
  const totalMissing = missingSlots.reduce((s, m) => s + m.count, 0);
  if (totalMissing === 0 && selectedQuestions.length > 0) {
    const sumPoints = formatScoreClean(selectedQuestions.reduce((s, q) => s + q.points, 0));
    if (Math.abs(sumPoints - config.totalScore) > 0.01) {
      const pts = distributePointsEvenly(config.totalScore, selectedQuestions.length);
      selectedQuestions.forEach((q, idx) => {
        q.points = pts[idx];
      });
    }
  }

  const missingParts: string[] = [];
  if (missingByLevel.recognition > 0) missingParts.push(`Nhận biết thiếu ${missingByLevel.recognition} câu`);
  if (missingByLevel.understanding > 0) missingParts.push(`Thông hiểu thiếu ${missingByLevel.understanding} câu`);
  if (missingByLevel.application > 0) missingParts.push(`Vận dụng thiếu ${missingByLevel.application} câu`);
  if (missingByLevel.advanced > 0) missingParts.push(`Vận dụng cao thiếu ${missingByLevel.advanced} câu`);

  return {
    selectedQuestions,
    selectedBankIds: Array.from(usedIds),
    missingSlots,
    totalMatched: selectedQuestions.length,
    totalMissing,
    missingByLevel,
    missingSummary:
      totalMissing > 0
        ? `Ngân hàng hiện có ${selectedQuestions.length} câu phù hợp, còn thiếu ${totalMissing} câu (${missingParts.join(', ')}).`
        : `Ngân hàng đã đáp ứng đủ ${selectedQuestions.length} câu hỏi theo ma trận.`,
  };
}
