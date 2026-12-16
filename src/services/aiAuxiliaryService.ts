import { supabase } from '../lib/supabase';
import { sanitizeAiUserMessage } from '../utils/aiErrorUx';
import { createClientRequestId } from './lessonPlanService';

type Task = 'grading.read_score' | 'analytics.commentary' | 'assessment.review_answer';
const failed = 'Tính năng AI trực tuyến tạm thời chưa khả dụng.';

export async function requestAuxiliaryAi<T>(task: Task, input: unknown, signal?: AbortSignal): Promise<T> {
  if (!supabase) throw new Error(failed);
  const { data, error } = await supabase.functions.invoke('ai-teaching-assistant', {
    body: { taskType: task, input, requestId: createClientRequestId() }, signal,
  });
  if (error || data?.success !== true) {
    const payload = error?.context instanceof Response
      ? await error.context.json().catch(() => null) : data;
    throw new Error(sanitizeAiUserMessage(payload?.message, failed));
  }
  return data.result as T;
}

export interface AnonymizedScoreRow {
  ordinal: number;
  state: 'read' | 'blank' | 'unclear';
  score: number | null;
}

export function readAnonymizedScores(image: string, mode: 'single' | 'table') {
  return requestAuxiliaryAi<{ rows: AnonymizedScoreRow[] }>('grading.read_score', { image, mode });
}
