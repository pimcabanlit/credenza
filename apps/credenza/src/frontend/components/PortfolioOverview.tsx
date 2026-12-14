// Monitor > Portfolio overview (Phase 7, task 9; docs/architecture.md, "The global page"): the book as of its
// last month in five figures, each against the period before, and four tabs, one idea each: the emerging risk
// signals (task 10), the trend, exposure by risk band, and CDR by product and risk band. Every figure opens the rows that add up to it (FigureRows).
// The title, the figures and the tabs stay put while a tab scrolls. Reads only.

import React, { useState } from 'react';
import { BarChart, Box, Button, DonutChart, DynamicTable, Heading, Inline, Label, LineChart, Select, Spinner, Stack, Tab, TabList, TabPanel, Tabs, Text, Tooltip, xcss } from '@forge/react';
import {
  asOfText,
  BAND_HINT,
  bandTable,
  defaultRows,
  donutRows,
  figureTiles,
  gridHint,
  NO_BANDS,
  gridTable,
  rateRows,
  TABS,
  TREND_HINT,
  trendTable,
  type FigureTile,
} from '../portfolio-text';
import { investigationPick, NO_SIGNAL, quietLines, ROVO_QUESTION, signalBrief, signalFigures, signalRule, SIGNALS_HINT, signalTitle } from '../signals-text';
import { useCdrGrid, usePortfolio } from '../useInvestigation';
import { useSectionHeight } from '../useSectionHeight';
import type { CohortSignalView, PortfolioView, SignalView } from '../../shared/portfolio';
import { openCredenza } from './Explanation';
import { FigureRows, type RowsOpen } from './FigureRows';
import { Card, CardHeading, Hinted, LinkText, SectionTitle } from './page';
import { End, tableHead } from './table-head';

type Ready = Extract<PortfolioView, { state: 'READY' }>;

/**
 * What the tab under the pinned part doesn't get: the title with the date, the figures, the tab list and the
 * margins, measured on the development site at 1280 × 609.
 */
const HEADER = 262;
const scrolls = (height: number) => xcss({ maxHeight: `${height}px`, overflowY: 'auto', overflowX: 'hidden' });
/** A long table shows five rows, then scrolls inside its card (docs/design-preferences.md). */
const fiveRows = xcss({ maxHeight: '252px', overflowY: 'auto' });
const half = xcss({ flexGrow: 1, width: '0px', minWidth: '360px' });
const donutBox = xcss({ width: '260px' });
/** Beside the donut at the real window size: about 860 wide, less the donut and the gap. */
const wide = xcss({ flexGrow: 1, width: '0px', minWidth: '520px' });
/** Five in one row at the real window size (1280 wide, about 860 of it beside Jira's sidebar). */
const tileBox = xcss({ flexGrow: 1, width: '0px', minWidth: '150px' });
/**
 * Two lines of a tile's small label (16px each), so a label on one line takes the room of one on two, and
 * each figure, period before, change and link sits on the same line across the row.
 */
const tileLabel = xcss({ minHeight: '32px' });
/** A tile's line kept when it has nothing to say, such as a book with no period before, so the lines under it stay in line with the other tiles. */
const EMPTY_LINE = '\u00a0';
const picker = xcss({ width: '140px' });
/** A chart's card heading and padding, which the chart itself doesn't get. */
const CHART_CHROME = 72;
const chartHeight = (space: number) => Math.min(300, Math.max(200, space - CHART_CHROME));

/** Cohorts and a month on book picked for another section: Start investigation opens Potential drivers, a source link Cohort curves. */
export interface SignalPick {
  target: string;
  baseline: string;
  monthsOnBook: number;
  section: 'drivers' | 'curves';
}

export function PortfolioOverviewSection({ onPick }: { onPick?: (pick: SignalPick) => void }) {
  const { value, error } = usePortfolio();
  return (
    <Stack space="space.200">
      {value?.state === 'READY' ? null : <SectionTitle title="Portfolio overview" />}
      {error ? <Text>{error}</Text> : !value ? <Spinner label="Reading the portfolio" /> : value.state === 'NO_BOOK' ? <Text>The portfolio overview shows once the book is loaded.</Text> : <Overview view={value} onPick={onPick} />}
    </Stack>
  );
}

function Overview({ view, onPick }: { view: Ready; onPick?: (pick: SignalPick) => void }) {
  const [tab, setTab] = useState(0);
  const [open, setOpen] = useState<RowsOpen | null>(null);
  const height = useSectionHeight(HEADER);
  const tiles = figureTiles(view);
  const rowsOf = (tile: FigureTile): RowsOpen => {
    if (tile.key === 'pd12') return { kind: 'pd12' };
    if (tile.key === 'cdr') return { kind: 'year' };
    return { kind: 'month', figure: tile.key, period: view.asOfPeriod, band: null };
  };
  return (
    <Stack space="space.200">
      <Inline space="space.200" alignBlock="end" spread="space-between">
        <SectionTitle title="Portfolio overview" />
        <Text color="color.text.subtle">{asOfText(view.asOfPeriod)}</Text>
      </Inline>
      <FigureTiles tiles={tiles} onOpen={(t) => setOpen(rowsOf(t))} />
      <Tabs id="credenza-portfolio-tabs" selected={tab} onChange={(index: number) => setTab(index)}>
        <TabList>
          {TABS.map((t) => (
            <Tab key={t}>{t}</Tab>
          ))}
        </TabList>
        <TabPanel>
          <Box xcss={scrolls(height)} paddingBlockStart="space.200">
            <SignalsTab view={view} onOpen={setOpen} onPick={onPick} />
          </Box>
        </TabPanel>
        <TabPanel>
          <Box xcss={scrolls(height)} paddingBlockStart="space.200">
            <Trend view={view} height={height} onOpen={setOpen} />
          </Box>
        </TabPanel>
        <TabPanel>
          <Box xcss={scrolls(height)} paddingBlockStart="space.200">
            <Exposure view={view} height={height} onOpen={setOpen} />
          </Box>
        </TabPanel>
        <TabPanel>
          <Box xcss={scrolls(height)} paddingBlockStart="space.200">
            <Grid view={view} onOpen={setOpen} />
          </Box>
        </TabPanel>
      </Tabs>
      {open ? <FigureRows view={view} open={open} onClose={() => setOpen(null)} /> : null}
    </Stack>
  );
}

/**
 * The emerging risk signals (task 10): the brief code writes on the top signal, with Start investigation (the
 * one primary button), Ask Rovo and its sources; beside it each signal raised, and what each rule checked that
 * raised nothing. Start investigation picks the signal's cohorts and month on Potential drivers; the person runs it.
 */
function SignalsTab({ view, onOpen, onPick }: { view: Ready; onOpen: (o: RowsOpen) => void; onPick?: (pick: SignalPick) => void }) {
  const signals = view.signals;
  const top = signals.raised[0] ?? null;
  const [rovoProblem, setRovoProblem] = useState<string | null>(null);
  const investigate = (s: CohortSignalView, section: SignalPick['section'] = 'drivers') => onPick?.({ ...investigationPick(s), section });
  const ask = () => {
    setRovoProblem(null);
    void openCredenza(ROVO_QUESTION).then(setRovoProblem);
  };
  return (
    <Inline space="space.200" rowSpace="space.200" shouldWrap alignBlock="start">
      <Box xcss={half}>
        <Card>
          <Stack space="space.150">
            <CardHeading title={top ? 'The top signal' : 'Emerging risk signals'} hint={SIGNALS_HINT} />
            <Text>{signalBrief(signals)}</Text>
            <Inline space="space.100" alignBlock="center" shouldWrap>
              {top?.kind === 'COHORT_CDR' && onPick ? (
                <Button appearance="primary" onClick={() => investigate(top)}>
                  Start investigation
                </Button>
              ) : null}
              <Button onClick={ask}>Ask Rovo</Button>
            </Inline>
            {rovoProblem ? <Text color="color.text.subtle">{rovoProblem}</Text> : null}
            {top ? (
              <Inline space="space.150" shouldWrap>
                <Text size="small" color="color.text.subtle">
                  Sources:
                </Text>
                {top.kind === 'COHORT_CDR' && onPick ? <LinkText onClick={() => investigate(top, 'curves')}>{`Cohort curves, ${top.target.group} and ${top.baseline.group}`}</LinkText> : null}
                <LinkText onClick={() => onOpen({ kind: 'signal', signal: top })}>Show the rows</LinkText>
              </Inline>
            ) : null}
          </Stack>
        </Card>
      </Box>
      <Box xcss={half}>
        <Stack space="space.200">
          {signals.raised.length > 0 ? (
            <Card>
              <Stack space="space.150">
                <CardHeading title={`Signals raised (${signals.raised.length})`} hint="Each one in order, the top one first. Hover a signal's name for the rule and thresholds it was held to." />
                {signals.raised.map((s, i) => (
                  <SignalLine key={`${s.kind}-${i}`} signal={s} rules={signals.rules} onOpen={onOpen} onInvestigate={s.kind === 'COHORT_CDR' && onPick ? () => investigate(s) : undefined} />
                ))}
              </Stack>
            </Card>
          ) : null}
          <Card>
            <Stack space="space.100">
              <CardHeading title={signals.raised.length > 0 ? 'Checked, nothing raised' : NO_SIGNAL} hint="What each rule looked at that raised no signal, with its figures." />
              {quietLines(signals).map((line) => (
                <Text key={line} size="small">
                  {line}
                </Text>
              ))}
            </Stack>
          </Card>
        </Stack>
      </Box>
    </Inline>
  );
}

/** One signal: its name with the rule on hover, its figures, its rows, and for a cohort signal Start investigation. */
function SignalLine({ signal, rules, onOpen, onInvestigate }: { signal: SignalView; rules: Ready['signals']['rules']; onOpen: (o: RowsOpen) => void; onInvestigate?: () => void }) {
  return (
    <Stack space="space.050">
      <Hinted hint={signalRule(signal, rules)}>
        <Text weight="medium">{signalTitle(signal)}</Text>
      </Hinted>
      <Text size="small">{signalFigures(signal)}</Text>
      <Inline space="space.150">
        <LinkText onClick={() => onOpen({ kind: 'signal', signal })}>Show the rows</LinkText>
        {onInvestigate ? <LinkText onClick={onInvestigate}>Start investigation</LinkText> : null}
      </Inline>
    </Stack>
  );
}

/** The five figures in one row, each tile as tall as the tallest. */
export function FigureTiles({ tiles, onOpen }: { tiles: FigureTile[]; onOpen: (tile: FigureTile) => void }) {
  return (
    <Inline space="space.150" rowSpace="space.150" shouldWrap alignBlock="stretch">
      {tiles.map((t) => (
        <FigureTileView key={t.key} tile={t} onOpen={() => onOpen(t)} />
      ))}
    </Inline>
  );
}

/**
 * One figure: its name with the basis on hover, the figure, the period before and the change, and its rows.
 * Every tile in the row is as tall as the tallest, and each of its lines sits where the others' do.
 */
export function FigureTileView({ tile, onOpen }: { tile: FigureTile; onOpen: () => void }) {
  return (
    <Box xcss={tileBox}>
      <Card padding="space.150" fill>
        <Stack space="space.050">
          <Box xcss={tileLabel}>
            <Hinted hint={tile.hint}>
              <Text size="small" weight="medium" color="color.text.subtle">
                {tile.label}
              </Text>
            </Hinted>
          </Box>
          <Heading as="h3" size="medium">
            {tile.value}
          </Heading>
          <Text size="small" color="color.text.subtlest">
            {tile.before ?? EMPTY_LINE}
          </Text>
          <Text size="small" color="color.text.subtle">
            {tile.change ?? EMPTY_LINE}
          </Text>
          <LinkText onClick={onOpen}>Show the rows</LinkText>
        </Stack>
      </Card>
    </Box>
  );
}

export function Trend({ view, height, onOpen }: { view: Ready; height: number; onOpen: (o: RowsOpen) => void }) {
  const rows = trendTable(view.months);
  return (
    <Stack space="space.200">
      <Inline space="space.200" rowSpace="space.200" shouldWrap alignBlock="stretch">
        <Box xcss={half}>
          <Card fill>
            <Stack space="space.100">
              <CardHeading title="30+ days past due and NPL ratio" hint={TREND_HINT} />
              <LineChart data={rateRows(view.months)} xAccessor="month" yAccessor="rate" colorAccessor="series" height={chartHeight(height)} showBorder={false} />
            </Stack>
          </Card>
        </Box>
        <Box xcss={half}>
          <Card fill>
            <Stack space="space.100">
              <CardHeading title="New defaults" hint="Loans that defaulted in each month, across the book." />
              <BarChart data={defaultRows(view.months)} xAccessor="month" yAccessor="defaults" height={chartHeight(height)} showBorder={false} />
            </Stack>
          </Card>
        </Box>
      </Inline>
      <Card>
        <Stack space="space.150">
          <CardHeading title="Each month" hint={`${TREND_HINT} Open a month to see each cohort's part of it.`} />
          <Box xcss={fiveRows}>
            <DynamicTable
              label="The portfolio each month"
              head={tableHead([
                { key: 'month', content: 'Month' },
                { key: 'principal', content: <End>Principal outstanding</End> },
                { key: 'dpd30', content: <End>30+ days past due</End> },
                { key: 'npl', content: <End>NPL ratio</End> },
                { key: 'defaults', content: <End>New defaults</End> },
                { key: 'ead', content: <End>Their exposure at default</End> },
              ])}
              rows={rows.map((r) => ({
                key: r.period,
                cells: [
                  { key: 'month', content: <LinkText onClick={() => onOpen({ kind: 'month', figure: 'month', period: r.period, band: null })}>{r.month}</LinkText> },
                  { key: 'principal', content: <End>{r.principal}</End> },
                  { key: 'dpd30', content: <End>{r.dpd30}</End> },
                  { key: 'npl', content: <End>{r.npl}</End> },
                  { key: 'defaults', content: <End>{r.defaults}</End> },
                  { key: 'ead', content: <End>{r.ead}</End> },
                ],
              }))}
            />
          </Box>
        </Stack>
      </Card>
    </Stack>
  );
}

export function Exposure({ view, height, onOpen }: { view: Ready; height: number; onOpen: (o: RowsOpen) => void }) {
  if (view.exposureByBand.length === 0) return <Text>{NO_BANDS}</Text>;
  const now = view.months.at(-1)!;
  const rows = bandTable(view.exposureByBand, now);
  const open = (band: string) => onOpen({ kind: 'month', figure: 'band', period: view.asOfPeriod, band });
  return (
    <Inline space="space.200" rowSpace="space.200" shouldWrap alignBlock="stretch">
      <Box xcss={donutBox}>
        <Card fill>
          <Stack space="space.100">
            <CardHeading title="Principal outstanding" hint={BAND_HINT} />
            <DonutChart data={donutRows(view.exposureByBand)} colorAccessor="band" labelAccessor="band" valueAccessor="principal" height={chartHeight(height)} showBorder={false} />
          </Stack>
        </Card>
      </Box>
      <Box xcss={wide}>
        <Card fill>
          <Stack space="space.150">
            <CardHeading title="Each risk band" hint={`${BAND_HINT} Open a band to see each cohort's part of it.`} />
            <DynamicTable
              label="Exposure by risk band"
              head={tableHead([
                { key: 'band', content: 'Risk band' },
                { key: 'loans', content: <End>Loans</End> },
                { key: 'principal', content: <End>Principal outstanding</End> },
                { key: 'share', content: <End>Share</End> },
                { key: 'dpd30', content: <End>30+ days past due</End> },
                { key: 'npl', content: <End>NPL ratio</End> },
              ])}
              rows={rows.map((r) => {
                const text = (s: string) => (r.total ? <Text weight="bold">{s}</Text> : s);
                return {
                  key: r.key,
                  cells: [
                    { key: 'band', content: r.total ? text(r.band) : <LinkText onClick={() => open(r.key)}>{r.band}</LinkText> },
                    { key: 'loans', content: <End>{text(r.loans)}</End> },
                    { key: 'principal', content: <End>{text(r.principal)}</End> },
                    { key: 'share', content: <End>{text(r.share)}</End> },
                    { key: 'dpd30', content: <End>{text(r.dpd30)}</End> },
                    { key: 'npl', content: <End>{text(r.npl)}</End> },
                  ],
                };
              })}
            />
          </Stack>
        </Card>
      </Box>
    </Inline>
  );
}

function Grid({ view, onOpen }: { view: Ready; onOpen: (o: RowsOpen) => void }) {
  const first = view.gridYears[0] ?? null;
  const [year, setYear] = useState(first);
  const other = useCdrGrid(year !== null && year !== first ? year : null);
  if (!view.grid || year === null) return <Text>No year of cohorts has been observed long enough for a CDR yet.</Text>;
  const grid = year === first ? view.grid : other.value?.state === 'READY' ? other.value.grid : null;
  const options = view.gridYears.map((y) => ({ label: y, value: y }));
  return (
    <Card>
      <Stack space="space.150">
        <Inline space="space.200" spread="space-between" alignBlock="end">
          <CardHeading title={`CDR at ${view.grid.monthsOnBook} months by product and risk band`} hint={`${gridHint(view.grid.monthsOnBook)} Open a cell to see each cohort quarter's part of it.`} />
          <Box xcss={picker}>
            <Label labelFor="credenza-grid-year">Cohort</Label>
            <Select inputId="credenza-grid-year" options={options} value={options.find((o) => o.value === year) ?? null} onChange={(o: { value: string } | null) => o && setYear(o.value)} />
          </Box>
        </Inline>
        {other.error ? <Text>{other.error}</Text> : null}
        {other.value && other.value.state !== 'READY' ? <Text>{other.value.state === 'INVALID' ? other.value.reason : 'The book is being loaded again.'}</Text> : null}
        {!grid ? (
          other.error || other.value ? null : <Spinner label={`Reading ${year}`} />
        ) : (
          <GridTable grid={grid} onOpen={onOpen} />
        )}
      </Stack>
    </Card>
  );
}

function GridTable({ grid, onOpen }: { grid: NonNullable<Ready['grid']>; onOpen: (o: RowsOpen) => void }) {
  const table = gridTable(grid);
  return (
    <DynamicTable
      label={`CDR at ${grid.monthsOnBook} months by product and risk band, ${grid.group}`}
      head={tableHead([{ key: 'product', content: 'Product' }, ...table.bands.map((b) => ({ key: b, content: <End>{`Band ${b}`}</End> }))])}
      rows={table.rows.map((r) => ({
        key: r.product,
        cells: [
          { key: 'product', content: r.label },
          ...r.cells.map((c) => ({
            key: c.band,
            content: (
              <End>
                {c.text && c.hint ? (
                  <Tooltip content={c.hint}>
                    <LinkText onClick={() => onOpen({ kind: 'cell', group: grid.group, product: r.product, band: c.band })}>{c.text}</LinkText>
                  </Tooltip>
                ) : (
                  <Text color="color.text.subtlest">None observed</Text>
                )}
              </End>
            ),
          })),
        ],
      }))}
    />
  );
}
