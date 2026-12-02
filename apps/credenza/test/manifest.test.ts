// The manifest against the code: every handler it names is exported, every resource exists, the
// consumer listens on the queue the code pushes to, and the scopes are the ones the code checks for (src/atlassian/client.ts).

import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { CONFLUENCE_SCOPES, JIRA_WRITE_SCOPES } from '../src/atlassian/client';
import { ACTION_PROPERTY } from '../src/atlassian/jira';
import * as entry from '../src/index';
import { JOBS_QUEUE_KEY } from '../src/jobs/queue';
import { ADMIN_PAGE_KEY } from '../src/shared/investigation';

interface Manifest {
  modules: Record<string, { key: string; function?: string; resolver?: { function: string }; resource?: string; queue?: string; handler?: string; timeoutSeconds?: number }[]>;
  resources: { key: string; path: string }[];
  permissions: { scopes: string[] };
  app: { compatibility: Record<string, { required: boolean }>; runtime: { name: string } };
}

const manifest = parse(readFileSync(new URL('../manifest.yml', import.meta.url), 'utf8')) as Manifest;
const functions = new Map(manifest.modules.function!.map((f) => [f.key, f]));
const uses = Object.entries(manifest.modules)
  .filter(([type]) => type !== 'function')
  .flatMap(([, list]) => list.flatMap((m) => [m.function, m.resolver?.function].filter((f): f is string => f !== undefined)));

describe('manifest.yml', () => {
  it('names only handlers src/index.ts exports, and uses every function it declares', () => {
    for (const f of functions.values()) {
      const [file, name] = f.handler!.split('.');
      expect(file).toBe('index');
      expect(typeof (entry as Record<string, unknown>)[name!], f.handler).toBe('function');
    }
    for (const key of uses) expect(functions.has(key), key).toBe(true);
    expect(new Set(uses)).toEqual(new Set(functions.keys()));
  });

  it('points every UI module at a resource that exists', () => {
    const resources = new Map(manifest.resources.map((r) => [r.key, r.path]));
    for (const [type, list] of Object.entries(manifest.modules)) {
      for (const m of list) {
        if (!m.resource) continue;
        const path = resources.get(m.resource);
        expect(path, `${type} ${m.key}`).toBeDefined();
        expect(existsSync(new URL(`../${path}`, import.meta.url)), path).toBe(true);
      }
    }
  });

  it("has the admin page the global page's empty state opens", () => {
    expect(manifest.modules['jira:adminPage']!.map((m) => m.key)).toEqual([ADMIN_PAGE_KEY]);
  });

  it('runs the consumer on the queue the code pushes to, for up to 15 minutes', () => {
    const [consumer] = manifest.modules.consumer!;
    expect(consumer!.queue).toBe(JOBS_QUEUE_KEY);
    expect(functions.get(consumer!.function!)!.timeoutSeconds).toBe(900);
  });

  it('asks for exactly the scopes this phase uses, keeps Jira required and adds Confluence as optional', () => {
    expect(manifest.permissions.scopes).toEqual(['storage:app', 'read:jira-work', 'write:jira-work', 'read:space:confluence', 'search:confluence', 'write:page:confluence']);
    // Every scope the code checks before it offers the sample content is one the manifest asks for.
    for (const scope of [...JIRA_WRITE_SCOPES, ...CONFLUENCE_SCOPES]) expect(manifest.permissions.scopes).toContain(scope);
    expect(manifest.app.compatibility).toEqual({ jira: { required: true }, confluence: { required: false } });
    expect(manifest.app.runtime.name).toBe('nodejs24.x');
    expect(manifest.modules.sql).toEqual([{ key: 'main', engine: 'mysql' }]);
  });

  it("indexes the follow-up issues' property, as the code searches for it", () => {
    expect(manifest.modules['jira:entityProperty']).toEqual([
      {
        key: 'credenza-action-property',
        entityType: 'issue',
        propertyKey: ACTION_PROPERTY,
        values: [
          { path: 'actionId', type: 'string', searchAlias: 'credenzaActionId' },
          { path: 'findingId', type: 'string', searchAlias: 'credenzaFindingId' },
        ],
      },
    ]);
    // The module needs both Jira scopes, which the manifest already asks for.
    for (const scope of ['read:jira-work', 'write:jira-work']) expect(manifest.permissions.scopes).toContain(scope);
  });
});
