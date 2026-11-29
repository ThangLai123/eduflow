import type {
  PdfReportType,
  PdfPageData,
  PdfTextLine,
  PdfAggregateReportItem,
  PdfSynthesizedStats,
  ExcelRawRecord
} from '../types';
import { validateScore } from './gradeValidator';

let cachedPdfJsLib: typeof import('pdfjs-dist/legacy/build/pdf.mjs') | null = null;

async function getPdfJsLib() {
  if (cachedPdfJsLib) return cachedPdfJsLib;
  const pdfjsLib = await import('pdfjs-dist/legacy/build/pdf.mjs');
  if (typeof window !== 'undefined' && !pdfjsLib.GlobalWorkerOptions.workerSrc) {
    try {
      pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
        'pdfjs-dist/build/pdf.worker.mjs',
        import.meta.url
      ).toString();
    } catch {
      pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;
    }
  }
  cachedPdfJsLib = pdfjsLib;
  return pdfjsLib;
}

export const MAX_PDF_FILE_SIZE = 25 * 1024 * 1024; // 25MB

/**
 * Đọc file PDF và trích xuất cấu trúc văn bản từng trang với tọa độ và dòng
 */
export async function readPdfDocument(
  file: File | ArrayBuffer,
  onProgress?: (progress: number, message: string) => void
): Promise<{
  pageCount: number;
  pages: PdfPageData[];
  isScanned: boolean;
}> {
  let arrayBuffer: ArrayBuffer;

  if (file instanceof ArrayBuffer) {
    if (file.byteLength > MAX_PDF_FILE_SIZE) {
      throw new Error(`Dung lượng file PDF vượt quá giới hạn ${(MAX_PDF_FILE_SIZE / (1024 * 1024))}MB.`);
    }
    arrayBuffer = file;
  } else {
    if (file.size > MAX_PDF_FILE_SIZE) {
      throw new Error(`Dung lượng file PDF vượt quá giới hạn ${(MAX_PDF_FILE_SIZE / (1024 * 1024))}MB.`);
    }
    arrayBuffer = await file.arrayBuffer();
  }

  const pdfjsLib = await getPdfJsLib();
  let loadingTask;
  try {
    loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(arrayBuffer),
      useSystemFonts: true
    });
  } catch (err: any) {
    throw new Error(`Không thể khởi tạo đọc PDF: ${err.message || 'Lỗi không xác định'}`);
  }

  let pdfDoc;
  try {
    pdfDoc = await loadingTask.promise;
  } catch (err: any) {
    if (err?.name === 'PasswordException') {
      throw new Error('File PDF được bảo vệ bằng mật khẩu. Vui lòng mở khóa trước khi tải lên.');
    }
    throw new Error(`Không thể mở file PDF: ${err.message || 'File có thể bị hỏng hoặc mã hóa không hợp lệ.'}`);
  }

  const pageCount = pdfDoc.numPages;
  if (pageCount === 0) {
    throw new Error('File PDF không có trang nào.');
  }

  const pages: PdfPageData[] = [];
  let totalExtractedChars = 0;

  for (let p = 1; p <= pageCount; p++) {
    if (onProgress) {
      onProgress(Math.round((p / pageCount) * 80), `Đang trích xuất trang ${p}/${pageCount}...`);
    }

    const page = await pdfDoc.getPage(p);
    const textContent = await page.getTextContent();
    const items = textContent.items as Array<{
      str: string;
      transform: number[];
      width: number;
      height: number;
    }>;

    // Nhóm các phần tử văn bản có cùng hoặc gần cùng tọa độ Y (dung sai 4px)
    const lineBuckets: Array<{
      y: number;
      items: Array<{ str: string; x: number; y: number; width: number; height: number }>;
    }> = [];

    items.forEach((it) => {
      if (!it.str || it.str.trim().length === 0) return;
      const x = it.transform[4];
      const y = it.transform[5];
      const width = it.width || 0;
      const height = it.height || 0;

      // Tìm dòng gần nhất theo tọa độ Y
      const existingLine = lineBuckets.find((line) => Math.abs(line.y - y) <= 4);
      if (existingLine) {
        existingLine.items.push({ str: it.str, x, y, width, height });
      } else {
        lineBuckets.push({
          y,
          items: [{ str: it.str, x, y, width, height }]
        });
      }
    });

    // Sắp xếp các dòng từ trên xuống dưới (tọa độ Y trong PDF giảm dần từ trên xuống)
    lineBuckets.sort((a, b) => b.y - a.y);

    // Trong mỗi dòng, sắp xếp các từ từ trái sang phải theo X
    const lines: PdfTextLine[] = lineBuckets.map((bucket) => {
      bucket.items.sort((a, b) => a.x - b.x);
      const text = bucket.items.map((i) => i.str).join(' ').replace(/\s+/g, ' ').trim();
      return {
        y: bucket.y,
        text,
        items: bucket.items
      };
    }).filter((l) => l.text.length > 0);

    const fullText = lines.map((l) => l.text).join('\n');
    totalExtractedChars += fullText.replace(/\s/g, '').length;

    // Nếu trang có ít hơn 15 ký tự văn bản, có thể là ảnh quét
    const isPageScanned = fullText.replace(/\s/g, '').length < 15;

    pages.push({
      pageNumber: p,
      lines,
      fullText,
      isScanned: isPageScanned
    });
  }

  // Toàn bộ tài liệu được coi là ảnh quét nếu trung bình mỗi trang ít hơn 25 ký tự
  const isDocumentScanned = (totalExtractedChars / pageCount) < 25;

  if (onProgress) {
    onProgress(100, 'Hoàn thành đọc văn bản PDF');
  }

  return {
    pageCount,
    pages,
    isScanned: isDocumentScanned
  };
}

/**
 * Loại bỏ dấu tiếng Việt để đối chiếu linh hoạt văn bản có dấu hoặc không dấu
 */
export function stripVietnameseDiacritics(str: string): string {
  if (!str) return '';
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

/**
 * Tự động phân loại loại tài liệu PDF: Bảng điểm, Báo cáo thống kê, hoặc Chưa xác định
 */
export function classifyPdfDocument(pages: PdfPageData[]): PdfReportType {
  const combinedRaw = pages.map((p) => p.fullText).join('\n').toLowerCase();
  const combinedUnaccented = stripVietnameseDiacritics(combinedRaw);

  // Điểm số nhận diện cho Báo cáo thống kê
  let aggScore = 0;
  const aggKeywords = [
    'báo cáo kết quả',
    'báo cáo chất lượng',
    'kết quả kiểm tra',
    'tổng số học sinh',
    'số học sinh tham gia',
    'học sinh tham gia',
    'số học sinh đạt',
    'số lượng đạt',
    'số đạt',
    'số chưa đạt',
    'chưa đạt',
    'tỷ lệ đạt',
    'tỉ lệ đạt',
    'tổng hợp kết quả',
    'thống kê chất lượng',
    'sĩ số'
  ];

  aggKeywords.forEach((kw) => {
    const kwUnaccented = stripVietnameseDiacritics(kw);
    if (combinedRaw.includes(kw) || combinedUnaccented.includes(kwUnaccented)) {
      aggScore += 3;
    }
  });

  // Điểm số nhận diện cho Bảng điểm học sinh
  let gradeScore = 0;
  const gradeKeywords = [
    'họ và tên',
    'họ tên',
    'tên học sinh',
    'bảng điểm',
    'danh sách điểm',
    'stt',
    'mã hs',
    'điểm kiểm tra',
    'điểm thi',
    'tx1',
    'tx2',
    'giữa kỳ',
    'cuối kỳ'
  ];

  gradeKeywords.forEach((kw) => {
    const kwUnaccented = stripVietnameseDiacritics(kw);
    if (combinedRaw.includes(kw) || combinedUnaccented.includes(kwUnaccented)) {
      gradeScore += 2;
    }
  });

  // Kiểm tra số lượng dòng học sinh có chứa tên và điểm
  let studentLineMatches = 0;
  pages.forEach((p) => {
    p.lines.forEach((line) => {
      // Dòng chứa tên và số từ 0 đến 10
      if (/[A-Za-zÀ-ỹ]{2,}\s+[A-Za-zÀ-ỹ]{2,}/.test(line.text) && /\b(?:10(?:\.0)?|[0-9](?:[.,][0-9])?)\b/.test(line.text)) {
        studentLineMatches++;
      }
    });
  });

  if (studentLineMatches >= 3) {
    gradeScore += 8;
  }

  // Kết luận phân loại
  if (aggScore >= 6 && aggScore > gradeScore) {
    return 'aggregate_report';
  }

  if (gradeScore >= 4 || studentLineMatches >= 3) {
    return 'grade_sheet';
  }

  return 'unclear';
}

/**
 * Trích xuất báo cáo thống kê tổng hợp từ tài liệu PDF (Hỗ trợ cả dạng đoạn văn và bảng nhiều lớp)
 */
export function extractAggregateReportsFromPdf(
  pages: PdfPageData[],
  fileItem: { id: string; name: string }
): PdfAggregateReportItem[] {
  const reports: PdfAggregateReportItem[] = [];

  pages.forEach((page) => {
    const lines = page.lines;
    const fullText = page.fullText;

    // 1. Tìm thông tin tiêu đề chung của trang
    let pageTitle = '';
    const titleMatch = fullText.match(/(BÁO\s*CÁO[^\n\r]+)/i);
    if (titleMatch) {
      pageTitle = titleMatch[1].trim();
    } else {
      pageTitle = 'Báo cáo thống kê kiểm tra';
    }

    // 2. Kiểm tra xem có cấu trúc bảng nhiều lớp trên trang này không
    // Ví dụ các cột: Lớp | Sĩ số | Tham gia | Đạt | Chưa đạt | Tỷ lệ
    let isTableFormat = false;
    let headerLineIndex = -1;
    let colIndices: Record<string, number> = {};

    lines.forEach((line, idx) => {
      const lower = line.text.toLowerCase();
      if (lower.includes('lớp') && (lower.includes('đạt') || lower.includes('tham gia') || lower.includes('sĩ số'))) {
        isTableFormat = true;
        headerLineIndex = idx;
        // Phân tích vị trí các cột
        const parts = line.text.split(/[\t|;,]/).map((p) => p.trim());
        parts.forEach((p, cIdx) => {
          const pLower = p.toLowerCase();
          if (pLower.includes('lớp')) colIndices.class = cIdx;
          if (pLower.includes('sĩ số') || pLower.includes('tổng số')) colIndices.total = cIdx;
          if (pLower.includes('tham gia') || pLower.includes('dự thi')) colIndices.participating = cIdx;
          if (pLower === 'đạt' || pLower.includes('số đạt')) colIndices.passed = cIdx;
          if (pLower.includes('chưa đạt') || pLower.includes('không đạt')) colIndices.notPassed = cIdx;
          if (pLower.includes('tỷ lệ') || pLower.includes('tỉ lệ')) colIndices.rate = cIdx;
          if (pLower.includes('điểm tb') || pLower.includes('trung bình')) colIndices.avg = cIdx;
        });
      }
    });

    if (isTableFormat && headerLineIndex !== -1) {
      // Phân tích từng dòng dữ liệu trong bảng nhiều lớp
      for (let i = headerLineIndex + 1; i < lines.length; i++) {
        const line = lines[i];
        const lower = line.text.toLowerCase();
        if (lower.includes('tổng cộng') || lower.includes('trung bình toàn khối') || lower.includes('ghi chú')) {
          continue; // Bỏ qua dòng tổng kết
        }

        // Tách các giá trị của dòng
        const tokens = line.text.split(/[\t|;,]+|\s{2,}/).map((t) => t.trim()).filter((t) => t.length > 0);
        if (tokens.length < 2) continue;

        let className = '';
        if (colIndices.class !== undefined && tokens[colIndices.class]) {
          className = tokens[colIndices.class];
        } else {
          // Tìm token có dạng tên lớp (ví dụ chứa chữ và số như 8A1, 7B, 10A)
          const classToken = tokens.find((t) => /^[0-9]{1,2}\s*[A-Za-z][A-Za-z0-9_/-]*$/.test(t));
          if (classToken) {
            className = classToken;
          } else {
            const classRegexMatch = line.text.match(/\b([0-9]{1,2}\s*[A-Za-z][A-Za-z0-9_/-]*)\b/);
            if (classRegexMatch) {
              className = classRegexMatch[1].trim();
            } else {
              // Bỏ qua STT ở đầu nếu có
              const nonSttTokens = /^\d+$/.test(tokens[0]) ? tokens.slice(1) : tokens;
              className = nonSttTokens[0] || 'Chưa rõ lớp';
            }
          }
        }

        const numbersInLine = line.text.match(/\b\d+(?:[.,]\d+)?%?\b/g) || [];
        if (numbersInLine.length >= 2) {
          // Trích xuất các số lượng từ dòng
          const rawNumbers = numbersInLine.map((n) => {
            const isPct = n.endsWith('%');
            const clean = n.replace('%', '').replace(',', '.');
            return { val: Number(clean), isPct };
          });

          // Nếu có phân tích vị trí cột rõ ràng từ header
          let totalStudents: number | null = null;
          let participatingStudents: number | null = null;
          let passedStudents: number | null = null;
          let notPassedStudents: number | null = null;
          let passRate: number | null = null;

          if (colIndices.participating !== undefined && tokens[colIndices.participating] && !isNaN(Number(tokens[colIndices.participating]))) {
            participatingStudents = parseInt(tokens[colIndices.participating], 10);
            if (colIndices.total !== undefined && tokens[colIndices.total] && !isNaN(Number(tokens[colIndices.total]))) {
              totalStudents = parseInt(tokens[colIndices.total], 10);
            } else {
              totalStudents = participatingStudents;
            }
            if (colIndices.passed !== undefined && tokens[colIndices.passed] && !isNaN(Number(tokens[colIndices.passed]))) {
              passedStudents = parseInt(tokens[colIndices.passed], 10);
            }
            if (colIndices.notPassed !== undefined && tokens[colIndices.notPassed] && !isNaN(Number(tokens[colIndices.notPassed]))) {
              notPassedStudents = parseInt(tokens[colIndices.notPassed], 10);
            }
            if (colIndices.rate !== undefined && tokens[colIndices.rate]) {
              const rClean = tokens[colIndices.rate].replace('%', '').replace(',', '.');
              if (!isNaN(Number(rClean))) passRate = parseFloat(rClean);
            }
          } else {
            // Dự phòng theo thứ tự số nguyên tìm thấy
            const nonPctIntegers = rawNumbers.filter((n) => !n.isPct && Number.isInteger(n.val));
            const pctValues = rawNumbers.filter((n) => n.isPct || (n.val > 0 && n.val <= 100 && !Number.isInteger(n.val)));

            totalStudents = nonPctIntegers.length >= 1 ? nonPctIntegers[0].val : null;
            participatingStudents = nonPctIntegers.length >= 2 ? nonPctIntegers[1].val : null;
            passedStudents = nonPctIntegers.length >= 3 ? nonPctIntegers[2].val : null;
            notPassedStudents = nonPctIntegers.length >= 4 ? nonPctIntegers[3].val : null;
            passRate = pctValues.length > 0 ? pctValues[0].val : null;

            if (nonPctIntegers.length === 3) {
              participatingStudents = nonPctIntegers[0].val;
              passedStudents = nonPctIntegers[1].val;
              notPassedStudents = nonPctIntegers[2].val;
              totalStudents = participatingStudents;
            }
          }

          // Kiểm tra tính nhất quán của số liệu
          const consistency = validateReportConsistency(
            totalStudents,
            participatingStudents,
            passedStudents,
            notPassedStudents,
            passRate
          );

          reports.push({
            id: `${fileItem.id}-p${page.pageNumber}-table-r${i}-${Math.random().toString(36).substring(2, 6)}`,
            fileId: fileItem.id,
            fileName: fileItem.name,
            pageNumber: page.pageNumber,
            reportTitle: pageTitle,
            className,
            subjectName: extractSubjectFromText(page.fullText),
            totalStudents,
            participatingStudents,
            passedStudents,
            notPassedStudents,
            passRate,
            averageScore: null,
            isConsistent: consistency.isConsistent,
            consistencyMessage: consistency.message,
            status: consistency.status,
            statusMessage: consistency.statusMessage,
            rawText: line.text
          });
        }
      }
    } else {
      // 3. Phân tích định dạng dạng khối đơn lẻ (Single Block Format)
      // Ví dụ:
      // Lớp: 7A1
      // Tổng số học sinh: 35
      // Số học sinh tham gia kiểm tra: 30
      // Số học sinh đạt: 25
      // Số học sinh chưa đạt: 5
      // Tỷ lệ đạt: 83,33%
      const classMatch = fullText.match(/(?:lớp|lop)\s*:?\s*([0-9]{1,2}\s*[A-Za-z0-9_/-]*)/i);
      const totalMatch = fullText.match(/(?:tổng\s*số\s*học\s*sinh|tong\s*so\s*hoc\s*sinh|sĩ\s*số|si\s*so|tổng\s*số|tong\s*so)\s*:?\s*(\d+)/i);
      const partMatch = fullText.match(/(?:số\s*học\s*sinh\s*tham\s*gia|so\s*hoc\s*sinh\s*tham\s*gia|tham\s*gia\s*kiểm\s*tra|tham\s*gia\s*kiem\s*tra|tham\s*gia|dự\s*thi|du\s*thi)\s*:?\s*(\d+)/i);
      const passMatch = fullText.match(/(?:số\s*học\s*sinh\s*đạt|so\s*hoc\s*sinh\s*dat|số\s*lượng\s*đạt|so\s*luong\s*dat|đạt|dat|hoàn\s*thành|hoan\s*thanh)\s*:?\s*(\d+)/i);
      const notPassMatch = fullText.match(/(?:số\s*học\s*sinh\s*chưa\s*đạt|so\s*hoc\s*sinh\s*chua\s*dat|chưa\s*đạt|chua\s*dat|không\s*đạt|khong\s*dat|chưa\s*hoàn\s*thành|chua\s*hoan\s*thanh)\s*:?\s*(\d+)/i);
      const rateMatch = fullText.match(/(?:tỷ\s*lệ\s*đạt|ty\s*le\s*dat|tỉ\s*lệ\s*đạt|ti\s*le\s*dat|tỷ\s*lệ|ty\s*le|tỉ\s*lệ|ti\s*le)\s*:?\s*(\d+(?:[.,]\d+)?)\s*%/i);
      const avgMatch = fullText.match(/(?:điểm\s*trung\s*bình|diem\s*trung\s*binh|điểm\s*tb|diem\s*tb|đtb|dtb)\s*:?\s*(\d+(?:[.,]\d+)?)/i);

      if (classMatch || totalMatch || passMatch || rateMatch) {
        const className = classMatch ? classMatch[1].trim() : 'Chưa rõ lớp';
        const totalStudents = totalMatch ? parseInt(totalMatch[1], 10) : null;
        const participatingStudents = partMatch ? parseInt(partMatch[1], 10) : totalStudents;
        const passedStudents = passMatch ? parseInt(passMatch[1], 10) : null;
        const notPassedStudents = notPassMatch ? parseInt(notPassMatch[1], 10) : null;
        const passRate = rateMatch ? parseFloat(rateMatch[1].replace(',', '.')) : null;
        const averageScore = avgMatch ? parseFloat(avgMatch[1].replace(',', '.')) : null;

        const consistency = validateReportConsistency(
          totalStudents,
          participatingStudents,
          passedStudents,
          notPassedStudents,
          passRate
        );

        reports.push({
          id: `${fileItem.id}-p${page.pageNumber}-block-${Math.random().toString(36).substring(2, 6)}`,
          fileId: fileItem.id,
          fileName: fileItem.name,
          pageNumber: page.pageNumber,
          reportTitle: pageTitle,
          className,
          subjectName: extractSubjectFromText(fullText),
          totalStudents,
          participatingStudents,
          passedStudents,
          notPassedStudents,
          passRate,
          averageScore,
          isConsistent: consistency.isConsistent,
          consistencyMessage: consistency.message,
          status: consistency.status,
          statusMessage: consistency.statusMessage,
          rawText: fullText.substring(0, 300)
        });
      }
    }
  });

  return reports;
}

/**
 * Trích xuất tên môn học từ nội dung văn bản
 */
export function extractSubjectFromText(text: string): string {
  const match = text.match(/(?:môn|mon)\s*:?\s*([A-Za-zÀ-ỹ\s]+?)(?:[-|\n,;.]|$)/i);
  if (match) return match[1].trim();

  const commonSubjects = ['Toán', 'Ngữ văn', 'Tiếng Anh', 'Vật lý', 'Hóa học', 'Sinh học', 'Lịch sử', 'Địa lý', 'Tin học', 'GDCD'];
  for (const s of commonSubjects) {
    if (new RegExp(`\\b${s}\\b`, 'i').test(text)) {
      return s;
    }
  }
  return '';
}

/**
 * Kiểm tra tính hợp lệ và nhất quán của các chỉ tiêu trong báo cáo thống kê
 */
export function validateReportConsistency(
  totalStudents: number | null,
  participatingStudents: number | null,
  passedStudents: number | null,
  notPassedStudents: number | null,
  passRate: number | null
): {
  isConsistent: boolean;
  message: string;
  status: 'valid' | 'inconsistent' | 'missing_info' | 'unclear';
  statusMessage: string;
} {
  // 1. Kiểm tra số âm
  if (
    (totalStudents !== null && totalStudents < 0) ||
    (participatingStudents !== null && participatingStudents < 0) ||
    (passedStudents !== null && passedStudents < 0) ||
    (notPassedStudents !== null && notPassedStudents < 0)
  ) {
    return {
      isConsistent: false,
      message: 'Số lượng học sinh không được là số âm.',
      status: 'inconsistent',
      statusMessage: 'Lỗi số lượng âm'
    };
  }

  // 2. Kiểm tra tỷ lệ phần trăm (0 - 100%)
  if (passRate !== null && (passRate < 0 || passRate > 100)) {
    return {
      isConsistent: false,
      message: `Tỷ lệ phần trăm (${passRate}%) nằm ngoài khoảng hợp lệ 0-100%.`,
      status: 'inconsistent',
      statusMessage: 'Tỷ lệ % vượt ngưỡng'
    };
  }

  // 3. Thiếu thông tin số lượng cốt lõi
  if (passedStudents === null && notPassedStudents === null && passRate === null) {
    return {
      isConsistent: false,
      message: 'Thiếu thông tin số lượng đạt / chưa đạt trong báo cáo.',
      status: 'missing_info',
      statusMessage: 'Thiếu số lượng đạt/chưa đạt'
    };
  }

  // 4. Kiểm tra số tham gia lớn hơn tổng số học sinh
  if (totalStudents !== null && participatingStudents !== null && participatingStudents > totalStudents) {
    return {
      isConsistent: false,
      message: `Số tham gia (${participatingStudents}) vượt quá tổng sĩ số (${totalStudents}).`,
      status: 'inconsistent',
      statusMessage: 'Tham gia > Sĩ số'
    };
  }

  // 5. Kiểm tra tính nhất quán: Đạt + Chưa đạt === Tham gia
  if (participatingStudents !== null && passedStudents !== null && notPassedStudents !== null) {
    const sum = passedStudents + notPassedStudents;
    if (sum !== participatingStudents) {
      return {
        isConsistent: false,
        message: `Số liệu không khớp: Đạt (${passedStudents}) + Chưa đạt (${notPassedStudents}) = ${sum} ≠ Số tham gia (${participatingStudents}).`,
        status: 'inconsistent',
        statusMessage: 'Đạt + Chưa đạt ≠ Tham gia'
      };
    }
  }

  return {
    isConsistent: true,
    message: 'Số liệu nhất quán và hợp lệ.',
    status: 'valid',
    statusMessage: 'Nhất quán'
  };
}

/**
 * Trích xuất bảng điểm học sinh từ tài liệu PDF (Loại 1)
 */
export function extractGradeRecordsFromPdf(
  pages: PdfPageData[],
  fileItem: { id: string; name: string }
): ExcelRawRecord[] {
  const records: ExcelRawRecord[] = [];

  pages.forEach((page) => {
    const lines = page.lines;

    // Tìm thông tin Lớp và Môn trong trang
    const className = page.fullText.match(/(?:lớp|lop)\s*:?\s*([0-9]{1,2}\s*[A-Za-z0-9_/-]*)/i)?.[1]?.trim() || '';
    const subjectName = extractSubjectFromText(page.fullText);

    lines.forEach((line, lineIndex) => {
      const text = line.text.trim();
      if (!text) return;

      // Bỏ qua dòng tiêu đề bảng
      if (/(họ\s*và\s*tên|họ\s*tên|tên\s*học\s*sinh|điểm\s*số|kết\s*quả|stt)/i.test(text) && !/\d{1,2}[.,]\d/.test(text)) {
        return;
      }

      // Nhận diện dòng chứa tên và điểm
      // Cấu trúc: [STT] [Họ và tên] [Điểm]
      // Ví dụ: 1 Nguyễn Văn An 8.5
      // Hoặc: Trần Thị Bình 9.0
      const studentMatch = text.match(/^(?:(\d{1,3})[\s.,|;]+)?([A-Za-zÀ-ỹ\s]{3,35})\s+((?:10(?:\.0)?|[0-9](?:[.,][0-9])?|\d+(?:[.,]\d+)?))\s*$/);

      if (studentMatch) {
        const studentName = studentMatch[2].trim();
        const scoreRaw = studentMatch[3].trim();

        // Kiểm tra không nhầm từ khóa tổng cộng
        if (/(tổng\s*cộng|trung\s*bình|sĩ\s*số|kết\s*quả|giáo\s*viên)/i.test(studentName)) {
          return;
        }

        const scoreValidation = validateScore(scoreRaw);
        const recordId = `${fileItem.id}-p${page.pageNumber}-line${lineIndex}-${Math.random().toString(36).substring(2, 6)}`;

        records.push({
          id: recordId,
          fileId: fileItem.id,
          fileName: fileItem.name,
          sheetName: `Trang ${page.pageNumber}`,
          excelRowIndex: lineIndex + 1,
          className,
          subjectName,
          scoreType: 'Điểm PDF',
          studentName,
          scoreRaw,
          scoreNumeric: scoreValidation.isValid ? scoreValidation.numericValue : null,
          scoreColumnName: 'Điểm',
          status: scoreValidation.isValid ? 'valid' : 'invalid_score',
          statusMessage: scoreValidation.isValid ? 'Hợp lệ' : (scoreValidation.errorMessage || 'Điểm không hợp lệ')
        });
      }
    });
  });

  return records;
}

/**
 * Tổng hợp nhiều báo cáo PDF có cùng loại chỉ tiêu
 * QUY TẮC CỐT LÕI: Tỷ lệ đạt tổng hợp = tổng số đạt / tổng số tham gia,
 * TUYỆT ĐỐI KHÔNG lấy trung bình đơn giản các tỷ lệ của từng lớp!
 */
export function synthesizePdfReports(reports: PdfAggregateReportItem[]): PdfSynthesizedStats {
  const validReports = reports.filter((r) => r.status === 'valid' || r.status === 'inconsistent');

  let sumTotal = 0;
  let sumPart = 0;
  let sumPassed = 0;
  let sumNotPassed = 0;
  let inconsistentCount = 0;

  validReports.forEach((r) => {
    if (r.totalStudents !== null) sumTotal += r.totalStudents;
    if (r.participatingStudents !== null) sumPart += r.participatingStudents;
    if (r.passedStudents !== null) sumPassed += r.passedStudents;
    if (r.notPassedStudents !== null) sumNotPassed += r.notPassedStudents;
    if (!r.isConsistent) inconsistentCount++;
  });

  // Tỷ lệ đạt tổng hợp tính từ tổng số đạt / tổng số tham gia
  let synthesizedPassRate: number | null = null;
  if (sumPart > 0) {
    synthesizedPassRate = Number(((sumPassed / sumPart) * 100).toFixed(2));
  }

  // Lọc lấy danh sách lớp duy nhất
  const uniqueClassNames = new Set(validReports.map((r) => r.className).filter(Boolean));

  return {
    totalReports: validReports.length,
    totalClasses: uniqueClassNames.size,
    sumTotalStudents: sumTotal,
    sumParticipatingStudents: sumPart,
    sumPassedStudents: sumPassed,
    sumNotPassedStudents: sumNotPassed,
    synthesizedPassRate,
    inconsistentReportsCount: inconsistentCount,
    classReports: validReports
  };
}

/**
 * Thực hiện OCR trên trang PDF ảnh quét bằng Tesseract.js
 */
export async function performOcrOnPdfCanvas(
  canvas: HTMLCanvasElement,
  onProgress?: (percent: number) => void
): Promise<string> {
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('vie');

  if (onProgress) {
    onProgress(30);
  }

  const ret = await worker.recognize(canvas);
  await worker.terminate();

  if (onProgress) {
    onProgress(100);
  }

  return ret.data.text;
}
