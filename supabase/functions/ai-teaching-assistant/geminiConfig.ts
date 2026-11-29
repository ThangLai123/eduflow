// ==============================================================================
// EDUFLOW V2 – GEMINI CONFIG & RESPONSE HELPER FOR ai-teaching-assistant
// ==============================================================================
// - Hỗ trợ cấu hình model qua Secret `GEMINI_MODEL`, mặc định `gemini-3.5-flash-lite`
//   (model thay thế chính thức của Google cho `gemini-2.5-flash` ở cùng phân khúc chi phí).
// - Không tự chuyển sang model chi phí cao hơn (Pro).
// - Không bao giờ đưa API Key vào log hoặc thông báo lỗi.
// ==============================================================================

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const GEMINI_API_VERSION = 'v1beta';

const SAFE_MODEL_NAME_REGEX = /^[a-z0-9][a-z0-9._-]{1,63}$/i;

export function resolveGeminiModel(envModel?: string | null): string {
  const trimmed = (envModel || '').trim();
  if (trimmed && SAFE_MODEL_NAME_REGEX.test(trimmed)) {
    return trimmed;
  }
  return DEFAULT_GEMINI_MODEL;
}

export function buildGeminiGenerateEndpoint(model: string, apiKey: string): string {
  const safeModel = resolveGeminiModel(model);
  return `https://generativelanguage.googleapis.com/${GEMINI_API_VERSION}/models/${safeModel}:generateContent?key=${encodeURIComponent(
    apiKey
  )}`;
}

export function buildGeminiModelsListEndpoint(apiKey: string): string {
  return `https://generativelanguage.googleapis.com/${GEMINI_API_VERSION}/models?key=${encodeURIComponent(
    apiKey
  )}`;
}

export function buildGeminiGenerationConfig(
  model: string,
  maxOutputTokens: number,
  responseSchema?: Record<string, unknown>
): Record<string, unknown> {
  const safeModel = resolveGeminiModel(model);
  const boundedTokens = Math.max(512, Math.min(16384, Math.floor(maxOutputTokens)));
  const schemaPart =
    responseSchema && typeof responseSchema === 'object' && !Array.isArray(responseSchema)
      ? { responseSchema }
      : {};

  // Gemini 3.x (VD: gemini-3.5-flash-lite) dùng thinkingConfig thay cho temperature/topP
  if (/^gemini-3/i.test(safeModel)) {
    return {
      maxOutputTokens: boundedTokens,
      responseMimeType: 'application/json',
      ...schemaPart,
      thinkingConfig: {
        thinkingLevel: 'MINIMAL',
      },
    };
  }

  return {
    temperature: 0.3,
    topP: 0.85,
    maxOutputTokens: boundedTokens,
    responseMimeType: 'application/json',
    ...schemaPart,
  };
}

/**
 * Tách sạch chuỗi JSON object ngoài cùng từ phản hồi văn bản của Gemini:
 * - Chuẩn hóa Unicode NFC và loại bỏ markdown code fences (```json ... ``` hoặc ``` ... ```).
 * - Nếu có văn bản dẫn đầu/kết thúc ngoài khối JSON, trích xuất cặp ngoặc nhọn cân bằng đầu tiên.
 * - Nếu JSON bị cắt cụt (không đóng ngoặc), trả về chuỗi gốc đã làm sạch để JSON.parse báo lỗi rõ ràng.
 */
export function extractJsonObjectText(rawText: string): string {
  if (typeof rawText !== 'string') return '';
  const nfc = rawText.normalize('NFC').trim();
  if (!nfc) return '';

  const unfenced = nfc
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  if (unfenced.startsWith('{') && unfenced.endsWith('}')) {
    return unfenced;
  }

  const start = unfenced.indexOf('{');
  if (start < 0) return unfenced;

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < unfenced.length; i++) {
    const ch = unfenced[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return unfenced.slice(start, i + 1);
      }
    }
  }

  return unfenced;
}

export interface ExtractedGeminiOutput {
  text: string;
  inputTokens: number;
  outputTokens: number;
  finishReason: string;
}

export function extractGeminiResponseText(aiData: unknown): ExtractedGeminiOutput {
  const obj = (aiData && typeof aiData === 'object' ? aiData : {}) as Record<string, unknown>;
  const candidates = Array.isArray(obj.candidates) ? obj.candidates : [];
  const firstCandidate = (candidates[0] && typeof candidates[0] === 'object'
    ? candidates[0]
    : {}) as Record<string, unknown>;

  const content = (firstCandidate.content && typeof firstCandidate.content === 'object'
    ? firstCandidate.content
    : {}) as Record<string, unknown>;
  const parts = Array.isArray(content.parts) ? content.parts : [];

  // Bỏ qua các thought parts (nếu model Gemini 3 trả về) để lấy đúng JSON đầu ra
  const nonThoughtTexts: string[] = [];
  const fallbackTexts: string[] = [];
  for (const part of parts) {
    if (!part || typeof part !== 'object') continue;
    const p = part as Record<string, unknown>;
    if (typeof p.text === 'string' && p.text.trim()) {
      fallbackTexts.push(p.text);
      if (p.thought !== true) {
        nonThoughtTexts.push(p.text);
      }
    }
  }

  const text = (nonThoughtTexts.length > 0 ? nonThoughtTexts : fallbackTexts).join('').trim();
  const usage = (obj.usageMetadata && typeof obj.usageMetadata === 'object'
    ? obj.usageMetadata
    : {}) as Record<string, unknown>;

  return {
    text,
    inputTokens: Number(usage.promptTokenCount || 0),
    outputTokens: Number(usage.candidatesTokenCount || 0),
    finishReason: typeof firstCandidate.finishReason === 'string' ? firstCandidate.finishReason : '',
  };
}

export interface ClassifiedGeminiError {
  usageErrorCode: string;
  httpStatus: number;
  clientErrorCode: 'AI_PROVIDER_ERROR';
  clientMessage: string;
  providerStatus: string;
  safeLogMessage: string;
}

export function sanitizeProviderErrorMessage(raw: string): string {
  return raw
    .replace(/key=[^&\s"']+/gi, 'key=[REDACTED]')
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_KEY]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);
}

export function classifyGeminiHttpError(
  status: number,
  rawBodyText: string
): ClassifiedGeminiError {
  let providerStatus = '';
  let rawMessage = '';
  try {
    const parsed = JSON.parse(rawBodyText) as {
      error?: { status?: string; message?: string };
    };
    providerStatus = typeof parsed?.error?.status === 'string' ? parsed.error.status : '';
    rawMessage = typeof parsed?.error?.message === 'string' ? parsed.error.message : '';
  } catch {
    rawMessage = rawBodyText || '';
  }

  const safeLogMessage = sanitizeProviderErrorMessage(rawMessage);
  const usageErrorCode = `AI_HTTP_${status}`;

  if (status === 429) {
    return {
      usageErrorCode,
      httpStatus: 503,
      clientErrorCode: 'AI_PROVIDER_ERROR',
      clientMessage:
        'Dịch vụ AI đang nhận nhiều yêu cầu. Lượt sử dụng của Thầy/Cô không bị trừ, vui lòng thử lại sau ít phút.',
      providerStatus,
      safeLogMessage,
    };
  }

  if (status === 500 || status === 503) {
    return {
      usageErrorCode,
      httpStatus: 503,
      clientErrorCode: 'AI_PROVIDER_ERROR',
      clientMessage:
        'Máy chủ AI tạm thời quá tải. Lượt sử dụng của Thầy/Cô không bị trừ, vui lòng thử lại sau.',
      providerStatus,
      safeLogMessage,
    };
  }

  return {
    usageErrorCode,
    httpStatus: 502,
    clientErrorCode: 'AI_PROVIDER_ERROR',
    clientMessage:
      'Dịch vụ AI tạm thời gián đoạn. Lượt sử dụng của Thầy/Cô không bị trừ, vui lòng thử lại sau.',
    providerStatus,
    safeLogMessage,
  };
}
