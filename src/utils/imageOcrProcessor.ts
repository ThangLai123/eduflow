/**
 * imageOcrProcessor.ts
 * Module chuyên biệt Computer Vision & OCR nhận diện điểm số bài kiểm tra viết tay
 * Dự án EduFlow
 */

import type { ScoreConfidence, CandidateScore } from '../types';

export interface ProcessedScoreResult {
  scoreRaw: string;
  scoreNumeric: number | null;
  confidence: ScoreConfidence;
  confidenceReason: string;
  scoreCropDataUrl?: string;
  source: 'red_ink' | 'blue_ink' | 'score_box' | 'full_text' | 'manual_roi' | 'vision_ai';
  allCandidates: CandidateScore[];
}

/**
 * Kiểm tra xem một pixel RGB có phải mực đỏ của giáo viên không
 */
export function isRedInkPixel(r: number, g: number, b: number): boolean {
  // Mực bút đỏ chuẩn: R cao, vượt trội hơn G và B
  return (
    r > 95 &&
    r > g * 1.25 &&
    r > b * 1.25 &&
    r - Math.max(g, b) > 22
  );
}

/**
 * Kiểm tra pixel mực bút xanh (thường dùng bởi học sinh hoặc giáo viên)
 */
export function isBlueInkPixel(r: number, g: number, b: number): boolean {
  return (
    b > 90 &&
    b > r * 1.2 &&
    b > g * 1.15 &&
    b - Math.max(r, g) > 20
  );
}

/**
 * Tạo canvas binarized chỉ giữ lại các nét mực đỏ (loại bỏ hoàn toàn khung in đen và chữ in)
 */
export function createRedInkMaskCanvas(
  sourceCanvas: HTMLCanvasElement,
  roi?: { x: number; y: number; width: number; height: number }
): HTMLCanvasElement {
  const x = roi ? Math.max(0, roi.x) : 0;
  const y = roi ? Math.max(0, roi.y) : 0;
  const w = roi ? Math.min(roi.width, sourceCanvas.width - x) : sourceCanvas.width;
  const h = roi ? Math.min(roi.height, sourceCanvas.height - y) : sourceCanvas.height;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = Math.max(1, w);
  outCanvas.height = Math.max(1, h);

  const srcCtx = sourceCanvas.getContext('2d');
  const outCtx = outCanvas.getContext('2d');
  if (!srcCtx || !outCtx) return outCanvas;

  const imgData = srcCtx.getImageData(x, y, w, h);
  const data = imgData.data;

  const outData = outCtx.createImageData(w, h);
  const outPixels = outData.data;

  // Khởi tạo nền trắng (255, 255, 255, 255)
  for (let i = 0; i < outPixels.length; i += 4) {
    outPixels[i] = 255;
    outPixels[i + 1] = 255;
    outPixels[i + 2] = 255;
    outPixels[i + 3] = 255;
  }

  let redCount = 0;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];

    if (isRedInkPixel(r, g, b)) {
      // Đổi nét đỏ thành nét đen đậm để OCR đọc nét nhất
      outPixels[i] = 0;
      outPixels[i + 1] = 0;
      outPixels[i + 2] = 0;
      redCount++;
    }
  }

  outCtx.putImageData(outData, 0, 0);
  return outCanvas;
}

/**
 * Tạo canvas tăng tương phản cao và giữ nét số thanh mảnh + dấu phẩy
 */
export function createEnhancedContrastCanvas(
  sourceCanvas: HTMLCanvasElement,
  roi?: { x: number; y: number; width: number; height: number }
): HTMLCanvasElement {
  const x = roi ? Math.max(0, roi.x) : 0;
  const y = roi ? Math.max(0, roi.y) : 0;
  const w = roi ? Math.min(roi.width, sourceCanvas.width - x) : sourceCanvas.width;
  const h = roi ? Math.min(roi.height, sourceCanvas.height - y) : sourceCanvas.height;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = Math.max(1, w);
  outCanvas.height = Math.max(1, h);

  const srcCtx = sourceCanvas.getContext('2d');
  const outCtx = outCanvas.getContext('2d');
  if (!srcCtx || !outCtx) return outCanvas;

  const imgData = srcCtx.getImageData(x, y, w, h);
  const data = imgData.data;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];

    // Chuyển sang thang xám chuẩn CIE
    const gray = 0.299 * r + 0.587 * g + 0.114 * b;
    // Giãn tương phản có kiểm soát để bảo vệ dấu phẩy và nét thanh
    const contrast = Math.min(255, Math.max(0, 1.4 * (gray - 128) + 128));

    data[i] = contrast;
    data[i + 1] = contrast;
    data[i + 2] = contrast;
  }

  outCtx.putImageData(imgData, 0, 0);
  return outCanvas;
}

/**
 * Tìm kiếm cụm pixel mực đỏ tập trung ở phần trên bài kiểm tra (thường là ô điểm của giáo viên)
 */
export function findTeacherScoreBoxRegion(
  sourceCanvas: HTMLCanvasElement
): { x: number; y: number; width: number; height: number; found: boolean; pixelCount: number } {
  const srcCtx = sourceCanvas.getContext('2d');
  if (!srcCtx) {
    return { x: 0, y: 0, width: sourceCanvas.width, height: sourceCanvas.height, found: false, pixelCount: 0 };
  }

  // Quét vùng trên 45% của bài kiểm tra (nơi giáo viên ghi điểm)
  const scanHeight = Math.round(sourceCanvas.height * 0.45);
  const scanWidth = sourceCanvas.width;
  const imgData = srcCtx.getImageData(0, 0, scanWidth, scanHeight);
  const data = imgData.data;

  // Chia thành các lưới nhỏ (grid cells 25x25) để tìm mật độ mực đỏ
  const cellSize = 25;
  const cols = Math.ceil(scanWidth / cellSize);
  const rows = Math.ceil(scanHeight / cellSize);
  const grid = new Int32Array(cols * rows);

  let totalRed = 0;
  for (let py = 0; py < scanHeight; py++) {
    for (let px = 0; px < scanWidth; px++) {
      const idx = (py * scanWidth + px) * 4;
      if (isRedInkPixel(data[idx], data[idx + 1], data[idx + 2])) {
        const c = Math.floor(px / cellSize);
        const r = Math.floor(py / cellSize);
        grid[r * cols + c]++;
        totalRed++;
      }
    }
  }

  // Ngưỡng tối thiểu để coi là có chữ viết tay bút đỏ (ít nhất 30 pixel đỏ)
  if (totalRed < 30) {
    return { x: 0, y: 0, width: scanWidth, height: scanHeight, found: false, pixelCount: totalRed };
  }

  // Tìm cụm các ô có mật độ đỏ cao nhất
  let maxDensity = 0;
  let bestCol = 0;
  let bestRow = 0;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      // Tính mật độ 3x3 lân cận
      let sum = 0;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const nr = r + dr;
          const nc = c + dc;
          if (nr >= 0 && nr < rows && nc >= 0 && nc < cols) {
            sum += grid[nr * cols + nc];
          }
        }
      }
      if (sum > maxDensity) {
        maxDensity = sum;
        bestCol = c;
        bestRow = r;
      }
    }
  }

  // Mở rộng vùng bounding box quanh tâm điểm số với margin an toàn
  const centerX = bestCol * cellSize + cellSize / 2;
  const centerY = bestRow * cellSize + cellSize / 2;

  // Kích thước ô điểm thông thường: khoảng 180x140 px trên ảnh chuẩn
  const boxWidth = Math.max(160, Math.round(sourceCanvas.width * 0.22));
  const boxHeight = Math.max(120, Math.round(sourceCanvas.height * 0.14));

  const x = Math.max(0, Math.min(sourceCanvas.width - boxWidth, Math.round(centerX - boxWidth / 2)));
  const y = Math.max(0, Math.min(sourceCanvas.height - boxHeight, Math.round(centerY - boxHeight / 2)));

  return {
    x,
    y,
    width: boxWidth,
    height: boxHeight,
    found: maxDensity > 20,
    pixelCount: totalRed
  };
}

/**
 * Chuẩn hóa chuỗi số điểm viết tay & áp dụng các quy luật sửa lỗi thông minh
 * Đặc biệt: xử lý 9,5; 8,5; 7,5; 10; missing decimal points; nhầm chữ l, I, O
 */
export function normalizeHandwrittenScore(rawInput: string): {
  normalizedStr: string;
  numericVal: number | null;
  confidence: ScoreConfidence;
  reason: string;
} {
  if (!rawInput) {
    return {
      normalizedStr: '',
      numericVal: null,
      confidence: 'unreadable',
      reason: 'Không tìm thấy ký tự số'
    };
  }

  let text = rawInput.trim();

  // 1. Thay thế các nhầm lẫn ký tự thường gặp trong OCR viết tay
  // Trường hợp cả 2 ký tự đều bị đọc thành chữ cái: "IO", "lo", "lO", "1O" -> "10"
  text = text.replace(/^[lI1|]\s*[oO0]\b/, '10');

  // Chữ O, o hoa/thường đứng riêng hoặc cạnh số -> số 0
  text = text.replace(/([0-9])[oO]\b/g, '$10');
  text = text.replace(/\b[oO]([0-9])/g, '0$1');

  // Chữ l (thường), I (hoa), | (dấu gạch dọc của viền bảng) đứng trước số
  text = text.replace(/^[lI|]\s*([0-9])\b/, '1$1');

  // Dấu phẩy hoặc chấm viết tay đôi khi bị nhận diện thành dấu gạch ngang '-', gạch dưới '_', dấu nháy hoặc khoảng trắng
  // Ví dụ "9 - 5", "9'5", "9 5", "8_5"
  text = text.replace(/([0-9])\s*[-–—'_/]\s*([0-9])/, '$1,$2');
  text = text.replace(/([0-9])\s+([0-9])\b/, '$1,$2');

  // 2. Tìm kiếm chuỗi số điểm hợp lệ
  // Dạng 1: Số có dấu thập phân rõ ràng (9,5 hoặc 9.5 hoặc 10 hoặc 9)
  const explicitDecimalMatch = text.match(/\b([0-9]{1,2})[.,]([0-9])\b/);
  if (explicitDecimalMatch) {
    const intPart = parseInt(explicitDecimalMatch[1], 10);
    const fracPart = parseInt(explicitDecimalMatch[2], 10);
    const num = intPart + fracPart / 10;

    if (num >= 0 && num <= 10) {
      return {
        normalizedStr: `${intPart},${fracPart}`,
        numericVal: num,
        confidence: 'confident',
        reason: `Điểm thập phân hợp lệ (${intPart},${fracPart})`
      };
    }
  }

  // Dạng 2: Số nguyên rõ ràng (0 - 10)
  const singleIntegerMatch = text.match(/\b(10|[0-9])\b/);
  if (singleIntegerMatch) {
    const num = parseInt(singleIntegerMatch[1], 10);
    if (num >= 0 && num <= 10) {
      // Cần cẩn thận: nếu đằng sau có dính số 5 (ví dụ "95" nhưng bị tách)
      const rawDigits = text.replace(/\D/g, '');
      if (rawDigits.length === 2 && rawDigits[1] === '5' && num !== 10) {
        // Trường hợp '95' -> quy luật missing decimal bên dưới
      } else {
        return {
          normalizedStr: `${num}`,
          numericVal: num,
          confidence: 'confident',
          reason: `Điểm số nguyên hợp lệ (${num})`
        };
      }
    }
  }

  // Dạng 3: QUY TẮC PHỤC HỒI DẤU PHẨY BỊ MẤT (Heuristic: 95 -> 9,5; 85 -> 8,5; 75 -> 7,5...)
  // Trong hệ thống giáo dục Việt Nam (thang điểm 10):
  // Khi giáo viên chấm 9,5; 8,5; 7,5; 6,5; 5,5 hoặc 80 (8,0), nếu nét bút chấm/phẩy bị mờ, OCR sẽ đọc thành 95, 85, 75, 80...
  const twoDigitMissingCommaMatch = text.match(/\b([1-9])([05])\b/);
  if (twoDigitMissingCommaMatch) {
    const intPart = parseInt(twoDigitMissingCommaMatch[1], 10);
    const fracPart = parseInt(twoDigitMissingCommaMatch[2], 10);
    const inferredNum = intPart + fracPart / 10;

    return {
      normalizedStr: `${intPart},${fracPart}`,
      numericVal: inferredNum,
      confidence: 'needs_review',
      reason: `Đọc được số "${intPart}${fracPart}" vượt thang 10. Đã tự động suy luận thành ${intPart},${fracPart} (Cần giáo viên kiểm tra)`
    };
  }

  // Dạng 4: Các số lớn hơn 10 nhưng không khớp quy luật trên -> Báo unreadable
  const anyNumberMatch = text.match(/\b([0-9]+)\b/);
  if (anyNumberMatch) {
    const val = parseInt(anyNumberMatch[1], 10);
    if (val > 10) {
      return {
        normalizedStr: '',
        numericVal: null,
        confidence: 'unreadable',
        reason: `Số đọc được (${val}) vượt quá thang điểm 10`
      };
    }
  }

  return {
    normalizedStr: '',
    numericVal: null,
    confidence: 'unreadable',
    reason: 'Không nhận diện được số điểm hợp lệ trong khoảng 0 - 10'
  };
}

/**
 * Tạo HTML Image Element từ Data URL hoặc URL
 */
export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Không thể tải hình ảnh bài kiểm tra'));
    img.src = src;
  });
}

/**
 * Tạo canvas từ Image element có kèm xoay nếu có
 */
export function createCanvasFromImage(
  img: HTMLImageElement,
  rotationDeg: number = 0
): HTMLCanvasElement {
  const normDeg = ((rotationDeg % 360) + 360) % 360;
  const canvas = document.createElement('canvas');
  const is90or270 = normDeg === 90 || normDeg === 270;
  canvas.width = is90or270 ? img.height : img.width;
  canvas.height = is90or270 ? img.width : img.height;

  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  if (normDeg !== 0) {
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((normDeg * Math.PI) / 180);
    ctx.drawImage(img, -img.width / 2, -img.height / 2);
  } else {
    ctx.drawImage(img, 0, 0);
  }

  return canvas;
}

/**
 * Trích xuất ảnh cắt của vùng ROI dưới dạng DataURL
 */
export function extractRoiDataUrl(
  canvas: HTMLCanvasElement,
  roi: { x: number; y: number; width: number; height: number }
): string {
  const outCanvas = document.createElement('canvas');
  const w = Math.max(10, Math.min(roi.width, canvas.width - roi.x));
  const h = Math.max(10, Math.min(roi.height, canvas.height - roi.y));
  outCanvas.width = w;
  outCanvas.height = h;

  const ctx = outCanvas.getContext('2d');
  if (ctx) {
    ctx.drawImage(canvas, roi.x, roi.y, w, h, 0, 0, w, h);
  }
  return outCanvas.toDataURL('image/jpeg', 0.95);
}

/**
 * Tùy chọn gọi Gemini Vision AI nếu người dùng đã cấu hình API Key trong sessionStorage
 * An toàn tuyệt đối: Không hardcode API key, không gửi ra ngoài nếu chưa có cấu hình.
 */
export async function tryGeminiVisionScoreRecognition(
  base64Image: string
): Promise<{ studentName: string; scoreRaw: string; confidence: ScoreConfidence } | null> {
  const apiKey =
    (typeof window !== 'undefined' && (sessionStorage.getItem('eduflow_ai_api_key') || localStorage.getItem('eduflow_ai_api_key'))) ||
    '';

  if (!apiKey || apiKey.length < 10) {
    return null; // Không có key cấu hình, dùng engine local Canvas + Tesseract
  }

  try {
    const cleanBase64 = base64Image.replace(/^data:image\/[a-z]+;base64,/, '');
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${apiKey}`;

    const promptText = `Bạn là hệ thống OCR giáo dục Việt Nam. Hãy đọc Họ tên học sinh và Điểm số viết tay (thường bằng bút đỏ của giáo viên) trên bài kiểm tra này.
Trả về định dạng JSON duy nhất dạng:
{
  "studentName": "Nguyễn Văn A",
  "score": "9,5",
  "confidence": "confident" | "needs_review"
}
Lưu ý:
- Điểm bài kiểm tra Việt Nam nằm trong khoảng 0 đến 10 (ví dụ 9,5; 8,5; 10; 7...).
- Nếu không thấy tên học sinh, để trống "".
- Nếu không thấy điểm, để trống "".`;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: promptText },
              {
                inlineData: {
                  mimeType: 'image/jpeg',
                  data: cleanBase64
                }
              }
            ]
          }
        ],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json'
        }
      })
    });

    if (!res.ok) return null;

    const json = await res.json();
    const candidateText = json.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!candidateText) return null;

    const parsed = JSON.parse(candidateText);
    return {
      studentName: parsed.studentName || '',
      scoreRaw: parsed.score || '',
      confidence: parsed.confidence === 'confident' ? 'confident' : 'needs_review'
    };
  } catch {
    return null; // Lỗi mạng hoặc JSON -> fallback local
  }
}
