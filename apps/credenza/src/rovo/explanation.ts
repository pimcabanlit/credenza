// The Credenza agent's save-explanation action (docs/build-plan.md, Phase 4 task 3; docs/architecture.md,
// "The checked explanation"). It stores the agent's explanation of a finding, in its own words, as a new
// `agent_step` row (nothing is overwritten; the finding page shows the newest), and answers with the
// verdict: every number in it checked against what Credenza's actions returned, or the ones that
// weren't. The finding page runs the same check each time it shows the explanation, and marks those.
//
// The manifest gives it the CREATE verb, so Rovo asks the person before it saves. The account comes from
// the function's context. Nothing is written to Jira or Confluence, and no number in the text is ever
// stored as a figure: the text is kept as the agent's.

import { insertStepStatement, SAVE_EXPLANATION, sqlDateTime } from '@credenza/core';
import { segmentWords } from '../frontend/findings-text';
import { checkSaved } from '../investigation/explanation';
import { readFindingView, refusal, type AgentDeps } from './actions';
import { explanationOf, findingIdOf, type Inputs } from './inputs';
import { findingUrl, FINDINGS_WHERE } from './links';
import { count, type Outcome } from './respond';

const NO_FINDING = 'There is no finding with that id on this site. explain-cdr-change saves one and returns its id.';

/** The verdict in one or two sentences, for the agent to pass on. */
export function verdictWords(checked: number, unchecked: readonly string[]): string {
  if (unchecked.length === 0) {
    return checked === 0
      ? 'It states no numbers, so there was nothing to check.'
      : `Every number in it is one a Credenza action returned for this finding (${count(checked)} checked).`;
  }
  const list = unchecked.length === 1 ? unchecked[0] : `${unchecked.slice(0, -1).join(', ')} and ${unchecked.at(-1)}`;
  return (
    `${unchecked.length === 1 ? '1 number in it is' : `${count(unchecked.length)} numbers in it are`} not among those Credenza's actions returned for this finding: ${list}. ` +
    "The finding page marks them as not checked. If the person asks, correct them with the figures the actions returned and save again."
  );
}

/** Saves the explanation on the finding, as asked by the person in the context, and says what the check found. */
export async function saveExplanation(deps: AgentDeps, inputs: Inputs, accountId: string): Promise<Outcome> {
  const findingId = findingIdOf(inputs.findingId);
  if (typeof findingId !== 'string') return refusal(findingId.reason);
  const text = explanationOf(inputs.explanation);
  if (typeof text !== 'string') return refusal(text.reason);
  const finding = await readFindingView(deps.runner, findingId);
  if (!finding) return refusal(NO_FINDING);

  const savedAt = sqlDateTime(deps.clock());
  const { result } = await checkSaved(deps.runner, { findingId, accountId, savedAt }, text);
  const checked = new Set(result.checked.map((n) => n.raw)).size;
  const outcome = result.unchecked.length === 0 ? 'SAVED' : 'SAVED_MARKED';
  await deps.runner.write(
    insertStepStatement({ stepId: deps.newId(), accountId, actionKey: SAVE_EXPLANATION, findingId, outcome, figures: [], numbers: [], explanation: text, createdAt: savedAt }),
  );

  const url = findingUrl(await deps.linkBase(), findingId, 'explanation');
  const summary =
    `Saved the explanation on the finding for ${segmentWords(finding.segment)}. ${verdictWords(checked, result.unchecked)} ` +
    `It shows on the finding's Explanation section${url ? '' : `; find the finding in ${FINDINGS_WHERE}`}.`;
  return {
    outcome,
    findingId,
    response: {
      summary,
      figures: [],
      items: [{ findingId, savedAt: `${savedAt} UTC`, numbersChecked: checked, numbersNotChecked: result.unchecked }],
      links: url ? [{ title: 'The finding in Credenza, where its Explanation section shows it', url }] : [],
      quoted: [],
      next: [],
    },
  };
}
