// The global page's resolver (Apps > Credenza). Its one write is saving a finding, to Credenza's own
// risk_finding table, with figures the server computes; nothing outside the app is changed.

import { makeResolver } from '@forge/resolver';
import { getCurves, getViewer } from '../investigation/curves';
import { drillDown } from '../investigation/drilldown';
import { getFinding, listFindings, saveFinding } from '../investigation/findings';
import { getBook } from '../seed/service';
import { getSetupStatus } from '../setup/service';
import type { GlobalPageResolvers } from '../shared/resolvers';

export const handler = makeResolver<GlobalPageResolvers>({
  // Anyone who can open the page sees where setup stands, but not the error text: that is for the
  // admin page, whose viewers can act on it.
  getStatus: async () => {
    const { state, tablesReady, tablesTotal } = await getSetupStatus();
    return { state, tablesReady, tablesTotal };
  },
  getBook: () => getBook({ withTableRows: false }),
  getCurves,
  getViewer,
  // The payload is checked on the server, field by field, whatever the page sends.
  drillDown: ({ payload }) => drillDown(payload),
  // Only the picks are taken from the page; the figures saved are the server's own drill-down.
  saveFinding: ({ payload }) => saveFinding(payload),
  listFindings,
  getFinding: ({ payload }) => getFinding(payload),
});
