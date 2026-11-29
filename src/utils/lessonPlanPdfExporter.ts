import {
  buildLessonExportDocument,
  buildLessonExportFilename,
  type LessonExportOptions,
  type TeacherExportableMaterial,
} from './lessonMaterialExportModel';
import { DOCUMENT_EXPORT_THEME, normalizeExportUnicode } from './documentExportTheme';
import { renderNormalizedDocumentToPdfBytes } from './unifiedPdfEngine';

// ==============================================================================
// EDUFLOW V2 – XUẤT GIÁO ÁN, KẾ HOẠCH TUẦN, THUYẾT GIẢNG & HỎI ĐÁP RA PDF
// ==============================================================================
// - Dùng chung `buildLessonExportDocument` với bộ xuất Word (.docx) và dùng chung
//   `renderNormalizedDocumentToPdfBytes` (pdf-lib + fontkit + Noto Serif tĩnh).
// - Nhúng trực tiếp font tĩnh Noto Serif (Regular, Bold, Italic, BoldItalic) và
//   Noto Sans Math fallback ở chế độ subsetting -> tiếng Việt sắc nét, không dính chữ,
//   tìm kiếm và sao chép chuẩn Unicode NFC trên Edge, Chrome, Adobe Reader.
// - Không chuyển tài liệu thành ảnh, không gọi CDN font, không sửa dữ liệu Supabase.
// ==============================================================================

/**
 * Tạo tệp PDF nhị phân A4 (nhúng font Noto Serif tĩnh) cho các học liệu EduFlow:
 * Giáo án theo tiết, Kế hoạch tuần, Bài thuyết giảng, Bộ câu hỏi hỏi đáp nhanh.
 */
export async function generateLessonMaterialPdfBinary(
  material: TeacherExportableMaterial,
  options?: LessonExportOptions
): Promise<{
  bytes: Uint8Array;
  pageCount: number;
  fileName: string;
}> {
  const model = buildLessonExportDocument(material, options);
  const fileName = buildLessonExportFilename(material, 'pdf', options);
  const { bytes, pageCount } = await renderNormalizedDocumentToPdfBytes(model);
  return { bytes, pageCount, fileName };
}

/**
 * Tải trực tiếp tệp PDF (.pdf) về máy giáo viên.
 */
export async function exportLessonMaterialToPdf(
  material: TeacherExportableMaterial,
  options?: LessonExportOptions
): Promise<{
  fileName: string;
  byteLength: number;
  pageCount: number;
}> {
  const { bytes, pageCount, fileName } = await generateLessonMaterialPdfBinary(material, options);
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  return { fileName, byteLength: bytes.byteLength, pageCount };
}

function escapeHtml(raw: string): string {
  return normalizeExportUnicode(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/\n/g, '<br/>');
}

/**
 * Luồng in / Lưu PDF bằng trình duyệt (tách biệt với tải tệp PDF trực tiếp).
 * Đồng bộ hoàn toàn lề A4 (30-20-20-20mm), cỡ chữ 13pt/14pt/16pt, chữ đen dễ in.
 */
export function openLessonMaterialPrintPreview(
  material: TeacherExportableMaterial,
  options?: LessonExportOptions
): void {
  const model = buildLessonExportDocument(material, options);
  const T = DOCUMENT_EXPORT_THEME;
  const bodySections = model.sections
    .map((sec) => {
      const blocksHtml = sec.blocks
        .map((b) => {
          if (b.kind === 'paragraph') {
            return `<p class="${b.italic ? 'italic' : ''}">${b.label ? `<strong>${escapeHtml(b.label)}:</strong> ` : ''}${escapeHtml(b.text)}</p>`;
          }
          if (b.kind === 'bullet_list') {
            return `${b.subHeading ? `<p class="subheading"><strong>${escapeHtml(b.subHeading)}</strong></p>` : ''}<ul>${b.items.map((it) => `<li>${escapeHtml(it)}</li>`).join('')}</ul>`;
          }
          return `<table><thead><tr>${b.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead><tbody>${b.rows.map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
        })
        .join('');
      return `<section><h2>${escapeHtml(sec.heading)}</h2>${blocksHtml}</section>`;
    })
    .join('');

  const html = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${escapeHtml(model.documentTitle)}</title><style>@page{size:A4 portrait;margin:${T.page.marginsMm.top}mm ${T.page.marginsMm.right}mm ${T.page.marginsMm.bottom}mm ${T.page.marginsMm.left}mm}body{font-family:'Times New Roman','Noto Serif',serif;font-size:${T.fontSizesPt.body}pt;line-height:${T.lineHeight.body};color:#000}p{margin:0 0 6pt 0}.super-title{text-align:center;font-size:${T.fontSizesPt.superTitle}pt;font-weight:bold;text-transform:uppercase;margin:0 0 4pt 0}h1{text-align:center;font-size:${T.fontSizesPt.documentTitle}pt;font-weight:bold;text-transform:uppercase;margin:0 0 6pt 0}.subtitle{text-align:center;font-style:italic;font-size:${T.fontSizesPt.notice}pt;color:#333;margin:0 0 10pt 0;padding-bottom:6pt;border-bottom:0.75pt solid #222}h2{font-size:${T.fontSizesPt.sectionHeading}pt;font-weight:bold;color:#000;margin:14pt 0 6pt 0;break-after:avoid;page-break-after:avoid}.subheading{font-size:${T.fontSizesPt.subHeading}pt;margin:8pt 0 3pt 0;break-after:avoid;page-break-after:avoid}ul{margin:0 0 6pt 18pt;padding:0}li{margin:0 0 3.5pt 0}table{width:100%;border-collapse:collapse;margin:6pt 0 10pt 0;font-size:${T.fontSizesPt.tableBody}pt}thead{display:table-header-group}th,td{border:0.75pt solid #222;padding:5pt 6pt;vertical-align:top;text-align:left}th{background:#f2f2f2;text-align:center;font-weight:bold}tr{break-inside:avoid}.italic{font-style:italic;color:#333}</style></head><body><p class="super-title">${escapeHtml(model.superTitle)}</p><h1>${escapeHtml(model.documentTitle)}</h1><p class="subtitle">${escapeHtml(model.frameworkLabel)}</p><table><tbody>${model.metadataRows.map((m) => `<tr><th style="width:32%;text-align:left;background:#f7f7f7">${escapeHtml(m.label)}</th><td>${escapeHtml(m.value)}</td></tr>`).join('')}</tbody></table><p class="italic"><strong>Lưu ý:</strong> ${escapeHtml(model.draftNotice)}</p>${bodySections}</body></html>`;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);
  const doc = iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();
  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => {
        if (document.body.contains(iframe)) document.body.removeChild(iframe);
      }, 1000);
    }
  }, 250);
}
