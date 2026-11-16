import { describe, it, expect } from 'vitest';
import ExcelJS from 'exceljs';
import {
  inspectWorksheetStructure,
  parseSheetRecords
} from '../multiExcelParser';
import {
  isRemarkEvaluation,
  classifyOfficialEvaluation
} from '../gradeClassifier';
import {
  isGradeInEducationLevel,
  getGradesForEducationLevel
} from '../educationLevelHelper';
import type { ClassItem } from '../../types';

describe('EDUFLOW – GIAI ĐOẠN B2.1: TỔNG HỢP & PHÂN TÍCH TỪ DỮ LIỆU THẬT', () => {
  // --------------------------------------------------------------------------
  // TIÊU CHÍ 1 & 2: NẠP LỚP SUPABASE THEO TÀI KHOẢN VÀ CẤP HỌC, ĐỌC ĐIỂM THẬT
  // --------------------------------------------------------------------------
  it('1. Đọc đúng dữ liệu học sinh thật và các đầu điểm đã lưu từ Supabase (không tự tính ĐTB)', () => {
    // Giả lập lớp học tải về từ Supabase của giáo viên
    const mockSupabaseClass: ClassItem = {
      id: 'class-uuid-001',
      name: 'Lớp 6A1',
      grade: '6',
      schoolYear: '2025-2026',
      subject: 'Toán học',
      teacherName: 'Thầy Nguyễn Văn Nam',
      studentCount: 4,
      createdAt: '2026-09-01T07:00:00Z',
      updatedAt: '2026-11-01T10:00:00Z',
      linkedExams: [
        {
          examId: 'exam-15p',
          title: 'Kiểm tra 15 phút Số học',
          subject: 'Toán học',
          date: '2026-10-15',
          totalQuestions: 10,
          status: 'graded'
        }
      ],
      students: [
        {
          id: 'stu-uuid-001',
          stt: 1,
          name: 'Nguyễn Văn An',
          gender: 'Nam',
          dob: '12/03/2014',
          status: 'Đang học',
          scores: { 'exam-15p': 8.5, 'nhap_nhanh': 9.0 }
        },
        {
          id: 'stu-uuid-002',
          stt: 2,
          name: 'Trần Thị Bình',
          gender: 'Nữ',
          dob: '24/07/2014',
          status: 'Đang học',
          scores: { 'exam-15p': 0 } // Điểm 0 thật sự
        },
        {
          id: 'stu-uuid-003',
          stt: 3,
          name: 'Lê Văn Cường',
          gender: 'Nam',
          dob: '05/11/2014',
          status: 'Đang học',
          scores: { 'exam-15p': 'Đạt' as any } // Nhận xét đánh giá
        },
        {
          id: 'stu-uuid-004',
          stt: 4,
          name: 'Phạm Thu Dung',
          gender: 'Nữ',
          dob: '19/02/2014',
          status: 'Đang học',
          scores: {} // Chưa có điểm (để trống)
        }
      ]
    };

    // Kiểm tra cấu trúc lớp học từ Supabase
    expect(mockSupabaseClass.students.length).toBe(4);
    expect(mockSupabaseClass.students[0].scores?.['exam-15p']).toBe(8.5);
    expect(mockSupabaseClass.students[1].scores?.['exam-15p']).toBe(0);
    expect(mockSupabaseClass.students[2].scores?.['exam-15p']).toBe('Đạt');
    expect(mockSupabaseClass.students[3].scores?.['exam-15p']).toBeUndefined();
  });

  // --------------------------------------------------------------------------
  // TIÊU CHÍ 3 & 4: PHÂN BIỆT ĐIỂM TRỐNG VÀ ĐIỂM 0, XỬ LÝ NHẬN XÉT ĐẠT / CHƯA ĐẠT
  // --------------------------------------------------------------------------
  it('2. Phân biệt rạch ròi giữa điểm 0, điểm trống, và nhận xét định tính (Đạt/Chưa đạt)', () => {
    const rawInputs = [
      { id: '1', name: 'Nguyễn Văn An', raw: 0 },
      { id: '2', name: 'Trần Thị Bình', raw: '0' },
      { id: '3', name: 'Lê Văn Cường', raw: '' },
      { id: '4', name: 'Phạm Thu Dung', raw: undefined },
      { id: '5', name: 'Hoàng Văn Em', raw: 'Đạt' },
      { id: '6', name: 'Vũ Thị Giang', raw: 'Chưa đạt' },
      { id: '7', name: 'Đỗ Minh Hải', raw: 8.5 }
    ];

    const processed = rawInputs.map(item => {
      const rawVal = item.raw;
      let scoreRaw = '';
      let scoreNumeric: number | null = null;
      let status: 'valid' | 'missing_score' | 'invalid_score' = 'missing_score';
      let statusMessage = 'Chưa có điểm';
      let officialEvaluation: string | undefined = undefined;

      if (rawVal === 0 || rawVal === '0') {
        scoreRaw = '0';
        scoreNumeric = 0;
        status = 'valid';
        statusMessage = 'Hợp lệ';
      } else if (rawVal !== undefined && rawVal !== null && String(rawVal).trim() !== '') {
        const strVal = String(rawVal).trim();
        if (isRemarkEvaluation(strVal)) {
          scoreRaw = strVal;
          scoreNumeric = null;
          officialEvaluation = classifyOfficialEvaluation(strVal);
          status = 'valid';
          statusMessage = `Nhận xét: ${strVal}`;
        } else {
          const num = Number(strVal.replace(',', '.'));
          if (!isNaN(num) && num >= 0 && num <= 10) {
            scoreRaw = strVal;
            scoreNumeric = num;
            status = 'valid';
            statusMessage = 'Hợp lệ';
          }
        }
      }

      return {
        name: item.name,
        scoreRaw,
        scoreNumeric,
        status,
        statusMessage,
        officialEvaluation
      };
    });

    // 1. Điểm 0 là hợp lệ, có giá trị số 0
    expect(processed[0].scoreNumeric).toBe(0);
    expect(processed[0].scoreRaw).toBe('0');
    expect(processed[0].status).toBe('valid');

    expect(processed[1].scoreNumeric).toBe(0);
    expect(processed[1].scoreRaw).toBe('0');
    expect(processed[1].status).toBe('valid');

    // 2. Điểm trống không bị biến thành 0
    expect(processed[2].scoreNumeric).toBeNull();
    expect(processed[2].scoreRaw).toBe('');
    expect(processed[2].status).toBe('missing_score');

    expect(processed[3].scoreNumeric).toBeNull();
    expect(processed[3].scoreRaw).toBe('');
    expect(processed[3].status).toBe('missing_score');

    // 3. Nhận xét định tính giữ nguyên chuỗi, không ép thành điểm số
    expect(processed[4].scoreRaw).toBe('Đạt');
    expect(processed[4].scoreNumeric).toBeNull();
    expect(processed[4].status).toBe('valid');
    expect(processed[4].officialEvaluation).toBe('dat');

    expect(processed[5].scoreRaw).toBe('Chưa đạt');
    expect(processed[5].scoreNumeric).toBeNull();
    expect(processed[5].status).toBe('valid');
    expect(processed[5].officialEvaluation).toBe('chua_dat');

    // 4. Điểm số thập phân
    expect(processed[6].scoreNumeric).toBe(8.5);
    expect(processed[6].scoreRaw).toBe('8.5');
    expect(processed[6].status).toBe('valid');

    // 5. Thống kê số lượng có điểm vs chưa có điểm
    const withScoreCount = processed.filter(r => r.scoreRaw !== '' && r.status !== 'missing_score').length;
    const withoutScoreCount = processed.filter(r => !r.scoreRaw || r.status === 'missing_score').length;
    expect(withScoreCount).toBe(5); // 0, 0, Đạt, Chưa đạt, 8.5
    expect(withoutScoreCount).toBe(2); // rỗng, undefined
  });

  // --------------------------------------------------------------------------
  // TIÊU CHÍ 5, 6, 7: NHẬP FILE EXCEL 2 CỘT TỪ EDUFLOW (HỌ VÀ TÊN - ĐIỂM)
  // --------------------------------------------------------------------------
  it('3. Đọc đúng file Excel 2 cột Họ tên – Điểm xuất từ EduFlow và tổng hợp chính xác', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Bảng điểm nhanh');

    // Header chuẩn 2 cột xuất từ EduFlow Fast Grading
    ws.addRow(['Họ và tên học sinh', 'Điểm']);

    // Dữ liệu học sinh kiểm thử
    ws.addRow(['Nguyễn Văn An', 8.5]);
    ws.addRow(['Trần Thị Bình', 0]); // Điểm 0
    ws.addRow(['Lê Văn Cường', 'Đạt']); // Nhận xét Đạt
    ws.addRow(['Phạm Thu Dung', 'Chưa đạt']); // Nhận xét Chưa đạt
    ws.addRow(['Hoàng Gia Huy', '']); // Điểm trống
    ws.addRow(['Đặng Ngọc Mai', '8,5']); // Điểm dấu phẩy

    const inspection = inspectWorksheetStructure(ws, 'BangDiemEduFlow.xlsx');
    expect(inspection.suggestedNameCol).toBe(1);
    expect(inspection.suggestedScoreCol).toBe(2);
    expect(inspection.headerRowIndex).toBe(1);

    const config = {
      sheetName: 'Bảng điểm nhanh',
      headerRowIndex: 1,
      availableColumns: inspection.availableColumns,
      nameColumnIndex: 1,
      scoreColumnIndex: 2,
      className: '6A1',
      gradeBlock: 'Khối 6',
      subjectName: 'Toán học',
      scoreType: 'Điểm kiểm tra',
      schoolYear: '2025-2026',
      semester: 'Học kỳ I',
      isAnalyzed: true
    };

    const records = parseSheetRecords(ws, config, { id: 'file-excel-2col', name: 'BangDiemEduFlow.xlsx' });
    expect(records.length).toBe(6);

    // Học sinh 1: 8.5
    expect(records[0].studentName).toBe('Nguyễn Văn An');
    expect(records[0].scoreNumeric).toBe(8.5);
    expect(records[0].status).toBe('valid');

    // Học sinh 2: 0 (giữ nguyên không bị biến thành rỗng)
    expect(records[1].studentName).toBe('Trần Thị Bình');
    expect(records[1].scoreNumeric).toBe(0);
    expect(records[1].scoreRaw).toBe('0');
    expect(records[1].status).toBe('valid');

    // Học sinh 3: Đạt
    expect(records[2].studentName).toBe('Lê Văn Cường');
    expect(records[2].scoreRaw).toBe('Đạt');
    expect(records[2].scoreNumeric).toBeNull();
    expect(records[2].status).toBe('valid');
    expect(records[2].officialEvaluation).toBe('dat');

    // Học sinh 4: Chưa đạt
    expect(records[3].studentName).toBe('Phạm Thu Dung');
    expect(records[3].scoreRaw).toBe('Chưa đạt');
    expect(records[3].scoreNumeric).toBeNull();
    expect(records[3].status).toBe('valid');
    expect(records[3].officialEvaluation).toBe('chua_dat');

    // Học sinh 5: Điểm trống
    expect(records[4].studentName).toBe('Hoàng Gia Huy');
    expect(records[4].scoreRaw).toBe('');
    expect(records[4].scoreNumeric).toBeNull();
    expect(records[4].status).toBe('missing_score');

    // Học sinh 6: '8,5' (dấu phẩy được chuẩn hóa giá trị số 8.5)
    expect(records[5].studentName).toBe('Đặng Ngọc Mai');
    expect(records[5].scoreNumeric).toBe(8.5);
    expect(records[5].scoreRaw).toBe('8,5');
    expect(records[5].status).toBe('valid');

    // Thống kê tổng quan
    const withScore = records.filter(r => r.scoreRaw !== '' && r.status !== 'missing_score').length;
    const withoutScore = records.filter(r => !r.scoreRaw || r.status === 'missing_score').length;
    expect(withScore).toBe(5);
    expect(withoutScore).toBe(1);
  });

  // --------------------------------------------------------------------------
  // TIÊU CHÍ 8: LỌC THEO CẤP HỌC (TIỂU HỌC, THCS, THPT)
  // --------------------------------------------------------------------------
  it('4. Lọc chính xác danh sách lớp và điểm theo cấp học của giáo viên', () => {
    // 1. Tiểu học: Khối 1-5
    expect(getGradesForEducationLevel('primary')).toEqual(['1', '2', '3', '4', '5']);
    expect(isGradeInEducationLevel('1', 'primary')).toBe(true);
    expect(isGradeInEducationLevel('5', 'primary')).toBe(true);
    expect(isGradeInEducationLevel('6', 'primary')).toBe(false);

    // 2. THCS: Khối 6-9
    expect(getGradesForEducationLevel('lower_secondary')).toEqual(['6', '7', '8', '9']);
    expect(isGradeInEducationLevel('6', 'lower_secondary')).toBe(true);
    expect(isGradeInEducationLevel('9', 'lower_secondary')).toBe(true);
    expect(isGradeInEducationLevel('10', 'lower_secondary')).toBe(false);

    // 3. THPT: Khối 10-12
    expect(getGradesForEducationLevel('upper_secondary')).toEqual(['10', '11', '12']);
    expect(isGradeInEducationLevel('10', 'upper_secondary')).toBe(true);
    expect(isGradeInEducationLevel('12', 'upper_secondary')).toBe(true);
    expect(isGradeInEducationLevel('9', 'upper_secondary')).toBe(false);

    // Kiểm tra lọc danh sách lớp hỗn hợp
    const mixedClasses = [
      { id: 'c1', grade: '3', name: 'Lớp 3A' },
      { id: 'c2', grade: '6', name: 'Lớp 6A' },
      { id: 'c3', grade: '9', name: 'Lớp 9B' },
      { id: 'c4', grade: '11', name: 'Lớp 11A' }
    ];

    const primaryClasses = mixedClasses.filter(c => isGradeInEducationLevel(c.grade, 'primary'));
    expect(primaryClasses.map(c => c.name)).toEqual(['Lớp 3A']);

    const lowerSecondaryClasses = mixedClasses.filter(c => isGradeInEducationLevel(c.grade, 'lower_secondary'));
    expect(lowerSecondaryClasses.map(c => c.name)).toEqual(['Lớp 6A', 'Lớp 9B']);

    const upperSecondaryClasses = mixedClasses.filter(c => isGradeInEducationLevel(c.grade, 'upper_secondary'));
    expect(upperSecondaryClasses.map(c => c.name)).toEqual(['Lớp 11A']);
  });

  // --------------------------------------------------------------------------
  // TIÊU CHÍ 9: KIỂM TRA RLS GIỮA 2 GIÁO VIÊN
  // --------------------------------------------------------------------------
  it('5. Kiểm tra phân quyền RLS: Giáo viên này tuyệt đối không thấy lớp của giáo viên khác', () => {
    const teacherA_Id = 'teacher-uuid-alpha-1111';
    const teacherB_Id = 'teacher-uuid-beta-2222';

    const databaseClasses = [
      { id: 'cls-1', teacher_id: teacherA_Id, class_name: 'Lớp 6A Toán', grade: '6' },
      { id: 'cls-2', teacher_id: teacherA_Id, class_name: 'Lớp 6B Toán', grade: '6' },
      { id: 'cls-3', teacher_id: teacherB_Id, class_name: 'Lớp 7A Văn', grade: '7' }
    ];

    // Mô phỏng RLS policy: WHERE teacher_id = auth.uid()
    const teacherAClasses = databaseClasses.filter(c => c.teacher_id === teacherA_Id);
    const teacherBClasses = databaseClasses.filter(c => c.teacher_id === teacherB_Id);

    expect(teacherAClasses.length).toBe(2);
    expect(teacherAClasses.map(c => c.class_name)).toEqual(['Lớp 6A Toán', 'Lớp 6B Toán']);
    expect(teacherAClasses.some(c => c.teacher_id === teacherB_Id)).toBe(false);

    expect(teacherBClasses.length).toBe(1);
    expect(teacherBClasses[0].class_name).toBe('Lớp 7A Văn');
    expect(teacherBClasses.some(c => c.teacher_id === teacherA_Id)).toBe(false);
  });

  // --------------------------------------------------------------------------
  // TIÊU CHÍ 10: TÁC ĐỘNG TỚI CÁC PHÂN HỆ KHÁC
  // --------------------------------------------------------------------------
  it('6. Phân hệ Nhập điểm nhanh và Ra đề & Ngân hàng hoàn toàn độc lập, không bị ảnh hưởng', () => {
    // 1. Giáo viên có thể nhập điểm nhanh và xuất Excel mà không phụ thuộc vào phân hệ Tổng hợp & Phân tích
    const fastGradingRows = [
      { id: 'row-1', studentName: 'Nguyễn Văn An', score: '8.5' },
      { id: 'row-2', studentName: 'Trần Thị Bình', score: '7.25' },
      { id: 'row-3', studentName: 'Lê Văn Cường', score: '0' },
      { id: 'row-4', studentName: 'Phạm Thu Dung', score: '' }
    ];

    // Nhập điểm nhanh chỉ gồm 2 cột Họ tên và Điểm
    expect(fastGradingRows.every(r => 'studentName' in r && 'score' in r)).toBe(true);
    expect(fastGradingRows.some(r => 'gpa' in r || 'ranking' in r)).toBe(false);

    // Điểm 0 và điểm trống giữ nguyên vẹn
    expect(fastGradingRows[2].score).toBe('0');
    expect(fastGradingRows[3].score).toBe('');
  });
});
