import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import {
  readExcelWorkbook,
  inspectWorksheetStructure,
  parseSheetRecords,
  detectDuplicates,
  computeAggregatedStats
} from '../multiExcelParser';
import type { MultiExcelFileItem, SheetAnalysisConfig } from '../../types';

describe('Kiểm thử thực tế 4 file Excel chuẩn EduFlow', () => {
  const files = [
    { name: 'EduFlow_BangDiem_6A_Toan_HK2_2025-2026.xlsx', expectedClass: '6A', expectedGrade: 'Khối 6' },
    { name: 'EduFlow_BangDiem_6B_Toan_HK2_2025-2026.xlsx', expectedClass: '6B', expectedGrade: 'Khối 6' },
    { name: 'EduFlow_BangDiem_7A_Toan_HK2_2025-2026.xlsx', expectedClass: '7A', expectedGrade: 'Khối 7' },
    { name: 'EduFlow_BangDiem_7B_Toan_HK2_2025-2026.xlsx', expectedClass: '7B', expectedGrade: 'Khối 7' },
  ];

  const fixtureDir = path.resolve(__dirname, '../../../tests/fixtures');

  it('Đọc thành công 4 file Excel và tổng hợp 160 học sinh', async () => {
    const allRecords: any[] = [];
    const fileItems: MultiExcelFileItem[] = [];

    for (const [idx, item] of files.entries()) {
      const filePath = path.join(fixtureDir, item.name);
      const buffer = fs.readFileSync(filePath);
      const file = new File([buffer], item.name, {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      });

      // 1. Đọc workbook
      const wb = await readExcelWorkbook(file);
      expect(wb).toBeDefined();
      expect(wb.worksheets.length).toBeGreaterThanOrEqual(1);

      const sheet = wb.worksheets[0];
      expect(sheet.name).toBe('Bảng điểm');

      // 2. Nhận diện cấu trúc bảng điểm
      const inspection = inspectWorksheetStructure(sheet, item.name);
      expect(inspection.headerRowIndex).toBe(1);
      expect(inspection.suggestedNameCol).toBe(2); // Họ và tên
      expect(inspection.suggestedStudentIdCol).toBe(1); // Mã học sinh
      expect(inspection.suggestedClassCol).toBe(3); // Lớp
      expect(inspection.suggestedScoreCol).toBe(12); // Điểm trung bình

      const config: SheetAnalysisConfig = {
        sheetName: sheet.name,
        headerRowIndex: inspection.headerRowIndex,
        availableColumns: inspection.availableColumns,
        nameColumnIndex: inspection.suggestedNameCol,
        scoreColumnIndex: inspection.suggestedScoreCol,
        studentIdColumnIndex: inspection.suggestedStudentIdCol,
        classColumnIndex: inspection.suggestedClassCol,
        className: inspection.className || item.expectedClass,
        gradeBlock: inspection.gradeBlock || item.expectedGrade,
        subjectName: inspection.subjectName || 'Toán',
        scoreType: inspection.scoreType || 'Điểm trung bình',
        schoolYear: inspection.schoolYear || '2025-2026',
        semester: inspection.semester || 'Học kỳ II',
        isAnalyzed: true
      };

      const fileItem: MultiExcelFileItem = {
        id: `file-${idx + 1}`,
        file,
        name: item.name,
        size: file.size,
        sheetNames: [sheet.name],
        selectedSheet: sheet.name,
        sheetConfigs: { [sheet.name]: config },
        status: 'ready'
      };
      fileItems.push(fileItem);

      // 3. Trích xuất bản ghi học sinh
      const records = parseSheetRecords(sheet, config, fileItem);
      expect(records.length).toBe(40);
      expect(records.every((r) => r.status === 'valid')).toBe(true);
      expect(records.every((r) => typeof r.scoreNumeric === 'number')).toBe(true);

      allRecords.push(...records);
    }

    // 4. Kiểm tra tổng hợp 4 file
    expect(allRecords.length).toBe(160);

    const dupResult = detectDuplicates(allRecords, fileItems);
    expect(dupResult.duplicateCount).toBe(0);
    expect(dupResult.identicalFiles.length).toBe(0);

    // 5. Thống kê toàn trường
    const stats = computeAggregatedStats(dupResult.processedRecords, fileItems.length);
    expect(stats.totalRecords).toBe(160);
    expect(stats.validCount).toBe(160);
    expect(stats.errorCount).toBe(0);

    const classes = new Set(dupResult.processedRecords.map((r) => r.className));
    expect(classes.size).toBe(4);
    expect(Array.from(classes).sort()).toEqual(['6A', '6B', '7A', '7B']);

    const grades = new Set(dupResult.processedRecords.map((r) => r.gradeBlock));
    expect(grades.size).toBe(2);
    expect(Array.from(grades).sort()).toEqual(['Khối 6', 'Khối 7']);

    // 6. Kiểm tra Môn học
    const subjects = new Set(dupResult.processedRecords.map((r) => r.subjectName));
    expect(subjects.size).toBe(1);
    expect(Array.from(subjects)[0]).toBe('Toán');

    // 7. Kiểm tra xuất báo cáo Excel tổng hợp
    const { generateMultiExcelWorkbook } = await import('../multiExcelExporter');
    const exportWb = generateMultiExcelWorkbook(dupResult.processedRecords, stats);
    expect(exportWb).toBeDefined();
    expect(exportWb.worksheets.length).toBeGreaterThanOrEqual(4);
    const exportBuffer = await exportWb.xlsx.writeBuffer();
    expect(exportBuffer.byteLength).toBeGreaterThan(1000);
  });
});
