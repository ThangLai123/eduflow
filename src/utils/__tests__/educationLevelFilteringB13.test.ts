import { describe, it, expect } from 'vitest';
import { 
  getGradesForEducationLevel, 
  getNumericGradesForEducationLevel,
  isGradeInEducationLevel, 
  classifyExamCategory,
  isExamMatchingEducationLevel,
  validateGradeForLevel,
  getUserScopedCacheKey
} from '../educationLevelHelper';
import { getPracticeExams } from '../../services/examPracticeService';
import { 
  createTeacherClass 
} from '../../services/classStorageService';
import { searchRealBankQuestionsForAIExam } from '../../services/aiLessonPlanExamService';
import type { QuestionBankItem, PracticeExamItem } from '../../types';

describe('B1.3 - Tự động lọc toàn bộ dữ liệu theo cấp học của giáo viên', () => {

  describe('1. Phân nhóm khối lớp theo cấp học chuẩn xác', () => {
    it('Cấp Tiểu học (primary): Chỉ bao gồm Lớp 1 - 5', () => {
      const grades = getGradesForEducationLevel('primary');
      const numericGrades = getNumericGradesForEducationLevel('primary');
      expect(grades).toEqual(['1', '2', '3', '4', '5']);
      expect(numericGrades).toEqual([1, 2, 3, 4, 5]);

      expect(isGradeInEducationLevel('1', 'primary')).toBe(true);
      expect(isGradeInEducationLevel('5', 'primary')).toBe(true);
      expect(isGradeInEducationLevel('6', 'primary')).toBe(false);
      expect(isGradeInEducationLevel('10', 'primary')).toBe(false);
      expect(isGradeInEducationLevel('12', 'primary')).toBe(false);
    });

    it('Cấp THCS (lower_secondary): Chỉ bao gồm Lớp 6 - 9', () => {
      const grades = getGradesForEducationLevel('lower_secondary');
      const numericGrades = getNumericGradesForEducationLevel('lower_secondary');
      expect(grades).toEqual(['6', '7', '8', '9']);
      expect(numericGrades).toEqual([6, 7, 8, 9]);

      expect(isGradeInEducationLevel('6', 'lower_secondary')).toBe(true);
      expect(isGradeInEducationLevel('9', 'lower_secondary')).toBe(true);
      expect(isGradeInEducationLevel('5', 'lower_secondary')).toBe(false);
      expect(isGradeInEducationLevel('10', 'lower_secondary')).toBe(false);
    });

    it('Cấp THPT (upper_secondary): Chỉ bao gồm Lớp 10 - 12', () => {
      const grades = getGradesForEducationLevel('upper_secondary');
      const numericGrades = getNumericGradesForEducationLevel('upper_secondary');
      expect(grades).toEqual(['10', '11', '12']);
      expect(numericGrades).toEqual([10, 11, 12]);

      expect(isGradeInEducationLevel('10', 'upper_secondary')).toBe(true);
      expect(isGradeInEducationLevel('12', 'upper_secondary')).toBe(true);
      expect(isGradeInEducationLevel('9', 'upper_secondary')).toBe(false);
      expect(isGradeInEducationLevel('1', 'upper_secondary')).toBe(false);
    });
  });

  describe('2. Phân loại và nhận diện đề thi Tuyển sinh 10 vs Tốt nghiệp THPT', () => {
    it('Phân loại chính xác đề Tuyển sinh vào lớp 10 (thuộc THCS cho học sinh lớp 9)', () => {
      const examTS10: Partial<PracticeExamItem> = {
        id: 'exam-ts10-01',
        title: 'Đề thi tuyển sinh vào lớp 10 môn Toán năm học 2025-2026',
        targetGrade: '9',
        category: 'tuyensinh10',
        examType: 'tuyensinh10'
      } as any;

      expect(classifyExamCategory(examTS10)).toBe('tuyensinh10');
      // Phải hiển thị cho giáo viên THCS
      expect(isExamMatchingEducationLevel(examTS10, 'lower_secondary')).toBe(true);
      // Tuyệt đối không hiển thị cho giáo viên THPT dù có số 10 trong tên
      expect(isExamMatchingEducationLevel(examTS10, 'upper_secondary')).toBe(false);
      // Không hiển thị cho Tiểu học
      expect(isExamMatchingEducationLevel(examTS10, 'primary')).toBe(false);
    });

    it('Phân loại chính xác đề Tốt nghiệp THPT (thuộc THPT cho học sinh lớp 12)', () => {
      const examTN: Partial<PracticeExamItem> = {
        id: 'exam-tn-01',
        title: 'Đề thi thử tốt nghiệp THPT Quốc gia môn Toán 2026',
        targetGrade: '12',
        category: 'totnghiepthpt',
        examType: 'totnghiepthpt'
      } as any;

      expect(classifyExamCategory(examTN)).toBe('totnghiepthpt');
      // Phải hiển thị cho giáo viên THPT
      expect(isExamMatchingEducationLevel(examTN, 'upper_secondary')).toBe(true);
      // Tuyệt đối không hiển thị cho giáo viên THCS
      expect(isExamMatchingEducationLevel(examTN, 'lower_secondary')).toBe(false);
      // Không hiển thị cho Tiểu học
      expect(isExamMatchingEducationLevel(examTN, 'primary')).toBe(false);
    });

    it('Kho đề thi getPracticeExams lọc chuẩn xác theo 3 cấp học', () => {
      // Tiểu học: Chỉ thấy đề lớp 1-5, không thấy đề THCS hay THPT
      const primaryExams = getPracticeExams('primary');
      expect(primaryExams.length).toBeGreaterThan(0);
      primaryExams.forEach(e => {
        expect(['1', '2', '3', '4', '5']).toContain(String(e.grade));
        expect(e.title.toLowerCase()).not.toContain('tốt nghiệp thpt');
        expect(e.title.toLowerCase()).not.toContain('tuyển sinh vào 10');
      });

      // THCS: Chỉ thấy đề lớp 6-9 và đề Tuyển sinh 10, không thấy đề Tốt nghiệp THPT
      const thcsExams = getPracticeExams('lower_secondary');
      expect(thcsExams.length).toBeGreaterThan(0);
      const hasTS10 = thcsExams.some(e => e.title.includes('Tuyển sinh vào lớp 10') || (e as any).category === 'tuyensinh10' || e.examType === 'tuyensinh10');
      expect(hasTS10).toBe(true);
      const hasTNTHPT = thcsExams.some(e => e.title.includes('Tốt nghiệp THPT') || (e as any).category === 'totnghiepthpt' || e.examType === 'totnghiepthpt');
      expect(hasTNTHPT).toBe(false);

      // THPT: Chỉ thấy đề 10-12 và Tốt nghiệp THPT, không thấy đề Tuyển sinh 10
      const thptExams = getPracticeExams('upper_secondary');
      expect(thptExams.length).toBeGreaterThan(0);
      const hasTNTHPTInTHPT = thptExams.some(e => e.title.includes('Tốt nghiệp THPT') || (e as any).category === 'totnghiepthpt' || e.examType === 'totnghiepthpt');
      expect(hasTNTHPTInTHPT).toBe(true);
      const hasTS10InTHPT = thptExams.some(e => e.title.includes('Tuyển sinh vào lớp 10') || (e as any).category === 'tuyensinh10');
      expect(hasTS10InTHPT).toBe(false);
    });

    it('EduFlow Bank Admin (khi không truyền educationLevel): Nhìn thấy toàn bộ đề thi từ lớp 1 - 12', () => {
      const allExams = getPracticeExams();
      expect(allExams.length).toBeGreaterThan(getPracticeExams('primary').length);
      expect(allExams.length).toBeGreaterThan(getPracticeExams('lower_secondary').length);
      expect(allExams.length).toBeGreaterThan(getPracticeExams('upper_secondary').length);
    });
  });

  describe('3. Phân hệ 1: Kiểm soát tạo lớp và nhân bản lớp học theo cấp học', () => {
    it('Xác thực khối hợp lệ theo cấp học', () => {
      expect(validateGradeForLevel('4', 'primary').valid).toBe(true);
      expect(validateGradeForLevel('6', 'primary').valid).toBe(false);

      expect(validateGradeForLevel('8', 'lower_secondary').valid).toBe(true);
      expect(validateGradeForLevel('4', 'lower_secondary').valid).toBe(false);
      expect(validateGradeForLevel('10', 'lower_secondary').valid).toBe(false);

      expect(validateGradeForLevel('11', 'upper_secondary').valid).toBe(true);
      expect(validateGradeForLevel('9', 'upper_secondary').valid).toBe(false);
    });

    it('Từ chối tạo lớp học ngoài phạm vi cấp học của giáo viên', async () => {
      const teacherMock = { id: 'teacher-thcs-123', email: 'thcs@eduflow.vn' } as any;

      // Giáo viên THCS cố gắng tạo lớp 4 (Tiểu học) -> Từ chối và trả về lỗi
      const resPrimary = await createTeacherClass({
        name: 'Lớp 4B',
        grade: '4',
        subject: 'Toán học',
        schoolYear: '2026-2027'
      }, teacherMock, 'lower_secondary');

      expect(resPrimary.success).toBe(false);
      expect(resPrimary.error).toContain('không thuộc cấp Trung học cơ sở');

      // Giáo viên THCS cố gắng tạo lớp 11 (THPT) -> Từ chối và trả về lỗi
      const resTHPT = await createTeacherClass({
        name: 'Lớp 11A',
        grade: '11',
        subject: 'Toán học',
        schoolYear: '2026-2027'
      }, teacherMock, 'lower_secondary');

      expect(resTHPT.success).toBe(false);
      expect(resTHPT.error).toContain('không thuộc cấp Trung học cơ sở');
    });
  });

  describe('4. Cách ly bộ nhớ Cache theo userId và education_level', () => {
    it('Tạo cache key phân tách độc lập khi đổi tài khoản hoặc đổi cấp học', () => {
      const keyUserA_THCS = getUserScopedCacheKey('classes', 'user-001', 'lower_secondary');
      const keyUserA_THPT = getUserScopedCacheKey('classes', 'user-001', 'upper_secondary');
      const keyUserB_THCS = getUserScopedCacheKey('classes', 'user-002', 'lower_secondary');

      expect(keyUserA_THCS).toBe('classes_user-001_lower_secondary');
      expect(keyUserA_THPT).toBe('classes_user-001_upper_secondary');
      expect(keyUserB_THCS).toBe('classes_user-002_lower_secondary');

      // Các key phải khác biệt hoàn toàn để tránh leak dữ liệu cũ
      expect(keyUserA_THCS).not.toEqual(keyUserA_THPT);
      expect(keyUserA_THCS).not.toEqual(keyUserB_THCS);
    });
  });

  describe('5. Phân hệ 3: Tìm kiếm câu hỏi bằng AI không lấy chéo cấp học', () => {
    const mockPool: QuestionBankItem[] = [
      {
        id: 'q-pri-01',
        subject: 'Toán học',
        grade: '4',
        topic: 'Số tự nhiên',
        lesson: 'Phép nhân',
        points: 0.25,
        level: 'recognition',
        questionType: 'mcq',
        questionText: 'Tính 25 x 10',
        options: ['A. 250', 'B. 25', 'C. 2500', 'D. 205'],
        correctAnswer: 'A. 250',
        status: 'approved',
        isVerified: true,
        isShared: true,
        isActive: true,
        createdAt: '2026-01-01'
      },
      {
        id: 'q-thcs-01',
        subject: 'Toán học',
        grade: '6',
        topic: 'Số nguyên',
        lesson: 'Số đối',
        points: 0.25,
        level: 'recognition',
        questionType: 'mcq',
        questionText: 'Số đối của 5 là:',
        options: ['A. -5', 'B. 5', 'C. 1/5', 'D. 0'],
        correctAnswer: 'A. -5',
        status: 'approved',
        isVerified: true,
        isShared: true,
        isActive: true,
        createdAt: '2026-01-01'
      },
      {
        id: 'q-thpt-01',
        subject: 'Toán học',
        grade: '10',
        topic: 'Mệnh đề',
        lesson: 'Mệnh đề phủ định',
        points: 0.25,
        level: 'recognition',
        questionType: 'mcq',
        questionText: 'Phủ định của mệnh đề P là:',
        options: ['A. Không P', 'B. P đúng', 'C. P sai', 'D. Tất cả'],
        correctAnswer: 'A. Không P',
        status: 'approved',
        isVerified: true,
        isShared: true,
        isActive: true,
        createdAt: '2026-01-01'
      }
    ];

    it('AI chỉ tìm câu hỏi trong phạm vi cấp học của giáo viên', async () => {
      // Yêu cầu tìm câu hỏi cho giáo viên THCS (Lớp 6)
      const res = await searchRealBankQuestionsForAIExam({
        title: 'Đề kiểm tra Toán 6',
        grade: '6',
        subject: 'Toán học',
        topic: 'Số nguyên',
        educationLevel: 'lower_secondary',
        allowedGrades: ['6', '7', '8', '9'],
        durationMinutes: 45,
        totalQuestions: 1,
        allowedQuestionTypes: ['mcq'],
        difficultyDistribution: { recognition: 100, understanding: 0, application: 0, advancedApplication: 0 }
      }, null, mockPool);

      expect(res.candidates.length).toBe(1);
      expect(res.candidates[0].question.id).toBe('q-thcs-01');
      expect(res.candidates[0].question.grade).toBe('6');
    });

    it('Không truy xuất câu hỏi của cấp học khác ngay cả khi tên môn hoặc nội dung tương tự', async () => {
      // Cố gắng tìm câu hỏi Lớp 4 (Tiểu học) nhưng tài khoản là THCS
      const res = await searchRealBankQuestionsForAIExam({
        title: 'Đề kiểm tra',
        grade: '4',
        subject: 'Toán học',
        topic: 'Số tự nhiên',
        educationLevel: 'lower_secondary', // Cấp THCS
        allowedGrades: ['6', '7', '8', '9'],
        durationMinutes: 45,
        totalQuestions: 1,
        allowedQuestionTypes: ['mcq'],
        difficultyDistribution: { recognition: 100, understanding: 0, application: 0, advancedApplication: 0 }
      }, null, mockPool);

      // Phải lọc bỏ hoàn toàn, không trả về q-pri-01 cho giáo viên THCS
      expect(res.candidates.length).toBe(0);
    });
  });
});
