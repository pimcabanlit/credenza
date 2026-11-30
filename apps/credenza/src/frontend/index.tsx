import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Text } from '@forge/react';
import { makeInvoke } from '@forge/bridge';
import type { PageResolvers } from '../shared/resolvers';

const invoke = makeInvoke<PageResolvers>();

const App = () => {
  const [data, setData] = useState<string | null>(null);

  useEffect(() => {
    invoke('getText', { example: 'my-invoke-variable' }).then(setData);
  }, []);

  return (
    <>
      <Text>Hello world!</Text>
      <Text>{data ? data : 'Loading...'}</Text>
    </>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
