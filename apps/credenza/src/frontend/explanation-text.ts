// What the finding page's Explanation section says (Phase 4, task 3), apart from UI Kit so it can be unit
// tested: the check's headline, the explanation in lines with each number marked, and where each number
// came from.

import type { ExplanationSegment, ExplanationView, NumberOriginView } from '../shared/explanation';
import { whenText } from './book-text';

type Ready = Extract<ExplanationView, { outcome: 'READY' }>;

const n = (x: number) => x.toLocaleString('en-US');

export const EMPTY = 'No explanation saved yet. Ask the Credenza agent in Rovo to explain this finding, then ask it to save the explanation.';
export const ASK_LABEL = 'Ask Credenza';
export const ROVO_OFF = "Rovo isn't on for this site, so the Credenza agent can't open here. Ask a site admin to turn Rovo on.";
export const ROVO_FAILED = 'Rovo chat did not open. Open Rovo from the top bar and pick the Credenza agent.';
export const MORE_NOTE = 'Checked against the newest 100 answers about this finding.';
export const MARK = '(not checked)';

/** The box above the explanation: every number checked, or how many are not. */
export function checkHeadline(view: Pick<Ready, 'origins' | 'unchecked'>): { appearance: 'success' | 'warning' | 'information'; title: string; line: string } {
  const bad = view.unchecked.length;
  if (bad > 0) {
    return {
      appearance: 'warning',
      title: `${bad === 1 ? '1 number' : `${n(bad)} numbers`} not checked`,
      line: `No Credenza action returned ${bad === 1 ? 'it' : 'them'} for this finding, so ${bad === 1 ? "it's" : "they're"} marked below.${view.origins.length > 0 ? ` ${n(view.origins.length)} other ${view.origins.length === 1 ? 'number' : 'numbers'} checked.` : ''}`,
    };
  }
  if (view.origins.length === 0) return { appearance: 'information', title: 'No numbers to check', line: 'This explanation states no figures.' };
  return {
    appearance: 'success',
    title: `Every number checked (${n(view.origins.length)})`,
    line: 'Each number in it is one a Credenza action returned for this finding.',
  };
}

/** Who saved it and when, after the account's name. */
export const savedLine = (savedAt: string, timeZone?: string) => `asked the Credenza agent in Rovo to save it on ${whenText(savedAt, timeZone)}. The agent wrote it; Credenza checked its numbers.`;

/** A unit written onto a number, which goes with the number's mark: `40%`, not `40 (not checked)%`. */
const UNIT = /^(?:%|pp\b|x\b|bps?\b)/i;

/** The explanation in lines, as written, each a list of plain text and numbers; a unit stays with its number. */
export function explanationLines(segments: readonly ExplanationSegment[]): ExplanationSegment[][] {
  const lines: ExplanationSegment[][] = [[]];
  for (const s of segments) {
    if (s.checked !== undefined) {
      lines.at(-1)!.push({ ...s });
      continue;
    }
    let text = s.text;
    const last = lines.at(-1)!.at(-1);
    const unit = last?.checked !== undefined ? UNIT.exec(text) : null;
    if (last && unit) {
      last.text += unit[0];
      text = text.slice(unit[0].length);
    }
    text.split('\n').forEach((part, i) => {
      if (i > 0) lines.push([]);
      if (part !== '') lines.at(-1)!.push({ text: part });
    });
  }
  return lines.filter((l) => l.length > 0);
}

/** What the button that opens the sources says. */
export const originsLabel = (count: number) => `Where each number came from (${n(count)})`;

/** One row of that table: the number, the figure it matched, what that is about, and the action that returned it. */
export function originRow(o: NumberOriginView, timeZone?: string): { number: string; figure: string; about: string; returnedBy: string } {
  return {
    number: o.number,
    figure: o.figure ? `${o.figure.name}: ${o.figure.value}` : o.part === 'SUMMARY' ? "In the answer's summary" : "In the answer's details",
    about: o.figure ? `${o.figure.about} (${o.figure.source})` : '',
    returnedBy: `${o.actionKey}, ${whenText(o.at, timeZone)}`,
  };
}
