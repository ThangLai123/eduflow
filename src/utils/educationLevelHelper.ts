import type { EducationLevel, EducationLevelInfo } from '../types';
import { isMatchingSubject } from './subjectHelper';

export const EDUCATION_LEVEL_CODES = {
  PRIMARY: 'primary' as EducationLevel,
  LOWER_SECONDARY: 'lower_secondary' as EducationLevel,
  UPPER_SECONDARY: 'upper_secondary' as EducationLevel,
};

/**
 * Cấu hình danh mục 3 cấp học chuẩn GDPT Việt Nam & UNESCO ISCED
 */
export const EDUCATION_LEVELS: Record<EducationLevel, EducationLevelInfo> & {
  PRIMARY: EducationLevel;
  LOWER_SECONDARY: EducationLevel;
  UPPER_SECONDARY: EducationLevel;
} = {
  PRIMARY: 'primary',
  LOWER_SECONDARY: 'lower_secondary',
  UPPER_SECONDARY: 'upper_secondary',
  primary: {
    code: 'primary',
    value: 'primary',
    label: 'Tiểu học (Lớp 1–5)',
    shortLabel: 'Tiểu học',
    grades: ['1', '2', '3', '4', '5'],
    gradeRangeText: 'Lớp 1–5',
    gradeRangeBadge: 'Lớp 1–5'
  },
  lower_secondary: {
    code: 'lower_secondary',
    value: 'lower_secondary',
    label: 'Trung học cơ sở (Lớp 6–9)',
    shortLabel: 'THCS',
    grades: ['6', '7', '8', '9'],
    gradeRangeText: 'Lớp 6–9',
    gradeRangeBadge: 'Lớp 6–9'
  },
  upper_secondary: {
    code: 'upper_secondary',
    value: 'upper_secondary',
    label: 'Trung học phổ thông (Lớp 10–12)',
    shortLabel: 'THPT',
    grades: ['10', '11', '12'],
    gradeRangeText: 'Lớp 10–12',
    gradeRangeBadge: 'Lớp 10–12'
  }
};

/**
 * Danh sách 3 cấp học dùng cho Dropdown / Radio selection
 */
export const EDUCATION_LEVEL_OPTIONS: EducationLevelInfo[] = [
  EDUCATION_LEVELS.primary,
  EDUCATION_LEVELS.lower_secondary,
  EDUCATION_LEVELS.upper_secondary
];

/**
 * Kiểm tra xem một chuỗi có phải là mã cấp học hợp lệ hay không
 */
export function isValidEducationLevel(level: unknown): level is EducationLevel {
  return typeof level === 'string' && (level === 'primary' || level === 'lower_secondary' || level === 'upper_secondary');
}

/**
 * Lấy thông tin chi tiết về cấp học
 */
export function getEducationLevelInfo(level?: string | null): EducationLevelInfo | null {
  if (!level || !isValidEducationLevel(level)) {
    return null;
  }
  return EDUCATION_LEVELS[level];
}

/**
 * Lấy nhãn hiển thị đầy đủ của cấp học
 */
export function getEducationLevelLabel(level?: string | null, fallback = 'Chưa chọn cấp học'): string {
  const info = getEducationLevelInfo(level);
  return info ? info.label : fallback;
}

/**
 * Lấy nhãn rút gọn (Tiểu học / THCS / THPT)
 */
export function getEducationLevelShortLabel(level?: string | null, fallback = 'Chưa chọn'): string {
  const info = getEducationLevelInfo(level);
  return info ? info.shortLabel : fallback;
}

/**
 * Lấy dải khối lớp tương ứng với cấp học (dưới dạng chuỗi)
 * - primary -> ['1', '2', '3', '4', '5']
 * - lower_secondary -> ['6', '7', '8', '9']
 * - upper_secondary -> ['10', '11', '12']
 */
export function getGradesForEducationLevel(level?: string | null): string[] {
  const info = getEducationLevelInfo(level);
  return info ? info.grades : [];
}

/**
 * Lấy dải khối lớp dưới dạng mảng số (tiện cho các phép toán so sánh khối lớp)
 */
export function getNumericGradesForEducationLevel(level?: string | null): number[] {
  return getGradesForEducationLevel(level).map(g => parseInt(g, 10));
}

/**
 * Lấy khối lớp mặc định cho từng cấp học khi mở form tạo lớp / chọn bộ lọc
 */
export function getDefaultGradeForLevel(level?: string | null): string {
  if (level === 'primary') return '1';
  if (level === 'upper_secondary') return '10';
  return '6'; // Mặc định THCS
}

/**
 * Kiểm tra xem một khối lớp có thuộc cấp học đã chọn không
 */
export function isGradeInEducationLevel(grade: string | number, level?: string | null): boolean {
  if (!level) return true; // Nếu chưa thiết lập cấp học thì không lọc giới hạn
  const grades = getGradesForEducationLevel(level);
  const raw = String(grade).trim();
  const match = raw.match(/\b([1-9]|1[0-2])\b/);
  const normalizedGrade = match ? match[1] : raw;
  return grades.includes(normalizedGrade);
}

/**
 * Kiểm tra hợp lệ khi giáo viên tạo lớp hoặc đổi khối
 */
export function validateGradeForLevel(
  grade: string | number,
  level?: EducationLevel | null
): { valid: boolean; message?: string } {
  if (!level) return { valid: true };
  if (!isGradeInEducationLevel(grade, level)) {
    const info = getEducationLevelInfo(level);
    return {
      valid: false,
      message: `Khối lớp ${grade} không thuộc cấp ${info?.label || level}. Thầy/Cô vui lòng chọn khối trong dải ${info?.gradeRangeText || 'hợp lệ'}.`
    };
  }
  return { valid: true };
}

/**
 * Phân loại chuyên mục đề thi đặc biệt (Tuyển sinh vào 10 vs Tốt nghiệp THPT)
 */
export type SpecialExamCategory = 'tuyensinh10' | 'totnghiepthpt' | 'standard';

export function classifyExamCategory(exam: {
  title?: string;
  examType?: string;
  grade?: string | number;
  description?: string;
}): SpecialExamCategory {
  const title = (exam.title || '').toLowerCase();
  const desc = (exam.description || '').toLowerCase();
  const examType = (exam.examType || '').toLowerCase();

  // 1. Kiểm tra tuyển sinh vào lớp 10 (thuộc về THCS - Lớp 9 ôn thi vào 10)
  if (
    examType === 'tuyensinh10' ||
    title.includes('tuyển sinh vào 10') ||
    title.includes('tuyển sinh vào lớp 10') ||
    title.includes('tuyển sinh 10') ||
    title.includes('tuyển sinh lớp 10') ||
    title.includes('khảo sát vào 10') ||
    title.includes('thi vào 10') ||
    title.includes('thi vào lớp 10') ||
    desc.includes('tuyển sinh vào 10') ||
    desc.includes('tuyển sinh lớp 10')
  ) {
    return 'tuyensinh10';
  }

  // 2. Kiểm tra tốt nghiệp THPT (thuộc về THPT - Lớp 12)
  if (
    examType === 'totnghiepthpt' ||
    title.includes('tốt nghiệp thpt') ||
    title.includes('thpt quốc gia') ||
    title.includes('tham khảo tốt nghiệp') ||
    desc.includes('tốt nghiệp thpt')
  ) {
    return 'totnghiepthpt';
  }

  return 'standard';
}

/**
 * Kiểm tra xem một đề thi có khớp với cấp học của giáo viên hay không (B1.3 - Section V & X)
 * - Tiểu học: Lớp 1–5 (Không bao giờ thấy đề THCS hay THPT)
 * - THCS: Lớp 6–9 + Đề tuyển sinh vào lớp 10 (Không thấy đề tốt nghiệp THPT)
 * - THPT: Lớp 10–12 + Đề tốt nghiệp THPT (Không thấy đề tuyển sinh vào 10)
 */
export function isExamMatchingEducationLevel(
  exam: {
    title?: string;
    examType?: string;
    grade?: string | number;
    description?: string;
  },
  level?: EducationLevel | null
): boolean {
  if (!level) return true; // Chưa thiết lập cấp học: không lọc giới hạn

  const category = classifyExamCategory(exam);

  // Đề tuyển sinh vào lớp 10: Chỉ hiển thị cho giáo viên THCS (lower_secondary)
  if (category === 'tuyensinh10') {
    return level === 'lower_secondary';
  }

  // Đề tốt nghiệp THPT: Chỉ hiển thị cho giáo viên THPT (upper_secondary)
  if (category === 'totnghiepthpt') {
    return level === 'upper_secondary';
  }

  // Đề thi thông thường: Kiểm tra khối lớp
  const rawGrade = exam.grade !== undefined && exam.grade !== null ? String(exam.grade).trim() : '';
  const match = rawGrade.match(/\b([1-9]|1[0-2])\b/);
  const gradeStr = match ? match[1] : rawGrade;

  if (!gradeStr) {
    // Nếu đề thi không ghi rõ cột grade, kiểm tra qua tiêu đề đề thi
    const titleGradeMatch = (exam.title || '').match(/(?:lớp|khối)\s*([1-9]|1[0-2])\b/i);
    if (titleGradeMatch) {
      return isGradeInEducationLevel(titleGradeMatch[1], level);
    }
    return false;
  }

  return isGradeInEducationLevel(gradeStr, level);
}

/**
 * Kiểm tra xem một đề thi có khớp với cả cấp học và môn giảng dạy của giáo viên hay không:
 * - Tiểu học: Xem tất cả các môn của khối lớp 1–5 (không giới hạn theo môn).
 * - THCS: Chỉ xem môn giáo viên phụ trách, khối lớp 6–9; đề tuyển sinh 10 cũng phải đúng môn.
 * - THPT: Chỉ xem môn giáo viên phụ trách, khối lớp 10–12; đề tốt nghiệp THPT cũng phải đúng môn.
 * - Nếu giáo viên THCS/THPT chưa chọn môn (chưa hoàn thiện hồ sơ), không hiển thị toàn bộ đề.
 */
export function isExamMatchingTeacherProfile(
  exam: {
    title?: string;
    examType?: string;
    grade?: string | number;
    description?: string;
    subject?: string;
  },
  level?: EducationLevel | null,
  teacherSubject?: string | null
): boolean {
  // 1. Kiểm tra cấp học trước
  if (!isExamMatchingEducationLevel(exam, level)) {
    return false;
  }

  // 2. Giáo viên Tiểu học: xem toàn bộ môn học lớp 1-5 (kể cả khi hồ sơ có môn cũ)
  if (level === 'primary') {
    return true;
  }

  // 3. Giáo viên THCS và THPT: bắt buộc lọc đúng môn giảng dạy nếu có thông tin giáo viên
  if (level === 'lower_secondary' || level === 'upper_secondary') {
    if (teacherSubject !== undefined) {
      if (!teacherSubject || !teacherSubject.trim()) {
        // Tài khoản đã đăng nhập THCS/THPT nhưng chưa chọn môn: không hiển thị danh sách đề thi chung
        return false;
      }
      return isMatchingSubject(exam.subject, teacherSubject);
    }
    return true;
  }

  // 4. Trường hợp chưa thiết lập cấp học (nếu có teacherSubject thì lọc theo môn)
  if (teacherSubject && teacherSubject.trim() && exam.subject) {
    return isMatchingSubject(exam.subject, teacherSubject);
  }

  return true;
}

/**
 * Tạo khóa lưu trữ cache cô lập theo userId và cấp học để tránh nhầm lẫn dữ liệu khi chuyển cấp
 */
export function getUserScopedCacheKey(
  prefix: string,
  userId?: string,
  level?: EducationLevel | null
): string {
  const uid = userId || 'anonymous';
  const lvl = level || 'all';
  return `${prefix}_${uid}_${lvl}`;
}

/**
 * Ánh xạ ngược từ tên tiếng Việt hoặc chuỗi tự do sang mã chuẩn
 */
export function normalizeEducationLevel(input?: string | null): EducationLevel | null {
  if (!input) return null;
  const raw = input.trim().toLowerCase();
  const normalized = raw.replace(/[-_]/g, ' ');

  if (
    normalized === 'primary' || 
    normalized.includes('tiểu học') || 
    normalized.includes('tieu hoc') || 
    normalized.includes('tieuhoc') ||
    normalized === 'cấp 1' || 
    normalized === 'cap 1' ||
    normalized === 'c1'
  ) {
    return 'primary';
  }
  if (
    normalized === 'lower secondary' || 
    normalized === 'lower_secondary' || 
    normalized.includes('thcs') || 
    normalized.includes('trung học cơ sở') || 
    normalized.includes('trung hoc co so') || 
    normalized === 'cấp 2' || 
    normalized === 'cap 2' ||
    normalized === 'c2'
  ) {
    return 'lower_secondary';
  }
  if (
    normalized === 'upper secondary' || 
    normalized === 'upper_secondary' || 
    normalized.includes('thpt') || 
    normalized.includes('trung học phổ thông') || 
    normalized.includes('trung hoc pho thong') || 
    normalized === 'cấp 3' || 
    normalized === 'cap 3' ||
    normalized === 'c3'
  ) {
    return 'upper_secondary';
  }

  return null;
}
