import type { EducationLevel } from '../types';

export interface SubjectOption {
  id: string;
  name: string; // Tên chuẩn (canonical)
  aliases: string[]; // Các biến thể viết tên môn
  educationLevels: EducationLevel[];
}

/**
 * DANH MỤC MÔN HỌC CHUẨN GDPT 2018 THEO TỪNG CẤP HỌC
 * Đồng bộ với EduFlow và EduFlow Bank
 */
export const SYSTEM_SUBJECTS: SubjectOption[] = [
  // 1. Môn dùng chung hoặc cấp Tiểu học
  {
    id: 'toan',
    name: 'Toán học',
    aliases: ['Toán học', 'Toán', 'toán', 'toán học', 'Math', 'Mathematics'],
    educationLevels: ['primary', 'lower_secondary', 'upper_secondary'],
  },
  {
    id: 'tieng_viet',
    name: 'Tiếng Việt',
    aliases: ['Tiếng Việt', 'tiếng việt', 'Tieng Viet'],
    educationLevels: ['primary'],
  },
  {
    id: 'tieng_anh',
    name: 'Tiếng Anh',
    aliases: ['Tiếng Anh', 'tiếng anh', 'Ngoại ngữ', 'ngoại ngữ', 'Tiếng Anh 1', 'Anh', 'English'],
    educationLevels: ['primary', 'lower_secondary', 'upper_secondary'],
  },
  {
    id: 'tnxh',
    name: 'Tự nhiên và Xã hội',
    aliases: ['Tự nhiên và Xã hội', 'Tự nhiên & Xã hội', 'tự nhiên và xã hội', 'TNXH', 'tnxh'],
    educationLevels: ['primary'],
  },
  {
    id: 'khoa_hoc',
    name: 'Khoa học',
    aliases: ['Khoa học', 'khoa học', 'Khoa hoc'],
    educationLevels: ['primary'],
  },
  {
    id: 'ls_dl_th',
    name: 'Lịch sử và Địa lí',
    aliases: [
      'Lịch sử và Địa lí',
      'Lịch sử & Địa lí',
      'Lịch sử và Địa lý',
      'Lịch sử & Địa lý',
      'lịch sử và địa lí',
      'lịch sử và địa lý',
      'LS&ĐL',
      'LS-ĐL'
    ],
    educationLevels: ['primary'],
  },
  {
    id: 'dao_duc',
    name: 'Đạo đức',
    aliases: ['Đạo đức', 'đạo đức', 'Dao duc'],
    educationLevels: ['primary'],
  },
  {
    id: 'tin_hoc',
    name: 'Tin học',
    aliases: ['Tin học', 'tin học', 'Tin hoc', 'Informatics', 'IT'],
    educationLevels: ['primary', 'lower_secondary', 'upper_secondary'],
  },
  {
    id: 'cong_nghe',
    name: 'Công nghệ',
    aliases: ['Công nghệ', 'công nghệ', 'Cong nghe', 'Technology'],
    educationLevels: ['primary', 'lower_secondary', 'upper_secondary'],
  },

  // 2. Môn cấp THCS (Lớp 6–9)
  {
    id: 'ngu_van',
    name: 'Ngữ văn',
    aliases: ['Ngữ văn', 'ngữ văn', 'Văn', 'văn', 'Ngu van', 'Literature'],
    educationLevels: ['lower_secondary', 'upper_secondary'],
  },
  {
    id: 'khtn',
    name: 'Khoa học tự nhiên',
    aliases: [
      'Khoa học tự nhiên',
      'khoa học tự nhiên',
      'KHTN',
      'khtn',
      'Khoa học Tự nhiên'
    ],
    educationLevels: ['lower_secondary'],
  },
  {
    id: 'ls_dl_thcs',
    name: 'Lịch sử và Địa lí',
    aliases: [
      'Lịch sử và Địa lí',
      'Lịch sử & Địa lí',
      'Lịch sử và Địa lý',
      'Lịch sử & Địa lý',
      'lịch sử và địa lí',
      'lịch sử và địa lý',
      'LS&ĐL',
      'LS-ĐL'
    ],
    educationLevels: ['lower_secondary'],
  },
  {
    id: 'gdcd',
    name: 'Giáo dục công dân',
    aliases: ['Giáo dục công dân', 'giáo dục công dân', 'GDCD', 'gdcd', 'Giao duc cong dan'],
    educationLevels: ['lower_secondary'],
  },

  // 3. Môn cấp THPT (Lớp 10–12)
  {
    id: 'vat_li',
    name: 'Vật lí',
    aliases: ['Vật lí', 'vật lí', 'Vật lý', 'vật lý', 'Vat li', 'Vat ly', 'Physics'],
    educationLevels: ['upper_secondary'],
  },
  {
    id: 'hoa_hoc',
    name: 'Hóa học',
    aliases: ['Hóa học', 'hóa học', 'Hóa', 'hóa', 'Hoa hoc', 'Chemistry'],
    educationLevels: ['upper_secondary'],
  },
  {
    id: 'sinh_hoc',
    name: 'Sinh học',
    aliases: ['Sinh học', 'sinh học', 'Sinh', 'sinh', 'Sinh hoc', 'Biology'],
    educationLevels: ['upper_secondary'],
  },
  {
    id: 'lich_su',
    name: 'Lịch sử',
    aliases: ['Lịch sử', 'lịch sử', 'Sử', 'sử', 'Lich su', 'History'],
    educationLevels: ['upper_secondary'],
  },
  {
    id: 'dia_li',
    name: 'Địa lí',
    aliases: ['Địa lí', 'địa lí', 'Địa lý', 'địa lý', 'Địa', 'địa', 'Dia li', 'Dia ly', 'Geography'],
    educationLevels: ['upper_secondary'],
  },
  {
    id: 'gdkt_pl',
    name: 'Giáo dục kinh tế và pháp luật',
    aliases: [
      'Giáo dục kinh tế và pháp luật',
      'giáo dục kinh tế và pháp luật',
      'GDKT&PL',
      'gdkt&pl',
      'GDKT & PL',
      'GDKT và PL',
      'Kinh tế và pháp luật',
      'KTPL'
    ],
    educationLevels: ['upper_secondary'],
  },
];

/**
 * Lấy danh sách môn học phù hợp theo cấp học
 */
export function getSubjectsForEducationLevel(level?: EducationLevel | null): SubjectOption[] {
  if (!level) return SYSTEM_SUBJECTS;
  return SYSTEM_SUBJECTS.filter((sub) => sub.educationLevels.includes(level));
}

/**
 * Chuẩn hóa tên môn học về tên chính thức (Canonical Name)
 * E.g.: 'Toán' -> 'Toán học', 'Vật lý' -> 'Vật lí', 'Anh' -> 'Tiếng Anh', 'GDCD' -> 'Giáo dục công dân'
 */
export function normalizeSubjectName(rawSubject?: string | null): string {
  if (!rawSubject || !rawSubject.trim()) return '';
  const trimmed = rawSubject.trim();
  const lower = trimmed.toLowerCase();

  for (const sub of SYSTEM_SUBJECTS) {
    if (sub.name.toLowerCase() === lower) {
      return sub.name;
    }
    for (const alias of sub.aliases) {
      if (alias.toLowerCase() === lower) {
        return sub.name;
      }
    }
  }

  return trimmed;
}

/**
 * Lấy danh sách tất cả các biến thể (aliases) của một môn học để truy vấn cơ sở dữ liệu Supabase
 * Dùng cho toán tử .in('subject', aliases)
 */
export function getSubjectAliases(rawSubject?: string | null): string[] {
  if (!rawSubject || !rawSubject.trim()) return [];
  const normalized = normalizeSubjectName(rawSubject);

  const matched = SYSTEM_SUBJECTS.find((sub) => sub.name === normalized);
  if (matched) {
    // Trả về tập hợp các tên đại diện chính và các biến thể thông dụng
    const set = new Set<string>([matched.name, ...matched.aliases]);
    return Array.from(set);
  }

  return [rawSubject.trim()];
}

/**
 * So sánh chính xác 2 tên môn học xem có cùng đại diện cho một môn hay không
 * Không dùng includes() lỏng lẻo để tránh nhầm (như 'Khoa học' vs 'Khoa học tự nhiên')
 */
export function isMatchingSubject(
  subjectA?: string | null,
  subjectB?: string | null
): boolean {
  if (!subjectA || !subjectB) return false;
  const normA = normalizeSubjectName(subjectA);
  const normB = normalizeSubjectName(subjectB);

  if (normA && normB && normA.toLowerCase() === normB.toLowerCase()) {
    return true;
  }

  // Đối chiếu chéo qua aliases
  const aliasesA = getSubjectAliases(subjectA).map((a) => a.toLowerCase());
  const aliasesB = getSubjectAliases(subjectB).map((b) => b.toLowerCase());

  return aliasesA.some((a) => aliasesB.includes(a));
}

/**
 * Kiểm tra xem một môn học có thuộc cấp học cho phép hay không
 */
export function isValidSubjectForLevel(
  subject: string,
  level?: EducationLevel | null
): boolean {
  if (!level) return true;
  const subjects = getSubjectsForEducationLevel(level);
  return subjects.some((sub) => isMatchingSubject(sub.name, subject));
}
