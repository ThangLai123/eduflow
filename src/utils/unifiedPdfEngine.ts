import type { PDFFont, PDFPage } from 'pdf-lib';
import type {
  ExportSectionBlock,
  NormalizedExportDocument,
} from './lessonMaterialExportModel';
import {
  DOCUMENT_EXPORT_THEME,
  normalizeExportUnicode,
  type RgbTuple,
} from './documentExportTheme';
import {
  loadPdfFontBundle,
  textNeedsMathFallbackFont,
} from './pdfFontLoader';

// ==============================================================================
// EDUFLOW V2 – BỘ RENDER PDF CHUẨN UNICODE TIẾNG VIỆT (PDF-LIB + FONTKIT)
// ==============================================================================
// - Nhúng trực tiếp bộ font tĩnh Noto Serif (Regular, Bold, Italic, BoldItalic)
//   và Noto Sans Math (khi cần ký hiệu toán học đặc biệt) ở chế độ subsetting.
// - Đo độ rộng chữ và ngắt dòng bằng ĐÚNG font metrics TrueType của font đang vẽ
//   -> chấm dứt hoàn toàn lỗi dính chữ, lệch dấu, ô vuông tofu và tràn lề.
// - Văn bản PDF thật: tìm kiếm, bôi đen, sao chép tiếng Việt có dấu chính xác 100%.
// - Hỗ trợ chống mồ côi tiêu đề (keep-with-next), bảng nhiều trang lặp tiêu đề,
//   tự động chia dòng mượt cho ô bảng quá dài và chân trang có số trang.
// ==============================================================================

export type PdfFontStyle = 'regular' | 'bold' | 'italic' | 'boldItalic';

interface EmbeddedFontSet {
  regular: PDFFont;
  bold: PDFFont;
  italic: PDFFont;
  boldItalic: PDFFont;
  mathFallback?: PDFFont;
  primarySupportedCodePoints: Set<number>;
  mathSupportedCodePoints: Set<number>;
}

interface TextRunSegment {
  text: string;
  font: PDFFont;
  isMathFallback: boolean;
}

interface StyledSpan {
  text: string;
  style: PdfFontStyle;
}

interface WrappedVisualLine {
  runs: TextRunSegment[];
  width: number;
}

function collectAllDocumentText(doc: NormalizedExportDocument): string {
  const parts: string[] = [
    doc.superTitle,
    doc.documentTitle,
    doc.frameworkLabel,
    doc.draftNotice,
    doc.footerNote,
  ];
  for (const row of doc.metadataRows) {
    parts.push(row.label, row.value);
  }
  for (const sec of doc.sections) {
    parts.push(sec.heading);
    for (const block of sec.blocks) {
      if (block.kind === 'paragraph') {
        if (block.label) parts.push(block.label);
        parts.push(block.text);
      } else if (block.kind === 'bullet_list') {
        if (block.subHeading) parts.push(block.subHeading);
        parts.push(...block.items);
      } else if (block.kind === 'table') {
        parts.push(...block.headers);
        for (const r of block.rows) parts.push(...r);
      }
    }
  }
  return parts.join('\n');
}

function getFontForStyle(fonts: EmbeddedFontSet, style: PdfFontStyle): PDFFont {
  switch (style) {
    case 'bold':
      return fonts.bold;
    case 'italic':
      return fonts.italic;
    case 'boldItalic':
      return fonts.boldItalic;
    default:
      return fonts.regular;
  }
}

/**
 * Thay thế an toàn các ký tự không có trong cả Noto Serif lẫn Noto Sans Math
 * (VD: emoji hiếm gặp) để tuyệt đối không làm văng lỗi encodeText của pdf-lib.
 */
function sanitizeUnsupportedChar(
  ch: string,
  cp: number,
  fonts: EmbeddedFontSet
): { ch: string; useMath: boolean } | null {
  if (fonts.primarySupportedCodePoints.has(cp)) {
    return { ch, useMath: false };
  }
  if (fonts.mathFallback && fonts.mathSupportedCodePoints.has(cp)) {
    return { ch, useMath: true };
  }
  // Bỏ qua ký tự điều khiển không in được
  if (cp < 0x20 || (cp >= 0x7f && cp <= 0x9f)) {
    return null;
  }
  // Ký tự thay thế an toàn thay cho ký tự hiếm không có glyph (tránh crash)
  return { ch: '?', useMath: false };
}

function splitToFontRuns(
  rawText: string,
  style: PdfFontStyle,
  fonts: EmbeddedFontSet
): TextRunSegment[] {
  const text = normalizeExportUnicode(rawText);
  if (!text) return [];

  const primaryFont = getFontForStyle(fonts, style);
  const runs: TextRunSegment[] = [];

  let buf = '';
  let currentUseMath = false;
  let initialized = false;

  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp === undefined) continue;
    const resolved = sanitizeUnsupportedChar(ch, cp, fonts);
    if (!resolved) continue;

    if (!initialized) {
      currentUseMath = resolved.useMath;
      buf = resolved.ch;
      initialized = true;
    } else if (resolved.useMath === currentUseMath) {
      buf += resolved.ch;
    } else {
      runs.push({
        text: buf,
        font: currentUseMath && fonts.mathFallback ? fonts.mathFallback : primaryFont,
        isMathFallback: currentUseMath,
      });
      currentUseMath = resolved.useMath;
      buf = resolved.ch;
    }
  }

  if (buf) {
    runs.push({
      text: buf,
      font: currentUseMath && fonts.mathFallback ? fonts.mathFallback : primaryFont,
      isMathFallback: currentUseMath,
    });
  }

  return runs;
}

function measureRunsWidth(runs: TextRunSegment[], size: number): number {
  let width = 0;
  for (const r of runs) {
    if (!r.text) continue;
    width += r.font.widthOfTextAtSize(r.text, size);
  }
  return width;
}

function measureStringWidth(
  text: string,
  style: PdfFontStyle,
  size: number,
  fonts: EmbeddedFontSet
): number {
  if (!text) return 0;
  return measureRunsWidth(splitToFontRuns(text, style, fonts), size);
}

/**
 * Gộp liền các đoạn run liền kề có cùng đối tượng font để xuất PDF gọn và giữ kerning tự nhiên.
 */
function mergeAdjacentRuns(runs: TextRunSegment[]): TextRunSegment[] {
  const merged: TextRunSegment[] = [];
  for (const run of runs) {
    if (!run.text) continue;
    const prev = merged[merged.length - 1];
    if (prev && prev.font === run.font && prev.isMathFallback === run.isMathFallback) {
      prev.text += run.text;
    } else {
      merged.push({ ...run });
    }
  }
  return merged;
}

/**
 * Ngắt dòng theo ĐÚNG độ rộng đo được từ TrueType font metrics (có hỗ trợ nhiều style
 * trên cùng một đoạn, ví dụ nhãn in đậm + nội dung thường).
 */
function wrapStyledSpans(
  spans: StyledSpan[],
  maxWidth: number,
  size: number,
  fonts: EmbeddedFontSet
): WrappedVisualLine[] {
  const safeMaxWidth = Math.max(24, maxWidth);
  const lines: WrappedVisualLine[] = [];

  // Tách thành từng đoạn theo ký tự xuống dòng '\n'
  const paragraphs: StyledSpan[][] = [[]];
  for (const span of spans) {
    const norm = normalizeExportUnicode(span.text);
    const parts = norm.split('\n');
    parts.forEach((part, idx) => {
      if (idx > 0) {
        paragraphs.push([]);
      }
      if (part.length > 0) {
        paragraphs[paragraphs.length - 1].push({ text: part, style: span.style });
      }
    });
  }

  for (const para of paragraphs) {
    if (para.length === 0) {
      lines.push({ runs: [], width: 0 });
      continue;
    }

    // Tách token giữ nguyên khoảng trắng để đo chính xác độ rộng thật của khoảng trắng
    const tokens: Array<{ text: string; style: PdfFontStyle; isSpace: boolean }> = [];
    for (const seg of para) {
      const matches = seg.text.match(/\S+|\s+/g) || [];
      for (const m of matches) {
        const isSpace = /^\s+$/.test(m);
        tokens.push({
          text: isSpace ? ' ' : m,
          style: seg.style,
          isSpace,
        });
      }
    }

    let currentRuns: TextRunSegment[] = [];
    let currentWidth = 0;

    const flushLine = () => {
      // Loại bỏ khoảng trắng dư ở cuối dòng
      while (currentRuns.length > 0) {
        const last = currentRuns[currentRuns.length - 1];
        const trimmed = last.text.replace(/\s+$/, '');
        if (!trimmed) {
          currentRuns.pop();
        } else {
          last.text = trimmed;
          break;
        }
      }
      const merged = mergeAdjacentRuns(currentRuns);
      lines.push({
        runs: merged,
        width: measureRunsWidth(merged, size),
      });
      currentRuns = [];
      currentWidth = 0;
    };

    const pushLongTokenCharByChar = (tokenText: string, style: PdfFontStyle) => {
      for (const ch of tokenText) {
        const chRuns = splitToFontRuns(ch, style, fonts);
        const chW = measureRunsWidth(chRuns, size);
        if (currentRuns.length > 0 && currentWidth + chW > safeMaxWidth) {
          flushLine();
        }
        currentRuns.push(...chRuns);
        currentWidth += chW;
      }
    };

    for (const tok of tokens) {
      // Không để khoảng trắng ở đầu dòng mới
      if (tok.isSpace && currentRuns.length === 0) {
        continue;
      }

      const tokRuns = splitToFontRuns(tok.text, tok.style, fonts);
      const tokWidth = measureRunsWidth(tokRuns, size);

      if (currentWidth + tokWidth <= safeMaxWidth) {
        currentRuns.push(...tokRuns);
        currentWidth += tokWidth;
      } else if (tok.isSpace) {
        flushLine();
      } else if (tokWidth <= safeMaxWidth) {
        if (currentRuns.length > 0) {
          flushLine();
        }
        currentRuns.push(...tokRuns);
        currentWidth = tokWidth;
      } else {
        // Từ đơn quá dài vượt quá chiều rộng cột -> bẻ mượt theo từng ký tự
        if (currentRuns.length > 0) {
          flushLine();
        }
        pushLongTokenCharByChar(tok.text, tok.style);
      }
    }

    if (currentRuns.length > 0) {
      flushLine();
    }
  }

  return lines.length > 0 ? lines : [{ runs: [], width: 0 }];
}

function wrapPlainText(
  text: string,
  maxWidth: number,
  style: PdfFontStyle,
  size: number,
  fonts: EmbeddedFontSet
): WrappedVisualLine[] {
  return wrapStyledSpans([{ text, style }], maxWidth, size, fonts);
}

/**
 * Render một tài liệu chuẩn hóa `NormalizedExportDocument` thành tệp PDF nhị phân
 * sắc nét, nhúng font Noto Serif tĩnh (subsetted), chuẩn khổ A4 (30-20-20-20mm).
 */
export async function renderNormalizedDocumentToPdfBytes(
  model: NormalizedExportDocument
): Promise<{
  bytes: Uint8Array;
  pageCount: number;
}> {
  // Nạp lười pdf-lib & fontkit để không ảnh hưởng tốc độ tải trang ban đầu
  const [{ PDFDocument, rgb }, fontkitMod] = await Promise.all([
    import('pdf-lib'),
    import('@pdf-lib/fontkit'),
  ]);
  const fontkit = (fontkitMod as unknown as { default?: unknown }).default ?? fontkitMod;

  const fullText = collectAllDocumentText(model);
  const needsMath = textNeedsMathFallbackFont(fullText);
  const fontBytes = await loadPdfFontBundle({ includeMathFallback: needsMath });

  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit as Parameters<typeof pdfDoc.registerFontkit>[0]);
  pdfDoc.setTitle(normalizeExportUnicode(model.documentTitle));
  pdfDoc.setSubject(normalizeExportUnicode(model.superTitle));
  pdfDoc.setCreator('EduFlow V2');
  pdfDoc.setProducer('EduFlow Document Engine (Noto Serif Embedded)');

  const [regular, bold, italic, boldItalic, mathFallback] = await Promise.all([
    pdfDoc.embedFont(fontBytes.regular, { subset: true }),
    pdfDoc.embedFont(fontBytes.bold, { subset: true }),
    pdfDoc.embedFont(fontBytes.italic, { subset: true }),
    pdfDoc.embedFont(fontBytes.boldItalic, { subset: true }),
    fontBytes.mathFallback
      ? pdfDoc.embedFont(fontBytes.mathFallback, { subset: true })
      : Promise.resolve(undefined),
  ]);

  const fonts: EmbeddedFontSet = {
    regular,
    bold,
    italic,
    boldItalic,
    mathFallback,
    primarySupportedCodePoints: new Set<number>(regular.getCharacterSet()),
    mathSupportedCodePoints: new Set<number>(
      mathFallback ? mathFallback.getCharacterSet() : []
    ),
  };

  const T = DOCUMENT_EXPORT_THEME;
  const pageWidth = T.page.widthPt;
  const pageHeight = T.page.heightPt;
  const marginLeft = T.page.marginsPt.left;
  const marginTop = T.page.marginsPt.top;
  const contentWidth = T.page.contentWidthPt;
  const topY = pageHeight - marginTop;
  const bottomLimit = T.footer.contentBottomLimitPt;
  const maxBodyHeight = topY - bottomLimit;

  const toRgb = (c: RgbTuple) => rgb(c.r, c.g, c.b);
  const colorBlack = toRgb(T.colors.textBlack);
  const colorMuted = toRgb(T.colors.textMuted);
  const colorBorderDark = toRgb(T.colors.borderDark);
  const colorBorderLight = toRgb(T.colors.borderLight);
  const colorHeaderFill = toRgb(T.colors.headerFill);
  const colorMetaFill = toRgb(T.colors.metaLabelFill);
  const colorRuleGray = toRgb(T.colors.ruleGray);

  const pages: PDFPage[] = [];
  let page: PDFPage = pdfDoc.addPage([pageWidth, pageHeight]);
  pages.push(page);
  let cursorY = topY;

  const startNewPage = () => {
    page = pdfDoc.addPage([pageWidth, pageHeight]);
    pages.push(page);
    cursorY = topY;
  };

  const ensureSpace = (neededHeight: number) => {
    if (cursorY - neededHeight < bottomLimit && cursorY < topY - 1) {
      startNewPage();
    }
  };

  /**
   * Vẽ một dòng văn bản đã tách font run theo đúng baseline `baselineY`.
   */
  const drawVisualLine = (
    targetPage: PDFPage,
    line: WrappedVisualLine,
    x: number,
    baselineY: number,
    size: number,
    color = colorBlack,
    align: 'left' | 'center' | 'right' = 'left',
    boxWidth = contentWidth
  ) => {
    if (line.runs.length === 0) return;
    let drawX = x;
    if (align === 'center') {
      drawX = x + Math.max(0, (boxWidth - line.width) / 2);
    } else if (align === 'right') {
      drawX = x + Math.max(0, boxWidth - line.width);
    }

    for (const run of line.runs) {
      if (!run.text) continue;
      targetPage.drawText(run.text, {
        x: drawX,
        y: baselineY,
        size,
        font: run.font,
        color,
      });
      drawX += run.font.widthOfTextAtSize(run.text, size);
    }
  };

  const drawWrappedLines = (
    lines: WrappedVisualLine[],
    x: number,
    size: number,
    lineStep: number,
    options?: {
      color?: ReturnType<typeof rgb>;
      align?: 'left' | 'center' | 'right';
      boxWidth?: number;
    }
  ) => {
    const color = options?.color ?? colorBlack;
    const align = options?.align ?? 'left';
    const boxWidth = options?.boxWidth ?? contentWidth;
    const ascentOffset = size * 0.82;

    for (const line of lines) {
      ensureSpace(lineStep);
      drawVisualLine(page, line, x, cursorY - ascentOffset, size, color, align, boxWidth);
      cursorY -= lineStep;
    }
  };

  // ===========================================================================
  // 1. PHẦN TIÊU ĐỀ CHÍNH (CĂN GIỮA, IN HOA, IN ĐẬM, 16PT, CHỮ ĐEN)
  // ===========================================================================
  const superTitleSize = T.fontSizesPt.superTitle;
  const superTitleStep = superTitleSize * T.lineHeight.heading;
  const superTitleLines = wrapPlainText(
    normalizeExportUnicode(model.superTitle).toUpperCase(),
    contentWidth,
    'bold',
    superTitleSize,
    fonts
  );
  drawWrappedLines(superTitleLines, marginLeft, superTitleSize, superTitleStep, {
    align: 'center',
    color: colorBlack,
  });
  cursorY -= T.spacingPt.afterSuperTitle;

  const docTitleSize = T.fontSizesPt.documentTitle;
  const docTitleStep = docTitleSize * T.lineHeight.heading;
  const docTitleLines = wrapPlainText(
    normalizeExportUnicode(model.documentTitle).toUpperCase(),
    contentWidth,
    'bold',
    docTitleSize,
    fonts
  );
  drawWrappedLines(docTitleLines, marginLeft, docTitleSize, docTitleStep, {
    align: 'center',
    color: colorBlack,
  });
  cursorY -= T.spacingPt.afterDocumentTitle;

  if (model.frameworkLabel && model.frameworkLabel.trim()) {
    const fwSize = T.fontSizesPt.notice;
    const fwStep = fwSize * T.lineHeight.notice;
    const fwLines = wrapPlainText(model.frameworkLabel, contentWidth, 'italic', fwSize, fonts);
    drawWrappedLines(fwLines, marginLeft, fwSize, fwStep, {
      align: 'center',
      color: colorMuted,
    });
  }

  cursorY -= 4;
  page.drawLine({
    start: { x: marginLeft, y: cursorY },
    end: { x: marginLeft + contentWidth, y: cursorY },
    thickness: 0.75,
    color: colorBorderDark,
  });
  cursorY -= T.spacingPt.afterFrameworkLabel;

  // ===========================================================================
  // 2. BẢNG THÔNG TIN CHUNG
  // ===========================================================================
  if (model.metadataRows.length > 0) {
    const metaSize = T.fontSizesPt.metadata;
    const metaStep = metaSize * T.lineHeight.table;
    const padX = T.table.cellPadLeftRightPt;
    const padY = T.table.cellPadTopBottomPt;
    const labelW = contentWidth * 0.32;
    const valW = contentWidth - labelW;

    for (const row of model.metadataRows) {
      const labelLines = wrapPlainText(row.label, labelW - 2 * padX, 'bold', metaSize, fonts);
      const valLines = wrapPlainText(row.value || '—', valW - 2 * padX, 'regular', metaSize, fonts);
      const lineCount = Math.max(labelLines.length, valLines.length, 1);
      const rowH = lineCount * metaStep + 2 * padY;

      ensureSpace(rowH);

      const rectY = cursorY - rowH;
      page.drawRectangle({
        x: marginLeft,
        y: rectY,
        width: labelW,
        height: rowH,
        color: colorMetaFill,
        borderColor: colorBorderLight,
        borderWidth: T.table.innerBorderPt,
      });
      page.drawRectangle({
        x: marginLeft + labelW,
        y: rectY,
        width: valW,
        height: rowH,
        borderColor: colorBorderLight,
        borderWidth: T.table.innerBorderPt,
      });

      const ascent = metaSize * 0.82;
      labelLines.forEach((ln, idx) => {
        drawVisualLine(
          page,
          ln,
          marginLeft + padX,
          cursorY - padY - ascent - idx * metaStep,
          metaSize,
          colorBlack,
          'left',
          labelW - 2 * padX
        );
      });
      valLines.forEach((ln, idx) => {
        drawVisualLine(
          page,
          ln,
          marginLeft + labelW + padX,
          cursorY - padY - ascent - idx * metaStep,
          metaSize,
          colorBlack,
          'left',
          valW - 2 * padX
        );
      });

      cursorY -= rowH;
    }

    cursorY -= T.spacingPt.afterMetadataBlock;
  }

  // Ghi chú bản dự thảo / hướng dẫn
  if (model.draftNotice && model.draftNotice.trim()) {
    const cleanNoticeBody = normalizeExportUnicode(model.draftNotice)
      .replace(/^Lưu ý\s*:?\s*/i, '')
      .trim();
    const noticeSize = T.fontSizesPt.notice;
    const noticeStep = noticeSize * T.lineHeight.notice;
    const noticeLines = wrapStyledSpans(
      [
        { text: 'Lưu ý: ', style: 'boldItalic' },
        { text: cleanNoticeBody, style: 'italic' },
      ],
      contentWidth,
      noticeSize,
      fonts
    );
    drawWrappedLines(noticeLines, marginLeft, noticeSize, noticeStep, {
      color: colorMuted,
    });
    cursorY -= T.spacingPt.afterNotice;
  }

  // ===========================================================================
  // 3. HELPER VẼ BẢNG ĐA TRANG (LẶP HEADER, TỰ ĐIỀU CHỈNH CHIỀU CAO, KHÔNG TRÀN)
  // ===========================================================================
  const renderTable = (headers: string[], colWidthsPercent: number[], rows: string[][]) => {
    const colCount = Math.max(headers.length, 1);
    const totalPct = colWidthsPercent.reduce((s, p) => s + (Number(p) || 0), 0) || 100;
    const colWidths = headers.map((_, i) => {
      const pct = Number(colWidthsPercent[i]) || 100 / colCount;
      return (contentWidth * pct) / totalPct;
    });

    const isDense = colCount >= T.table.denseColumnThreshold;
    const hdrSize = isDense ? T.fontSizesPt.denseTableHeader : T.fontSizesPt.tableHeader;
    const cellSize = isDense ? T.fontSizesPt.denseTableBody : T.fontSizesPt.tableBody;
    const hdrStep = hdrSize * T.lineHeight.table;
    const cellStep = cellSize * T.lineHeight.table;
    const padX = isDense ? 4 : T.table.cellPadLeftRightPt;
    const padY = T.table.cellPadTopBottomPt;

    const wrappedHeaders = headers.map((h, ci) =>
      wrapPlainText(h, Math.max(16, colWidths[ci] - 2 * padX), 'bold', hdrSize, fonts)
    );
    const maxHdrLines = Math.max(1, ...wrappedHeaders.map((l) => l.length));
    const hdrH = maxHdrLines * hdrStep + 2 * padY;

    const drawTableHeader = () => {
      let x = marginLeft;
      const rectY = cursorY - hdrH;
      const ascent = hdrSize * 0.82;
      for (let ci = 0; ci < headers.length; ci++) {
        const w = colWidths[ci];
        page.drawRectangle({
          x,
          y: rectY,
          width: w,
          height: hdrH,
          color: colorHeaderFill,
          borderColor: colorBorderDark,
          borderWidth: T.table.outerBorderPt,
        });
        const colLines = wrappedHeaders[ci];
        const textBlockH = colLines.length * hdrStep;
        const verticalCenterOffset = Math.max(0, (hdrH - 2 * padY - textBlockH) / 2);
        colLines.forEach((ln, li) => {
          drawVisualLine(
            page,
            ln,
            x + padX,
            cursorY - padY - verticalCenterOffset - ascent - li * hdrStep,
            hdrSize,
            colorBlack,
            'center',
            Math.max(12, w - 2 * padX)
          );
        });
        x += w;
      }
      cursorY -= hdrH;
    };

    const maxSinglePageRowH = maxBodyHeight - hdrH - 6;

    // Pre-wrap toàn bộ hàng để biết chính xác chiều cao hàng đầu tiên -> tuyệt đối KHÔNG để header bảng mồ côi cuối trang
    const preWrappedRows = rows.map((row) =>
      headers.map((_, ci) => {
        const rawCell = row[ci] ?? '';
        const text = rawCell.trim() ? rawCell : '—';
        return wrapPlainText(text, Math.max(16, colWidths[ci] - 2 * padX), 'regular', cellSize, fonts);
      })
    );

    const firstRowMaxLines =
      preWrappedRows.length > 0 ? Math.max(1, ...preWrappedRows[0].map((l) => l.length)) : 1;
    const firstRowFullH = firstRowMaxLines * cellStep + 2 * padY;
    const minFirstRowNeed =
      firstRowFullH <= maxSinglePageRowH
        ? hdrH + firstRowFullH
        : hdrH + cellStep * 4 + 2 * padY;

    if (cursorY - minFirstRowNeed < bottomLimit && cursorY < topY - 1) {
      startNewPage();
    }
    drawTableHeader();

    for (const wrappedCols of preWrappedRows) {
      const maxLines = Math.max(1, ...wrappedCols.map((l) => l.length));
      const fullRowH = maxLines * cellStep + 2 * padY;

      // Trường hợp 1: Hàng vừa trong 1 trang -> giữ nguyên vẹn không tách ngang (chống vỡ hàng)
      if (fullRowH <= maxSinglePageRowH) {
        if (cursorY - fullRowH < bottomLimit) {
          startNewPage();
          drawTableHeader();
        }

        let x = marginLeft;
        const rectY = cursorY - fullRowH;
        const ascent = cellSize * 0.82;
        for (let ci = 0; ci < headers.length; ci++) {
          const w = colWidths[ci];
          page.drawRectangle({
            x,
            y: rectY,
            width: w,
            height: fullRowH,
            borderColor: colorBorderLight,
            borderWidth: T.table.innerBorderPt,
          });
          // Căn giữa cột STT hoặc cột số ngắn khi phù hợp
          const isNarrowNumericCol =
            colWidthsPercent[ci] <= 12 &&
            wrappedCols[ci].length === 1 &&
            wrappedCols[ci][0].width < w * 0.55;
          wrappedCols[ci].forEach((ln, li) => {
            drawVisualLine(
              page,
              ln,
              x + padX,
              cursorY - padY - ascent - li * cellStep,
              cellSize,
              colorBlack,
              isNarrowNumericCol ? 'center' : 'left',
              Math.max(12, w - 2 * padX)
            );
          });
          x += w;
        }
        cursorY -= fullRowH;
      } else {
        // Trường hợp 2: Hàng siêu dài (> 1 trang) -> cắt mượt theo từng lát dòng, lặp lại header
        let startIdx = 0;
        while (startIdx < maxLines) {
          const availableH = cursorY - bottomLimit;
          const availLines = Math.floor((availableH - 2 * padY) / cellStep);
          if (availLines < 3) {
            startNewPage();
            drawTableHeader();
            continue;
          }
          const sliceCount = Math.min(availLines, maxLines - startIdx);
          const sliceH = sliceCount * cellStep + 2 * padY;
          const rectY = cursorY - sliceH;
          const ascent = cellSize * 0.82;

          let x = marginLeft;
          for (let ci = 0; ci < headers.length; ci++) {
            const w = colWidths[ci];
            page.drawRectangle({
              x,
              y: rectY,
              width: w,
              height: sliceH,
              borderColor: colorBorderLight,
              borderWidth: T.table.innerBorderPt,
            });
            const visible = wrappedCols[ci].slice(startIdx, startIdx + sliceCount);
            visible.forEach((ln, li) => {
              drawVisualLine(
                page,
                ln,
                x + padX,
                cursorY - padY - ascent - li * cellStep,
                cellSize,
                colorBlack,
                'left',
                Math.max(12, w - 2 * padX)
              );
            });
            x += w;
          }

          cursorY -= sliceH;
          startIdx += sliceCount;
          if (startIdx < maxLines) {
            startNewPage();
            drawTableHeader();
          }
        }
      }
    }

    cursorY -= T.spacingPt.afterTable;
  };

  // ===========================================================================
  // 4. RENDER CÁC MỤC LỚN VÀ KHỐI NỘI DUNG
  // ===========================================================================
  const bodySize = T.fontSizesPt.body;
  const bodyStep = bodySize * T.lineHeight.body;
  const headingSize = T.fontSizesPt.sectionHeading;
  const headingStep = headingSize * T.lineHeight.heading;
  const subHeadingSize = T.fontSizesPt.subHeading;
  const subHeadingStep = subHeadingSize * T.lineHeight.heading;

  const renderBlock = (block: ExportSectionBlock) => {
    if (block.kind === 'paragraph') {
      const spans: StyledSpan[] = [];
      if (block.label) {
        spans.push({ text: `${block.label}: `, style: 'bold' });
      }
      spans.push({
        text: block.text,
        style: block.italic ? 'italic' : 'regular',
      });
      const wrapped = wrapStyledSpans(spans, contentWidth, bodySize, fonts);
      drawWrappedLines(wrapped, marginLeft, bodySize, bodyStep, {
        color: block.italic && !block.label ? colorMuted : colorBlack,
      });
      cursorY -= T.spacingPt.afterParagraph;
      return;
    }

    if (block.kind === 'bullet_list') {
      if (block.subHeading) {
        cursorY -= T.spacingPt.beforeSubHeading;
        const subLines = wrapPlainText(
          block.subHeading,
          contentWidth,
          'bold',
          subHeadingSize,
          fonts
        );
        const subH = subLines.length * subHeadingStep + T.spacingPt.afterSubHeading;
        // Chống mồ côi tiêu đề nhỏ cuối trang
        ensureSpace(subH + bodyStep * 2);
        drawWrappedLines(subLines, marginLeft, subHeadingSize, subHeadingStep, {
          color: colorBlack,
        });
        cursorY -= T.spacingPt.afterSubHeading;
      }

      const bulletPrefix = '• ';
      const bulletIndent = T.spacingPt.bulletIndent;
      const bulletPrefixW = measureStringWidth(bulletPrefix, 'regular', bodySize, fonts);
      const itemTextX = marginLeft + bulletIndent + bulletPrefixW;
      const itemTextMaxW = contentWidth - bulletIndent - bulletPrefixW;
      const bulletRuns = splitToFontRuns(bulletPrefix, 'regular', fonts);

      for (const item of block.items) {
        const itemLines = wrapPlainText(item, itemTextMaxW, 'regular', bodySize, fonts);
        const ascent = bodySize * 0.82;
        itemLines.forEach((ln, li) => {
          ensureSpace(bodyStep);
          if (li === 0) {
            drawVisualLine(
              page,
              { runs: bulletRuns, width: bulletPrefixW },
              marginLeft + bulletIndent,
              cursorY - ascent,
              bodySize,
              colorBlack,
              'left',
              bulletPrefixW
            );
          }
          drawVisualLine(
            page,
            ln,
            itemTextX,
            cursorY - ascent,
            bodySize,
            colorBlack,
            'left',
            itemTextMaxW
          );
          cursorY -= bodyStep;
        });
        cursorY -= T.spacingPt.afterBulletItem;
      }
      cursorY -= 2;
      return;
    }

    // Table block
    renderTable(block.headers, block.colWidthsPercent, block.rows);
  };

  for (let sIdx = 0; sIdx < model.sections.length; sIdx++) {
    const sec = model.sections[sIdx];
    if (sIdx > 0 && cursorY < topY - 4) {
      cursorY -= T.spacingPt.beforeSectionHeading;
    }

    const headingLines = wrapPlainText(sec.heading, contentWidth, 'bold', headingSize, fonts);
    const headingH = headingLines.length * headingStep + T.spacingPt.afterSectionHeading;

    // Chống tuyệt đối tiêu đề mục lớn nằm riêng ở cuối trang!
    const firstBlock = sec.blocks[0];
    const minFollowing =
      firstBlock?.kind === 'table'
        ? T.spacingPt.keepWithNextMinContent + 30
        : T.spacingPt.keepWithNextMinContent;
    ensureSpace(headingH + minFollowing);

    drawWrappedLines(headingLines, marginLeft, headingSize, headingStep, {
      color: colorBlack,
    });
    cursorY -= T.spacingPt.afterSectionHeading;

    for (const block of sec.blocks) {
      renderBlock(block);
    }
  }

  // ===========================================================================
  // 5. CHÂN TRANG & SỐ TRANG (KHÔNG BAO GIỜ CHỒNG LÊN NỘI DUNG)
  // ===========================================================================
  const totalPages = pages.length;
  const footerSize = T.fontSizesPt.footer;
  const pageNumLabelWidthReserve = 78;

  pages.forEach((pg, idx) => {
    pg.drawLine({
      start: { x: marginLeft, y: T.footer.ruleY },
      end: { x: marginLeft + contentWidth, y: T.footer.ruleY },
      thickness: 0.4,
      color: colorRuleGray,
    });

    const leftText = normalizeExportUnicode(model.footerNote || 'Xuất từ EduFlow');
    const leftLines = wrapPlainText(
      leftText,
      contentWidth - pageNumLabelWidthReserve,
      'italic',
      footerSize,
      fonts
    );
    if (leftLines[0]) {
      drawVisualLine(
        pg,
        leftLines[0],
        marginLeft,
        T.footer.textY,
        footerSize,
        colorMuted,
        'left',
        contentWidth - pageNumLabelWidthReserve
      );
    }

    const pageNumText = `Trang ${idx + 1} / ${totalPages}`;
    const pageNumLine = wrapPlainText(pageNumText, pageNumLabelWidthReserve, 'regular', footerSize, fonts)[0];
    if (pageNumLine) {
      drawVisualLine(
        pg,
        pageNumLine,
        marginLeft + contentWidth - pageNumLabelWidthReserve,
        T.footer.textY,
        footerSize,
        colorMuted,
        'right',
        pageNumLabelWidthReserve
      );
    }
  });

  // useObjectStreams: false để tối ưu độ tương thích với mọi trình đọc PDF (Edge, Chrome, Adobe, pdfjs-dist)
  const savedBytes = await pdfDoc.save({ useObjectStreams: false });
  return {
    bytes: new Uint8Array(savedBytes),
    pageCount: totalPages,
  };
}
