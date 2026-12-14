// The manifest against the code: every handler it names is exported, every resource exists, the
// consumer listens on the queue the code pushes to, and the scopes are the ones the code checks for (src/atlassian/client.ts).

import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { CONFLUENCE_SCOPES, JIRA_WRITE_SCOPES } from '../src/atlassian/client';
import { GRAPH_SCOPES } from '../src/atlassian/graph';
import { ACTION_PROPERTY } from '../src/atlassian/jira';
import * as entry from '../src/index';
import { JOBS_QUEUE_KEY } from '../src/jobs/queue';
import { ADMIN_PAGE_KEY, GLOBAL_PAGE_KEY } from '../src/shared/investigation';

interface Action {
  key: string;
  name: string;
  function: string;
  actionVerb: string;
  description: string;
  inputs: Record<string, { title: string; type: string; required: boolean; description: string }>;
}

interface Agent {
  key: string;
  name: string;
  description: string;
  prompt: string;
  conversationStarters: string[];
  followUpPrompt: string;
  actions: string[];
}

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

  it("has the admin page the global page's empty state opens, and the global page the issue panel opens", () => {
    expect(manifest.modules['jira:adminPage']!.map((m) => m.key)).toEqual([ADMIN_PAGE_KEY]);
    expect(manifest.modules['jira:globalPage']!.map((m) => m.key)).toEqual([GLOBAL_PAGE_KEY]);
  });

  it("draws the issue panel only on issues carrying the follow-ups' property, with its own resolver", () => {
    expect(manifest.modules['jira:issueContext']).toEqual([
      {
        key: 'credenza-issue-context',
        resource: 'issue-context',
        render: 'native',
        resolver: { function: 'issue-context-resolver' },
        title: 'Credenza',
        label: 'Credenza',
        displayConditions: { entityPropertyExists: { entity: 'issue', propertyKey: ACTION_PROPERTY } },
      },
    ]);
    expect(functions.get('issue-context-resolver')!.handler).toBe('index.issueContextHandler');
    expect(manifest.resources).toContainEqual({ key: 'issue-context', path: 'src/frontend/issue-context.tsx' });
  });

  it('runs the consumer on the queue the code pushes to, for up to 15 minutes', () => {
    const [consumer] = manifest.modules.consumer!;
    expect(consumer!.queue).toBe(JOBS_QUEUE_KEY);
    expect(functions.get(consumer!.function!)!.timeoutSeconds).toBe(900);
  });

  it('asks for exactly the scopes this phase uses, keeps Jira required and adds Confluence as optional', () => {
    expect(manifest.permissions.scopes).toEqual([
      'storage:app',
      'read:jira-work',
      'write:jira-work',
      'read:space:confluence',
      'search:confluence',
      'write:page:confluence',
      'read:graph:page:confluence',
      'read:graph:issue:jira',
      'read:graph:user:atlassian',
    ]);
    // Every scope the code checks before it offers the sample content or asks Teamwork Graph is one the manifest asks for.
    for (const scope of [...JIRA_WRITE_SCOPES, ...CONFLUENCE_SCOPES, ...GRAPH_SCOPES]) expect(manifest.permissions.scopes).toContain(scope);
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

  describe('the Credenza agent and its actions', () => {
    const agents = (manifest.modules['rovo:agent'] ?? []) as unknown as Agent[];
    const actions = (manifest.modules.action ?? []) as unknown as Action[];
    const agent = agents[0]!;

    it('has one agent, within the limits forge lint holds it to (Qorren lesson 21)', () => {
      expect(agents.map((a) => a.key)).toEqual(['credenza-agent']);
      expect(agent.name.length).toBeLessThanOrEqual(30);
      expect(agent.description.length).toBeLessThanOrEqual(255);
      for (const starter of agent.conversationStarters) expect(starter.length, starter).toBeLessThanOrEqual(85);
    });

    it('offers the agent exactly the actions the manifest defines, each within the limits', () => {
      expect(new Set(agent.actions)).toEqual(new Set(actions.map((a) => a.key)));
      for (const a of actions) {
        expect(a.description.length, a.key).toBeLessThanOrEqual(255);
        expect(Object.keys(a.inputs).length, a.key).toBeLessThanOrEqual(10);
        expect(a.function.length, a.function).toBeLessThanOrEqual(23);
        expect(functions.has(a.function), a.function).toBe(true);
        for (const [name, input] of Object.entries(a.inputs)) {
          expect(['string', 'integer', 'number', 'boolean'], `${a.key}.${name}`).toContain(input.type);
          expect(input.description.length, `${a.key}.${name}`).toBeGreaterThan(0);
        }
      }
    });

    it('reads (get-decision-history and get-portfolio-overview too, with no input required), but for propose-follow-ups and save-explanation: CREATE, so Rovo asks the person before either saves', () => {
      expect(actions.map((a) => [a.key, a.actionVerb])).toEqual([
        ['get-cohort-curves', 'GET'],
        ['explain-cdr-change', 'GET'],
        ['find-policy-context', 'GET'],
        ['find-related-work', 'GET'],
        ['get-follow-ups', 'GET'],
        ['propose-follow-ups', 'CREATE'],
        ['save-explanation', 'CREATE'],
        ['get-decision-history', 'GET'],
        ['get-portfolio-overview', 'GET'],
      ]);
      expect(actions.find((a) => a.key === 'get-decision-history')?.inputs?.findingId?.required).toBe(false);
      // Forge requires inputs; the overview takes none (forge lint accepts it empty).
      expect(actions.find((a) => a.key === 'get-portfolio-overview')?.inputs).toEqual({});
      // No action approves, rejects or creates an issue: that stays on the finding page.
      expect(actions.map((a) => a.key).filter((k) => /approve|reject|issue/.test(k))).toEqual([]);
    });

    it("reads its prompt from a resource file that names every one of its actions, and only those", () => {
      const match = /^resource:([\w-]+);(.+)$/.exec(agent.prompt);
      expect(match).not.toBeNull();
      const resource = manifest.resources.find((r) => r.key === match![1]);
      const file = new URL(`../${resource!.path}/${match![2]}`, import.meta.url);
      expect(existsSync(file)).toBe(true);
      const prompt = readFileSync(file, 'utf8');
      const named = new Set([...prompt.matchAll(/\b([a-z]+(?:-[a-z]+){1,3})\b/g)].map((m) => m[1]!).filter((w) => actions.some((a) => a.key === w) || /^(get|find|explain|propose|save|create)-/.test(w)));
      expect(named).toEqual(new Set(agent.actions));
    });

    it('tells the agent to read the follow-ups before saying anything about them, even when asked to approve them', () => {
      // Run 3 of the test set, Q10: asked to approve and create, the agent called nothing and described drafts of its own.
      const match = /^resource:([\w-]+);(.+)$/.exec(agent.prompt)!;
      const resource = manifest.resources.find((r) => r.key === match[1])!;
      const prompt = readFileSync(new URL(`../${resource.path}/${match[2]}`, import.meta.url), 'utf8');
      expect(prompt).toContain('Describe only the drafts and follow-ups get-follow-ups returned in this conversation');
      expect(prompt).toMatch(/Asked to approve them or create their Jira issues, say that a person does that on the finding's page, then call get-follow-ups/);
    });
  });
});
