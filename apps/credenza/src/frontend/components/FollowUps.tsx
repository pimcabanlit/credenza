// A finding's Follow-ups tab (docs/architecture.md, "Act"). The drafts Credenza wrote from the finding,
// each to edit or leave out, then "Propose"; the follow-ups proposed, each with who proposed and decided
// it and when; and, for someone who can create issues in the follow-up project, Approve (in a dialog
// with the text as it will be created) and Reject. Titles and descriptions are a person's text and are
// shown as text only. Every check is made again on the server.

import React, { useState } from 'react';
import {
  Box,
  Button,
  DatePicker,
  Heading,
  Inline,
  Label,
  Link,
  Lozenge,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTransition,
  SectionMessage,
  Spinner,
  Stack,
  Text,
  TextArea,
  Textfield,
  User,
  UserPicker,
  xcss,
} from '@forge/react';
import { router } from '@forge/bridge';
import { ADMIN_PAGE_KEY } from '../../shared/investigation';
import type { FollowUpDraftView, FollowUpsView, FollowUpView } from '../../shared/follow-ups';
import {
  actionLines,
  approveLead,
  approveNote,
  assignmentLine,
  draftsIntro,
  editProblem,
  emptyLine,
  fieldsNote,
  MAX_DESCRIPTION,
  MAX_TITLE,
  paragraphs,
  projectLine,
  proposeLabel,
  STATUS,
} from '../follow-ups-text';
import type { useFollowUps } from '../useInvestigation';
import { BoxedText, Card } from './page';

type Ready = Extract<FollowUpsView, { outcome: 'READY' }>;
type FollowUps = ReturnType<typeof useFollowUps>;

const openAdminPage = () => {
  router.navigate({ target: 'module', moduleKey: ADMIN_PAGE_KEY }).catch((error: unknown) => console.error('Could not open Credenza admin', error));
};

const valueOf = (event: unknown) => String((event as { target?: { value?: unknown } }).target?.value ?? '');

/** `waiting` is true until Explain has settled: the drafts name the exception tickets it finds. */
export function FollowUpsTab({ followUps, waiting }: { followUps: FollowUps; waiting: boolean }) {
  if (followUps.error) return <Card>
      <Text>{followUps.error}</Text>
    </Card>;
  const view = followUps.view;
  if (waiting || !view) return <Card>
      <Spinner label="Reading the follow-ups" />
    </Card>;
  if (view.outcome === 'NO_SETUP') return <Card>
      <Text>Follow-ups can be read once Credenza is set up.</Text>
    </Card>;
  if (view.outcome === 'NOT_FOUND') return <Card>
      <Text>There is no finding at this address.</Text>
    </Card>;
  return <ReadyTab view={view} followUps={followUps} />;
}

function ReadyTab({ view, followUps }: { view: Ready; followUps: FollowUps }) {
  const [approving, setApproving] = useState<FollowUpView>();
  const note = approveNote(view.approve);
  const canDecide = view.approve.state === 'READY';
  const empty = emptyLine(view);
  return (
    <Stack space="space.200">
      <Text color="color.text.subtle">{projectLine(view)}</Text>
      {note ? (
        <SectionMessage appearance={note.appearance}>
          <Stack space="space.100" alignInline="start">
            <Text>{note.text}</Text>
            {note.toAdmin ? <Button onClick={openAdminPage}>Open Credenza admin</Button> : null}
          </Stack>
        </SectionMessage>
      ) : null}
      {followUps.refusal ? (
        <SectionMessage appearance="warning">
          <Text>{followUps.refusal}</Text>
        </SectionMessage>
      ) : null}
      {followUps.notice ? (
        <SectionMessage appearance="information">
          <Text>{followUps.notice}</Text>
        </SectionMessage>
      ) : null}
      {view.actions.map((a) => (
        <ActionCard key={a.actionId} action={a} canDecide={canDecide} busy={followUps.busy} onApprove={() => setApproving(a)} onReject={() => followUps.reject(a.actionId)} onCreate={() => followUps.createIssue(a.actionId)} />
      ))}
      {view.drafts.length > 0 ? (
        // Keyed by the drafts offered, so edits start again from the server's text when they change.
        <Drafts key={view.drafts.map((d) => d.draft).join(' ')} drafts={view.drafts} busy={followUps.busy !== undefined} onPropose={followUps.propose} />
      ) : null}
      {empty ? <Card>
      <Text>{empty}</Text>
    </Card> : null}
      {view.more ? <Text color="color.text.subtle">The first follow-ups proposed are shown.</Text> : null}
      <ModalTransition>
        {approving ? (
          <ApproveDialog
            key={approving.actionId}
            view={view}
            action={approving}
            onClose={() => setApproving(undefined)}
            onApprove={(title, description, assignee, dueDate) => {
              setApproving(undefined);
              followUps.approve(approving.actionId, title, description, assignee, dueDate);
            }}
          />
        ) : null}
      </ModalTransition>
    </Stack>
  );
}

function ActionCard(props: { action: FollowUpView; canDecide: boolean; busy?: string; onApprove: () => void; onReject: () => void; onCreate: () => void }) {
  const { action: a, canDecide, busy } = props;
  const status = STATUS[a.status];
  const open = a.status === 'PROPOSED' || a.status === 'APPROVED';
  const assignment = assignmentLine(a);
  return (
    <Card>
      <Stack space="space.150">
        <Inline space="space.100" alignBlock="center" spread="space-between">
          <Heading as="h3" size="xsmall">
            {a.title}
          </Heading>
          <Inline space="space.100" alignBlock="center">
            <Lozenge appearance={status.appearance}>{status.text}</Lozenge>
            {a.jiraKey && a.href ? <Link href={a.href}>{a.jiraKey}</Link> : null}
          </Inline>
        </Inline>
        {open ? (
          <Stack space="space.100">
            {paragraphs(a.description).map((p, i) => (
              <Text key={i}>{p}</Text>
            ))}
          </Stack>
        ) : null}
        <Inline space="space.300" rowSpace="space.050" alignBlock="center" spread="space-between" shouldWrap>
          <Stack space="space.050">
            {actionLines(a).map((line) =>
              line.accountId ? (
                <Inline key={line.verb} space="space.050" alignBlock="center">
                  <Text size="small" color="color.text.subtle">
                    {line.verb}
                  </Text>
                  <User accountId={line.accountId} />
                  {line.when ? (
                    <BoxedText size="small" color="color.text.subtle">
                      {line.when}
                    </BoxedText>
                  ) : null}
                </Inline>
              ) : null,
            )}
            {assignment ? (
              <Inline space="space.050" alignBlock="center">
                {assignment.assignee ? (
                  <>
                    <Text size="small" color="color.text.subtle">
                      Assigned to
                    </Text>
                    <User accountId={assignment.assignee} />
                  </>
                ) : null}
                <BoxedText size="small" color="color.text.subtle">
                  {assignment.text}
                </BoxedText>
              </Inline>
            ) : null}
          </Stack>
          {canDecide && a.status === 'PROPOSED' ? (
            <Inline space="space.100">
              <Button appearance="subtle" onClick={props.onReject} isDisabled={busy !== undefined}>
                Reject
              </Button>
              <Button onClick={props.onApprove} isDisabled={busy !== undefined}>
                Approve
              </Button>
            </Inline>
          ) : null}
          {canDecide && a.status === 'APPROVED' ? (
            <Button onClick={props.onCreate} isDisabled={busy !== undefined}>
              Create the issue
            </Button>
          ) : null}
        </Inline>
        {busy === a.actionId ? <Spinner size="small" label="Working on it" /> : null}
      </Stack>
    </Card>
  );
}

interface Edit {
  draft: string;
  title: string;
  description: string;
  kept: boolean;
}

function Drafts({ drafts, busy, onPropose }: { drafts: FollowUpDraftView[]; busy: boolean; onPropose: (drafts: Array<{ draft: string; title: string; description: string }>) => void }) {
  const [edits, setEdits] = useState<Edit[]>(() => drafts.map((d) => ({ ...d, kept: true })));
  const change = (i: number, patch: Partial<Edit>) => setEdits((all) => all.map((e, j) => (j === i ? { ...e, ...patch } : e)));
  const kept = edits.filter((e) => e.kept);
  const problem = kept.map((e) => editProblem(e.title, e.description)).find((p) => p !== null) ?? null;
  return (
    <Card>
      <Stack space="space.200">
        <Inline space="space.200" alignBlock="center" spread="space-between" shouldWrap>
          <Text>{draftsIntro(drafts.length)}</Text>
          <Button appearance="primary" isDisabled={busy || kept.length === 0 || problem !== null} onClick={() => onPropose(kept.map(({ draft, title, description }) => ({ draft, title, description })))}>
            {proposeLabel(kept.length)}
          </Button>
        </Inline>
        {problem ? <Text color="color.text.warning">{problem}</Text> : null}
        {edits.map((e, i) => (
          <React.Fragment key={e.draft}>
            {e.kept ? (
              <Stack space="space.075">
                <Label labelFor={`title-${e.draft}`}>Title</Label>
                <Textfield id={`title-${e.draft}`} value={e.title} maxLength={MAX_TITLE} onChange={(event) => change(i, { title: valueOf(event) })} />
                <Label labelFor={`description-${e.draft}`}>Description</Label>
                <TextArea id={`description-${e.draft}`} value={e.description} maxLength={MAX_DESCRIPTION} minimumRows={4} onChange={(event) => change(i, { description: valueOf(event) })} />
                <Inline>
                  <Button appearance="subtle" onClick={() => change(i, { kept: false })}>
                    Leave out
                  </Button>
                </Inline>
              </Stack>
            ) : (
              <Inline space="space.100" alignBlock="center" spread="space-between">
                <Text color="color.text.subtle">{`Left out: ${e.title}`}</Text>
                <Button appearance="subtle" onClick={() => change(i, { kept: true })}>
                  Put back
                </Button>
              </Inline>
            )}
          </React.Fragment>
        ))}
      </Stack>
    </Card>
  );
}

const half = xcss({ flexGrow: 1, width: '0px', minWidth: '220px' });

function ApproveDialog({
  view,
  action,
  onClose,
  onApprove,
}: {
  view: Ready;
  action: FollowUpView;
  onClose: () => void;
  onApprove: (title: string, description: string, assignee: string | null, dueDate: string | null) => void;
}) {
  const [title, setTitle] = useState(action.title);
  const [description, setDescription] = useState(action.description);
  const [assignee, setAssignee] = useState<string | null>(null);
  const [dueDate, setDueDate] = useState<string | null>(null);
  const problem = editProblem(title, description);
  const fields = fieldsNote(view);
  return (
    <Modal onClose={onClose} width="large">
      <ModalHeader>
        <ModalTitle>Approve this follow-up?</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <Stack space="space.100">
          <Text>{approveLead(view)}</Text>
          <Label labelFor="approve-title">Title</Label>
          <Textfield id="approve-title" value={title} maxLength={MAX_TITLE} onChange={(event) => setTitle(valueOf(event))} />
          <Label labelFor="approve-description">Description</Label>
          <TextArea id="approve-description" value={description} maxLength={MAX_DESCRIPTION} minimumRows={6} onChange={(event) => setDescription(valueOf(event))} />
          {problem ? <Text color="color.text.warning">{problem}</Text> : null}
          <Inline space="space.200" alignBlock="start" shouldWrap>
            <Box xcss={half}>
              <UserPicker
                label="Assignee"
                name="assignee"
                placeholder="Nobody yet"
                description="Optional. Jira checks they can be assigned."
                onChange={(user) => setAssignee(pickedAccount(user))}
              />
            </Box>
            <Box xcss={half}>
              <Stack space="space.050">
                <Label labelFor="approve-due">Due date</Label>
                <DatePicker id="approve-due" placeholder="No due date" onChange={(value) => setDueDate(value === '' ? null : value)} />
              </Stack>
            </Box>
          </Inline>
          {fields ? <Text color="color.text.subtle">{fields}</Text> : null}
        </Stack>
      </ModalBody>
      <ModalFooter>
        <Button appearance="subtle" onClick={onClose}>
          Cancel
        </Button>
        <Button appearance="primary" isDisabled={problem !== null} onClick={() => onApprove(title, description, assignee, dueDate)}>
          Create issue
        </Button>
      </ModalFooter>
    </Modal>
  );
}

/** The account id the picker hands back: an object with `id`, or nothing once cleared. */
function pickedAccount(user: unknown): string | null {
  if (!user || typeof user !== 'object') return null;
  const id = (user as { id?: unknown; accountId?: unknown }).id ?? (user as { accountId?: unknown }).accountId;
  return typeof id === 'string' && id !== '' ? id : null;
}
