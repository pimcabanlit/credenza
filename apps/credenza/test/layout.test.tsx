// Boxes side by side are one height, and a tile's lines sit where its neighbours' do (docs/design-preferences.md,
// "Cards and separation"). Each section's layout is drawn with UI Kit replaced by plain elements of the same
// name, then walked: every row of cards stretches its columns, and every card in it fills its column. Jira's own
// layout is checked on the development site, as each deploy is.

import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG, generatePortfolio } from '@credenza/core';

vi.mock('@forge/react', () => {
  const names = [
    'BarChart', 'Bleed', 'Box', 'Button', 'DonutChart', 'DynamicTable', 'Heading', 'Icon', 'Inline', 'Label', 'LineChart', 'Lozenge', 'Modal',
    'ModalBody', 'ModalFooter', 'ModalHeader', 'ModalTitle', 'Pressable', 'SectionMessage', 'Select', 'Spinner', 'Stack', 'Tab', 'TabList',
    'TabPanel', 'Tabs', 'Text', 'Tooltip', 'User',
  ];
  // The issue panel's module draws itself when imported; here that does nothing.
  return { ...Object.fromEntries(names.map((n) => [n, n])), xcss: (style: unknown) => style, default: { render: () => undefined } };
});
vi.mock('@forge/bridge', () => ({ makeInvoke: () => async () => undefined, rovo: { open: async () => undefined }, router: { navigate: async () => undefined } }));

const { BoxedText, Card, Crumbs, StatTile, Tiles } = await import('../src/frontend/components/page');
const { CurvesSection } = await import('../src/frontend/components/CohortCurves');
const { Exposure, FigureTiles, FigureTileView, Trend } = await import('../src/frontend/components/PortfolioOverview');
const { Linked } = await import('../src/frontend/issue-context');
const { NotLoadedOverview } = await import('../src/frontend/components/Overview');
const { figureTiles } = await import('../src/frontend/portfolio-text');
const { readPortfolio } = await import('../src/investigation/portfolio');
const { fakePortfolioDb } = await import('./support/fake-portfolio-db');
type PortfolioView = import('../src/shared/portfolio').PortfolioView;
type CurvesView = import('../src/shared/investigation').CurvesView;
type FindingView = import('../src/shared/investigation').FindingView;

/** One UI Kit element, with what it holds. */
interface Node {
  type: string;
  props: Record<string, unknown>;
  children: Node[];
  text: string;
}

/** Calls each component as React would, until only UI Kit's elements are left. The components walked use no hooks. */
function walk(node: React.ReactNode): Node[] {
  if (node === null || node === undefined || typeof node === 'boolean') return [];
  if (typeof node === 'string' || typeof node === 'number') return [{ type: '#text', props: {}, children: [], text: String(node) }];
  if (Array.isArray(node)) return node.flatMap(walk);
  if (!React.isValidElement(node)) return [];
  const { type, props } = node as React.ReactElement<Record<string, unknown>>;
  if (typeof type === 'function') return walk((type as (p: unknown) => React.ReactNode)(props));
  if ((type as unknown) === React.Fragment) return walk(props.children as React.ReactNode);
  const children = walk(props.children as React.ReactNode);
  return [{ type: String(type), props, children, text: children.map((c) => c.text).join('') }];
}
const draw = (element: React.ReactElement) => walk(element);
const all = (nodes: Node[]): Node[] => nodes.flatMap((n) => [n, ...all(n.children)]);
const style = (n: Node) => (n.props.xcss ?? {}) as Record<string, unknown>;
const isCard = (n: Node) => n.type === 'Box' && style(n).borderStyle === 'solid';

/** Every row that holds two or more columns, each a Box whose first element is a card: each card and its column. */
function cardRows(nodes: Node[]) {
  return all(nodes)
    .filter((n) => n.type === 'Inline')
    .map((row) => ({ row, cards: row.children.filter((col) => col.type === 'Box' && col.children[0] && isCard(col.children[0])).map((col) => col.children[0]!) }))
    .filter((r) => r.cards.length >= 2);
}
/** Every row of cards stretches its columns, and every card fills its column, so they end on one line. */
function expectOneHeight(nodes: Node[], rows: number) {
  const found = cardRows(nodes);
  expect(found).toHaveLength(rows);
  for (const { row, cards } of found) {
    expect(row.props.alignBlock).toBe('stretch');
    for (const card of cards) expect(style(card).height).toBe('100%');
  }
}

type Ready = Extract<PortfolioView, { state: 'READY' }>;
const db = fakePortfolioDb(DEFAULT_CONFIG, [...generatePortfolio(DEFAULT_CONFIG)]);
const portfolio = (await readPortfolio(db.runner)) as Ready;
const noop = () => undefined;

describe('boxes side by side', () => {
  it('a card fills its column only when asked, with the same border either way', () => {
    const [plain] = draw(<Card>x</Card>);
    const [filled] = draw(<Card fill>x</Card>);
    expect(style(plain!).height).toBeUndefined();
    expect(style(filled!).height).toBe('100%');
    expect({ ...style(filled!), height: undefined }).toEqual({ ...style(plain!), height: undefined });
  });

  it('figure tiles: Remediation, Potential drivers, an investigation’s Summary and Analysis', () => {
    expectOneHeight(
      draw(
        <Tiles>
          <StatTile label="Open in Jira" value="2" hint="Issues not yet in a Done status." />
          <StatTile label="Done" value="1" hint="In a Done status in Jira." />
          <StatTile label="Waiting for a decision" value="2" hint="Proposed, or approved with no issue yet." />
        </Tiles>,
      ),
      1,
    );
  });

  it("the Portfolio overview's tiles: each label takes two lines' room, and each line is kept when it is empty", () => {
    const tiles = figureTiles(portfolio);
    expect(tiles).toHaveLength(5);
    expectOneHeight(draw(<FigureTiles tiles={tiles} onOpen={noop} />), 1);
    for (const tile of [...tiles, { ...tiles[0]!, before: null, change: null }]) {
      const [column] = draw(<FigureTileView tile={tile} onOpen={noop} />);
      const card = column!.children[0]!;
      expect(isCard(card) && style(card).height).toBe('100%');
      const lines = card.children[0]!.children;
      expect(lines.map((l) => l.type)).toEqual(['Box', 'Heading', 'Text', 'Text', 'Pressable']);
      expect(style(lines[0]!).minHeight).toBe('32px');
      expect(lines[0]!.text).toBe(tile.label);
      expect(lines[2]!.text).toBe(tile.before ?? ' ');
      expect(lines[3]!.text).toBe(tile.change ?? ' ');
    }
  });

  it("the Portfolio overview's Trend and Exposure by risk band", () => {
    expectOneHeight(draw(<Trend view={portfolio} height={400} onOpen={noop} />), 1);
    expectOneHeight(draw(<Exposure view={portfolio} height={400} onOpen={noop} />), 1);
  });

  it('the cohort curves: the chart and its table, on Cohort curves and in an investigation’s Analysis', () => {
    const point = (monthsOnBook: number, cdr: number) => ({ monthsOnBook, cdr, loans: 1000 });
    const view: Extract<CurvesView, { state: 'READY' }> = {
      state: 'READY',
      asOfPeriod: '202510',
      years: ['2023', '2024'],
      quarters: [],
      curves: [
        { group: '2023', points: [point(3, 0.0025), point(12, 0.0621)] },
        { group: '2024', points: [point(3, 0.0041), point(12, 0.0788)] },
      ],
      monthsOnBook: [3, 12],
      headlineMonthsOnBook: 12,
      defaults: { target: '2024', baseline: '2023', monthsOnBook: 12 },
    };
    expectOneHeight(draw(<CurvesSection view={view} target="2024" baseline="2023" monthsOnBook={12} height={400} />), 1);
    expectOneHeight(draw(<CurvesSection view={view} target="2024" baseline="2023" monthsOnBook={12} height={400} level="OBSERVED" />), 1);
    expect(cardRows(draw(<CurvesSection view={view} target="2024" baseline="2024" monthsOnBook={12} height={400} />))).toHaveLength(0);
  });

  it('the three steps shown before the book is loaded', () => {
    expectOneHeight(draw(<NotLoadedOverview status={<BoxedText>Loading</BoxedText>} action={null} showSteps />), 1);
  });
});

describe('text kept in line', () => {
  it('a boxed text is the first in a Box of its own, with what it was given', () => {
    const [box] = draw(
      <BoxedText size="small" color="color.text.subtle">
        Dec 2, 2026, 9:22 AM
      </BoxedText>,
    );
    expect(box!.type).toBe('Box');
    expect(box!.children).toHaveLength(1);
    expect(box!.children[0]!.type).toBe('Text');
    expect(box!.children[0]!.props).toMatchObject({ size: 'small', color: 'color.text.subtle' });
    expect(box!.text).toBe('Dec 2, 2026, 9:22 AM');
  });

  it("the issue panel: each figure beside its label, and a long name free to wrap", () => {
    const finding: FindingView = {
      findingId: 'ca9d4ea6-2236-8e43-aea8-25fa2ee87cd1',
      target: '2024',
      baseline: '2023',
      targetCohorts: ['2024Q1', '2024Q2', '2024Q3', '2024Q4'],
      baselineCohorts: ['2023Q1', '2023Q2', '2023Q3', '2023Q4'],
      asOfPeriod: '202510',
      segment: [
        { dimension: 'channel', segment: 'WEBI' },
        { dimension: 'riskBand', segment: 'C' },
      ],
      metric: 'CDR',
      monthsOnBook: 12,
      baselineValue: 0.181701,
      currentValue: 0.27751,
      delta: 0.095809,
      createdAt: '2026-11-30 07:50:12',
      status: 'CONFIRMED',
      ownerAccountId: null,
      openedBy: 'acc-opener',
      statusChangedBy: 'acc-opener',
      statusChangedAt: '2026-12-02 10:47:00',
    };
    const followUp = { proposedBy: 'acc-proposer', proposedAt: '2026-12-02 01:22:00', approvedBy: 'acc-approver', approvedAt: '2026-12-02 01:23:00' };
    const nodes = all(draw(<Linked view={{ outcome: 'LINKED', finding, followUp }} />));
    const figures = nodes.filter((n) => n.type === 'Inline' && n.props.spread === 'space-between');
    expect(figures.map((row) => row.children.map((c) => c.type))).toEqual([
      ['Text', 'Box'],
      ['Text', 'Box'],
      ['Text', 'Box'],
    ]);
    expect(figures.map((row) => row.children[1]!.text)).toEqual(['18.17%', '27.75%', '+9.58 points']);
    const people = nodes.filter((n) => n.type === 'Inline' && n.children.some((c) => c.type === 'User'));
    expect(people).toHaveLength(2);
    for (const row of people) expect(row.props.shouldWrap).toBe(true);
  });

  it("the breadcrumb's slash", () => {
    const [crumbs] = draw(<Crumbs parent={{ title: 'Investigations', open: noop }} />);
    expect(crumbs!.children.map((c) => c.type)).toEqual(['Text', 'Box', 'Pressable']);
    expect(crumbs!.children[1]!.text).toBe('/');
  });
});
