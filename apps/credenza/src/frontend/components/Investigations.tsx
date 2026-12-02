// The Investigations section (Phase 5, task 2; docs/architecture.md, "The global page"): the investigations
// saved from Potential drivers, newest first, each with its status and owner, and one investigation as a
// workspace (`investigations/<id>/<part>`): a side menu of sections in the order a risk manager works,
// with the menu, the title, the status and "Ask Rovo" fixed while the open section scrolls. An
// investigation shows its figures as saved, never recomputed. Every card says how far its content can be
// relied on (the four evidence levels) and links to its source.

import React, { useState } from 'react';
import { Box, Button, DynamicTable, Heading, Inline, Lozenge, ModalTransition, SectionMessage, Spinner, Stack, Text, Tooltip, User, useProductContext, xcss } from '@forge/react';
import { comparisonWords, segmentWords } from '../findings-text';
import { useNavigation } from '../router';
import type { Part } from '../routing';
import { useActivity, useAnalysis, useExplain, useExplanation, useFinding, useFindings, useChanges, useDecisions, useFollowUps, useOpenings, useRelatedWork } from '../useInvestigation';
import { useSectionHeight } from '../useSectionHeight';
import { investigationRows, MENU, menuCounts, reviewedLines, STATUS, type Decision } from '../workspace-text';
import { ActivitySection } from './Activity';
import { AnalysisSection } from './Analysis';
import { DecideDialog } from './Decide';
import { DecisionsTab, PoliciesTab, TicketsTab } from './Explain';
import { ExplanationTab, openCredenza } from './Explanation';
import { FollowUpsTab } from './FollowUps';
import { Card, Crumbs, Hinted, LinkText, SectionTitle } from './page';
import { RelatedWorkTab } from './RelatedWork';
import { SectionNav, type NavGroup, type NavIcon } from './SectionNav';
import { SummarySection } from './Summary';
import { End, tableHead } from './table-head';
import type { FindingBookCheck, FindingView } from '../../shared/investigation';

/** The section's title (measured like the pinned header in Investigation.tsx) and a margin under the list. */
const TITLE = 70;
const scrolls = (height: number) => xcss({ maxHeight: `${height}px`, overflowY: 'auto', overflowX: 'auto' });

/** The list, or the investigation the address names. */
export function InvestigationsSection({ findingId, part }: { findingId: string | null; part: Part | null }) {
  return findingId ? <InvestigationPage findingId={findingId} part={part ?? 'summary'} /> : <InvestigationsList />;
}

/** Each column's name and share of the width, so no short value wraps onto a second line. */
const COLUMNS = [
  { name: 'Investigation', width: 26 },
  { name: 'Status', width: 9 },
  { name: 'Owner', width: 14 },
  { name: 'Cohorts', width: 18 },
  { name: 'CDR in the segment', width: 13, hint: 'The cohort compared with, then the cohort, at that month on book, as saved.' },
  { name: 'Change', width: 7, hint: 'In percentage points.' },
  { name: 'Opened', width: 13 },
];
const FIGURES = new Set([4, 5]);

function InvestigationsList() {
  const { navigate } = useNavigation();
  const { value, error } = useFindings();
  const height = useSectionHeight(TITLE);

  let body: React.ReactNode;
  if (error) body = <Text>{error}</Text>;
  else if (!value) body = <Spinner label="Reading the investigations" />;
  else if (value.state === 'NO_SETUP') body = <Text>Investigations can be opened once Credenza is set up.</Text>;
  else if (value.findings.length === 0) {
    body = (
      <Card>
        <Stack space="space.100">
          <Heading as="h2" size="small">
            No investigations yet
          </Heading>
          <Text color="color.text.subtle">On Potential drivers, find the potential drivers of a rise, then start an investigation from where the drill-down ends.</Text>
        </Stack>
      </Card>
    );
  } else {
    const rows = investigationRows(value.findings);
    // Only the list scrolls in its box: a spinner there would show the box's scroll bar.
    body = (
      <Box xcss={scrolls(height)}>
        <Stack space="space.100">
          <Card>
            <DynamicTable
              label="Investigations, newest first"
              head={tableHead(
                COLUMNS.map((c, i) => {
                  const label = c.hint ? <Hinted hint={c.hint}>{c.name}</Hinted> : c.name;
                  return { key: `c${i}`, width: c.width, content: FIGURES.has(i) ? <End>{label}</End> : label };
                }),
              )}
              rows={rows.map((r) => ({
                key: r.findingId,
                cells: [
                  { key: 'c0', content: <LinkText onClick={() => navigate({ section: 'investigations', findingId: r.findingId })}>{r.name}</LinkText> },
                  { key: 'c1', content: <Lozenge appearance={STATUS[r.status].appearance}>{STATUS[r.status].text}</Lozenge> },
                  { key: 'c2', content: r.ownerAccountId ? <User accountId={r.ownerAccountId} /> : <Text color="color.text.subtle">No owner</Text> },
                  { key: 'c3', content: r.cohorts },
                  { key: 'c4', content: <End>{r.values}</End> },
                  { key: 'c5', content: <End>{r.change}</End> },
                  { key: 'c6', content: r.opened },
                ],
              }))}
            />
          </Card>
          {value.more ? <Text color="color.text.subtle">{`The ${rows.length} newest investigations are listed.`}</Text> : null}
        </Stack>
      </Box>
    );
  }
  return (
    <Stack space="space.300">
      <SectionTitle title="Investigations" />
      {body}
    </Stack>
  );
}

const titleBox = xcss({ flexGrow: 1, minWidth: '0' });
const titleText = xcss({ minWidth: '0' });
// xcss has no flex-shrink, so what must not be squeezed gets the width of its longest words.
const statusWidth = xcss({ minWidth: '84px' });
const buttonWidth = xcss({ minWidth: '92px' });

function InvestigationPage({ findingId, part }: { findingId: string; part: Part }) {
  const { navigate } = useNavigation();
  const { value, error } = useFinding(findingId);
  const parent = { title: 'Investigations', open: () => navigate('investigations') };

  if (error || !value || value.outcome !== 'FOUND') {
    let body: React.ReactNode;
    if (error) body = <Text>{error}</Text>;
    else if (!value) body = <Spinner label="Reading the investigation" />;
    else if (value.outcome === 'NO_SETUP') body = <Text>Investigations can be read once Credenza is set up.</Text>;
    else body = <Text>There is no investigation at this address. It may have been saved on another site.</Text>;
    return (
      <Stack space="space.300">
        <SectionTitle title="Investigation" parent={parent} />
        {body}
      </Stack>
    );
  }

  // Keyed by the investigation, so another one starts on its own sections, folds and reads.
  return <Workspace key={value.finding.findingId} finding={value.finding} book={value.book} part={part} parent={parent} />;
}

interface WorkspaceProps {
  finding: FindingView;
  book: FindingBookCheck;
  part: Part;
  parent: { title: string; open: () => void };
}

/** One investigation: the breadcrumbs (which the menu's height allows for, pinned-height.ts), then the menu with the title, status and "Ask Rovo" beside it, above the open section. */
function Workspace({ finding, book, part, parent }: WorkspaceProps) {
  const { navigate } = useNavigation();
  // A decision made here answers with the investigation as it is now: that is shown over what was read.
  const deciding = useDecisions(finding.findingId);
  const [decision, setDecision] = useState<Decision>();
  const now = deciding.state;
  const f: FindingView = now ? { ...finding, status: now.status, ownerAccountId: now.ownerAccountId, statusChangedBy: now.statusChangedBy, statusChangedAt: now.statusChangedAt } : finding;
  const viewerAccountId = useProductContext()?.accountId;
  const go = (to: Part) => navigate({ section: 'investigations', findingId: f.findingId, part: to });

  // Read once the investigation is shown, so its figures don't wait for the searches.
  const explain = useExplain(f.findingId);
  // After Explain settles, so the drafts can name the exception tickets it found and stored.
  const explained = explain.value !== undefined || explain.error !== undefined;
  const followUps = useFollowUps(f.findingId, explained);
  // Read each time the Explanation opens, so a save in Rovo shows without reloading the page, and when a
  // decision's dialog opens, which lists it among the evidence.
  const explanation = useExplanation(f.findingId, useOpenings(part === 'explanation' || decision !== undefined));
  // Teamwork Graph is asked each time Related work opens, once Explain has stored the pages and tickets.
  const related = useRelatedWork(f.findingId, useOpenings(part === 'related'), explained);
  const analysis = useAnalysis(f.findingId, useOpenings(part === 'analysis') > 0);
  // Read with the investigation, for the menu's count, and again each time Activity opens.
  // A follow-up proposed or decided adds to it, and so does a decision made here, so the menu's count follows those too.
  const followUpChanges = useChanges(followUps.view?.outcome === 'READY' ? followUps.view.actions.map((a) => `${a.actionId} ${a.status}`).join() : undefined);
  const activity = useActivity(f.findingId, `${useOpenings(part === 'activity')} ${followUpChanges} ${deciding.made}`);

  const [rovoProblem, setRovoProblem] = useState<string | null>(null);
  const askRovo = () => {
    setRovoProblem(null);
    void openCredenza().then(setRovoProblem);
  };

  const content: Record<Part, React.ReactNode> = {
    summary: (
      <SummarySection
        finding={f}
        book={book}
        followUps={followUps.view}
        onOpen={go}
        deciding={{ ...deciding, dialogOpen: decision !== undefined }}
        next={now?.next}
        viewerAccountId={viewerAccountId}
        onDecide={(d) => {
          deciding.clearRefusal();
          setDecision(d);
        }}
      />
    ),
    analysis: <AnalysisSection finding={f} analysis={analysis} />,
    policies: <PoliciesTab finding={f} explain={explain} onAnalysis={() => go('analysis')} />,
    tickets: <TicketsTab finding={f} explain={explain} />,
    decisions: <DecisionsTab explain={explain} onPolicies={() => go('policies')} />,
    related: <RelatedWorkTab related={related} />,
    explanation: <ExplanationTab explanation={explanation} />,
    'follow-ups': <FollowUpsTab followUps={followUps} waiting={!explained} />,
    activity: <ActivitySection activity={activity} followUps={followUps.view} onFollowUps={() => go('follow-ups')} />,
  };
  const counts = menuCounts({ explain: explain.value, related: related.value, followUps: followUps.view, activity: activity.value });
  const groups: Array<NavGroup<Part>> = MENU.map((g) => ({
    heading: g.heading,
    sections: g.parts.map((p) => ({ key: p.part, label: p.label, icon: p.icon as NavIcon, count: counts[p.part], content: content[p.part] })),
  }));

  // One line, so the header keeps the height the section under it is sized for: a long name is cut short,
  // with the whole of it on hover, and the status and the button keep their width.
  const title = segmentWords(f.segment);
  const header = (
    <Inline space="space.200" spread="space-between" alignBlock="center">
      <Box xcss={titleBox}>
        <Inline space="space.150" alignBlock="center">
          <Box xcss={titleText}>
            <Tooltip content={title}>
              <Text as="strong" size="large" weight="bold" maxLines={1}>
                {title}
              </Text>
            </Tooltip>
          </Box>
          <Box xcss={statusWidth}>
            <Lozenge appearance={STATUS[f.status].appearance}>{STATUS[f.status].text}</Lozenge>
          </Box>
        </Inline>
      </Box>
      <Box xcss={buttonWidth}>
        <Button onClick={askRovo}>Ask Rovo</Button>
      </Box>
    </Inline>
  );
  // Shown at the top of the open section, inside what scrolls, so the header keeps its height.
  const notice = rovoProblem ? (
    <SectionMessage appearance="warning">
      <Text>{rovoProblem}</Text>
    </SectionMessage>
  ) : null;

  return (
    <Stack space="space.200">
      <Crumbs parent={parent} />
      <SectionNav groups={groups} selected={part} onSelect={go} header={header} notice={notice} />
      <ModalTransition>
        {decision ? (
          <DecideDialog
            key={decision.to}
            decision={decision}
            lead={decision.lead(title, comparisonWords(f))}
            reviewed={reviewedLines(f, { explain: explain.value, followUps: followUps.view, explanation: explanation.value })}
            busy={deciding.busy === 'status'}
            refusal={deciding.refusal}
            onClose={() => {
              deciding.clearRefusal();
              setDecision(undefined);
            }}
            onDecide={(reason) => {
              void deciding.changeStatus(decision.to, reason).then((made) => {
                if (made) setDecision(undefined);
              });
            }}
          />
        ) : null}
      </ModalTransition>
    </Stack>
  );
}
