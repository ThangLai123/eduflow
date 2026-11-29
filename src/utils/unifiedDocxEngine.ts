import type {
  ExportSectionBlock,
  NormalizedExportDocument,
} from './lessonMaterialExportModel';
import {
  DOCUMENT_EXPORT_THEME,
  mmToTwip,
  normalizeExportUnicode,
  ptToHalfPt,
  ptToTwip,
} from './documentExportTheme';

type DocxModule = typeof import('docx');

// ==============================================================================
// EDUFLOW V2 – BỘ RENDER MICROSOFT WORD (.DOCX) OOXML THỐNG NHẤT
// ==============================================================================
// - Đồng bộ 100% thông số với PDF thông qua `DOCUMENT_EXPORT_THEME`:
//   * Khổ A4 dọc (210 × 297mm), Lề Trái 30mm – Phải 20mm – Trên 20mm – Dưới 20mm
//   * Font mặc định: Times New Roman Unicode (chữ đen, dễ chỉnh sửa, dễ in đen trắng)
//   * Tiêu đề chính 16pt (căn giữa, in đậm), mục lớn 14pt (keepNext), nội dung 13pt
//   * Giãn dòng 1.25x, bảng lặp header (tableHeader), chống vỡ hàng bất thường
// - Phase 06B: Nạp lười `docx` qua dynamic import khi giáo viên thực sự bấm Xuất Word
//   để không kéo thư viện Word vào initial bundle.
// ==============================================================================

const T = DOCUMENT_EXPORT_THEME;
const FONT_FAMILY = T.fonts.wordPrimaryFamily;
const CONTENT_WIDTH_TWIP = T.page.contentWidthTwip;

function buildTableBorderStyle(docx: DocxModule) {
  return {
    top: { style: docx.BorderStyle.SINGLE, size: 6, color: T.colors.hex.borderDark },
    bottom: { style: docx.BorderStyle.SINGLE, size: 6, color: T.colors.hex.borderDark },
    left: { style: docx.BorderStyle.SINGLE, size: 6, color: T.colors.hex.borderDark },
    right: { style: docx.BorderStyle.SINGLE, size: 6, color: T.colors.hex.borderDark },
    insideHorizontal: { style: docx.BorderStyle.SINGLE, size: 4, color: T.colors.hex.borderInner },
    insideVertical: { style: docx.BorderStyle.SINGLE, size: 4, color: T.colors.hex.borderInner },
  };
}

function makeMultiLineRuns(
  docx: DocxModule,
  rawText: string,
  sizeHalfPt: number,
  options?: { bold?: boolean; italics?: boolean; color?: string }
) {
  const normalized = normalizeExportUnicode(rawText || '—');
  const lines = normalized.split('\n');
  return lines.map(
    (line, idx) =>
      new docx.TextRun({
        text: line,
        font: FONT_FAMILY,
        size: sizeHalfPt,
        bold: options?.bold,
        italics: options?.italics,
        color: options?.color ?? T.colors.hex.textBlack,
        break: idx > 0 ? 1 : undefined,
      })
  );
}

function renderBlockToDocxNodes(
  docx: DocxModule,
  block: ExportSectionBlock
) {
  const { AlignmentType, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, VerticalAlign, WidthType } = docx;
  const TABLE_BORDER_STYLE = buildTableBorderStyle(docx);
  const bodySize = ptToHalfPt(T.fontSizesPt.body);
  const subHeadingSize = ptToHalfPt(T.fontSizesPt.subHeading);

  if (block.kind === 'paragraph') {
    const runs = [];
    if (block.label) {
      runs.push(
        new TextRun({
          text: `${normalizeExportUnicode(block.label)}: `,
          font: FONT_FAMILY,
          size: bodySize,
          bold: true,
          color: T.colors.hex.textBlack,
        })
      );
    }
    runs.push(
      ...makeMultiLineRuns(docx, block.text, bodySize, {
        italics: Boolean(block.italic),
        color: block.italic && !block.label ? T.colors.hex.textMuted : T.colors.hex.textBlack,
      })
    );
    return [
      new Paragraph({
        spacing: {
          before: ptToTwip(2),
          after: ptToTwip(T.spacingPt.afterParagraph),
          line: T.lineHeight.docxBodyLine,
        },
        children: runs,
      }),
    ];
  }

  if (block.kind === 'bullet_list') {
    const nodes = [];
    if (block.subHeading) {
      nodes.push(
        new Paragraph({
          keepNext: true,
          spacing: {
            before: ptToTwip(T.spacingPt.beforeSubHeading),
            after: ptToTwip(T.spacingPt.afterSubHeading),
            line: T.lineHeight.docxBodyLine,
          },
          children: [
            new TextRun({
              text: normalizeExportUnicode(block.subHeading),
              font: FONT_FAMILY,
              size: subHeadingSize,
              bold: true,
              color: T.colors.hex.textBlack,
            }),
          ],
        })
      );
    }

    for (const item of block.items) {
      nodes.push(
        new Paragraph({
          indent: {
            left: mmToTwip(9),
            hanging: mmToTwip(3.5),
          },
          spacing: {
            before: ptToTwip(1),
            after: ptToTwip(T.spacingPt.afterBulletItem),
            line: T.lineHeight.docxBodyLine,
          },
          children: [
            new TextRun({
              text: `• ${normalizeExportUnicode(item)}`,
              font: FONT_FAMILY,
              size: bodySize,
              color: T.colors.hex.textBlack,
            }),
          ],
        })
      );
    }
    return nodes;
  }

  // Table block
  const colCount = Math.max(block.headers.length, 1);
  const isDense = colCount >= T.table.denseColumnThreshold;
  const headerSize = ptToHalfPt(
    isDense ? T.fontSizesPt.denseTableHeader : T.fontSizesPt.tableHeader
  );
  const cellSize = ptToHalfPt(
    isDense ? T.fontSizesPt.denseTableBody : T.fontSizesPt.tableBody
  );
  const totalPct = block.colWidthsPercent.reduce((s, p) => s + (Number(p) || 0), 0) || 100;
  const colWidths = block.headers.map((_, idx) => {
    const pct = Number(block.colWidthsPercent[idx]) || 100 / colCount;
    return Math.round((CONTENT_WIDTH_TWIP * pct) / totalPct);
  });

  const headerRow = new TableRow({
    tableHeader: true,
    cantSplit: true,
    children: block.headers.map(
      (hdr, colIdx) =>
        new TableCell({
          width: { size: colWidths[colIdx] || 1800, type: WidthType.DXA },
          verticalAlign: VerticalAlign.CENTER,
          shading: {
            type: ShadingType.SOLID,
            fill: T.colors.hex.headerFill,
            color: 'auto',
          },
          margins: T.table.docxCellMarginsTwip,
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { before: 20, after: 20, line: T.lineHeight.docxTableLine },
              children: makeMultiLineRuns(docx, hdr, headerSize, { bold: true }),
            }),
          ],
        })
    ),
  });

  const dataRows = block.rows.map((row) => {
    const maxCellLength = row.reduce((m, c) => Math.max(m, (c || '').length), 0);
    // Hàng quá dài (> 900 ký tự) cho phép Word tự chảy mượt sang trang sau, tránh khoảng trắng lớn
    const shouldCantSplit = maxCellLength <= 900;

    return new TableRow({
      cantSplit: shouldCantSplit,
      children: block.headers.map((_, colIdx) => {
        const cellText = row[colIdx] ?? '—';
        const isNarrowNumeric =
          (block.colWidthsPercent[colIdx] || 20) <= 12 && cellText.trim().length <= 12;
        return new TableCell({
          width: { size: colWidths[colIdx] || 1800, type: WidthType.DXA },
          margins: T.table.docxCellMarginsTwip,
          children: [
            new Paragraph({
              alignment: isNarrowNumeric ? AlignmentType.CENTER : AlignmentType.LEFT,
              spacing: { before: 20, after: 20, line: T.lineHeight.docxTableLine },
              children: makeMultiLineRuns(docx, cellText || '—', cellSize),
            }),
          ],
        });
      }),
    });
  });

  return [
    new Table({
      width: { size: CONTENT_WIDTH_TWIP, type: WidthType.DXA },
      borders: TABLE_BORDER_STYLE,
      rows: [headerRow, ...dataRows],
    }),
    new Paragraph({
      spacing: { before: 0, after: ptToTwip(T.spacingPt.afterTable) },
      children: [],
    }),
  ];
}

/**
 * Render một tài liệu chuẩn hóa `NormalizedExportDocument` thành tệp OOXML `.docx` thực thụ.
 */
export async function renderNormalizedDocumentToDocxBytes(
  model: NormalizedExportDocument
): Promise<Uint8Array> {
  const docx = await import('docx');
  const {
    AlignmentType,
    Document,
    Footer,
    Packer,
    PageNumber,
    Paragraph,
    ShadingType,
    Table,
    TableCell,
    TableRow,
    TextRun,
    WidthType,
  } = docx;
  const TABLE_BORDER_STYLE = buildTableBorderStyle(docx);
  const children: Array<InstanceType<typeof Paragraph> | InstanceType<typeof Table>> = [];

  const superTitleSize = ptToHalfPt(T.fontSizesPt.superTitle);
  const docTitleSize = ptToHalfPt(T.fontSizesPt.documentTitle);
  const sectionHeadingSize = ptToHalfPt(T.fontSizesPt.sectionHeading);
  const metaSize = ptToHalfPt(T.fontSizesPt.metadata);
  const noticeSize = ptToHalfPt(T.fontSizesPt.notice);
  const footerSize = ptToHalfPt(T.fontSizesPt.footer);

  // 1. Tiêu đề chính (căn giữa, in hoa, in đậm, 16pt, chữ đen)
  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      keepNext: true,
      spacing: { before: 0, after: ptToTwip(T.spacingPt.afterSuperTitle), line: 276 },
      children: [
        new TextRun({
          text: normalizeExportUnicode(model.superTitle).toUpperCase(),
          font: FONT_FAMILY,
          size: superTitleSize,
          bold: true,
          color: T.colors.hex.textBlack,
        }),
      ],
    })
  );

  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      keepNext: true,
      spacing: { before: 0, after: ptToTwip(T.spacingPt.afterDocumentTitle), line: 276 },
      children: [
        new TextRun({
          text: normalizeExportUnicode(model.documentTitle).toUpperCase(),
          font: FONT_FAMILY,
          size: docTitleSize,
          bold: true,
          color: T.colors.hex.textBlack,
        }),
      ],
    })
  );

  if (model.frameworkLabel && model.frameworkLabel.trim()) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 0, after: ptToTwip(T.spacingPt.afterFrameworkLabel), line: 264 },
        children: [
          new TextRun({
            text: normalizeExportUnicode(model.frameworkLabel),
            font: FONT_FAMILY,
            size: noticeSize,
            italics: true,
            color: T.colors.hex.textMuted,
          }),
        ],
      })
    );
  }

  // 2. Bảng thông tin chung
  if (model.metadataRows.length > 0) {
    const labelW = Math.round(CONTENT_WIDTH_TWIP * 0.32);
    const valW = CONTENT_WIDTH_TWIP - labelW;
    children.push(
      new Table({
        width: { size: CONTENT_WIDTH_TWIP, type: WidthType.DXA },
        borders: TABLE_BORDER_STYLE,
        rows: model.metadataRows.map(
          (row) =>
            new TableRow({
              cantSplit: true,
              children: [
                new TableCell({
                  width: { size: labelW, type: WidthType.DXA },
                  shading: {
                    type: ShadingType.SOLID,
                    fill: T.colors.hex.metaLabelFill,
                    color: 'auto',
                  },
                  margins: T.table.docxCellMarginsTwip,
                  children: [
                    new Paragraph({
                      spacing: { before: 20, after: 20, line: T.lineHeight.docxTableLine },
                      children: makeMultiLineRuns(docx, row.label, metaSize, { bold: true }),
                    }),
                  ],
                }),
                new TableCell({
                  width: { size: valW, type: WidthType.DXA },
                  margins: T.table.docxCellMarginsTwip,
                  children: [
                    new Paragraph({
                      spacing: { before: 20, after: 20, line: T.lineHeight.docxTableLine },
                      children: makeMultiLineRuns(docx, row.value || '—', metaSize),
                    }),
                  ],
                }),
              ],
            })
        ),
      })
    );
  }

  // 3. Lưu ý bản dự thảo / hướng dẫn
  if (model.draftNotice && model.draftNotice.trim()) {
    const cleanNoticeBody = normalizeExportUnicode(model.draftNotice)
      .replace(/^Lưu ý\s*:?\s*/i, '')
      .trim();
    children.push(
      new Paragraph({
        spacing: {
          before: ptToTwip(T.spacingPt.afterMetadataBlock),
          after: ptToTwip(T.spacingPt.afterNotice),
          line: T.lineHeight.docxTableLine,
        },
        children: [
          new TextRun({
            text: 'Lưu ý: ',
            font: FONT_FAMILY,
            size: noticeSize,
            bold: true,
            italics: true,
            color: T.colors.hex.textMuted,
          }),
          new TextRun({
            text: cleanNoticeBody,
            font: FONT_FAMILY,
            size: noticeSize,
            italics: true,
            color: T.colors.hex.textMuted,
          }),
        ],
      })
    );
  }

  // 4. Các mục nội dung
  for (const sec of model.sections) {
    children.push(
      new Paragraph({
        keepNext: true,
        spacing: {
          before: ptToTwip(T.spacingPt.beforeSectionHeading),
          after: ptToTwip(T.spacingPt.afterSectionHeading),
          line: T.lineHeight.docxBodyLine,
        },
        children: [
          new TextRun({
            text: normalizeExportUnicode(sec.heading),
            font: FONT_FAMILY,
            size: sectionHeadingSize,
            bold: true,
            color: T.colors.hex.textBlack,
          }),
        ],
      })
    );

    for (const block of sec.blocks) {
      children.push(...renderBlockToDocxNodes(docx, block));
    }
  }

  const doc = new Document({
    creator: 'EduFlow',
    title: normalizeExportUnicode(model.documentTitle),
    description: normalizeExportUnicode(model.superTitle),
    sections: [
      {
        properties: {
          page: {
            size: {
              width: mmToTwip(T.page.widthMm),
              height: mmToTwip(T.page.heightMm),
            },
            margin: {
              top: mmToTwip(T.page.marginsMm.top),
              right: mmToTwip(T.page.marginsMm.right),
              bottom: mmToTwip(T.page.marginsMm.bottom),
              left: mmToTwip(T.page.marginsMm.left),
            },
          },
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: `${normalizeExportUnicode(model.footerNote)}   |   Trang `,
                    font: FONT_FAMILY,
                    size: footerSize,
                    color: T.colors.hex.textMuted,
                  }),
                  new TextRun({
                    children: [PageNumber.CURRENT],
                    font: FONT_FAMILY,
                    size: footerSize,
                    color: T.colors.hex.textMuted,
                  }),
                  new TextRun({
                    text: ' / ',
                    font: FONT_FAMILY,
                    size: footerSize,
                    color: T.colors.hex.textMuted,
                  }),
                  new TextRun({
                    children: [PageNumber.TOTAL_PAGES],
                    font: FONT_FAMILY,
                    size: footerSize,
                    color: T.colors.hex.textMuted,
                  }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  const arrayBuffer = await Packer.toArrayBuffer(doc);
  return new Uint8Array(arrayBuffer);
}
