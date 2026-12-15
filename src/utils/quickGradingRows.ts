import type { StudentGradeRow } from '../types';

/** Một dòng trống của bảng Nhập điểm nhanh (không có tên, không có điểm). */
export const createEmptyRow = (id?: string, stt?: number): StudentGradeRow => ({
  id: id || `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  studentName: '',
  scoreRaw: '',
  scoreNumeric: null,
  status: 'empty',
  statusMessage: '',
  stt,
});

/** Bảng khi mở lần đầu / làm mới: đúng 1 dòng trống để nhập ngay, không có học sinh mẫu. */
export const createInitialGradingRows = (): StudentGradeRow[] => [createEmptyRow('row-1', 1)];

/** Ô điểm hợp lệ để lưu vào lớp: số (chấp nhận dấu phẩy) từ 0 đến 10. Ô trống KHÔNG phải điểm 0. */
export function parseScoreForSave(raw: string): number | null {
  const t = raw.trim();
  if (!t) return null;
  if (!/^\d+([.,]\d+)?$/.test(t)) return null;
  const n = Number(t.replace(',', '.'));
  return Number.isFinite(n) && n >= 0 && n <= 10 ? n : null;
}
