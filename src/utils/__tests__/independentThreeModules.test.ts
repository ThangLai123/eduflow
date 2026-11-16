import { describe, it, expect, beforeEach, vi } from 'vitest';
import { 
  getStoredClasses, 
  saveClass, 
  deleteClass, 
  addStudentToClass, 
  updateStudentInClass,
  deleteStudent,
  linkExamToClass, 
  saveScoresForClass,
  fetchTeacherClasses,
  createTeacherClass,
  updateStudentInTeacherClass,
  deleteStudentFromTeacherClass,
  importStudentsToTeacherClass
} from '../../services/classStorageService';
import { 
  getPracticeExams, 
  uploadTeacherExam, 
  deletePracticeExam 
} from '../../services/examPracticeService';

describe('EDUFLOW – KIỂM THỬ 3 PHÂN HỆ CHỨC NĂNG ĐỘC LẬP & LIÊN KẾT DỮ LIỆU', () => {
  beforeEach(() => {
    if (typeof localStorage === 'undefined') {
      const store: Record<string, string> = {};
      (globalThis as any).localStorage = {
        getItem: (k: string) => store[k] ?? null,
        setItem: (k: string, v: string) => { store[k] = String(v); },
        removeItem: (k: string) => { delete store[k]; },
        clear: () => { Object.keys(store).forEach(k => delete store[k]); }
      };
    } else {
      try {
        localStorage.clear();
      } catch (_e) {}
    }
    vi.clearAllMocks();
  });

  // =========================================================================
  // 1. PHÂN HỆ QUẢN LÝ LỚP HỌC (ĐỘC LẬP)
  // =========================================================================
  describe('Phân hệ 1: Quản lý Lớp học & Sổ điểm', () => {
    it('Khởi tạo danh sách lớp mặc định đầy đủ khối 6, 9, 12 khi bộ nhớ trống', () => {
      const classes = getStoredClasses();
      expect(classes.length).toBeGreaterThanOrEqual(3);

      const class6A1 = classes.find(c => c.name.includes('6A1'));
      expect(class6A1).toBeDefined();
      expect(class6A1?.grade).toBe('6');
      expect(class6A1?.students.length).toBeGreaterThan(0);

      const class9A = classes.find(c => c.name.includes('9A'));
      expect(class9A).toBeDefined();
      expect(class9A?.grade).toBe('9');

      const class12A1 = classes.find(c => c.name.includes('12A1'));
      expect(class12A1).toBeDefined();
      expect(class12A1?.grade).toBe('12');
    });

    it('Tạo lớp học mới và lưu trữ bền vững', () => {
      const newClass = saveClass({
        name: 'Lớp 8B2',
        grade: '8',
        subject: 'Toán học',
        schoolYear: '2025-2026',
        teacherName: 'Phạm Thị Lan'
      });

      expect(newClass.id).toBeDefined();
      expect(newClass.name).toBe('Lớp 8B2');
      expect(newClass.grade).toBe('8');

      const all = getStoredClasses();
      const found = all.find(c => c.id === newClass.id);
      expect(found).toBeDefined();
      expect(found?.teacherName).toBe('Phạm Thị Lan');
    });

    it('Thêm, cập nhật và xóa học sinh trong lớp', () => {
      const newClass = saveClass({
        name: 'Lớp 7C',
        grade: '7',
        subject: 'KHTN'
      });

      // Thêm học sinh
      const student = addStudentToClass(newClass.id, {
        id: 'HS0701',
        name: 'Đặng Quốc Huy',
        gender: 'Nam',
        dob: '10/05/2013',
        status: 'Đang học'
      });

      expect(student.stt).toBe(1);
      expect(student.name).toBe('Đặng Quốc Huy');

      let updated = getStoredClasses().find(c => c.id === newClass.id);
      expect(updated?.studentCount).toBe(1);

      // Xóa học sinh
      deleteStudent(newClass.id, 'HS0701');
      updated = getStoredClasses().find(c => c.id === newClass.id);
      expect(updated?.studentCount).toBe(0);
    });

    it('Chỉnh sửa thông tin học sinh trong lớp', () => {
      const cls = saveClass({
        name: 'Lớp 11A3',
        grade: '11',
        subject: 'Vật lí'
      });

      addStudentToClass(cls.id, {
        id: 'HS1101',
        name: 'Lê Hoàng Nam',
        studentCode: 'SBD-1101',
        gender: 'Nam',
        dob: '12/08/2009',
        status: 'Đang học'
      });

      // Sửa thông tin học sinh
      const updatedStudent = updateStudentInClass(cls.id, 'HS1101', {
        name: 'Lê Hoàng Nam (Đổi tên)',
        gender: 'Nam',
        status: 'Chuyển trường'
      });

      expect(updatedStudent).toBeDefined();
      expect(updatedStudent?.name).toBe('Lê Hoàng Nam (Đổi tên)');
      expect(updatedStudent?.status).toBe('Chuyển trường');

      const foundClass = getStoredClasses().find(c => c.id === cls.id);
      const studentInClass = foundClass?.students.find(s => s.id === 'HS1101');
      expect(studentInClass?.name).toBe('Lê Hoàng Nam (Đổi tên)');
      expect(studentInClass?.status).toBe('Chuyển trường');
    });

    it('Xóa một lớp học khỏi hệ thống', () => {
      const cls = saveClass({ name: 'Lớp Tạm 10A5', grade: '10' });
      expect(getStoredClasses().some(c => c.id === cls.id)).toBe(true);

      deleteClass(cls.id);
      expect(getStoredClasses().some(c => c.id === cls.id)).toBe(false);
    });
  });

  // =========================================================================
  // 2. PHÂN HỆ LUYỆN ĐỀ / TẢI ĐỀ CÓ SẴN (ĐỘC LẬP)
  // =========================================================================
  describe('Phân hệ 2: Luyện đề / Tải đề có sẵn', () => {
    it('Không bắt buộc tạo lớp trước khi tra cứu hoặc tải đề', () => {
      // Khi không có lớp nào được tạo, kho đề vẫn truy xuất đầy đủ
      const exams = getPracticeExams();
      expect(exams.length).toBeGreaterThanOrEqual(4);
    });

    it('Cung cấp đề thi Tuyển sinh vào Lớp 10 chuyên biệt cho học sinh Lớp 9', () => {
      const exams = getPracticeExams();
      const grade9Exams = exams.filter(e => e.grade === '9' && e.examType === 'tuyensinh10');
      expect(grade9Exams.length).toBeGreaterThanOrEqual(1);

      const math9Exam = grade9Exams.find(e => e.subject === 'Toán học');
      expect(math9Exam).toBeDefined();
      expect(math9Exam?.title).toContain('Tuyển sinh vào Lớp 10');
      expect(math9Exam?.hasAnswerKey).toBe(true);
      expect(math9Exam?.hasRubric).toBe(true);
      expect(math9Exam?.durationMinutes).toBe(120);
    });

    it('Cung cấp đề thi Tốt nghiệp THPT chuẩn cấu trúc mới Bộ GD&ĐT cho Lớp 12', () => {
      const exams = getPracticeExams();
      const grade12Exams = exams.filter(e => e.grade === '12' && e.examType === 'totnghiepthpt');
      expect(grade12Exams.length).toBeGreaterThanOrEqual(1);

      const math12Exam = grade12Exams.find(e => e.subject === 'Toán học');
      expect(math12Exam).toBeDefined();
      expect(math12Exam?.title).toContain('Tốt nghiệp THPT');
      expect(math12Exam?.hasAnswerKey).toBe(true);
      // Hỗ trợ dạng Đúng/Sai hoặc MCQ theo cấu trúc mới
      expect(math12Exam?.questions?.some(q => q.type === 'true_false' || q.type === 'mcq')).toBe(true);
    });

    it('Giáo viên tải lên đề thi PDF/DOCX của riêng mình kèm đáp án và barem chấm', () => {
      const uploaded = uploadTeacherExam({
        title: 'Đề thi Khảo sát Toán 9 Quận Cầu Giấy 2026',
        subject: 'Toán học',
        grade: '9',
        schoolYear: '2025-2026',
        examType: 'tuyensinh10',
        durationMinutes: 90,
        description: 'Đề khảo sát do giáo viên bộ môn tổng hợp',
        fileName: 'DeThi_KhaoSat_Toan9_CauGiay.docx',
        answerKeyContent: 'Bài 1: A=2, B=√x/(√x-1)... Bài 2: Hệ phương trình có nghiệm (2; 1)...',
        rubricContent: 'Tiêu chí 1: Rút gọn đúng (1.0đ), Tiêu chí 2: Tính giá trị (1.0đ)'
      });

      expect(uploaded.id).toBeDefined();
      expect(uploaded.isUploadedByTeacher).toBe(true);
      expect(uploaded.uploadedFileName).toBe('DeThi_KhaoSat_Toan9_CauGiay.docx');
      expect(uploaded.hasAnswerKey).toBe(true);
      expect(uploaded.hasRubric).toBe(true);

      const list = getPracticeExams();
      expect(list.some(e => e.id === uploaded.id)).toBe(true);

      // Xóa đề đã tải lên
      deletePracticeExam(uploaded.id);
      expect(getPracticeExams().some(e => e.id === uploaded.id)).toBe(false);
    });
  });

  // =========================================================================
  // 3. LIÊN KẾT DỮ LIỆU KHI CHẤM BÀI & NHẬP ĐIỂM
  // =========================================================================
  describe('Liên kết dữ liệu khi Chấm bài & Nhập điểm theo lớp', () => {
    it('Chỉ liên kết lớp và ghi điểm khi giáo viên thực hiện chấm bài cho học sinh', () => {
      // 1. Tạo lớp 6A1 với 2 học sinh
      const cls = saveClass({
        name: 'Lớp 6A1 Test',
        grade: '6',
        subject: 'Toán học'
      });
      addStudentToClass(cls.id, { id: 'HS01', name: 'Nguyễn Văn An', gender: 'Nam', dob: '01/01/2014', status: 'Đang học' });
      addStudentToClass(cls.id, { id: 'HS02', name: 'Trần Thị Mai', gender: 'Nữ', dob: '02/02/2014', status: 'Đang học' });

      // 2. Liên kết một bài kiểm tra vào lớp
      linkExamToClass(cls.id, {
        id: 'exam-15p-test',
        title: 'Kiểm tra 15 phút Số học 6',
        subject: 'Toán học',
        totalQuestions: 10
      });

      const updatedClass = getStoredClasses().find(c => c.id === cls.id);
      expect(updatedClass?.linkedExams.length).toBe(1);
      expect(updatedClass?.linkedExams[0].title).toBe('Kiểm tra 15 phút Số học 6');

      // 3. Giáo viên chấm bài xong và lưu điểm vào sổ điểm của lớp
      const scores = [
        { studentName: 'Nguyễn Văn An', score: 9.0 },
        { studentName: 'Trần Thị Mai', score: 8.0 }
      ];

      const saveResult = saveScoresForClass(cls.id, 'exam-15p-test', scores);
      expect(saveResult.updatedCount).toBe(2);
      expect(saveResult.averageScore).toBe(8.5);

      // 4. Kiểm tra sổ điểm lớp đã cập nhật chính xác điểm từng em
      const afterSave = getStoredClasses().find(c => c.id === cls.id);
      const student1 = afterSave?.students.find(s => s.name === 'Nguyễn Văn An');
      const student2 = afterSave?.students.find(s => s.name === 'Trần Thị Mai');

      expect(student1?.scores?.['exam-15p-test']).toBe(9.0);
      expect(student1?.avgScore).toBe(9.0);
      expect(student2?.scores?.['exam-15p-test']).toBe(8.0);
      expect(student2?.avgScore).toBe(8.0);

      // Trạng thái bài kiểm tra được đánh dấu là 'graded'
      expect(afterSave?.linkedExams[0].status).toBe('graded');
      expect(afterSave?.linkedExams[0].averageScore).toBe(8.5);
    });

    it('Không buộc giáo viên phải liên kết lớp nếu chỉ muốn tạo đề hoặc luyện đề', () => {
      // Giáo viên có thể truy cập Luyện đề / Tải đề độc lập
      const practiceList = getPracticeExams();
      expect(practiceList.length).toBeGreaterThan(0);

      // Không có ngoại lệ xảy ra khi không có lớp nào được chọn
      expect(() => getPracticeExams()).not.toThrow();
    });
  });

  // =========================================================================
  // 4. KIỂM THỬ XỬ LÝ LỚP HỌC KHI CHƯA ĐĂNG NHẬP (OFFLINE FALLBACK AN TOÀN)
  // =========================================================================
  describe('Xử lý Lớp học với Fallback an toàn (Offline / Chưa đăng nhập)', () => {
    it('fetchTeacherClasses trả về danh sách lớp và đánh dấu isOffline=true khi user=null', async () => {
      const classes = await fetchTeacherClasses(null);
      expect(classes.length).toBeGreaterThanOrEqual(1);
      expect(classes[0].isOffline).toBe(true);
    });

    it('createTeacherClass tạo lớp lưu tạm và trả về isOffline=true khi user=null', async () => {
      const res = await createTeacherClass({
        name: 'Lớp 10A1 Offline Test',
        grade: '10',
        subject: 'Toán học',
        schoolYear: '2025-2026',
        teacherName: 'Thầy Hưng'
      }, null);

      expect(res.success).toBe(true);
      expect(res.isOffline).toBe(true);
      expect(res.data?.name).toBe('Lớp 10A1 Offline Test');
    });

    it('updateStudentInTeacherClass cập nhật học sinh thành công ở chế độ Offline', async () => {
      const classes = await fetchTeacherClasses(null);
      const targetClass = classes[0];
      const targetStudent = targetClass.students[0];

      const res = await updateStudentInTeacherClass(
        targetClass.id,
        targetStudent.id,
        {
          name: 'Học Sinh Đã Cập Nhật',
          gender: 'Nữ',
          status: 'Đang học'
        },
        null
      );

      expect(res.success).toBe(true);
      expect(res.isOffline).toBe(true);
      expect(res.data?.name).toBe('Học Sinh Đã Cập Nhật');
    });

    it('importStudentsToTeacherClass và deleteStudentFromTeacherClass hoạt động chính xác ở chế độ Offline', async () => {
      const classes = await fetchTeacherClasses(null);
      const targetClass = classes[0];
      const initialCount = targetClass.students.length;

      // Import học sinh mới
      const importRes = await importStudentsToTeacherClass(
        targetClass.id,
        [
          { name: 'Phạm Thị Thùy Dung', gender: 'Nữ', dob: '05/05/2014' },
          { name: 'Vũ Quốc Bảo', gender: 'Nam', dob: '06/06/2014' }
        ],
        null
      );

      expect(importRes.success).toBe(true);
      expect(importRes.isOffline).toBe(true);
      expect(importRes.count).toBe(2);

      // Lấy lớp sau khi import
      const classesAfterImport = await fetchTeacherClasses(null);
      const classAfterImport = classesAfterImport.find(c => c.id === targetClass.id);
      expect(classAfterImport?.students.length).toBe(initialCount + 2);

      // Xóa học sinh vừa thêm
      const addedStudent = classAfterImport?.students.find(s => s.name === 'Phạm Thị Thùy Dung');
      expect(addedStudent).toBeDefined();

      const deleteRes = await deleteStudentFromTeacherClass(targetClass.id, addedStudent!.id, null);
      expect(deleteRes.success).toBe(true);
      expect(deleteRes.isOffline).toBe(true);

      // Lấy lớp sau khi xóa
      const classesAfterDelete = await fetchTeacherClasses(null);
      const classAfterDelete = classesAfterDelete.find(c => c.id === targetClass.id);
      expect(classAfterDelete?.students.length).toBe(initialCount + 1);
    });
  });
});
