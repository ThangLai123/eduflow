import { describe, it, expect } from 'vitest';
import {
  parseOcrText,
  buildImagePreviewRows,
  parseSingleOcrLine,
  isBoilerplateLine,
  isTableHeaderLine
} from '../ocrTableParser';
import type { StudentGradeRow } from '../../types';

describe('OCR Table Parser & Matching Engine (14 Kịch Bản Bắt Buộc)', () => {
  // Danh sách học sinh mẫu trong lớp
  const sampleRoster: StudentGradeRow[] = [
    { id: 'row-1', studentName: 'Nguyễn Văn An', scoreRaw: '7.0', scoreNumeric: 7.0, status: 'valid', statusMessage: 'Hợp lệ' },
    { id: 'row-2', studentName: 'Trần Thị Bình', scoreRaw: '', scoreNumeric: null, status: 'missing_score', statusMessage: 'Thiếu điểm' },
    { id: 'row-3', studentName: 'Lê Minh Châu', scoreRaw: '', scoreNumeric: null, status: 'missing_score', statusMessage: 'Thiếu điểm' },
    { id: 'row-4', studentName: 'Phạm Ngọc Hà', scoreRaw: '', scoreNumeric: null, status: 'missing_score', statusMessage: 'Thiếu điểm' },
    { id: 'row-5', studentName: 'Nguyễn Văn An', scoreRaw: '', scoreNumeric: null, status: 'missing_score', statusMessage: 'Thiếu điểm' }, // Trùng họ tên với row-1
  ];

  // 1. Bảng có STT, tên, điểm
  it('1. Bảng có STT, họ tên và điểm số: "1 | Nguyễn Văn An | 8,5"', () => {
    const rawOcr = `
      STT | Họ và tên | Điểm
      1 | Nguyễn Văn An | 8,5
      2 | Trần Thị Bình | 9
      3 | Lê Minh Châu | 7.5
    `;
    const parsed = parseOcrText(rawOcr);
    expect(parsed.items.length).toBe(3);

    // Dòng 1: STT 1, Nguyễn Văn An, Điểm 8,5
    expect(parsed.items[0].stt).toBe(1);
    expect(parsed.items[0].studentName).toBe('Nguyễn Văn An');
    expect(parsed.items[0].scores).toEqual(['8,5']);

    // Dòng 2: STT 2, Trần Thị Bình, Điểm 9
    expect(parsed.items[1].stt).toBe(2);
    expect(parsed.items[1].studentName).toBe('Trần Thị Bình');
    expect(parsed.items[1].scores).toEqual(['9']);

    // Dòng 3: STT 3, Lê Minh Châu, Điểm 7.5
    expect(parsed.items[2].stt).toBe(3);
    expect(parsed.items[2].studentName).toBe('Lê Minh Châu');
    expect(parsed.items[2].scores).toEqual(['7.5']);
  });

  // 2. Bảng chỉ có tên và điểm (không có STT)
  it('2. Bảng chỉ có họ tên và điểm số (không có STT)', () => {
    const rawOcr = `
      Họ và tên | Điểm
      Nguyễn Văn An | 8.5
      Trần Thị Bình | 9
      Lê Minh Châu | 10
    `;
    const parsed = parseOcrText(rawOcr);
    expect(parsed.items.length).toBe(3);

    expect(parsed.items[0].stt).toBeNull();
    expect(parsed.items[0].studentName).toBe('Nguyễn Văn An');
    expect(parsed.items[0].scores).toEqual(['8.5']);

    expect(parsed.items[1].stt).toBeNull();
    expect(parsed.items[1].studentName).toBe('Trần Thị Bình');
    expect(parsed.items[1].scores).toEqual(['9']);
  });

  // 3. Điểm 0 (không bị nhầm thành rỗng)
  it('3. Nhận diện điểm 0 chính xác, không biến thành rỗng', () => {
    const rawOcr = '1 | Trần Thị Bình | 0';
    const parsed = parseOcrText(rawOcr);
    expect(parsed.items[0].scores[0]).toBe('0');

    // Đối chiếu với danh sách không trùng tên (row-2 Trần Thị Bình chưa có điểm)
    const preview = buildImagePreviewRows(parsed, sampleRoster);
    expect(preview[0].status).toBe('valid');
    expect(preview[0].scoreNumeric).toBe(0);
    expect(preview[0].newScoreRaw).toBe('0');
    expect(preview[0].selected).toBe(true);
  });

  // 4. Điểm 10
  it('4. Nhận diện điểm 10 chính xác', () => {
    const rawOcr = '3 | Lê Minh Châu | 10';
    const parsed = parseOcrText(rawOcr);
    expect(parsed.items[0].scores[0]).toBe('10');

    const preview = buildImagePreviewRows(parsed, sampleRoster);
    expect(preview[0].status).toBe('valid');
    expect(preview[0].scoreNumeric).toBe(10);
    expect(preview[0].targetRowId).toBe('row-3');
  });

  // 5. Điểm 8,5 (dấu phẩy thập phân)
  it('5. Nhận diện điểm số có dấu phẩy "8,5"', () => {
    const rawOcr = '3 | Lê Minh Châu | 8,5';
    const parsed = parseOcrText(rawOcr);
    const preview = buildImagePreviewRows(parsed, sampleRoster);

    expect(preview[0].status).toBe('valid');
    expect(preview[0].newScoreRaw).toBe('8,5');
    expect(preview[0].scoreNumeric).toBe(8.5);
  });

  // 6. Điểm không hợp lệ (> 10, số âm, nhiều chữ số thập phân)
  it('6. Phát hiện điểm không hợp lệ (> 10, âm, > 1 số thập phân)', () => {
    const rawOcr = `
      1 | Trần Thị Bình | 15
      2 | Lê Minh Châu | 8.55
    `;
    const parsed = parseOcrText(rawOcr);
    const preview = buildImagePreviewRows(parsed, sampleRoster);

    // Điểm 15 > 10
    expect(preview[0].status).toBe('invalid_score');
    expect(preview[0].statusMessage).toContain('Điểm không được vượt quá 10');
    expect(preview[0].selected).toBe(false);

    // Điểm 8.55 có 2 chữ số thập phân -> không tự làm tròn
    expect(preview[1].status).toBe('invalid_score');
    expect(preview[1].statusMessage).toContain('Tối đa một chữ số thập phân');
    expect(preview[1].selected).toBe(false);
  });

  // 7. Thiếu họ tên (chỉ có điểm hoặc dòng trống tên)
  it('7. Xử lý dòng thiếu họ tên (chỉ có điểm số)', () => {
    const rawOcr = `
      8.5
      1 | | 9.0
    `;
    const parsed = parseOcrText(rawOcr);
    const preview = buildImagePreviewRows(parsed, sampleRoster);

    expect(preview.length).toBe(2);
    expect(preview[0].status).toBe('unclear');
    expect(preview[0].statusMessage).toContain('Thiếu họ tên');
    expect(preview[0].selected).toBe(false);

    expect(preview[1].status).toBe('unclear');
    expect(preview[1].selected).toBe(false);
  });

  // 8. Thiếu điểm (chỉ có họ tên)
  it('8. Xử lý dòng chỉ có họ tên mà thiếu điểm số', () => {
    const rawOcr = 'Phạm Ngọc Hà';
    const parsed = parseOcrText(rawOcr);
    const preview = buildImagePreviewRows(parsed, sampleRoster);

    expect(preview[0].status).toBe('missing_score');
    expect(preview[0].statusMessage).toContain('Thiếu điểm số');
    expect(preview[0].selected).toBe(false);
  });

  // 9. Họ tên trùng nhau trong danh sách
  it('9. Phát hiện học sinh trùng họ tên hoàn toàn và yêu cầu chọn', () => {
    // sampleRoster có 2 em "Nguyễn Văn An" (row-1 và row-5)
    const rawOcr = 'Nguyễn Văn An 9';
    const parsed = parseOcrText(rawOcr);
    const preview = buildImagePreviewRows(parsed, sampleRoster);

    expect(preview[0].status).toBe('duplicate_name');
    expect(preview[0].statusMessage).toContain('Trùng họ tên');
    expect(preview[0].candidates?.length).toBe(2);
    expect(preview[0].selected).toBe(false);
    expect(preview[0].targetRowId).toBeNull();
  });

  // 10. Tên không khớp danh sách (Học sinh mới)
  it('10. Tên không có trong danh sách -> Hiển thị học sinh mới, KHÔNG gợi ý gần giống', () => {
    // Đọc "Nguyễn Văn Đức" khi danh sách chỉ có "Nguyễn Văn An", "Trần Thị Bình"
    const rawOcr = 'Nguyễn Văn Đức 10';
    const parsed = parseOcrText(rawOcr);
    const preview = buildImagePreviewRows(parsed, sampleRoster);

    expect(preview[0].status).toBe('new_student');
    expect(preview[0].studentName).toBe('Nguyễn Văn Đức');
    expect(preview[0].newScoreRaw).toBe('10');
    expect(preview[0].targetRowId).toBeNull();
    expect(preview[0].selected).toBe(true);
  });

  // 11. Ảnh nhiều cột điểm
  it('11. Xử lý ảnh có nhiều cột điểm và cho phép chọn đúng cột', () => {
    const rawOcr = `
      STT | Họ và tên | Điểm TX1 | Điểm TX2 | Giữa kỳ | Cuối kỳ
      1 | Trần Thị Bình | 7 | 8.5 | 9 | 10
      2 | Lê Minh Châu | 8 | 9.0 | 8.5 | 9.5
    `;
    const parsed = parseOcrText(rawOcr);
    expect(parsed.hasMultipleScoreColumns).toBe(true);
    expect(parsed.detectedColumns.length).toBe(4);
    expect(parsed.detectedColumns[0].headerName).toBe('Điểm TX1');
    expect(parsed.detectedColumns[1].headerName).toBe('Điểm TX2');

    // Khi chọn cột 0 (TX1)
    const previewCol0 = buildImagePreviewRows(parsed, sampleRoster, 0);
    expect(previewCol0[0].newScoreRaw).toBe('7');
    expect(previewCol0[1].newScoreRaw).toBe('8');

    // Khi chọn cột 1 (TX2)
    const previewCol1 = buildImagePreviewRows(parsed, sampleRoster, 1);
    expect(previewCol1[0].newScoreRaw).toBe('8.5');
    expect(previewCol1[1].newScoreRaw).toBe('9.0');

    // Khi chọn cột 3 (Cuối kỳ)
    const previewCol3 = buildImagePreviewRows(parsed, sampleRoster, 3);
    expect(previewCol3[0].newScoreRaw).toBe('10');
    expect(previewCol3[1].newScoreRaw).toBe('9.5');
  });

  // 12. OCR nhận sai cấu trúc / dòng nhiễu
  it('12. Bỏ qua các dòng tiêu đề hành chính, dòng gạch phân cách và rác OCR', () => {
    // Kiểm tra trực tiếp các hàm lọc tiêu đề & dòng rác
    expect(isBoilerplateLine('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM')).toBe(true);
    expect(isBoilerplateLine('===================================')).toBe(true);
    expect(isTableHeaderLine('STT | Họ và tên | Điểm')).toBe(true);

    const singleParsed = parseSingleOcrLine('1 | Trần Thị Bình | 9', 0);
    expect(singleParsed?.studentName).toBe('Trần Thị Bình');
    expect(singleParsed?.scores).toEqual(['9']);

    const rawOcr = `
      CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM
      Độc lập - Tự do - Hạnh phúc
      TRƯỜNG THCS LÊ LỢI - NĂM HỌC 2024-2025
      BẢNG ĐIỂM KIỂM TRA MÔN TOÁN HỌC KỲ 1
      ===================================
      STT | Họ và tên | Điểm
      1 | Trần Thị Bình | 9
      -----------------------------------
      Giáo viên bộ môn ký tên
    `;
    const parsed = parseOcrText(rawOcr);
    expect(parsed.items.length).toBe(1);
    expect(parsed.items[0].studentName).toBe('Trần Thị Bình');
    expect(parsed.items[0].scores[0]).toBe('9');
  });

  // 13. Không thể đọc ảnh / văn bản rỗng
  it('13. Xử lý văn bản rỗng hoặc không thể trích xuất', () => {
    const rawOcr = '   \n   \t  \n  ';
    const parsed = parseOcrText(rawOcr);
    expect(parsed.items.length).toBe(0);
    expect(parsed.rawText).toBe('');

    const preview = buildImagePreviewRows(parsed, sampleRoster);
    expect(preview.length).toBe(0);
  });

  // 14. Xác nhận cập nhật không ghi đè sai điểm (Cảnh báo điểm cũ khác điểm mới)
  it('14. Cảnh báo điểm cũ khác điểm mới và không tự động tích chọn ghi đè', () => {
    // Tạo danh sách 1 học sinh duy nhất không trùng tên: Nguyễn Văn An đã có điểm 7.0
    const singleRoster: StudentGradeRow[] = [sampleRoster[0]];
    const rawOcr = 'Nguyễn Văn An 9.0';
    const parsed = parseOcrText(rawOcr);

    const preview = buildImagePreviewRows(parsed, singleRoster);
    expect(preview[0].status).toBe('existing_score_diff');
    expect(preview[0].oldScoreRaw).toBe('7.0');
    expect(preview[0].newScoreRaw).toBe('9.0');
    expect(preview[0].statusMessage).toContain('Điểm cũ khác điểm mới: 7.0 → 9.0');
    // Mặc định selected: false để giáo viên chủ động xác nhận trước khi ghi đè
    expect(preview[0].selected).toBe(false);
  });
});
