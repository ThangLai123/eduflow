import ExcelJS from 'exceljs';
import type { StudentGradeRow, MetaInfo } from '../types';

/**
 * Phòng tránh lỗi chèn công thức Excel (Formula Injection / CSV Injection).
 * Nếu chuỗi văn bản bắt đầu bằng =, +, -, @ thì thêm dấu ' phía trước để Excel hiểu là văn bản thuần túy.
 */
export function sanitizeCellString(val: string): string {
  const trimmed = val.trim();
  if (!trimmed) return '';
  if (/^[=+\-@]/.test(trimmed)) {
    return `'${trimmed}`;
  }
  return trimmed;
}

/**
 * Tạo Workbook và Buffer cho Bảng điểm nhanh:
 * - Đúng 2 cột: "Họ và tên học sinh" | "Điểm"
 * - Giữ nguyên thứ tự dòng và nội dung văn bản gốc
 * - Bảo vệ chống Formula Injection
 */
export async function generateGradesExcelBuffer(
  rows: StudentGradeRow[],
  meta?: MetaInfo
): Promise<{ workbook: ExcelJS.Workbook; buffer: ArrayBuffer; fileName: string }> {
  // Lọc chỉ bỏ qua các dòng hoàn toàn trống (không có tên và không có điểm)
  const exportableRows = rows.filter(
    (r) => r.studentName.trim().length > 0 || r.scoreRaw.trim().length > 0
  );

  if (exportableRows.length === 0) {
    throw new Error('Chưa có học sinh nào trong bảng để xuất Excel.');
  }

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'EduFlow';
  workbook.created = new Date();

  const worksheet = workbook.addWorksheet('Bảng Điểm', {
    pageSetup: { paperSize: 9, orientation: 'portrait' }
  });

  // Đúng 2 cột: Họ và tên học sinh, Điểm
  worksheet.columns = [
    { key: 'name', width: 34 },
    { key: 'score', width: 18 },
  ];

  // Màu viền và màu nền chuẩn EduFlow
  const tableBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FFD5E2FF' } },
    left: { style: 'thin', color: { argb: 'FFD5E2FF' } },
    bottom: { style: 'thin', color: { argb: 'FFD5E2FF' } },
    right: { style: 'thin', color: { argb: 'FFD5E2FF' } },
  };

  let startRow = 1;

  // Nếu có thông tin lớp hoặc môn học, thêm phần tiêu đề trang tính
  const hasMeta = (meta?.className && meta.className.trim()) || (meta?.subjectName && meta.subjectName.trim());
  if (hasMeta) {
    worksheet.mergeCells('A1:B1');
    const titleCell = worksheet.getCell('A1');
    titleCell.value = 'BẢNG ĐIỂM HỌC SINH';
    titleCell.font = { name: 'Arial', size: 13, bold: true, color: { argb: 'FF173B83' } };
    titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
    worksheet.getRow(1).height = 26;

    worksheet.mergeCells('A2:B2');
    const metaParts: string[] = [];
    if (meta?.className?.trim()) metaParts.push(`Lớp: ${meta.className.trim()}`);
    if (meta?.subjectName?.trim()) metaParts.push(`Môn: ${meta.subjectName.trim()}`);
    metaParts.push(`Ngày xuất: ${new Date().toLocaleDateString('vi-VN')}`);

    const subCell = worksheet.getCell('A2');
    subCell.value = metaParts.join('   |   ');
    subCell.font = { name: 'Arial', size: 9.5, italic: true, color: { argb: 'FF64748B' } };
    subCell.alignment = { horizontal: 'center', vertical: 'middle' };
    worksheet.getRow(2).height = 18;

    worksheet.getRow(3).height = 8;
    startRow = 4;
  }

  // 1. Header bảng: Đúng 2 cột
  const headerRow = worksheet.getRow(startRow);
  headerRow.values = ['Họ và tên học sinh', 'Điểm'];
  headerRow.height = 26;

  headerRow.eachCell((cell, colNumber) => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFEAF1FF' } // Xanh EduFlow
    };
    cell.font = { name: 'Arial', size: 11, bold: true, color: { argb: 'FF173B83' } };
    cell.alignment = {
      horizontal: colNumber === 1 ? 'left' : 'center',
      vertical: 'middle'
    };
    cell.border = tableBorder;
  });

  // 2. Ghi các dòng dữ liệu: Giữ nguyên văn chuỗi do giáo viên nhập
  exportableRows.forEach((row, index) => {
    const rowNumber = startRow + 1 + index;
    const excelRow = worksheet.getRow(rowNumber);

    const safeName = sanitizeCellString(row.studentName);
    const safeScore = sanitizeCellString(row.scoreRaw);

    excelRow.values = [safeName, safeScore];
    excelRow.height = 22;

    // Cột Họ và tên học sinh
    const nameCell = excelRow.getCell(1);
    nameCell.alignment = { horizontal: 'left', vertical: 'middle' };
    nameCell.font = { name: 'Arial', size: 10 };
    nameCell.border = tableBorder;

    // Cột Điểm (Chuỗi văn bản giữ nguyên: '8', '8,5', '7.25', '0', nhận xét hoặc để trống)
    const scoreCell = excelRow.getCell(2);
    scoreCell.alignment = { horizontal: 'center', vertical: 'middle' };
    scoreCell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF172B4D' } };
    scoreCell.border = tableBorder;
  });

  // Đặt tên file xuất
  let fileName = 'EduFlow_BangDiem';
  if (meta?.className?.trim()) {
    fileName += `_${meta.className.trim().replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, '_')}`;
  }
  if (meta?.subjectName?.trim()) {
    fileName += `_${meta.subjectName.trim().replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, '_')}`;
  }
  fileName += '.xlsx';

  const buffer = (await workbook.xlsx.writeBuffer()) as ArrayBuffer;
  return { workbook, buffer, fileName };
}

/**
 * Xuất file Excel (.xlsx) chuẩn Microsoft Excel chỉ với đúng 2 cột:
 * 1. Họ và tên học sinh
 * 2. Điểm
 *
 * Yêu cầu B1.4:
 * - Giữ nguyên thứ tự dòng.
 * - Giữ nguyên tên và nội dung điểm do giáo viên nhập (chuỗi văn bản: '8', '8,5', '7.25', '0', nhận xét, để trống).
 * - Không tự động làm tròn, không đổi dấu phẩy thành dấu chấm, không tính trung bình hay xếp loại.
 * - File mở được bằng Microsoft Excel.
 */
export async function exportGradesToExcel(
  rows: StudentGradeRow[],
  meta?: MetaInfo
): Promise<void> {
  const { buffer, fileName } = await generateGradesExcelBuffer(rows, meta);

  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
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
}
