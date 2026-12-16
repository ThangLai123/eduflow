import { asObject, list, object, text } from '../../_shared/ai/openai.ts';
import type { LectureInputPayload } from './lectureTask.ts';
import type { WeeklyPlanInputPayload } from './weeklyLessonTask.ts';

const texts = list(text);
const duration = { type: 'number' };
export const periodSchema = object({
  curriculumNotice: text, missingSourceInfo: texts,
  objectives: object({
    knowledge: texts, requiredOutcomes: texts, generalCompetencies: texts,
    specificCompetencies: texts, qualities: texts,
  }),
  equipmentAndMaterials: object({
    teacherEquipment: texts, referenceMaterials: texts, studentMaterials: texts, practicalTools: texts, note: text,
  }),
  activities: list(object({
    id: text,
    stageKey: { type: 'string', enum: ['warm_up', 'knowledge_formation', 'practice', 'application'] },
    title: text, durationMinutes: duration, objective: text, content: text, teacherActivities: text,
    studentActivities: text, guidingQuestions: texts, expectedProduct: text, assessmentMethod: text,
  })),
  assessment: object({
    checkQuestions: list(object({ id: text, question: text, suggestedAnswer: text })),
    criteria: texts, expectedTeacherFeedback: text,
  }),
});

export function compactPeriodSchedule(periodCount: number, minutes: number): number[] {
  const warmup = Math.round(minutes / 9);
  const formation = Math.round(minutes * 0.4);
  const practice = Math.round(minutes / 3);
  const application = minutes - warmup - formation - practice;
  return Array.from({ length: periodCount }, () => [warmup, formation, practice, application]).flat();
}

export function periodSchedulePrompt(schedule: number[]): string {
  return '\nDùng đúng bốn hoạt động cho mỗi tiết theo thứ tự Khởi động, Hình thành kiến thức, Luyện tập, Vận dụng. ' +
    'Giá trị durationMinutes bắt buộc cho từng hoạt động theo thứ tự là: ' + schedule.join(', ') +
    '. Giữ nguyên cả số lượng hoạt động và từng thời lượng.';
}

export function matchesPeriodSchedule(raw: unknown, schedule: number[]): boolean {
  const activities = asObject(raw).activities;
  return Array.isArray(activities) && activities.length === schedule.length &&
    activities.every((item, index) => asObject(item).durationMinutes === schedule[index]);
}

export const weeklySchema = (periods: number) => object({
  curriculumNotice: text, missingSourceInfo: texts, weeklyObjectives: texts,
  weeklyPeriods: list(object({
    lessonTitle: text, learningObjectives: texts, expectedOutcomes: texts, teachingContent: text,
    teacherActivities: text, studentActivities: text, assessment: text, durationMinutes: duration, additionalNotes: text,
  }), periods),
  requiredMaterials: texts, assessmentNotes: text, teacherNotes: text,
});

export const lectureSchema = object({
  pedagogicalNotice: text, missingSourceInfo: texts,
  generalInfo: object({ lectureTitle: text, learningObjectives: texts }),
  opening: object({
    durationMinutes: duration, greetingAndIntro: text, hookSituation: text, priorKnowledgeReview: texts,
    teacherGoalStatement: text, leadInScript: text,
  }),
  sections: list(object({
    sectionId: text, title: text, durationMinutes: duration, coreKnowledge: texts, explanationContent: text,
    suggestedTeacherScript: text, illustrativeExamples: list(object({
      exampleId: text, title: text, problemOrSituation: text, solutionOrExplanation: text, deliverySteps: text,
    })),
    exampleDeliveryGuide: text, commonMisconceptions: texts,
    interactionSuggestion: object({
      thinkingScenario: text, teacherFacilitation: text, shortClassActivity: text, expectedStudentResponses: text,
    }),
    transitionToNext: text,
  })),
  closing: object({
    durationMinutes: duration, knowledgeSummary: texts, keyTakeaways: texts, closingScript: text,
    nextStepSuggestion: text, teacherNotes: text,
  }),
});

const hasText = (value: unknown) => typeof value === 'string' && Boolean(value.trim());
const hasItems = (value: unknown) => Array.isArray(value) && value.some(hasText);

function activitiesFit(raw: unknown, total: number, required: string[]): boolean {
  if (!Array.isArray(raw) || !raw.length) return false;
  let minutes = 0;
  for (const item of raw.map(asObject)) {
    const time = item.durationMinutes;
    if (typeof time !== 'number' || !Number.isFinite(time) || time <= 0 ||
      !required.every((field) => hasText(item[field]))) return false;
    minutes += time;
  }
  return Math.abs(minutes - total) < 0.000001;
}

export function periodFits(raw: unknown, total: number): boolean {
  const result = asObject(raw);
  const objectives = asObject(result.objectives);
  const assessment = asObject(result.assessment);
  return activitiesFit(result.activities, total, ['title', 'objective', 'content', 'teacherActivities', 'studentActivities', 'assessmentMethod']) &&
    (hasItems(objectives.knowledge) || hasItems(objectives.requiredOutcomes)) &&
    hasText(asObject(result.equipmentAndMaterials).note) &&
    (hasItems(assessment.criteria) || (Array.isArray(assessment.checkQuestions) && assessment.checkQuestions.length > 0));
}

export function expectedWeeklyDurations(input: WeeklyPlanInputPayload): number[] {
  const scheduled = input.lessons.flatMap((lesson) => Array<number>(lesson.periodCount).fill(lesson.durationMinutes));
  return Array.from({ length: input.plannedPeriodCount }, (_, i) => scheduled[i] ?? input.defaultPeriodDurationMinutes);
}

export function weeklyFits(raw: unknown, input: WeeklyPlanInputPayload): boolean {
  const periods = asObject(raw).weeklyPeriods;
  const expected = expectedWeeklyDurations(input);
  return Array.isArray(periods) && periods.length === expected.length && periods.every((item, i) => {
    const period = asObject(item);
    return period.durationMinutes === expected[i] && hasItems(period.learningObjectives) &&
      ['lessonTitle', 'teachingContent', 'teacherActivities', 'studentActivities'].every((key) => hasText(period[key]));
  });
}

export function lectureFits(raw: unknown, total: number, options?: LectureInputPayload['presentationOptions']): boolean {
  const result = asObject(raw);
  const opening = asObject(result.opening);
  const closing = asObject(result.closing);
  if (!Array.isArray(result.sections) || !result.sections.length || !hasText(opening.hookSituation) || !hasText(closing.closingScript)) {
    return false;
  }
  return activitiesFit([opening, ...result.sections, closing], total, []) && result.sections.every((item) => {
    const s = asObject(item);
    const interaction = asObject(s.interactionSuggestion);
    return hasText(s.suggestedTeacherScript) && hasText(s.explanationContent) && hasItems(s.coreKnowledge) &&
      (options?.includeExamples === false || (Array.isArray(s.illustrativeExamples) && s.illustrativeExamples.length > 0)) &&
      (options?.includeInteractiveActivities === false || hasText(interaction.expectedStudentResponses)) &&
      hasItems(s.commonMisconceptions);
  });
}
