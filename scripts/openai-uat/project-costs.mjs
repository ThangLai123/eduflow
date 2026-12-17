import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { IMAGE_TOKENS_UPPER_BOUND, INPUT_FRAMING_TOKENS, MAX_INPUT_BYTES, OPENAI_MODELS, OPENAI_TASKS } from '../../supabase/functions/_shared/ai/openai.ts';

const base = process.env.EDUFLOW_UAT_RUN_DIR ?? path.join(process.env.LOCALAPPDATA, 'EduFlow', 'Backups', 'openai-uat-20261216');
const premium = process.argv.includes('--premium');
const ledger = JSON.parse(await readFile(path.join(base, 'ledger.json'), 'utf8')).rows;
const taskMap = { period: 'lesson_plan.generate_period', weekly: 'lesson_plan.generate_weekly', lecture: 'lecture.generate',
  quiz: 'quick_questions.generate', hybrid: 'assessment.generate', ocr: 'grading.read_score', commentary: 'analytics.commentary',
  quiz_replace: 'quick_questions.regenerate_one', exam_replace: 'assessment.regenerate_question', answer_review: 'assessment.review_answer',
  hard_review: 'assessment.review_answer' };
const choices = premium ? Object.fromEntries(Object.entries(taskMap).map(([name, task]) => [name,
  { model: OPENAI_TASKS[task].model, variants: ['premium', 'premium-tuned'] }])) :
  JSON.parse(await readFile(path.join(base, 'recommendations.json'), 'utf8'));
const referenceVndUsd = 25400;
const plans = [
  { name: 'BASIC cá nhân', quota: 40, prices: [99000, 199000, 699000], plus: false },
  { name: 'PLUS cá nhân', quota: 180, prices: [199000, 399000, 1399000], plus: true },
  { name: 'BASIC nhóm', quota: 80, prices: [139000, 329000, 1099000], plus: false },
  { name: 'PLUS nhóm', quota: 300, prices: [249000, 599000, 1999000], plus: true },
];
const basic = new Set(['period', 'weekly', 'ocr', 'commentary']);
const standardOutput = { period: 6144, weekly: 8192, lecture: 6144, quiz: 6144, hybrid: 6144,
  ocr: 400, commentary: 750, quiz_replace: 1536, exam_replace: 1536, answer_review: 1536 };
const microsToVnd = (amount, units) => Math.round(amount * units * referenceVndUsd / 1_000_000);
const detailed = [];
const grouped = [];

for (const plan of plans) {
  for (const [index, months] of [1, 3, 12].entries()) {
    const revenue = plan.prices[index];
    const units = plan.quota * months;
    const rows = [];
    for (const [task, choice] of Object.entries(choices)) {
      if (!plan.plus && !basic.has(task)) continue;
      const rowsForModel = ledger.filter(({ request_name, outcome, cost }) =>
        outcome?.case === task && outcome.model === choice.model &&
        (premium || (outcome.schemaAccepted && (outcome.pass || choice.manuallyVerified?.includes(request_name)))) &&
        choice.variants.includes(outcome.variant ?? 'standard') && cost !== null);
      if (!premium && !rowsForModel.length) throw new Error('Missing accepted live measurement for ' + task);
      const unitCost = rowsForModel.length ? Math.max(...rowsForModel.map(({ cost }) => cost)) : null;
      const rates = OPENAI_MODELS[choice.model];
      const output = premium ? OPENAI_TASKS[taskMap[task]].output : standardOutput[task];
      if (!output) throw new Error('Missing routing output ceiling for ' + task);
      // Existing request byte guard plus framing and optional small vision input.
      // Input is stress-tested at the reservation upper bound and caches receive no discount.
      const stressInput = MAX_INPUT_BYTES + INPUT_FRAMING_TOKENS + (task === 'ocr' ? IMAGE_TOKENS_UPPER_BOUND : 0);
      const stressUnit = Math.ceil(stressInput * rates.input + output * rates.output);
      const row = { plan: plan.name, months, units, revenue, task, model: choice.model,
        unitMicrousd: unitCost, observedFullQuotaVnd: unitCost === null ? null : microsToVnd(unitCost, units),
        stressOneAttemptVnd: microsToVnd(stressUnit, units), stressTwoAttemptsVnd: microsToVnd(stressUnit, units * 2) };
      detailed.push(row);
      rows.push(row);
    }
    grouped.push({
      plan: plan.name, months, units, revenue,
      observedFullQuotaVnd: rows.some((r) => r.observedFullQuotaVnd !== null) ? Math.max(...rows.map((r) => r.observedFullQuotaVnd ?? 0)) : null,
      stressOneAttemptVnd: Math.max(...rows.map((r) => r.stressOneAttemptVnd)),
      stressTwoAttemptsVnd: Math.max(...rows.map((r) => r.stressTwoAttemptsVnd)),
    });
  }
}
const headers = Object.keys(detailed[0]);
const csv = [headers.join(','), ...detailed.map((r) => headers.map((column) => JSON.stringify(r[column])).join(','))].join('\n') + '\n';
await writeFile(path.join(base, 'costs-by-feature-plan-cycle.csv'), '\uFEFF' + csv);
console.table(grouped);
