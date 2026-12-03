// The Credenza agent's get-portfolio-overview action (docs/build-plan.md, Phase 7 task 10; docs/architecture.md,
// "The agent"): the Portfolio overview's five figures, each with the period before, and the emerging risk
// signals, as the page reads them (readPortfolio) and in the page's words (portfolio-text.ts, signals-text.ts).
// Reads only. Each signal is an observed change, never a cause: the summary says so, and it points to
// explain-cdr-change for the potential drivers of a cohort's rise.

import { routePath } from '../frontend/routing';
import { figureTiles, money, monthText, pct, pointsChange } from '../frontend/portfolio-text';
import { quietLines, signalBrief, signalFigures, signalRule, signalTitle } from '../frontend/signals-text';
import { readPortfolio } from '../investigation/portfolio';
import type { PortfolioView, SignalView } from '../shared/portfolio';
import { NO_BOOK, type AgentDeps } from './actions';
import { count, figure, plain, type ActionLink, type Figure, type Outcome } from './respond';

type Ready = Extract<PortfolioView, { state: 'READY' }>;

const SOURCE = {
  month: 'portfolio_month_agg',
  segment: 'portfolio_segment_month_agg',
  roll: 'roll_rate_agg',
  curves: 'cohort_default_agg',
  pd: 'loan_outcome',
} as const;

/** The five figures and the period before each, as the page's tiles write them. */
function tileFigures(view: Ready): Figure[] {
  const now = view.months.at(-1)!;
  const before = view.months.at(-2) ?? null;
  const at = monthText(now.period);
  const was = before ? monthText(before.period) : null;
  const out: Figure[] = [];
  for (const t of figureTiles(view)) {
    if (t.key === 'principal') {
      out.push(figure('Principal outstanding', t.value, at, SOURCE.month));
      if (before && was) out.push(figure('Principal outstanding', money(before.outstandingPrincipal), was, SOURCE.month));
    } else if (t.key === 'npl') {
      out.push(figure('NPL ratio', t.value, at, SOURCE.month));
      if (before && was) out.push(figure('NPL ratio', pct(before.nplRatio), was, SOURCE.month));
    } else if (t.key === 'dpd30') {
      out.push(figure('30+ days past due rate', t.value, at, SOURCE.month));
      if (before && was) out.push(figure('30+ days past due rate', pct(before.dpd30PlusRate), was, SOURCE.month));
    } else if (t.key === 'pd12' && view.pd12) {
      out.push(figure('Observed PD12', t.value, `from ${monthText(view.pd12.at)} to ${monthText(view.pd12.end)}`, SOURCE.pd));
      if (view.pd12Before) out.push(figure('Observed PD12', pct(view.pd12Before.all.pd), `from ${monthText(view.pd12Before.at)} to ${monthText(view.pd12Before.end)}`, SOURCE.pd));
    } else if (t.key === 'cdr' && view.latestCdr) {
      const y = view.latestCdr;
      out.push(figure(`CDR at ${y.monthsOnBook} months`, t.value, y.group, SOURCE.curves));
      if (view.cdrBefore) out.push(figure(`CDR at ${y.monthsOnBook} months`, pct(view.cdrBefore.cdr), view.cdrBefore.group, SOURCE.curves));
    }
    if (t.change && t.change !== 'No change' && t.key !== 'principal') out.push(figure(`Change in ${t.label} from the period before`, t.change, at, t.key === 'pd12' ? SOURCE.pd : t.key === 'cdr' ? SOURCE.curves : SOURCE.month));
  }
  return out;
}

/** A signal's figures, each named and sourced, written as its line on the page writes them. */
function signalFiguresOf(s: SignalView): Figure[] {
  if (s.kind === 'COHORT_CDR') {
    const about = `${s.target.group} against ${s.baseline.group}`;
    const at = `at ${s.monthsOnBook} months`;
    return [
      figure(`CDR ${at}`, pct(s.target.cdr), s.target.group, SOURCE.curves),
      figure(`CDR ${at}`, pct(s.baseline.cdr), s.baseline.group, SOURCE.curves),
      figure(`Change in CDR ${at}`, pointsChange(s.target.cdr, s.baseline.cdr), about, SOURCE.curves),
      figure('z-score on loan counts', s.zScore.toFixed(2), about, SOURCE.curves),
      figure(`Loans observed ${s.monthsOnBook} months`, count(s.target.loans), s.target.group, SOURCE.curves),
      figure(`Loans defaulted by ${s.monthsOnBook} months`, count(s.target.defaults), s.target.group, SOURCE.curves),
      figure(`Loans observed ${s.monthsOnBook} months`, count(s.baseline.loans), s.baseline.group, SOURCE.curves),
      figure(`Loans defaulted by ${s.monthsOnBook} months`, count(s.baseline.defaults), s.baseline.group, SOURCE.curves),
    ];
  }
  if (s.kind === 'SEGMENT_DPD') {
    const about = signalTitle(s).replace(', 30+ days past due', '');
    const first = s.months[0]!;
    const last = s.months.at(-1)!;
    return [
      ...s.months.map((m) => figure('30+ days past due rate', pct(m.rate), `${about}, ${monthText(m.period)}`, SOURCE.segment)),
      figure('Change in the 30+ days past due rate', pointsChange(last.rate, first.rate), `${about}, ${monthText(first.period)} to ${monthText(last.period)}`, SOURCE.segment),
      figure('Share of principal outstanding', pct(s.share), `${about}, ${monthText(last.period)}`, SOURCE.segment),
    ];
  }
  const last = s.months.at(-1)!;
  const window = `the ${s.months.length - 1} months before ${monthText(last.period)}`;
  return [
    figure('Roll rate from current to 30 days past due', pct(last.rate), monthText(last.period), SOURCE.roll),
    figure('Mean roll rate', pct(s.mean), window, SOURCE.roll),
    figure('Standard deviation of the roll rate', `${(s.sd * 100).toFixed(2)} points`, window, SOURCE.roll),
    figure('z-score', s.zScore.toFixed(2), monthText(last.period), SOURCE.roll),
  ];
}

const overviewUrl = (base: { site: string | null; page: string | null }) => (base.site && base.page ? `${base.site}${base.page}${routePath('overview')}` : null);

/** The overview's figures and the emerging risk signals on the book loaded now. Reads only. */
export async function getPortfolioOverview(deps: AgentDeps): Promise<Outcome> {
  const view = await readPortfolio(deps.runner);
  if (view.state !== 'READY') return { outcome: 'NO_BOOK', response: plain(NO_BOOK) };
  const signals = view.signals;
  const now = view.months.at(-1)!;
  const before = view.months.at(-2) ?? null;

  const figures: Figure[] = [];
  const seen = new Set<string>();
  const add = (f: Figure) => {
    const key = `${f.name}|${f.value}|${f.about}`;
    if (seen.has(key)) return;
    seen.add(key);
    figures.push(f);
  };
  for (const f of tileFigures(view)) add(f);
  for (const s of [...signals.cohorts, ...signals.segments.filter((x) => x.raised), ...(signals.roll ? [signals.roll] : [])]) for (const f of signalFiguresOf(s)) add(f);

  const items = [
    ...signals.raised.map((s, i) => ({ signal: i + 1, raised: true, what: signalTitle(s), figures: signalFigures(s), rule: signalRule(s, signals.rules) })),
    ...quietLines(signals).map((line) => ({ raised: false, checked: line })),
  ];
  const tiles = figureTiles(view)
    .filter((t) => t.key !== 'principal')
    .map((t) => `${t.label} ${t.value}${t.before ? ` (${t.before.replace(/^From /, 'from ')})` : ''}`)
    .join('; ');
  const month = before ? `${monthText(now.period)}, against ${monthText(before.period)}` : monthText(now.period);
  const summary =
    `${signalBrief(signals, 'in the items')} ` +
    `${signals.raised.length === 0 ? 'No rule raised a signal' : `${signals.raised.length} ${signals.raised.length === 1 ? 'signal' : 'signals'} raised`}; the items list each signal with the rule it was held to, and what each rule checked that raised nothing. ` +
    `The book as of ${month}: ${tiles}.`;

  const base = await deps.linkBase();
  const url = overviewUrl(base);
  const links: ActionLink[] = url ? [{ title: 'Portfolio overview in Credenza', url }] : [];
  const top = signals.raised[0];
  const next =
    top?.kind === 'COHORT_CDR'
      ? [`explain-cdr-change with target ${top.target.group}, baseline ${top.baseline.group}, monthsOnBook ${top.monthsOnBook}, for the potential drivers of the top signal`]
      : ['get-cohort-curves for the cohorts compared at each month on book'];
  return { outcome: signals.raised.length > 0 ? 'READY' : 'NO_SIGNAL', response: { summary, figures, items, links, quoted: [], next } };
}
