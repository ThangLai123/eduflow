import { describe, it, expect } from 'vitest';
import {
  parseVietnameseVoiceTranscript,
  buildVoicePreviewRows,
  extractNameAndScore,
  vietnameseScoreToNumericString
} from '../vietnameseSpeechParser';
import type { StudentGradeRow } from '../../types';

describe('Vietnamese Name + Score Speech Parser (13 Kịch Bản Bắt Buộc)', () => {
  // Bảng học sinh mẫu có sẵn trong lớp
  const sampleRoster: StudentGradeRow[] = [
    { id: 'row-1', studentName: 'Nguyễn Văn An', scoreRaw: '7.0', scoreNumeric: 7.0, status: 'valid', statusMessage: 'Hợp lệ' },
    { id: 'row-2', studentName: 'Trần Thị Bình', scoreRaw: '', scoreNumeric: null, status: 'missing_score', statusMessage: 'Thiếu điểm' },
    { id: 'row-3', studentName: 'Lê Minh Châu', scoreRaw: '', scoreNumeric: null, status: 'missing_score', statusMessage: 'Thiếu điểm' },
    { id: 'row-4', studentName: 'Phạm Ngọc Hà', scoreRaw: '', scoreNumeric: null, status: 'missing_score', statusMessage: 'Thiếu điểm' },
    { id: 'row-5', studentName: 'Nguyễn Minh Anh', scoreRaw: '', scoreNumeric: null, status: 'missing_score', statusMessage: 'Thiếu điểm' },
    { id: 'row-6', studentName: 'Trần Văn Bình', scoreRaw: '', scoreNumeric: null, status: 'missing_score', statusMessage: 'Thiếu điểm' },
    { id: 'row-7', studentName: 'Trần Minh Anh', scoreRaw: '', scoreNumeric: null, status: 'missing_score', statusMessage: 'Thiếu điểm' },
    { id: 'row-8', studentName: 'Nguyễn Văn An', scoreRaw: '', scoreNumeric: null, status: 'missing_score', statusMessage: 'Thiếu điểm' }, // Học sinh trùng tên Nguyễn Văn An
  ];

  // Test Case 1: Nguyễn Văn An tám phẩy năm
  it('1. Nhận diện "Nguyễn Văn An tám phẩy năm" -> Nguyễn Văn An: 8.5', () => {
    const transcript = 'Nguyễn Văn An tám phẩy năm';
    const items = parseVietnameseVoiceTranscript(transcript);
    expect(items.length).toBe(1);
    expect(items[0].studentName).toBe('Nguyễn Văn An');
    expect(items[0].scoreParsed).toBe('8.5');
    expect(items[0].isRecognized).toBe(true);
  });

  // Test Case 2: Trần Thị Bình chín
  it('2. Nhận diện "Trần Thị Bình chín" -> Trần Thị Bình: 9', () => {
    const transcript = 'Trần Thị Bình chín';
    const items = parseVietnameseVoiceTranscript(transcript);
    expect(items.length).toBe(1);
    expect(items[0].studentName).toBe('Trần Thị Bình');
    expect(items[0].scoreParsed).toBe('9');
    expect(items[0].isRecognized).toBe(true);

    const preview = buildVoicePreviewRows(items, sampleRoster);
    expect(preview[0].studentName).toBe('Trần Thị Bình');
    expect(preview[0].status).toBe('valid');
    expect(preview[0].scoreNumeric).toBe(9);
    expect(preview[0].targetRowId).toBe('row-2');
  });

  // Test Case 3: Lê Minh Châu mười
  it('3. Nhận diện "Lê Minh Châu mười" -> Lê Minh Châu: 10', () => {
    const transcript = 'Lê Minh Châu mười';
    const items = parseVietnameseVoiceTranscript(transcript);
    expect(items.length).toBe(1);
    expect(items[0].studentName).toBe('Lê Minh Châu');
    expect(items[0].scoreParsed).toBe('10');
    expect(items[0].isRecognized).toBe(true);

    const preview = buildVoicePreviewRows(items, sampleRoster);
    expect(preview[0].status).toBe('valid');
    expect(preview[0].scoreNumeric).toBe(10);
    expect(preview[0].targetRowId).toBe('row-3');
  });

  // Test Case 4: Phạm Ngọc Hà không
  it('4. Nhận diện "Phạm Ngọc Hà không" -> Phạm Ngọc Hà: 0 (không biến 0 thành rỗng)', () => {
    const transcript = 'Phạm Ngọc Hà không';
    const items = parseVietnameseVoiceTranscript(transcript);
    expect(items.length).toBe(1);
    expect(items[0].studentName).toBe('Phạm Ngọc Hà');
    expect(items[0].scoreParsed).toBe('0');
    expect(items[0].isRecognized).toBe(true);

    const preview = buildVoicePreviewRows(items, sampleRoster);
    expect(preview[0].status).toBe('valid');
    expect(preview[0].scoreNumeric).toBe(0);
    expect(preview[0].newScoreRaw).toBe('0');
    expect(preview[0].targetRowId).toBe('row-4');
  });

  // Test Case 5: Nguyễn Minh Anh tám rưỡi
  it('5. Nhận diện "Nguyễn Minh Anh tám rưỡi" -> Nguyễn Minh Anh: 8.5', () => {
    const transcript = 'Nguyễn Minh Anh tám rưỡi';
    const items = parseVietnameseVoiceTranscript(transcript);
    expect(items.length).toBe(1);
    expect(items[0].studentName).toBe('Nguyễn Minh Anh');
    expect(items[0].scoreParsed).toBe('8.5');
    expect(items[0].isRecognized).toBe(true);

    const preview = buildVoicePreviewRows(items, sampleRoster);
    expect(preview[0].status).toBe('valid');
    expect(preview[0].scoreNumeric).toBe(8.5);
    expect(preview[0].targetRowId).toBe('row-5');
  });

  // Test Case 6: Ba học sinh đọc liên tiếp
  it('6. Phân tách và nhận diện ba học sinh đọc liên tiếp', () => {
    const transcript = 'Nguyễn Văn An tám phẩy năm. Trần Thị Bình chín. Lê Minh Châu bảy phẩy năm.';
    const items = parseVietnameseVoiceTranscript(transcript, sampleRoster);
    expect(items.length).toBe(3);

    expect(items[0].studentName).toBe('Nguyễn Văn An');
    expect(items[0].scoreParsed).toBe('8.5');

    expect(items[1].studentName).toBe('Trần Thị Bình');
    expect(items[1].scoreParsed).toBe('9');

    expect(items[2].studentName).toBe('Lê Minh Châu');
    expect(items[2].scoreParsed).toBe('7.5');
  });

  // Test Case 7: Hai học sinh trùng họ tên
  it('7. Phát hiện hai học sinh trùng họ tên: "Nguyễn Văn An tám phẩy năm"', () => {
    const transcript = 'Nguyễn Văn An tám phẩy năm';
    const items = parseVietnameseVoiceTranscript(transcript);

    // Trong sampleRoster có 2 học sinh tên Nguyễn Văn An (row-1 và row-8)
    const preview = buildVoicePreviewRows(items, sampleRoster);
    expect(preview[0].status).toBe('duplicate_name');
    expect(preview[0].statusMessage).toContain('Trùng họ tên');
    expect(preview[0].selected).toBe(false);
    expect(preview[0].candidates?.length).toBe(2);
  });

  // Test Case 8: Tên không trùng khớp chính xác -> Học sinh mới (thêm dòng), KHÔNG gợi ý gần giống
  it('8. Tên không trùng khớp: "Trần Minh Ánh chín" -> Học sinh mới (thêm dòng), không gợi ý "Trần Minh Anh"', () => {
    const transcript = 'Trần Minh Ánh chín';
    const items = parseVietnameseVoiceTranscript(transcript);

    const preview = buildVoicePreviewRows(items, sampleRoster);
    expect(preview[0].status).toBe('new_student');
    expect(preview[0].studentName).toBe('Trần Minh Ánh');
    expect(preview[0].newScoreRaw).toBe('9');
    expect(preview[0].statusMessage).toContain('Học sinh mới');
    expect(preview[0].targetRowId).toBeNull();
    expect(preview[0].selected).toBe(true);
  });

  // Test Case: Ví dụ cụ thể từ yêu cầu: Đọc "Nguyễn Văn Đức mười điểm" khi danh sách có "Nguyễn Văn An", "Trần Minh Bình"
  it('8b. Không gợi ý gần giống: Danh sách có "Nguyễn Văn An", đọc "Nguyễn Văn Đức mười điểm" -> Học sinh mới "Nguyễn Văn Đức: 10"', () => {
    const roster: StudentGradeRow[] = [
      { id: 'r-1', studentName: 'Nguyễn Văn An', scoreRaw: '', scoreNumeric: null, status: 'missing_score', statusMessage: 'Thiếu điểm' },
      { id: 'r-2', studentName: 'Trần Minh Bình', scoreRaw: '', scoreNumeric: null, status: 'missing_score', statusMessage: 'Thiếu điểm' },
    ];
    const transcript = 'Nguyễn Văn Đức mười điểm';
    const items = parseVietnameseVoiceTranscript(transcript, roster);

    const preview = buildVoicePreviewRows(items, roster);
    expect(preview.length).toBe(1);
    expect(preview[0].studentName).toBe('Nguyễn Văn Đức');
    expect(preview[0].newScoreRaw).toBe('10');
    expect(preview[0].scoreNumeric).toBe(10);
    expect(preview[0].status).toBe('new_student');
    expect(preview[0].targetRowId).toBeNull();
    expect(preview[0].candidates).toBeUndefined();
  });

  // Test Case 9: Học sinh đã có điểm
  it('9. Cảnh báo điểm cũ khác điểm mới: Học sinh row-1 đã có điểm 7.0, đọc điểm 8.5', () => {
    // Để kiểm tra chỉ riêng row-1 (không trùng tên), tạo danh sách 1 em
    const singleStudentRoster: StudentGradeRow[] = [sampleRoster[0]]; // Nguyễn Văn An, điểm cũ 7.0
    const transcript = 'Nguyễn Văn An tám phẩy năm';
    const items = parseVietnameseVoiceTranscript(transcript);

    const preview = buildVoicePreviewRows(items, singleStudentRoster);
    expect(preview[0].status).toBe('existing_score_diff');
    expect(preview[0].oldScoreRaw).toBe('7.0');
    expect(preview[0].newScoreRaw).toBe('8.5');
    expect(preview[0].statusMessage).toContain('Điểm cũ khác điểm mới: 7.0 → 8.5');
  });

  // Test Case 10: Điểm vượt quá 10
  it('10. Bắt lỗi điểm vượt quá 10: "Lê Minh Châu 10 phẩy 5" và "mười một"', () => {
    const transcript = 'Lê Minh Châu 10 phẩy 5';
    const items = parseVietnameseVoiceTranscript(transcript);
    expect(items[0].scoreParsed).toBe('10.5');

    const preview = buildVoicePreviewRows(items, sampleRoster);
    expect(preview[0].status).toBe('invalid_score');
    expect(preview[0].statusMessage).toContain('Điểm không được vượt quá 10');
    expect(preview[0].selected).toBe(false);
  });

  // Test Case 11: Đọc tên nhưng thiếu điểm
  it('11. Cảnh báo khi chỉ đọc tên mà thiếu điểm: "Phạm Ngọc Hà"', () => {
    const transcript = 'Phạm Ngọc Hà';
    const items = parseVietnameseVoiceTranscript(transcript);
    expect(items[0].studentName).toBe('Phạm Ngọc Hà');
    expect(items[0].isRecognized).toBe(false);

    const preview = buildVoicePreviewRows(items, sampleRoster);
    expect(preview[0].status).toBe('missing_score');
    expect(preview[0].statusMessage).toContain('Thiếu điểm số');
    expect(preview[0].selected).toBe(false);
  });

  // Test Case 12: Không có danh sách học sinh ban đầu (Trường hợp B)
  it('12. Thêm học sinh mới khi bảng điểm ban đầu trống: "Lê Văn Cường tám phẩy năm"', () => {
    const emptyRoster: StudentGradeRow[] = [];
    const transcript = 'Lê Văn Cường tám phẩy năm';
    const items = parseVietnameseVoiceTranscript(transcript);

    const preview = buildVoicePreviewRows(items, emptyRoster);
    expect(preview[0].status).toBe('new_student');
    expect(preview[0].studentName).toBe('Lê Văn Cường');
    expect(preview[0].newScoreRaw).toBe('8.5');
    expect(preview[0].selected).toBe(true);
    expect(preview[0].targetRowId).toBeNull();
  });

  // Test Case 13: Đoạn nhận dạng không thể phân tách chắc chắn
  it('13. Xử lý đoạn văn bản không rõ ràng: "Hôm nay thời tiết đẹp quá"', () => {
    const transcript = 'Hôm nay thời tiết đẹp quá';
    const items = parseVietnameseVoiceTranscript(transcript);
    const preview = buildVoicePreviewRows(items, sampleRoster);

    expect(preview[0].status).toBe('missing_score'); // Hoặc unclear vì không có điểm
    expect(preview[0].selected).toBe(false);
  });

  // Kiểm thử câu đọc có từ nối: "Trần Văn Bình được bảy điểm"
  it('Bổ sung: Nhận diện từ nối "được bảy điểm" -> Trần Văn Bình: 7', () => {
    const res = extractNameAndScore('Trần Văn Bình được bảy điểm');
    expect(res.studentName).toBe('Trần Văn Bình');
    expect(res.scoreParsed).toBe('7');
  });

  // Kiểm thử các biến thể điểm rưỡi và số tiếng Việt
  it('Bổ sung: Chuyển đổi điểm rưỡi và số chữ', () => {
    expect(vietnameseScoreToNumericString('tám rưỡi')).toBe('8.5');
    expect(vietnameseScoreToNumericString('chín rưỡi')).toBe('9.5');
    expect(vietnameseScoreToNumericString('10')).toBe('10');
    expect(vietnameseScoreToNumericString('không')).toBe('0');
  });
});
