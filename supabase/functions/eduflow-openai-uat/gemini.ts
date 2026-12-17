import { asObject, matchesSchema, OpenAiError, strictSchema, teachingInstructions,
  type OpenAiRequest } from '../_shared/ai/openai.ts';
import { buildGeminiGenerationConfig, DEFAULT_GEMINI_MODEL, extractGeminiResponseText,
  GEMINI_API_VERSION, resolveGeminiModel } from '../ai-teaching-assistant/geminiConfig.ts';

const rates = { input: 0.30, cached: 0.03, output: 2.50 };

export function estimateGeminiUatMicrousd(request: OpenAiRequest): number {
  const bytes = new TextEncoder().encode(teachingInstructions + request.prompt +
    JSON.stringify(strictSchema(request.schema ?? {}))).byteLength;
  const input = bytes + 2048 + (request.image ? 8192 : 0);
  return Math.ceil(input * rates.input + request.maxOutputTokens * 2 * rates.output);
}

export function geminiUatModel() {
  const model = resolveGeminiModel(Deno.env.get('GEMINI_MODEL'));
  return model === DEFAULT_GEMINI_MODEL && (Deno.env.get('GEMINI_API_KEY') || Deno.env.get('GOOGLE_API_KEY')) ? model : null;
}

export async function callGeminiUat(request: OpenAiRequest, model: string, fetcher: typeof fetch) {
  const key = Deno.env.get('GEMINI_API_KEY') || Deno.env.get('GOOGLE_API_KEY');
  if (!key || model !== geminiUatModel() || !request.schema) throw new OpenAiError('AI_NOT_CONFIGURED', 503);
  const schema = strictSchema(request.schema);
  const parts: Record<string, unknown>[] = [{ text: request.prompt }];
  if (request.image) parts.push({ inlineData: { mimeType: 'image/png', data: request.image.split(',', 2)[1] } });
  const deadline = AbortSignal.timeout(request.timeoutMs);
  const start = performance.now();
  let response: Response;
  let data: Record<string, unknown>;
  try {
    response = await fetcher(`https://generativelanguage.googleapis.com/${GEMINI_API_VERSION}/models/${model}:generateContent`, {
      method: 'POST', redirect: 'error', signal: deadline,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: teachingInstructions }] },
        contents: [{ role: 'user', parts }], generationConfig: {
          ...buildGeminiGenerationConfig(model, request.maxOutputTokens),
          maxOutputTokens: request.maxOutputTokens, responseJsonSchema: schema,
        } }),
    });
    data = asObject(await response.json());
  } catch {
    throw new OpenAiError(deadline.aborted ? 'AI_TIMEOUT' : 'AI_NETWORK_ERROR', 502);
  }
  const output = extractGeminiResponseText(data);
  const usage = asObject(data.usageMetadata);
  const cached = Math.min(output.inputTokens, Number(usage.cachedContentTokenCount ?? 0));
  const reasoning = Number(usage.thoughtsTokenCount ?? 0);
  const billedOutput = output.outputTokens + reasoning;
  const knownUsage = Number.isSafeInteger(usage.promptTokenCount) && output.inputTokens > 0;
  const metadata = {
    provider: 'gemini', model_name: model, resolved_model_name: typeof data.modelVersion === 'string' ? data.modelVersion : model,
    input_tokens: output.inputTokens, cached_input_tokens: cached, output_tokens: billedOutput, reasoning_tokens: reasoning,
    estimated_cost_microusd: knownUsage ? Math.ceil((output.inputTokens - cached) * rates.input + cached * rates.cached +
      billedOutput * rates.output) : null,
    provider_cost_uncertain: !knownUsage && (response.ok || response.status >= 500),
    provider_latency_ms: Math.round(performance.now() - start),
    max_output_tokens: request.maxOutputTokens,
    finish_reason: output.finishReason,
  };
  if (!response.ok) throw new OpenAiError(response.status === 429 ? 'AI_RATE_LIMIT' : 'AI_PROVIDER_ERROR', 502, metadata);
  if (output.finishReason !== 'STOP') throw new OpenAiError('AI_INCOMPLETE_OUTPUT', 502, metadata);
  let parsed: unknown;
  try { parsed = JSON.parse(output.text); } catch { throw new OpenAiError('AI_INVALID_OUTPUT', 502, metadata); }
  if (!matchesSchema(parsed, schema)) throw new OpenAiError('AI_INVALID_OUTPUT', 502, metadata);
  return { parsed, metadata };
}
