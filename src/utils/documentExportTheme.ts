// ==============================================================================
// EDUFLOW V2 – CẤU HÌNH ĐỊNH DẠNG TÀI LIỆU XUẤT WORD / PDF THỐNG NHẤT
// FILE: src/utils/documentExportTheme.ts
// ==============================================================================
// - Quản lý tập trung khổ giấy, lề, font, cỡ chữ, giãn dòng, khoảng cách đoạn,
//   kiểu bảng biểu, tiêu đề và chân trang cho toàn bộ 8 loại tài liệu EduFlow.
// - Mẫu định dạng mặc định của EduFlow (KHÔNG tuyên bố là mẫu bắt buộc Bộ GD&ĐT).
// - Ưu tiên chữ đen trên nền trắng, dễ đọc, sắc nét khi in đen trắng trên khổ A4.
// ==============================================================================

export const MM_TO_PT = 72 / 25.4;
export const MM_TO_TWIP = 1440 / 25.4;

export function mmToPt(mm: number): number {
  return mm * MM_TO_PT;
}

export function mmToTwip(mm: number): number {
  return Math.round(mm * MM_TO_TWIP);
}

export function ptToHalfPt(pt: number): number {
  return Math.round(pt * 2);
}

export function ptToTwip(pt: number): number {
  return Math.round(pt * 20);
}

export interface RgbTuple {
  r: number;
  g: number;
  b: number;
}

export const DOCUMENT_EXPORT_THEME = {
  /** Khổ giấy A4 dọc (210 × 297 mm) */
  page: {
    widthMm: 210,
    heightMm: 297,
    widthPt: mmToPt(210), // 595.28 pt
    heightPt: mmToPt(297), // 841.89 pt
    marginsMm: {
      top: 20,
      bottom: 20,
      left: 30,
      right: 20,
    },
    marginsPt: {
      top: mmToPt(20), // 56.69 pt
      bottom: mmToPt(20), // 56.69 pt
      left: mmToPt(30), // 85.04 pt
      right: mmToPt(20), // 56.69 pt
    },
    /** Chiều rộng vùng nội dung hữu dụng: 210 - 30 - 20 = 160 mm */
    contentWidthMm: 160,
    contentWidthPt: mmToPt(160), // 453.54 pt
    contentWidthTwip: mmToTwip(160), // ~9071 twips
  },

  /** Font chuẩn cho PDF (nhúng tĩnh) và Word (OOXML) */
  fonts: {
    pdfPrimaryFamily: 'Noto Serif',
    pdfMathFallbackFamily: 'Noto Sans Math',
    wordPrimaryFamily: 'Times New Roman',
    pdfFiles: {
      regular: 'NotoSerif-Regular.ttf',
      bold: 'NotoSerif-Bold.ttf',
      italic: 'NotoSerif-Italic.ttf',
      boldItalic: 'NotoSerif-BoldItalic.ttf',
      mathFallback: 'NotoSansMath-Regular.ttf',
    },
    pdfPublicBasePath: 'fonts/noto-serif',
  },

  /** Cỡ chữ tính theo pt */
  fontSizesPt: {
    superTitle: 16,
    documentTitle: 16,
    sectionHeading: 14,
    subHeading: 13,
    body: 13,
    tableHeader: 11.5,
    tableBody: 11.5,
    denseTableHeader: 10,
    denseTableBody: 10,
    metadata: 12.5,
    notice: 11.5,
    footer: 10,
  },

  /** Giãn dòng trong khoảng 1.15 – 1.3 (mặc định 1.25) */
  lineHeight: {
    body: 1.25,
    heading: 1.2,
    table: 1.2,
    notice: 1.2,
    /** Giá trị line twip cho thư viện `docx` (240 = 1.0x -> 300 = 1.25x) */
    docxBodyLine: 300,
    docxTableLine: 276, // 1.15x
  },

  /** Khoảng cách đoạn & mục tính theo pt */
  spacingPt: {
    afterSuperTitle: 4,
    afterDocumentTitle: 6,
    afterFrameworkLabel: 10,
    afterMetadataBlock: 10,
    afterNotice: 12,
    beforeSectionHeading: 14,
    afterSectionHeading: 6,
    beforeSubHeading: 8,
    afterSubHeading: 3,
    afterParagraph: 5,
    afterBulletItem: 3.5,
    bulletIndent: mmToPt(6),
    afterTable: 10,
    /** Khoảng đệm tối thiểu sau tiêu đề để chống mồ côi cuối trang */
    keepWithNextMinContent: 46,
  },

  /** Bảng biểu rõ nét, thân thiện in đen trắng */
  table: {
    cellPadTopBottomPt: 5,
    cellPadLeftRightPt: 6,
    docxCellMarginsTwip: {
      top: 80,
      bottom: 80,
      left: 110,
      right: 110,
    },
    outerBorderPt: 0.75,
    innerBorderPt: 0.5,
    /** Số cột từ ngưỡng này trở lên dùng cỡ chữ gọn hơn (VD: Ma trận 7 cột) */
    denseColumnThreshold: 5,
  },

  /** Bảng màu in ấn đen trắng ưu tiên độ tương phản cao */
  colors: {
    textBlack: { r: 0, g: 0, b: 0 } as RgbTuple,
    textMuted: { r: 0.22, g: 0.22, b: 0.22 } as RgbTuple,
    borderDark: { r: 0.15, g: 0.15, b: 0.15 } as RgbTuple,
    borderLight: { r: 0.45, g: 0.45, b: 0.45 } as RgbTuple,
    headerFill: { r: 0.94, g: 0.94, b: 0.94 } as RgbTuple,
    metaLabelFill: { r: 0.96, g: 0.96, b: 0.96 } as RgbTuple,
    ruleGray: { r: 0.35, g: 0.35, b: 0.35 } as RgbTuple,
    hex: {
      textBlack: '000000',
      textMuted: '333333',
      borderDark: '222222',
      borderInner: '555555',
      headerFill: 'F2F2F2',
      metaLabelFill: 'F7F7F7',
    },
  },

  /** Vị trí chân trang trong vùng lề dưới 20mm (56.69pt) */
  footer: {
    ruleY: 40,
    textY: 26,
    /** Nội dung chính luôn dừng cao hơn mốc này để không bao giờ đè lên footer */
    contentBottomLimitPt: mmToPt(20), // 56.69 pt
  },
} as const;

/**
 * Chuẩn hóa chuỗi Unicode về NFC trước khi đo độ rộng và xuất tài liệu.
 * - Bảo toàn 100% dấu tiếng Việt và ký hiệu toán học.
 * - Chuẩn hóa xuống dòng CRLF -> LF, thay thế khoảng trắng không chuẩn (NBSP/ZWSP).
 */
export function normalizeExportUnicode(raw?: string | null): string {
  if (raw === null || raw === undefined) return '';
  return String(raw)
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/\u00A0/g, ' ')
    .replace(/[\u200B-\u200D\uFEFF]/g, '');
}
