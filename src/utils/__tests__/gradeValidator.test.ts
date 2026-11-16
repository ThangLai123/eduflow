import { describe, it, expect } from 'vitest';
import { validateScore, evaluateRow } from '../gradeValidator';
import { calculateQuickStats } from '../statsCalculator';
import type { StudentGradeRow } from '../../types';

describe('Grade Validator & Evaluator (Thử nghiệm 10 trường hợp bắt buộc)', () => {
  // Test case 1: 8,5 -> hợp lệ
  it('1. Nguyễn Văn An - 8,5 -> Hợp lệ (8.5)', () => {
    const result = evaluateRow('Nguyễn Văn An', '8,5');
    expect(result.status).toBe('valid');
    expect(result.numericValue).toBe(8.5);
  });

  // Test case 2: 10 -> hợp lệ
  it('2. Trần Minh Anh - 10 -> Hợp lệ (10.0)', () => {
    const result = evaluateRow('Trần Minh Anh', '10');
    expect(result.status).toBe('valid');
    expect(result.numericValue).toBe(10);
  });

  // Test case 3: 0 -> hợp lệ
  it('3. Lê Văn Bình - 0 -> Hợp lệ (0.0)', () => {
    const result = evaluateRow('Lê Văn Bình', '0');
    expect(result.status).toBe('valid');
    expect(result.numericValue).toBe(0);
  });

  // Test case 4: 10,5 -> không hợp lệ
  it('4. Phạm Minh - 10,5 -> Không hợp lệ (> 10)', () => {
    const result = evaluateRow('Phạm Minh', '10,5');
    expect(result.status).toBe('invalid_score');
    expect(result.numericValue).toBeNull();
  });

  // Test case 5: -1 -> không hợp lệ
  it('5. Hoàng Nam - -1 -> Không hợp lệ (< 0)', () => {
    const result = evaluateRow('Hoàng Nam', '-1');
    expect(result.status).toBe('invalid_score');
    expect(result.numericValue).toBeNull();
  });

  // Test case 6: 8,55 -> không hợp lệ (nhiều hơn 1 số thập phân, không tự làm tròn)
  it('6. Nguyễn An - 8,55 -> Không hợp lệ (nhiều hơn 1 số thập phân)', () => {
    const result = evaluateRow('Nguyễn An', '8,55');
    expect(result.status).toBe('invalid_score');
    expect(result.numericValue).toBeNull();
  });

  // Test case 7: Có tên nhưng không có điểm -> cảnh báo
  it('7. Có tên nhưng không có điểm -> Thiếu điểm', () => {
    const result = evaluateRow('Lê Hoàng Long', '');
    expect(result.status).toBe('missing_score');
    expect(result.statusMessage).toBe('Thiếu điểm');
  });

  // Test case 8: Có điểm nhưng không có tên -> cảnh báo
  it('8. Có điểm nhưng không có tên -> Thiếu họ tên', () => {
    const result = evaluateRow('', '8.5');
    expect(result.status).toBe('missing_name');
    expect(result.statusMessage).toBe('Thiếu họ tên');
  });

  // Test case 9: Dòng trống -> Bỏ qua khi xuất
  it('9. Dòng hoàn toàn trống -> Bỏ qua', () => {
    const result = evaluateRow('   ', '   ');
    expect(result.status).toBe('empty');
  });

  // Test case 10: Xóa dòng -> STT tự cập nhật & tính toán thống kê
  it('10. Tính toán thống kê chính xác và lọc dòng trống', () => {
    const rows: StudentGradeRow[] = [
      { id: '1', studentName: 'Nguyễn Văn An', scoreRaw: '8,5', scoreNumeric: 8.5, status: 'valid', statusMessage: 'Hợp lệ' },
      { id: '2', studentName: 'Trần Minh Anh', scoreRaw: '10', scoreNumeric: 10, status: 'valid', statusMessage: 'Hợp lệ' },
      { id: '3', studentName: 'Lê Văn Bình', scoreRaw: '0', scoreNumeric: 0, status: 'valid', statusMessage: 'Hợp lệ' },
      { id: '4', studentName: '   ', scoreRaw: '   ', scoreNumeric: null, status: 'empty', statusMessage: 'Dòng trống' },
    ];

    const stats = calculateQuickStats(rows);
    expect(stats.validCount).toBe(3);
    expect(stats.emptyCount).toBe(1);
    expect(stats.invalidOrIncompleteCount).toBe(0);
    // (8.5 + 10 + 0) / 3 = 18.5 / 3 = 6.1666... -> 6.17
    expect(stats.averageScore).toBe(6.17);
    expect(stats.maxScore).toBe(10);
    expect(stats.minScore).toBe(0);
    expect(stats.canExport).toBe(true);

    // Xóa dòng 2 (Trần Minh Anh 10)
    const afterDelete = rows.filter((r) => r.id !== '2');
    const newStats = calculateQuickStats(afterDelete);
    expect(newStats.validCount).toBe(2);
    // (8.5 + 0) / 2 = 4.25
    expect(newStats.averageScore).toBe(4.25);
    expect(newStats.maxScore).toBe(8.5);
    expect(newStats.minScore).toBe(0);
  });

  // Kiểm thử trực tiếp hàm chuẩn hóa điểm validateScore
  it('11. Kiểm tra trực tiếp hàm validateScore với các định dạng điểm', () => {
    expect(validateScore('8,5')).toEqual({ isValid: true, numericValue: 8.5 });
    expect(validateScore('8.5')).toEqual({ isValid: true, numericValue: 8.5 });
    expect(validateScore('0')).toEqual({ isValid: true, numericValue: 0 });
    expect(validateScore('10')).toEqual({ isValid: true, numericValue: 10 });
    expect(validateScore('-1').isValid).toBe(false);
    expect(validateScore('10.5').isValid).toBe(false);
    expect(validateScore('8.55').isValid).toBe(false);
    expect(validateScore('abc').isValid).toBe(false);
    expect(validateScore('').isValid).toBe(false);
  });

  // Kiểm thử bộ dữ liệu 30 học sinh Việt Nam thực tế
  it('12. Xử lý chính xác danh sách 30 học sinh Việt Nam (bao gồm học sinh trùng tên, điểm 0, điểm 10)', () => {
    const rawStudentList: { name: string; score: string }[] = [
      { name: 'Nguyễn Văn An', score: '8.5' },
      { name: 'Trần Thị Mai', score: '9,0' },
      { name: 'Lê Hoàng Nam', score: '7.5' },
      { name: 'Phạm Minh Khoa', score: '6.0' },
      { name: 'Hoàng Thu Thảo', score: '10' },
      { name: 'Đỗ Đức Thắng', score: '0' },
      { name: 'Vũ Hải Yến', score: '8,5' },
      { name: 'Bùi Tuấn Anh', score: '7.0' },
      { name: 'Ngô Bảo Châu', score: '9.5' },
      { name: 'Đinh Tiến Dũng', score: '8.0' },
      { name: 'Dương Thúy Nga', score: '5.5' },
      { name: 'Lý Quốc Bảo', score: '6.5' },
      { name: 'Đoàn Nhật Linh', score: '9.0' },
      { name: 'Trịnh Công Sơn', score: '8,5' },
      { name: 'Mai Phương Thúy', score: '7.5' },
      { name: 'Nguyễn Văn An', score: '9.0' }, // Trùng tên nhưng hợp lệ
      { name: 'Hà Kiều Anh', score: '8.0' },
      { name: 'Lưu Trọng Lư', score: '6.5' },
      { name: 'Võ Thị Sáu', score: '10' },
      { name: 'Phan Bội Châu', score: '9.5' },
      { name: 'Huỳnh Thúc Kháng', score: '8.5' },
      { name: 'Cao Bá Quát', score: '9.0' },
      { name: 'Hồ Xuân Hương', score: '9.5' },
      { name: 'Nguyễn Du', score: '10' },
      { name: 'Nguyễn Trãi', score: '9.5' },
      { name: 'Trần Hưng Đạo', score: '10' },
      { name: 'Lê Lợi', score: '8.0' },
      { name: 'Quang Trung', score: '9.0' },
      { name: 'Chu Văn An', score: '10' },
      { name: 'Lương Thế Vinh', score: '10' },
    ];

    expect(rawStudentList.length).toBe(30);

    const evaluated30: StudentGradeRow[] = rawStudentList.map((item, idx) => {
      const evalRes = evaluateRow(item.name, item.score);
      return {
        id: `student-${idx + 1}`,
        studentName: item.name,
        scoreRaw: item.score,
        scoreNumeric: evalRes.numericValue,
        status: evalRes.status,
        statusMessage: evalRes.statusMessage
      };
    });

    const stats30 = calculateQuickStats(evaluated30);
    expect(stats30.validCount).toBe(30);
    expect(stats30.invalidOrIncompleteCount).toBe(0);
    expect(stats30.emptyCount).toBe(0);
    expect(stats30.canExport).toBe(true);
    expect(stats30.minScore).toBe(0);
    expect(stats30.maxScore).toBe(10);
    expect(typeof stats30.averageScore).toBe('number');
  });
});
