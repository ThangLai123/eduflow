import { describe, it, expect } from 'vitest';
import {
  readPdfDocument,
  classifyPdfDocument,
  extractGradeRecordsFromPdf,
  extractAggregateReportsFromPdf,
  validateReportConsistency,
  synthesizePdfReports
} from '../pdfParser';
import type { PdfAggregateReportItem } from '../../types';

/**
 * Tạo một chuỗi nhị phân PDF 1.4 hợp lệ chuẩn cấu trúc ISO 32000
 * chứa các lệnh Text Object (BT ... ET) với tọa độ thực tế.
 * Sử dụng hoàn toàn Web Standard APIs (TextEncoder, Uint8Array) tương thích mọi môi trường.
 */
function createValidPdfBinary(textLines: Array<{ text: string; x: number; y: number }>): ArrayBuffer {
  const encoder = new TextEncoder();
  let streamContent = 'BT\n/F1 12 Tf\n';
  let currentX = 0;
  let currentY = 0;

  textLines.forEach((line) => {
    const dx = line.x - currentX;
    const dy = line.y - currentY;
    const escapedText = line.text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
    streamContent += `${dx} ${dy} Td\n(${escapedText}) Tj\n`;
    currentX = line.x;
    currentY = line.y;
  });
  streamContent += 'ET\n';

  const streamBytes = encoder.encode(streamContent);
  const streamLength = streamBytes.length;

  const header = '%PDF-1.4\n%âãÏÓ\n';
  const obj1 = '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n';
  const obj2 = '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n';
  const obj3 = '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n';
  const obj4 = '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n';
  const obj5Header = `5 0 obj\n<< /Length ${streamLength} >>\nstream\n`;
  const obj5Footer = '\nendstream\nendobj\n';

  const headerBytes = encoder.encode(header);
  const obj1Bytes = encoder.encode(obj1);
  const obj2Bytes = encoder.encode(obj2);
  const obj3Bytes = encoder.encode(obj3);
  const obj4Bytes = encoder.encode(obj4);
  const obj5HeaderBytes = encoder.encode(obj5Header);
  const obj5FooterBytes = encoder.encode(obj5Footer);

  const offset1 = headerBytes.length;
  const offset2 = offset1 + obj1Bytes.length;
  const offset3 = offset2 + obj2Bytes.length;
  const offset4 = offset3 + obj3Bytes.length;
  const offset5 = offset4 + obj4Bytes.length;

  const startXref = offset5 + obj5HeaderBytes.length + streamLength + obj5FooterBytes.length;

  const pad10 = (n: number) => n.toString().padStart(10, '0');
  const xref =
    'xref\n' +
    '0 6\n' +
    '0000000000 65535 f \n' +
    `${pad10(offset1)} 00000 n \n` +
    `${pad10(offset2)} 00000 n \n` +
    `${pad10(offset3)} 00000 n \n` +
    `${pad10(offset4)} 00000 n \n` +
    `${pad10(offset5)} 00000 n \n` +
    'trailer\n' +
    '<< /Size 6 /Root 1 0 R >>\n' +
    'startxref\n' +
    `${startXref}\n` +
    '%%EOF\n';
  const xrefBytes = encoder.encode(xref);

  const totalLength = startXref + xrefBytes.length;
  const finalArray = new Uint8Array(totalLength);

  let pos = 0;
  [headerBytes, obj1Bytes, obj2Bytes, obj3Bytes, obj4Bytes, obj5HeaderBytes, streamBytes, obj5FooterBytes, xrefBytes].forEach((chunk) => {
    finalArray.set(chunk, pos);
    pos += chunk.length;
  });

  return finalArray.buffer;
}

describe('Kiểm thử BƯỚC 07: PDF thực tế với pdfjs-dist (Phân biệt A, B, C)', () => {

  // =========================================================================
  // PHÂN LOẠI B: KIỂM THỬ THỰC SỰ VỚI FILE PDF HOÀN CHỈNH QUA PDFJS-DIST
  // =========================================================================
  it('(B1) Đọc file PDF nhị phân thật: Trích xuất bảng điểm qua pdfjs-dist', async () => {
    const pdfBuffer = createValidPdfBinary([
      { text: 'TRUONG THCS NGUYEN DU - BANG DIEM MON TOAN', x: 50, y: 750 },
      { text: 'Lop: 9A1', x: 50, y: 720 },
      { text: 'STT Ho va ten Diem', x: 50, y: 690 },
      { text: '1 Nguyen Van An 8.5', x: 50, y: 660 },
      { text: '2 Tran Thi Binh 9.0', x: 50, y: 630 },
      { text: '3 Le Minh Chau 10', x: 50, y: 600 }
    ]);

    const result = await readPdfDocument(pdfBuffer);

    expect(result.pageCount).toBe(1);
    expect(result.isScanned).toBe(false);
    expect(result.pages[0].lines.length).toBeGreaterThanOrEqual(4);

    const docType = classifyPdfDocument(result.pages);
    expect(docType).toBe('grade_sheet');

    const records = extractGradeRecordsFromPdf(result.pages, {
      id: 'pdf-real-1',
      name: 'BangDiem9A1.pdf'
    });

    expect(records.length).toBe(3);
    expect(records[0].studentName).toBe('Nguyen Van An');
    expect(records[0].scoreNumeric).toBe(8.5);
    expect(records[1].studentName).toBe('Tran Thi Binh');
    expect(records[1].scoreNumeric).toBe(9.0);
    expect(records[2].studentName).toBe('Le Minh Chau');
    expect(records[2].scoreNumeric).toBe(10);
  });

  it('(B2) Đọc file PDF nhị phân thật: Trích xuất báo cáo thống kê qua pdfjs-dist', async () => {
    const pdfBuffer = createValidPdfBinary([
      { text: 'BAO CAO KET QUA KIEM TRA HOC KY', x: 50, y: 750 },
      { text: 'Lop: 8B', x: 50, y: 720 },
      { text: 'Tong so hoc sinh: 40', x: 50, y: 690 },
      { text: 'So hoc sinh tham gia: 38', x: 50, y: 660 },
      { text: 'So hoc sinh dat: 35', x: 50, y: 630 },
      { text: 'So hoc sinh chua dat: 3', x: 50, y: 600 },
      { text: 'Ty le dat: 92.11%', x: 50, y: 570 }
    ]);

    const result = await readPdfDocument(pdfBuffer);
    expect(result.isScanned).toBe(false);

    const docType = classifyPdfDocument(result.pages);
    expect(docType).toBe('aggregate_report');

    const reports = extractAggregateReportsFromPdf(result.pages, {
      id: 'pdf-real-stat',
      name: 'BaoCao8B.pdf'
    });

    expect(reports.length).toBe(1);
    expect(reports[0].className).toBe('8B');
    expect(reports[0].totalStudents).toBe(40);
    expect(reports[0].participatingStudents).toBe(38);
    expect(reports[0].passedStudents).toBe(35);
    expect(reports[0].notPassedStudents).toBe(3);
    expect(reports[0].passRate).toBeCloseTo(92.11, 1);
    expect(reports[0].isConsistent).toBe(true);
  });

  // =========================================================================
  // PHÂN LOẠI C: KIỂM THỬ TRANG PDF ẢNH QUÉT VÀ PHÂN BIỆT OCR
  // =========================================================================
  it('(C1) Phát hiện PDF dạng ảnh quét: Khi văn bản ít hơn 15 ký tự thì đánh dấu isScanned = true', async () => {
    // Tạo PDF chỉ có 1 từ ngắn (dưới 15 ký tự) mô phỏng ảnh scan không có text layer
    const scannedPdfBuffer = createValidPdfBinary([
      { text: 'Scan', x: 50, y: 750 }
    ]);

    const result = await readPdfDocument(scannedPdfBuffer);
    expect(result.isScanned).toBe(true);
    expect(result.pages[0].isScanned).toBe(true);

    // Kiểm tra nguyên tắc: Không tự tạo kết quả giả hoặc tự đoán số liệu khi là ảnh quét
    const reports = extractAggregateReportsFromPdf(result.pages, {
      id: 'pdf-scanned',
      name: 'Scan_BaoCao.pdf'
    });
    expect(reports.length).toBe(0); // Không tự đoán ra học sinh hay lớp khi không có dữ liệu
  });

  // =========================================================================
  // PHÂN LOẠI A & TOÁN HỌC: TÍNH TOÁN TRỌNG SỐ VÀ TÍNH NHẤT QUÁN DỮ LIỆU
  // =========================================================================
  it('(Toán học 1) Kiểm tra tính toán tỷ lệ đạt theo chuẩn trọng số: Không lấy TBC đơn giản', () => {
    // Lớp 1: Sĩ số 30, tham gia 30, đạt 27 (Tỷ lệ 90%)
    // Lớp 2: Sĩ số 50, tham gia 50, đạt 40 (Tỷ lệ 80%)
    // TBC đơn giản sai lệch: (90% + 80%) / 2 = 85.00%
    // Chuẩn trọng số toán học chính xác: (27 + 40) / (30 + 50) = 67 / 80 = 83.75%
    const mockReports: PdfAggregateReportItem[] = [
      {
        id: 'rep-1',
        fileId: 'f1',
        fileName: 'F1.pdf',
        pageNumber: 1,
        reportTitle: 'Báo cáo kiểm tra',
        className: '10A1',
        subjectName: 'Toán',
        totalStudents: 30,
        participatingStudents: 30,
        passedStudents: 27,
        notPassedStudents: 3,
        passRate: 90.0,
        averageScore: null,
        status: 'valid',
        statusMessage: 'Hợp lệ',
        isConsistent: true,
        consistencyMessage: 'Hợp lệ',
        rawText: 'Lớp 10A1 - Đạt 27/30'
      },
      {
        id: 'rep-2',
        fileId: 'f2',
        fileName: 'F2.pdf',
        pageNumber: 1,
        reportTitle: 'Báo cáo kiểm tra',
        className: '10A2',
        subjectName: 'Toán',
        totalStudents: 50,
        participatingStudents: 50,
        passedStudents: 40,
        notPassedStudents: 10,
        passRate: 80.0,
        averageScore: null,
        status: 'valid',
        statusMessage: 'Hợp lệ',
        isConsistent: true,
        consistencyMessage: 'Hợp lệ',
        rawText: 'Lớp 10A2 - Đạt 40/50'
      }
    ];

    const synthesized = synthesizePdfReports(mockReports);

    expect(synthesized.totalClasses).toBe(2);
    expect(synthesized.sumTotalStudents).toBe(80);
    expect(synthesized.sumParticipatingStudents).toBe(80);
    expect(synthesized.sumPassedStudents).toBe(67);
    expect(synthesized.sumNotPassedStudents).toBe(13);

    // BẮT BUỘC ĐÚNG TRỌNG SỐ 83.75%, KHÔNG ĐƯỢC LÀ 85.00%
    expect(synthesized.synthesizedPassRate).toBe(83.75);
    expect(synthesized.synthesizedPassRate).not.toBe(85.0);
  });

  it('(Toán học 2) Phát hiện mâu thuẫn số liệu: Đạt + Chưa đạt != Tham gia', () => {
    // Số tham gia là 30, nhưng Đạt (25) + Chưa đạt (4) = 29 != 30
    const check1 = validateReportConsistency(35, 30, 25, 4, 83.33);
    expect(check1.isConsistent).toBe(false);
    expect(check1.status).toBe('inconsistent');
    expect(check1.statusMessage).toBe('Đạt + Chưa đạt ≠ Tham gia');
    expect(check1.message).toContain('Số liệu không khớp');

    // Số tham gia vượt quá tổng sĩ số (35 tham gia / 30 sĩ số)
    const checkOver = validateReportConsistency(30, 35, 30, 5, 85.71);
    expect(checkOver.isConsistent).toBe(false);
    expect(checkOver.statusMessage).toBe('Tham gia > Sĩ số');

    // Tỷ lệ phần trăm vượt ngưỡng hợp lệ (> 100%)
    const checkRate = validateReportConsistency(30, 30, 30, 0, 150.0);
    expect(checkRate.isConsistent).toBe(false);
    expect(checkRate.statusMessage).toBe('Tỷ lệ % vượt ngưỡng');
  });
});
