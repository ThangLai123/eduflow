import type { GeneratedExam } from '../types';
import { buildExamExportDocument, type ExamPdfExportOptions } from './examPdfExporter';
import { renderNormalizedDocumentToDocxBytes } from './unifiedDocxEngine';

export interface ExamWordExportOptions extends ExamPdfExportOptions {
  mode?: 'exam_only' | 'answers_only' | 'combined';
}

/**
 * Tạo nội dung nhị phân Microsoft Word (.docx) OOXML thực thụ cho đề kiểm tra.
 * (KHÔNG tạo file HTML rồi đổi đuôi .doc/.docx).
 */
export async function generateExamDocxBuffer(
  exam: GeneratedExam,
  options?: ExamWordExportOptions
): Promise<Uint8Array> {
  const model = buildExamExportDocument(exam, {
    ...options,
    mode: options?.mode || 'combined',
  });
  return renderNormalizedDocumentToDocxBytes(model);
}

/**
 * XUẤT ĐỀ KIỂM TRA RA FILE MICROSOFT WORD (.DOCX) THẬT
 * - Đồng bộ khổ A4 (30-20-20-20mm), Times New Roman 13pt, tiêu đề 16pt, mục 14pt.
 * - Chỉnh sửa tự nhiên trong Microsoft Word / Google Docs / LibreOffice Writer.
 */
export async function exportExamToWord(
  exam: GeneratedExam,
  options?: ExamWordExportOptions
): Promise<{ fileName: string; byteLength: number }> {
  const mode = options?.mode || 'combined';
  const bytes = await generateExamDocxBuffer(exam, { ...options, mode });

  const sanitizedTitle = exam.title
    .trim()
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, '_');
  let suffix = 'DeKiemTra';
  if (mode === 'answers_only') suffix = 'DapAn';
  else if (mode === 'combined') suffix = 'De_Kem_DapAn';

  const fileName = `EduFlow_${suffix}_${sanitizedTitle}_${exam.grade}_Ma${exam.variantCode || '101'}.docx`;

  const blob = new Blob([bytes.buffer as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });

  if (typeof document !== 'undefined' && typeof window !== 'undefined') {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } else if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    URL.createObjectURL(blob);
  }

  return { fileName, byteLength: bytes.byteLength };
}
