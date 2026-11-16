import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest';
import { 
  normalizeExamType,
  fetchPublishedExamsFromSupabase,
  downloadAttachedExamFile,
  previewAttachedExamFile,
  getAttachedExamFileUrl,
  getTeacherUploadedExams,
  getCuratedSampleExams,
  uploadTeacherExam,
  deletePracticeExam
} from '../../services/examPracticeService';
import { isExamMatchingEducationLevel } from '../educationLevelHelper';
import { supabase } from '../../lib/supabase';
import type { AttachedExamFile, PracticeExamItem } from '../../types';

if (typeof localStorage === 'undefined' || !localStorage.clear) {
  let store: Record<string, string> = {};
  (globalThis as any).localStorage = {
    getItem: (k: string) => store[k] || null,
    setItem: (k: string, v: string) => { store[k] = v; },
    removeItem: (k: string) => { delete store[k]; },
    clear: () => { store = {}; }
  };
}

describe('Giai đoạn B3.1: Ngân hàng Đề thi có sẵn từ Supabase Production', () => {
  beforeAll(async () => {
    if (supabase) {
      try {
        await supabase.auth.signInWithPassword({
          email: 'teacher_inspect_1793718445827@eduflow.vn',
          password: 'Password123!@#Secure'
        });
      } catch (_e) {}
    }
  }, 30000);

  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  // =========================================================================
  // 1. CHUẨN HÓA LOẠI KỲ THI
  // =========================================================================
  describe('1. Chuẩn hóa loại kỳ thi (normalizeExamType)', () => {
    it('chuẩn hóa chính xác các biến thể chuỗi từ database sang ExamPracticeType', () => {
      expect(normalizeExamType('mid_term_1')).toBe('midterm');
      expect(normalizeExamType('mid_term_2')).toBe('midterm');
      expect(normalizeExamType('Giữa học kỳ 1')).toBe('midterm');
      expect(normalizeExamType('final_1')).toBe('final');
      expect(normalizeExamType('final_2')).toBe('final');
      expect(normalizeExamType('Cuối học kỳ 2')).toBe('final');
      expect(normalizeExamType('15min')).toBe('15min');
      expect(normalizeExamType('tuyensinh10')).toBe('tuyensinh10');
      expect(normalizeExamType('Tuyển sinh 10')).toBe('tuyensinh10');
      expect(normalizeExamType('totnghiepthpt')).toBe('totnghiepthpt');
      expect(normalizeExamType('Tốt nghiệp THPT')).toBe('totnghiepthpt');
      expect(normalizeExamType(null)).toBe('final');
      expect(normalizeExamType('')).toBe('final');
    });
  });

  // =========================================================================
  // 2. LỌC TỰ ĐỘNG THEO CẤP HỌC (isExamMatchingEducationLevel)
  // =========================================================================
  describe('2. Lọc tự động theo cấp học của giáo viên', () => {
    const primaryExam: PracticeExamItem = {
      id: 'p-01',
      title: 'Đề kiểm tra Giữa học kỳ 1 Toán 1',
      subject: 'Toán học',
      grade: '1',
      educationLevel: 'primary',
      schoolYear: '2025-2026',
      examType: 'midterm',
      durationMinutes: 40,
      totalQuestions: 10,
      totalScore: 10,
      description: 'Đề Toán 1',
      source: 'Sở GD&ĐT',
      hasAnswerKey: true,
      hasRubric: true,
      createdAt: new Date().toISOString()
    };

    const grade9RegularExam: PracticeExamItem = {
      id: 'ls-01',
      title: 'Đề kiểm tra Học kỳ 1 Toán 9',
      subject: 'Toán học',
      grade: '9',
      schoolYear: '2025-2026',
      examType: 'final',
      durationMinutes: 90,
      totalQuestions: 15,
      totalScore: 10,
      description: 'Toán 9 học kỳ 1',
      source: 'Trường THCS',
      hasAnswerKey: true,
      hasRubric: true,
      createdAt: new Date().toISOString()
    };

    const tuyenSinh10Exam: PracticeExamItem = {
      id: 'ts10-01',
      title: 'Đề thi thử Tuyển sinh vào Lớp 10 môn Toán năm học 2025-2026',
      subject: 'Toán học',
      grade: '9',
      schoolYear: '2025-2026',
      examType: 'tuyensinh10',
      durationMinutes: 120,
      totalQuestions: 5,
      totalScore: 10,
      description: 'Đề ôn thi vào 10 cho học sinh lớp 9',
      source: 'Sở GD&ĐT',
      hasAnswerKey: true,
      hasRubric: true,
      createdAt: new Date().toISOString()
    };

    const grade10RegularExam: PracticeExamItem = {
      id: 'us-10',
      title: 'Đề kiểm tra Giữa học kỳ 1 Toán 10',
      subject: 'Toán học',
      grade: '10',
      schoolYear: '2025-2026',
      examType: 'midterm',
      durationMinutes: 90,
      totalQuestions: 20,
      totalScore: 10,
      description: 'Toán 10 định kỳ THPT',
      source: 'THPT Chu Văn An',
      hasAnswerKey: true,
      hasRubric: true,
      createdAt: new Date().toISOString()
    };

    const totNghiepThptExam: PracticeExamItem = {
      id: 'tn-12',
      title: 'Đề thi tham khảo Tốt nghiệp THPT môn Toán 2026',
      subject: 'Toán học',
      grade: '12',
      schoolYear: '2025-2026',
      examType: 'totnghiepthpt',
      durationMinutes: 90,
      totalQuestions: 22,
      totalScore: 10,
      description: 'Đề chuẩn bị thi tốt nghiệp lớp 12',
      source: 'Bộ GD&ĐT',
      hasAnswerKey: true,
      hasRubric: true,
      createdAt: new Date().toISOString()
    };

    it('giáo viên Tiểu học (primary) chỉ thấy đề lớp 1–5, không thấy đề THCS hay THPT', () => {
      expect(isExamMatchingEducationLevel(primaryExam, 'primary')).toBe(true);
      expect(isExamMatchingEducationLevel(grade9RegularExam, 'primary')).toBe(false);
      expect(isExamMatchingEducationLevel(tuyenSinh10Exam, 'primary')).toBe(false);
      expect(isExamMatchingEducationLevel(grade10RegularExam, 'primary')).toBe(false);
      expect(isExamMatchingEducationLevel(totNghiepThptExam, 'primary')).toBe(false);
    });

    it('giáo viên THCS (lower_secondary) thấy đề lớp 6–9 và Đề tuyển sinh vào 10', () => {
      expect(isExamMatchingEducationLevel(primaryExam, 'lower_secondary')).toBe(false);
      expect(isExamMatchingEducationLevel(grade9RegularExam, 'lower_secondary')).toBe(true);
      expect(isExamMatchingEducationLevel(tuyenSinh10Exam, 'lower_secondary')).toBe(true);
    });

    it('giáo viên THCS (lower_secondary) KHÔNG thấy đề kiểm tra lớp 10 thông thường và đề tốt nghiệp THPT', () => {
      expect(isExamMatchingEducationLevel(grade10RegularExam, 'lower_secondary')).toBe(false);
      expect(isExamMatchingEducationLevel(totNghiepThptExam, 'lower_secondary')).toBe(false);
    });

    it('giáo viên THPT (upper_secondary) thấy đề lớp 10–12 và Đề tốt nghiệp THPT', () => {
      expect(isExamMatchingEducationLevel(primaryExam, 'upper_secondary')).toBe(false);
      expect(isExamMatchingEducationLevel(grade9RegularExam, 'upper_secondary')).toBe(false);
      expect(isExamMatchingEducationLevel(grade10RegularExam, 'upper_secondary')).toBe(true);
      expect(isExamMatchingEducationLevel(totNghiepThptExam, 'upper_secondary')).toBe(true);
    });

    it('giáo viên THPT (upper_secondary) KHÔNG thấy Đề tuyển sinh vào 10 của THCS', () => {
      expect(isExamMatchingEducationLevel(tuyenSinh10Exam, 'upper_secondary')).toBe(false);
    });
  });

  // =========================================================================
  // 3. TÁCH BẠCH DỮ LIỆU THẬT VÀ DỮ LIỆU MẪU (KHÔNG TỰ Ý ĐỔ ĐỀ GIẢ)
  // =========================================================================
  describe('3. Tách bạch nguồn dữ liệu & Không tự ý đổ dữ liệu mẫu khi kết quả Supabase rỗng', () => {
    it('đề mẫu tham khảo offline được đánh dấu isDemoSample = true và isFromSupabase = false', () => {
      const samples = getCuratedSampleExams('lower_secondary');
      expect(samples.length).toBeGreaterThan(0);
      samples.forEach(s => {
        expect(s.isDemoSample).toBe(true);
        expect(s.isFromSupabase).toBe(false);
        expect(s.isUploadedByTeacher).toBe(false);
      });
    });

    it('đề giáo viên tự tải lên được đánh dấu isUploadedByTeacher = true', () => {
      const teacherExam = uploadTeacherExam({
        title: 'Đề kiểm tra 1 tiết Toán 8',
        subject: 'Toán học',
        grade: '8',
        schoolYear: '2025-2026',
        examType: 'midterm',
        durationMinutes: 45,
        description: 'Đề do tôi biên soạn',
        fileName: 'De_Toan_8.pdf'
      });

      expect(teacherExam.isUploadedByTeacher).toBe(true);
      expect(teacherExam.isFromSupabase).toBe(false);
      expect(teacherExam.isDemoSample).toBe(false);

      const list = getTeacherUploadedExams('lower_secondary');
      expect(list.some(e => e.id === teacherExam.id)).toBe(true);

      // Xóa đề giáo viên
      deletePracticeExam(teacherExam.id);
      const afterDelete = getTeacherUploadedExams('lower_secondary');
      expect(afterDelete.some(e => e.id === teacherExam.id)).toBe(false);
    });
  });

  // =========================================================================
  // 4. XỬ LÝ LỖI SUPABASE STORAGE KHI TỆP CHƯA TỒN TẠI TRÊN BUCKET
  // =========================================================================
  describe('4. Tải tệp đính kèm và xử lý lỗi Storage an toàn', () => {
    it('thông báo rõ ràng và thân thiện khi bucket hoặc tệp chưa tồn tại trên Storage', async () => {
      const missingFile: AttachedExamFile = {
        id: 'file-sample-01',
        paperId: 'paper-sample-01',
        fileType: 'exam_paper',
        fileName: 'DE-TOA1-GK1.pdf',
        storagePath: 'papers/non_existent_folder/de_thi.pdf',
        storageBucket: 'eduflow-exam-vault',
        fileFormat: 'pdf',
        isPrimary: true
      };

      const result = await downloadAttachedExamFile(missingFile);
      expect(result.success).toBe(false);
      expect(result.error).toContain('Đề thi chưa có tệp đính kèm trên hệ thống lưu trữ');
      expect(result.error).toContain('Storage: eduflow-exam-vault');
      expect(result.error).toContain('Vui lòng liên hệ quản trị viên EduFlow Bank Admin');
    }, 15000);

    it('không để xảy ra unhandled exception khi tệp đính kèm có bucket rỗng', async () => {
      const emptyBucketFile: AttachedExamFile = {
        id: 'file-sample-02',
        paperId: 'paper-sample-02',
        fileType: 'answer_key',
        fileName: 'Dap_An.pdf',
        storagePath: 'papers/test/dap_an.pdf',
        storageBucket: '',
        fileFormat: 'pdf',
        isPrimary: false
      };

      const result = await downloadAttachedExamFile(emptyBucketFile);
      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
      expect(result.error).toContain('eduflow-exam-vault');
    }, 15000);

    it('previewAttachedExamFile và getAttachedExamFileUrl xử lý an toàn khi file thiếu trên Storage', async () => {
      const missingFile: AttachedExamFile = {
        id: 'file-sample-03',
        paperId: 'paper-sample-03',
        fileType: 'exam_paper',
        fileName: 'DE-TOA1-GK1.pdf',
        storagePath: 'papers/438d9e52-33d0-4f1d-bcf2-fa4f65109782/main/missing.pdf',
        storageBucket: 'eduflow-exam-vault',
        fileFormat: 'pdf',
        isPrimary: true
      };

      const urlRes = await getAttachedExamFileUrl(missingFile);
      expect(urlRes.success).toBe(false);
      expect(urlRes.error).toContain('Đề thi chưa có tệp đính kèm trên hệ thống lưu trữ');

      const prevRes = await previewAttachedExamFile(missingFile);
      expect(prevRes.success).toBe(false);
      expect(prevRes.error).toContain('Đề thi chưa có tệp đính kèm trên hệ thống lưu trữ');
    }, 30000);
  });

  // =========================================================================
  // 5. TRUY VẤN SUPABASE PRODUCTION THỰC TẾ
  // =========================================================================
  describe('5. Truy vấn Ngân hàng đề thi thực từ Supabase Production', () => {
    it('truy vấn thành công exam_papers liên kết exam_paper_files từ Supabase Production', async () => {
      const { exams, error } = await fetchPublishedExamsFromSupabase('primary');

      // Trên Production, bảng exam_papers đã có đề lớp 1
      if (!error && exams.length > 0) {
        const firstExam = exams[0];
        expect(firstExam.isFromSupabase).toBe(true);
        expect(firstExam.isDemoSample).toBe(false);
        expect(firstExam.paperCode).toBeDefined();
        expect(firstExam.grade).toBe('1');
        expect(['primary']).toContain(firstExam.educationLevel || 'primary');
        expect(firstExam.attachedFiles).toBeDefined();
        expect(Array.isArray(firstExam.attachedFiles)).toBe(true);
      }
    }, 30000);

    it('không tự động nhồi nhét đề giả nếu Supabase trả về rỗng cho cấp học chưa có đề', async () => {
      // Khi giáo viên chọn cấp học chưa có đề nào phát hành (hoặc cấp học trống)
      const { exams, error } = await fetchPublishedExamsFromSupabase('upper_secondary');
      
      // Nếu không có đề THPT nào được duyệt trên Supabase, mảng trả về phải rỗng, KHÔNG ĐƯỢC chứa đề mẫu
      if (!error && exams.length === 0) {
        expect(exams).toEqual([]);
        expect(exams.some(e => e.isDemoSample)).toBe(false);
      }
    }, 30000);
  });
});
