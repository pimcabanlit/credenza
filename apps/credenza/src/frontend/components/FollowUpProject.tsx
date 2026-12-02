// The admin page's "Follow-up project" (docs/build-plan.md, Phase 3 task 6): a Jira admin picks the
// Jira project and issue type that approved follow-ups become issues in, and saves. The server checks
// the pick with Jira again before it stores it.

import React, { useEffect, useState } from 'react';
import { Box, Button, Heading, Inline, Label, SectionMessage, Select, Spinner, Stack, Text, xcss } from '@forge/react';
import { makeInvoke } from '@forge/bridge';
import type { AdminPageResolvers } from '../../shared/resolvers';
import type { FollowUpProjectView } from '../../shared/follow-ups';
import { changed, FOLLOW_UP_INTRO, NO_PROJECTS, ONLY_FIFTY, savedLine } from '../follow-up-text';

const invoke = makeInvoke<AdminPageResolvers>();

const pickerBox = xcss({ width: '320px' });

type Option = { label: string; value: string };
type Note = { appearance: 'warning' | 'error'; text: string };

export function FollowUpProject() {
  const [view, setView] = useState<FollowUpProjectView>();
  const [loadError, setLoadError] = useState<string>();
  const [projectKey, setProjectKey] = useState<string>();
  const [issueTypeId, setIssueTypeId] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<Note>();

  useEffect(() => {
    let cancelled = false;
    invoke('getFollowUpProject')
      .then((result) => {
        if (cancelled) return;
        setView(result);
        // Start from what is saved, when the project is still one the admin can pick.
        const saved = result.saved && result.projects.find((p) => p.key === result.saved?.projectKey);
        if (saved && result.saved) {
          setProjectKey(saved.key);
          setIssueTypeId(saved.issueTypes.some((t) => t.id === result.saved?.issueTypeId) ? result.saved.issueTypeId : (saved.defaultIssueTypeId ?? undefined));
        }
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        console.error('Could not read the follow-up project', error);
        setLoadError('Credenza could not read the follow-up project. Reload the page to try again.');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const save = () => {
    if (!projectKey || !issueTypeId) return;
    setSaving(true);
    setNote(undefined);
    invoke('saveFollowUpProject', { projectKey, issueTypeId })
      .then((result) => {
        if (result.ok && result.saved) setView((v) => (v ? { ...v, saved: result.saved, savedByYou: true } : v));
        else setNote({ appearance: 'warning', text: result.message ?? 'The follow-up project was not saved.' });
      })
      .catch((error: unknown) => {
        console.error('Could not save the follow-up project', error);
        setNote({ appearance: 'error', text: 'Credenza could not save the follow-up project. Reload the page and try again.' });
      })
      .finally(() => setSaving(false));
  };

  const body = () => {
    if (loadError) return <SectionMessage appearance="error"><Text>{loadError}</Text></SectionMessage>;
    if (!view) return <Spinner label="Reading the Jira projects" />;
    const project = view.projects.find((p) => p.key === projectKey);
    const projects: Option[] = view.projects.map((p) => ({ label: p.name, value: p.key }));
    const types: Option[] = (project?.issueTypes ?? []).map((t) => ({ label: t.name, value: t.id }));
    return (
      <Stack space="space.200">
        <Text>{FOLLOW_UP_INTRO}</Text>
        {view.state === 'FAILED' ? (
          <SectionMessage appearance="warning"><Text>{view.message ?? 'Credenza could not list the projects.'}</Text></SectionMessage>
        ) : view.projects.length === 0 ? (
          <Text>{NO_PROJECTS}</Text>
        ) : (
          <Stack space="space.200">
            <Inline space="space.300" shouldWrap>
              <Stack space="space.050">
                <Label labelFor="follow-up-project">Jira project</Label>
                <Box xcss={pickerBox}>
                  <Select
                    inputId="follow-up-project"
                    options={projects}
                    value={projects.find((o) => o.value === projectKey)}
                    onChange={(o: Option) => {
                      setProjectKey(o.value);
                      setIssueTypeId(view.projects.find((p) => p.key === o.value)?.defaultIssueTypeId ?? undefined);
                    }}
                    placeholder="Choose a project"
                    isDisabled={saving}
                  />
                </Box>
              </Stack>
              <Stack space="space.050">
                <Label labelFor="follow-up-issue-type">Issue type</Label>
                <Box xcss={pickerBox}>
                  <Select
                    inputId="follow-up-issue-type"
                    options={types}
                    value={types.find((o) => o.value === issueTypeId) ?? null}
                    onChange={(o: Option) => setIssueTypeId(o.value)}
                    placeholder="Choose an issue type"
                    isDisabled={saving || !project}
                  />
                </Box>
              </Stack>
            </Inline>
            {view.truncated ? <Text size="small">{ONLY_FIFTY}</Text> : null}
            <Stack space="space.100" alignInline="start">
              <Button onClick={save} isDisabled={saving || !changed(view, projectKey, issueTypeId)}>
                Save
              </Button>
            </Stack>
          </Stack>
        )}
        {note ? (
          <SectionMessage appearance={note.appearance}>
            <Text>{note.text}</Text>
          </SectionMessage>
        ) : null}
        {view.saved ? (
          <SectionMessage appearance="information">
            <Text>{savedLine(view.saved, view.savedByYou)}</Text>
          </SectionMessage>
        ) : (
          <Text>No follow-up project is saved yet, so follow-ups can be proposed but not approved.</Text>
        )}
      </Stack>
    );
  };

  return (
    <Stack space="space.200">
      <Heading as="h2">Follow-up project</Heading>
      {body()}
    </Stack>
  );
}
