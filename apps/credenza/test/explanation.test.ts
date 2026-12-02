// The Explanation tab's words (src/frontend/explanation-text.ts), pure. The tab's reads and the
// save-explanation action are tested on the fake book in rovo.test.ts.
import { describe, expect, it } from 'vitest';
import { checkHeadline, explanationLines, originRow, originsLabel, savedLine } from '../src/frontend/explanation-text';
import type { NumberOriginView } from '../src/shared/explanation';

const origin = (number: string): NumberOriginView => ({ number, figure: null, part: 'SUMMARY', actionKey: 'explain-cdr-change', at: '2026-12-02 03:10:00' });

describe('the Explanation tab', () => {
  it('says every number checked, how many are not, or that there are none', () => {
    expect(checkHeadline({ origins: [origin('1'), origin('2')], unchecked: [] })).toEqual({
      appearance: 'success',
      title: 'Every number checked (2)',
      line: 'Each number in it is one a Credenza action returned for this finding.',
    });
    expect(checkHeadline({ origins: [origin('1')], unchecked: ['40'] })).toEqual({
      appearance: 'warning',
      title: '1 number not checked',
      line: "No Credenza action returned it for this finding, so it's marked below. 1 other number checked.",
    });
    expect(checkHeadline({ origins: [], unchecked: ['40', '1,200'] })).toEqual({
      appearance: 'warning',
      title: '2 numbers not checked',
      line: "No Credenza action returned them for this finding, so they're marked below.",
    });
    expect(checkHeadline({ origins: [], unchecked: [] }).title).toBe('No numbers to check');
  });

  it('splits the text into lines, keeping a unit with its marked number', () => {
    const lines = explanationLines([
      { text: 'Up ' },
      { text: '9.6', checked: true },
      { text: ' points.\n\n- About ' },
      { text: '40', checked: false },
      { text: '% of it.\n- ' },
      { text: '2.4', checked: false },
      { text: 'x the rate.' },
    ]);
    expect(lines).toEqual([
      [{ text: 'Up ' }, { text: '9.6', checked: true }, { text: ' points.' }],
      [{ text: '- About ' }, { text: '40%', checked: false }, { text: ' of it.' }],
      [{ text: '- ' }, { text: '2.4x', checked: false }, { text: ' the rate.' }],
    ]);
  });

  it('says where each number came from, and when, in the viewer’s time zone', () => {
    const figure = { name: 'CDR at 12 months', value: '27.75%', about: 'Channel: Web, 2024', source: 'drill-down step 1' };
    expect(originRow({ ...origin('27.8'), figure, part: 'FIGURE' }, 'Asia/Manila')).toEqual({
      number: '27.8',
      figure: 'CDR at 12 months: 27.75%',
      about: 'Channel: Web, 2024 (drill-down step 1)',
      returnedBy: 'explain-cdr-change, Dec 2, 2026, 11:10 AM',
    });
    expect(originRow({ ...origin('11'), part: 'DETAILS' }, 'UTC').figure).toBe("In the answer's details");
    expect(originRow(origin('11'), 'UTC')).toMatchObject({ figure: "In the answer's summary", about: '' });
    expect(originsLabel(1_204)).toBe('Where each number came from (1,204)');
    expect(savedLine('2026-12-02 03:14:00', 'Asia/Manila')).toBe('asked the Credenza agent in Rovo to save it on Dec 2, 2026, 11:14 AM. The agent wrote it; Credenza checked its numbers.');
  });
});
