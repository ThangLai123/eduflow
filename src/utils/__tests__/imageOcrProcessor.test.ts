import { describe, it, expect } from 'vitest';
import {
  isRedInkPixel,
  isBlueInkPixel,
  normalizeHandwrittenScore
} from '../imageOcrProcessor';
import { parseTestPaperText } from '../testPaperParser';
import type { StudentGradeRow } from '../../types';

describe('Image OCR Processor - Handwriting & Score Recognition', () => {
  describe('Color Segmentation Pixel Filters', () => {
    it('Phát hiện chính xác pixel mực bút đỏ của giáo viên', () => {
      // Đỏ tươi chuẩn: R cao, G và B thấp
      expect(isRedInkPixel(210, 35, 45)).toBe(true);
      expect(isRedInkPixel(180, 20, 20)).toBe(true);
      expect(isRedInkPixel(240, 50, 60)).toBe(true);

      // Mực đen / chữ in / viền bảng: R, G, B xấp xỉ nhau
      expect(isRedInkPixel(30, 30, 30)).toBe(false);
      expect(isRedInkPixel(0, 0, 0)).toBe(false);
      // Nền giấy trắng: R, G, B cao
      expect(isRedInkPixel(250, 250, 250)).toBe(false);
      // Mực xanh của học sinh: B cao
      expect(isRedInkPixel(20, 40, 200)).toBe(false);
    });

    it('Phát hiện chính xác pixel mực bút xanh', () => {
      expect(isBlueInkPixel(30, 40, 210)).toBe(true);
      expect(isBlueInkPixel(20, 20, 180)).toBe(true);

      // Đỏ không phải xanh
      expect(isBlueInkPixel(210, 30, 30)).toBe(false);
      // Đen không phải xanh
      expect(isBlueInkPixel(20, 20, 20)).toBe(false);
    });
  });

  describe('normalizeHandwrittenScore - Chuẩn hóa điểm số viết tay & Thang điểm 10', () => {
    it('Điểm 9,5 viết tay với dấu phẩy hoặc dấu chấm', () => {
      const resComma = normalizeHandwrittenScore('9,5');
      expect(resComma.normalizedStr).toBe('9,5');
      expect(resComma.numericVal).toBe(9.5);
      expect(resComma.confidence).toBe('confident');

      const resDot = normalizeHandwrittenScore('9.5');
      expect(resDot.normalizedStr).toBe('9,5');
      expect(resDot.numericVal).toBe(9.5);
      expect(resDot.confidence).toBe('confident');
    });

    it('Điểm 8,5; 7,5; 6,5; 10; 7', () => {
      expect(normalizeHandwrittenScore('8,5').numericVal).toBe(8.5);
      expect(normalizeHandwrittenScore('7.5').numericVal).toBe(7.5);
      expect(normalizeHandwrittenScore('6,5').numericVal).toBe(6.5);
      expect(normalizeHandwrittenScore('10').numericVal).toBe(10);
      expect(normalizeHandwrittenScore('7').numericVal).toBe(7);
      expect(normalizeHandwrittenScore('0').numericVal).toBe(0);
    });

    it('Xử lý dấu phẩy bị nhận nhầm thành gạch nối "-" hoặc nháy hoặc dấu cách: "9-5", "9 5"', () => {
      const resDash = normalizeHandwrittenScore('9-5');
      expect(resDash.normalizedStr).toBe('9,5');
      expect(resDash.numericVal).toBe(9.5);

      const resSpace = normalizeHandwrittenScore('9 5');
      expect(resSpace.normalizedStr).toBe('9,5');
      expect(resSpace.numericVal).toBe(9.5);
    });

    it('Xử lý nhầm chữ l, I, O thành số: "l0" -> 10, "IO" -> 10', () => {
      const resL0 = normalizeHandwrittenScore('l0');
      expect(resL0.numericVal).toBe(10);

      const resIO = normalizeHandwrittenScore('IO');
      expect(resIO.numericVal).toBe(10);
    });

    it('QUY TẮC MẤT DẤU PHẨY: Nhận diện 95 trên thang 10 tự động thành 9,5 nhưng gắn trạng thái needs_review', () => {
      const res95 = normalizeHandwrittenScore('95');
      expect(res95.normalizedStr).toBe('9,5');
      expect(res95.numericVal).toBe(9.5);
      expect(res95.confidence).toBe('needs_review');
      expect(res95.reason).toContain('suy luận');

      const res85 = normalizeHandwrittenScore('85');
      expect(res85.normalizedStr).toBe('8,5');
      expect(res85.numericVal).toBe(8.5);
      expect(res85.confidence).toBe('needs_review');
    });

    it('Số vượt quá thang điểm 10 và không thể suy luận -> unreadable', () => {
      const res99 = normalizeHandwrittenScore('99');
      expect(res99.confidence).toBe('unreadable');
      expect(res99.numericVal).toBeNull();
    });

    it('Chuỗi rác hoặc chỉ có viền | không chứa số -> unreadable', () => {
      const resJunk = normalizeHandwrittenScore('| | : ;');
      expect(resJunk.confidence).toBe('unreadable');
      expect(resJunk.numericVal).toBeNull();
    });
  });

  describe('3-Level Confidence System & Safety in Test Paper Parsing', () => {
    const mockRoster: StudentGradeRow[] = [
      { id: 'r1', studentName: 'Nguyễn Văn An', scoreRaw: '', scoreNumeric: null, status: 'missing_score', statusMessage: '' }
    ];

    it('Trường hợp Điểm rõ (9,5) và Họ tên rõ -> confident, selected: true', () => {
      const ocr = `
        BÀI THI GIỮA KỲ
        Họ và tên: Nguyễn Văn An
        Điểm: 9,5
      `;
      const item = parseTestPaperText(ocr, 'f1', 'test.jpg', '', mockRoster);
      expect(item.scoreConfidence).toBe('confident');
      expect(item.scoreRaw).toBe('9,5');
      expect(item.scoreNumeric).toBe(9.5);
      expect(item.selected).toBe(true);
      expect(item.status).toBe('valid');
    });

    it('Trường hợp Điểm cần kiểm tra (ví dụ thiếu dấu phẩy 95) -> needs_review, selected: false, status: unclear', () => {
      const ocr = `
        BÀI THI GIỮA KỲ
        Họ và tên: Nguyễn Văn An
        Điểm: 95
      `;
      const item = parseTestPaperText(ocr, 'f1', 'test.jpg', '', mockRoster);
      expect(item.scoreConfidence).toBe('needs_review');
      expect(item.scoreRaw).toBe('9,5');
      expect(item.selected).toBe(false); // Tuyệt đối không tự động chọn khi chưa kiểm tra!
      expect(item.status).toBe('unclear');
    });

    it('Trường hợp Thiếu họ tên (ảnh bị cắt) -> nameConfidence: unreadable, selected: false, status: unclear', () => {
      const ocr = `
        BÀI THI GIỮA KỲ
        Điểm: 9,5
      `;
      const item = parseTestPaperText(ocr, 'f1', 'test.jpg', '', mockRoster);
      expect(item.nameConfidence).toBe('unreadable');
      expect(item.studentName).toBe('');
      expect(item.scoreRaw).toBe('9,5');
      expect(item.selected).toBe(false);
      expect(item.status).toBe('unclear');
      expect(item.statusMessage).toContain('Chưa nhận diện được họ tên');
    });

    it('Trường hợp Điểm bị mờ hoặc không đọc được -> unreadable, scoreRaw rỗng', () => {
      const ocr = `
        BÀI THI GIỮA KỲ
        Họ và tên: Nguyễn Văn An
        Lời phê của cô: Cần cố gắng hơn
      `;
      const item = parseTestPaperText(ocr, 'f1', 'test.jpg', '', mockRoster);
      expect(item.scoreConfidence).toBe('unreadable');
      expect(item.scoreRaw).toBe('');
      expect(item.selected).toBe(false);
      expect(item.status).toBe('missing_score');
    });
  });
});
