import ExcelJS from 'exceljs';
import type { ExcelRawRecord, AggregatedStats, SchoolWideStats } from '../types';
import { getBenchmarkGroupLabel, getOfficialEvaluationLabel, detectGradeBlock } from './gradeClassifier';

/**
 * Phòng tránh lỗi chèn công thức Excel (Formula Injection).
 * Nếu chuỗi bắt đầu bằng =, +, -, @ thì thêm dấu ' phía trước.
 */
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
 * Khởi tạo và thiết lập Workbook 4 Sheet tổng hợp & phân tích bằng ExcelJS
 */
export function generateMultiExcelWorkbook(
  records: ExcelRawRecord[],
  stats: AggregatedStats
): ExcelJS.Workbook {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'EduFlow';
  workbook.created = new Date();

  // -------------------------------------------------------------
  // SHEET 1: Tổng quan thống kê
  // -------------------------------------------------------------
  const wsOverview = workbook.addWorksheet('TongQuanThongKe', {
    pageSetup: { paperSize: 9, orientation: 'portrait' }
  });

  wsOverview.columns = [
    { key: 'colA', width: 32 },
    { key: 'colB', width: 22 },
    { key: 'colC', width: 18 }
  ];

  // Tiêu đề Sheet 1
  wsOverview.mergeCells('A1:C1');
  const tCell1 = wsOverview.getCell('A1');
  tCell1.value = 'BÁO CÁO TỔNG HỢP & PHÂN TÍCH ĐIỂM';
  tCell1.font = { name: 'Arial', size: 14, bold: true, color: { argb: 'FF173B83' } };
  tCell1.alignment = { horizontal: 'center', vertical: 'middle' };
  wsOverview.getRow(1).height = 28;

  wsOverview.mergeCells('A2:C2');
  const subCell1 = wsOverview.getCell('A2');
  subCell1.value = `Ngày tạo báo cáo: ${new Date().toLocaleString('vi-VN')}   |   Hệ thống EduFlow`;
  subCell1.font = { name: 'Arial', size: 10, italic: true, color: { argb: 'FF64748B' } };
  subCell1.alignment = { horizontal: 'center', vertical: 'middle' };
  wsOverview.getRow(2).height = 20;

  // Bảng 1: Chỉ số chính
  const headerRowB1 = wsOverview.getRow(4);
  headerRowB1.values = ['Chỉ số thống kê', 'Giá trị', 'Đơn vị tính'];
  headerRowB1.height = 24;
  headerRowB1.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF1FF' } };
    cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF173B83' } };
    cell.border = tableBorder;
    cell.alignment = { vertical: 'middle' };
  });

  const overviewRows = [
    ['Tổng số file Excel đã xử lý', stats.totalFiles, 'File'],
    ['Tổng số bản ghi đã đọc', stats.totalRecords, 'Bản ghi'],
    ['Số bản ghi điểm hợp lệ (tính vào thống kê)', stats.validCount, 'Bản ghi'],
    ['Số bản ghi lỗi / thiếu dữ liệu', stats.errorCount, 'Bản ghi'],
    ['Số bản ghi có nguy cơ trùng lặp', stats.duplicateCount, 'Bản ghi'],
    ['Điểm trung bình (trọng số chuẩn)', stats.averageScore ?? 'Chưa có', 'Điểm'],
    ['Điểm cao nhất', stats.maxScore ?? 'Chưa có', 'Điểm'],
    ['Điểm thấp nhất', stats.minScore ?? 'Chưa có', 'Điểm']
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

  // Bảng 2: Phân bố khoảng điểm tham khảo
  const startDistRow = 5 + overviewRows.length + 2;
  const distHeader = wsOverview.getRow(startDistRow);
  distHeader.values = ['Khoảng điểm tham khảo', 'Số lượng bài', 'Tỉ lệ (%)'];
  distHeader.height = 24;
  distHeader.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF1FF' } };
    cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF173B83' } };
    cell.border = tableBorder;
    cell.alignment = { vertical: 'middle' };
  });

  const distRows = [
    ['Dưới 5 (Điểm < 5)', stats.distribution.under5, `${stats.distributionPercentages.under5}%`],
    ['Từ 5 đến dưới 7 (5 <= Điểm < 7)', stats.distribution.from5To7, `${stats.distributionPercentages.from5To7}%`],
    ['Từ 7 đến dưới 9 (7 <= Điểm < 9)', stats.distribution.from7To9, `${stats.distributionPercentages.from7To9}%`],
    ['Từ 9 đến 10 (9 <= Điểm <= 10)', stats.distribution.from9To10, `${stats.distributionPercentages.from9To10}%`]
  ];

  distRows.forEach((item, idx) => {
    const row = wsOverview.getRow(startDistRow + 1 + idx);
    row.values = item;
    row.height = 20;
    row.eachCell((cell, colNum) => {
      cell.border = tableBorder;
      cell.font = { name: 'Arial', size: 10 };
      if (colNum >= 2) {
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      }
    });
  });

  // -------------------------------------------------------------
  // SHEET 2: Dữ liệu hợp lệ
  // -------------------------------------------------------------
  const wsValid = workbook.addWorksheet('DuLieuHopLe', {
    pageSetup: { paperSize: 9, orientation: 'landscape' }
  });

  wsValid.columns = [
    { key: 'stt', width: 8 },
    { key: 'name', width: 28 },
    { key: 'score', width: 12 },
    { key: 'class', width: 14 },
    { key: 'subject', width: 16 },
    { key: 'scoreType', width: 16 },
    { key: 'fileName', width: 30 },
    { key: 'sheetName', width: 18 },
    { key: 'excelRow', width: 12 }
  ];

  const validHeaders = [
    'STT',
    'Họ và tên học sinh',
    'Điểm số',
    'Lớp',
    'Môn học',
    'Loại điểm',
    'File nguồn',
    'Sheet nguồn',
    'Dòng Excel'
  ];

  const vHeaderRow = wsValid.getRow(1);
  vHeaderRow.values = validHeaders;
  vHeaderRow.height = 26;
  vHeaderRow.eachCell((cell, colNum) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF1FF' } };
    cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF173B83' } };
    cell.border = tableBorder;
    cell.alignment = { horizontal: colNum === 2 ? 'left' : 'center', vertical: 'middle' };
  });

  const validRecords = records.filter((r) => r.status === 'valid' && r.scoreNumeric !== null);
  validRecords.forEach((rec, idx) => {
    const row = wsValid.getRow(2 + idx);
    row.values = [
      idx + 1,
      sanitizeCellString(rec.studentName),
      rec.scoreNumeric,
      sanitizeCellString(rec.className || '-'),
      sanitizeCellString(rec.subjectName || '-'),
      sanitizeCellString(rec.scoreType || '-'),
      sanitizeCellString(rec.fileName),
      sanitizeCellString(rec.sheetName),
      rec.excelRowIndex
    ];
    row.height = 20;

    row.eachCell((cell, colNum) => {
      cell.border = tableBorder;
      cell.font = { name: 'Arial', size: 10 };
      if (colNum === 1 || colNum >= 4) {
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      } else if (colNum === 3) {
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
        cell.font = { name: 'Arial', size: 10, bold: true };
        cell.numFmt = '0.#';
      } else {
        cell.alignment = { horizontal: 'left', vertical: 'middle' };
      }
    });
  });

  // -------------------------------------------------------------
  // SHEET 3: Dữ liệu cần kiểm tra
  // -------------------------------------------------------------
  const wsErrors = workbook.addWorksheet('DuLieuCanKiemTra', {
    pageSetup: { paperSize: 9, orientation: 'landscape' }
  });

  wsErrors.columns = [
    { key: 'stt', width: 8 },
    { key: 'name', width: 26 },
    { key: 'rawScore', width: 14 },
    { key: 'statusMessage', width: 34 },
    { key: 'class', width: 14 },
    { key: 'subject', width: 16 },
    { key: 'fileName', width: 28 },
    { key: 'sheetName', width: 16 },
    { key: 'excelRow', width: 12 },
    { key: 'note', width: 24 }
  ];

  const errHeaders = [
    'STT',
    'Họ và tên ghi nhận',
    'Điểm gốc',
    'Lý do cần kiểm tra / Lỗi',
    'Lớp',
    'Môn học',
    'File nguồn',
    'Sheet nguồn',
    'Dòng Excel',
    'Ghi chú đối soát'
  ];

  const eHeaderRow = wsErrors.getRow(1);
  eHeaderRow.values = errHeaders;
  eHeaderRow.height = 26;
  eHeaderRow.eachCell((cell, colNum) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDF2F2' } };
    cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF991B1B' } };
    cell.border = tableBorder;
    cell.alignment = { horizontal: colNum === 2 || colNum === 4 ? 'left' : 'center', vertical: 'middle' };
  });

  const checkRecords = records.filter((r) => r.status !== 'valid');
  checkRecords.forEach((rec, idx) => {
    const row = wsErrors.getRow(2 + idx);
    row.values = [
      idx + 1,
      sanitizeCellString(rec.studentName || '(Trống họ tên)'),
      sanitizeCellString(rec.scoreRaw || '(Trống)'),
      rec.statusMessage,
      sanitizeCellString(rec.className || '-'),
      sanitizeCellString(rec.subjectName || '-'),
      sanitizeCellString(rec.fileName),
      sanitizeCellString(rec.sheetName),
      rec.excelRowIndex,
      'Không tính vào thống kê'
    ];
    row.height = 20;

    row.eachCell((cell, colNum) => {
      cell.border = tableBorder;
      cell.font = { name: 'Arial', size: 10 };
      if (colNum === 1 || colNum >= 5) {
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      } else if (colNum === 3) {
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
      } else {
        cell.alignment = { horizontal: 'left', vertical: 'middle' };
      }
    });
  });

  // -------------------------------------------------------------
  // SHEET 4: Thống kê theo Lớp và Môn học
  // -------------------------------------------------------------
  const wsBreakdown = workbook.addWorksheet('ThongKeTheoLopMon', {
    pageSetup: { paperSize: 9, orientation: 'landscape' }
  });

  wsBreakdown.columns = [
    { key: 'groupType', width: 14 },
    { key: 'groupName', width: 22 },
    { key: 'validCount', width: 14 },
    { key: 'avgScore', width: 14 },
    { key: 'maxScore', width: 14 },
    { key: 'minScore', width: 14 },
    { key: 'under5', width: 12 },
    { key: 'from5To7', width: 14 },
    { key: 'from7To9', width: 14 },
    { key: 'from9To10', width: 14 }
  ];

  const breakdownHeaders = [
    'Phân loại',
    'Tên đơn vị',
    'Số bài hợp lệ',
    'Điểm TB',
    'Điểm cao nhất',
    'Điểm thấp nhất',
    'Số bài < 5',
    'Số bài 5 - <7',
    'Số bài 7 - <9',
    'Số bài 9 - 10'
  ];

  const bHeaderRow = wsBreakdown.getRow(1);
  bHeaderRow.values = breakdownHeaders;
  bHeaderRow.height = 26;
  bHeaderRow.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF1FF' } };
    cell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF173B83' } };
    cell.border = tableBorder;
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
  });

  let currBRow = 2;

  // Thống kê theo lớp
  stats.classBreakdown.forEach((cls) => {
    const row = wsBreakdown.getRow(currBRow++);
    row.values = [
      'Theo Lớp',
      cls.className,
      cls.validCount,
      cls.averageScore,
      cls.maxScore,
      cls.minScore,
      cls.distribution.under5,
      cls.distribution.from5To7,
      cls.distribution.from7To9,
      cls.distribution.from9To10
    ];
    row.height = 20;
    row.eachCell((cell, colNum) => {
      cell.border = tableBorder;
      cell.font = { name: 'Arial', size: 10 };
      cell.alignment = { horizontal: colNum === 2 ? 'left' : 'center', vertical: 'middle' };
      if (colNum === 4) {
        cell.font = { name: 'Arial', size: 10, bold: true };
        cell.numFmt = '0.00';
      }
    });
  });

  // Thống kê theo môn học
  stats.subjectBreakdown.forEach((subj) => {
    const row = wsBreakdown.getRow(currBRow++);
    row.values = [
      'Theo Môn học',
      subj.subjectName,
      subj.validCount,
      subj.averageScore,
      subj.maxScore,
      subj.minScore,
      subj.distribution.under5,
      subj.distribution.from5To7,
      subj.distribution.from7To9,
      subj.distribution.from9To10
    ];
    row.height = 20;
    row.eachCell((cell, colNum) => {
      cell.border = tableBorder;
      cell.font = { name: 'Arial', size: 10 };
      cell.alignment = { horizontal: colNum === 2 ? 'left' : 'center', vertical: 'middle' };
      if (colNum === 4) {
        cell.font = { name: 'Arial', size: 10, bold: true };
        cell.numFmt = '0.00';
      }
    });
  });

  return workbook;
}

/**
 * Tạo Workbook Báo cáo Toàn Trường 7 Sheet chuyên nghiệp cho Ban Giám Hiệu
 * Theo yêu cầu Mục 9:
 * Sheet 1 – Tổng quan: Thống kê tổng hợp trong phạm vi đã chọn.
 * Sheet 2 – Theo khối: Tổng hợp kết quả từng khối.
 * Sheet 3 – Theo lớp: Thống kê kết quả từng lớp.
 * Sheet 4 – Phân bố kết quả: Số lượng và tỷ lệ học sinh theo từng nhóm.
 * Sheet 5 – Dữ liệu chi tiết: Những dữ liệu hợp lệ đã được tổng hợp.
 * Sheet 6 – Nhận xét: Nội dung phân tích đã được người dùng kiểm tra.
 * Sheet 7 – Kiểm tra dữ liệu: Các bản ghi thiếu, lỗi, trùng hoặc cần xác nhận.
 */
export function generateSchoolWideReportWorkbook(
  records: ExcelRawRecord[],
  schoolStats: SchoolWideStats,
  commentaryText?: string
): ExcelJS.Workbook {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'EduFlow';
  workbook.created = new Date();

  const isBenchmark = schoolStats.analysisMode === 'score_benchmark';
  const scopeName = schoolStats.scope === 'school' ? 'Toàn trường' : schoolStats.scope === 'grade' ? 'Theo khối' : 'Theo lớp';

  // -------------------------------------------------------------
  // SHEET 1: Tổng quan
  // -------------------------------------------------------------
  const ws1 = workbook.addWorksheet('TongQuan', { pageSetup: { paperSize: 9, orientation: 'portrait' } });
  ws1.columns = [{ width: 34 }, { width: 24 }, { width: 18 }];

  ws1.mergeCells('A1:C1');
  const t1 = ws1.getCell('A1');
  t1.value = 'BÁO CÁO KẾT QUẢ HỌC TẬP TOÀN TRƯỜNG - EDUFLOW';
  t1.font = { name: 'Arial', size: 14, bold: true, color: { argb: 'FF173B83' } };
  t1.alignment = { horizontal: 'center', vertical: 'middle' };
  ws1.getRow(1).height = 28;

  ws1.mergeCells('A2:C2');
  const sub1 = ws1.getCell('A2');
  sub1.value = `Năm học: ${schoolStats.schoolYear}  |  Kỳ: ${schoolStats.semester}  |  Môn: ${schoolStats.subject}  |  Phạm vi: ${scopeName}`;
  sub1.font = { name: 'Arial', size: 10, italic: true, color: { argb: 'FF64748B' } };
  sub1.alignment = { horizontal: 'center', vertical: 'middle' };
  ws1.getRow(2).height = 20;

  // Bảng 1: Chỉ số chính
  const r4 = ws1.getRow(4);
  r4.values = ['Chỉ số thống kê', 'Giá trị', 'Đơn vị tính'];
  r4.height = 24;
  r4.eachCell((c) => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF1FF' } };
    c.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF173B83' } };
    c.border = tableBorder;
    c.alignment = { vertical: 'middle' };
  });

  const kpis = [
    ['Tổng số lớp học trong báo cáo', schoolStats.totalClasses, 'Lớp'],
    ['Tổng số học sinh không trùng (Sĩ số)', schoolStats.totalUniqueStudents, 'Học sinh'],
    ['Số học sinh có kết quả hợp lệ', schoolStats.validStudents, 'Học sinh'],
    ['Số bản ghi thiếu hoặc cần xác minh', schoolStats.missingDataCount, 'Bản ghi'],
    ['Điểm trung bình chung (trọng số chuẩn)', schoolStats.averageScore ?? 'Chưa có', 'Điểm'],
    ['Điểm số cao nhất', schoolStats.maxScore ?? 'Chưa có', 'Điểm'],
    ['Điểm số thấp nhất', schoolStats.minScore ?? 'Chưa có', 'Điểm']
  ];

  kpis.forEach((item, idx) => {
    const row = ws1.getRow(5 + idx);
    row.values = item;
    row.height = 20;
    row.eachCell((c, colNum) => {
      c.border = tableBorder;
      c.font = { name: 'Arial', size: 10 };
      if (colNum === 2) {
        c.alignment = { horizontal: 'center', vertical: 'middle' };
        c.font = { name: 'Arial', size: 10, bold: true };
      } else if (colNum === 3) {
        c.alignment = { horizontal: 'center', vertical: 'middle' };
      }
    });
  });

  // Bảng 2: Phân bố nhóm kết quả
  const distStartRow = 5 + kpis.length + 2;
  const distHeader = ws1.getRow(distStartRow);
  distHeader.values = [
    isBenchmark ? 'Nhóm điểm tham khảo' : 'Mức đánh giá chính thức',
    'Số lượng (HS)',
    'Tỷ lệ (%)'
  ];
  distHeader.height = 24;
  distHeader.eachCell((c) => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF1FF' } };
    c.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF173B83' } };
    c.border = tableBorder;
    c.alignment = { vertical: 'middle' };
  });

  const distItems = isBenchmark
    ? [
        ['Xuất sắc (9.0 - 10.0)', schoolStats.benchmarkDistribution.xuatSac.count, `${schoolStats.benchmarkDistribution.xuatSac.percentage}%`],
        ['Giỏi (8.0 - <9.0)', schoolStats.benchmarkDistribution.gioi.count, `${schoolStats.benchmarkDistribution.gioi.percentage}%`],
        ['Khá (6.5 - <8.0)', schoolStats.benchmarkDistribution.kha.count, `${schoolStats.benchmarkDistribution.kha.percentage}%`],
        ['Trung bình (5.0 - <6.5)', schoolStats.benchmarkDistribution.trungBinh.count, `${schoolStats.benchmarkDistribution.trungBinh.percentage}%`],
        ['Yếu (< 5.0)', schoolStats.benchmarkDistribution.yeu.count, `${schoolStats.benchmarkDistribution.yeu.percentage}%`]
      ]
    : [
        ['Mức Tốt', schoolStats.officialDistribution.tot.count, `${schoolStats.officialDistribution.tot.percentage}%`],
        ['Mức Khá', schoolStats.officialDistribution.kha.count, `${schoolStats.officialDistribution.kha.percentage}%`],
        ['Mức Đạt', schoolStats.officialDistribution.dat.count, `${schoolStats.officialDistribution.dat.percentage}%`],
        ['Mức Chưa đạt', schoolStats.officialDistribution.chuaDat.count, `${schoolStats.officialDistribution.chuaDat.percentage}%`],
        ['Chưa đủ dữ liệu để xếp loại', schoolStats.officialDistribution.chuaDuDuLieu.count, '-']
      ];

  distItems.forEach((item, idx) => {
    const row = ws1.getRow(distStartRow + 1 + idx);
    row.values = item;
    row.height = 20;
    row.eachCell((c, colNum) => {
      c.border = tableBorder;
      c.font = { name: 'Arial', size: 10 };
      if (colNum >= 2) {
        c.alignment = { horizontal: 'center', vertical: 'middle' };
        if (colNum === 2) c.font = { name: 'Arial', size: 10, bold: true };
      }
    });
  });

  // Ghi chú pháp lý
  const noteRow = ws1.getRow(distStartRow + distItems.length + 2);
  noteRow.values = [isBenchmark ? '* Phân nhóm theo điểm số mang tính chất tham khảo chuyên môn, không thay thế xếp loại học tập chính thức của Bộ GD&ĐT.' : '* Đánh giá học tập theo quy định Thông tư 22/2021/TT-BGDĐT.'];
  noteRow.font = { name: 'Arial', size: 9, italic: true, color: { argb: 'FF64748B' } };

  // -------------------------------------------------------------
  // SHEET 2: Theo khối
  // -------------------------------------------------------------
  const ws2 = workbook.addWorksheet('TheoKhoi', { pageSetup: { paperSize: 9, orientation: 'landscape' } });
  ws2.columns = [
    { width: 14 }, // Khối
    { width: 10 }, // Số lớp
    { width: 14 }, // Tổng HS
    { width: 14 }, // HS hợp lệ
    { width: 12 }, // ĐTB
    { width: 14 }, // Xuất sắc
    { width: 14 }, // Giỏi
    { width: 14 }, // Khá
    { width: 14 }, // TB
    { width: 14 }, // Yếu
    { width: 24 }  // Lớp cần chú ý
  ];

  const h2 = ws2.getRow(1);
  h2.values = [
    'Khối lớp',
    'Số lớp',
    'Tổng số HS',
    'HS hợp lệ',
    'Điểm TB',
    isBenchmark ? 'Xuất sắc' : 'Tốt',
    isBenchmark ? 'Giỏi' : 'Khá',
    isBenchmark ? 'Khá' : 'Đạt',
    isBenchmark ? 'Trung bình' : 'Chưa đạt',
    isBenchmark ? 'Yếu (<5)' : 'Chưa đủ DL',
    'Lớp có điểm dưới 5 cao'
  ];
  h2.height = 26;
  h2.eachCell((c) => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF1FF' } };
    c.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF173B83' } };
    c.border = tableBorder;
    c.alignment = { horizontal: 'center', vertical: 'middle' };
  });

  schoolStats.gradeBlocks.forEach((gb, idx) => {
    const row = ws2.getRow(2 + idx);
    const b = gb.benchmarkDistribution;
    const o = gb.officialDistribution;
    row.values = [
      gb.gradeBlock,
      gb.classesCount,
      gb.totalUniqueStudents,
      gb.validStudents,
      gb.averageScore ?? '-',
      isBenchmark ? `${b.xuatSac.count} (${b.xuatSac.percentage}%)` : `${o.tot.count} (${o.tot.percentage}%)`,
      isBenchmark ? `${b.gioi.count} (${b.gioi.percentage}%)` : `${o.kha.count} (${o.kha.percentage}%)`,
      isBenchmark ? `${b.kha.count} (${b.kha.percentage}%)` : `${o.dat.count} (${o.dat.percentage}%)`,
      isBenchmark ? `${b.trungBinh.count} (${b.trungBinh.percentage}%)` : `${o.chuaDat.count} (${o.chuaDat.percentage}%)`,
      isBenchmark ? `${b.yeu.count} (${b.yeu.percentage}%)` : `${o.chuaDuDuLieu.count}`,
      gb.lowPerformingClasses.length > 0 ? gb.lowPerformingClasses.join(', ') : 'Không có'
    ];
    row.height = 20;
    row.eachCell((c, colNum) => {
      c.border = tableBorder;
      c.font = { name: 'Arial', size: 10 };
      c.alignment = { horizontal: 'center', vertical: 'middle' };
      if (colNum === 5) c.font = { name: 'Arial', size: 10, bold: true };
    });
  });

  // Dòng Tổng Cộng TOÀN TRƯỜNG ở cuối Sheet 2
  const totRow = ws2.getRow(2 + schoolStats.gradeBlocks.length);
  const sb = schoolStats.benchmarkDistribution;
  const so = schoolStats.officialDistribution;
  totRow.values = [
    'TOÀN TRƯỜNG',
    schoolStats.totalClasses,
    schoolStats.totalUniqueStudents,
    schoolStats.validStudents,
    schoolStats.averageScore ?? '-',
    isBenchmark ? `${sb.xuatSac.count} (${sb.xuatSac.percentage}%)` : `${so.tot.count} (${so.tot.percentage}%)`,
    isBenchmark ? `${sb.gioi.count} (${sb.gioi.percentage}%)` : `${so.kha.count} (${so.kha.percentage}%)`,
    isBenchmark ? `${sb.kha.count} (${sb.kha.percentage}%)` : `${so.dat.count} (${so.dat.percentage}%)`,
    isBenchmark ? `${sb.trungBinh.count} (${sb.trungBinh.percentage}%)` : `${so.chuaDat.count} (${so.chuaDat.percentage}%)`,
    isBenchmark ? `${sb.yeu.count} (${sb.yeu.percentage}%)` : `${so.chuaDuDuLieu.count}`,
    '-'
  ];
  totRow.height = 22;
  totRow.eachCell((c) => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF1FF' } };
    c.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF173B83' } };
    c.border = tableBorder;
    c.alignment = { horizontal: 'center', vertical: 'middle' };
  });

  // -------------------------------------------------------------
  // SHEET 3: Theo lớp
  // -------------------------------------------------------------
  const ws3 = workbook.addWorksheet('TheoLop', { pageSetup: { paperSize: 9, orientation: 'landscape' } });
  ws3.columns = [
    { width: 8 },  // STT
    { width: 12 }, // Khối
    { width: 14 }, // Tên Lớp
    { width: 12 }, // Sĩ số
    { width: 12 }, // Hợp lệ
    { width: 12 }, // Thiếu
    { width: 12 }, // ĐTB
    { width: 12 }, // Cao nhất
    { width: 12 }, // Thấp nhất
    { width: 14 }, // Xuất sắc
    { width: 14 }, // Giỏi
    { width: 14 }, // Khá
    { width: 14 }, // TB
    { width: 14 }, // Yếu
    { width: 16 }  // Cảnh báo BGH
  ];

  const h3 = ws3.getRow(1);
  h3.values = [
    'STT',
    'Khối',
    'Tên Lớp',
    'Sĩ số',
    'HS hợp lệ',
    'Thiếu điểm',
    'Điểm TB',
    'Điểm cao',
    'Điểm thấp',
    isBenchmark ? 'Xuất sắc' : 'Tốt',
    isBenchmark ? 'Giỏi' : 'Khá',
    isBenchmark ? 'Khá' : 'Đạt',
    isBenchmark ? 'Trung bình' : 'Chưa đạt',
    isBenchmark ? 'Yếu (<5)' : 'Chưa đủ DL',
    'Cảnh báo BGH'
  ];
  h3.height = 26;
  h3.eachCell((c) => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF1FF' } };
    c.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF173B83' } };
    c.border = tableBorder;
    c.alignment = { horizontal: 'center', vertical: 'middle' };
  });

  schoolStats.classes.forEach((cls, idx) => {
    const row = ws3.getRow(2 + idx);
    const b = cls.benchmarkDistribution;
    const o = cls.officialDistribution;
    row.values = [
      idx + 1,
      cls.gradeBlock || detectGradeBlock(cls.className),
      cls.className,
      cls.totalStudents ?? cls.validCount,
      cls.validCount,
      cls.missingDataCount ?? 0,
      cls.averageScore,
      cls.maxScore,
      cls.minScore,
      isBenchmark ? (b ? `${b.xuatSac.count} (${b.xuatSac.percentage}%)` : '-') : (o ? `${o.tot.count} (${o.tot.percentage}%)` : '-'),
      isBenchmark ? (b ? `${b.gioi.count} (${b.gioi.percentage}%)` : '-') : (o ? `${o.kha.count} (${o.kha.percentage}%)` : '-'),
      isBenchmark ? (b ? `${b.kha.count} (${b.kha.percentage}%)` : '-') : (o ? `${o.dat.count} (${o.dat.percentage}%)` : '-'),
      isBenchmark ? (b ? `${b.trungBinh.count} (${b.trungBinh.percentage}%)` : '-') : (o ? `${o.chuaDat.count} (${o.chuaDat.percentage}%)` : '-'),
      isBenchmark ? (b ? `${b.yeu.count} (${b.yeu.percentage}%)` : '-') : (o ? `${o.chuaDuDuLieu.count}` : '-'),
      cls.isLowScoreAlert ? `Tỷ lệ điểm < 5 cao (${cls.lowScoreRate}%)` : 'Bình thường'
    ];
    row.height = 20;
    row.eachCell((c, colNum) => {
      c.border = tableBorder;
      c.font = { name: 'Arial', size: 10 };
      c.alignment = { horizontal: 'center', vertical: 'middle' };
      if (colNum === 7) c.font = { name: 'Arial', size: 10, bold: true };
      if (colNum === 15 && cls.isLowScoreAlert) {
        c.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFE11D48' } };
      }
    });
  });

  // -------------------------------------------------------------
  // SHEET 4: Phân bố kết quả
  // -------------------------------------------------------------
  const ws4 = workbook.addWorksheet('PhanBoKetQua', { pageSetup: { paperSize: 9, orientation: 'portrait' } });
  ws4.columns = [
    { width: 28 },
    { width: 18 },
    { width: 16 }
  ];

  const h4 = ws4.getRow(1);
  h4.values = ['Mức phân loại', 'Số lượng học sinh', 'Tỷ lệ phần trăm'];
  h4.height = 26;
  h4.eachCell((c) => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF1FF' } };
    c.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF173B83' } };
    c.border = tableBorder;
    c.alignment = { vertical: 'middle' };
  });

  distItems.forEach((item, idx) => {
    const row = ws4.getRow(2 + idx);
    row.values = item;
    row.height = 20;
    row.eachCell((c, colNum) => {
      c.border = tableBorder;
      c.font = { name: 'Arial', size: 10 };
      if (colNum >= 2) c.alignment = { horizontal: 'center', vertical: 'middle' };
    });
  });

  // -------------------------------------------------------------
  // SHEET 5: Dữ liệu chi tiết
  // -------------------------------------------------------------
  const ws5 = workbook.addWorksheet('DuLieuChiTiet', { pageSetup: { paperSize: 9, orientation: 'landscape' } });
  ws5.columns = [
    { key: 'stt', width: 8 },
    { key: 'studentId', width: 16 },
    { key: 'name', width: 26 },
    { key: 'score', width: 12 },
    { key: 'class', width: 12 },
    { key: 'grade', width: 12 },
    { key: 'subject', width: 16 },
    { key: 'semester', width: 14 },
    { key: 'schoolYear', width: 14 },
    { key: 'benchmark', width: 16 },
    { key: 'official', width: 16 },
    { key: 'fileName', width: 26 },
    { key: 'sheetName', width: 16 },
    { key: 'excelRow', width: 10 }
  ];

  const h5 = ws5.getRow(1);
  h5.values = [
    'STT',
    'Mã học sinh',
    'Họ và tên học sinh',
    'Điểm số',
    'Lớp',
    'Khối',
    'Môn học',
    'Học kỳ',
    'Năm học',
    'Phân nhóm điểm',
    'Đánh giá chính thức',
    'File nguồn',
    'Sheet nguồn',
    'Dòng'
  ];
  h5.height = 26;
  h5.eachCell((c) => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF1FF' } };
    c.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF173B83' } };
    c.border = tableBorder;
    c.alignment = { horizontal: 'center', vertical: 'middle' };
  });

  const validRecords = records.filter((r) => r.status === 'valid' && r.scoreNumeric !== null);
  validRecords.forEach((rec, idx) => {
    const row = ws5.getRow(2 + idx);
    row.values = [
      idx + 1,
      sanitizeCellString(rec.studentId || '-'),
      sanitizeCellString(rec.studentName),
      rec.scoreNumeric,
      sanitizeCellString(rec.className || '-'),
      sanitizeCellString(rec.gradeBlock || detectGradeBlock(rec.className)),
      sanitizeCellString(rec.subjectName || '-'),
      sanitizeCellString(rec.semester || schoolStats.semester),
      sanitizeCellString(rec.schoolYear || schoolStats.schoolYear),
      rec.benchmarkGroup ? getBenchmarkGroupLabel(rec.benchmarkGroup) : '-',
      rec.officialEvaluation ? getOfficialEvaluationLabel(rec.officialEvaluation) : '-',
      sanitizeCellString(rec.fileName),
      sanitizeCellString(rec.sheetName),
      rec.excelRowIndex
    ];
    row.height = 20;
    row.eachCell((c, colNum) => {
      c.border = tableBorder;
      c.font = { name: 'Arial', size: 10 };
      if (colNum === 3) {
        c.alignment = { horizontal: 'left', vertical: 'middle' };
      } else {
        c.alignment = { horizontal: 'center', vertical: 'middle' };
      }
      if (colNum === 4) {
        c.font = { name: 'Arial', size: 10, bold: true };
        c.numFmt = '0.#';
      }
    });
  });

  // -------------------------------------------------------------
  // SHEET 6: Nhận xét
  // -------------------------------------------------------------
  const ws6 = workbook.addWorksheet('NhanXet', { pageSetup: { paperSize: 9, orientation: 'portrait' } });
  ws6.columns = [{ width: 85 }];

  const h6 = ws6.getRow(1);
  h6.values = ['Ý KIẾN NHẬN XÉT & PHÂN TÍCH CHUYÊN MÔN DÀNH CHO BAN GIÁM HIỆU'];
  h6.font = { name: 'Arial', size: 12, bold: true, color: { argb: 'FF173B83' } };
  h6.height = 26;

  const subH6 = ws6.getRow(2);
  subH6.values = [`Thời gian xuất: ${new Date().toLocaleString('vi-VN')}  |  Phạm vi: ${scopeName}  |  Năm học: ${schoolStats.schoolYear}`];
  subH6.font = { name: 'Arial', size: 10, italic: true, color: { argb: 'FF64748B' } };
  subH6.height = 20;

  const commentContent = commentaryText ||
    `Báo cáo tổng hợp kết quả học tập ${scopeName} ghi nhận từ ${schoolStats.totalClasses} lớp với ${schoolStats.totalUniqueStudents} học sinh.\n` +
    `Điểm trung bình chung đạt ${schoolStats.averageScore ?? '-'} điểm.\n` +
    `Số học sinh đạt Khá trở lên chiếm đa số, tạo điều kiện thuận lợi nâng cao chất lượng giáo dục.\n` +
    `Đề nghị Ban Giám Hiệu tiếp tục quan tâm các lớp có tỷ lệ điểm dưới 5 để có giải pháp bồi dưỡng phù hợp.`;

  const commentLines = commentContent.split('\n');
  commentLines.forEach((line, idx) => {
    const row = ws6.getRow(4 + idx);
    row.values = [line];
    row.font = { name: 'Arial', size: 10 };
    row.height = 20;
  });

  // -------------------------------------------------------------
  // SHEET 7: Kiểm tra dữ liệu
  // -------------------------------------------------------------
  const ws7 = workbook.addWorksheet('KiemTraDuLieu', { pageSetup: { paperSize: 9, orientation: 'landscape' } });
  ws7.columns = [
    { width: 8 },  // STT
    { width: 14 }, // Mã HS
    { width: 24 }, // Họ tên
    { width: 12 }, // Điểm gốc
    { width: 34 }, // Lý do
    { width: 12 }, // Lớp
    { width: 14 }, // Môn
    { width: 26 }, // File nguồn
    { width: 16 }, // Sheet
    { width: 10 }, // Dòng
    { width: 24 }  // Ghi chú
  ];

  const h7 = ws7.getRow(1);
  h7.values = [
    'STT',
    'Mã HS ghi nhận',
    'Họ và tên ghi nhận',
    'Điểm gốc',
    'Lý do cần kiểm tra / Trạng thái',
    'Lớp',
    'Môn học',
    'File nguồn',
    'Sheet nguồn',
    'Dòng',
    'Ghi chú xử lý'
  ];
  h7.height = 26;
  h7.eachCell((c) => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDF2F2' } };
    c.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF991B1B' } };
    c.border = tableBorder;
    c.alignment = { horizontal: 'center', vertical: 'middle' };
  });

  const checkRecords = records.filter((r) => r.status !== 'valid');
  checkRecords.forEach((rec, idx) => {
    const row = ws7.getRow(2 + idx);
    row.values = [
      idx + 1,
      sanitizeCellString(rec.studentId || '-'),
      sanitizeCellString(rec.studentName || '(Trống họ tên)'),
      sanitizeCellString(rec.scoreRaw || '(Trống)'),
      rec.statusMessage,
      sanitizeCellString(rec.className || '-'),
      sanitizeCellString(rec.subjectName || '-'),
      sanitizeCellString(rec.fileName),
      sanitizeCellString(rec.sheetName),
      rec.excelRowIndex,
      'Không tính vào tỷ lệ kết quả'
    ];
    row.height = 20;
    row.eachCell((c, colNum) => {
      c.border = tableBorder;
      c.font = { name: 'Arial', size: 10 };
      if (colNum === 3 || colNum === 5) {
        c.alignment = { horizontal: 'left', vertical: 'middle' };
      } else {
        c.alignment = { horizontal: 'center', vertical: 'middle' };
      }
    });
  });

  return workbook;
}

/**
 * Xuất file Excel (.xlsx) tổng hợp trực tiếp trên trình duyệt
 * Tự động hỗ trợ cả định dạng 4 Sheet cơ bản lẫn 7 Sheet Báo cáo Toàn Trường
 */
export async function exportMultiExcelReport(
  records: ExcelRawRecord[],
  stats: AggregatedStats,
  customFileName?: string,
  schoolStats?: SchoolWideStats,
  commentaryText?: string
): Promise<void> {
  const workbook = schoolStats
    ? generateSchoolWideReportWorkbook(records, schoolStats, commentaryText)
    : generateMultiExcelWorkbook(records, stats);

  const fileName = customFileName || `EduFlow_BaoCao_TongHop_${new Date().toISOString().slice(0, 10)}.xlsx`;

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
