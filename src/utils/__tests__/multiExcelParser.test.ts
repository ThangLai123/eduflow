import { describe, it, expect } from 'vitest';
import ExcelJS from 'exceljs';
import {
  readExcelWorkbook,
  inspectWorksheetStructure,
  parseSheetRecords,
  detectDuplicates,
  computeAggregatedStats,
  extractCellValue,
  isSummaryOrNoiseRow
} from '../multiExcelParser';
import type { MultiExcelFileItem, SheetAnalysisConfig } from '../../types';

// Helper tạo File object từ ExcelJS.Workbook
async function workbookToFile(workbook: ExcelJS.Workbook, fileName: string): Promise<File> {
  const buffer = await workbook.xlsx.writeBuffer();
  return new File([buffer], fileName, {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
}

describe('Bước 05: Kiểm thử Tổng hợp & Phân tích nhiều file Excel', () => {

  // -------------------------------------------------------------
  // Test 1: File bảng điểm chuẩn 30 học sinh
  // -------------------------------------------------------------
  it('1. Xử lý chính xác file bảng điểm chuẩn 30 học sinh', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('BangDiem');
    ws.addRow(['STT', 'Họ và tên', 'Điểm']);

    let independentSum = 0;
    const scores = [
      8.0, 7.5, 9.0, 6.5, 8.5, 5.0, 7.0, 8.0, 9.5, 6.0,
      7.5, 8.0, 5.5, 9.0, 7.0, 8.5, 6.0, 7.0, 8.0, 9.0,
      6.5, 7.5, 8.0, 8.5, 9.0, 7.0, 6.5, 8.0, 7.5, 8.5
    ];

    scores.forEach((s, idx) => {
      ws.addRow([idx + 1, `Học sinh ${idx + 1}`, s]);
      independentSum += s;
    });

    const file = await workbookToFile(wb, 'Lop_6A_Chuan_30HS.xlsx');
    const readWb = await readExcelWorkbook(file);
    const readWs = readWb.getWorksheet('BangDiem')!;

    const inspection = inspectWorksheetStructure(readWs, file.name);
    expect(inspection.headerRowIndex).toBe(1);
    expect(inspection.suggestedNameCol).toBe(2);
    expect(inspection.suggestedScoreCol).toBe(3);

    const config: SheetAnalysisConfig = {
      sheetName: 'BangDiem',
      headerRowIndex: inspection.headerRowIndex,
      availableColumns: inspection.availableColumns,
      nameColumnIndex: inspection.suggestedNameCol,
      scoreColumnIndex: inspection.suggestedScoreCol,
      className: '6A',
      subjectName: 'Toán',
      scoreType: 'Điểm kiểm tra',
      isAnalyzed: true
    };

    const records = parseSheetRecords(readWs, config, { id: 'file-1', name: file.name });
    expect(records.length).toBe(30);

    const stats = computeAggregatedStats(records, 1);
    expect(stats.totalRecords).toBe(30);
    expect(stats.validCount).toBe(30);
    expect(stats.errorCount).toBe(0);

    const expectedAvg = Number((independentSum / 30).toFixed(2));
    expect(stats.averageScore).toBe(expectedAvg);
    expect(stats.minScore).toBe(5.0);
    expect(stats.maxScore).toBe(9.5);
  });

  // -------------------------------------------------------------
  // Test 2: File có dấu tiếng Việt đầy đủ
  // -------------------------------------------------------------
  it('2. Giữ trọn vẹn dấu tiếng Việt trong họ tên, tiêu đề và cột điểm', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Điểm Kỳ 1');
    ws.addRow(['Số TT', 'Họ và tên học sinh', 'Điểm kiểm tra thường xuyên']);

    const vietnameseStudents = [
      { name: 'Nguyễn Hoàng Đăng Khôi', score: 8.5 },
      { name: 'Trần Vũ Ngọc Ánh', score: 9.0 },
      { name: 'Đặng Thị Diễm Quỳnh', score: 7.5 },
      { name: 'Bùi Phan Thế Bảo', score: 8.0 }
    ];

    vietnameseStudents.forEach((st, idx) => {
      ws.addRow([idx + 1, st.name, st.score]);
    });

    const file = await workbookToFile(wb, 'Tieng_Viet_Co_Dau.xlsx');
    const readWb = await readExcelWorkbook(file);
    const readWs = readWb.getWorksheet('Điểm Kỳ 1')!;

    const inspection = inspectWorksheetStructure(readWs, file.name);
    const config: SheetAnalysisConfig = {
      sheetName: 'Điểm Kỳ 1',
      headerRowIndex: inspection.headerRowIndex,
      availableColumns: inspection.availableColumns,
      nameColumnIndex: inspection.suggestedNameCol,
      scoreColumnIndex: inspection.suggestedScoreCol,
      className: 'Lớp 7C',
      subjectName: 'Ngữ văn',
      scoreType: 'TX1',
      isAnalyzed: true
    };

    const records = parseSheetRecords(readWs, config, { id: 'file-vn', name: file.name });
    expect(records.length).toBe(4);
    expect(records[0].studentName).toBe('Nguyễn Hoàng Đăng Khôi');
    expect(records[1].studentName).toBe('Trần Vũ Ngọc Ánh');
    expect(records[2].studentName).toBe('Đặng Thị Diễm Quỳnh');
    expect(records[3].studentName).toBe('Bùi Phan Thế Bảo');
  });

  // -------------------------------------------------------------
  // Test 3: File nhiều sheet
  // -------------------------------------------------------------
  it('3. Đọc đúng file nhiều sheet và cho phép xử lý từng sheet riêng biệt', async () => {
    const wb = new ExcelJS.Workbook();
    const ws1 = wb.addWorksheet('Lớp 8A');
    ws1.addRow(['STT', 'Họ và tên', 'Điểm']);
    ws1.addRow([1, 'Phạm Văn Nam', 8.0]);

    const ws2 = wb.addWorksheet('Lớp 8B');
    ws2.addRow(['STT', 'Họ và tên', 'Điểm']);
    ws2.addRow([1, 'Lê Thị Thu', 9.0]);
    ws2.addRow([2, 'Trịnh Công Sơn', 7.5]);

    const file = await workbookToFile(wb, 'Nhieu_Sheet.xlsx');
    const readWb = await readExcelWorkbook(file);
    const sheetNames = readWb.worksheets.map((w) => w.name);

    expect(sheetNames).toEqual(['Lớp 8A', 'Lớp 8B']);
    expect(readWb.getWorksheet('Lớp 8A')?.rowCount).toBe(2);
    expect(readWb.getWorksheet('Lớp 8B')?.rowCount).toBe(3);
  });

  // -------------------------------------------------------------
  // Test 4: File có nhiều cột điểm (Không tự ý gộp, không tự chọn cột)
  // -------------------------------------------------------------
  it('4. File có nhiều cột điểm: không tự chọn cột điểm khi chưa xác định, yêu cầu người dùng chọn', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('BangDiemTongHop');
    ws.addRow(['STT', 'Họ và tên', 'TX1', 'TX2', 'Giữa kỳ', 'Cuối kỳ']);
    ws.addRow([1, 'Vũ Hải Đăng', 8.0, 8.5, 7.5, 9.0]);

    const file = await workbookToFile(wb, 'Nhieu_Cot_Diem.xlsx');
    const readWb = await readExcelWorkbook(file);
    const readWs = readWb.getWorksheet('BangDiemTongHop')!;

    const inspection = inspectWorksheetStructure(readWs, file.name);
    expect(inspection.detectedScoreColsCount).toBeGreaterThan(1);
    // QUY TẮC: Khi có nhiều cột điểm, không tự chọn cột điểm
    expect(inspection.suggestedScoreCol).toBeNull();
  });

  // -------------------------------------------------------------
  // Test 5: File có tiêu đề nhiều dòng
  // -------------------------------------------------------------
  it('5. Nhận diện chính xác dòng tiêu đề thực tế trong file có tiêu đề nhiều dòng', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Sheet1');
    ws.addRow(['PHÒNG GD&ĐT HUYỆN ABC']);
    ws.addRow(['TRƯỜNG THCS NGUYỄN DU']);
    ws.addRow(['BẢNG TỔNG HỢP ĐIỂM HỌC KỲ I - LỚP 9A']);
    ws.addRow(['STT', 'Họ và tên học sinh', 'Điểm số']);
    ws.addRow([1, 'Nguyễn Mai Anh', 8.5]);
    ws.addRow([2, 'Trần Minh Hoàng', 7.0]);

    const file = await workbookToFile(wb, 'Tieu_De_Nhieu_Dong.xlsx');
    const readWb = await readExcelWorkbook(file);
    const readWs = readWb.getWorksheet('Sheet1')!;

    const inspection = inspectWorksheetStructure(readWs, file.name);
    // Phải nhận diện đúng dòng 4 là dòng tiêu đề bảng
    expect(inspection.headerRowIndex).toBe(4);
    expect(inspection.suggestedNameCol).toBe(2);
    expect(inspection.suggestedScoreCol).toBe(3);

    const config: SheetAnalysisConfig = {
      sheetName: 'Sheet1',
      headerRowIndex: 4,
      availableColumns: inspection.availableColumns,
      nameColumnIndex: 2,
      scoreColumnIndex: 3,
      className: '9A',
      subjectName: 'Toán',
      scoreType: 'Điểm',
      isAnalyzed: true
    };

    const records = parseSheetRecords(readWs, config, { id: 'file-5', name: file.name });
    expect(records.length).toBe(2);
    expect(records[0].studentName).toBe('Nguyễn Mai Anh');
    expect(records[1].studentName).toBe('Trần Minh Hoàng');
  });

  // -------------------------------------------------------------
  // Test 6: File có điểm 0 và 10
  // -------------------------------------------------------------
  it('6. Xử lý chính xác giá trị điểm biên 0 và 10', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Sheet1');
    ws.addRow(['STT', 'Họ và tên', 'Điểm']);
    ws.addRow([1, 'Học Sinh Điểm Không', 0]);
    ws.addRow([2, 'Học Sinh Điểm Mười', 10]);

    const file = await workbookToFile(wb, 'Bien_0_10.xlsx');
    const readWb = await readExcelWorkbook(file);
    const readWs = readWb.getWorksheet('Sheet1')!;

    const config: SheetAnalysisConfig = {
      sheetName: 'Sheet1',
      headerRowIndex: 1,
      availableColumns: [],
      nameColumnIndex: 2,
      scoreColumnIndex: 3,
      className: '6A',
      subjectName: 'Toán',
      scoreType: 'Điểm',
      isAnalyzed: true
    };

    const records = parseSheetRecords(readWs, config, { id: 'file-6', name: file.name });
    expect(records[0].scoreNumeric).toBe(0);
    expect(records[0].status).toBe('valid');
    expect(records[1].scoreNumeric).toBe(10);
    expect(records[1].status).toBe('valid');

    const stats = computeAggregatedStats(records, 1);
    expect(stats.minScore).toBe(0);
    expect(stats.maxScore).toBe(10);
    expect(stats.averageScore).toBe(5.0);
    expect(stats.distribution.under5).toBe(1); // 0 thuộc khoảng < 5
    expect(stats.distribution.from9To10).toBe(1); // 10 thuộc khoảng 9-10
  });

  // -------------------------------------------------------------
  // Test 7: File có điểm sai (không tự sửa, không tự làm tròn)
  // -------------------------------------------------------------
  it('7. Phát hiện điểm sai (>10, âm, chữ, >1 chữ số thập phân), không tự sửa hay làm tròn', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Sheet1');
    ws.addRow(['STT', 'Họ và tên', 'Điểm']);
    ws.addRow([1, 'Học sinh vượt 10', 12]);
    ws.addRow([2, 'Học sinh điểm âm', -2]);
    ws.addRow([3, 'Học sinh điểm chữ', 'Vắng']);
    ws.addRow([4, 'Học sinh điểm nhiều thập phân', 8.75]);
    ws.addRow([5, 'Học sinh thiếu điểm', '']);
    ws.addRow([6, '', 8.0]);

    const file = await workbookToFile(wb, 'Diem_Sai.xlsx');
    const readWb = await readExcelWorkbook(file);
    const readWs = readWb.getWorksheet('Sheet1')!;

    const config: SheetAnalysisConfig = {
      sheetName: 'Sheet1',
      headerRowIndex: 1,
      availableColumns: [],
      nameColumnIndex: 2,
      scoreColumnIndex: 3,
      className: '7B',
      subjectName: 'Toán',
      scoreType: 'Điểm',
      isAnalyzed: true
    };

    const records = parseSheetRecords(readWs, config, { id: 'file-7', name: file.name });
    expect(records.length).toBe(6);

    expect(records[0].status).toBe('invalid_score');
    expect(records[1].status).toBe('invalid_score');
    expect(records[2].status).toBe('invalid_score');
    expect(records[3].status).toBe('invalid_score'); // 8.75 không tự làm tròn
    expect(records[4].status).toBe('missing_score');
    expect(records[5].status).toBe('missing_name');

    const stats = computeAggregatedStats(records, 1);
    expect(stats.validCount).toBe(0);
    expect(stats.errorCount).toBe(6);
  });

  // -------------------------------------------------------------
  // Test 8: File có học sinh trùng tên (cùng lớp)
  // -------------------------------------------------------------
  it('8. Phát hiện học sinh trùng tên trong cùng lớp, cảnh báo nhưng không tự ý xóa', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Sheet1');
    ws.addRow(['STT', 'Họ và tên', 'Điểm']);
    ws.addRow([1, 'Nguyễn Văn An', 8.0]);
    ws.addRow([2, 'Nguyễn Văn An', 8.5]);
    ws.addRow([3, 'Trần Thị Mai', 9.0]);

    const file = await workbookToFile(wb, 'Trung_Ten.xlsx');
    const readWb = await readExcelWorkbook(file);
    const readWs = readWb.getWorksheet('Sheet1')!;

    const config: SheetAnalysisConfig = {
      sheetName: 'Sheet1',
      headerRowIndex: 1,
      availableColumns: [],
      nameColumnIndex: 2,
      scoreColumnIndex: 3,
      className: '8A1',
      subjectName: 'Toán',
      scoreType: 'Điểm',
      isAnalyzed: true
    };

    const records = parseSheetRecords(readWs, config, { id: 'file-8', name: file.name });
    const dummyFileItem: MultiExcelFileItem = {
      id: 'file-8',
      file,
      name: file.name,
      size: file.size,
      sheetNames: ['Sheet1'],
      selectedSheet: 'Sheet1',
      sheetConfigs: { Sheet1: config },
      status: 'ready'
    };

    const duplicateCheck = detectDuplicates(records, [dummyFileItem]);
    expect(duplicateCheck.duplicateCount).toBe(2);
    expect(duplicateCheck.processedRecords[0].isDuplicateWarning).toBe(true);
    expect(duplicateCheck.processedRecords[1].isDuplicateWarning).toBe(true);
    expect(duplicateCheck.processedRecords[2].isDuplicateWarning).toBeFalsy();
    // Giữ nguyên đủ 3 bản ghi, không xóa bản ghi nào
    expect(duplicateCheck.processedRecords.length).toBe(3);
  });

  // -------------------------------------------------------------
  // Test 9: Hai file có dữ liệu trùng lặp
  // -------------------------------------------------------------
  it('9. Cảnh báo nguy cơ tính trùng khi hai file có nội dung giống nhau', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Sheet1');
    ws.addRow(['STT', 'Họ và tên', 'Điểm']);
    ws.addRow([1, 'Lê Hoàng Long', 8.0]);
    ws.addRow([2, 'Vũ Bích Ngọc', 9.0]);

    const file1 = await workbookToFile(wb, 'File_A.xlsx');
    const file2 = await workbookToFile(wb, 'File_B_Duplicate.xlsx');

    const config: SheetAnalysisConfig = {
      sheetName: 'Sheet1',
      headerRowIndex: 1,
      availableColumns: [],
      nameColumnIndex: 2,
      scoreColumnIndex: 3,
      className: '9A',
      subjectName: 'Toán',
      scoreType: 'Điểm',
      isAnalyzed: true
    };

    const readWb1 = await readExcelWorkbook(file1);
    const records1 = parseSheetRecords(readWb1.getWorksheet('Sheet1')!, config, { id: 'f1', name: 'File_A.xlsx' });
    const records2 = parseSheetRecords(readWb1.getWorksheet('Sheet1')!, config, { id: 'f2', name: 'File_B_Duplicate.xlsx' });

    const files: MultiExcelFileItem[] = [
      { id: 'f1', file: file1, name: 'File_A.xlsx', size: file1.size, sheetNames: ['Sheet1'], selectedSheet: 'Sheet1', sheetConfigs: { Sheet1: config }, status: 'ready' },
      { id: 'f2', file: file2, name: 'File_B_Duplicate.xlsx', size: file2.size, sheetNames: ['Sheet1'], selectedSheet: 'Sheet1', sheetConfigs: { Sheet1: config }, status: 'ready' }
    ];

    const duplicateCheck = detectDuplicates([...records1, ...records2], files);
    expect(duplicateCheck.identicalFiles.length).toBeGreaterThan(0);
    expect(files[1].isIdenticalToOtherFile).toBe(true);
  });

  // -------------------------------------------------------------
  // Test 10: File không hợp lệ (định dạng sai, file .xls đời cũ)
  // -------------------------------------------------------------
  it('10. Báo lỗi rõ ràng với file không hợp lệ hoặc file .xls đời cũ', async () => {
    const fakeXlsFile = new File([new Uint8Array([1, 2, 3])], 'bang_diem.xls', { type: 'application/vnd.ms-excel' });
    await expect(readExcelWorkbook(fakeXlsFile)).rejects.toThrow(/File \.xls đời cũ chưa được hỗ trợ/);

    const corruptedFile = new File([new Uint8Array([0, 0, 0, 0])], 'corrupted.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    await expect(readExcelWorkbook(corruptedFile)).rejects.toThrow();
  });

  // -------------------------------------------------------------
  // Test 11: Hai lớp có số học sinh khác nhau (Kiểm tra chuẩn trọng số)
  // -------------------------------------------------------------
  it('11. Tính đúng trọng số trung bình giữa 2 lớp có sĩ số khác nhau (không lấy trung bình các trung bình)', () => {
    // Lớp 10A: 10 học sinh, tất cả điểm 9.0 (TB lớp 10A = 9.0)
    // Lớp 10B: 20 học sinh, tất cả điểm 6.0 (TB lớp 10B = 6.0)
    // Nếu lấy TB đơn giản: (9.0 + 6.0) / 2 = 7.50 (SAI!)
    // Trọng số chuẩn: (10*9.0 + 20*6.0) / 30 = (90 + 120) / 30 = 210 / 30 = 7.00 (ĐÚNG!)

    const records: any[] = [];
    for (let i = 1; i <= 10; i++) {
      records.push({
        id: `r-10a-${i}`,
        className: '10A',
        subjectName: 'Toán',
        scoreType: 'Điểm',
        studentName: `HS 10A ${i}`,
        scoreRaw: '9',
        scoreNumeric: 9.0,
        status: 'valid'
      });
    }

    for (let i = 1; i <= 20; i++) {
      records.push({
        id: `r-10b-${i}`,
        className: '10B',
        subjectName: 'Toán',
        scoreType: 'Điểm',
        studentName: `HS 10B ${i}`,
        scoreRaw: '6',
        scoreNumeric: 6.0,
        status: 'valid'
      });
    }

    const stats = computeAggregatedStats(records, 2);
    expect(stats.totalRecords).toBe(30);
    expect(stats.validCount).toBe(30);
    // Điểm trung bình đúng chuẩn toán học trọng số phải là 7.00
    expect(stats.averageScore).toBe(7.0);

    // Kiểm tra thống kê từng lớp
    const class10A = stats.classBreakdown.find((c) => c.className === '10A')!;
    expect(class10A.validCount).toBe(10);
    expect(class10A.averageScore).toBe(9.0);

    const class10B = stats.classBreakdown.find((c) => c.className === '10B')!;
    expect(class10B.validCount).toBe(20);
    expect(class10B.averageScore).toBe(6.0);
  });

  // -------------------------------------------------------------
  // Test 12: File có công thức Excel
  // -------------------------------------------------------------
  it('12. Công thức có giá trị tính sẵn -> hợp lệ; công thức chưa có giá trị -> cần kiểm tra', () => {
    // Mock cell công thức có giá trị
    const formulaCellWithValue: any = {
      type: ExcelJS.ValueType.Formula,
      value: { formula: 'AVERAGE(C2:D2)', result: 8.5 }
    };
    const resWithValue = extractCellValue(formulaCellWithValue);
    expect(resWithValue.isFormula).toBe(true);
    expect(resWithValue.hasFormulaResult).toBe(true);
    expect(resWithValue.text).toBe('8.5');

    // Mock cell công thức không có giá trị
    const formulaCellWithoutValue: any = {
      type: ExcelJS.ValueType.Formula,
      value: { formula: 'AVERAGE(C3:D3)', result: null }
    };
    const resWithoutValue = extractCellValue(formulaCellWithoutValue);
    expect(resWithoutValue.isFormula).toBe(true);
    expect(resWithoutValue.hasFormulaResult).toBe(false);
  });

  // -------------------------------------------------------------
  // Test phụ: Bỏ qua dòng tổng cộng và dòng tiêu đề trùng
  // -------------------------------------------------------------
  it('13. Bỏ qua các dòng tổng cộng, sĩ số, trung bình không nhận nhầm thành học sinh', () => {
    expect(isSummaryOrNoiseRow('Tổng cộng')).toBe(true);
    expect(isSummaryOrNoiseRow('Sĩ số: 35')).toBe(true);
    expect(isSummaryOrNoiseRow('Trung bình cộng')).toBe(true);
    expect(isSummaryOrNoiseRow('Nguyễn Văn An')).toBe(false);
  });
});
