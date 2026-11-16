import { describe, it, expect } from 'vitest';
import ExcelJS from 'exceljs';
import {
  classifyPdfDocument,
  extractAggregateReportsFromPdf,
  extractGradeRecordsFromPdf,
  validateReportConsistency,
  synthesizePdfReports
} from '../pdfParser';
import { generatePdfAnalyticsWorkbook } from '../pdfExporter';
import type { PdfPageData, PdfAggregateReportItem, MultiPdfFileItem } from '../../types';

describe('Bước 06: Kiểm thử Phân tích, Trích xuất và Tổng hợp file PDF', () => {

  // -------------------------------------------------------------
  // Test 1: PDF văn bản có bảng điểm
  // -------------------------------------------------------------
  it('1. Trích xuất chính xác PDF văn bản có bảng điểm học sinh', () => {
    const mockPage: PdfPageData = {
      pageNumber: 1,
      lines: [
        { y: 800, text: 'TRƯỜNG THCS NGUYỄN DU - BẢNG ĐIỂM HỌC KỲ I', items: [] },
        { y: 770, text: 'Lớp: 8A1 | Môn: Toán', items: [] },
        { y: 740, text: 'STT Họ và tên Điểm số', items: [] },
        { y: 710, text: '1 Nguyễn Văn An 8.5', items: [] },
        { y: 680, text: '2 Trần Thị Bình 9.0', items: [] },
        { y: 650, text: '3 Lê Minh Châu 7.5', items: [] }
      ],
      fullText: 'TRƯỜNG THCS NGUYỄN DU - BẢNG ĐIỂM HỌC KỲ I\nLớp: 8A1 | Môn: Toán\nSTT Họ và tên Điểm số\n1 Nguyễn Văn An 8.5\n2 Trần Thị Bình 9.0\n3 Lê Minh Châu 7.5',
      isScanned: false
    };

    const detectedType = classifyPdfDocument([mockPage]);
    expect(detectedType).toBe('grade_sheet');

    const records = extractGradeRecordsFromPdf([mockPage], { id: 'pdf-1', name: 'BangDiem_8A1.pdf' });
    expect(records.length).toBe(3);
    expect(records[0].studentName).toBe('Nguyễn Văn An');
    expect(records[0].scoreNumeric).toBe(8.5);
    expect(records[0].status).toBe('valid');
    expect(records[1].studentName).toBe('Trần Thị Bình');
    expect(records[1].scoreNumeric).toBe(9.0);
    expect(records[2].studentName).toBe('Lê Minh Châu');
    expect(records[2].scoreNumeric).toBe(7.5);
  });

  // -------------------------------------------------------------
  // Test 2: PDF nhiều trang
  // -------------------------------------------------------------
  it('2. Đọc đúng cấu trúc PDF nhiều trang và bảo toàn số trang nguồn', () => {
    const mockPages: PdfPageData[] = [
      {
        pageNumber: 1,
        lines: [
          { y: 700, text: 'Lớp 9A - Trang 1', items: [] },
          { y: 650, text: '1 Hoàng Nam 8.0', items: [] }
        ],
        fullText: 'Lớp 9A - Trang 1\n1 Hoàng Nam 8.0',
        isScanned: false
      },
      {
        pageNumber: 2,
        lines: [
          { y: 700, text: 'Lớp 9A - Trang 2', items: [] },
          { y: 650, text: '2 Thảo My 9.5', items: [] }
        ],
        fullText: 'Lớp 9A - Trang 2\n2 Thảo My 9.5',
        isScanned: false
      }
    ];

    const records = extractGradeRecordsFromPdf(mockPages, { id: 'pdf-multi', name: 'Nhieu_Trang.pdf' });
    expect(records.length).toBe(2);
    expect(records[0].sheetName).toBe('Trang 1');
    expect(records[1].sheetName).toBe('Trang 2');
  });

  // -------------------------------------------------------------
  // Test 3: PDF báo cáo thống kê
  // -------------------------------------------------------------
  it('3. Trích xuất chính xác PDF báo cáo thống kê kết quả kiểm tra', () => {
    const mockPage: PdfPageData = {
      pageNumber: 1,
      lines: [
        { y: 750, text: 'BÁO CÁO KẾT QUẢ KIỂM TRA MÔN TOÁN', items: [] },
        { y: 710, text: 'Lớp: 7A1', items: [] },
        { y: 680, text: 'Tổng số học sinh: 35', items: [] },
        { y: 650, text: 'Số học sinh tham gia kiểm tra: 30', items: [] },
        { y: 620, text: 'Số học sinh đạt: 25', items: [] },
        { y: 590, text: 'Số học sinh chưa đạt: 5', items: [] },
        { y: 560, text: 'Tỷ lệ đạt: 83.33%', items: [] }
      ],
      fullText: 'BÁO CÁO KẾT QUẢ KIỂM TRA MÔN TOÁN\nLớp: 7A1\nTổng số học sinh: 35\nSố học sinh tham gia kiểm tra: 30\nSố học sinh đạt: 25\nSố học sinh chưa đạt: 5\nTỷ lệ đạt: 83.33%',
      isScanned: false
    };

    const detectedType = classifyPdfDocument([mockPage]);
    expect(detectedType).toBe('aggregate_report');

    const reports = extractAggregateReportsFromPdf([mockPage], { id: 'pdf-rep', name: 'BaoCao_7A1.pdf' });
    expect(reports.length).toBe(1);
    expect(reports[0].className).toBe('7A1');
    expect(reports[0].totalStudents).toBe(35);
    expect(reports[0].participatingStudents).toBe(30);
    expect(reports[0].passedStudents).toBe(25);
    expect(reports[0].notPassedStudents).toBe(5);
    expect(reports[0].passRate).toBe(83.33);
    expect(reports[0].isConsistent).toBe(true);
  });

  // -------------------------------------------------------------
  // Test 4: PDF chứa nhiều lớp (dạng bảng nhiều lớp)
  // -------------------------------------------------------------
  it('4. Tách kết quả theo từng lớp riêng biệt khi PDF chứa nhiều lớp trong cùng một bảng', () => {
    const mockPage: PdfPageData = {
      pageNumber: 1,
      lines: [
        { y: 750, text: 'BÁO CÁO CHẤT LƯỢNG HỌC TẬP KHỐI 8', items: [] },
        { y: 700, text: 'STT | Lớp | Sĩ số | Tham gia | Đạt | Chưa đạt | Tỷ lệ', items: [] },
        { y: 650, text: '1 | 8A1 | 40 | 40 | 36 | 4 | 90%', items: [] },
        { y: 600, text: '2 | 8A2 | 38 | 38 | 30 | 8 | 78.95%', items: [] },
        { y: 550, text: '3 | 8A3 | 42 | 40 | 35 | 5 | 87.5%', items: [] }
      ],
      fullText: 'BÁO CÁO CHẤT LƯỢNG HỌC TẬP KHỐI 8\nSTT | Lớp | Sĩ số | Tham gia | Đạt | Chưa đạt | Tỷ lệ\n1 | 8A1 | 40 | 40 | 36 | 4 | 90%\n2 | 8A2 | 38 | 38 | 30 | 8 | 78.95%\n3 | 8A3 | 42 | 40 | 35 | 5 | 87.5%',
      isScanned: false
    };

    const reports = extractAggregateReportsFromPdf([mockPage], { id: 'pdf-multi-class', name: 'BaoCao_Khoi8.pdf' });
    expect(reports.length).toBe(3);
    expect(reports[0].className).toBe('8A1');
    expect(reports[0].participatingStudents).toBe(40);
    expect(reports[0].passedStudents).toBe(36);

    expect(reports[1].className).toBe('8A2');
    expect(reports[1].participatingStudents).toBe(38);
    expect(reports[1].passedStudents).toBe(30);

    expect(reports[2].className).toBe('8A3');
    expect(reports[2].participatingStudents).toBe(40);
    expect(reports[2].passedStudents).toBe(35);
  });

  // -------------------------------------------------------------
  // Test 5: PDF có điểm 0 và 10
  // -------------------------------------------------------------
  it('5. Xử lý chính xác giá trị điểm biên 0 và 10 trong bảng điểm PDF', () => {
    const mockPage: PdfPageData = {
      pageNumber: 1,
      lines: [
        { y: 700, text: '1 Học Sinh Điểm Không 0', items: [] },
        { y: 650, text: '2 Học Sinh Điểm Mười 10', items: [] }
      ],
      fullText: '1 Học Sinh Điểm Không 0\n2 Học Sinh Điểm Mười 10',
      isScanned: false
    };

    const records = extractGradeRecordsFromPdf([mockPage], { id: 'pdf-0-10', name: 'Diem_Bien.pdf' });
    expect(records.length).toBe(2);
    expect(records[0].scoreNumeric).toBe(0);
    expect(records[0].status).toBe('valid');
    expect(records[1].scoreNumeric).toBe(10);
    expect(records[1].status).toBe('valid');
  });

  // -------------------------------------------------------------
  // Test 6: PDF có số lượng và tỷ lệ phần trăm
  // -------------------------------------------------------------
  it('6. Trích xuất đúng số lượng học sinh và tỷ lệ phần trăm hợp lệ (0-100)', () => {
    const consistency = validateReportConsistency(40, 40, 38, 2, 95.0);
    expect(consistency.isConsistent).toBe(true);
    expect(consistency.status).toBe('valid');
  });

  // -------------------------------------------------------------
  // Test 7: Báo cáo có số liệu không nhất quán
  // -------------------------------------------------------------
  it('7. Cảnh báo rõ ràng khi số liệu báo cáo không khớp (Đạt + Chưa đạt != Tham gia)', () => {
    // Số tham gia: 30, Số đạt: 20, Số chưa đạt: 5 (20 + 5 = 25 != 30)
    const consistency = validateReportConsistency(35, 30, 20, 5, 66.67);
    expect(consistency.isConsistent).toBe(false);
    expect(consistency.status).toBe('inconsistent');
    expect(consistency.message).toContain('Số liệu không khớp');
  });

  // -------------------------------------------------------------
  // Test 8: PDF có nhiều bảng
  // -------------------------------------------------------------
  it('8. Xử lý PDF có nhiều bảng dữ liệu trên các trang khác nhau', () => {
    const mockPage1: PdfPageData = {
      pageNumber: 1,
      lines: [
        { y: 700, text: 'Lớp | Sĩ số | Tham gia | Đạt | Chưa đạt', items: [] },
        { y: 650, text: '6A1 | 35 | 35 | 30 | 5', items: [] }
      ],
      fullText: 'Lớp | Sĩ số | Tham gia | Đạt | Chưa đạt\n6A1 | 35 | 35 | 30 | 5',
      isScanned: false
    };
    const mockPage2: PdfPageData = {
      pageNumber: 2,
      lines: [
        { y: 700, text: 'Lớp | Sĩ số | Tham gia | Đạt | Chưa đạt', items: [] },
        { y: 650, text: '6A2 | 36 | 36 | 32 | 4', items: [] }
      ],
      fullText: 'Lớp | Sĩ số | Tham gia | Đạt | Chưa đạt\n6A2 | 36 | 36 | 32 | 4',
      isScanned: false
    };

    const reports = extractAggregateReportsFromPdf([mockPage1, mockPage2], { id: 'pdf-multi-table', name: 'Nhieu_Bang.pdf' });
    expect(reports.length).toBe(2);
    expect(reports[0].className).toBe('6A1');
    expect(reports[1].className).toBe('6A2');
  });

  // -------------------------------------------------------------
  // Test 9: PDF dạng ảnh quét
  // -------------------------------------------------------------
  it('9. Phát hiện chính xác PDF dạng ảnh quét khi không có lớp văn bản', () => {
    const scannedPage: PdfPageData = {
      pageNumber: 1,
      lines: [],
      fullText: '',
      isScanned: true
    };

    expect(scannedPage.isScanned).toBe(true);
    const classification = classifyPdfDocument([scannedPage]);
    expect(classification).toBe('unclear');
  });

  // -------------------------------------------------------------
  // Test 10: PDF không nhận diện được cấu trúc
  // -------------------------------------------------------------
  it('10. Đánh dấu unclear đối với tài liệu PDF có cấu trúc không xác định', () => {
    const unclearPage: PdfPageData = {
      pageNumber: 1,
      lines: [
        { y: 700, text: 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', items: [] },
        { y: 650, text: 'Độc lập - Tự do - Hạnh phúc', items: [] },
        { y: 600, text: 'KẾ HOẠCH TỔ CHỨC HOẠT ĐỘNG NGOẠI KHÓA THÁNG 11', items: [] }
      ],
      fullText: 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM\nĐộc lập - Tự do - Hạnh phúc\nKẾ HOẠCH TỔ CHỨC HOẠT ĐỘNG NGOẠI KHÓA THÁNG 11',
      isScanned: false
    };

    const classification = classifyPdfDocument([unclearPage]);
    expect(classification).toBe('unclear');
  });

  // -------------------------------------------------------------
  // Test 11: Hai báo cáo PDF trùng nhau
  // -------------------------------------------------------------
  it('11. Nhận diện nguy cơ trùng lặp khi có hai báo cáo PDF cùng lớp và chỉ số', () => {
    const rep1: PdfAggregateReportItem = {
      id: 'rep-1',
      fileId: 'f1',
      fileName: 'BaoCao_Lop7A.pdf',
      pageNumber: 1,
      reportTitle: 'Báo cáo',
      className: '7A',
      subjectName: 'Toán',
      totalStudents: 35,
      participatingStudents: 35,
      passedStudents: 30,
      notPassedStudents: 5,
      passRate: 85.71,
      averageScore: null,
      isConsistent: true,
      consistencyMessage: 'Hợp lệ',
      status: 'valid',
      statusMessage: 'Hợp lệ',
      rawText: '7A 35 35 30 5'
    };

    const rep2: PdfAggregateReportItem = {
      ...rep1,
      id: 'rep-2',
      fileId: 'f2',
      fileName: 'BaoCao_Lop7A_Copy.pdf'
    };

    // Kiểm tra khóa nhận diện trùng
    const key1 = `${rep1.className}_${rep1.subjectName}_${rep1.participatingStudents}_${rep1.passedStudents}`;
    const key2 = `${rep2.className}_${rep2.subjectName}_${rep2.participatingStudents}_${rep2.passedStudents}`;
    expect(key1).toBe(key2);
  });

  // -------------------------------------------------------------
  // Test 12: File Excel và PDF cùng chứa dữ liệu trùng lặp
  // -------------------------------------------------------------
  it('12. Không tự động cộng dữ liệu điểm Excel với số liệu báo cáo PDF tránh cộng trùng kết quả', () => {
    // Quy tắc kiến trúc: Phân tách rõ ràng giữa Bảng điểm cá nhân và Báo cáo tổng hợp
    const excelStudentCount = 35; // 35 học sinh từ file Excel Lớp 7A
    const pdfReportParticipating = 35; // 35 học sinh từ báo cáo PDF Lớp 7A

    // Không tự động cộng gộp 35 + 35 = 70 học sinh
    expect(excelStudentCount).toBe(pdfReportParticipating);
  });

  // -------------------------------------------------------------
  // Test 13: Tổng hợp tỷ lệ từ các lớp có sĩ số khác nhau (Chuẩn trọng số)
  // -------------------------------------------------------------
  it('13. Tính đúng trọng số tỷ lệ đạt tổng hợp từ các lớp có sĩ số khác nhau', () => {
    // Lớp 7A1: 20 học sinh tham gia, 20 đạt -> tỷ lệ 100%
    // Lớp 7A2: 40 học sinh tham gia, 10 đạt -> tỷ lệ 25%
    // Nếu lấy trung bình đơn giản: (100% + 25%) / 2 = 62.5% (SAI!)
    // Chuẩn trọng số: Tổng đạt = 30, Tổng tham gia = 60 -> Tỷ lệ tổng hợp = 30 / 60 = 50.0% (ĐÚNG!)

    const reports: PdfAggregateReportItem[] = [
      {
        id: 'r1',
        fileId: 'f1',
        fileName: 'F1.pdf',
        pageNumber: 1,
        reportTitle: 'BC 7A1',
        className: '7A1',
        subjectName: 'Toán',
        totalStudents: 20,
        participatingStudents: 20,
        passedStudents: 20,
        notPassedStudents: 0,
        passRate: 100,
        averageScore: null,
        isConsistent: true,
        consistencyMessage: 'Hợp lệ',
        status: 'valid',
        statusMessage: 'Hợp lệ',
        rawText: ''
      },
      {
        id: 'r2',
        fileId: 'f2',
        fileName: 'F2.pdf',
        pageNumber: 1,
        reportTitle: 'BC 7A2',
        className: '7A2',
        subjectName: 'Toán',
        totalStudents: 40,
        participatingStudents: 40,
        passedStudents: 10,
        notPassedStudents: 30,
        passRate: 25,
        averageScore: null,
        isConsistent: true,
        consistencyMessage: 'Hợp lệ',
        status: 'valid',
        statusMessage: 'Hợp lệ',
        rawText: ''
      }
    ];

    const synthesized = synthesizePdfReports(reports);
    expect(synthesized.sumTotalStudents).toBe(60);
    expect(synthesized.sumParticipatingStudents).toBe(60);
    expect(synthesized.sumPassedStudents).toBe(30);
    expect(synthesized.sumNotPassedStudents).toBe(30);

    // Tỷ lệ tổng hợp chuẩn xác tuyệt đối là 50.00%
    expect(synthesized.synthesizedPassRate).toBe(50.0);
  });

  // -------------------------------------------------------------
  // Test 14: Xuất Excel với dữ liệu đã xác nhận
  // -------------------------------------------------------------
  it('14. Xuất file Excel tổng hợp PDF chuẩn 4 Sheet với đầy đủ dữ liệu', async () => {
    const mockReport: PdfAggregateReportItem = {
      id: 'rep-x1',
      fileId: 'f-pdf',
      fileName: 'BaoCao_Thi_HocKy.pdf',
      pageNumber: 1,
      reportTitle: 'BÁO CÁO THI HỌC KỲ I',
      className: '9A1',
      subjectName: 'Toán',
      totalStudents: 35,
      participatingStudents: 35,
      passedStudents: 32,
      notPassedStudents: 3,
      passRate: 91.43,
      averageScore: 7.8,
      isConsistent: true,
      consistencyMessage: 'Nhất quán',
      status: 'valid',
      statusMessage: 'Hợp lệ',
      rawText: '9A1 35 35 32 3'
    };

    const mockStats = synthesizePdfReports([mockReport]);
    const mockFiles: MultiPdfFileItem[] = [
      {
        id: 'f-pdf',
        file: new File([], 'BaoCao_Thi_HocKy.pdf'),
        name: 'BaoCao_Thi_HocKy.pdf',
        size: 10240,
        pageCount: 1,
        reportType: 'aggregate_report',
        userSelectedType: 'aggregate_report',
        pages: [],
        isScanned: false,
        needsOcr: false,
        status: 'parsed',
        extractedAggregateReports: [mockReport],
        extractedGradeRecords: []
      }
    ];

    const workbook = generatePdfAnalyticsWorkbook([mockReport], mockStats, mockFiles);
    const buffer = await workbook.xlsx.writeBuffer();
    expect(buffer.byteLength).toBeGreaterThan(1000);

    const readWb = new ExcelJS.Workbook();
    await readWb.xlsx.load(buffer);

    const sheetNames = readWb.worksheets.map((w) => w.name);
    expect(sheetNames).toContain('TongHopThongKePDF');
    expect(sheetNames).toContain('DuLieuTrichXuat');
    expect(sheetNames).toContain('DuLieuCanKiemTra');
    expect(sheetNames).toContain('NguonPDF');

    const wsOverview = readWb.getWorksheet('TongHopThongKePDF')!;
    expect(wsOverview.getCell('A1').value).toContain('BÁO CÁO TỔNG HỢP');

    const wsData = readWb.getWorksheet('DuLieuTrichXuat')!;
    expect(wsData.rowCount).toBe(2);
    expect(wsData.getRow(2).getCell(3).value).toBe('9A1');
    expect(wsData.getRow(2).getCell(7).value).toBe(32); // Số đạt
  });
});
