import ExcelJS from 'exceljs';
import type { PdfAggregateReportItem, PdfSynthesizedStats, MultiPdfFileItem } from '../types';

function sanitizeCellString(val: string): string {
  if (!val) return '';
  const trimmed = val.trim();
  if (/^[=+\-@]/.test(trimmed)) {
    return `'${trimmed}`;
  }
  return trimmed;
}

const tableBorder: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFD5E2FF' } },
  left: { style: 'thin', color: { argb: 'FFD5E2FF' } },
  bottom: { style: 'thin', color: { argb: 'FFD5E2FF' } },
  right: { style: 'thin', color: { argb: 'FFD5E2FF' } }
};

/**
 * Tạo Workbook Excel từ dữ liệu báo cáo PDF đã xác nhận
 */
export function generatePdfAnalyticsWorkbook(
  reports: PdfAggregateReportItem[],
  stats: PdfSynthesizedStats,
  files: MultiPdfFileItem[]
): ExcelJS.Workbook {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'EduFlow';
  workbook.created = new Date();

  // -------------------------------------------------------------
  // SHEET 1: Tổng hợp thống kê PDF
  // -------------------------------------------------------------
  const wsOverview = workbook.addWorksheet('TongHopThongKePDF', {
    pageSetup: { paperSize: 9, orientation: 'portrait' }
  });

  wsOverview.columns = [
    { key: 'colA', width: 34 },
    { key: 'colB', width: 22 },
    { key: 'colC', width: 18 }
  ];

  wsOverview.mergeCells('A1:C1');
  const tCell = wsOverview.getCell('A1');
  tCell.value = 'BÁO CÁO TỔNG HỢP KẾT QUẢ KIỂM TRA TỪ FILE PDF';
  tCell.font = { name: 'Arial', size: 14, bold: true, color: { argb: 'FF173B83' } };
  tCell.alignment = { horizontal: 'center', vertical: 'middle' };
  wsOverview.getRow(1).height = 28;

  wsOverview.mergeCells('A2:C2');
  const subCell = wsOverview.getCell('A2');
  subCell.value = `Ngày tạo: ${new Date().toLocaleString('vi-VN')}   |   Hệ thống EduFlow`;
  subCell.font = { name: 'Arial', size: 10, italic: true, color: { argb: 'FF64748B' } };
  subCell.alignment = { horizontal: 'center', vertical: 'middle' };
  wsOverview.getRow(2).height = 20;

  const headerRowB1 = wsOverview.getRow(4);
  headerRowB1.values = ['Chỉ tiêu tổng hợp', 'Giá trị', 'Đơn vị tính'];
  headerRowB1.height = 24;
  headerRowB1.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF1FF' } };
    cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF173B83' } };
    cell.border = tableBorder;
    cell.alignment = { vertical: 'middle' };
  });

  const overviewRows = [
    ['Tổng số báo cáo được tổng hợp', stats.totalReports, 'Báo cáo'],
    ['Tổng số lớp học', stats.totalClasses, 'Lớp'],
    ['Tổng số học sinh (Sĩ số toàn bộ)', stats.sumTotalStudents, 'Học sinh'],
    ['Tổng số học sinh tham gia kiểm tra', stats.sumParticipatingStudents, 'Học sinh'],
    ['Tổng số học sinh đạt', stats.sumPassedStudents, 'Học sinh'],
    ['Tổng số học sinh chưa đạt', stats.sumNotPassedStudents, 'Học sinh'],
    [
      'Tỷ lệ đạt tổng hợp (Chuẩn trọng số)',
      stats.synthesizedPassRate !== null ? `${stats.synthesizedPassRate}%` : 'Chưa có',
      '%'
    ],
    ['Số báo cáo có cảnh báo không nhất quán', stats.inconsistentReportsCount, 'Báo cáo']
  ];

  overviewRows.forEach((item, idx) => {
    const row = wsOverview.getRow(5 + idx);
    row.values = item;
    row.height = 20;
    row.eachCell((cell, colNum) => {
      cell.border = tableBorder;
      cell.font = { name: 'Arial', size: 10 };
      if (colNum === 2) {
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
        cell.font = { name: 'Arial', size: 10, bold: true };
      } else if (colNum === 3) {
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      }
    });
  });

  // -------------------------------------------------------------
  // SHEET 2: Dữ liệu trích xuất chi tiết
  // -------------------------------------------------------------
  const wsData = workbook.addWorksheet('DuLieuTrichXuat', {
    pageSetup: { paperSize: 9, orientation: 'landscape' }
  });

  wsData.columns = [
    { key: 'stt', width: 8 },
    { key: 'title', width: 28 },
    { key: 'class', width: 14 },
    { key: 'subject', width: 16 },
    { key: 'total', width: 12 },
    { key: 'part', width: 14 },
    { key: 'passed', width: 12 },
    { key: 'notPassed', width: 14 },
    { key: 'rate', width: 14 },
    { key: 'avg', width: 12 },
    { key: 'file', width: 26 },
    { key: 'page', width: 10 }
  ];

  const dataHeaders = [
    'STT',
    'Tên báo cáo',
    'Lớp',
    'Môn học',
    'Sĩ số',
    'Số tham gia',
    'Số đạt',
    'Số chưa đạt',
    'Tỷ lệ đạt (%)',
    'Điểm TB',
    'File nguồn',
    'Trang'
  ];

  const dHeaderRow = wsData.getRow(1);
  dHeaderRow.values = dataHeaders;
  dHeaderRow.height = 26;
  dHeaderRow.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF1FF' } };
    cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF173B83' } };
    cell.border = tableBorder;
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  });

  reports.forEach((rep, idx) => {
    const row = wsData.getRow(2 + idx);
    row.values = [
      idx + 1,
      sanitizeCellString(rep.reportTitle),
      sanitizeCellString(rep.className),
      sanitizeCellString(rep.subjectName || '-'),
      rep.totalStudents ?? '-',
      rep.participatingStudents ?? '-',
      rep.passedStudents ?? '-',
      rep.notPassedStudents ?? '-',
      rep.passRate !== null ? `${rep.passRate}%` : '-',
      rep.averageScore ?? '-',
      sanitizeCellString(rep.fileName),
      rep.pageNumber
    ];
    row.height = 20;

    row.eachCell((cell, colNum) => {
      cell.border = tableBorder;
      cell.font = { name: 'Arial', size: 10 };
      if (colNum === 1 || colNum >= 5) {
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      } else {
        cell.alignment = { horizontal: 'left', vertical: 'middle' };
      }
    });
  });

  // -------------------------------------------------------------
  // SHEET 3: Dữ liệu cần kiểm tra
  // -------------------------------------------------------------
  const wsCheck = workbook.addWorksheet('DuLieuCanKiemTra', {
    pageSetup: { paperSize: 9, orientation: 'landscape' }
  });

  wsCheck.columns = [
    { key: 'stt', width: 8 },
    { key: 'class', width: 14 },
    { key: 'issue', width: 38 },
    { key: 'file', width: 28 },
    { key: 'page', width: 10 },
    { key: 'raw', width: 32 },
    { key: 'note', width: 26 }
  ];

  const checkHeaders = [
    'STT',
    'Lớp',
    'Lý do cần kiểm tra / Cảnh báo',
    'File nguồn',
    'Trang',
    'Dữ liệu văn bản ghi nhận',
    'Ghi chú đối soát'
  ];

  const cHeaderRow = wsCheck.getRow(1);
  cHeaderRow.values = checkHeaders;
  cHeaderRow.height = 26;
  cHeaderRow.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDF2F2' } };
    cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF991B1B' } };
    cell.border = tableBorder;
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  });

  const checkItems = reports.filter((r) => !r.isConsistent || r.status !== 'valid');
  checkItems.forEach((rep, idx) => {
    const row = wsCheck.getRow(2 + idx);
    row.values = [
      idx + 1,
      sanitizeCellString(rep.className),
      rep.consistencyMessage || rep.statusMessage,
      sanitizeCellString(rep.fileName),
      rep.pageNumber,
      sanitizeCellString(rep.rawText.substring(0, 80)),
      'Cần đối soát với văn bản PDF gốc'
    ];
    row.height = 20;

    row.eachCell((cell, colNum) => {
      cell.border = tableBorder;
      cell.font = { name: 'Arial', size: 10 };
      if (colNum === 1 || colNum === 5) {
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      } else {
        cell.alignment = { horizontal: 'left', vertical: 'middle' };
      }
    });
  });

  // -------------------------------------------------------------
  // SHEET 4: Thông tin nguồn PDF
  // -------------------------------------------------------------
  const wsSources = workbook.addWorksheet('NguonPDF', {
    pageSetup: { paperSize: 9, orientation: 'portrait' }
  });

  wsSources.columns = [
    { key: 'stt', width: 8 },
    { key: 'fileName', width: 32 },
    { key: 'pages', width: 14 },
    { key: 'type', width: 22 },
    { key: 'reports', width: 18 },
    { key: 'scanned', width: 16 }
  ];

  const sourceHeaders = [
    'STT',
    'Tên file PDF',
    'Số trang',
    'Loại tài liệu',
    'Số báo cáo nhận diện',
    'Dạng ảnh quét'
  ];

  const sHeaderRow = wsSources.getRow(1);
  sHeaderRow.values = sourceHeaders;
  sHeaderRow.height = 26;
  sHeaderRow.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF1FF' } };
    cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF173B83' } };
    cell.border = tableBorder;
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  });

  files.forEach((fileItem, idx) => {
    const row = wsSources.getRow(2 + idx);
    row.values = [
      idx + 1,
      sanitizeCellString(fileItem.name),
      fileItem.pageCount,
      fileItem.reportType === 'aggregate_report'
        ? 'Báo cáo thống kê'
        : fileItem.reportType === 'grade_sheet'
        ? 'Bảng điểm học sinh'
        : 'Chưa xác định',
      fileItem.extractedAggregateReports.length,
      fileItem.isScanned ? 'Có (Ảnh quét)' : 'Không (Văn bản số)'
    ];
    row.height = 20;

    row.eachCell((cell, colNum) => {
      cell.border = tableBorder;
      cell.font = { name: 'Arial', size: 10 };
      if (colNum === 1 || colNum >= 3) {
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      } else {
        cell.alignment = { horizontal: 'left', vertical: 'middle' };
      }
    });
  });

  return workbook;
}

/**
 * Xuất file Excel (.xlsx) từ dữ liệu phân tích PDF trên trình duyệt
 */
export async function exportPdfAnalyticsToExcel(
  reports: PdfAggregateReportItem[],
  stats: PdfSynthesizedStats,
  files: MultiPdfFileItem[],
  customFileName?: string
): Promise<void> {
  const workbook = generatePdfAnalyticsWorkbook(reports, stats, files);
  const fileName = customFileName || `EduFlow_TongHop_PDF_${new Date().toISOString().slice(0, 10)}.xlsx`;

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
