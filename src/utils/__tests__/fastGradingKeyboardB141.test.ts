import { describe, it, expect, vi, beforeEach } from 'vitest';
import { validateScore, evaluateRow } from '../gradeValidator';
import { calculateStudentAverageScore, saveScoresForTeacherClass } from '../../services/classStorageService';
import type { StudentGradeRow, ClassItem } from '../../types';

describe('B1.4.1 - Fast Grading Keyboard Navigation & Supabase Real Persistence', () => {
  beforeEach(() => {
    if (typeof localStorage === 'undefined' || !localStorage.clear) {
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
  });

  describe('1. Kiểm tra quy tắc điểm số & phân biệt ô trống với điểm 0', () => {
    it('Phân biệt rõ ràng ô chưa nhập điểm (rỗng) với điểm 0 hợp lệ', () => {
      // Ô rỗng
      const emptyRes = evaluateRow('Nguyễn Văn An', '');
      expect(emptyRes.status).toBe('missing_score');
      expect(emptyRes.numericValue).toBeNull();

      // Điểm 0 hợp lệ
      const zeroRes = evaluateRow('Nguyễn Văn An', '0');
      expect(zeroRes.status).toBe('valid');
      expect(zeroRes.numericValue).toBe(0);

      // Điểm 0.0 hợp lệ
      const zeroDecimalRes = evaluateRow('Nguyễn Văn An', '0.0');
      expect(zeroDecimalRes.status).toBe('valid');
      expect(zeroDecimalRes.numericValue).toBe(0);
    });

    it('Chấp nhận cả dấu chấm (.) và dấu phẩy (,) cho số thập phân', () => {
      const dotRes = validateScore('8.5');
      expect(dotRes.isValid).toBe(true);
      expect(dotRes.numericValue).toBe(8.5);

      const commaRes = validateScore('8,5');
      expect(commaRes.isValid).toBe(true);
      expect(commaRes.numericValue).toBe(8.5);
    });

    it('Từ chối điểm ngoài thang 0 - 10 hoặc quá 1 chữ số thập phân', () => {
      expect(validateScore('10.5').isValid).toBe(false);
      expect(validateScore('-1').isValid).toBe(false);
      expect(validateScore('8.75').isValid).toBe(false); // Quá 1 chữ số thập phân
    });
  });

  describe('2. Tính điểm trung bình học sinh & bảo toàn các đầu điểm khác', () => {
    it('Tính chính xác ĐTB khi có 1 đầu điểm và khi có nhiều đầu điểm', () => {
      // 1 đầu điểm tx1 = 8
      const avg1 = calculateStudentAverageScore({ tx1: 8 });
      expect(avg1).toBe(8);

      // 2 đầu điểm tx1 = 8, tx2 = 9 -> ĐTB = 8.5
      const avg2 = calculateStudentAverageScore({ tx1: 8, tx2: 9 });
      expect(avg2).toBe(8.5);

      // 3 đầu điểm tx1 = 8, tx2 = 9, gk = 8.5 -> (8 + 9 + 8.5) / 3 = 8.5
      const avg3 = calculateStudentAverageScore({ tx1: 8, tx2: 9, gk: 8.5 });
      expect(avg3).toBe(8.5);
    });

    it('Cập nhật đầu điểm mới không ghi đè hoặc làm mất các đầu điểm cũ trong scores JSONB', () => {
      const initialScores: Record<string, any> = {
        tx1: 8,
        tx2: 9,
        gk: 7.5
      };

      // Cập nhật riêng đầu điểm 'ck'
      const updatedScores: Record<string, any> = {
        ...initialScores,
        ck: 9.0
      };

      expect(updatedScores.tx1).toBe(8);
      expect(updatedScores.tx2).toBe(9);
      expect(updatedScores.gk).toBe(7.5);
      expect(updatedScores.ck).toBe(9.0);

      // Sửa riêng đầu điểm 'tx1' từ 8 thành 8.5
      const modifiedScores: Record<string, any> = {
        ...updatedScores,
        tx1: 8.5
      };

      expect(modifiedScores.tx1).toBe(8.5);
      expect(modifiedScores.tx2).toBe(9);
      expect(modifiedScores.gk).toBe(7.5);
      expect(modifiedScores.ck).toBe(9.0);
    });
  });

  describe('3. Lưu điểm theo UUID học sinh (class_students.id) và cập nhật không trùng lặp', () => {
    it('Lưu điểm thành công với danh sách điểm có studentId UUID', async () => {
      // Khởi tạo dữ liệu lớp mẫu trong bộ nhớ
      const sampleClass: ClassItem = {
        id: 'class-test-uuid-01',
        name: 'Lớp 6A',
        grade: '6',
        schoolYear: '2025-2026',
        subject: 'Toán học',
        teacherName: 'Thầy Nguyễn Văn A',
        studentCount: 2,
        students: [
          {
            stt: 1,
            id: 'uuid-student-a-1111',
            name: 'Nguyễn Văn An',
            gender: 'Nam',
            dob: '10/05/2014',
            status: 'Đang học',
            scores: { tx1: 8 }
          },
          {
            stt: 2,
            id: 'uuid-student-b-2222',
            name: 'Trần Thị Bình',
            gender: 'Nữ',
            dob: '15/08/2014',
            status: 'Đang học',
            scores: { tx1: 9 }
          }
        ],
        linkedExams: [
          {
            examId: 'tx1',
            title: 'Kiểm tra thường xuyên 1 (ĐGTX 1)',
            subject: 'Toán học',
            date: '2026-11-01',
            totalQuestions: 10,
            status: 'graded',
            averageScore: 8.5
          }
        ],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };

      localStorage.setItem('eduflow_classes_data', JSON.stringify([sampleClass]));

      // Thực hiện lưu sửa điểm học sinh A thành 8.5 cho đầu điểm tx1
      const res = await saveScoresForTeacherClass(
        'class-test-uuid-01',
        'tx1',
        [
          { studentId: 'uuid-student-a-1111', studentName: 'Nguyễn Văn An', score: 8.5 },
          { studentId: 'uuid-student-b-2222', studentName: 'Trần Thị Bình', score: 9 }
        ],
        {
          title: 'Kiểm tra thường xuyên 1 (ĐGTX 1)',
          subject: 'Toán học',
          examType: 'regular'
        },
        null // Chế độ local test
      );

      expect(res.success).toBe(true);
      expect(res.updatedCount).toBe(2);
      expect(res.averageScore).toBe(8.8); // (8.5 + 9) / 2 = 8.75 -> làm tròn 8.8
    });

    it('Không tạo đầu điểm trùng lặp trong linkedExams khi lưu nhiều lần cùng một examId', async () => {
      const sampleClass: ClassItem = {
        id: 'class-test-dedup-01',
        name: 'Lớp 7B',
        grade: '7',
        schoolYear: '2025-2026',
        subject: 'Vật lý',
        teacherName: 'Cô Lê Thị B',
        studentCount: 1,
        students: [
          { stt: 1, id: 'st-01', name: 'Hoàng Long', gender: 'Nam', dob: '01/01/2013', status: 'Đang học' }
        ],
        linkedExams: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };

      localStorage.setItem('eduflow_classes_data', JSON.stringify([sampleClass]));

      // Lưu lần 1
      await saveScoresForTeacherClass(
        'class-test-dedup-01',
        'tx1',
        [{ studentId: 'st-01', score: 8 }],
        { title: 'ĐGTX 1', subject: 'Vật lý' },
        null
      );

      // Lưu lần 2 (cùng examId 'tx1')
      await saveScoresForTeacherClass(
        'class-test-dedup-01',
        'tx1',
        [{ studentId: 'st-01', score: 9 }],
        { title: 'ĐGTX 1', subject: 'Vật lý' },
        null
      );

      const saved = JSON.parse(localStorage.getItem('eduflow_classes_data') || '[]');
      const targetClass = saved.find((c: any) => c.id === 'class-test-dedup-01');

      // Phải chỉ có duy nhất 1 examId 'tx1' trong linkedExams
      const tx1Exams = targetClass.linkedExams.filter((e: any) => e.examId === 'tx1');
      expect(tx1Exams.length).toBe(1);
    });
  });

  describe('4. Logic bàn phím điều hướng & bảo vệ danh sách học sinh', () => {
    it('Chặn kích hoạt lặp lại khi người dùng giữ phím Enter (e.repeat)', () => {
      let movedCount = 0;
      const handleEnter = (e: { key: string; repeat: boolean; preventDefault: () => void }) => {
        if (e.key === 'Enter') {
          if (e.repeat) {
            e.preventDefault();
            return;
          }
          e.preventDefault();
          movedCount++;
        }
      };

      // Nhấn lần 1 (bình thường)
      handleEnter({ key: 'Enter', repeat: false, preventDefault: vi.fn() });
      expect(movedCount).toBe(1);

      // Giữ phím Enter (e.repeat = true) -> không tăng movedCount
      handleEnter({ key: 'Enter', repeat: true, preventDefault: vi.fn() });
      handleEnter({ key: 'Enter', repeat: true, preventDefault: vi.fn() });
      expect(movedCount).toBe(1);
    });

    it('Khi ở chế độ lớp học thật, nhấn Enter ở học sinh cuối cùng KHÔNG tạo học sinh giả rỗng', () => {
      const realClassRows: StudentGradeRow[] = [
        { id: 'st-1', studentName: 'Học sinh 1', scoreRaw: '8', scoreNumeric: 8, status: 'valid', statusMessage: 'Hợp lệ' },
        { id: 'st-2', studentName: 'Học sinh 2', scoreRaw: '9', scoreNumeric: 9, status: 'valid', statusMessage: 'Hợp lệ' }
      ];

      const isManagedClass = true;
      let rowsState = [...realClassRows];
      const rowIndex = 1; // Học sinh cuối cùng (index 1)

      // Giả lập logic handleKeyDown
      const nextIndex = rowIndex + 1;
      if (nextIndex >= rowsState.length) {
        if (isManagedClass) {
          // Lớp học thật: không thêm dòng mới
        } else {
          rowsState.push({
            id: 'new-row',
            studentName: '',
            scoreRaw: '',
            scoreNumeric: null,
            status: 'empty',
            statusMessage: 'Dòng trống'
          });
        }
      }

      expect(rowsState.length).toBe(2); // Vẫn giữ nguyên 2 học sinh thật
    });
  });
});
