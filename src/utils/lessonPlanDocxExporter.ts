import {
  buildLessonExportDocument,
  buildLessonExportFilename,
  type LessonExportOptions,
  type TeacherExportableMaterial,
} from './lessonMaterialExportModel';
import { renderNormalizedDocumentToDocxBytes } from './unifiedDocxEngine';

// ==============================================================================
// EDUFLOW V2 – XUẤT GIÁO ÁN, KẾ HOẠCH TUẦN, THUYẾT GIẢNG & HỎI ĐÁP RA WORD (.DOCX)
// ==============================================================================
// - Sử dụng thư viện chính thức `docx` qua `unifiedDocxEngine` tạo tệp OOXML (.docx)
//   thực thụ (KHÔNG phải HTML đổi đuôi).
// - Đồng bộ khổ A4 (210 × 297mm), căn lề Trái 30mm – Phải/Trên/Dưới 20mm,
//   font Times New Roman 13pt (tiêu đề 16pt, mục lớn 14pt), giãn dòng 1.25.
// - Bảng có đường viền rõ ràng, header lặp lại trên các trang (`tableHeader: true`),
//   chống tách hàng bất thường, có số trang ở footer.
// ==============================================================================

/**
 * Tạo nội dung nhị phân `.docx` thực thụ (Uint8Array) cho Giáo án tiết, Kế hoạch tuần,
 * Bài thuyết giảng và Bộ câu hỏi hỏi đáp nhanh.
 */
export async function generateLessonMaterialDocxBuffer(
  material: TeacherExportableMaterial,
  options?: LessonExportOptions
): Promise<Uint8Array> {
  const model = buildLessonExportDocument(material, options);
  return renderNormalizedDocumentToDocxBytes(model);
}

/**
 * Tải xuống tệp Microsoft Word (.docx) thật trên trình duyệt.
 */
export async function exportLessonMaterialToDocx(
  material: TeacherExportableMaterial,
  options?: LessonExportOptions
): Promise<{ fileName: string; byteLength: number }> {
  const bytes = await generateLessonMaterialDocxBuffer(material, options);
  const fileName = buildLessonExportFilename(material, 'docx', options);

  const blob = new Blob([bytes.buffer as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  return { fileName, byteLength: bytes.byteLength };
}
