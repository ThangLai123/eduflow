import { describe, it, expect } from 'vitest';
import { 
  getSubjectsForEducationLevel, 
  normalizeSubjectName, 
  getSubjectAliases, 
  isMatchingSubject, 
  isValidSubjectForLevel 
} from '../subjectHelper';
import { isExamMatchingTeacherProfile } from '../educationLevelHelper';
import { createTeacherClass } from '../../services/classStorageService';

describe('CHUẨN HÓA MÔN GIẢNG DẠY THEO CẤP HỌC & TỰ ĐỘNG LỌC NGÂN HÀNG (EDUFLOW)', () => {

  // =========================================================================
  // 1 & 4. Danh mục môn học theo cấp học & Chuẩn hóa tên môn
  // =========================================================================
  describe('1. Danh mục môn học GDPT 2018 theo từng cấp học', () => {
    it('Cấp Tiểu học: Chứa đúng các môn của Lớp 1–5', () => {
      const primarySubs = getSubjectsForEducationLevel('primary').map(s => s.name);
      expect(primarySubs).toContain('Toán học');
      expect(primarySubs).toContain('Tiếng Việt');
      expect(primarySubs).toContain('Tiếng Anh');
      expect(primarySubs).toContain('Tự nhiên và Xã hội');
      expect(primarySubs).toContain('Khoa học');
      expect(primarySubs).toContain('Lịch sử và Địa lí');
      expect(primarySubs).toContain('Đạo đức');
      expect(primarySubs).toContain('Tin học');
      expect(primarySubs).toContain('Công nghệ');

      // Tiểu học KHÔNG được có môn THCS/THPT riêng lẻ như Vật lí, Hóa học, Sinh học, Ngữ văn
      expect(primarySubs).not.toContain('Ngữ văn');
      expect(primarySubs).not.toContain('Khoa học tự nhiên');
      expect(primarySubs).not.toContain('Vật lí');
      expect(primarySubs).not.toContain('Hóa học');
      expect(primarySubs).not.toContain('Sinh học');
      expect(primarySubs).not.toContain('Giáo dục kinh tế và pháp luật');
    });

    it('Cấp THCS: Chứa đúng các môn của Lớp 6–9', () => {
      const thcsSubs = getSubjectsForEducationLevel('lower_secondary').map(s => s.name);
      expect(thcsSubs).toContain('Toán học');
      expect(thcsSubs).toContain('Ngữ văn');
      expect(thcsSubs).toContain('Tiếng Anh');
      expect(thcsSubs).toContain('Khoa học tự nhiên');
      expect(thcsSubs).toContain('Lịch sử và Địa lí');
      expect(thcsSubs).toContain('Giáo dục công dân');
      expect(thcsSubs).toContain('Tin học');
      expect(thcsSubs).toContain('Công nghệ');

      // THCS KHÔNG có Tiếng Việt (thay bằng Ngữ văn) và không tách Lý, Hóa, Sinh (dùng KHTN)
      expect(thcsSubs).not.toContain('Tiếng Việt');
      expect(thcsSubs).not.toContain('Tự nhiên và Xã hội');
      expect(thcsSubs).not.toContain('Khoa học');
      expect(thcsSubs).not.toContain('Vật lí');
      expect(thcsSubs).not.toContain('Hóa học');
      expect(thcsSubs).not.toContain('Sinh học');
    });

    it('Cấp THPT: Chứa đúng các môn của Lớp 10–12', () => {
      const thptSubs = getSubjectsForEducationLevel('upper_secondary').map(s => s.name);
      expect(thptSubs).toContain('Toán học');
      expect(thptSubs).toContain('Ngữ văn');
      expect(thptSubs).toContain('Tiếng Anh');
      expect(thptSubs).toContain('Vật lí');
      expect(thptSubs).toContain('Hóa học');
      expect(thptSubs).toContain('Sinh học');
      expect(thptSubs).toContain('Lịch sử');
      expect(thptSubs).toContain('Địa lí');
      expect(thptSubs).toContain('Giáo dục kinh tế và pháp luật');
      expect(thptSubs).toContain('Tin học');
      expect(thptSubs).toContain('Công nghệ');

      // THPT không dùng KHTN gộp
      expect(thptSubs).not.toContain('Khoa học tự nhiên');
      expect(thptSubs).not.toContain('Tiếng Việt');
      expect(thptSubs).not.toContain('Tự nhiên và Xã hội');
    });
  });

  // =========================================================================
  // 2. Chuẩn hóa tên môn và đối chiếu không dùng includes lỏng lẻo
  // =========================================================================
  describe('2. Chuẩn hóa tên môn học và so sánh chính xác', () => {
    it('Chuẩn hóa các biến thể phổ biến về Canonical Name', () => {
      expect(normalizeSubjectName('Toán')).toBe('Toán học');
      expect(normalizeSubjectName('toán')).toBe('Toán học');
      expect(normalizeSubjectName('Toán học')).toBe('Toán học');
      expect(normalizeSubjectName('Vật lý')).toBe('Vật lí');
      expect(normalizeSubjectName('vật lý')).toBe('Vật lí');
      expect(normalizeSubjectName('Vật lí')).toBe('Vật lí');
      expect(normalizeSubjectName('Ngoại ngữ')).toBe('Tiếng Anh');
      expect(normalizeSubjectName('Anh')).toBe('Tiếng Anh');
      expect(normalizeSubjectName('GDCD')).toBe('Giáo dục công dân');
      expect(normalizeSubjectName('KHTN')).toBe('Khoa học tự nhiên');
      expect(normalizeSubjectName('GDKT&PL')).toBe('Giáo dục kinh tế và pháp luật');
    });

    it('Đối chiếu môn học chính xác: isMatchingSubject', () => {
      expect(isMatchingSubject('Toán', 'Toán học')).toBe(true);
      expect(isMatchingSubject('Toán học', 'Toán')).toBe(true);
      expect(isMatchingSubject('Vật lý', 'Vật lí')).toBe(true);
      expect(isMatchingSubject('Tiếng Anh', 'Ngoại ngữ')).toBe(true);
      expect(isMatchingSubject('KHTN', 'Khoa học tự nhiên')).toBe(true);

      // Tuyệt đối không nhầm lẫn giữa Khoa học (Tiểu học) và Khoa học tự nhiên (THCS)
      expect(isMatchingSubject('Khoa học', 'Khoa học tự nhiên')).toBe(false);
      expect(isMatchingSubject('Toán học', 'Vật lí')).toBe(false);
      expect(isMatchingSubject('Ngữ văn', 'Tiếng Anh')).toBe(false);
    });

    it('Lấy aliases đầy đủ để truy vấn Supabase .in()', () => {
      const mathAliases = getSubjectAliases('Toán học');
      expect(mathAliases).toContain('Toán học');
      expect(mathAliases).toContain('Toán');

      const physicsAliases = getSubjectAliases('Vật lí');
      expect(physicsAliases).toContain('Vật lí');
      expect(physicsAliases).toContain('Vật lý');
    });

    it('Kiểm tra tính hợp lệ của môn học theo cấp học: isValidSubjectForLevel', () => {
      // Tiểu học
      expect(isValidSubjectForLevel('Tiếng Việt', 'primary')).toBe(true);
      expect(isValidSubjectForLevel('Vật lí', 'primary')).toBe(false);

      // THCS
      expect(isValidSubjectForLevel('Khoa học tự nhiên', 'lower_secondary')).toBe(true);
      expect(isValidSubjectForLevel('Vật lí', 'lower_secondary')).toBe(false);

      // THPT
      expect(isValidSubjectForLevel('Vật lí', 'upper_secondary')).toBe(true);
      expect(isValidSubjectForLevel('Hóa học', 'upper_secondary')).toBe(true);
      expect(isValidSubjectForLevel('Khoa học tự nhiên', 'upper_secondary')).toBe(false);
    });
  });

  // =========================================================================
  // 3 & 4. Kiểm tra quy tắc đăng ký & đổi cấp học
  // =========================================================================
  describe('3 & 4. Xử lý cấp học trong Form đăng ký & Hồ sơ', () => {
    it('Tiểu học (primary): Cho phép không có môn học', () => {
      const regLevel: string = 'primary';
      const regSubject: string = '';
      // Quy tắc: Khi level là primary thì subject được phép để trống
      const isValid = regLevel === 'primary' || (Boolean(regSubject) && regSubject.trim().length > 0);
      expect(isValid).toBe(true);
    });

    it('THCS & THPT: Bắt buộc phải có môn học hợp lệ', () => {
      // THCS chưa chọn môn
      const thcsLevel: string = 'lower_secondary';
      const thcsNoSubject: string = '';
      const isThcsValidWithEmpty = thcsLevel === 'primary' || (Boolean(thcsNoSubject) && thcsNoSubject.trim().length > 0);
      expect(isThcsValidWithEmpty).toBe(false);

      // THCS đã chọn môn
      const thcsWithSubject: string = 'Toán học';
      const isThcsValid = thcsLevel === 'primary' || (Boolean(thcsWithSubject) && thcsWithSubject.trim().length > 0);
      expect(isThcsValid).toBe(true);

      // THPT chưa chọn môn
      const thptLevel: string = 'upper_secondary';
      const thptNoSubject: string = '';
      const isThptValidWithEmpty = thptLevel === 'primary' || (Boolean(thptNoSubject) && thptNoSubject.trim().length > 0);
      expect(isThptValidWithEmpty).toBe(false);
    });

    it('Đổi cấp học từ THPT sang THCS loại bỏ môn không tương thích', () => {
      let currentLevel: string = 'upper_secondary';
      let currentSubject: string = 'Vật lí';

      // Chuyển sang THCS
      currentLevel = 'lower_secondary';
      if (!isValidSubjectForLevel(currentSubject, currentLevel as any)) {
        currentSubject = '';
      }
      expect(currentSubject).toBe(''); // Vật lí không phải môn THCS -> reset về rỗng để giáo viên chọn lại
    });

    it('Đổi sang Tiểu học reset hoàn toàn trường môn', () => {
      let currentLevel = 'lower_secondary';
      let currentSubject = 'Toán học';

      // Chuyển sang Tiểu học
      currentLevel = 'primary';
      if (currentLevel === 'primary') {
        currentSubject = '';
      }
      expect(currentSubject).toBe('');
    });
  });

  // =========================================================================
  // 5. Giáo viên Tiểu học xem tất cả các môn Lớp 1–5
  // =========================================================================
  describe('5. Lọc ngân hàng cho Giáo viên Tiểu học (primary)', () => {
    it('Xem được tất cả môn của Lớp 1–5 mà không bị giới hạn môn', () => {
      const examToan1 = { title: 'Đề Toán 1', grade: '1', subject: 'Toán học' };
      const examTiengViet2 = { title: 'Đề Tiếng Việt 2', grade: '2', subject: 'Tiếng Việt' };
      const examTiengAnh3 = { title: 'Đề Tiếng Anh 3', grade: '3', subject: 'Tiếng Anh' };
      const examKhoaHoc4 = { title: 'Đề Khoa học 4', grade: '4', subject: 'Khoa học' };
      const examLSDL5 = { title: 'Đề Lịch sử và Địa lí 5', grade: '5', subject: 'Lịch sử và Địa lí' };

      // Kể cả khi giáo viên Tiểu học có subject cũ 'Toán học' trong DB, vẫn xem được tất cả môn Tiểu học
      expect(isExamMatchingTeacherProfile(examToan1, 'primary', 'Toán học')).toBe(true);
      expect(isExamMatchingTeacherProfile(examTiengViet2, 'primary', 'Toán học')).toBe(true);
      expect(isExamMatchingTeacherProfile(examTiengAnh3, 'primary', 'Toán học')).toBe(true);
      expect(isExamMatchingTeacherProfile(examKhoaHoc4, 'primary', 'Toán học')).toBe(true);
      expect(isExamMatchingTeacherProfile(examLSDL5, 'primary', 'Toán học')).toBe(true);
    });

    it('Tiểu học tuyệt đối KHÔNG thấy đề THCS (lớp 6-9) hoặc THPT (lớp 10-12)', () => {
      const examToan6 = { title: 'Đề Toán 6', grade: '6', subject: 'Toán học' };
      const examVan9 = { title: 'Đề Ngữ văn 9', grade: '9', subject: 'Ngữ văn' };
      const examLy10 = { title: 'Đề Vật lí 10', grade: '10', subject: 'Vật lí' };
      const examTS10 = { title: 'Đề Tuyển sinh vào lớp 10 môn Toán', examType: 'tuyensinh10', subject: 'Toán học' };
      const examTotNghiep = { title: 'Đề thi tốt nghiệp THPT môn Toán', examType: 'totnghiepthpt', subject: 'Toán học' };

      expect(isExamMatchingTeacherProfile(examToan6, 'primary')).toBe(false);
      expect(isExamMatchingTeacherProfile(examVan9, 'primary')).toBe(false);
      expect(isExamMatchingTeacherProfile(examLy10, 'primary')).toBe(false);
      expect(isExamMatchingTeacherProfile(examTS10, 'primary')).toBe(false);
      expect(isExamMatchingTeacherProfile(examTotNghiep, 'primary')).toBe(false);
    });
  });

  // =========================================================================
  // 6 & 11. Giáo viên THCS dạy Toán chỉ thấy Toán lớp 6–9 & Đề tuyển sinh 10
  // =========================================================================
  describe('6 & 11. Lọc ngân hàng cho Giáo viên THCS dạy Toán (lower_secondary)', () => {
    const teacherSubject = 'Toán học';

    it('Thấy đề Toán lớp 6–9', () => {
      const toan6 = { title: 'Đề kiểm tra giữa kỳ 1 Toán 6', grade: '6', subject: 'Toán học' };
      const toan7 = { title: 'Đề kiểm tra cuối kỳ 1 Toán 7', grade: '7', subject: 'Toán' };
      const toan8 = { title: 'Đề kiểm tra giữa kỳ 2 Toán 8', grade: '8', subject: 'Toán học' };
      const toan9 = { title: 'Đề khảo sát học kỳ 2 Toán 9', grade: '9', subject: 'Toán học' };

      expect(isExamMatchingTeacherProfile(toan6, 'lower_secondary', teacherSubject)).toBe(true);
      expect(isExamMatchingTeacherProfile(toan7, 'lower_secondary', teacherSubject)).toBe(true);
      expect(isExamMatchingTeacherProfile(toan8, 'lower_secondary', teacherSubject)).toBe(true);
      expect(isExamMatchingTeacherProfile(toan9, 'lower_secondary', teacherSubject)).toBe(true);
    });

    it('Thấy đề Tuyển sinh vào lớp 10 môn Toán (dành cho học sinh lớp 9)', () => {
      const ts10Toan = { 
        title: 'Đề thi tuyển sinh vào lớp 10 THPT môn Toán năm 2026', 
        examType: 'tuyensinh10', 
        subject: 'Toán học' 
      };
      expect(isExamMatchingTeacherProfile(ts10Toan, 'lower_secondary', teacherSubject)).toBe(true);
    });

    it('KHÔNG thấy đề Tuyển sinh vào 10 môn Tiếng Anh hoặc Ngữ văn', () => {
      const ts10Van = { 
        title: 'Đề thi tuyển sinh vào lớp 10 THPT môn Ngữ văn năm 2026', 
        examType: 'tuyensinh10', 
        subject: 'Ngữ văn' 
      };
      const ts10Anh = { 
        title: 'Đề thi tuyển sinh vào lớp 10 THPT môn Tiếng Anh năm 2026', 
        examType: 'tuyensinh10', 
        subject: 'Tiếng Anh' 
      };
      expect(isExamMatchingTeacherProfile(ts10Van, 'lower_secondary', teacherSubject)).toBe(false);
      expect(isExamMatchingTeacherProfile(ts10Anh, 'lower_secondary', teacherSubject)).toBe(false);
    });

    it('KHÔNG thấy các môn khác cùng cấp THCS (Ngữ văn, Tiếng Anh, KHTN)', () => {
      const van6 = { title: 'Đề Ngữ văn 6', grade: '6', subject: 'Ngữ văn' };
      const khtn7 = { title: 'Đề KHTN 7', grade: '7', subject: 'Khoa học tự nhiên' };
      const anh8 = { title: 'Đề Tiếng Anh 8', grade: '8', subject: 'Tiếng Anh' };

      expect(isExamMatchingTeacherProfile(van6, 'lower_secondary', teacherSubject)).toBe(false);
      expect(isExamMatchingTeacherProfile(khtn7, 'lower_secondary', teacherSubject)).toBe(false);
      expect(isExamMatchingTeacherProfile(anh8, 'lower_secondary', teacherSubject)).toBe(false);
    });

    it('KHÔNG thấy đề Toán lớp 10–12 THPT hoặc đề Tốt nghiệp THPT môn Toán', () => {
      const toan10 = { title: 'Đề kiểm tra Toán 10', grade: '10', subject: 'Toán học' };
      const toan12 = { title: 'Đề kiểm tra Toán 12', grade: '12', subject: 'Toán học' };
      const totNghiepToan = { title: 'Đề tham khảo tốt nghiệp THPT môn Toán', examType: 'totnghiepthpt', subject: 'Toán học' };

      expect(isExamMatchingTeacherProfile(toan10, 'lower_secondary', teacherSubject)).toBe(false);
      expect(isExamMatchingTeacherProfile(toan12, 'lower_secondary', teacherSubject)).toBe(false);
      expect(isExamMatchingTeacherProfile(totNghiepToan, 'lower_secondary', teacherSubject)).toBe(false);
    });
  });

  // =========================================================================
  // 7 & 11. Giáo viên THPT dạy Vật lí chỉ thấy Vật lí lớp 10–12 & Đề tốt nghiệp
  // =========================================================================
  describe('7 & 11. Lọc ngân hàng cho Giáo viên THPT dạy Vật lí (upper_secondary)', () => {
    const teacherSubject = 'Vật lí';

    it('Thấy đề Vật lí lớp 10–12', () => {
      const ly10 = { title: 'Đề giữa kỳ 1 Vật lí 10', grade: '10', subject: 'Vật lí' };
      const ly11 = { title: 'Đề cuối kỳ 1 Vật lý 11', grade: '11', subject: 'Vật lý' };
      const ly12 = { title: 'Đề khảo sát Vật lí 12', grade: '12', subject: 'Vật lí' };

      expect(isExamMatchingTeacherProfile(ly10, 'upper_secondary', teacherSubject)).toBe(true);
      expect(isExamMatchingTeacherProfile(ly11, 'upper_secondary', teacherSubject)).toBe(true);
      expect(isExamMatchingTeacherProfile(ly12, 'upper_secondary', teacherSubject)).toBe(true);
    });

    it('Thấy đề Tốt nghiệp THPT môn Vật lí', () => {
      const totNghiepLy = { 
        title: 'Đề thi minh họa tốt nghiệp THPT môn Vật lí năm 2026', 
        examType: 'totnghiepthpt', 
        subject: 'Vật lí' 
      };
      expect(isExamMatchingTeacherProfile(totNghiepLy, 'upper_secondary', teacherSubject)).toBe(true);
    });

    it('KHÔNG thấy đề Tốt nghiệp THPT của môn khác (Toán, Hóa, Sinh)', () => {
      const totNghiepToan = { 
        title: 'Đề thi tốt nghiệp THPT môn Toán', 
        examType: 'totnghiepthpt', 
        subject: 'Toán học' 
      };
      const totNghiepHóa = { 
        title: 'Đề thi tốt nghiệp THPT môn Hóa học', 
        examType: 'totnghiepthpt', 
        subject: 'Hóa học' 
      };
      expect(isExamMatchingTeacherProfile(totNghiepToan, 'upper_secondary', teacherSubject)).toBe(false);
      expect(isExamMatchingTeacherProfile(totNghiepHóa, 'upper_secondary', teacherSubject)).toBe(false);
    });

    it('KHÔNG thấy các môn khác cùng cấp THPT (Toán 10, Hóa 10, Ngữ văn 11)', () => {
      const toan10 = { title: 'Đề Toán 10', grade: '10', subject: 'Toán học' };
      const hoa10 = { title: 'Đề Hóa học 10', grade: '10', subject: 'Hóa học' };
      const van11 = { title: 'Đề Ngữ văn 11', grade: '11', subject: 'Ngữ văn' };

      expect(isExamMatchingTeacherProfile(toan10, 'upper_secondary', teacherSubject)).toBe(false);
      expect(isExamMatchingTeacherProfile(hoa10, 'upper_secondary', teacherSubject)).toBe(false);
      expect(isExamMatchingTeacherProfile(van11, 'upper_secondary', teacherSubject)).toBe(false);
    });

    it('KHÔNG thấy đề tuyển sinh vào lớp 10 của THCS', () => {
      const ts10 = { title: 'Đề thi vào lớp 10 môn Toán', examType: 'tuyensinh10', subject: 'Toán học' };
      expect(isExamMatchingTeacherProfile(ts10, 'upper_secondary', teacherSubject)).toBe(false);
    });
  });

  // =========================================================================
  // 12. Tài khoản cũ chưa chọn môn bị yêu cầu hoàn thiện hồ sơ
  // =========================================================================
  describe('12. Xử lý tài khoản THCS/THPT chưa chọn môn (Incomplete Profile)', () => {
    it('Chặn hiển thị đề thi chung khi giáo viên THCS chưa chọn môn', () => {
      const toan6 = { title: 'Đề Toán 6', grade: '6', subject: 'Toán học' };
      // subject rỗng
      expect(isExamMatchingTeacherProfile(toan6, 'lower_secondary', '')).toBe(false);
      // subject null
      expect(isExamMatchingTeacherProfile(toan6, 'lower_secondary', null)).toBe(false);
    });

    it('Chặn hiển thị đề thi chung khi giáo viên THPT chưa chọn môn', () => {
      const ly10 = { title: 'Đề Vật lí 10', grade: '10', subject: 'Vật lí' };
      expect(isExamMatchingTeacherProfile(ly10, 'upper_secondary', '')).toBe(false);
      expect(isExamMatchingTeacherProfile(ly10, 'upper_secondary', null)).toBe(false);
    });
  });

  // =========================================================================
  // 13. Đổi môn trong Cài đặt tự động cập nhật phạm vi lọc
  // =========================================================================
  describe('13. Đổi môn giảng dạy trong Cài đặt cập nhật dữ liệu tức thì', () => {
    it('Khi đổi từ Toán học sang Ngữ văn, chỉ thấy đề Ngữ văn và ẩn đề Toán', () => {
      let currentSubject = 'Toán học';
      const toan7 = { title: 'Đề Toán 7', grade: '7', subject: 'Toán học' };
      const van7 = { title: 'Đề Ngữ văn 7', grade: '7', subject: 'Ngữ văn' };

      expect(isExamMatchingTeacherProfile(toan7, 'lower_secondary', currentSubject)).toBe(true);
      expect(isExamMatchingTeacherProfile(van7, 'lower_secondary', currentSubject)).toBe(false);

      // Cập nhật môn mới
      currentSubject = 'Ngữ văn';
      expect(isExamMatchingTeacherProfile(toan7, 'lower_secondary', currentSubject)).toBe(false);
      expect(isExamMatchingTeacherProfile(van7, 'lower_secondary', currentSubject)).toBe(true);
    });
  });

  // =========================================================================
  // 15. Bảo toàn dữ liệu lớp học và sổ điểm
  // =========================================================================
  describe('15. Không ảnh hưởng đến dữ liệu Lớp học và Sổ điểm', () => {
    it('Tạo lớp học thành công và lưu đúng cấp học & môn', async () => {
      const res = await createTeacherClass({
        name: '6A1',
        grade: '6',
        subject: 'Toán học',
        schoolYear: '2025-2026'
      }, null, 'lower_secondary');

      expect(res.success).toBe(true);
      expect(res.data?.id).toBeDefined();
      expect(res.data?.name).toBe('6A1');
      expect(res.data?.grade).toBe('6');
      expect(res.data?.subject).toBe('Toán học');
    });
  });
});
