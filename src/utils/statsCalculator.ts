import type { StudentGradeRow, QuickStats } from '../types';

/**
 * Tính toán số liệu thống kê nhanh từ danh sách dòng học sinh.
 * - Chỉ tính trên các dòng HỢP LỆ (có đủ tên và điểm đúng chuẩn).
 * - Điểm trung bình làm tròn 2 chữ số thập phân khi hiển thị, không làm biến đổi điểm gốc.
 * - Phát hiện chính xác số dòng lỗi hoặc thiếu.
 */
export function calculateQuickStats(rows: StudentGradeRow[]): QuickStats {
  const validRows = rows.filter((r) => r.status === 'valid' && r.scoreNumeric !== null);
  const validCount = validRows.length;

  const invalidOrIncompleteRows = rows.filter(
    (r) =>
      r.status === 'missing_score' ||
      r.status === 'missing_name' ||
      r.status === 'invalid_score'
  );
  const invalidOrIncompleteCount = invalidOrIncompleteRows.length;

  const emptyCount = rows.filter((r) => r.status === 'empty').length;
  const totalCount = rows.length;

  let averageScore: number | null = null;
  let maxScore: number | null = null;
  let minScore: number | null = null;

  if (validCount > 0) {
    const scores = validRows.map((r) => r.scoreNumeric as number);
    const sum = scores.reduce((acc, curr) => acc + curr, 0);
    // Điểm trung bình hiển thị 2 chữ số thập phân
    averageScore = Number((sum / validCount).toFixed(2));
    maxScore = Math.max(...scores);
    minScore = Math.min(...scores);
  }

  const hasErrors = invalidOrIncompleteCount > 0;
  // Chỉ cho xuất khi có ít nhất 1 dòng hợp lệ VÀ không có dòng nào bị lỗi/thiếu
  const canExport = validCount > 0 && invalidOrIncompleteCount === 0;

  return {
    validCount,
    invalidOrIncompleteCount,
    emptyCount,
    totalCount,
    averageScore,
    maxScore,
    minScore,
    hasErrors,
    canExport
  };
}
