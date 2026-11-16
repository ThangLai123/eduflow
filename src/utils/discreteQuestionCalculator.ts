import type { ExamDifficultyDistribution } from '../types';

export interface CalculatedQuestionCounts {
  recognition: number;
  understanding: number;
  application: number;
  advanced: number;
  total: number;
  actualDistribution: ExamDifficultyDistribution;
  mcqCount: number;
  essayCount: number;
}

/**
 * Tính toán số lượng câu hỏi nguyên (integer count) từ tỷ lệ phần trăm người dùng chọn.
 * Đảm bảo tổng số câu đúng bằng totalQuestions và không bị lỗi làm tròn.
 */
export function calculateDiscreteQuestionCounts(
  totalQuestions: number,
  dist: ExamDifficultyDistribution,
  questionFormat: 'mcq' | 'essay' | 'hybrid'
): CalculatedQuestionCounts {
  const sumPercent = dist.recognition + dist.understanding + dist.application + dist.advancedApplication;
  const safeSum = sumPercent > 0 ? sumPercent : 100;

  // Tính số lượng thực tế
  const rawR = (dist.recognition / safeSum) * totalQuestions;
  const rawU = (dist.understanding / safeSum) * totalQuestions;
  const rawA = (dist.application / safeSum) * totalQuestions;
  const rawAdv = (dist.advancedApplication / safeSum) * totalQuestions;

  // Làm tròn sơ bộ
  let countR = Math.round(rawR);
  let countU = Math.round(rawU);
  let countA = Math.round(rawA);
  let countAdv = Math.round(rawAdv);

  // Đảm bảo tối thiểu nếu tỷ lệ > 0
  if (dist.recognition > 0 && countR === 0 && totalQuestions >= 4) countR = 1;
  if (dist.understanding > 0 && countU === 0 && totalQuestions >= 4) countU = 1;
  if (dist.application > 0 && countA === 0 && totalQuestions >= 4) countA = 1;
  if (dist.advancedApplication > 0 && countAdv === 0 && totalQuestions >= 8) countAdv = 1;

  // Cân bằng sai số tổng
  let currentSum = countR + countU + countA + countAdv;
  let diff = totalQuestions - currentSum;

  while (diff !== 0) {
    if (diff > 0) {
      // Thiếu câu -> ưu tiên cộng vào mức độ có tỷ lệ cao nhất
      if (dist.recognition >= dist.understanding && dist.recognition >= dist.application) {
        countR++;
      } else if (dist.understanding >= dist.application) {
        countU++;
      } else {
        countA++;
      }
      diff--;
    } else {
      // Thừa câu -> trừ từ mức độ có số lượng lớn nhất và > 1
      if (countR >= countU && countR >= countA && countR > 1) {
        countR--;
      } else if (countU >= countA && countU > 1) {
        countU--;
      } else if (countA > 1) {
        countA--;
      } else if (countAdv > 1) {
        countAdv--;
      } else {
        countR--;
      }
      diff++;
    }
  }

  // Phân bổ dạng câu hỏi Trắc nghiệm / Tự luận
  let mcqCount = 0;
  let essayCount = 0;

  if (questionFormat === 'mcq') {
    mcqCount = totalQuestions;
    essayCount = 0;
  } else if (questionFormat === 'essay') {
    mcqCount = 0;
    essayCount = totalQuestions;
  } else {
    // Kết hợp (hybrid): Thường 70% TN (các câu Nhận biết, Thông hiểu) + 30% TL (Vận dụng, Vận dụng cao)
    essayCount = Math.max(1, Math.round(totalQuestions * 0.3));
    mcqCount = totalQuestions - essayCount;
  }

  const actualDistribution: ExamDifficultyDistribution = {
    recognition: Math.round((countR / totalQuestions) * 100),
    understanding: Math.round((countU / totalQuestions) * 100),
    application: Math.round((countA / totalQuestions) * 100),
    advancedApplication: Math.round((countAdv / totalQuestions) * 100),
  };

  return {
    recognition: countR,
    understanding: countU,
    application: countA,
    advanced: countAdv,
    total: totalQuestions,
    actualDistribution,
    mcqCount,
    essayCount
  };
}
