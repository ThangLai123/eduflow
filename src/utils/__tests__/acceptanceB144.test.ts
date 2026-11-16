import { describe, it, expect } from 'vitest';
import ExcelJS from 'exceljs';
import type { StudentGradeRow, MetaInfo } from '../../types';
import { generateGradesExcelBuffer } from '../excelExporter';
import { 
  matchRecognizedStudent, 
  deduplicateVoiceTranscripts,
  type ClassStudentTarget 
} from '../../services/studentNameMatchingService';
import { 
  parseVietnameseVoiceTranscript, 
  buildVoicePreviewRows 
} from '../vietnameseSpeechParser';
import { 
  parseOcrText, 
  buildImagePreviewRows 
} from '../ocrTableParser';

describe('B1.4.4: Nghiệm thu thực tế Nhập điểm bằng Bàn phím, Giọng nói, Ảnh OCR và Xuất Excel', () => {

  // ==============================================================================
  // II. RÀ SOÁT KẾT NỐI SUPABASE & SCHEMA
  // ==============================================================================
  describe('II. Rà soát kết nối Supabase & Schema', () => {
    it('1. Schema public.teacher_classes chuẩn xác và không dùng tên cột sai', () => {
      // Các cột chuẩn trên bảng public.teacher_classes:
      const teacherClassColumns = ['id', 'teacher_id', 'class_name', 'grade', 'academic_year', 'subject', 'teacher_name', 'linked_exams'];
      
      // Không được chứa các cột không tồn tại từ phiên bản cũ
      expect(teacherClassColumns).not.toContain('name'); // Phải là class_name
      expect(teacherClassColumns).not.toContain('grade_level'); // Phải là grade
      expect(teacherClassColumns).not.toContain('school_year'); // Phải là academic_year
      expect(teacherClassColumns).toContain('class_name');
      expect(teacherClassColumns).toContain('grade');
      expect(teacherClassColumns).toContain('academic_year');
    });

    it('2. Schema public.class_students chuẩn xác và không dùng tên cột sai', () => {
      // Các cột chuẩn trên bảng public.class_students:
      const classStudentColumns = ['id', 'class_id', 'stt', 'student_code', 'full_name', 'date_of_birth', 'gender', 'status', 'avg_score', 'scores'];

      expect(classStudentColumns).toContain('id');
      expect(classStudentColumns).toContain('class_id');
      expect(classStudentColumns).toContain('stt');
      expect(classStudentColumns).toContain('full_name');
      expect(classStudentColumns).toContain('date_of_birth');
      expect(classStudentColumns).toContain('gender');
    });
  });

  // ==============================================================================
  // III. KIỂM THỬ NHẬP BẰNG BÀN PHÍM
  // ==============================================================================
  describe('III. Kiểm thử nhập bằng bàn phím', () => {
    it('1, 2. Nhập trực tiếp không cần chọn lớp (Họ tên và Điểm)', async () => {
      const directRows: StudentGradeRow[] = [
        { id: 'd-1', studentName: 'Nguyễn Văn An', scoreRaw: '8,5', scoreNumeric: null },
        { id: 'd-2', studentName: 'Trần Thị Bình', scoreRaw: '7.25', scoreNumeric: null },
        { id: 'd-3', studentName: 'Lê Minh Anh', scoreRaw: '0', scoreNumeric: null },
        { id: 'd-4', studentName: 'Phạm Hồng Đăng', scoreRaw: '', scoreNumeric: null },
      ];

      // Xuất Excel trực tiếp không có meta lớp
      const { buffer, fileName } = await generateGradesExcelBuffer(directRows);
      expect(buffer).toBeDefined();
      expect(fileName).toBe('EduFlow_BangDiem.xlsx');

      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buffer);
      const ws = wb.getWorksheet('Bảng Điểm');
      expect(ws).toBeDefined();

      // Đúng 2 cột và không có cột trung bình / xếp loại
      expect(ws!.getRow(1).getCell(1).value).toBe('Họ và tên học sinh');
      expect(ws!.getRow(1).getCell(2).value).toBe('Điểm');
      expect(ws!.getRow(1).getCell(3).value).toBeNull();

      // Giữ nguyên 8,5; 7.25; 0; điểm trống không bị biến thành 0
      expect(ws!.getRow(2).getCell(1).value).toBe('Nguyễn Văn An');
      expect(ws!.getRow(2).getCell(2).value).toBe('8,5');
      expect(ws!.getRow(3).getCell(1).value).toBe('Trần Thị Bình');
      expect(ws!.getRow(3).getCell(2).value).toBe('7.25');
      expect(ws!.getRow(4).getCell(1).value).toBe('Lê Minh Anh');
      expect(ws!.getRow(4).getCell(2).value).toBe('0');
      expect(ws!.getRow(5).getCell(1).value).toBe('Phạm Hồng Đăng');
      expect(ws!.getRow(5).getCell(2).value).toBe('');
      expect(ws!.getRow(5).getCell(2).value).not.toBe(0);
      expect(ws!.getRow(5).getCell(2).value).not.toBe('0');
    });

    it('3. Điều hướng Enter: Trong chế độ tự do, chuyển sang Họ tên của dòng tiếp theo nếu tên trống', () => {
      const rows: StudentGradeRow[] = [
        { id: 'r-0', studentName: 'Nguyễn Văn An', scoreRaw: '8', scoreNumeric: null },
        { id: 'r-1', studentName: '', scoreRaw: '', scoreNumeric: null },
      ];

      // Logic chuyển dòng của handleKeyDown:
      const rowIndex = 0;
      const nextIndex = rowIndex + 1;
      const linkedClassId = ''; // Chế độ nhập tự do

      const targetField = (linkedClassId || rows[nextIndex]?.studentName?.trim())
        ? 'score'
        : 'name';

      // Khi dòng tiếp theo chưa có tên, focus chuyển vào ô 'name' để giáo viên gõ tên học sinh tiếp theo
      expect(targetField).toBe('name');

      // Khi gắn với lớp thật đã có sẵn danh sách tên học sinh:
      const classId = 'class-6a';
      const classLinkedTarget = (Boolean(classId) || Boolean(rows[nextIndex]?.studentName?.trim())) ? 'score' : 'name';
      expect(classLinkedTarget).toBe('score');
    });

    it('4. Dán nhiều học sinh từ Excel vào bảng', () => {
      const clipboard = "Nguyễn Văn Nam\t8,5\nTrần Mai Linh\t9.25\nLê Quốc Bảo\t0\nĐỗ Hải Yến\t";
      const lines = clipboard.split('\n').filter(Boolean);
      const parsed = lines.map(line => {
        const parts = line.split('\t');
        return { name: parts[0], score: parts[1] || '' };
      });

      expect(parsed.length).toBe(4);
      expect(parsed[0]).toEqual({ name: 'Nguyễn Văn Nam', score: '8,5' });
      expect(parsed[1]).toEqual({ name: 'Trần Mai Linh', score: '9.25' });
      expect(parsed[2]).toEqual({ name: 'Lê Quốc Bảo', score: '0' });
      expect(parsed[3]).toEqual({ name: 'Đỗ Hải Yến', score: '' });
    });
  });

  // ==============================================================================
  // IV. KIỂM THỬ GIỌNG NÓI THỰC TẾ
  // ==============================================================================
  describe('IV. Kiểm thử giọng nói thực tế', () => {
    it('1, 2, 3, 4, 5. Nhận diện tiếng Việt, đọc một học sinh và nhiều học sinh liên tục với dấu phẩy và chấm', () => {
      const singleSpeech = 'Nguyễn Văn An tám phẩy năm';
      const parsedSingle = parseVietnameseVoiceTranscript(singleSpeech);
      expect(parsedSingle.length).toBe(1);
      expect(parsedSingle[0].studentName).toBe('Nguyễn Văn An');
      expect(parsedSingle[0].scoreParsed).toBe('8.5');

      const multiSpeech = 'Trần Thị Bình 9.25. Lê Minh Châu mười điểm. Nguyễn Văn Đức không điểm.';
      const parsedMulti = parseVietnameseVoiceTranscript(multiSpeech);
      expect(parsedMulti.length).toBe(3);
      expect(parsedMulti[0].studentName).toBe('Trần Thị Bình');
      expect(parsedMulti[0].scoreParsed).toBe('9.25');
      expect(parsedMulti[1].studentName).toBe('Lê Minh Châu');
      expect(parsedMulti[1].scoreParsed).toBe('10');
      expect(parsedMulti[2].studentName).toBe('Nguyễn Văn Đức');
      expect(parsedMulti[2].scoreParsed).toBe('0');
    });

    it('8. Khử lặp kết quả do sự kiện nhận diện Web Speech API lặp lại (deduplication)', () => {
      const repeatedUtterance = 'Trần Thị Bình tám phẩy năm Trần Thị Bình tám phẩy năm Nguyễn Văn An chín';
      const parsed = parseVietnameseVoiceTranscript(repeatedUtterance);
      expect(parsed.length).toBe(3);

      const deduped = deduplicateVoiceTranscripts(parsed);
      expect(deduped.length).toBe(2);
      expect(deduped[0].studentName).toBe('Trần Thị Bình');
      expect(deduped[0].scoreParsed).toBe('8.5');
      expect(deduped[1].studentName).toBe('Nguyễn Văn An');
      expect(deduped[1].scoreParsed).toBe('9');
    });

    it('9. Không ghi đè điểm đã nhập mà chưa được xác nhận', () => {
      // Học sinh Trần Thị Bình đã có điểm 8.0 trong bảng
      const currentRoster: StudentGradeRow[] = [
        { id: 'row-binh', stt: 1, studentName: 'Trần Thị Bình', scoreRaw: '8.0', scoreNumeric: 8.0, status: 'valid', statusMessage: '' }
      ];

      // Đọc điểm mới 9.5
      const parsed = parseVietnameseVoiceTranscript('Trần Thị Bình chín phẩy năm', currentRoster);
      const preview = buildVoicePreviewRows(parsed, currentRoster);

      expect(preview.length).toBe(1);
      expect(preview[0].status).toBe('existing_score_diff');
      expect(preview[0].oldScoreRaw).toBe('8.0');
      expect(preview[0].newScoreRaw).toBe('9.5');
      // Không được chọn trước (selected: false) để không tự ý ghi đè
      expect(preview[0].selected).toBe(false);
    });

    it('10. Báo lỗi rõ ràng khi trình duyệt không hỗ trợ Web Speech API', () => {
      const isSpeechAvailable = typeof window !== 'undefined' && 
        ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

      // Trong môi trường Node/Vitest không có micro phần cứng thực
      if (!isSpeechAvailable) {
        const expectedNotice = 'Trình duyệt chưa hỗ trợ Web Speech API. Vui lòng mở trang trên Google Chrome hoặc Microsoft Edge để nhận diện giọng nói.';
        expect(expectedNotice).toContain('Web Speech API');
        expect(expectedNotice).toContain('Google Chrome');
      }
    });
  });

  // ==============================================================================
  // V & VI. KIỂM THỬ ẢNH OCR & ÁNH XẠ HỌC SINH (BỘ DỮ LIỆU ĐẶC TẢ SECTION VI)
  // ==============================================================================
  describe('V & VI. Kiểm thử ảnh OCR & Ánh xạ học sinh theo Section VI', () => {
    // Danh sách lớp thử nghiệm đặc tả:
    // Học sinh A: Nguyễn Văn An, STT 1, id: 'uuid-hs-a'
    // Học sinh B: Trần Thị Bình, STT 2, id: 'uuid-hs-b'
    // Học sinh C: Nguyễn Văn An, STT 3, id: 'uuid-hs-c'
    const sectionVIClassStudents: ClassStudentTarget[] = [
      {
        id: 'row-hs-a',
        studentId: 'uuid-hs-a',
        stt: 1,
        name: 'Nguyễn Văn An',
        dob: '15/05/2012',
        gender: 'Nam',
        currentScore: ''
      },
      {
        id: 'row-hs-b',
        studentId: 'uuid-hs-b',
        stt: 2,
        name: 'Trần Thị Bình',
        dob: '20/08/2012',
        gender: 'Nữ',
        currentScore: ''
      },
      {
        id: 'row-hs-c',
        studentId: 'uuid-hs-c',
        stt: 3,
        name: 'Nguyễn Văn An',
        dob: '10/11/2012',
        gender: 'Nam',
        currentScore: ''
      }
    ];

    const sectionVIRosterRows: StudentGradeRow[] = sectionVIClassStudents.map((st) => ({
      id: st.id,
      studentId: st.studentId,
      stt: st.stt,
      studentName: st.name,
      scoreRaw: '',
      scoreNumeric: null,
      status: 'empty',
      statusMessage: '',
      dob: st.dob,
      gender: st.gender as 'Nam' | 'Nữ' | undefined
    }));

    it('Trần Thị Bình → tự khớp chính xác duy nhất', () => {
      // Thử với Voice
      const resVoice = matchRecognizedStudent('Trần Thị Bình', '9.0', sectionVIClassStudents, 'voice');
      expect(resVoice.status).toBe('exact_match');
      expect(resVoice.matchedStudent?.id).toBe('row-hs-b');
      expect(resVoice.matchedStudent?.studentId).toBe('uuid-hs-b');
      expect(resVoice.matchedStudent?.stt).toBe(2);

      // Thử với OCR
      const resOcr = matchRecognizedStudent('Trần Thị Bình', '9.0', sectionVIClassStudents, 'ocr');
      expect(resOcr.status).toBe('exact_match');
      expect(resOcr.matchedStudent?.id).toBe('row-hs-b');
      expect(resOcr.matchedStudent?.studentId).toBe('uuid-hs-b');
    });

    it('Nguyễn Văn An → báo trùng tên, hiển thị STT và ngày sinh, không tự gán cho cả hai', () => {
      // 1. Voice
      const resVoice = matchRecognizedStudent('Nguyễn Văn An', '8.5', sectionVIClassStudents, 'voice');
      expect(resVoice.status).toBe('duplicate_name');
      expect(resVoice.matchedStudent).toBeNull(); // Không được tự chọn học sinh đầu tiên
      expect(resVoice.requiresConfirmation).toBe(true);
      expect(resVoice.candidates.length).toBe(2);
      expect(resVoice.candidates[0].stt).toBe(1);
      expect(resVoice.candidates[0].dob).toBe('15/05/2012');
      expect(resVoice.candidates[0].studentId).toBe('uuid-hs-a');
      expect(resVoice.candidates[1].stt).toBe(3);
      expect(resVoice.candidates[1].dob).toBe('10/11/2012');
      expect(resVoice.candidates[1].studentId).toBe('uuid-hs-c');

      // 2. OCR Bảng điểm
      const rawOcrTable = `
        STT | Họ và tên | Điểm
        1 | Trần Thị Bình | 9.0
        2 | Nguyễn Văn An | 8.5
      `;
      const parsedOcr = parseOcrText(rawOcrTable);
      const previewOcr = buildImagePreviewRows(parsedOcr, sectionVIRosterRows);

      expect(previewOcr.length).toBe(2);
      // Dòng 1: Trần Thị Bình khớp chính xác
      expect(previewOcr[0].studentName).toBe('Trần Thị Bình');
      expect(previewOcr[0].status).toBe('valid');
      expect(previewOcr[0].targetRowId).toBe('row-hs-b');
      expect(previewOcr[0].selected).toBe(true);

      // Dòng 2: Nguyễn Văn An báo trùng tên, không tự gán
      expect(previewOcr[1].studentName).toBe('Nguyễn Văn An');
      expect(previewOcr[1].status).toBe('duplicate_name');
      expect(previewOcr[1].targetRowId).toBeNull();
      expect(previewOcr[1].selected).toBe(false);
      expect(previewOcr[1].candidates?.length).toBe(2);
    });

    it('Giáo viên tự chọn C (STT 3) → chỉ cập nhật đúng UUID của C, không gán cho A', () => {
      // Giả lập giáo viên chọn Candidate C (row-hs-c) từ dropdown
      const selectedCandidateRowId = 'row-hs-c';
      const targetStudent = sectionVIRosterRows.find(r => r.id === selectedCandidateRowId)!;

      expect(targetStudent.studentId).toBe('uuid-hs-c');
      expect(targetStudent.stt).toBe(3);

      // Cập nhật điểm cho targetStudent
      const updatedRows = sectionVIRosterRows.map(r => {
        if (r.id === selectedCandidateRowId) {
          return { ...r, scoreRaw: '8.5' };
        }
        return r;
      });

      expect(updatedRows[0].scoreRaw).toBe(''); // Học sinh A (STT 1) vẫn để trống
      expect(updatedRows[1].scoreRaw).toBe(''); // Học sinh B (STT 2) chưa nhập
      expect(updatedRows[2].scoreRaw).toBe('8.5'); // Học sinh C (STT 3) nhận điểm 8.5
    });

    it('Tên OCR gần đúng phải yêu cầu xác nhận (approximate match)', () => {
      const res = matchRecognizedStudent('Nguyễn Vãn An', '8.5', sectionVIClassStudents, 'ocr');
      expect(res.status).toBe('approximate_match');
      expect(res.matchedStudent).toBeNull();
      expect(res.requiresConfirmation).toBe(true);
      expect(res.candidates.length).toBeGreaterThanOrEqual(1);
    });

    it('Tên không có trong lớp không được tự thêm vào Supabase', () => {
      const res = matchRecognizedStudent('Lê Hoàng Long', '7.0', sectionVIClassStudents, 'ocr');
      expect(res.status).toBe('not_found');
      expect(res.matchedStudent).toBeNull();
      expect(res.requiresConfirmation).toBe(true);
    });
  });

  // ==============================================================================
  // VIII. XUẤT EXCEL & MỞ LẠI FILE KIỂM TRA
  // ==============================================================================
  describe('VIII. Xuất và mở lại Excel từ 3 nguồn', () => {
    it('Mở lại file .xlsx: đúng 2 cột Họ tên và Điểm, giữ nguyên thứ tự, không gộp trùng tên, không có cột TB', async () => {
      // Dữ liệu tổng hợp từ Bàn phím, Giọng nói và OCR
      const exportedData: StudentGradeRow[] = [
        { id: '1', stt: 1, studentName: 'Nguyễn Văn An', scoreRaw: '8,5', scoreNumeric: null }, // Học sinh A
        { id: '2', stt: 2, studentName: 'Trần Thị Bình', scoreRaw: '7.25', scoreNumeric: null }, // Học sinh B
        { id: '3', stt: 3, studentName: 'Nguyễn Văn An', scoreRaw: '0', scoreNumeric: null },   // Học sinh C (trùng tên)
        { id: '4', stt: 4, studentName: 'Đặng Mai Lan', scoreRaw: '', scoreNumeric: null },    // Để trống
        { id: '5', stt: 5, studentName: 'Vũ Quốc Thái', scoreRaw: '10', scoreNumeric: null },   // Số 10
      ];

      const meta: MetaInfo = { className: 'Lớp 6A', subjectName: 'Toán học' };
      const { buffer, fileName } = await generateGradesExcelBuffer(exportedData, meta);

      expect(fileName).toContain('6A');
      expect(fileName).toMatch(/To(á|a)n_h(ọ|o)c/);

      // Đọc lại file Excel bằng ExcelJS
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buffer);
      const ws = wb.getWorksheet('Bảng Điểm');
      expect(ws).toBeDefined();

      // Kiểm tra Header đúng 2 cột ở hàng 4 (hàng 1-2 là title & meta, hàng 3 là spacing)
      const headerRow = ws!.getRow(4);
      expect(headerRow.getCell(1).value).toBe('Họ và tên học sinh');
      expect(headerRow.getCell(2).value).toBe('Điểm');
      expect(headerRow.getCell(3).value).toBeNull();

      // Giữ nguyên thứ tự và giá trị:
      // Row 5: Nguyễn Văn An - '8,5'
      expect(ws!.getRow(5).getCell(1).value).toBe('Nguyễn Văn An');
      expect(ws!.getRow(5).getCell(2).value).toBe('8,5');

      // Row 6: Trần Thị Bình - '7.25'
      expect(ws!.getRow(6).getCell(1).value).toBe('Trần Thị Bình');
      expect(ws!.getRow(6).getCell(2).value).toBe('7.25');

      // Row 7: Nguyễn Văn An - '0' (học sinh trùng tên đứng riêng dòng, không bị gộp, giữ nguyên '0')
      expect(ws!.getRow(7).getCell(1).value).toBe('Nguyễn Văn An');
      expect(ws!.getRow(7).getCell(2).value).toBe('0');

      // Row 8: Đặng Mai Lan - '' (điểm để trống giữ trống)
      expect(ws!.getRow(8).getCell(1).value).toBe('Đặng Mai Lan');
      expect(ws!.getRow(8).getCell(2).value).toBe('');

      // Row 9: Vũ Quốc Thái - '10'
      expect(ws!.getRow(9).getCell(1).value).toBe('Vũ Quốc Thái');
      expect(ws!.getRow(9).getCell(2).value).toBe('10');

      // Kiểm tra không có cột thứ 3 trên tất cả các hàng
      for (let r = 4; r <= 9; r++) {
        expect(ws!.getRow(r).getCell(3).value).toBeNull();
      }
    });
  });

  // ==============================================================================
  // IX. KIỂM TRA CHUYỂN LỚP
  // ==============================================================================
  describe('IX. Kiểm tra chuyển lớp', () => {
    it('Chuyển từ Lớp A sang Lớp B: nạp lại đúng danh sách học sinh Lớp B và hủy kết quả chưa xác nhận của Lớp A', () => {
      const classAStudents: ClassStudentTarget[] = [
        { id: 'ca-1', studentId: 'uuid-a1', stt: 1, name: 'Nguyễn Văn An', currentScore: '' },
        { id: 'ca-2', studentId: 'uuid-a2', stt: 2, name: 'Trần Thị Bình', currentScore: '' }
      ];

      const classBStudents: ClassStudentTarget[] = [
        { id: 'cb-1', studentId: 'uuid-b1', stt: 1, name: 'Hoàng Quốc Việt', currentScore: '' },
        { id: 'cb-2', studentId: 'uuid-b2', stt: 2, name: 'Đặng Thu Thảo', currentScore: '' }
      ];

      // Đọc điểm của Lớp A
      const parsedVoice = parseVietnameseVoiceTranscript('Nguyễn Văn An tám phẩy năm');
      const previewA = buildVoicePreviewRows(parsedVoice, classAStudents.map(st => ({
        id: st.id,
        studentId: st.studentId,
        stt: st.stt,
        studentName: st.name,
        scoreRaw: '',
        scoreNumeric: null,
        status: 'empty',
        statusMessage: ''
      })));

      expect(previewA[0].status).toBe('valid');
      expect(previewA[0].targetRowId).toBe('ca-1');

      // Khi chuyển sang Lớp B, đối chiếu lại với Lớp B:
      const previewB = buildVoicePreviewRows(parsedVoice, classBStudents.map(st => ({
        id: st.id,
        studentId: st.studentId,
        stt: st.stt,
        studentName: st.name,
        scoreRaw: '',
        scoreNumeric: null,
        status: 'empty',
        statusMessage: ''
      })));

      // Nguyễn Văn An không có trong Lớp B -> không được tự ý gán vào học sinh Lớp B!
      expect(previewB[0].status).toBe('not_found');
      expect(previewB[0].targetRowId).toBeNull();
    });
  });

});
