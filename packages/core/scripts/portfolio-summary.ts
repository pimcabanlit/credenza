/**
 * Generate the synthetic book and print the headline numbers and the
 * drill-down for the 2024 vs 2023 cohorts. Usage:
 *   npm run summary            (defaults)
 *   npm run summary -- --mob 12 --loans 1100
 */
import {
  DEFAULT_CONFIG,
  cdrAt,
  cdrChangeBySegment,
  drillDown,
  generatePortfolio,
  nplRatio,
  observedPd12,
  recoveryRate,
  type LoanPerformanceMonth,
  type LoanSummary,
} from '../src/index';

const args = process.argv.slice(2);
const arg = (name: string, fallback: number): number => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? Number(args[i + 1]) : fallback;
};
const mob = arg('mob', 12);
const config = { ...DEFAULT_CONFIG, loansPerMonth: arg('loans', DEFAULT_CONFIG.loansPerMonth) };
const asOf = config.asOfPeriod;
const pct = (x: number | null | undefined, d = 2): string => (x == null ? 'n/a' : `${(x * 100).toFixed(d)}%`);

const started = Date.now();
const summaries: LoanSummary[] = [];
const lastMonthRows: LoanPerformanceMonth[] = [];
let monthRows = 0;
let events = 0;
for (const loan of generatePortfolio(config)) {
  summaries.push(loan.summary);
  monthRows += loan.months.length;
  events += loan.events.length;
  for (const row of loan.months) if (row.period === asOf) lastMonthRows.push(row);
}
console.log(`Generated ${summaries.length} loans, ${monthRows} monthly rows, ${events} events in ${Date.now() - started} ms`);

const byYear = (y: number): LoanSummary[] => summaries.filter((s) => s.origination.cohort.startsWith(String(y)));
const c2023 = byYear(2023);
const c2024 = byYear(2024);

console.log(`\nCDR at ${mob} months on book by origination year`);
for (const y of [2022, 2023, 2024, 2025]) {
  const p = cdrAt(byYear(y), mob, asOf);
  console.log(`  ${y}: ${pct(p?.cdr)} (${p?.loans ?? 0} loans observed)`);
}

console.log(`\nNPL ratio ${asOf}: ${pct(nplRatio(lastMonthRows, asOf).nplRatio)}`);
const rec = recoveryRate(summaries, 12, asOf);
console.log(`12-month recovery rate: ${pct(rec.recoveryRate)} on ${rec.defaults} defaults (LGD ${pct(rec.lgd)})`);
const pd = observedPd12(summaries, '202401', asOf);
console.log(`Observed PD12 from 202401: ${Object.entries(pd).sort().map(([k, v]) => `${k} ${pct(v.pd)}`).join(', ')}`);

for (const dimension of ['riskBand', 'channel', 'incomeVerified', 'dtiBand'] as const) {
  const breakdown = cdrChangeBySegment(c2024, c2023, dimension, mob, asOf);
  console.log(`\nCDR${mob} change 2024 vs 2023 by ${dimension}: ${pct(breakdown.baselineCdr)} -> ${pct(breakdown.targetCdr)} (delta ${pct(breakdown.delta)})`);
  for (const s of breakdown.segments) {
    console.log(`  ${s.segment.padEnd(7)} ${pct(s.baselineCdr)} -> ${pct(s.targetCdr)}, weight ${pct(s.baselineWeight, 0)} -> ${pct(s.targetWeight, 0)}, rate ${pct(s.rateEffect, 3)}, mix ${pct(s.mixEffect, 3)}`);
  }
}

console.log('\nDrill-down path');
for (const step of await drillDown(c2024, c2023, mob, asOf)) {
  const d = step.driver;
  console.log(`  ${d.dimension}=${d.segment}: ${pct(d.baselineCdr)} -> ${pct(d.targetCdr)}, explains ${pct(d.shareOfChange, 0)} of the change`);
}
