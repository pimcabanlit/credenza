// The global page asks first whether the viewer may open Credenza (D4, src/access/access.ts), and shows its
// sections only when they may. Otherwise one sentence says why. The server checks again on every call.

import React, { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Button, Inline, SectionMessage, Spinner, Stack, Text } from '@forge/react';
import { makeInvoke } from '@forge/bridge';
import type { AccessView } from '../../shared/access';
import type { GlobalPageResolvers } from '../../shared/resolvers';

const invoke = makeInvoke<GlobalPageResolvers>();

export const ACCESS_UNREAD = "Credenza couldn't check your access. Try again in a moment.";

export function AccessGate({ children }: { children: ReactNode }) {
  const [access, setAccess] = useState<AccessView>();
  const [attempt, setAttempt] = useState(0);
  const again = useCallback(() => {
    setAccess(undefined);
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    invoke('getAccess')
      .then((result) => {
        if (!cancelled) setAccess(result);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        console.error('Could not check access', error);
        setAccess({ state: 'UNCHECKED', isAdmin: false, message: ACCESS_UNREAD });
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  if (!access) return <Spinner label="Checking your access" />;
  if (access.state === 'OPEN') return <>{children}</>;
  const retry = access.state === 'UNCHECKED';
  return (
    <Stack space="space.200">
      <SectionMessage appearance={retry ? 'warning' : 'information'} title={retry ? 'Access not checked' : 'Credenza is not open to you'}>
        <Text>{access.message ?? ACCESS_UNREAD}</Text>
      </SectionMessage>
      <Inline>
        <Button onClick={again}>Check again</Button>
      </Inline>
    </Stack>
  );
}
