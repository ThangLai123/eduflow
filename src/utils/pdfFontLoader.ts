import { DOCUMENT_EXPORT_THEME } from './documentExportTheme';

// ==============================================================================
// EDUFLOW V2 – BỘ NẠP FONT TĨNH NOTO SERIF + NOTO SANS MATH (LAZY & CACHED)
// ==============================================================================
// - Trong trình duyệt: tải lười (lazy fetch) từ `/fonts/noto-serif/*.ttf` khi người
//   dùng nhấn xuất PDF lần đầu, sau đó lưu bộ nhớ đệm (in-memory cache) cho mọi
//   lần xuất tiếp theo. KHÔNG tải qua CDN bên ngoài và KHÔNG làm phình bundle JS.
// - Trong Node.js / Vitest: đọc trực tiếp từ `public/fonts/noto-serif/*.ttf`.
// ==============================================================================

export interface LoadedPdfFontBytes {
  regular: Uint8Array;
  bold: Uint8Array;
  italic: Uint8Array;
  boldItalic: Uint8Array;
  mathFallback?: Uint8Array;
}

const fontBytesCache = new Map<string, Promise<Uint8Array>>();

function resolveBrowserFontUrl(fileName: string): string {
  let base = '/';
  try {
    const metaEnv = (import.meta as unknown as { env?: { BASE_URL?: string } }).env;
    if (metaEnv?.BASE_URL) {
      base = metaEnv.BASE_URL;
    }
  } catch {
    base = '/';
  }
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}${DOCUMENT_EXPORT_THEME.fonts.pdfPublicBasePath}/${fileName}`;
}

async function readFontBytesFromNodeFs(fileName: string): Promise<Uint8Array> {
  const fsMod = await import('node:fs');
  const pathMod = await import('node:path');
  const relPath = pathMod.join(
    'public',
    DOCUMENT_EXPORT_THEME.fonts.pdfPublicBasePath,
    fileName
  );
  const candidates = [
    pathMod.resolve(process.cwd(), relPath),
    pathMod.resolve(process.cwd(), 'eduflow-web', relPath),
  ];

  for (const candidate of candidates) {
    if (fsMod.existsSync(candidate)) {
      const buf = fsMod.readFileSync(candidate);
      return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    }
  }

  throw new Error(
    `Không tìm thấy tệp font PDF tĩnh '${fileName}' tại thư mục public/${DOCUMENT_EXPORT_THEME.fonts.pdfPublicBasePath}.`
  );
}

async function fetchSingleFontFile(fileName: string): Promise<Uint8Array> {
  const isBrowserRuntime =
    typeof window !== 'undefined' &&
    typeof window.document !== 'undefined' &&
    typeof fetch === 'function' &&
    !(typeof process !== 'undefined' && process.versions?.node);

  if (isBrowserRuntime) {
    const url = resolveBrowserFontUrl(fileName);
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Không thể tải font PDF '${fileName}' (HTTP ${res.status}).`);
    }
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('text/html')) {
      throw new Error(`Đường dẫn font '${url}' trả về HTML thay vì tệp TTF.`);
    }
    const ab = await res.arrayBuffer();
    if (ab.byteLength < 10_000) {
      throw new Error(`Tệp font '${fileName}' bị lỗi hoặc không đầy đủ (${ab.byteLength} bytes).`);
    }
    return new Uint8Array(ab);
  }

  // Môi trường Node.js / Vitest / SSR
  return readFontBytesFromNodeFs(fileName);
}

export function loadFontFileBytes(fileName: string): Promise<Uint8Array> {
  const existing = fontBytesCache.get(fileName);
  if (existing) return existing;

  const promise = fetchSingleFontFile(fileName).catch((err) => {
    fontBytesCache.delete(fileName);
    throw err;
  });
  fontBytesCache.set(fileName, promise);
  return promise;
}

/**
 * Nạp 4 kiểu font tĩnh Noto Serif (Regular, Bold, Italic, BoldItalic)
 * và tùy chọn nạp thêm Noto Sans Math khi tài liệu có ký hiệu toán học đặc biệt.
 */
export async function loadPdfFontBundle(options?: {
  includeMathFallback?: boolean;
}): Promise<LoadedPdfFontBytes> {
  const files = DOCUMENT_EXPORT_THEME.fonts.pdfFiles;
  const tasks: [
    Promise<Uint8Array>,
    Promise<Uint8Array>,
    Promise<Uint8Array>,
    Promise<Uint8Array>,
    Promise<Uint8Array | undefined>,
  ] = [
    loadFontFileBytes(files.regular),
    loadFontFileBytes(files.bold),
    loadFontFileBytes(files.italic),
    loadFontFileBytes(files.boldItalic),
    options?.includeMathFallback
      ? loadFontFileBytes(files.mathFallback)
      : Promise.resolve(undefined),
  ];

  const [regular, bold, italic, boldItalic, mathFallback] = await Promise.all(tasks);
  return { regular, bold, italic, boldItalic, mathFallback };
}

/**
 * Kiểm tra nhanh xem văn bản có chứa ký hiệu toán học/hình học cần font fallback
 * (những ký tự không nằm trong Noto Serif chuẩn như ≤, ≥, ≠, √, ∈, →, ⇔, ○, □...).
 */
const MATH_FALLBACK_CHAR_REGEX =
  /[\u2190-\u21FF\u2200-\u22FF\u25A0-\u25FF\u27C0-\u27EF\u2900-\u297F\u2A00-\u2AFF]/;

export function textNeedsMathFallbackFont(text: string): boolean {
  return MATH_FALLBACK_CHAR_REGEX.test(text);
}
