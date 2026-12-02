// The dialog a risk manager decides an investigation in (docs/architecture.md, "The investigation
// workspace"): confirm, dismiss, close or reopen. It says what the decision means, lists the evidence the
// page has read, and takes a written reason, which is required. The server makes the decision: it checks
// with Jira, as the person, that they may, checks the reason, reads the evidence from Credenza's own tables
// and stores both on one event of the decision log, so nothing here is trusted. A refusal is shown in the
// server's words and the dialog stays open.

import React, { useState } from 'react';
import { Button, Label, List, ListItem, Modal, ModalBody, ModalFooter, ModalHeader, ModalTitle, RequiredAsterisk, SectionMessage, Spinner, Stack, Text, TextArea } from '@forge/react';
import { MAX_REASON, reasonProblem, type Decision } from '../workspace-text';

interface Props {
  decision: Decision;
  /** The decision's lead, written for this investigation. */
  lead: string;
  /** The evidence the page has read, one line each. */
  reviewed: string[];
  busy: boolean;
  refusal?: string;
  onClose: () => void;
  onDecide: (reason: string) => void;
}

const valueOf = (event: unknown) => String((event as { target?: { value?: unknown } }).target?.value ?? '');

export function DecideDialog({ decision, lead, reviewed, busy, refusal, onClose, onDecide }: Props) {
  const [reason, setReason] = useState('');
  const [tried, setTried] = useState(false);
  const problem = reasonProblem(reason);
  const decide = () => {
    setTried(true);
    if (problem === null) onDecide(reason);
  };
  return (
    // While the decision is being sent it can't be called off: closing the dialog then would look like a cancel.
    <Modal onClose={busy ? () => undefined : onClose} width="medium">
      <ModalHeader>
        <ModalTitle>{decision.title}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <Stack space="space.150">
          {refusal ? (
            <SectionMessage appearance="warning" title="The decision was not made">
              <Text>{refusal}</Text>
            </SectionMessage>
          ) : null}
          <Text>{lead}</Text>
          <Stack space="space.050">
            <Text weight="medium">Evidence reviewed</Text>
            <List type="unordered">
              {reviewed.map((line) => (
                <ListItem key={line}>{line}</ListItem>
              ))}
            </List>
            <Text size="small" color="color.text.subtle">
              Credenza records the pages, tickets, follow-ups and explanation it holds for this investigation with your decision.
            </Text>
          </Stack>
          <Stack space="space.050">
            <Label labelFor="credenza-decision-reason">
              Reason
              <RequiredAsterisk />
            </Label>
            <TextArea id="credenza-decision-reason" value={reason} maxLength={MAX_REASON} minimumRows={4} isDisabled={busy} onChange={(event) => setReason(valueOf(event))} />
            {tried && problem ? (
              <Text color="color.text.danger">{problem}</Text>
            ) : (
              <Text size="small" color="color.text.subtle">{`Up to ${MAX_REASON.toLocaleString('en-US')} characters. It can't be edited afterwards.`}</Text>
            )}
          </Stack>
        </Stack>
      </ModalBody>
      <ModalFooter>
        {busy ? <Spinner label="Recording the decision" size="small" /> : null}
        <Button appearance="subtle" isDisabled={busy} onClick={onClose}>
          Cancel
        </Button>
        <Button appearance="primary" isDisabled={busy} onClick={decide}>
          {decision.label}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
