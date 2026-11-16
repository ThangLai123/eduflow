import { describe, it, expect } from 'vitest';
import ExcelJS from 'exceljs';
import { evaluateRow } from '../gradeValidator';
import type { StudentGradeRow, MetaInfo } from '../../types';

describe('ExcelJS Real File Generation & Integrity Test', () => {
  it('Tạo và kiểm tra file Excel thật với 30 học sinh tiếng Việt, điểm số thực và dòng trống', async () => {
    // 30 học sinh tiếng Việt
    const studentData = [
      { name: 'Nguyễn Văn An', score: '8,5' },
      { name: 'Trần Thị Mai', score: '9.0' },
      { name: 'Lê Hoàng Nam', score: '7,5' },
      { name: 'Phạm Minh Khoa', score: '6.0' },
      { name: 'Hoàng Thu Thảo', score: '10' },
      { name: 'Đỗ Đức Thắng', score: '0' },
      { name: 'Vũ Hải Yến', score: '8.5' },
      { name: 'Bùi Tuấn Anh', score: '7.0' },
      { name: 'Ngô Bảo Châu', score: '9,5' },
      { name: 'Đinh Tiến Dũng', score: '8.0' },
      { name: 'Dương Thúy Nga', score: '5.5' },
      { name: 'Lý Quốc Bảo', score: '6.5' },
      { name: 'Đoàn Nhật Linh', score: '9.0' },
      { name: 'Trịnh Công Sơn', score: '8.5' },
      { name: 'Mai Phương Thúy', score: '7.5' },
      { name: 'Nguyễn Văn An', score: '9.0' }, // Trùng tên
      { name: 'Hà Kiều Anh', score: '8.0' },
      { name: 'Lưu Trọng Lư', score: '6.5' },
      { name: 'Võ Thị Sáu', score: '10' },
      { name: 'Phan Bội Châu', score: '9.5' },
      { name: 'Huỳnh Thúc Kháng', score: '8.5' },
      { name: 'Cao Bá Quát', score: '9.0' },
      { name: 'Hồ Xuân Hương', score: '9.5' },
      { name: 'Nguyễn Du', score: '10' },
      { name: 'Nguyễn Trãi', score: '9.5' },
      { name: 'Trần Hưng Đạo', score: '10' },
      { name: 'Lê Lợi', score: '8.0' },
      { name: 'Quang Trung', score: '9.0' },
      { name: 'Chu Văn An', score: '10' },
      { name: 'Lương Thế Vinh', score: '10' },
    ];

    const rows: StudentGradeRow[] = studentData.map((s, idx) => {
      const evalRes = evaluateRow(s.name, s.score);
      return {
        id: `row-${idx + 1}`,
        studentName: s.name,
        scoreRaw: s.score,
        scoreNumeric: evalRes.numericValue,
        status: evalRes.status,
        statusMessage: evalRes.statusMessage
      };
    });

    // Thêm 2 dòng trống vào danh sách
    rows.push({
      id: 'empty-1',
      studentName: '   ',
      scoreRaw: '   ',
      scoreNumeric: null,
      status: 'empty',
      statusMessage: 'Dòng trống'
    });
    rows.push({
      id: 'empty-2',
      studentName: '',
      scoreRaw: '',
      scoreNumeric: null,
      status: 'empty',
      statusMessage: 'Dòng trống'
    });

    const meta: MetaInfo = {
      className: '9A1',
      subjectName: 'Toán học'
    };

    // Mô phỏng logic xuất workbook của excelExporter
    const validRows = rows.filter((r) => r.status === 'valid' && r.scoreNumeric !== null);
    expect(validRows.length).toBe(30); // 2 dòng trống bị loại bỏ

    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Bảng Điểm');

    worksheet.mergeCells('A1:C1');
    worksheet.getCell('A1').value = 'BẢNG ĐIỂM HỌC SINH';

    worksheet.mergeCells('A2:C2');
    worksheet.getCell('A2').value = `Lớp: ${meta.className}   |   Môn học: ${meta.subjectName}`;

    worksheet.getRow(4).values = ['STT', 'Họ và tên học sinh', 'Điểm'];

    validRows.forEach((row, index) => {
      const excelRow = worksheet.getRow(5 + index);
      excelRow.values = [
        index + 1,
        row.studentName,
        row.scoreNumeric as number
      ];
    });

    // Xuất ra buffer nhị phân thực tế
    const buffer = await workbook.xlsx.writeBuffer();
    expect(buffer.byteLength).toBeGreaterThan(1000);

    // Đọc lại buffer nhị phân bằng ExcelJS để kiểm tra tính toàn vẹn
    const readWorkbook = new ExcelJS.Workbook();
    await readWorkbook.xlsx.load(buffer);
    const readWorksheet = readWorkbook.getWorksheet('Bảng Điểm');
    expect(readWorksheet).toBeDefined();

    // 1. Kiểm tra tiêu đề
    expect(readWorksheet?.getCell('A1').value).toBe('BẢNG ĐIỂM HỌC SINH');
    expect(readWorksheet?.getCell('A2').value).toContain('9A1');
    expect(readWorksheet?.getCell('A2').value).toContain('Toán học');

    // 2. Kiểm tra header bảng
    expect(readWorksheet?.getCell('A4').value).toBe('STT');
    expect(readWorksheet?.getCell('B4').value).toBe('Họ và tên học sinh');
    expect(readWorksheet?.getCell('C4').value).toBe('Điểm');

    // 3. Kiểm tra số dòng dữ liệu (phải đúng 30 dòng, từ hàng 5 đến 34)
    expect(readWorksheet?.rowCount).toBe(34);

    // 4. Kiểm tra dòng 1: Nguyễn Văn An - 8.5
    const row1_name = readWorksheet?.getCell('B5').value;
    const row1_score = readWorksheet?.getCell('C5').value;
    expect(row1_name).toBe('Nguyễn Văn An');
    expect(row1_score).toBe(8.5);
    expect(typeof row1_score).toBe('number'); // Phải là số thực, không phải chuỗi!

    // 5. Kiểm tra điểm 0 của Đỗ Đức Thắng (dòng thứ 6 trong data -> hàng 10 trong excel)
    const row6_name = readWorksheet?.getCell('B10').value;
    const row6_score = readWorksheet?.getCell('C10').value;
    expect(row6_name).toBe('Đỗ Đức Thắng');
    expect(row6_score).toBe(0);
    expect(typeof row6_score).toBe('number'); // Điểm 0 được lưu chuẩn số

    // 6. Kiểm tra điểm 10 của Hoàng Thu Thảo
    const row5_name = readWorksheet?.getCell('B9').value;
    const row5_score = readWorksheet?.getCell('C9').value;
    expect(row5_name).toBe('Hoàng Thu Thảo');
    expect(row5_score).toBe(10);
    expect(typeof row5_score).toBe('number');

    // 7. Kiểm tra dấu tiếng Việt đầy đủ
    const row30_name = readWorksheet?.getCell('B34').value;
    expect(row30_name).toBe('Lương Thế Vinh');
  });
});
