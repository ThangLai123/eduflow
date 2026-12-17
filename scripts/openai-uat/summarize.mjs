import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const base = process.env.EDUFLOW_UAT_RUN_DIR ?? path.join(process.env.LOCALAPPDATA, 'EduFlow', 'Backups', 'openai-uat-20261216');
const ledgerFile = process.argv[2] ?? path.join(base, 'ledger.json');
const ledger = JSON.parse(await readFile(ledgerFile, 'utf8')).rows;
const uat = ledger.filter((row) => row.outcome?.usage || row.outcome === null);
const mean = (values) => values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
const usd = (micros) => micros === null ? '—' : (micros / 1_000_000).toFixed(6);
const seconds = (ms) => ms === null ? '—' : (ms / 1000).toFixed(2);

const calls = ledger.map((row) => ({
  request: row.request_name,
  model: row.outcome?.usage?.resolved_model_name ?? row.outcome?.model ?? '',
  status: row.outcome?.code ?? 'UNKNOWN',
  passed: row.outcome?.pass ?? '',
  schema_accepted: row.outcome?.schemaAccepted ?? '',
  provider_http: row.outcome?.providerHttpStatus ?? '',
  elapsed_ms: row.outcome?.elapsedMs ?? '',
  input_tokens: row.outcome?.usage?.input_tokens ?? '',
  cached_input_tokens: row.outcome?.usage?.cached_input_tokens ?? '',
  cache_write_input_tokens: row.outcome?.usage?.cache_write_input_tokens ?? '',
  output_tokens: row.outcome?.usage?.output_tokens ?? '',
  reasoning_tokens: row.outcome?.usage?.reasoning_tokens ?? '',
  measured_usd: row.cost === null ? '' : usd(row.cost),
  held_upper_usd: usd(row.held),
  checks: JSON.stringify(row.outcome?.checks ?? {}),
}));
if (calls.length) {
  const columns = Object.keys(calls[0]);
  const csvEscape = (value) => '"' + String(value).replaceAll('"', '""') + '"';
  const csv = [columns.join(','), ...calls.map((row) => columns.map((key) => csvEscape(row[key])).join(','))].join('\r\n');
  await writeFile(path.join(base, 'calls.csv'), '\uFEFF' + csv + '\r\n');
}

function percentile(values, fraction) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = (sorted.length - 1) * fraction;
  const low = Math.floor(index);
  const high = Math.ceil(index);
  return sorted[low] + (sorted[high] - sorted[low]) * (index - low);
}

const groups = new Map();
for (const row of uat) {
  const result = row.outcome;
  if (!result || ['invalid-key', 'timeout'].includes(result.case)) continue;
  const key = [result.case, result.model, result.variant ?? 'standard'].join('|');
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(row);
}

console.log('| Tác vụ | Model | Bản prompt | Đạt / lượt | p50 / p95 (giây) | Token vào / ra TB | USD TB / cao nhất |');
console.log('|---|---|---|---:|---:|---:|---:|');
for (const [key, rows] of groups) {
  const [task, model, variant] = key.split('|');
  const success = rows.filter((row) => row.outcome.pass);
  const measured = rows.filter((row) => row.outcome.usage && Number.isInteger(row.cost) && row.cost > 0);
  const time = rows.map((row) => row.outcome.elapsedMs).filter(Number.isFinite);
  const input = mean(measured.map((row) => row.outcome.usage.input_tokens));
  const output = mean(measured.map((row) => row.outcome.usage.output_tokens));
  const cost = measured.map((row) => row.cost);
  const formatted = [task, model, variant, success.length + '/' + rows.length,
    seconds(percentile(time, 0.5)) + ' / ' + seconds(percentile(time, 0.95)),
    [input, output].map((number) => number === null ? '—' : Math.round(number)).join(' / '),
    usd(mean(cost)) + ' / ' + usd(cost.length ? Math.max(...cost) : null)];
  console.log('| ' + formatted.join(' | ') + ' |');
}
for (const row of uat) {
  if (!row.outcome || ['invalid-key', 'timeout'].includes(row.outcome.case) || !row.outcome.pass) {
    console.log(JSON.stringify({ request: row.request_name, held: row.held, cost: row.cost,
      code: row.outcome?.code, checks: row.outcome?.checks, elapsedMs: row.outcome?.elapsedMs }));
  }
}
console.log(JSON.stringify({
  attempted: ledger.length,
  measuredMicrousd: ledger.reduce((sum, row) => sum + (row.cost ?? 0), 0),
  unconfirmedUpperMicrousd: ledger.filter((row) => row.cost === null).reduce((sum, row) => sum + row.held, 0),
  reservedAtAllAttemptsMicrousd: ledger.reduce((sum, row) => sum + row.held, 0),
}));
