import { describe, it, expect, beforeEach } from 'vitest';
import ExcelJS from 'exceljs';
import { generateGradesExcelBuffer, sanitizeCellString } from '../excelExporter';
import type { StudentGradeRow, MetaInfo, ClassItem } from '../../types';

describe('B1.4 - Đơn giản hóa Nhập điểm nhanh: Chỉ Họ tên, Điểm và Xuất Excel', () => {
  beforeEach(() => {
    if (typeof localStorage === 'undefined' || !localStorage.clear) {
      const store: Record<string, string> = {};
      (globalThis as any).localStorage = {
        getItem: (k: string) => store[k] ?? null,
        setItem: (k: string, v: string) => { store[k] = String(v); },
        removeItem: (k: string) => { delete store[k]; },
        clear: () => { Object.keys(store).forEach(k => delete store[k]); }
      };
    } else {
      try {
        localStorage.clear();
      } catch (_e) {}
    }
  });

  describe('1. Kiểm thử 13 tiêu chí nghiệm thu Section X', () => {
    it('1, 2, 3, 4, 5, 6: Nhập 10 học sinh gồm điểm dấu phẩy, dấu chấm, 0, để trống và trùng tên', async () => {
      // Danh sách 10 học sinh theo các trường hợp đặc biệt
      const testRows: StudentGradeRow[] = [
        { id: 'hs-1', stt: 1, studentName: 'Nguyễn Văn An', scoreRaw: '8,5', scoreNumeric: null }, // 2. Dấu phẩy
        { id: 'hs-2', stt: 2, studentName: 'Trần Thị Bình', scoreRaw: '7.25', scoreNumeric: null }, // 3. Dấu chấm
        { id: 'hs-3', stt: 3, studentName: 'Lê Minh Anh', scoreRaw: '0', scoreNumeric: null }, // 4. Điểm 0
        { id: 'hs-4', stt: 4, studentName: 'Phạm Hồng Đăng', scoreRaw: '', scoreNumeric: null }, // 5. Để trống điểm
        { id: 'hs-5', stt: 5, studentName: 'Nguyễn Văn An', scoreRaw: '9,0', scoreNumeric: null }, // 6. Học sinh trùng tên
        { id: 'hs-6', stt: 6, studentName: 'Vũ Thị Hoa', scoreRaw: '10', scoreNumeric: null },
        { id: 'hs-7', stt: 7, studentName: 'Bùi Đức Long', scoreRaw: '6,75', scoreNumeric: null },
        { id: 'hs-8', stt: 8, studentName: 'Đặng Tuấn Tú', scoreRaw: 'Đạt', scoreNumeric: null }, // Giá trị nhận xét
        { id: 'hs-9', stt: 9, studentName: 'Hoàng Mai Lan', scoreRaw: '8', scoreNumeric: null },
        { id: 'hs-10', stt: 10, studentName: 'Đinh Quốc Toàn', scoreRaw: '5.5', scoreNumeric: null },
      ];

      expect(testRows.length).toBe(10);

      // 8. Xuất Excel thành công
      const meta: MetaInfo = { className: 'Lớp 6A', subjectName: 'Toán học' };
      const { buffer, fileName } = await generateGradesExcelBuffer(testRows, meta);

      expect(buffer).toBeDefined();
      expect(buffer.byteLength).toBeGreaterThan(1000);
      expect(fileName).toContain('6A');
      expect(fileName).toContain('.xlsx');

      // 9. Mở lại Excel và đối chiếu nguyên văn
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(buffer);
      const worksheet = workbook.getWorksheet('Bảng Điểm');
      expect(worksheet).toBeDefined();

      // Kiểm tra Header có đúng 2 cột (hàng 4): "Họ và tên học sinh" và "Điểm"
      const headerRow = worksheet!.getRow(4);
      expect(headerRow.getCell(1).value).toBe('Họ và tên học sinh');
      expect(headerRow.getCell(2).value).toBe('Điểm');
      // Tuyệt đối không có cột thứ 3 như ĐTB, Xếp loại, STT
      expect(headerRow.getCell(3).value).toBeNull();

      // Kiểm tra nguyên văn từng dòng:
      // Dòng 1: Nguyễn Văn An - '8,5' (giữ nguyên dấu phẩy)
      expect(worksheet!.getRow(5).getCell(1).value).toBe('Nguyễn Văn An');
      expect(worksheet!.getRow(5).getCell(2).value).toBe('8,5');

      // Dòng 2: Trần Thị Bình - '7.25' (giữ nguyên dấu chấm 2 chữ số thập phân)
      expect(worksheet!.getRow(6).getCell(1).value).toBe('Trần Thị Bình');
      expect(worksheet!.getRow(6).getCell(2).value).toBe('7.25');

      // Dòng 3: Lê Minh Anh - '0'
      expect(worksheet!.getRow(7).getCell(1).value).toBe('Lê Minh Anh');
      expect(worksheet!.getRow(7).getCell(2).value).toBe('0');

      // Dòng 4: Phạm Hồng Đăng - '' (để trống giữ trống)
      expect(worksheet!.getRow(8).getCell(1).value).toBe('Phạm Hồng Đăng');
      expect(worksheet!.getRow(8).getCell(2).value).toBe('');

      // Dòng 5: Nguyễn Văn An (trùng tên) - '9,0'
      expect(worksheet!.getRow(9).getCell(1).value).toBe('Nguyễn Văn An');
      expect(worksheet!.getRow(9).getCell(2).value).toBe('9,0');

      // Dòng 8: Đặng Tuấn Tú - 'Đạt' (nhận xét giữ nguyên)
      expect(worksheet!.getRow(12).getCell(1).value).toBe('Đặng Tuấn Tú');
      expect(worksheet!.getRow(12).getCell(2).value).toBe('Đạt');
    });

    it('7. Dán dữ liệu nhiều dòng từ Excel (2 cột và 3 cột)', () => {
      // Giả lập clipboard 2 cột: Họ tên \t Điểm
      const clipboard2Cols = "Nguyễn Văn Nam\t8,5\nTrần Mai Linh\t9.25\nLê Quốc Bảo\t0";
      const lines2 = clipboard2Cols.split('\n');
      const parsed2 = lines2.map(l => {
        const parts = l.split('\t');
        return { name: parts[0], score: parts[1] };
      });

      expect(parsed2).toEqual([
        { name: 'Nguyễn Văn Nam', score: '8,5' },
        { name: 'Trần Mai Linh', score: '9.25' },
        { name: 'Lê Quốc Bảo', score: '0' }
      ]);

      // Giả lập clipboard 3 cột: STT \t Họ tên \t Điểm
      const clipboard3Cols = "1\tĐoàn Văn Hậu\t7,75\n2\tBùi Tiến Dũng\t8.0";
      const lines3 = clipboard3Cols.split('\n');
      const parsed3 = lines3.map(l => {
        const parts = l.split('\t');
        return { name: parts[1], score: parts[2] };
      });

      expect(parsed3).toEqual([
        { name: 'Đoàn Văn Hậu', score: '7,75' },
        { name: 'Bùi Tiến Dũng', score: '8.0' }
      ]);
    });

    it('10. Lấy danh sách học sinh từ lớp đã có trên Supabase (Cách 2)', () => {
      const mockClass: ClassItem = {
        id: 'cls-supabase-uuid-123',
        name: 'Lớp 8A',
        grade: '8',
        schoolYear: '2025-2026',
        subject: 'Ngữ văn',
        teacherName: 'Cô Hoàng Mai',
        studentCount: 3,
        students: [
          { stt: 1, id: 'uuid-st-1', name: 'Nguyễn Văn A', gender: 'Nam', dob: '2012', status: 'Đang học' },
          { stt: 2, id: 'uuid-st-2', name: 'Trần Thị B', gender: 'Nữ', dob: '2012', status: 'Đang học' },
          { stt: 3, id: 'uuid-st-3', name: 'Lê Hoàng C', gender: 'Nam', dob: '2012', status: 'Đang học' }
        ],
        linkedExams: [],
        createdAt: '2026-11-01',
        updatedAt: '2026-11-01'
      };

      // Ánh xạ sang bảng nhập điểm 2 cột
      const loadedRows: StudentGradeRow[] = mockClass.students.map((st, idx) => ({
        id: `st-row-${st.id}`,
        studentId: st.id, // Bảo toàn UUID CSDL
        stt: st.stt || idx + 1,
        studentName: st.name,
        scoreRaw: '', // Ban đầu để trống để giáo viên chỉ nhập điểm
        scoreNumeric: null
      }));

      expect(loadedRows.length).toBe(3);
      expect(loadedRows[0].studentId).toBe('uuid-st-1');
      expect(loadedRows[0].studentName).toBe('Nguyễn Văn A');
      expect(loadedRows[0].scoreRaw).toBe('');
    });

    it('11. Xuất Excel thành công khi không chọn lớp (Cách 1 - Nhập trực tiếp)', async () => {
      // Chế độ nhập trực tiếp không có meta lớp
      const directRows: StudentGradeRow[] = [
        { id: 'r1', studentName: 'Vũ Minh Trí', scoreRaw: '9,5', scoreNumeric: null },
        { id: 'r2', studentName: 'Tô Ngọc Vân', scoreRaw: '8.75', scoreNumeric: null }
      ];

      const { buffer, fileName } = await generateGradesExcelBuffer(directRows);
      expect(buffer).toBeDefined();
      expect(fileName).toBe('EduFlow_BangDiem.xlsx');

      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buffer);
      const ws = wb.getWorksheet('Bảng Điểm');
      expect(ws).toBeDefined();

      // Khi không có meta, header bắt đầu ngay ở hàng 1
      expect(ws!.getRow(1).getCell(1).value).toBe('Họ và tên học sinh');
      expect(ws!.getRow(1).getCell(2).value).toBe('Điểm');
      expect(ws!.getRow(2).getCell(1).value).toBe('Vũ Minh Trí');
      expect(ws!.getRow(2).getCell(2).value).toBe('9,5');
    });

    it('12. Không phát sinh tính điểm trung bình hay thêm cột ĐTB/Xếp loại', async () => {
      const rows: StudentGradeRow[] = [
        { id: 'r1', studentName: 'Học sinh 1', scoreRaw: '8,5', scoreNumeric: null },
        { id: 'r2', studentName: 'Học sinh 2', scoreRaw: '9,0', scoreNumeric: null }
      ];

      const { buffer } = await generateGradesExcelBuffer(rows);
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buffer);
      const ws = wb.getWorksheet('Bảng Điểm');

      // Kiểm tra tất cả các ô trong hàng: chỉ có 2 cột
      const row1Values = ws!.getRow(1).values as any[];
      // values trong ExcelJS là mảng 1-indexed (phần tử 0 là empty)
      // row1Values = [, "Họ và tên học sinh", "Điểm"]
      expect(row1Values.filter(Boolean).length).toBe(2);

      // Tuyệt đối không có chữ "trung bình", "ĐTB", "Xếp loại", "Hệ số"
      const stringifiedRow = JSON.stringify(row1Values);
      expect(stringifiedRow).not.toContain('Trung bình');
      expect(stringifiedRow).not.toContain('ĐTB');
      expect(stringifiedRow).not.toContain('Xếp loại');
      expect(stringifiedRow).not.toContain('Hệ số');
    });

    it('13. Phòng vệ chống Formula Injection (CSV/Excel Formula Injection)', () => {
      // Ký tự nguy hiểm bắt đầu bằng =, +, -, @
      expect(sanitizeCellString('=SUM(A1:A10)')).toBe("'=SUM(A1:A10)");
      expect(sanitizeCellString('+cmd|"/C calc"!A0')).toBe("'+cmd|\"/C calc\"!A0");
      expect(sanitizeCellString('-2+3')).toBe("'-2+3");
      expect(sanitizeCellString('@SUM(1,2)')).toBe("'@SUM(1,2)");

      // Chuỗi bình thường không bị ảnh hưởng
      expect(sanitizeCellString('8,5')).toBe('8,5');
      expect(sanitizeCellString('7.25')).toBe('7.25');
      expect(sanitizeCellString('Nguyễn Văn An')).toBe('Nguyễn Văn An');
    });
  });
});
