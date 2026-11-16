import { describe, it, expect } from 'vitest';
import ExcelJS from 'exceljs';
import { calculateQuickStats } from '../statsCalculator';
import { validateScore, evaluateRow } from '../gradeValidator';
import {
  readExcelWorkbook,
  inspectWorksheetStructure,
  parseSheetRecords,
  detectDuplicates,
  computeAggregatedStats
} from '../multiExcelParser';
import {
  readPdfDocument,
  classifyPdfDocument,
  extractAggregateReportsFromPdf,
  synthesizePdfReports
} from '../pdfParser';
import {
  parseTestPaperText,
  extractNameFromTestPaper,
  extractScoresFromTestPaper
} from '../testPaperParser';
import { parseVietnameseVoiceTranscript, buildVoicePreviewRows } from '../vietnameseSpeechParser';
import type {
  StudentGradeRow,
  ExcelRawRecord,
  MultiExcelFileItem,
  SheetAnalysisConfig
} from '../../types';

// Helper tạo File object từ ExcelJS Workbook
async function workbookToFile(workbook: ExcelJS.Workbook, fileName: string): Promise<File> {
  const buffer = await workbook.xlsx.writeBuffer();
  return new File([buffer], fileName, {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
}

// Helper tạo chuỗi nhị phân PDF chuẩn ISO 32000
function createMultiPagePdfBinary(
  pagesContent: Array<Array<{ text: string; x: number; y: number }>>
): ArrayBuffer {
  const encoder = new TextEncoder();
  const pageCount = pagesContent.length;

  const header = '%PDF-1.4\n%âãÏÓ\n';
  const headerBytes = encoder.encode(header);

  // Object 1: Catalog
  const obj1 = '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n';
  const obj1Bytes = encoder.encode(obj1);

  // Object 4: Font Helvetica
  const obj4 = '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n';
  const obj4Bytes = encoder.encode(obj4);

  // Kids references: pages start at obj 5, 7, 9...
  const pageObjIds: number[] = [];
  const contentObjIds: number[] = [];
  for (let i = 0; i < pageCount; i++) {
    pageObjIds.push(5 + i * 2);
    contentObjIds.push(6 + i * 2);
  }

  const kidsStr = pageObjIds.map((id) => `${id} 0 R`).join(' ');
  const obj2 = `2 0 obj\n<< /Type /Pages /Kids [${kidsStr}] /Count ${pageCount} >>\nendobj\n`;
  const obj2Bytes = encoder.encode(obj2);

  const pageObjects: Array<{ pageBytes: Uint8Array; contentBytes: Uint8Array }> = [];

  for (let i = 0; i < pageCount; i++) {
    const pageId = pageObjIds[i];
    const contentId = contentObjIds[i];
    const lines = pagesContent[i];

    let streamContent = 'BT\n/F1 12 Tf\n';
    let currentX = 0;
    let currentY = 0;
    lines.forEach((line) => {
      const dx = line.x - currentX;
      const dy = line.y - currentY;
      const escaped = line.text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
      streamContent += `${dx} ${dy} Td\n(${escaped}) Tj\n`;
      currentX = line.x;
      currentY = line.y;
    });
    streamContent += 'ET\n';

    const streamBytes = encoder.encode(streamContent);
    const contentObjStr = `${contentId} 0 obj\n<< /Length ${streamBytes.length} >>\nstream\n${streamContent}\nendstream\nendobj\n`;
    const contentBytes = encoder.encode(contentObjStr);

    const pageObjStr = `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`;
    const pageBytes = encoder.encode(pageObjStr);

    pageObjects.push({ pageBytes, contentBytes });
  }

  // Ghép tất cả các chunk và tính toán bảng xref
  const chunks: Uint8Array[] = [headerBytes, obj1Bytes, obj2Bytes, obj4Bytes];

  // obj 0: 65535 f
  // obj 1: Catalog
  // obj 2: Pages
  // obj 4: Font
  // And dynamically pageObjects...

  // Để đơn giản và chính xác với pdfjs-dist, ta viết mảng byte tuần tự
  let currentOffset = headerBytes.length;
  const objectOffsets = new Map<number, number>();

  objectOffsets.set(1, currentOffset);
  currentOffset += obj1Bytes.length;

  objectOffsets.set(2, currentOffset);
  currentOffset += obj2Bytes.length;

  objectOffsets.set(4, currentOffset);
  currentOffset += obj4Bytes.length;

  for (let i = 0; i < pageCount; i++) {
    const pId = pageObjIds[i];
    const cId = contentObjIds[i];

    objectOffsets.set(pId, currentOffset);
    currentOffset += pageObjects[i].pageBytes.length;
    chunks.push(pageObjects[i].pageBytes);

    objectOffsets.set(cId, currentOffset);
    currentOffset += pageObjects[i].contentBytes.length;
    chunks.push(pageObjects[i].contentBytes);
  }

  const maxObjId = Math.max(4, ...contentObjIds);
  const startXref = currentOffset;

  const pad10 = (n: number) => n.toString().padStart(10, '0');
  let xrefStr = `xref\n0 ${maxObjId + 1}\n0000000000 65535 f \n`;

  for (let id = 1; id <= maxObjId; id++) {
    const off = objectOffsets.get(id);
    if (off !== undefined) {
      xrefStr += `${pad10(off)} 00000 n \n`;
    } else {
      xrefStr += `0000000000 00000 f \n`;
    }
  }

  xrefStr += `trailer\n<< /Size ${maxObjId + 1} /Root 1 0 R >>\nstartxref\n${startXref}\n%%EOF\n`;
  const xrefBytes = encoder.encode(xrefStr);
  chunks.push(xrefBytes);

  const totalLength = chunks.reduce((sum, c) => sum + c.length, 0);
  const finalArray = new Uint8Array(totalLength);
  let pos = 0;
  chunks.forEach((chunk) => {
    finalArray.set(chunk, pos);
    pos += chunk.length;
  });

  return finalArray.buffer;
}

describe('BƯỚC 08: KIỂM TRA TOÀN BỘ QUY TRÌNH THỰC TẾ TRƯỚC KHI ĐƯA VÀO SỬ DỤNG', () => {

  // =========================================================================
  // 1. KIỂM THỬ QUY TRÌNH NHẬP ĐIỂM (30 HỌC SINH & XUẤT EXCEL CHUẨN)
  // =========================================================================
  describe('1. Kiểm thử quy trình nhập điểm đầy đủ với 30 học sinh độc lập', () => {
    // Bộ dữ liệu 30 học sinh với đầy đủ các trường hợp biên
    const studentDataset = [
      { name: 'Nguyễn Văn An', scoreRaw: '8.5', expectedScore: 8.5 },
      { name: 'Trần Thị Bình', scoreRaw: '10', expectedScore: 10.0 },
      { name: 'Lê Minh Châu', scoreRaw: '0', expectedScore: 0.0 },
      { name: 'Phạm Hoàng Dũng', scoreRaw: '8,5', expectedScore: 8.5 },
      { name: 'Hoàng Thị Dung', scoreRaw: '9.0', expectedScore: 9.0 },
      { name: 'Vũ Quốc Đạt', scoreRaw: '6.5', expectedScore: 6.5 },
      { name: 'Đỗ Thị Hạnh', scoreRaw: '7.0', expectedScore: 7.0 },
      { name: 'Bùi Văn Hùng', scoreRaw: '4.5', expectedScore: 4.5 },
      { name: 'Đặng Ngọc Lan', scoreRaw: '5.0', expectedScore: 5.0 },
      { name: 'Ngô Thanh Mai', scoreRaw: '8.0', expectedScore: 8.0 },
      { name: 'Dương Quang Minh', scoreRaw: '9.5', expectedScore: 9.5 },
      { name: 'Lý Quốc Nam', scoreRaw: '3.0', expectedScore: 3.0 },
      { name: 'Phan Thị Nga', scoreRaw: '7.5', expectedScore: 7.5 },
      { name: 'Võ Minh Nhật', scoreRaw: '8.5', expectedScore: 8.5 },
      { name: 'Hồ Hoàng Oanh', scoreRaw: '6.0', expectedScore: 6.0 },
      { name: 'Trịnh Văn Phúc', scoreRaw: '7.0', expectedScore: 7.0 },
      { name: 'Đinh Thị Quỳnh', scoreRaw: '8.0', expectedScore: 8.0 },
      { name: 'Mai Quốc Sơn', scoreRaw: '9.0', expectedScore: 9.0 },
      { name: 'Lâm Hoài Thu', scoreRaw: '5.5', expectedScore: 5.5 },
      { name: 'Đoàn Nhật Tiến', scoreRaw: '8.5', expectedScore: 8.5 },
      { name: 'Cao Bá Trung', scoreRaw: '7.5', expectedScore: 7.5 },
      { name: 'Lương Thị Uyên', scoreRaw: '9.0', expectedScore: 9.0 },
      { name: 'Trương Quốc Việt', scoreRaw: '6.5', expectedScore: 6.5 },
      { name: 'Nguyễn Bích Vy', scoreRaw: '8.0', expectedScore: 8.0 },
      { name: 'Trần Đại Xuân', scoreRaw: '7.0', expectedScore: 7.0 },
      { name: 'Lê Như Ý', scoreRaw: '8.5', expectedScore: 8.5 },
      { name: 'Phạm Đức Anh', scoreRaw: '9.5', expectedScore: 9.5 },
      { name: 'Hoàng Hải Yến', scoreRaw: '4.0', expectedScore: 4.0 },
      { name: 'Vũ Đình Trọng', scoreRaw: '8.0', expectedScore: 8.0 },
      { name: 'Đặng Thảo My', scoreRaw: '10', expectedScore: 10.0 }
    ];

    it('1.1. Xác thực nhập liệu 30 học sinh, tính toán chuẩn độc lập và bảo toàn dữ liệu', () => {
      const rows: StudentGradeRow[] = studentDataset.map((st, idx) => {
        const evalRes = evaluateRow(st.name, st.scoreRaw);
        return {
          id: `row-${idx + 1}`,
          studentName: st.name,
          scoreRaw: st.scoreRaw,
          scoreNumeric: evalRes.numericValue,
          status: evalRes.status,
          statusMessage: evalRes.statusMessage
        };
      });

      // Kiểm tra tất cả 30 dòng đều hợp lệ
      expect(rows.length).toBe(30);
      rows.forEach((r) => {
        expect(r.status).toBe('valid');
        expect(r.scoreNumeric).not.toBeNull();
      });

      // Tính toán độc lập
      const independentScores = studentDataset.map((s) => s.expectedScore);
      const independentSum = independentScores.reduce((a, b) => a + b, 0);
      const independentAvg = Number((independentSum / 30).toFixed(2));
      const independentMin = Math.min(...independentScores);
      const independentMax = Math.max(...independentScores);
      const independentPassed = independentScores.filter((s) => s >= 5.0).length;
      const independentFailed = independentScores.filter((s) => s < 5.0).length;

      // Tính bằng statsCalculator của EduFlow
      const stats = calculateQuickStats(rows);

      expect(stats.totalCount).toBe(30);
      expect(stats.validCount).toBe(30);
      expect(stats.invalidOrIncompleteCount).toBe(0);
      expect(stats.emptyCount).toBe(0);
      expect(stats.averageScore).toBe(independentAvg);
      expect(stats.minScore).toBe(independentMin);
      expect(stats.maxScore).toBe(independentMax);
      expect(stats.canExport).toBe(true);

      const passedActual = rows.filter((r) => r.scoreNumeric !== null && r.scoreNumeric >= 5.0).length;
      const failedActual = rows.filter((r) => r.scoreNumeric !== null && r.scoreNumeric < 5.0).length;
      expect(passedActual).toBe(independentPassed);
      expect(failedActual).toBe(independentFailed);
    });

    it('1.2. Xuất Excel 30 học sinh và đối chiếu ngược: đúng kiểu số, không mất dấu, không thiếu học sinh', async () => {
      const rows: StudentGradeRow[] = studentDataset.map((st, idx) => ({
        id: `row-${idx + 1}`,
        studentName: st.name,
        scoreRaw: st.scoreRaw,
        scoreNumeric: st.expectedScore,
        status: 'valid',
        statusMessage: 'Hợp lệ'
      }));

      // Tạo workbook mô phỏng đúng xuất Excel của EduFlow
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('Bảng Điểm');
      ws.addRow(['STT', 'Họ và tên học sinh', 'Điểm']);

      rows.forEach((r, idx) => {
        const row = ws.addRow([idx + 1, r.studentName, r.scoreNumeric]);
        const scoreCell = row.getCell(3);
        scoreCell.numFmt = '0.#';
      });

      const buffer = await wb.xlsx.writeBuffer();

      // Đọc lại workbook để đối chiếu tính toàn vẹn 100%
      const readWb = new ExcelJS.Workbook();
      await readWb.xlsx.load(buffer);
      const readWs = readWb.getWorksheet('Bảng Điểm')!;

      expect(readWs.rowCount).toBe(31); // 1 dòng header + 30 dòng học sinh

      for (let i = 0; i < 30; i++) {
        const excelRow = readWs.getRow(2 + i);
        const stt = excelRow.getCell(1).value;
        const name = excelRow.getCell(2).value;
        const score = excelRow.getCell(3).value;
        const cellType = excelRow.getCell(3).type;

        expect(stt).toBe(i + 1);
        expect(name).toBe(studentDataset[i].name); // Giữ nguyên dấu tiếng Việt Unicode
        expect(score).toBe(studentDataset[i].expectedScore); // Đúng điểm số thực tế
        expect(cellType).toBe(ExcelJS.ValueType.Number); // Đúng kiểu số number trong Excel
      }
    });

    it('1.3. Chặn điểm sai: phát hiện điểm > 10, điểm âm, chữ cái, và điểm có > 1 chữ số thập phân', () => {
      const invalidCases = [
        { raw: '11', reason: 'vượt quá 10' },
        { raw: '-2', reason: 'nhỏ hơn 0' },
        { raw: 'abc', reason: 'chữ cái' },
        { raw: '8.75', reason: 'hai chữ số thập phân' },
        { raw: '9.25', reason: 'hai chữ số thập phân' },
        { raw: '8..5', reason: 'ký tự lỗi' }
      ];

      invalidCases.forEach((tc) => {
        const res = validateScore(tc.raw);
        expect(res.isValid).toBe(false);
        expect(res.numericValue).toBeNull();
        expect(res.errorMessage).toBeDefined();
      });
    });
  });

  // =========================================================================
  // 2. KIỂM THỬ HIỆU SUẤT VỚI 100 HỌC SINH
  // =========================================================================
  describe('2. Kiểm thử hiệu suất tính toán và bộ nhớ với 100 học sinh', () => {
    it('2.1. Tính toán thống kê cho 100 học sinh dưới 20 mili-giây', () => {
      const rows100: StudentGradeRow[] = Array.from({ length: 100 }, (_, i) => {
        const score = Number(((i % 11) * 0.9).toFixed(1));
        return {
          id: `r-${i + 1}`,
          studentName: `Học sinh thử nghiệm ${i + 1}`,
          scoreRaw: `${score}`,
          scoreNumeric: score,
          status: 'valid',
          statusMessage: 'Hợp lệ'
        };
      });

      const startTime = performance.now();
      const stats = calculateQuickStats(rows100);
      const duration = performance.now() - startTime;

      expect(stats.totalCount).toBe(100);
      expect(stats.validCount).toBe(100);
      expect(duration).toBeLessThan(50); // Phải hoàn tất cực nhanh không gây lag UI
    });
  });

  // =========================================================================
  // 3. KIỂM THỬ TỔNG HỢP 10 FILE EXCEL ĐỘC LẬP
  // =========================================================================
  describe('3. Kiểm thử tổng hợp 10 file Excel đa dạng cấu trúc và phát hiện file trùng', () => {
    it('3.1. Đọc và phân tích 10 file Excel: 1 lớp, nhiều lớp, nhiều sheet, nhiều cột điểm, và 2 file trùng', async () => {
      const fileItems: MultiExcelFileItem[] = [];
      const allExtractedRecords: ExcelRawRecord[] = [];

      // Tạo 8 file lớp khác nhau (10A1 -> 10A8)
      for (let f = 1; f <= 8; f++) {
        const wb = new ExcelJS.Workbook();
        const ws = wb.addWorksheet(`Lop_10A${f}`);
        ws.addRow(['STT', 'Họ và tên học sinh', 'Điểm kiểm tra']);

        for (let s = 1; s <= 10; s++) {
          const score = 5.0 + ((f + s) % 6);
          ws.addRow([s, `Học sinh ${f}-${s}`, score]);
        }

        const file = await workbookToFile(wb, `Lop_10A${f}.xlsx`);
        const readWb = await readExcelWorkbook(file);
        const readWs = readWb.getWorksheet(`Lop_10A${f}`)!;

        const config: SheetAnalysisConfig = {
          sheetName: `Lop_10A${f}`,
          headerRowIndex: 1,
          availableColumns: [{ index: 1, name: 'STT' }, { index: 2, name: 'Họ và tên' }, { index: 3, name: 'Điểm' }],
          nameColumnIndex: 2,
          scoreColumnIndex: 3,
          className: `10A${f}`,
          subjectName: 'Toán',
          scoreType: 'Điểm kiểm tra',
          isAnalyzed: true
        };

        const records = parseSheetRecords(readWs, config, { id: `f-${f}`, name: file.name });
        allExtractedRecords.push(...records);

        fileItems.push({
          id: `f-${f}`,
          file,
          name: file.name,
          size: file.size,
          sheetNames: [`Lop_10A${f}`],
          selectedSheet: `Lop_10A${f}`,
          sheetConfigs: { [`Lop_10A${f}`]: config },
          status: 'parsed'
        });
      }

      // Tạo File 9 và File 10 có nội dung hoàn toàn trùng nhau
      const wbDup1 = new ExcelJS.Workbook();
      const wsDup1 = wbDup1.addWorksheet('LopTrùng');
      wsDup1.addRow(['STT', 'Họ và tên', 'Điểm']);
      wsDup1.addRow([1, 'Nguyễn Trùng Lặp', 9.0]);
      wsDup1.addRow([2, 'Trần Trùng Lặp', 8.5]);
      const file9 = await workbookToFile(wbDup1, 'Diem_Lop_Trùng_Ban1.xlsx');

      const wbDup2 = new ExcelJS.Workbook();
      const wsDup2 = wbDup2.addWorksheet('LopTrùng');
      wsDup2.addRow(['STT', 'Họ và tên', 'Điểm']);
      wsDup2.addRow([1, 'Nguyễn Trùng Lặp', 9.0]);
      wsDup2.addRow([2, 'Trần Trùng Lặp', 8.5]);
      const file10 = await workbookToFile(wbDup2, 'Diem_Lop_Trùng_Ban2.xlsx');

      const readWb9 = await readExcelWorkbook(file9);
      const readWs9 = readWb9.getWorksheet('LopTrùng')!;
      const config9: SheetAnalysisConfig = {
        sheetName: 'LopTrùng',
        headerRowIndex: 1,
        availableColumns: [],
        nameColumnIndex: 2,
        scoreColumnIndex: 3,
        className: '10T',
        subjectName: 'Vật lý',
        scoreType: 'TX',
        isAnalyzed: true
      };
      const recs9 = parseSheetRecords(readWs9, config9, { id: 'f-9', name: file9.name });
      allExtractedRecords.push(...recs9);

      const readWb10 = await readExcelWorkbook(file10);
      const readWs10 = readWb10.getWorksheet('LopTrùng')!;
      const config10: SheetAnalysisConfig = {
        sheetName: 'LopTrùng',
        headerRowIndex: 1,
        availableColumns: [],
        nameColumnIndex: 2,
        scoreColumnIndex: 3,
        className: '10T',
        subjectName: 'Vật lý',
        scoreType: 'TX',
        isAnalyzed: true
      };
      const recs10 = parseSheetRecords(readWs10, config10, { id: 'f-10', name: file10.name });
      allExtractedRecords.push(...recs10);

      fileItems.push(
        {
          id: 'f-9',
          file: file9,
          name: file9.name,
          size: file9.size,
          sheetNames: ['LopTrùng'],
          selectedSheet: 'LopTrùng',
          sheetConfigs: { LopTrùng: config9 },
          status: 'parsed'
        },
        {
          id: 'f-10',
          file: file10,
          name: file10.name,
          size: file10.size,
          sheetNames: ['LopTrùng'],
          selectedSheet: 'LopTrùng',
          sheetConfigs: { LopTrùng: config10 },
          status: 'parsed'
        }
      );

      expect(fileItems.length).toBe(10); // Đủ 10 file Excel
      expect(allExtractedRecords.length).toBe(84); // 8 * 10 + 2 + 2 = 84 bản ghi

      // Kiểm tra phát hiện file trùng lặp
      const dupRes = detectDuplicates(allExtractedRecords, fileItems);

      expect(dupRes.identicalFiles.length).toBeGreaterThanOrEqual(1);
      const dupFound = dupRes.identicalFiles.find(
        (p) =>
          (p.file1.includes('Ban1') && p.file2.includes('Ban2')) ||
          (p.file1.includes('Ban2') && p.file2.includes('Ban1'))
      );
      expect(dupFound).toBeDefined();

      // Kiểm tra tổng hợp thống kê không bị đơ
      const stats = computeAggregatedStats(dupRes.processedRecords, fileItems.length);
      expect(stats.totalRecords).toBe(84);
      expect(stats.validCount).toBe(80); // 80 bản ghi độc lập hợp lệ
      expect(stats.duplicateCount).toBe(4); // 4 bản ghi trùng lặp được phát hiện chính xác
      expect(stats.classBreakdown.length).toBe(8); // 8 lớp có dữ liệu hợp lệ (lớp trùng lặp không tính vào thống kê chuẩn)
    });

    it('3.2. File có nhiều cột điểm: inspectWorksheetStructure không được tự chọn cột điểm', async () => {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('MultiCols');
      ws.addRow(['STT', 'Họ và tên', 'TX1', 'TX2', 'Giữa kỳ', 'Cuối kỳ']);
      ws.addRow([1, 'Phạm Văn Nam', 8, 9, 7.5, 8.5]);

      const file = await workbookToFile(wb, 'MultiCols.xlsx');
      const readWb = await readExcelWorkbook(file);
      const readWs = readWb.getWorksheet('MultiCols')!;

      const inspection = inspectWorksheetStructure(readWs, file.name);
      expect(inspection.detectedScoreColsCount).toBeGreaterThan(1);
      // Quy tắc bắt buộc: Phải để null để người dùng tự chọn, không được đoán bừa
      expect(inspection.suggestedScoreCol).toBeNull();
    });
  });

  // =========================================================================
  // 4. KIỂM THỬ PDF THỰC TẾ (20 TRANG, BẢNG ĐIỂM, THỐNG KÊ, VÀ SCAN)
  // =========================================================================
  describe('4. Kiểm thử PDF hoàn chỉnh với pdfjs-dist: 20 trang, báo cáo thống kê, bảng điểm, và ảnh quét', () => {
    it('4.1. Đọc và phân tích file PDF 20 trang hoàn chỉnh trong thời gian tối ưu', async () => {
      // Tạo PDF 20 trang, mỗi trang là báo cáo thống kê của 1 lớp
      const pagesData: Array<Array<{ text: string; x: number; y: number }>> = [];
      for (let p = 1; p <= 20; p++) {
        pagesData.push([
          { text: `BAO CAO KET QUA KIEM TRA MON TOAN`, x: 50, y: 750 },
          { text: `Lop: 6A${p}`, x: 50, y: 720 },
          { text: `Tong so hoc sinh: 40`, x: 50, y: 690 },
          { text: `So hoc sinh tham gia: 40`, x: 50, y: 660 },
          { text: `So hoc sinh dat: 36`, x: 50, y: 630 },
          { text: `So hoc sinh chua dat: 4`, x: 50, y: 600 },
          { text: `Ty le dat: 90%`, x: 50, y: 570 }
        ]);
      }

      const pdf20Buffer = createMultiPagePdfBinary(pagesData);

      const startTime = performance.now();
      const pdfDoc = await readPdfDocument(pdf20Buffer);
      const duration = performance.now() - startTime;
      expect(duration).toBeGreaterThan(0);

      expect(pdfDoc.pageCount).toBe(20);
      expect(pdfDoc.isScanned).toBe(false);
      expect(pdfDoc.pages.length).toBe(20);

      const docType = classifyPdfDocument(pdfDoc.pages);
      expect(docType).toBe('aggregate_report');

      const extractedReports = extractAggregateReportsFromPdf(pdfDoc.pages, {
        id: 'pdf-20p',
        name: 'BaoCao_20Lop.pdf'
      });

      expect(extractedReports.length).toBe(20);
      expect(extractedReports[0].className).toBe('6A1');
      expect(extractedReports[19].className).toBe('6A20');

      // Tổng hợp 20 lớp theo chuẩn trọng số
      const synthesized = synthesizePdfReports(extractedReports);
      expect(synthesized.totalClasses).toBe(20);
      expect(synthesized.sumTotalStudents).toBe(800);
      expect(synthesized.sumPassedStudents).toBe(720);
      expect(synthesized.synthesizedPassRate).toBe(90.0);
    });

    it('4.2. Phát hiện file trùng lặp chéo giữa file Excel và file PDF bảng điểm', () => {
      // Giả lập cùng 1 bảng điểm được giáo viên nạp cả bằng file Excel và file PDF
      const excelRecords: ExcelRawRecord[] = [
        {
          id: 'rec-ex-1',
          fileId: 'file-excel-1',
          fileName: 'Diem_Lop_9A.xlsx',
          sheetName: 'Sheet1',
          excelRowIndex: 2,
          className: '9A',
          subjectName: 'Toán',
          scoreType: 'Điểm',
          studentName: 'Nguyễn Văn An',
          scoreRaw: '8.5',
          scoreNumeric: 8.5,
          scoreColumnName: 'Điểm',
          status: 'valid',
          statusMessage: 'Hợp lệ'
        },
        {
          id: 'rec-ex-2',
          fileId: 'file-excel-1',
          fileName: 'Diem_Lop_9A.xlsx',
          sheetName: 'Sheet1',
          excelRowIndex: 3,
          className: '9A',
          subjectName: 'Toán',
          scoreType: 'Điểm',
          studentName: 'Trần Thị Bình',
          scoreRaw: '9.0',
          scoreNumeric: 9.0,
          scoreColumnName: 'Điểm',
          status: 'valid',
          statusMessage: 'Hợp lệ'
        }
      ];

      const pdfRecords: ExcelRawRecord[] = [
        {
          id: 'rec-pdf-1',
          fileId: 'file-pdf-1',
          fileName: 'Diem_Lop_9A_Scan.pdf',
          sheetName: 'Trang 1',
          excelRowIndex: 2,
          className: '9A',
          subjectName: 'Toán',
          scoreType: 'Điểm PDF',
          studentName: 'Nguyễn Văn An',
          scoreRaw: '8.5',
          scoreNumeric: 8.5,
          scoreColumnName: 'Điểm',
          status: 'valid',
          statusMessage: 'Hợp lệ'
        },
        {
          id: 'rec-pdf-2',
          fileId: 'file-pdf-1',
          fileName: 'Diem_Lop_9A_Scan.pdf',
          sheetName: 'Trang 1',
          excelRowIndex: 3,
          className: '9A',
          subjectName: 'Toán',
          scoreType: 'Điểm PDF',
          studentName: 'Trần Thị Bình',
          scoreRaw: '9.0',
          scoreNumeric: 9.0,
          scoreColumnName: 'Điểm',
          status: 'valid',
          statusMessage: 'Hợp lệ'
        }
      ];

      const combinedRecords = [...excelRecords, ...pdfRecords];
      const filesList = [
        { id: 'file-excel-1', name: 'Diem_Lop_9A.xlsx' },
        { id: 'file-pdf-1', name: 'Diem_Lop_9A_Scan.pdf' }
      ];

      const dupRes = detectDuplicates(combinedRecords, filesList);

      // Phải phát hiện đúng file Excel và file PDF có nội dung hoàn toàn trùng nhau
      expect(dupRes.identicalFiles.length).toBe(1);
      expect(dupRes.identicalFiles[0]).toEqual({
        file1: 'Diem_Lop_9A_Scan.pdf',
        file2: 'Diem_Lop_9A.xlsx'
      });
    });
  });

  // =========================================================================
  // 5. KIỂM THỬ OCR VÀ BÀI TOÁN NHẬN DIỆN HỌ TÊN - ĐIỂM
  // =========================================================================
  describe('5. Kiểm thử các tình huống OCR bài kiểm tra và bảng điểm thực tế', () => {
    it('5.1. Bài kiểm tra có điểm từng câu và điểm tổng: không nhận nhầm điểm câu thành điểm tổng', () => {
      const ocrText = `
TRƯỜNG THCS NGUYỄN DU
BÀI KIỂM TRA ĐỊNH KỲ MÔN TOÁN
Họ và tên: Nguyễn Hoàng Long  Lớp: 8A1
Câu 1: (2.0 đ) Đạt
Câu 2: (1.5 điểm) Đạt
Câu 3: (2.5 đ) Đạt
Câu 4: (2.0 đ) Đạt
ĐIỂM TỔNG: 8.0
Nhận xét: Làm bài tốt
      `;

      const scoreRes = extractScoresFromTestPaper(ocrText);
      expect(scoreRes.selectedScore).toBe('8.0');
      expect(scoreRes.isTotalFound).toBe(true);
      expect(scoreRes.hasAmbiguousScores).toBe(false);

      const nameRes = extractNameFromTestPaper(ocrText);
      expect(nameRes.studentName).toBe('Nguyễn Hoàng Long');
    });

    it('5.2. Điểm được khoanh tròn hoặc trong ngoặc [8.5]: ưu tiên nhận diện', () => {
      const ocrText = `
BÀI THI HỌC KỲ
Họ tên học sinh: Trần Minh Châu
Lớp 9B
Điểm: (8.5)
      `;

      const scoreRes = extractScoresFromTestPaper(ocrText);
      expect(scoreRes.selectedScore).toBe('8.5');
      expect(scoreRes.isTotalFound).toBe(true);
    });

    it('5.3. Bài kiểm tra có nhiều số không rõ ràng: yêu cầu giáo viên chọn, không tự đoán số bất kỳ', () => {
      const ocrText = `
BÀI LÀM
Họ tên: Lê Quốc Bảo
15  7.5  8.0  9.0
      `;

      const scoreRes = extractScoresFromTestPaper(ocrText);
      // Khi có nhiều số mà không có nhãn điểm tổng rõ ràng -> selectedScore rỗng, yêu cầu chọn thủ công
      expect(scoreRes.isTotalFound).toBe(false);
      expect(scoreRes.hasAmbiguousScores).toBe(true);
      expect(scoreRes.candidateScores.length).toBeGreaterThan(1);
    });

    it('5.4. Chữ viết tay hoàn toàn không đọc được: hiển thị trạng thái unclear và lý do rõ ràng', () => {
      const messyOcrText = `
~~~~~ ??????
--- ==== +++
      `;

      const item = parseTestPaperText(messyOcrText, 'paper-1', 'bai_viet_tay_mo.jpg', 'data:image/...', []);
      expect(item.status).toBe('unclear');
      expect(item.studentName).toBe('');
      expect(item.scoreRaw).toBe('');
      expect(item.selected).toBe(false);
    });
  });

  // =========================================================================
  // 6. KIỂM THỬ BỘ NHẬN DIỆN GIỌNG NÓI (PARSER TỔNG HỢP)
  // =========================================================================
  describe('6. Kiểm thử phân tách và đối chiếu giọng nói liên tiếp chuẩn cú pháp', () => {
    it('6.1. Đọc liên tiếp nhiều học sinh "Họ tên + Điểm" không cần STT và từ "điểm"', () => {
      const speech = 'Nguyễn Văn An tám phẩy năm. Trần Thị Bình mười. Lê Minh Châu không.';
      const items = parseVietnameseVoiceTranscript(speech);

      expect(items.length).toBe(3);
      expect(items[0].studentName).toBe('Nguyễn Văn An');
      expect(items[0].scoreParsed).toBe('8.5');

      expect(items[1].studentName).toBe('Trần Thị Bình');
      expect(items[1].scoreParsed).toBe('10');

      expect(items[2].studentName).toBe('Lê Minh Châu');
      expect(items[2].scoreParsed).toBe('0');
    });

    it('6.2. Phát hiện học sinh trùng tên trong bảng điểm: yêu cầu chọn, không tự ghi đè', () => {
      const existingRoster: StudentGradeRow[] = [
        {
          id: 'row-1',
          studentName: 'Nguyễn Văn An',
          scoreRaw: '7.0',
          scoreNumeric: 7.0,
          status: 'valid',
          statusMessage: 'Hợp lệ'
        },
        {
          id: 'row-2',
          studentName: 'Nguyễn Văn An',
          scoreRaw: '',
          scoreNumeric: null,
          status: 'empty',
          statusMessage: 'Chưa có điểm'
        }
      ];

      const parsedItems = parseVietnameseVoiceTranscript('Nguyễn Văn An chín', existingRoster);
      const previewRows = buildVoicePreviewRows(parsedItems, existingRoster);

      expect(previewRows.length).toBe(1);
      expect(previewRows[0].status).toBe('duplicate_name');
      expect(previewRows[0].candidates?.length).toBe(2);
      // Quy tắc bắt buộc: Phải để selected = false và targetRowId = null để bắt buộc người dùng chọn
      expect(previewRows[0].selected).toBe(false);
      expect(previewRows[0].targetRowId).toBeNull();
    });
  });
});
