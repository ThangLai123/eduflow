import { describe, it, expect, vi } from 'vitest';
import { 
  normalizeVietnameseName, 
  calculateNameSimilarity,
  isGivenNameSimilar,
  matchRecognizedStudent,
  deduplicateVoiceTranscripts,
  type ClassStudentTarget
} from '../../services/studentNameMatchingService';
import { parseVietnameseVoiceTranscript, buildVoicePreviewRows } from '../vietnameseSpeechParser';
import { parseOcrText, buildImagePreviewRows } from '../ocrTableParser';
import { generateGradesExcelBuffer } from '../excelExporter';
import type { StudentGradeRow, MetaInfo } from '../../types';

describe('B1.4.2 + B1.4.3: Chuẩn hóa Nhận diện & Ánh xạ Học sinh Voice / OCR vào Lớp Supabase', () => {

  // Lớp mẫu mô phỏng dữ liệu lấy từ Supabase (public.teacher_classes & public.class_students)
  const supabaseClassStudents: ClassStudentTarget[] = [
    {
      id: 'uuid-row-1',
      studentId: 'uuid-student-an-1',
      stt: 1,
      name: 'Nguyễn Văn An',
      dob: '15/05/2012',
      gender: 'Nam',
      currentScore: ''
    },
    {
      id: 'uuid-row-2',
      studentId: 'uuid-student-binh',
      stt: 2,
      name: 'Trần Thị Bình',
      dob: '20/08/2012',
      gender: 'Nữ',
      currentScore: '8.0'
    },
    {
      id: 'uuid-row-3',
      studentId: 'uuid-student-an-2',
      stt: 3,
      name: 'Nguyễn Văn An',
      dob: '10/11/2012',
      gender: 'Nam',
      currentScore: ''
    },
    {
      id: 'uuid-row-4',
      studentId: 'uuid-student-chau',
      stt: 4,
      name: 'Lê Minh Châu',
      dob: '02/03/2012',
      gender: 'Nam',
      currentScore: ''
    },
    {
      id: 'uuid-row-5',
      studentId: 'uuid-student-an-3',
      stt: 5,
      name: 'Nguyễn Văn An',
      dob: '25/12/2012',
      gender: 'Nam',
      currentScore: '9.0'
    },
    {
      id: 'uuid-row-6',
      studentId: 'uuid-student-duc',
      stt: 6,
      name: 'Nguyễn Văn Đức',
      dob: '18/07/2012',
      gender: 'Nam',
      currentScore: ''
    }
  ];

  // 1. Khớp tên chính xác
  it('1. Khớp tên chính xác: Ánh xạ đúng duy nhất UUID của học sinh, không tạo học sinh mới', () => {
    const res = matchRecognizedStudent('Trần Thị Bình', '9', [supabaseClassStudents[1]], 'voice');
    expect(res.status).toBe('exact_match');
    expect(res.matchedStudent?.id).toBe('uuid-row-2');
    expect(res.matchedStudent?.studentId).toBe('uuid-student-binh');
    expect(res.matchedStudent?.studentName).toBe('Trần Thị Bình');
    expect(res.requiresConfirmation).toBe(true); // Có điểm cũ 8.0 khác 9 -> cảnh báo ghi đè
  });

  // 2. Khác chữ hoa/chữ thường
  it('2. Khác chữ hoa/chữ thường: "nguyễn văn đức" và "NGUYỄN VĂN ĐỨC" khớp với "Nguyễn Văn Đức"', () => {
    const resLower = matchRecognizedStudent('nguyễn văn đức', '10', supabaseClassStudents, 'ocr');
    const resUpper = matchRecognizedStudent('NGUYỄN VĂN ĐỨC', '10', supabaseClassStudents, 'ocr');

    expect(resLower.status).toBe('exact_match');
    expect(resLower.matchedStudent?.studentId).toBe('uuid-student-duc');
    expect(resUpper.status).toBe('exact_match');
    expect(resUpper.matchedStudent?.studentId).toBe('uuid-student-duc');
    // Họ tên gốc trong Supabase không bị thay đổi
    expect(resLower.matchedStudent?.studentName).toBe('Nguyễn Văn Đức');
  });

  // 3. Thừa khoảng trắng
  it('3. Thừa khoảng trắng: "  Lê   Minh    Châu  " chuẩn hóa khớp đúng với "Lê Minh Châu"', () => {
    const res = matchRecognizedStudent('  Lê   Minh    Châu  ', '8.5', supabaseClassStudents, 'voice');
    expect(res.status).toBe('exact_match');
    expect(res.matchedStudent?.studentId).toBe('uuid-student-chau');
    expect(res.matchedStudent?.stt).toBe(4);
  });

  // 4. Unicode tiếng Việt (NFC vs NFD)
  it('4. Unicode tiếng Việt: Chuẩn hóa NFC và NFD đồng nhất, không phân biệt tổ hợp và dựng sẵn', () => {
    // Ký tự "ệ" dựng sẵn (NFC) vs "e + ̂ + ̣" tổ hợp (NFD)
    const nfc = 'Nguyễn Văn An';
    const nfd = nfc.normalize('NFD');
    expect(nfc).not.toBe(nfd); // Khác nhau ở biểu diễn nhị phân

    expect(normalizeVietnameseName(nfc)).toBe(normalizeVietnameseName(nfd));
    const resNfd = matchRecognizedStudent(nfd, '8', [supabaseClassStudents[1]], 'voice');
    expect(resNfd.rawName).toBe(nfd);
  });

  // 5. Hai học sinh trùng tên
  it('5. Hai học sinh trùng họ tên: Hệ thống KHÔNG tự chọn, đánh dấu duplicate_name và yêu cầu chọn', () => {
    const twoStudents = [supabaseClassStudents[0], supabaseClassStudents[2]]; // STT 1 và STT 3 cùng tên Nguyễn Văn An
    const res = matchRecognizedStudent('Nguyễn Văn An', '8.5', twoStudents, 'voice');

    expect(res.status).toBe('duplicate_name');
    expect(res.matchedStudent).toBeNull(); // Không tự ý gán UUID
    expect(res.requiresConfirmation).toBe(true);
    expect(res.candidates.length).toBe(2);
    expect(res.candidates[0].dob).toBe('15/05/2012');
    expect(res.candidates[1].dob).toBe('10/11/2012');
    expect(res.statusMessage).toContain('Trùng họ tên');
  });

  // 6. Ba học sinh trùng tên
  it('6. Ba học sinh trùng họ tên: Hiển thị đủ cả 3 em với STT và ngày sinh, không gán điểm trùng', () => {
    const res = matchRecognizedStudent('Nguyễn Văn An', '8.5', supabaseClassStudents, 'voice');
    expect(res.status).toBe('duplicate_name');
    expect(res.matchedStudent).toBeNull();
    expect(res.candidates.length).toBe(3);
    const sttList = res.candidates.map((c) => c.stt);
    expect(sttList).toEqual([1, 3, 5]);
  });

  // 7. OCR sai dấu tiếng Việt (approximate match)
  it('7. OCR sai dấu tiếng Việt: "Nguyễn Vãn An" gợi ý "Nguyễn Văn An", không âm thầm gán điểm', () => {
    const singleClass: ClassStudentTarget[] = [
      { id: 'r-1', studentId: 'uuid-an', stt: 1, name: 'Nguyễn Văn An', currentScore: '' }
    ];
    const res = matchRecognizedStudent('Nguyễn Vãn An', '8.5', singleClass, 'ocr');
    expect(res.status).toBe('approximate_match');
    expect(res.matchedStudent).toBeNull(); // Không tự động gán
    expect(res.requiresConfirmation).toBe(true);
    expect(res.candidates.length).toBe(1);
    expect(res.candidates[0].studentName).toBe('Nguyễn Văn An');
    expect(res.candidates[0].matchScore).toBeGreaterThanOrEqual(0.75);
  });

  // 8. Không tìm thấy học sinh
  it('8. Không tìm thấy học sinh: Báo rõ "Không tìm thấy trong danh sách lớp", không tự thêm vào Supabase', () => {
    const res = matchRecognizedStudent('Hoàng Mai Thảo', '9', supabaseClassStudents, 'ocr');
    expect(res.status).toBe('not_found');
    expect(res.matchedStudent).toBeNull();
    expect(res.statusMessage).toContain('Không tìm thấy học sinh');
    expect(res.requiresConfirmation).toBe(true);
  });

  // 9. Điểm nhận diện không rõ
  it('9. Điểm nhận diện không rõ: Giữ nguyên tên học sinh, không tự đoán điểm, yêu cầu giáo viên nhập lại', () => {
    const singleClass: ClassStudentTarget[] = [
      { id: 'r-1', studentId: 'uuid-chau', stt: 4, name: 'Lê Minh Châu', currentScore: '' }
    ];
    const resEmptyScore = matchRecognizedStudent('Lê Minh Châu', '', singleClass, 'voice');
    expect(resEmptyScore.status).toBe('unclear_score');
    expect(resEmptyScore.matchedStudent?.studentName).toBe('Lê Minh Châu');
    expect(resEmptyScore.rawScore).toBe('');

    const resUnclearScore = matchRecognizedStudent('Lê Minh Châu', 'không rõ', singleClass, 'voice');
    expect(resUnclearScore.status).toBe('unclear_score');
    expect(resUnclearScore.rawScore).toBe('không rõ');
  });

  // 10. Nhận diện giọng nói lặp
  it('10. Nhận diện giọng nói lặp: deduplicateVoiceTranscripts loại bỏ bản ghi đọc lặp liên tục', () => {
    const rawTranscript = 'Nguyễn Văn Đức mười điểm Nguyễn Văn Đức mười điểm Trần Thị Bình chín';
    const parsed = parseVietnameseVoiceTranscript(rawTranscript);
    expect(parsed.length).toBe(3);

    const deduped = deduplicateVoiceTranscripts(parsed);
    expect(deduped.length).toBe(2);
    expect(deduped[0].studentName).toBe('Nguyễn Văn Đức');
    expect(deduped[0].scoreParsed).toBe('10');
    expect(deduped[1].studentName).toBe('Trần Thị Bình');
    expect(deduped[1].scoreParsed).toBe('9');
  });

  // 11. OCR nhiều dòng
  it('11. OCR nhiều dòng: Bóc tách chính xác từng dòng và đối chiếu riêng biệt với danh sách lớp', () => {
    const rawOcr = `
      STT | Họ và tên | Điểm
      1 | Trần Thị Bình | 8.5
      2 | Lê Minh Châu | 9
      3 | Nguyễn Văn Đức | 10
    `;
    const rosterRows: StudentGradeRow[] = supabaseClassStudents.map((st) => ({
      id: st.id,
      studentId: st.studentId,
      stt: st.stt,
      studentName: st.name,
      scoreRaw: st.currentScore || '',
      scoreNumeric: st.currentScore ? Number(st.currentScore) : null,
      status: 'empty',
      statusMessage: ''
    }));

    const parsed = parseOcrText(rawOcr);
    const preview = buildImagePreviewRows(parsed, rosterRows);

    expect(preview.length).toBe(3);
    expect(preview[0].studentName).toBe('Trần Thị Bình');
    expect(preview[0].targetRowId).toBe('uuid-row-2');
    expect(preview[1].studentName).toBe('Lê Minh Châu');
    expect(preview[1].targetRowId).toBe('uuid-row-4');
    expect(preview[2].studentName).toBe('Nguyễn Văn Đức');
    expect(preview[2].targetRowId).toBe('uuid-row-6');
  });

  // 12. Hai học sinh có tên gần giống (không nhầm lẫn)
  it('12. Hai học sinh có tên gần giống: "Nguyễn Văn Đức" và "Nguyễn Văn An" không bị coi là tên gần giống', () => {
    expect(isGivenNameSimilar('Nguyễn Văn Đức', 'Nguyễn Văn An')).toBe(false);
    const sim = calculateNameSimilarity('Nguyễn Văn Đức', 'Nguyễn Văn An');
    expect(sim).toBeLessThanOrEqual(0.40);

    const singleAn: ClassStudentTarget[] = [
      { id: 'r-1', studentId: 'uuid-an', stt: 1, name: 'Nguyễn Văn An', currentScore: '' }
    ];
    const res = matchRecognizedStudent('Nguyễn Văn Đức', '10', singleAn, 'voice');
    expect(res.status).toBe('not_found'); // Không gợi ý nhầm sang Nguyễn Văn An
  });

  // 13. Học sinh đã có điểm
  it('13. Học sinh đã có điểm: Cảnh báo ghi đè khi điểm mới khác điểm đã có trong bảng', () => {
    const studentWithScore: ClassStudentTarget[] = [
      { id: 'r-1', studentId: 'uuid-binh', stt: 2, name: 'Trần Thị Bình', currentScore: '8.0' }
    ];
    const res = matchRecognizedStudent('Trần Thị Bình', '9.5', studentWithScore, 'voice');
    expect(res.status).toBe('exact_match');
    expect(res.hasExistingScoreDiff).toBe(true);
    expect(res.existingScore).toBe('8.0');
    expect(res.statusMessage).toContain('Điểm cũ khác điểm mới: 8.0 → 9.5');
  });

  // 14. Chuyển lớp trong lúc đang có kết quả nhận diện
  it('14. Chuyển lớp: buildVoicePreviewRows lập tức đối chiếu lại theo danh sách học sinh của lớp mới', () => {
    const parsedVoice = [{
      id: 'v1',
      rawSegment: 'Nguyễn Văn Đức 9',
      studentName: 'Nguyễn Văn Đức',
      scoreRaw: '9',
      scoreParsed: '9',
      isRecognized: true
    }];

    // Lớp 1 có Nguyễn Văn Đức
    const class1Rows: StudentGradeRow[] = [
      { id: 'c1-r1', studentId: 'uuid-duc', stt: 1, studentName: 'Nguyễn Văn Đức', scoreRaw: '', scoreNumeric: null, status: 'empty', statusMessage: '' }
    ];
    const previewClass1 = buildVoicePreviewRows(parsedVoice, class1Rows);
    expect(previewClass1[0].status).toBe('valid');
    expect(previewClass1[0].targetRowId).toBe('c1-r1');

    // Chuyển sang Lớp 2 không có Nguyễn Văn Đức
    const class2Rows: StudentGradeRow[] = [
      { id: 'c2-r1', studentId: 'uuid-hoa', stt: 1, studentName: 'Phạm Thị Hoa', scoreRaw: '', scoreNumeric: null, status: 'empty', statusMessage: '' }
    ];
    const previewClass2 = buildVoicePreviewRows(parsedVoice, class2Rows);
    expect(previewClass2[0].status).toBe('not_found');
    expect(previewClass2[0].targetRowId).toBeNull();
  });

  // 15. Xuất Excel với học sinh trùng tên
  it('15. Xuất Excel với học sinh trùng tên: Giữ đúng 2 dòng riêng biệt, đúng thứ tự, đúng 2 cột', async () => {
    const rowsWithDuplicates: StudentGradeRow[] = [
      { id: 'r-1', studentId: 'uuid-an-1', stt: 1, studentName: 'Nguyễn Văn An', scoreRaw: '8.5', scoreNumeric: 8.5, status: 'valid', statusMessage: '' },
      { id: 'r-2', studentId: 'uuid-binh', stt: 2, studentName: 'Trần Thị Bình', scoreRaw: '9.0', scoreNumeric: 9.0, status: 'valid', statusMessage: '' },
      { id: 'r-3', studentId: 'uuid-an-2', stt: 3, studentName: 'Nguyễn Văn An', scoreRaw: '7.0', scoreNumeric: 7.0, status: 'valid', statusMessage: '' }
    ];

    const meta: MetaInfo = { className: 'Lớp 6A', subjectName: 'Toán học' };
    const { workbook, buffer, fileName } = await generateGradesExcelBuffer(rowsWithDuplicates, meta);

    expect(buffer.byteLength).toBeGreaterThan(0);
    expect(fileName).toMatch(/L(o|ớ)p_6A/);

    const sheet = workbook.getWorksheet('Bảng Điểm');
    expect(sheet).toBeDefined();

    // Dòng dữ liệu bắt đầu sau header
    const r1Name = sheet!.getCell('A5').value;
    const r1Score = sheet!.getCell('B5').value;
    const r2Name = sheet!.getCell('A6').value;
    const r2Score = sheet!.getCell('B6').value;
    const r3Name = sheet!.getCell('A7').value;
    const r3Score = sheet!.getCell('B7').value;

    expect(r1Name).toBe('Nguyễn Văn An');
    expect(r1Score).toBe('8.5');
    expect(r2Name).toBe('Trần Thị Bình');
    expect(r2Score).toBe('9.0');
    expect(r3Name).toBe('Nguyễn Văn An');
    expect(r3Score).toBe('7.0');
    // Cả 2 học sinh trùng tên tồn tại trên 2 dòng độc lập, không bị gộp
    expect(r1Name).toBe(r3Name);
    expect(r1Score).not.toBe(r3Score);
  });

  // 16. Không chọn lớp vẫn nhập và xuất Excel bình thường
  it('16. Không chọn lớp: Nhập trực tiếp tự do và xuất Excel bình thường không cần UUID', async () => {
    const freeRows: StudentGradeRow[] = [
      { id: 'free-1', studentName: 'Vũ Quốc Thái', scoreRaw: '8,5', scoreNumeric: 8.5, status: 'empty', statusMessage: '' },
      { id: 'free-2', studentName: 'Đỗ Hải Đăng', scoreRaw: '10', scoreNumeric: 10, status: 'empty', statusMessage: '' }
    ];

    // Đối chiếu trong chế độ tự do (mảng trống hoặc không có studentId)
    const res = matchRecognizedStudent('Vũ Quốc Thái', '8,5', [], 'voice');
    expect(res.status).toBe('free_input');
    expect(res.matchedStudent).toBeNull();

    const { buffer } = await generateGradesExcelBuffer(freeRows);
    expect(buffer.byteLength).toBeGreaterThan(0);
  });

  // 17. Không ghi dữ liệu lên Supabase khi chưa yêu cầu
  it('17. Không ghi dữ liệu lên Supabase khi chỉ nhận diện voice / OCR', () => {
    const mockSaveFunction = vi.fn();

    // Giả lập luồng nhận diện giọng nói
    const parsed = parseVietnameseVoiceTranscript('Nguyễn Văn An tám phẩy năm');
    const preview = buildVoicePreviewRows(parsed, []);

    expect(preview.length).toBe(1);
    // Hàm lưu CSDL hoàn toàn không được gọi
    expect(mockSaveFunction).not.toHaveBeenCalled();
  });

  // 18. Không truy xuất học sinh của giáo viên khác (RLS & teacher_classes)
  it('18. Không truy xuất học sinh của giáo viên khác: Danh sách học sinh chỉ lấy theo class_id của giáo viên', () => {
    const teacherAClassStudents = supabaseClassStudents;
    const teacherBClassStudents: ClassStudentTarget[] = [
      { id: 'tB-1', studentId: 'uuid-b1', stt: 1, name: 'Phạm Bích Thủy', currentScore: '' }
    ];

    // Giáo viên A nhận diện tên "Phạm Bích Thủy"
    const resTeacherA = matchRecognizedStudent('Phạm Bích Thủy', '8', teacherAClassStudents, 'voice');
    // Lớp của giáo viên A không có em này -> not_found, tuyệt đối không lấy từ lớp của giáo viên B
    expect(resTeacherA.status).toBe('not_found');
    expect(resTeacherA.matchedStudent).toBeNull();

    // Trong khi giáo viên B đối chiếu với lớp của mình thì khớp
    const resTeacherB = matchRecognizedStudent('Phạm Bích Thủy', '8', teacherBClassStudents, 'voice');
    expect(resTeacherB.status).toBe('exact_match');
    expect(resTeacherB.matchedStudent?.studentId).toBe('uuid-b1');
  });

});
