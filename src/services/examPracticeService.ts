import type { PracticeExamItem, ExamPracticeType, ExamQuestion, EducationLevel, AttachedExamFile } from '../types';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { isExamMatchingEducationLevel, isExamMatchingTeacherProfile } from '../utils/educationLevelHelper';
import { getCurrentSchoolYear } from '../utils/schoolYear';

const PRACTICE_EXAMS_STORAGE_KEY = 'eduflow_practice_exams_data';
const TEACHER_EXAMS_STORAGE_KEY = 'eduflow_teacher_uploaded_exams';

const inMemoryStore: Record<string, string> = {};

function getStorageItem(key: string): string | null {
  try {
    if (typeof localStorage !== 'undefined') {
      return localStorage.getItem(key);
    }
  } catch (_e) {}
  return inMemoryStore[key] || null;
}

function setStorageItem(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value);
      return;
    }
  } catch (_e) {}
  inMemoryStore[key] = value;
}

/**
 * Chuẩn hóa kiểu kỳ thi từ chuỗi Supabase sang ExamPracticeType
 */
export function normalizeExamType(raw?: string | null): ExamPracticeType {
  if (!raw) return 'final';
  const lower = raw.toLowerCase().trim();
  if (lower === '15min' || lower.includes('15p') || lower.includes('15_min') || lower.includes('15 phút')) return '15min';
  if (
    lower === 'midterm' || 
    lower.includes('mid_term') || 
    lower.includes('giữa kỳ') || 
    lower.includes('giữa') || 
    lower.includes('giua_ky') || 
    lower.includes('giua') || 
    lower === 'mid_term_1' || 
    lower === 'mid_term_2'
  ) return 'midterm';
  if (
    lower === 'final' || 
    lower.includes('final') || 
    lower.includes('cuối kỳ') || 
    lower.includes('cuối') || 
    lower.includes('cuoi_ky') || 
    lower.includes('cuoi') || 
    lower === 'final_1' || 
    lower === 'final_2'
  ) return 'final';
  if (lower === 'tuyensinh10' || lower.includes('tuyensinh') || lower.includes('tuyển sinh') || lower.includes('tuyen_sinh')) return 'tuyensinh10';
  if (lower === 'totnghiepthpt' || lower.includes('totnghiep') || lower.includes('tốt nghiệp') || lower.includes('tot_nghiep')) return 'totnghiepthpt';
  return 'topic';
}


/**
 * Lấy danh sách đề thi do giáo viên tự tải lên (lưu trong LocalStorage)
 */
export function getTeacherUploadedExams(educationLevel?: EducationLevel | null): PracticeExamItem[] {
  let list: PracticeExamItem[] = [];
  try {
    const raw = getStorageItem(TEACHER_EXAMS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        list = parsed.map(e => ({ ...e, isUploadedByTeacher: true }));
      }
    }
  } catch (_e) {
    list = [];
  }

  // Khả năng tương thích ngược: kiểm tra thêm kho cũ
  try {
    const legacyRaw = getStorageItem(PRACTICE_EXAMS_STORAGE_KEY);
    if (legacyRaw) {
      const legacyParsed = JSON.parse(legacyRaw);
      if (Array.isArray(legacyParsed)) {
        const legacyTeacherExams = legacyParsed.filter((e: any) => e.isUploadedByTeacher && !list.some(l => l.id === e.id));
        list = [...list, ...legacyTeacherExams];
      }
    }
  } catch (_e) {}

  if (!educationLevel) return list;
  return list.filter(e => isExamMatchingEducationLevel(e, educationLevel));
}

/**
 * Đề thi giáo viên đã lưu trên thiết bị (không có đề mẫu viết cứng).
 */
export function getPracticeExams(educationLevel?: EducationLevel | null): PracticeExamItem[] {
  return getTeacherUploadedExams(educationLevel);
}

/**
 * Giáo viên tải lên file đề thi PDF/DOCX kèm đáp án và hướng dẫn chấm
 */
export function uploadTeacherExam(params: {
  title: string;
  subject: string;
  grade: string;
  schoolYear: string;
  examType: ExamPracticeType;
  durationMinutes: number;
  description: string;
  fileName: string;
  answerKeyContent?: string;
  rubricContent?: string;
  questions?: ExamQuestion[];
}): PracticeExamItem {
  const currentTeacherList = getTeacherUploadedExams();
  const newExam: PracticeExamItem = {
    id: `teacher-exam-${Date.now()}`,
    title: params.title,
    subject: params.subject,
    grade: params.grade,
    schoolYear: params.schoolYear || getCurrentSchoolYear(),
    examType: params.examType,
    durationMinutes: params.durationMinutes || 45,
    totalQuestions: params.questions?.length ?? 0,
    totalScore: 10.0,
    description: params.description || `Đề thi do giáo viên tải lên: ${params.fileName}`,
    source: 'Tài liệu giáo viên tải lên',
    isUploadedByTeacher: true,
    isFromSupabase: false,
    isDemoSample: false,
    uploadedFileName: params.fileName,
    hasAnswerKey: !!params.answerKeyContent,
    hasRubric: !!params.rubricContent,
    contentSnippet: params.answerKeyContent || '',
    questions: params.questions || [],
    createdAt: new Date().toISOString()
  };

  currentTeacherList.unshift(newExam);
  setStorageItem(TEACHER_EXAMS_STORAGE_KEY, JSON.stringify(currentTeacherList));

  // Cập nhật key cũ để đồng bộ backward compatibility
  try {
    const rawLegacy = getStorageItem(PRACTICE_EXAMS_STORAGE_KEY);
    const legacyList = rawLegacy ? JSON.parse(rawLegacy) : [];
    if (Array.isArray(legacyList)) {
      legacyList.unshift(newExam);
      setStorageItem(PRACTICE_EXAMS_STORAGE_KEY, JSON.stringify(legacyList));
    }
  } catch (_e) {}

  return newExam;
}

/**
 * Xóa một đề thi đã tải lên của giáo viên
 */
export function deletePracticeExam(examId: string): void {
  const currentList = getTeacherUploadedExams();
  const filtered = currentList.filter(e => e.id !== examId);
  setStorageItem(TEACHER_EXAMS_STORAGE_KEY, JSON.stringify(filtered));

  try {
    const legacyRaw = getStorageItem(PRACTICE_EXAMS_STORAGE_KEY);
    if (legacyRaw) {
      const parsed = JSON.parse(legacyRaw);
      if (Array.isArray(parsed)) {
        setStorageItem(PRACTICE_EXAMS_STORAGE_KEY, JSON.stringify(parsed.filter((e: any) => e.id !== examId)));
      }
    }
  } catch (_e) {}
}

/**
 * Truy vấn ngân hàng đề thi thật từ Supabase Production (bảng public.exam_papers kết nối public.exam_paper_files)
 * TUÂN THỦ NGHIÊM NGẶT:
 * 1. Chỉ lấy đề đã duyệt status = 'approved', is_shared = true, is_active = true.
 * 2. Tự động lọc theo cấp học educationLevel (Tiểu học: 1-5; THCS: 6-9 + Tuyển sinh 10; THPT: 10-12 + Tốt nghiệp THPT).
 * 3. Tuyệt đối KHÔNG giả lập dữ liệu mẫu khi Supabase trả về 0 kết quả.
 */
export async function fetchPublishedExamsFromSupabase(
  educationLevel?: EducationLevel | null,
  teacherSubject?: string | null
): Promise<{ exams: PracticeExamItem[]; error: string | null }> {
  if (!isSupabaseConfigured() || !supabase) {
    return {
      exams: [],
      error: 'Hệ thống chưa kết nối cơ sở dữ liệu Supabase.'
    };
  }

  try {
    const { data, error } = await supabase
      .from('exam_papers')
      .select(`
        id,
        paper_code,
        title,
        grade,
        education_level,
        subject,
        exam_type,
        semester,
        school_year,
        exam_year,
        province,
        organization,
        duration_minutes,
        total_points,
        structure_type,
        total_questions,
        curriculum_standard,
        textbook,
        source,
        source_url,
        source_type,
        sharing_rights,
        status,
        is_verified,
        is_shared,
        is_active,
        has_answer_key,
        has_rubric,
        metadata,
        created_at,
        updated_at,
        exam_paper_files (
          id,
          paper_id,
          file_type,
          test_code,
          file_name,
          storage_path,
          storage_bucket,
          file_format,
          file_size_bytes,
          sha256_hash,
          is_primary,
          created_at
        )
      `)
      .eq('is_shared', true)
      .eq('status', 'approved')
      .eq('is_active', true)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('[ExamPracticeService] Lỗi khi truy vấn exam_papers từ Supabase:', error);
      return { exams: [], error: error.message };
    }

    if (!Array.isArray(data)) {
      return { exams: [], error: null };
    }

    const mappedExams: PracticeExamItem[] = data.map((d: any) => {
      const files: AttachedExamFile[] = Array.isArray(d.exam_paper_files)
        ? d.exam_paper_files.map((f: any) => ({
            id: f.id,
            paperId: f.paper_id,
            fileType: f.file_type || 'exam_paper',
            testCode: f.test_code,
            fileName: f.file_name,
            storagePath: f.storage_path,
            storageBucket: f.storage_bucket || 'eduflow-exam-vault',
            fileFormat: f.file_format || 'pdf',
            fileSizeBytes: f.file_size_bytes,
            isPrimary: !!f.is_primary
          }))
        : [];

      const primaryFile = files.find(f => f.isPrimary) || files[0];
      const normalizedExamType = normalizeExamType(d.exam_type);

      const hasAnswerKey = Boolean(
        d.has_answer_key ||
        files.some(f => f.fileType === 'answer_key')
      );
      const hasRubric = Boolean(
        d.has_rubric ||
        files.some(f => f.fileType === 'rubric')
      );

      return {
        id: d.id,
        paperCode: d.paper_code || undefined,
        title: d.title || 'Đề thi chính thức',
        subject: d.subject || 'Tổng hợp',
        grade: String(d.grade || '1'),
        educationLevel: d.education_level || undefined,
        schoolYear: d.school_year || (d.exam_year ? `${d.exam_year}-${d.exam_year + 1}` : ''),
        examType: normalizedExamType,
        durationMinutes: d.duration_minutes || 60,
        totalQuestions: d.total_questions || 0,
        totalScore: Number(d.total_points || 10),
        description: d.metadata?.description || `Đề thi chính thức được phát hành: ${d.title}`,
        source: d.organization || d.source || 'Ngân hàng EduFlow',
        isUploadedByTeacher: false,
        isFromSupabase: true,
        isDemoSample: false,
        hasAnswerKey,
        hasRubric,
        province: d.province || undefined,
        examYear: d.exam_year || undefined,
        variantCode: d.paper_code || undefined,
        curriculumStandard: d.curriculum_standard || 'GDPT 2018',
        textbook: d.textbook || undefined,
        contentSnippet: `Mã đề: ${d.paper_code || '---'}. Tiêu chuẩn: ${d.curriculum_standard || 'GDPT 2018'}.${d.textbook ? ` Bộ sách: ${d.textbook}.` : ''}`,
        attachedFiles: files,
        downloadPdfUrl: primaryFile && primaryFile.fileFormat === 'pdf' ? primaryFile.storagePath : undefined,
        downloadWordUrl: primaryFile && (primaryFile.fileFormat === 'docx' || primaryFile.fileFormat === 'doc') ? primaryFile.storagePath : undefined,
        createdAt: d.created_at || new Date().toISOString()
      };
    });

    // Lọc theo cấp học và môn giảng dạy của giáo viên
    const filteredExams = educationLevel
      ? mappedExams.filter(exam => isExamMatchingTeacherProfile(exam, educationLevel, teacherSubject))
      : mappedExams;

    return { exams: filteredExams, error: null };
  } catch (err: any) {
    console.error('[ExamPracticeService] Ngoại lệ khi đọc đề từ Supabase:', err);
    return { exams: [], error: err.message || 'Lỗi không xác định khi kết nối Supabase' };
  }
}

/**
 * Lấy signed URL có thời hạn (1 giờ) từ Supabase Storage cho file đính kèm
 * Trả về thông báo lỗi nhẹ nhàng nếu bucket hoặc file chưa tồn tại
 */
export async function getAttachedExamFileUrl(
  file: AttachedExamFile
): Promise<{ success: boolean; error?: string; url?: string }> {
  if (!isSupabaseConfigured() || !supabase) {
    return {
      success: false,
      error: 'Hệ thống chưa kết nối cơ sở dữ liệu Supabase.'
    };
  }

  const bucketName = file.storageBucket || 'eduflow-exam-vault';

  try {
    const { data, error } = await supabase.storage
      .from(bucketName)
      .createSignedUrl(file.storagePath, 3600);

    if (error || !data?.signedUrl) {
      return {
        success: false,
        error: `Đề thi chưa có tệp đính kèm trên hệ thống lưu trữ (Storage: ${bucketName}). Vui lòng liên hệ quản trị viên EduFlow Bank Admin.`
      };
    }

    try {
      const headResponse = await fetch(data.signedUrl, { method: 'HEAD' });
      if (!headResponse.ok && headResponse.status >= 400) {
        return {
          success: false,
          error: `Đề thi chưa có tệp đính kèm trên hệ thống lưu trữ (Storage: ${bucketName}). Vui lòng liên hệ quản trị viên EduFlow Bank Admin.`
        };
      }
    } catch {
      // CORS có thể chặn HEAD, tiếp tục sử dụng signed URL
    }

    return { success: true, url: data.signedUrl };
  } catch (_err) {
    return {
      success: false,
      error: `Đề thi chưa có tệp đính kèm trên hệ thống lưu trữ (Storage: ${bucketName}). Vui lòng liên hệ quản trị viên EduFlow Bank Admin.`
    };
  }
}

/**
 * Mở xem trước file PDF/Word trực tiếp trên trình duyệt qua Signed URL
 */
export async function previewAttachedExamFile(
  file: AttachedExamFile
): Promise<{ success: boolean; error?: string; url?: string }> {
  const result = await getAttachedExamFileUrl(file);
  if (!result.success || !result.url) {
    return result;
  }

  if (typeof window !== 'undefined') {
    window.open(result.url, '_blank', 'noopener,noreferrer');
  }

  return result;
}

/**
 * Tải file đính kèm chính thức từ Supabase Storage về máy tính
 */
export async function downloadAttachedExamFile(
  file: AttachedExamFile
): Promise<{ success: boolean; error?: string; url?: string }> {
  const result = await getAttachedExamFileUrl(file);
  if (!result.success || !result.url) {
    return result;
  }

  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const anchor = document.createElement('a');
    anchor.href = result.url;
    anchor.download = file.fileName || 'de_thi.pdf';
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  }

  return result;
}

/**
 * Hàm tương thích ngược: Tải đề thi từ Supabase nếu có, hoặc danh sách cục bộ
 */
export async function fetchPublishedExamsAsync(educationLevel?: EducationLevel | null): Promise<PracticeExamItem[]> {
  const result = await fetchPublishedExamsFromSupabase(educationLevel);
  if (!result.error && result.exams.length > 0) {
    return result.exams;
  }
  return getPracticeExams(educationLevel);
}
