import { describe, it, expect } from 'vitest';
import ExcelJS from 'exceljs';
import type { ExcelRawRecord } from '../../types';
import {
  calculateClassStats,
  calculateGradeBlockStats,
  computeSchoolWideStats
} from '../schoolStatsCalculator';
import {
  classifyBenchmarkScore,
  classifyOfficialEvaluation,
  detectGradeBlock,
  getStudentUniqueKey
} from '../gradeClassifier';
import { generateRuleBasedCommentary } from '../aiCommentaryGenerator';
import { generateSchoolWideReportWorkbook } from '../multiExcelExporter';

describe('Hệ thống thống kê & phân tích kết quả học tập toàn trường EduFlow', () => {
  // Tình huống 1: Một lớp có 40 học sinh với phân bố điểm rõ ràng
  it('Tình huống 1: Một lớp có 40 học sinh - tính chính xác số lượng, tỷ lệ % và điểm TB', () => {
    const mockRecords: ExcelRawRecord[] = [];
    // 5 Xuất sắc (9.0 - 10.0) -> 12.5%
    for (let i = 1; i <= 5; i++) {
      mockRecords.push({
        id: `r-xs-${i}`,
        fileId: 'f1',
        fileName: 'Lop9A.xlsx',
        sheetName: 'Sheet1',
        excelRowIndex: i + 1,
        studentId: `HS0${i}`,
        className: '9A',
        gradeBlock: 'Khối 9',
        subjectName: 'Toán',
        scoreType: 'Điểm TB',
        studentName: `Học sinh Xuất sắc ${i}`,
        scoreRaw: '9.5',
        scoreNumeric: 9.5,
        scoreColumnName: 'Điểm TB',
        status: 'valid',
        statusMessage: 'Hợp lệ'
      });
    }
    // 10 Giỏi (8.0 - <9.0) -> 25%
    for (let i = 6; i <= 15; i++) {
      mockRecords.push({
        id: `r-g-${i}`,
        fileId: 'f1',
        fileName: 'Lop9A.xlsx',
        sheetName: 'Sheet1',
        excelRowIndex: i + 1,
        studentId: `HS0${i}`,
        className: '9A',
        gradeBlock: 'Khối 9',
        subjectName: 'Toán',
        scoreType: 'Điểm TB',
        studentName: `Học sinh Giỏi ${i}`,
        scoreRaw: '8.5',
        scoreNumeric: 8.5,
        scoreColumnName: 'Điểm TB',
        status: 'valid',
        statusMessage: 'Hợp lệ'
      });
    }
    // 15 Khá (6.5 - <8.0) -> 37.5%
    for (let i = 16; i <= 30; i++) {
      mockRecords.push({
        id: `r-k-${i}`,
        fileId: 'f1',
        fileName: 'Lop9A.xlsx',
        sheetName: 'Sheet1',
        excelRowIndex: i + 1,
        studentId: `HS${i}`,
        className: '9A',
        gradeBlock: 'Khối 9',
        subjectName: 'Toán',
        scoreType: 'Điểm TB',
        studentName: `Học sinh Khá ${i}`,
        scoreRaw: '7.0',
        scoreNumeric: 7.0,
        scoreColumnName: 'Điểm TB',
        status: 'valid',
        statusMessage: 'Hợp lệ'
      });
    }
    // 8 Trung bình (5.0 - <6.5) -> 20.0%
    for (let i = 31; i <= 38; i++) {
      mockRecords.push({
        id: `r-tb-${i}`,
        fileId: 'f1',
        fileName: 'Lop9A.xlsx',
        sheetName: 'Sheet1',
        excelRowIndex: i + 1,
        studentId: `HS${i}`,
        className: '9A',
        gradeBlock: 'Khối 9',
        subjectName: 'Toán',
        scoreType: 'Điểm TB',
        studentName: `Học sinh TB ${i}`,
        scoreRaw: '5.5',
        scoreNumeric: 5.5,
        scoreColumnName: 'Điểm TB',
        status: 'valid',
        statusMessage: 'Hợp lệ'
      });
    }
    // 2 Yếu (< 5.0) -> 5.0%
    for (let i = 39; i <= 40; i++) {
      mockRecords.push({
        id: `r-y-${i}`,
        fileId: 'f1',
        fileName: 'Lop9A.xlsx',
        sheetName: 'Sheet1',
        excelRowIndex: i + 1,
        studentId: `HS${i}`,
        className: '9A',
        gradeBlock: 'Khối 9',
        subjectName: 'Toán',
        scoreType: 'Điểm TB',
        studentName: `Học sinh Yếu ${i}`,
        scoreRaw: '4.0',
        scoreNumeric: 4.0,
        scoreColumnName: 'Điểm TB',
        status: 'valid',
        statusMessage: 'Hợp lệ'
      });
    }

    const classStats = calculateClassStats('9A', mockRecords);
    expect(classStats.validCount).toBe(40);
    expect(classStats.totalStudents).toBe(40);
    expect(classStats.missingDataCount).toBe(0);

    // Kiểm tra chính xác số lượng từng nhóm
    expect(classStats.benchmarkDistribution?.xuatSac.count).toBe(5);
    expect(classStats.benchmarkDistribution?.gioi.count).toBe(10);
    expect(classStats.benchmarkDistribution?.kha.count).toBe(15);
    expect(classStats.benchmarkDistribution?.trungBinh.count).toBe(8);
    expect(classStats.benchmarkDistribution?.yeu.count).toBe(2);

    // Kiểm tra chính xác tỷ lệ phần trăm
    expect(classStats.benchmarkDistribution?.xuatSac.percentage).toBe(12.5);
    expect(classStats.benchmarkDistribution?.gioi.percentage).toBe(25);
    expect(classStats.benchmarkDistribution?.kha.percentage).toBe(37.5);
    expect(classStats.benchmarkDistribution?.trungBinh.percentage).toBe(20);
    expect(classStats.benchmarkDistribution?.yeu.percentage).toBe(5);

    // Tổng số học sinh các nhóm phải bằng 40
    const sumCounts =
      (classStats.benchmarkDistribution?.xuatSac.count || 0) +
      (classStats.benchmarkDistribution?.gioi.count || 0) +
      (classStats.benchmarkDistribution?.kha.count || 0) +
      (classStats.benchmarkDistribution?.trungBinh.count || 0) +
      (classStats.benchmarkDistribution?.yeu.count || 0);
    expect(sumCounts).toBe(40);

    // Điểm TB chuẩn trọng số: (5*9.5 + 10*8.5 + 15*7.0 + 8*5.5 + 2*4.0)/40 = (47.5 + 85 + 105 + 44 + 8)/40 = 289.5/40 = 7.2375 -> 7.24
    expect(classStats.averageScore).toBe(7.24);
  });

  // Tình huống 2: Ba lớp thuộc cùng một khối
  it('Tình huống 2: Ba lớp thuộc cùng Khối 6 - tổng hợp khối chuẩn xác', () => {
    const makeRec = (cls: string, name: string, score: number): ExcelRawRecord => ({
      id: `${cls}-${name}`,
      fileId: 'f',
      fileName: 'Khoi6.xlsx',
      sheetName: 'Sheet1',
      excelRowIndex: 2,
      className: cls,
      gradeBlock: 'Khối 6',
      subjectName: 'Toán',
      scoreType: 'Cuối kỳ',
      studentName: name,
      scoreRaw: String(score),
      scoreNumeric: score,
      scoreColumnName: 'Điểm',
      status: 'valid',
      statusMessage: 'Hợp lệ'
    });

    const records: ExcelRawRecord[] = [
      makeRec('6A', 'An', 9.0),
      makeRec('6A', 'Bình', 8.0),
      makeRec('6B', 'Châu', 7.0),
      makeRec('6B', 'Dũng', 4.0), // Yếu
      makeRec('6C', 'Giang', 6.0),
      makeRec('6C', 'Huy', 3.5)   // Yếu
    ];

    const gradeStats = calculateGradeBlockStats('Khối 6', records);
    expect(gradeStats.classesCount).toBe(3);
    expect(gradeStats.totalUniqueStudents).toBe(6);
    expect(gradeStats.validStudents).toBe(6);
    // Điểm TB: (9 + 8 + 7 + 4 + 6 + 3.5) / 6 = 37.5 / 6 = 6.25
    expect(gradeStats.averageScore).toBe(6.25);
    // 2 học sinh yếu (Dũng 4.0, Huy 3.5) -> 2/6 = 33.3%
    expect(gradeStats.benchmarkDistribution.yeu.count).toBe(2);
    expect(gradeStats.benchmarkDistribution.yeu.percentage).toBe(33.3);
  });

  // Tình huống 3: Nhiều lớp thuộc nhiều khối (Khối 6, Khối 7, Khối 8, Khối 9)
  it('Tình huống 3: Tổng hợp toàn trường đa khối lớp và sắp xếp đúng thứ tự', () => {
    const records: ExcelRawRecord[] = [
      {
        id: 'r1',
        fileId: 'f1',
        fileName: 'Lop6.xlsx',
        sheetName: 'Sheet1',
        excelRowIndex: 2,
        className: '6A',
        gradeBlock: 'Khối 6',
        subjectName: 'Văn',
        scoreType: 'CK',
        studentName: 'HS 6A',
        scoreRaw: '8.0',
        scoreNumeric: 8.0,
        scoreColumnName: 'Điểm',
        status: 'valid',
        statusMessage: 'Hợp lệ'
      },
      {
        id: 'r2',
        fileId: 'f2',
        fileName: 'Lop9.xlsx',
        sheetName: 'Sheet1',
        excelRowIndex: 2,
        className: '9B',
        gradeBlock: 'Khối 9',
        subjectName: 'Văn',
        scoreType: 'CK',
        studentName: 'HS 9B',
        scoreRaw: '9.0',
        scoreNumeric: 9.0,
        scoreColumnName: 'Điểm',
        status: 'valid',
        statusMessage: 'Hợp lệ'
      },
      {
        id: 'r3',
        fileId: 'f3',
        fileName: 'Lop7.xlsx',
        sheetName: 'Sheet1',
        excelRowIndex: 2,
        className: '7C',
        gradeBlock: 'Khối 7',
        subjectName: 'Văn',
        scoreType: 'CK',
        studentName: 'HS 7C',
        scoreRaw: '7.0',
        scoreNumeric: 7.0,
        scoreColumnName: 'Điểm',
        status: 'valid',
        statusMessage: 'Hợp lệ'
      }
    ];

    const schoolStats = computeSchoolWideStats(records);
    expect(schoolStats.totalClasses).toBe(3);
    expect(schoolStats.gradeBlocks.length).toBe(3);
    // Sắp xếp thứ tự khối: Khối 6, Khối 7, Khối 9
    expect(schoolStats.gradeBlocks[0].gradeBlock).toBe('Khối 6');
    expect(schoolStats.gradeBlocks[1].gradeBlock).toBe('Khối 7');
    expect(schoolStats.gradeBlocks[2].gradeBlock).toBe('Khối 9');
  });

  // Tình huống 4: Tự động nhận diện Khối từ tên lớp linh hoạt
  it('Tình huống 4: Nhận diện khối lớp từ các định dạng tên lớp phổ biến', () => {
    expect(detectGradeBlock('6A')).toBe('Khối 6');
    expect(detectGradeBlock('Lớp 6/2')).toBe('Khối 6');
    expect(detectGradeBlock('Khối 7')).toBe('Khối 7');
    expect(detectGradeBlock('10A1')).toBe('Khối 10');
    expect(detectGradeBlock('12 Chuyên Tin')).toBe('Khối 12');
    expect(detectGradeBlock('Lớp 9B')).toBe('Khối 9');
  });

  // Tình huống 5: Hai học sinh trùng tên trong cùng lớp nhưng khác Mã HS -> Đếm đúng 2 học sinh
  it('Tình huống 5: Hai học sinh trùng họ tên nhưng có Mã HS khác nhau được phân biệt chính xác', () => {
    const rec1: ExcelRawRecord = {
      id: 'r1',
      fileId: 'f1',
      fileName: 'Lop6A.xlsx',
      sheetName: 'Sheet1',
      excelRowIndex: 2,
      studentId: 'HS001',
      className: '6A',
      gradeBlock: 'Khối 6',
      subjectName: 'Toán',
      scoreType: 'ĐTB',
      studentName: 'Nguyễn Văn An',
      scoreRaw: '8.0',
      scoreNumeric: 8.0,
      scoreColumnName: 'Điểm',
      status: 'valid',
      statusMessage: 'Hợp lệ'
    };

    const rec2: ExcelRawRecord = {
      id: 'r2',
      fileId: 'f1',
      fileName: 'Lop6A.xlsx',
      sheetName: 'Sheet1',
      excelRowIndex: 3,
      studentId: 'HS002', // Khác mã HS
      className: '6A',
      gradeBlock: 'Khối 6',
      subjectName: 'Toán',
      scoreType: 'ĐTB',
      studentName: 'Nguyễn Văn An', // Cùng họ tên
      scoreRaw: '9.0',
      scoreNumeric: 9.0,
      scoreColumnName: 'Điểm',
      status: 'valid',
      statusMessage: 'Hợp lệ'
    };

    const key1 = getStudentUniqueKey(rec1);
    const key2 = getStudentUniqueKey(rec2);
    expect(key1).not.toBe(key2);

    const stats = computeSchoolWideStats([rec1, rec2]);
    expect(stats.totalUniqueStudents).toBe(2);
    expect(stats.validStudents).toBe(2);
  });

  // Tình huống 6: Một học sinh xuất hiện ở nhiều file môn học (Toán, Văn, Anh) -> Sĩ số duy nhất tính là 1
  it('Tình huống 6: Một học sinh xuất hiện ở nhiều file môn học - sĩ số duy nhất đếm 1 lần', () => {
    const toanRec: ExcelRawRecord = {
      id: 'r-toan',
      fileId: 'f-toan',
      fileName: 'DiemToan_6A.xlsx',
      sheetName: 'Sheet1',
      excelRowIndex: 2,
      studentId: 'HS100',
      className: '6A',
      gradeBlock: 'Khối 6',
      subjectName: 'Toán',
      scoreType: 'CK',
      studentName: 'Trần Thị Mai',
      scoreRaw: '9.0',
      scoreNumeric: 9.0,
      scoreColumnName: 'Điểm',
      status: 'valid',
      statusMessage: 'Hợp lệ'
    };

    const vanRec: ExcelRawRecord = {
      id: 'r-van',
      fileId: 'f-van',
      fileName: 'DiemVan_6A.xlsx',
      sheetName: 'Sheet1',
      excelRowIndex: 2,
      studentId: 'HS100', // Cùng mã HS
      className: '6A',
      gradeBlock: 'Khối 6',
      subjectName: 'Ngữ văn',
      scoreType: 'CK',
      studentName: 'Trần Thị Mai',
      scoreRaw: '8.5',
      scoreNumeric: 8.5,
      scoreColumnName: 'Điểm',
      status: 'valid',
      statusMessage: 'Hợp lệ'
    };

    const schoolStats = computeSchoolWideStats([toanRec, vanRec]);
    // Sĩ số học sinh duy nhất đếm đúng 1 người
    expect(schoolStats.totalUniqueStudents).toBe(1);
    // Tổng số lượt đánh giá hợp lệ là 2
    expect(schoolStats.validStudents).toBe(2);
  });

  // Tình huống 7: Dữ liệu thiếu điểm hoặc lỗi định dạng không được đưa vào mẫu số tỷ lệ phân bố
  it('Tình huống 7: Học sinh thiếu điểm hoặc điểm lỗi hiển thị riêng, không làm sai lệch mẫu số %', () => {
    const records: ExcelRawRecord[] = [
      {
        id: 'r1',
        fileId: 'f1',
        fileName: 'Lop8A.xlsx',
        sheetName: 'Sheet1',
        excelRowIndex: 2,
        studentId: 'HS01',
        className: '8A',
        studentName: 'Nguyễn Văn A',
        scoreRaw: '10.0',
        scoreNumeric: 10.0,
        scoreColumnName: 'Điểm',
        status: 'valid',
        statusMessage: 'Hợp lệ',
        subjectName: 'Toán',
        scoreType: 'ĐTB'
      },
      {
        id: 'r2',
        fileId: 'f1',
        fileName: 'Lop8A.xlsx',
        sheetName: 'Sheet1',
        excelRowIndex: 3,
        studentId: 'HS02',
        className: '8A',
        studentName: 'Trần Thị B',
        scoreRaw: '', // Thiếu điểm
        scoreNumeric: null,
        scoreColumnName: 'Điểm',
        status: 'missing_score',
        statusMessage: 'Thiếu điểm số',
        subjectName: 'Toán',
        scoreType: 'ĐTB'
      },
      {
        id: 'r3',
        fileId: 'f1',
        fileName: 'Lop8A.xlsx',
        sheetName: 'Sheet1',
        excelRowIndex: 4,
        studentId: 'HS03',
        className: '8A',
        studentName: 'Lê Văn C',
        scoreRaw: '15.0', // Điểm không hợp lệ
        scoreNumeric: null,
        scoreColumnName: 'Điểm',
        status: 'invalid_score',
        statusMessage: 'Điểm vượt quá 10',
        subjectName: 'Toán',
        scoreType: 'ĐTB'
      }
    ];

    const stats = computeSchoolWideStats(records);
    expect(stats.totalUniqueStudents).toBe(3);
    expect(stats.validStudents).toBe(1);
    expect(stats.missingDataCount).toBe(2);

    // Mẫu số tỷ lệ chỉ tính trên số học sinh hợp lệ (1 HS)
    expect(stats.benchmarkDistribution.xuatSac.count).toBe(1);
    expect(stats.benchmarkDistribution.xuatSac.percentage).toBe(100.0);
  });

  // Tình huống 8: Phân nhóm điểm tham khảo vs Đánh giá học tập chính thức
  it('Tình huống 8: Phân biệt rõ phân nhóm điểm tham khảo và đánh giá chính thức', () => {
    // Điểm 9.5 trong Mode A là 'xuat_sac'
    expect(classifyBenchmarkScore(9.5)).toBe('xuat_sac');
    // Điểm 8.5 là 'gioi'
    expect(classifyBenchmarkScore(8.5)).toBe('gioi');
    // Điểm 7.0 là 'kha'
    expect(classifyBenchmarkScore(7.0)).toBe('kha');
    // Điểm 5.5 là 'trung_binh'
    expect(classifyBenchmarkScore(5.5)).toBe('trung_binh');
    // Điểm 4.0 là 'yeu'
    expect(classifyBenchmarkScore(4.0)).toBe('yeu');

    // Chế độ B: Chuẩn hóa theo Thông tư 22
    expect(classifyOfficialEvaluation('Tốt')).toBe('tot');
    expect(classifyOfficialEvaluation('T')).toBe('tot');
    expect(classifyOfficialEvaluation('Khá')).toBe('kha');
    expect(classifyOfficialEvaluation('Đạt')).toBe('dat');
    expect(classifyOfficialEvaluation('Chưa đạt')).toBe('chua_dat');
    expect(classifyOfficialEvaluation('')).toBe('chua_du_du_lieu');
  });

  // Tình huống 9: Cảnh báo khi một số lớp chưa nộp đủ dữ liệu
  it('Tình huống 9: Cảnh báo rõ ràng khi số lớp tải lên chưa đủ so với dự kiến', () => {
    const recs: ExcelRawRecord[] = [
      {
        id: 'r1',
        fileId: 'f1',
        fileName: 'Lop6A.xlsx',
        sheetName: 'Sheet1',
        excelRowIndex: 2,
        className: '6A',
        studentName: 'HS1',
        scoreRaw: '8.0',
        scoreNumeric: 8.0,
        scoreColumnName: 'Điểm',
        status: 'valid',
        statusMessage: 'Hợp lệ',
        subjectName: 'Toán',
        scoreType: 'CK'
      }
    ];

    const stats = computeSchoolWideStats(recs, { expectedClassesCount: 12 });
    expect(stats.missingClassesWarning).toBeDefined();
    expect(stats.missingClassesWarning).toContain('1/12 lớp');
  });

  // Tình huống 10: AI / Rule-based commentary sinh nhận xét khách quan, đúng số liệu, không bịa đặt
  it('Tình huống 10: Sinh nhận xét chuyên môn đúng 6 phần, số liệu khớp hoàn toàn với dashboard', () => {
    const recs: ExcelRawRecord[] = [
      {
        id: 'r1',
        fileId: 'f1',
        fileName: '6A.xlsx',
        sheetName: 'S1',
        excelRowIndex: 2,
        className: '6A',
        studentName: 'HS 1',
        scoreRaw: '9.0',
        scoreNumeric: 9.0,
        scoreColumnName: 'Điểm',
        status: 'valid',
        statusMessage: 'Hợp lệ',
        subjectName: 'Toán',
        scoreType: 'CK'
      },
      {
        id: 'r2',
        fileId: 'f2',
        fileName: '6B.xlsx',
        sheetName: 'S1',
        excelRowIndex: 2,
        className: '6B',
        studentName: 'HS 2',
        scoreRaw: '4.0',
        scoreNumeric: 4.0,
        scoreColumnName: 'Điểm',
        status: 'valid',
        statusMessage: 'Hợp lệ',
        subjectName: 'Toán',
        scoreType: 'CK'
      }
    ];

    const schoolStats = computeSchoolWideStats(recs);
    const commentary = generateRuleBasedCommentary(schoolStats, 'school');

    expect(commentary.isAiGenerated).toBe(false);
    expect(commentary.overview).toContain('2 lớp');
    expect(commentary.overview).toContain('2 học sinh');
    expect(commentary.overview).toContain('6.50'); // ĐTB: (9 + 4)/2 = 6.5
    expect(commentary.distribution).toContain('Xuất sắc');
    expect(commentary.distribution).toContain('Yếu');
    expect(commentary.fullMarkdown).toContain('BÁO CÁO NHẬN XÉT & PHÂN TÍCH KẾT QUẢ HỌC TẬP');
    expect(commentary.fullMarkdown).toContain('1. Tổng quan');
    expect(commentary.fullMarkdown).toContain('6. Đề xuất');
  });

  // Tình huống 11: Xuất Excel 7 Sheet đầy đủ theo yêu cầu Ban Giám Hiệu
  it('Tình huống 11: Tạo file Excel báo cáo 7 Sheet chuẩn xác và đầy đủ cấu trúc', async () => {
    const recs: ExcelRawRecord[] = [
      {
        id: 'r1',
        fileId: 'f1',
        fileName: 'Lop6A.xlsx',
        sheetName: 'Sheet1',
        excelRowIndex: 2,
        studentId: 'HS001',
        className: '6A',
        gradeBlock: 'Khối 6',
        subjectName: 'Toán',
        scoreType: 'ĐTB',
        studentName: 'Nguyễn Văn An',
        scoreRaw: '9.0',
        scoreNumeric: 9.0,
        scoreColumnName: 'Điểm',
        status: 'valid',
        statusMessage: 'Hợp lệ'
      },
      {
        id: 'r2',
        fileId: 'f1',
        fileName: 'Lop6A.xlsx',
        sheetName: 'Sheet1',
        excelRowIndex: 3,
        studentId: 'HS002',
        className: '6A',
        gradeBlock: 'Khối 6',
        subjectName: 'Toán',
        scoreType: 'ĐTB',
        studentName: 'Lê Văn Lỗi',
        scoreRaw: 'abc',
        scoreNumeric: null,
        scoreColumnName: 'Điểm',
        status: 'invalid_score',
        statusMessage: 'Điểm không hợp lệ'
      }
    ];

    const schoolStats = computeSchoolWideStats(recs);
    const wb = generateSchoolWideReportWorkbook(recs, schoolStats, 'Nhận xét kiểm thử BGH');

    const buffer = await wb.xlsx.writeBuffer();
    expect(buffer.byteLength).toBeGreaterThan(1000);

    // Đọc lại để kiểm tra đúng 7 sheet
    const readWb = new ExcelJS.Workbook();
    await readWb.xlsx.load(buffer);

    const sheetNames = readWb.worksheets.map((w) => w.name);
    expect(sheetNames).toHaveLength(7);
    expect(sheetNames).toEqual([
      'TongQuan',
      'TheoKhoi',
      'TheoLop',
      'PhanBoKetQua',
      'DuLieuChiTiet',
      'NhanXet',
      'KiemTraDuLieu'
    ]);

    // Kiểm tra nội dung Sheet 1 (TongQuan)
    const ws1 = readWb.getWorksheet('TongQuan')!;
    expect(ws1.getCell('A1').value).toContain('BÁO CÁO KẾT QUẢ HỌC TẬP TOÀN TRƯỜNG');

    // Kiểm tra nội dung Sheet 5 (DuLieuChiTiet)
    const ws5 = readWb.getWorksheet('DuLieuChiTiet')!;
    expect(ws5.rowCount).toBe(2); // Header + 1 dòng hợp lệ
    expect(ws5.getRow(2).getCell(3).value).toBe('Nguyễn Văn An');
    expect(ws5.getRow(2).getCell(4).value).toBe(9.0);

    // Kiểm tra nội dung Sheet 6 (NhanXet)
    const ws6 = readWb.getWorksheet('NhanXet')!;
    expect(ws6.getCell('A4').value).toBe('Nhận xét kiểm thử BGH');

    // Kiểm tra nội dung Sheet 7 (KiemTraDuLieu)
    const ws7 = readWb.getWorksheet('KiemTraDuLieu')!;
    expect(ws7.rowCount).toBe(2); // Header + 1 dòng lỗi
    expect(ws7.getRow(2).getCell(3).value).toBe('Lê Văn Lỗi');
    expect(ws7.getRow(2).getCell(5).value).toBe('Điểm không hợp lệ');
  });
});
