/**
 * Generate the synthetic book and print the headline numbers, the portfolio
 * overview's figures and the drill-down for the 2024 vs 2023 cohorts. Usage:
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
  addMonths,
  overviewFromBook,
  pd12Start,
  withAll,
  yearsObserved,
  recoveryRate,
  signalsFromBook,
  SIGNAL_RULES,
  type GeneratedLoan,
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
const book: GeneratedLoan[] = [];
let monthRows = 0;
let events = 0;
for (const loan of generatePortfolio(config)) {
  book.push(loan);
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

const money = (x: number): string => Math.round(x).toLocaleString('en-US');
const overview = overviewFromBook(book, asOf, '2024');
const now = overview.months.at(-1)!;
const before = overview.months.at(-2)!;
console.log(`\nPortfolio overview as of ${overview.asOf} (the month before, ${before.period}, in brackets)`);
console.log(`  Principal outstanding: ${money(now.outstandingPrincipal)} (${money(before.outstandingPrincipal)}), ${now.loansOutstanding} loans (${before.loansOutstanding})`);
console.log(`  NPL ratio: ${pct(now.nplRatio)} (${pct(before.nplRatio)})`);
console.log(`  30+ DPD rate: ${pct(now.dpd30PlusRate)} (${pct(before.dpd30PlusRate)})`);
console.log(`  New defaults: ${now.newDefaults}, EAD ${money(now.newDefaultEad)} (${before.newDefaults}, ${money(before.newDefaultEad)})`);
console.log(`  Observed PD12 from ${overview.pd12.at} to ${overview.pd12.end}: ${pct(overview.pd12.all.pd)} (${overview.pd12.all.defaults} of ${overview.pd12.all.performing}); ${Object.entries(overview.pd12.byBand).sort().map(([k, v]) => `${k} ${pct(v.pd)}`).join(', ')}`);
console.log(`  12-month recovery rate: ${pct(overview.recovery.recoveryRate)} on ${overview.recovery.defaults} defaults`);
console.log(`  Exposure by risk band: ${overview.exposureByBand.map((s) => `${s.segment} ${money(s.outstandingPrincipal)} (${pct(s.share, 1)}, 30+ DPD ${pct(s.dpd30PlusRate)})`).join('; ')}`);
console.log(`  CDR at ${overview.cdrGrid.monthsOnBook} months, ${overview.cdrGrid.group}, by product and risk band:`);
for (const c of overview.cdrGrid.cells) console.log(`    ${c.product.padEnd(9)} ${c.riskBand}: ${pct(c.cdr)} (${c.defaults} of ${c.loans} loans)`);
console.log(`  Trend, the last 6 months: ${overview.months.slice(-6).map((m) => `${m.period} 30+ ${pct(m.dpd30PlusRate)} NPL ${pct(m.nplRatio)} new defaults ${m.newDefaults}`).join('; ')}`);

// The five figures the Portfolio overview pins at the top, each against the period before (Phase 7, task 9).
const pdBeforeAt = addMonths(pd12Start(asOf), -1);
const pdBefore = withAll(pdBeforeAt, observedPd12(summaries, pdBeforeAt, asOf));
const [latest, yearBefore] = yearsObserved(summaries, mob, asOf);
console.log(`\nThe five figures, as the Portfolio overview shows them (now, then the period before)`);
console.log(`  Principal outstanding: ${money(now.outstandingPrincipal)} in ${now.period}; ${money(before.outstandingPrincipal)} in ${before.period}`);
console.log(`  NPL ratio: ${pct(now.nplRatio)}; ${pct(before.nplRatio)}`);
console.log(`  30+ days past due: ${pct(now.dpd30PlusRate)}; ${pct(before.dpd30PlusRate)}`);
console.log(`  Observed PD12: ${pct(overview.pd12.all.pd)} from ${overview.pd12.at} to ${overview.pd12.end}; ${pct(pdBefore.all.pd)} from ${pdBefore.at} to ${pdBefore.end} (${pdBefore.all.defaults} of ${pdBefore.all.performing})`);
console.log(`  ${latest?.group}'s CDR at ${mob} months: ${pct(latest?.cdr)}; ${yearBefore?.group}: ${pct(yearBefore?.cdr)}`);

// The emerging risk signals the Portfolio overview lists (Phase 7, task 10), then every check that raised nothing.
const signals = signalsFromBook(book, asOf);
const z = (x: number) => x.toFixed(2);
console.log(`\nEmerging risk signals as of ${asOf} (cohort z-score at least ${SIGNAL_RULES.cohortMinZ}; a segment's 30+ DPD up ${SIGNAL_RULES.segmentRises} months running by ${pct(SIGNAL_RULES.segmentMinRise)} or more; roll rate ${SIGNAL_RULES.rollMinZ} sd above ${SIGNAL_RULES.rollWindow} months)`);
const line = (c: (typeof signals.raised)[number]) =>
  c.kind === 'COHORT_CDR'
    ? `${c.target.group} vs ${c.baseline.group} at ${c.monthsOnBook} months: ${pct(c.target.cdr)} vs ${pct(c.baseline.cdr)} (${c.target.defaults} of ${c.target.loans} vs ${c.baseline.defaults} of ${c.baseline.loans}), z ${z(c.zScore)}`
    : c.kind === 'SEGMENT_DPD'
      ? `${c.dimension} ${c.segment} 30+ DPD: ${c.months.map((m) => `${m.period} ${pct(m.rate)}`).join(', ')}; up ${pct(c.rise)}, share ${pct(c.share, 1)}`
      : `roll rate current to 30 DPD ${c.months.at(-1)!.period}: ${pct(c.rate, 3)} vs mean ${pct(c.mean, 3)} sd ${pct(c.sd, 3)}, z ${z(c.zScore)}`;
signals.raised.forEach((c, i) => console.log(`  ${i + 1}. ${line(c)}`));
if (signals.raised.length === 0) console.log('  none');
console.log('  Checked, not raised:');
for (const c of [...signals.cohorts, ...signals.segments, ...(signals.roll ? [signals.roll] : [])].filter((x) => !x.raised)) console.log(`    ${line(c)}`);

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
