import mammoth from 'mammoth';
import { readPdfDocument } from './pdfParser';
import type { ParsedLessonPlan } from '../types';

/**
 * Trích xuất cấu trúc giáo án từ tệp văn bản DOCX hoặc PDF.
 * Hỗ trợ tiếng Việt đầy đủ và bảo toàn các công thức Toán học.
 */
export async function parseLessonPlanFile(
  file: File,
  onProgress?: (progress: number, message: string) => void
): Promise<ParsedLessonPlan> {
  const fileName = file.name;
  const fileSize = file.size;
  const lowerName = fileName.toLowerCase();

  let fullText = '';
  let isScanned = false;
  let fileType: 'docx' | 'pdf' | 'text' = 'text';

  onProgress?.(10, `Đang phân tích tệp: ${fileName}...`);

  if (lowerName.endsWith('.docx') || file.type.includes('wordprocessingml')) {
    fileType = 'docx';
    onProgress?.(30, 'Đang đọc cấu trúc tệp Word (.docx)...');
    try {
      const arrayBuffer = await file.arrayBuffer();
      const result = await mammoth.extractRawText({ arrayBuffer });
      fullText = result.value || '';
    } catch (err: any) {
      throw new Error(`Lỗi khi đọc tệp DOCX: ${err.message || 'Tệp có thể bị hỏng hoặc có mật khẩu bảo vệ'}`);
    }
  } else if (lowerName.endsWith('.pdf') || file.type === 'application/pdf') {
    fileType = 'pdf';
    onProgress?.(30, 'Đang đọc các trang tài liệu PDF...');
    try {
      const pdfData = await readPdfDocument(file, (p, msg) => {
        onProgress?.(30 + Math.floor(p * 0.4), msg);
      });
      isScanned = pdfData.isScanned;

      // Ghép toàn bộ văn bản từ các trang PDF
      const pageTexts: string[] = [];
      for (const page of pdfData.pages) {
        const lines = page.lines.map((l) => l.text).filter((t) => t.trim().length > 0);
        if (lines.length > 0) {
          pageTexts.push(lines.join('\n'));
        }
      }
      fullText = pageTexts.join('\n\n');
    } catch (err: any) {
      throw new Error(`Lỗi khi đọc tệp PDF: ${err.message || 'Tệp PDF bị lỗi hoặc không có quyền truy cập'}`);
    }
  } else if (lowerName.endsWith('.txt')) {
    fileType = 'text';
    fullText = await file.text();
  } else {
    throw new Error('Định dạng tệp không được hỗ trợ. Vui lòng tải lên file Microsoft Word (.docx) hoặc Adobe PDF (.pdf).');
  }

  onProgress?.(75, 'Đang trích xuất mục tiêu, yêu cầu cần đạt và kiến thức trọng tâm...');

  const cleanedText = fullText.replace(/\r\n/g, '\n').trim();

  if (cleanedText.length < 30) {
    throw new Error(
      'Không đọc được nội dung văn bản từ tệp giáo án (tài liệu rỗng hoặc PDF scan mờ không có lớp văn bản). Vui lòng kiểm tra lại tệp!'
    );
  }

  // Phân tích bóc tách các mục giáo án
  const parsed = extractStructuredLessonSections(cleanedText, fileName);

  onProgress?.(100, 'Đã hoàn tất trích xuất giáo án.');

  return {
    fileName,
    fileSize,
    fileType,
    lessonTitle: parsed.lessonTitle,
    detectedSubject: parsed.detectedSubject,
    detectedGrade: parsed.detectedGrade,
    objectives: parsed.objectives,
    requiredOutcomes: parsed.requiredOutcomes,
    keyTopics: parsed.keyTopics,
    teachingContent: parsed.teachingContent,
    exercisesAndExamples: parsed.exercisesAndExamples,
    fullText: cleanedText,
    isScanned
  };
}

/**
 * Phân tích cú pháp văn bản giáo án tiếng Việt chuẩn GDPT
 */
function extractStructuredLessonSections(text: string, fallbackFileName: string) {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);

  // 1. Tìm tiêu đề bài học
  let lessonTitle = '';
  const titlePatterns = [
    /(?:BÀI|TIẾT|CHUYÊN ĐỀ|CHỦ ĐỀ)\s*([0-9IVX]+)?\s*[:.-]\s*(.+)/i,
    /(?:TÊN BÀI DẠY|TÊN BÀI HỌC|BÀI HỌC|BÀI)\s*[:.-]\s*(.+)/i,
  ];

  for (const line of lines.slice(0, 15)) {
    for (const pattern of titlePatterns) {
      const match = line.match(pattern);
      if (match && match[match.length - 1].length > 3) {
        lessonTitle = match[match.length - 1].trim();
        break;
      }
    }
    if (lessonTitle) break;
  }

  if (!lessonTitle) {
    // Dự phòng: Tìm dòng in hoa nổi bật ở phần đầu
    for (const line of lines.slice(0, 8)) {
      if (line.length > 5 && line.length < 90 && line === line.toUpperCase() && !line.includes('TRƯỜNG') && !line.includes('GIÁO VIÊN')) {
        lessonTitle = line;
        break;
      }
    }
  }

  // Nếu vẫn chưa có, lấy từ tên file
  if (!lessonTitle) {
    lessonTitle = fallbackFileName.replace(/\.[^/.]+$/, '').replace(/[_-]/g, ' ');
  }

  // 2. Nhận diện môn học và khối lớp
  let detectedSubject: string | undefined;
  let detectedGrade: string | undefined;

  const subjectMatch = text.slice(0, 1500).match(/(?:MÔN|MÔN HỌC)\s*[:.-]?\s*([A-Za-zÀ-ỹ\s]+)/i);
  if (subjectMatch) {
    const s = subjectMatch[1].trim();
    if (/Toán/i.test(s)) detectedSubject = 'Toán học';
    else if (/Văn/i.test(s)) detectedSubject = 'Ngữ văn';
    else if (/Anh/i.test(s)) detectedSubject = 'Tiếng Anh';
    else if (/Tự nhiên|KHTN/i.test(s)) detectedSubject = 'Khoa học tự nhiên';
    else if (/Lịch sử/i.test(s)) detectedSubject = 'Lịch sử & Địa lí';
    else if (/Vật lí|Vật lý/i.test(s)) detectedSubject = 'Vật lí';
    else if (/Hóa/i.test(s)) detectedSubject = 'Hóa học';
    else if (/Sinh/i.test(s)) detectedSubject = 'Sinh học';
    else if (/Tin/i.test(s)) detectedSubject = 'Tin học';
  }

  const gradeMatch = text.slice(0, 1500).match(/(?:LỚP|KHỐI)\s*[:.-]?\s*([1-9]|1[0-2])\b/i);
  if (gradeMatch) {
    detectedGrade = gradeMatch[1];
  }

  // 3. Trích xuất mục tiêu (Objectives) & Yêu cầu cần đạt (Required Outcomes)
  const objectives: string[] = [];
  const requiredOutcomes: string[] = [];
  const keyTopics: string[] = [];
  const exercisesAndExamples: string[] = [];

  let currentSection: 'none' | 'objectives' | 'outcomes' | 'content' | 'exercises' = 'none';

  for (const line of lines) {
    const lower = line.toLowerCase();

    // Nhận diện chuyển vùng
    if (/(?:^I\b|mục tiêu|1\.\s*kiến thức|2\.\s*năng lực)/i.test(lower)) {
      currentSection = 'objectives';
    } else if (/(?:yêu cầu cần đạt|học sinh (?:thực hiện|làm|biết) được)/i.test(lower)) {
      currentSection = 'outcomes';
    } else if (/(?:^II\b|tiến trình|hoạt động|nội dung trọng tâm|kiến thức)/i.test(lower)) {
      currentSection = 'content';
    } else if (/(?:ví dụ|bài tập|luyện tập|vận dụng)/i.test(lower)) {
      currentSection = 'exercises';
    }

    // Thu thập nội dung theo vùng
    if (currentSection === 'objectives') {
      if (/^[-+•*]\s*/.test(line) || /^[a-d1-4]\)\s*/.test(line)) {
        objectives.push(line.replace(/^[-+•*]\s*/, '').trim());
      }
    } else if (currentSection === 'outcomes') {
      if (/^[-+•*]\s*/.test(line) || /^[a-d1-4]\)\s*/.test(line) || lower.includes('thực hiện') || lower.includes('nhận biết')) {
        requiredOutcomes.push(line.replace(/^[-+•*]\s*/, '').trim());
      }
    } else if (currentSection === 'content') {
      if (/^(?:[1-9]\.|[A-D]\.)\s+[A-ZÀ-Ỹ]/.test(line)) {
        keyTopics.push(line);
      }
    } else if (currentSection === 'exercises') {
      if (/(?:ví dụ|bài tập|bài)\s*\d+/i.test(line) || line.includes('=') || line.includes('+') || line.includes('-')) {
        if (exercisesAndExamples.length < 8) {
          exercisesAndExamples.push(line);
        }
      }
    }
  }

  // Nếu không phân tách được bằng dấu gạch đầu dòng, gom tóm tắt
  if (objectives.length === 0) {
    objectives.push('Nắm vững kiến thức trọng tâm của bài học và vận dụng vào giải bài tập.');
  }

  if (requiredOutcomes.length === 0) {
    requiredOutcomes.push('Học sinh hiểu và vận dụng được các quy tắc, khái niệm trong bài học theo chuẩn GDPT.');
  }

  // Tóm tắt nội dung chính (lấy tối đa 1500 ký tự quan trọng nhất của giáo án để tiết kiệm token)
  const teachingContent = text.slice(0, 3000);

  return {
    lessonTitle,
    detectedSubject,
    detectedGrade,
    objectives: objectives.slice(0, 8),
    requiredOutcomes: requiredOutcomes.slice(0, 8),
    keyTopics: keyTopics.slice(0, 10),
    teachingContent,
    exercisesAndExamples
  };
}
