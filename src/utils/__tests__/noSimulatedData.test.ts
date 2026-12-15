// Kiểm thử: EduFlow không còn dữ liệu mô phỏng trong luồng sử dụng thực tế.
// Dữ liệu dùng trong test là dữ liệu tổng hợp (synthetic), không phải dữ liệu thật của giáo viên.
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import ExcelJS from 'exceljs';
import { createInitialGradingRows, parseScoreForSave } from '../quickGradingRows';
import { generateGradesExcelBuffer } from '../excelExporter';
import { getCurrentSchoolYear, getSemesterForDate } from '../schoolYear';
import type { StudentGradeRow } from '../../types';

const SRC = resolve(__dirname, '../..');
const read = (p: string) => readFileSync(resolve(SRC, p), 'utf8');

const row = (studentName: string, scoreRaw: string, id = `${studentName}-${scoreRaw}`): StudentGradeRow => ({
  id,
  studentName,
  scoreRaw,
  scoreNumeric: null,
  status: 'empty',
  statusMessage: '',
});

describe('Nhập điểm nhanh – mở lần đầu', () => {
  it('chỉ có 1 dòng trống, không có học sinh/điểm mẫu', () => {
    const rows = createInitialGradingRows();
    expect(rows).toHaveLength(1);
    expect(rows[0].studentName).toBe('');
    expect(rows[0].scoreRaw).toBe('');
    expect(rows[0].scoreNumeric).toBeNull();
    // Tổng số học sinh (dòng có tên) = 0
    expect(rows.filter((r) => r.studentName.trim()).length).toBe(0);
  });

  it('App.tsx không còn mảng học sinh hardcode', () => {
    const app = read('App.tsx');
    for (const name of ['Nguyễn Văn An', 'Trần Minh Anh', 'Lê Văn Bình', 'Phạm Minh Khoa', 'Hoàng Thu Thảo']) {
      expect(app).not.toContain(name);
    }
    expect(app).toContain('useState<StudentGradeRow[]>(createInitialGradingRows)');
  });

  it('GradingView: danh sách lớp lỗi thì báo lỗi + Thử lại, không dùng lớp mẫu', () => {
    const gv = read('components/GradingView.tsx');
    expect(gv).not.toContain('getStoredClasses');
    expect(gv).toContain('Không tải được danh sách lớp.');
    expect(gv).toContain('Thử lại');
    expect(gv).toContain('disabled={isExporting || !canExport}');
    expect(gv).not.toContain("'Toán học'");
  });
});

describe('Điểm 0 và ô trống', () => {
  it('ô trống không phải điểm 0; 0 là điểm hợp lệ', () => {
    expect(parseScoreForSave('')).toBeNull();
    expect(parseScoreForSave('   ')).toBeNull();
    expect(parseScoreForSave('0')).toBe(0);
    expect(parseScoreForSave('8,5')).toBe(8.5);
    expect(parseScoreForSave('7.25')).toBe(7.25);
    expect(parseScoreForSave('10')).toBe(10);
  });

  it('điểm không hợp lệ không bị đổi thành 0', () => {
    expect(parseScoreForSave('abc')).toBeNull();
    expect(parseScoreForSave('11')).toBeNull();
    expect(parseScoreForSave('-1')).toBeNull();
    expect(parseScoreForSave('Đạt')).toBeNull();
  });
});

describe('Xuất Excel đúng dữ liệu giáo viên nhập', () => {
  it('bỏ dòng trống hoàn toàn, giữ ô điểm trống là trống, giữ nguyên chuỗi điểm', async () => {
    const rows = [
      row('Học sinh A', '0'),
      row('', ''),
      row('Học sinh B', ''),
      row('Học sinh C', '8,5'),
      row('', '', 'blank-2'),
    ];
    const { buffer } = await generateGradesExcelBuffer(rows, { className: '', subjectName: '' });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    const ws = wb.worksheets[0];
    const values: Array<[unknown, unknown]> = [];
    ws.eachRow((r) => values.push([r.getCell(1).value, r.getCell(2).value]));
    expect(values[0]).toEqual(['Họ và tên học sinh', 'Điểm']);
    const data = values.slice(1).map(([n, s]) => [n, s === null || s === undefined ? '' : s]);
    expect(data).toEqual([
      ['Học sinh A', '0'],
      ['Học sinh B', ''],
      ['Học sinh C', '8,5'],
    ]);
  });

  it('bảng chỉ có dòng trống thì không xuất', async () => {
    await expect(generateGradesExcelBuffer(createInitialGradingRows())).rejects.toThrow();
  });
});

describe('Không còn dữ liệu mẫu trong mã Production', () => {
  it('đã xóa lớp mẫu, đề mẫu, câu hỏi mẫu, đăng nhập demo', () => {
    expect(read('services/classStorageService.ts')).not.toContain('DEFAULT_SAMPLE_CLASSES');
    expect(read('services/classStorageService.ts')).not.toContain("'01/01/2014'");
    expect(read('services/examPracticeService.ts')).not.toContain('DEFAULT_CURATED_EXAMS');
    expect(read('services/questionBankService.ts')).not.toContain('DEFAULT_VERIFIED_QUESTIONS');
    expect(read('context/AuthContext.tsx')).not.toContain('signInAsDemo');
    expect(read('context/AuthContext.tsx')).not.toContain('demo-teacher-001');
    expect(read('types/paymentOrder.ts')).not.toContain('isMock: true');
    expect(read('components/ExamGradingView.tsx')).not.toContain("'12+'");
  });

  it('đã xóa các màn hình scaffold dữ liệu cứng không dùng', () => {
    for (const f of [
      'components/scaffolds/ClassesStudentsView.tsx',
      'components/scaffolds/LessonPlansView.tsx',
      'components/scaffolds/PaperGradingView.tsx',
      'components/HomeView.tsx',
    ]) {
      expect(existsSync(resolve(SRC, f))).toBe(false);
    }
  });

  it('Bảng giá không dùng giá viết cứng khi chưa đọc được giá từ Database', () => {
    const pricing = read('components/PricingView.tsx');
    expect(pricing).not.toContain('live.priceMonthlyVnd ?? base.priceMonthlyVnd');
    expect(pricing).toContain('withoutPaidPrice');
  });

  it('Cài đặt: kiểm tra kết quả lưu, không còn tên trường/huy hiệu giả', () => {
    const settings = read('components/scaffolds/SettingsView.tsx');
    expect(settings).toContain('if (!res.success)');
    expect(settings).not.toContain('Chuẩn Quốc Gia');
    expect(settings).not.toContain('Đã kích hoạt');
    expect(settings).not.toContain('roundingStep');
  });
});

describe('Năm học / học kỳ không viết cứng', () => {
  it('tính theo ngày', () => {
    expect(getCurrentSchoolYear(new Date(2026, 11, 15))).toBe('2026-2027');
    expect(getCurrentSchoolYear(new Date(2027, 4, 10))).toBe('2026-2027');
    expect(getCurrentSchoolYear(new Date(2027, 7, 1))).toBe('2027-2028');
    expect(getSemesterForDate(new Date(2026, 11, 15))).toBe('Học kỳ I');
    expect(getSemesterForDate(new Date(2027, 2, 1))).toBe('Học kỳ II');
  });
});
