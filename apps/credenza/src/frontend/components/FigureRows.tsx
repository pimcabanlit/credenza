// "Show the rows" (Phase 7, task 9; docs/design-preferences.md: every figure can be opened to show the rows
// behind it): a dialog with what adds up to a figure of the Portfolio overview, each cohort quarter's or band's
// part, a total row that is the figure, and the sum that makes it. A month and a grid cell are read from the
// stored tables when the dialog opens; observed PD12, a year's CDR and a signal's rows (task 10: both years'
// quarters, or the months a rate followed) came with the overview.

import React from 'react';
import { Button, DynamicTable, Heading, Modal, ModalBody, ModalFooter, ModalHeader, ModalTitle, Spinner, Stack, Text } from '@forge/react';
import { bandLabel, cdrRowsTable, monthRowsTable, monthText, pdRowsTable, productLabel, type ShownTable } from '../portfolio-text';
import { signalRows, signalTitle } from '../signals-text';
import { usePortfolioRows } from '../useInvestigation';
import type { PortfolioView, RowsRequest, SignalView } from '../../shared/portfolio';
import { End, tableHead } from './table-head';

type Ready = Extract<PortfolioView, { state: 'READY' }>;

/** Which figure's rows are open. */
export type RowsOpen =
  | { kind: 'month'; figure: 'principal' | 'npl' | 'dpd30' | 'month' | 'band'; period: string; band: string | null }
  | { kind: 'pd12' }
  | { kind: 'year' }
  | { kind: 'cell'; group: string; product: string; band: string }
  | { kind: 'signal'; signal: SignalView };

const requestFor = (open: RowsOpen): RowsRequest | null => {
  if (open.kind === 'month') return open.band ? { kind: 'month', period: open.period, riskBand: open.band } : { kind: 'month', period: open.period };
  if (open.kind === 'cell') return { kind: 'cell', group: open.group, product: open.product, riskBand: open.band };
  return null;
};

export function FigureRows({ view, open, onClose }: { view: Ready; open: RowsOpen; onClose: () => void }) {
  const read = usePortfolioRows(requestFor(open));
  let table: ShownTable | null = null;
  let tables: ShownTable[] | null = null;
  let message: string | null = null;
  let title: string;
  if (open.kind === 'signal') {
    tables = signalRows(open.signal);
    title = signalTitle(open.signal);
  } else if (open.kind === 'pd12') {
    table = view.pd12 ? pdRowsTable(view.pd12) : null;
    title = table?.title ?? 'Observed PD12';
  } else if (open.kind === 'year') {
    const y = view.latestCdr;
    title = y ? `${y.group} CDR at ${y.monthsOnBook} months` : 'CDR';
    table = y ? cdrRowsTable(title, y.monthsOnBook, y.quarters, y) : null;
  } else {
    const v = read.value;
    const mob = v?.state === 'READY' && v.kind === 'cell' ? v.monthsOnBook : (view.grid?.monthsOnBook ?? view.latestCdr?.monthsOnBook);
    title =
      open.kind === 'cell'
        ? `${productLabel(open.product)}, ${bandLabel(open.band)}, ${open.group}${mob ? ` at ${mob} months` : ''}`
        : `${open.band ? `${bandLabel(open.band)}, ` : ''}${monthText(open.period)}`;
    if (read.error) message = read.error;
    else if (v?.state === 'NO_BOOK') message = 'The book is being loaded again. Open the rows once it has finished.';
    else if (v?.state === 'INVALID') message = v.reason;
    else if (v?.state === 'READY' && v.kind === 'month') table = monthRowsTable(open.kind === 'month' ? open.figure : 'month', v.period, v.rows, v.riskBand, v.total);
    else if (v?.state === 'READY' && v.kind === 'cell') table = cdrRowsTable(title, v.monthsOnBook, v.rows, v.total);
    if (table) title = table.title;
  }
  return (
    <Modal onClose={onClose} width="x-large">
      <ModalHeader>
        <ModalTitle>{title}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        {message ? (
          <Text>{message}</Text>
        ) : tables ? (
          <Stack space="space.300">
            {tables.map((t) => (
              <RowsBody key={t.title} table={t} titled={tables.length > 1} />
            ))}
          </Stack>
        ) : !table ? (
          <Spinner label="Reading the rows" />
        ) : (
          <RowsBody table={table} />
        )}
      </ModalBody>
      <ModalFooter>
        <Button appearance="subtle" onClick={onClose}>
          Close
        </Button>
      </ModalFooter>
    </Modal>
  );
}

function RowsBody({ table, titled = false }: { table: ShownTable; titled?: boolean }) {
  const bold = (s: string) => <Text weight="bold">{s}</Text>;
  const total = table.total;
  return (
    <Stack space="space.150">
      {titled ? <Heading as="h4" size="xsmall">{table.title}</Heading> : null}
      <Text>{table.sum}</Text>
      <DynamicTable
        label={table.title}
        head={tableHead(table.columns.map((c, i) => ({ key: String(i), content: i === 0 ? c : <End>{c}</End> })))}
        rows={[
          ...table.rows.map((r) => ({ key: r[0]!, cells: r.map((v, i) => ({ key: String(i), content: i === 0 ? v : <End>{v}</End> })) })),
          ...(total ? [{ key: 'total', cells: total.map((v, i) => ({ key: String(i), content: i === 0 ? bold(v) : <End>{bold(v)}</End> })) }] : []),
        ]}
      />
      <Text size="small" color="color.text.subtle">
        {total ? 'Read from the stored tables of the book loaded now. The total row is the figure on the page.' : 'Read from the stored tables of the book loaded now, each month summed over its cohorts.'}
      </Text>
    </Stack>
  );
}
