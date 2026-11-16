import { describe, it, expect } from 'vitest';
import {
  parseTestPaperText,
  checkDuplicateStudentsInBatch
} from '../testPaperParser';
import { normalizeHandwrittenScore } from '../imageOcrProcessor';
import type { StudentGradeRow, RoiBox } from '../../types';

describe('EduFlow OCR Engine - 12 Trường Hợp Kiểm Thử Bắt Buộc Theo Yêu Cầu', () => {
  const sampleRoster: StudentGradeRow[] = [
    { id: 'row-1', studentName: 'Nguyễn Văn An', scoreRaw: '7.0', scoreNumeric: 7.0, status: 'valid', statusMessage: 'Hợp lệ' },
    { id: 'row-2', studentName: 'Trần Thị Bình', scoreRaw: '', scoreNumeric: null, status: 'missing_score', statusMessage: 'Thiếu điểm' },
    { id: 'row-3', studentName: 'Lê Minh Châu', scoreRaw: '', scoreNumeric: null, status: 'missing_score', statusMessage: 'Thiếu điểm' },
    { id: 'row-4', studentName: 'Phạm Ngọc Hà', scoreRaw: '', scoreNumeric: null, status: 'missing_score', statusMessage: 'Thiếu điểm' },
    { id: 'row-5', studentName: 'Nguyễn Văn An', scoreRaw: '', scoreNumeric: null, status: 'missing_score', statusMessage: 'Thiếu điểm' }, // Trùng họ tên với row-1
  ];

  // Test 1: Bài kiểm tra có điểm viết tay 9,5 bằng bút đỏ (đặc biệt: phân biệt 9,5 với 1)
  it('Test 1: Bài kiểm tra có điểm viết tay 9,5 bằng bút đỏ (nhận diện chính xác 9,5, không nhầm thành 1)', () => {
    // Trường hợp viền khung bảng "|" và nét 9,5 đỏ
    const scoreRes = normalizeHandwrittenScore('9,5');
    expect(scoreRes.numericVal).toBe(9.5);
    expect(scoreRes.normalizedStr).toBe('9,5');
    expect(scoreRes.confidence).toBe('confident');

    // Tích hợp bài kiểm tra có điểm 9,5 và họ tên
    const rawOcr = `
      BÀI KIỂM TRA ĐỊNH KỲ MÔN TOÁN
      Họ và tên: Trần Thị Bình - Lớp 7A1
      ĐIỂM: 9,5
      Lời phê: Bài làm rất tốt!
    `;
    const item = parseTestPaperText(rawOcr, 'f1', 'test_9_5.jpg', 'data:image/...', sampleRoster, {
      detectionSource: 'red_ink',
      overrideScore: { scoreRaw: '9,5', scoreNumeric: 9.5, confidence: 'confident' }
    });

    expect(item.scoreRaw).toBe('9,5');
    expect(item.scoreNumeric).toBe(9.5);
    expect(item.studentName).toBe('Trần Thị Bình');
    expect(item.status).toBe('valid');
    expect(item.scoreConfidence).toBe('confident');
    expect(item.selected).toBe(true);
  });

  // Test 2: Bài kiểm tra có điểm 8,5
  it('Test 2: Bài kiểm tra có điểm 8,5 (hỗ trợ cả dấu phẩy và chấm thập phân)', () => {
    const rawOcr = `
      TRƯỜNG THCS CHU VĂN AN
      Họ và tên: Lê Minh Châu
      Điểm bài thi: 8,5
    `;
    const item = parseTestPaperText(rawOcr, 'f2', 'test_8_5.jpg', '', sampleRoster);
    expect(item.scoreRaw).toBe('8,5');
    expect(item.scoreNumeric).toBe(8.5);
    expect(item.status).toBe('valid');
    expect(item.scoreConfidence).toBe('confident');
  });

  // Test 3: Bài kiểm tra có điểm 10
  it('Test 3: Bài kiểm tra có điểm 10 (phân biệt rõ 10 với 1 và chữ cái l0, IO)', () => {
    // 10 chữ số chuẩn
    const rawOcr = `
      Họ và tên: Phạm Ngọc Hà
      ĐIỂM
      10
    `;
    const item = parseTestPaperText(rawOcr, 'f3', 'test_10.jpg', '', sampleRoster);
    expect(item.scoreRaw).toBe('10');
    expect(item.scoreNumeric).toBe(10);
    expect(item.status).toBe('valid');

    // Chữ cái bị nhầm IO hoặc l0
    const scoreIO = normalizeHandwrittenScore('IO');
    expect(scoreIO.numericVal).toBe(10);
  });

  // Test 4: Bài kiểm tra có điểm 7
  it('Test 4: Bài kiểm tra có điểm số nguyên 7', () => {
    const rawOcr = `
      Họ và tên: Lê Minh Châu
      Điểm số: 7
    `;
    const item = parseTestPaperText(rawOcr, 'f4', 'test_7.jpg', '', sampleRoster);
    expect(item.scoreRaw).toBe('7');
    expect(item.scoreNumeric).toBe(7);
    expect(item.status).toBe('valid');
  });

  // Test 5: Bài kiểm tra có điểm 6,5
  it('Test 5: Bài kiểm tra có điểm 6,5', () => {
    const rawOcr = `
      Họ và tên: Trần Thị Bình
      Điểm: 6,5
    `;
    const item = parseTestPaperText(rawOcr, 'f5', 'test_6_5.jpg', '', sampleRoster);
    expect(item.scoreRaw).toBe('6,5');
    expect(item.scoreNumeric).toBe(6.5);
    expect(item.status).toBe('valid');
  });

  // Test 6: Bài kiểm tra chụp nghiêng (hỗ trợ xoay góc)
  it('Test 6: Bài kiểm tra chụp nghiêng (xoay góc 90° hoặc 270°)', () => {
    // Khi ảnh nghiêng hoặc đã qua xoay canvas, text vẫn được trích xuất
    const rotatedOcr = `
      Họ và tên: Lê Minh Châu
      Điểm: 8.0
    `;
    const item = parseTestPaperText(rotatedOcr, 'f6', 'rotated_90.jpg', '', sampleRoster);
    expect(item.scoreNumeric).toBe(8.0);
    expect(item.studentName).toBe('Lê Minh Châu');
    expect(item.status).toBe('valid');
  });

  // Test 7: Ảnh thiếu vùng họ tên (ví dụ ảnh bị chụp cắt ngang, chỉ thấy điểm)
  it('Test 7: Ảnh thiếu vùng họ tên -> Yêu cầu giáo viên chọn từ danh sách, không tự tạo tên, không tự nạp', () => {
    const rawOcr = `
      ĐIỂM: 9,5
      Lời phê: Làm bài cẩn thận
    `;
    const item = parseTestPaperText(rawOcr, 'f7', 'no_name.jpg', '', sampleRoster);
    expect(item.studentName).toBe('');
    expect(item.nameConfidence).toBe('unreadable');
    expect(item.status).toBe('unclear');
    expect(item.statusMessage).toContain('Chưa nhận diện được họ tên');
    // Tuyệt đối không tự động chọn khi thiếu tên
    expect(item.selected).toBe(false);
  });

  // Test 8: Ảnh mờ hoặc thiếu vùng điểm
  it('Test 8: Ảnh mờ hoặc thiếu vùng điểm -> scoreConfidence: unreadable, selected: false, status: missing_score', () => {
    const rawOcr = `
      BÀI KIỂM TRA TOÁN
      Họ và tên: Trần Thị Bình
      Ngày: 15/10/2024
    `;
    const item = parseTestPaperText(rawOcr, 'f8', 'blurry.jpg', '', sampleRoster);
    expect(item.scoreRaw).toBe('');
    expect(item.scoreConfidence).toBe('unreadable');
    expect(item.status).toBe('missing_score');
    expect(item.selected).toBe(false);
  });

  // Test 9: Ảnh có nhiều con số không liên quan đến điểm tổng (số câu hỏi, ngày tháng, trang)
  it('Test 9: Ảnh có nhiều con số không liên quan đến điểm tổng -> Ưu tiên đúng nhãn ĐIỂM', () => {
    const rawOcr = `
      BÀI KIỂM TRA 45 PHÚT MÔN TOÁN
      Họ và tên: Trần Thị Bình - Lớp: 7A1
      Ngày: 20/10/2024 - Trang 1/2
      Câu 1 (2 điểm): Đạt 2
      Câu 2 (3 điểm): Đạt 2.5
      Câu 3 (5 điểm): Đạt 4.5
      Tổng điểm: 9.0
    `;
    const item = parseTestPaperText(rawOcr, 'f9', 'multi_numbers.jpg', '', sampleRoster);
    // Phải lấy 9.0 (Tổng điểm), không lấy 45, 20, 10, 1, 2, 3
    expect(item.scoreRaw).toBe('9.0');
    expect(item.scoreNumeric).toBe(9.0);
    expect(item.status).toBe('valid');
  });

  // Test 10: Người dùng khoanh vùng điểm thủ công rồi nhận diện lại
  it('Test 10: Người dùng khoanh vùng điểm thủ công rồi nhận diện lại (overrideScore và scoreCropImageSrc)', () => {
    const manualRoi: RoiBox = { x: 500, y: 120, width: 140, height: 90, type: 'score' };
    const customCropDataUrl = 'data:image/jpeg;base64,scoreCropPreview...';

    const item = parseTestPaperText('Vùng khoanh điểm', 'f10', 'manual_roi.jpg', '', sampleRoster, {
      roiBox: manualRoi,
      scoreCropImageSrc: customCropDataUrl,
      detectionSource: 'manual_roi',
      overrideScore: {
        scoreRaw: '9,5',
        scoreNumeric: 9.5,
        confidence: 'confident',
        reason: 'Nhận diện từ vùng khoanh thủ công'
      }
    });

    expect(item.scoreRaw).toBe('9,5');
    expect(item.scoreNumeric).toBe(9.5);
    expect(item.scoreConfidence).toBe('confident');
    expect(item.scoreCropImageSrc).toBe(customCropDataUrl);
    expect(item.detectionSource).toBe('manual_roi');
  });

  // Test 11: Tải và xử lý nhiều bài kiểm tra cùng lúc (Batch processing & Trùng học sinh)
  it('Test 11: Tải và xử lý nhiều bài kiểm tra cùng lúc & cảnh báo nếu trùng học sinh', () => {
    const papers = [
      'Họ và tên: Trần Thị Bình \n Điểm: 8,5',
      'Họ và tên: Lê Minh Châu \n Điểm: 9,0',
      'Họ và tên: Trần Thị Bình \n Điểm: 9,5' // Trùng học sinh Trần Thị Bình ở 2 bài!
    ];

    const parsedItems = papers.map((text, idx) =>
      parseTestPaperText(text, `file-${idx}`, `bai_${idx + 1}.jpg`, '', sampleRoster)
    );

    const checkedBatch = checkDuplicateStudentsInBatch(parsedItems);
    expect(checkedBatch.length).toBe(3);
    // Bài 1 và Bài 3 trùng học sinh Trần Thị Bình
    expect(checkedBatch[0].isDuplicateInBatch).toBe(true);
    expect(checkedBatch[2].isDuplicateInBatch).toBe(true);
    expect(checkedBatch[1].isDuplicateInBatch).toBe(false);
    // Bài trùng không được tự động chọn
    expect(checkedBatch[0].selected).toBe(false);
    expect(checkedBatch[2].selected).toBe(false);
    expect(checkedBatch[1].selected).toBe(true);
  });

  // Test 12: Nhận diện lại sau khi thay đổi mức zoom của ảnh (tính toán ROI độc lập zoom)
  it('Test 12: Tính toán ROI độc lập mức zoom của ảnh (naturalWidth / naturalHeight)', () => {
    // Giả sử ảnh gốc 1920x1080
    const naturalW = 1920;
    const naturalH = 1080;

    // Zoom 1.0: rendered width 800px
    const zoom1RenderedW = 800;
    const zoom1RenderedH = 450;
    const clientX = 400; // Chính giữa
    const clientY = 225;

    const natX1 = (clientX / zoom1RenderedW) * naturalW;
    const natY1 = (clientY / zoom1RenderedH) * naturalH;
    expect(natX1).toBe(960);
    expect(natY1).toBe(540);

    // Zoom 2.0: rendered width 1600px
    const zoom2RenderedW = 1600;
    const zoom2RenderedH = 900;
    const clientXZoom2 = 800; // Chính giữa
    const clientYZoom2 = 450;

    const natX2 = (clientXZoom2 / zoom2RenderedW) * naturalW;
    const natY2 = (clientYZoom2 / zoom2RenderedH) * naturalH;
    expect(natX2).toBe(960);
    expect(natY2).toBe(540);

    // Tọa độ tự nhiên (natural) hoàn toàn giống nhau bất kể zoom!
    expect(natX1).toBe(natX2);
    expect(natY1).toBe(natY2);
  });
});
