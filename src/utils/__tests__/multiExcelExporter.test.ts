import { describe, it, expect } from 'vitest';
import ExcelJS from 'exceljs';
import { generateMultiExcelWorkbook } from '../multiExcelExporter';
import type { ExcelRawRecord, AggregatedStats } from '../../types';

describe('multiExcelExporter: Kiểm thử xuất file Excel đa Sheet', () => {
  it('tạo đúng 4 Sheet theo yêu cầu Bước 05 với đầy đủ dữ liệu và định dạng', async () => {
    const mockRecords: ExcelRawRecord[] = [
      {
        id: 'r1',
        fileId: 'f1',
        fileName: 'BangDiem_6A.xlsx',
        sheetName: 'Sheet1',
        excelRowIndex: 2,
        className: '6A',
        subjectName: 'Toán',
        scoreType: 'Điểm KT',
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
        fileName: 'BangDiem_6A.xlsx',
        sheetName: 'Sheet1',
        excelRowIndex: 3,
        className: '6A',
        subjectName: 'Toán',
        scoreType: 'Điểm KT',
        studentName: 'Trần Thị Bình',
        scoreRaw: '12',
        scoreNumeric: null,
        scoreColumnName: 'Điểm',
        status: 'invalid_score',
        statusMessage: 'Điểm không được vượt quá 10'
      }
    ];

    const mockStats: AggregatedStats = {
      totalFiles: 1,
      totalRecords: 2,
      validCount: 1,
      errorCount: 1,
      duplicateCount: 0,
      averageScore: 9.0,
      maxScore: 9.0,
      minScore: 9.0,
      distribution: { under5: 0, from5To7: 0, from7To9: 0, from9To10: 1 },
      distributionPercentages: { under5: 0, from5To7: 0, from7To9: 0, from9To10: 100 },
      classBreakdown: [
        {
          className: '6A',
          validCount: 1,
          averageScore: 9.0,
          maxScore: 9.0,
          minScore: 9.0,
          distribution: { under5: 0, from5To7: 0, from7To9: 0, from9To10: 1 }
        }
      ],
      subjectBreakdown: [
        {
          subjectName: 'Toán',
          validCount: 1,
          averageScore: 9.0,
          maxScore: 9.0,
          minScore: 9.0,
          distribution: { under5: 0, from5To7: 0, from7To9: 0, from9To10: 1 }
        }
      ]
    };

    const workbook = generateMultiExcelWorkbook(mockRecords, mockStats);
    const buffer = await workbook.xlsx.writeBuffer();
    expect(buffer.byteLength).toBeGreaterThan(1000);

    // Đọc lại Buffer bằng ExcelJS để kiểm tra tính toàn vẹn của 4 Sheet
    const readWb = new ExcelJS.Workbook();
    await readWb.xlsx.load(buffer);

    const sheetNames = readWb.worksheets.map((w) => w.name);
    // 4 Sheet theo yêu cầu đặc tả Bước 05
    expect(sheetNames).toContain('TongQuanThongKe');
    expect(sheetNames).toContain('DuLieuHopLe');
    expect(sheetNames).toContain('DuLieuCanKiemTra');
    expect(sheetNames).toContain('ThongKeTheoLopMon');

    // 1. Kiểm tra sheet 1: TongQuanThongKe
    const wsOverview = readWb.getWorksheet('TongQuanThongKe')!;
    expect(wsOverview.getCell('A1').value).toBe('BÁO CÁO TỔNG HỢP & PHÂN TÍCH ĐIỂM');
    // Kiểm tra điểm trung bình 9.0
    expect(wsOverview.getCell('B10').value).toBe(9.0);

    // 2. Kiểm tra sheet 2: DuLieuHopLe (Chỉ chứa bản ghi hợp lệ)
    const wsHopLe = readWb.getWorksheet('DuLieuHopLe')!;
    expect(wsHopLe.rowCount).toBe(2); // Dòng 1 header + Dòng 2 bản ghi hợp lệ
    const row2 = wsHopLe.getRow(2);
    expect(row2.getCell(2).value).toBe('Nguyễn Văn An');
    expect(row2.getCell(3).value).toBe(9.0);
    expect(typeof row2.getCell(3).value).toBe('number'); // Phải là kiểu số trong Excel
    expect(row2.getCell(4).value).toBe('6A');
    expect(row2.getCell(5).value).toBe('Toán');

    // 3. Kiểm tra sheet 3: DuLieuCanKiemTra (Chứa bản ghi lỗi, không tính vào thống kê)
    const wsCanKT = readWb.getWorksheet('DuLieuCanKiemTra')!;
    expect(wsCanKT.rowCount).toBe(2); // Dòng 1 header + Dòng 2 bản ghi lỗi
    const errRow = wsCanKT.getRow(2);
    expect(errRow.getCell(2).value).toBe('Trần Thị Bình');
    expect(errRow.getCell(3).value).toBe('12');
    expect(errRow.getCell(4).value).toBe('Điểm không được vượt quá 10');
    expect(errRow.getCell(10).value).toBe('Không tính vào thống kê');

    // 4. Kiểm tra sheet 4: ThongKeTheoLopMon
    const wsBreakdown = readWb.getWorksheet('ThongKeTheoLopMon')!;
    expect(wsBreakdown.rowCount).toBeGreaterThanOrEqual(3);
    const classRow = wsBreakdown.getRow(2);
    expect(classRow.getCell(1).value).toBe('Theo Lớp');
    expect(classRow.getCell(2).value).toBe('6A');
    expect(classRow.getCell(4).value).toBe(9.0);
  });
});
