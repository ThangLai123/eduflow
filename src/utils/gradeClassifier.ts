import type { BenchmarkCutoffs, BenchmarkGroup, OfficialEvaluationLevel } from '../types';
import { getCurrentSchoolYear } from './schoolYear';

export const DEFAULT_BENCHMARK_CUTOFFS: BenchmarkCutoffs = {
  xuatSacMin: 9.0,   // 9.0 - 10.0
  gioiMin: 8.0,      // 8.0 - < 9.0
  khaMin: 6.5,       // 6.5 - < 8.0
  trungBinhMin: 5.0  // 5.0 - < 6.5
  // Yếu: < 5.0
};

/**
 * Phân nhóm học sinh theo điểm số tham khảo (Chế độ A)
 * Lưu ý: Đây là phân nhóm điểm tham khảo, không phải xếp loại học tập chính thức theo quy định của Bộ GD&ĐT.
 */
export function classifyBenchmarkScore(
  score: number | null,
  cutoffs: BenchmarkCutoffs = DEFAULT_BENCHMARK_CUTOFFS
): BenchmarkGroup | null {
  if (score === null || typeof score !== 'number' || isNaN(score) || score < 0 || score > 10) {
    return null;
  }

  // Làm tròn tới 2 chữ số thập phân để tránh lỗi floating point (ví dụ 8.9999999)
  const rounded = Math.round(score * 100) / 100;

  if (rounded >= cutoffs.xuatSacMin) return 'xuat_sac';
  if (rounded >= cutoffs.gioiMin) return 'gioi';
  if (rounded >= cutoffs.khaMin) return 'kha';
  if (rounded >= cutoffs.trungBinhMin) return 'trung_binh';
  return 'yeu';
}

/**
 * Tên hiển thị tiếng Việt của nhóm điểm tham khảo
 */
export function getBenchmarkGroupLabel(group?: BenchmarkGroup | string | null): string {
  switch (group) {
    case 'xuat_sac':
      return 'Xuất sắc';
    case 'gioi':
      return 'Giỏi';
    case 'kha':
      return 'Khá';
    case 'trung_binh':
      return 'Trung bình';
    case 'yeu':
      return 'Yếu';
    default:
      return 'Chưa xác định';
  }
}

/**
 * Màu sắc hiển thị chuẩn EduFlow cho nhóm điểm tham khảo
 */
export function getBenchmarkGroupColor(group?: BenchmarkGroup | string | null): {
  bg: string;
  text: string;
  border: string;
  chartColor: string;
} {
  switch (group) {
    case 'xuat_sac':
      return { bg: 'bg-emerald-50', text: 'text-emerald-700', border: 'border-emerald-200', chartColor: '#059669' };
    case 'gioi':
      return { bg: 'bg-blue-50', text: 'text-blue-700', border: 'border-blue-200', chartColor: '#245BFF' };
    case 'kha':
      return { bg: 'bg-sky-50', text: 'text-sky-700', border: 'border-sky-200', chartColor: '#0284C7' };
    case 'trung_binh':
      return { bg: 'bg-amber-50', text: 'text-amber-700', border: 'border-amber-200', chartColor: '#D97706' };
    case 'yeu':
      return { bg: 'bg-rose-50', text: 'text-rose-700', border: 'border-rose-200', chartColor: '#E11D48' };
    default:
      return { bg: 'bg-slate-50', text: 'text-slate-600', border: 'border-slate-200', chartColor: '#94A3B8' };
  }
}

/**
 * Kiểm tra xem một chuỗi có phải là nhận xét đánh giá học tập (không phải điểm số dạng số)
 * Ví dụ: Đạt, Chưa đạt, Hoàn thành, Tốt, Miễn
 */
export function isRemarkEvaluation(val: string | null | undefined): boolean {
  if (!val) return false;
  const clean = val.trim().toLowerCase();
  return /^(đạt|dat|chưa\s*đạt|chua\s*dat|cđ|cd|hoàn\s*thành|hoan\s*thanh|tốt|tot|miễn|mien)$/i.test(clean);
}

/**
 * Chuẩn hóa và nhận diện kết quả đánh giá học tập chính thức (Chế độ B)
 * Áp dụng theo Thông tư 22/2021/TT-BGDĐT: Tốt, Khá, Đạt, Chưa đạt
 */
export function classifyOfficialEvaluation(rawText: string | null | undefined): OfficialEvaluationLevel {
  if (!rawText) return 'chua_du_du_lieu';
  const clean = rawText.trim().toLowerCase();
  if (!clean) return 'chua_du_du_lieu';

  // Tốt / Giỏi
  if (/^(tốt|tot|t|giỏi|gioi|g|xuất\s*sắc|xuat\s*sac)$/i.test(clean)) {
    return 'tot';
  }
  // Khá
  if (/^(khá|kha|k)$/i.test(clean)) {
    return 'kha';
  }
  // Đạt / Trung bình
  if (/^(đạt|dat|đ|d|trung\s*bình|trung\s*binh|tb)$/i.test(clean)) {
    return 'dat';
  }
  // Chưa đạt / Yếu / Kém
  if (/^(chưa\s*đạt|chua\s*dat|cđ|cd|yếu|yeu|y|kém|kem)$/i.test(clean)) {
    return 'chua_dat';
  }

  return 'chua_du_du_lieu';
}

/**
 * Tên hiển thị kết quả đánh giá chính thức
 */
export function getOfficialEvaluationLabel(level?: OfficialEvaluationLevel | string | null): string {
  switch (level) {
    case 'tot':
      return 'Tốt';
    case 'kha':
      return 'Khá';
    case 'dat':
      return 'Đạt';
    case 'chua_dat':
      return 'Chưa đạt';
    case 'chua_du_du_lieu':
    default:
      return 'Chưa đủ dữ liệu';
  }
}

/**
 * Tự động nhận diện Khối lớp từ tên lớp (ví dụ: "6A" -> "Khối 6", "10A1" -> "Khối 10", "9/2" -> "Khối 9")
 */
export function detectGradeBlock(className: string): string {
  if (!className) return 'Khối khác';
  const trimmed = className.trim();

  // Khối 6, Khối 7...
  const khoiMatch = trimmed.match(/(?:khối|khoi|k)\s*(\d{1,2})/i);
  if (khoiMatch) {
    return `Khối ${khoiMatch[1]}`;
  }

  // Lớp 6A, 10A1, 9/2...
  const lopMatch = trimmed.match(/(?:lớp|lop)?\s*(\d{1,2})\s*[/A-Za-z0-9_-]*/i);
  if (lopMatch && lopMatch[1]) {
    const num = parseInt(lopMatch[1], 10);
    if (num >= 1 && num <= 12) {
      return `Khối ${num}`;
    }
  }

  return 'Khối khác';
}

/**
 * Nhận diện Năm học từ chuỗi văn bản (ví dụ: "2025-2026", "2024 - 2025")
 */
export function detectSchoolYear(text: string): string {
  if (!text) return getCurrentSchoolYear();
  const match = text.match(/(20\d\d)\s*[-–/]\s*(20\d\d)/);
  if (match) {
    return `${match[1]}-${match[2]}`;
  }
  return getCurrentSchoolYear();
}

/**
 * Nhận diện Học kỳ từ chuỗi văn bản (Học kỳ 1, Học kỳ 2, Cả năm)
 */
export function detectSemester(text: string): string {
  if (!text) return 'Cả năm';
  const lower = text.toLowerCase();
  if (lower.includes('học kỳ 1') || lower.includes('hk1') || lower.includes('kỳ 1') || lower.includes('ky 1')) {
    return 'Học kỳ 1';
  }
  if (lower.includes('học kỳ 2') || lower.includes('hk2') || lower.includes('kỳ 2') || lower.includes('ky 2')) {
    return 'Học kỳ 2';
  }
  return 'Cả năm';
}

/**
 * Tạo khóa định danh duy nhất cho học sinh (Deduplication Key)
 * QUY TẮC:
 * 1. Ưu tiên mã học sinh (studentId).
 * 2. Nếu không có mã, chỉ đối chiếu trong phạm vi lớp và năm học (không tự gộp 2 học sinh ở 2 lớp khác nhau dù trùng tên).
 */
export function getStudentUniqueKey(rec: {
  studentId?: string;
  studentName: string;
  className: string;
  schoolYear?: string;
}): string {
  const sid = (rec.studentId || '').trim().toLowerCase();
  if (sid.length > 0) {
    return `sid:${sid}`;
  }

  const sName = (rec.studentName || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const sClass = (rec.className || 'chung').trim().toLowerCase().replace(/\s+/g, ' ');
  const sYear = (rec.schoolYear || 'current').trim().toLowerCase();

  return `class_student:${sYear}__${sClass}__${sName}`;
}
