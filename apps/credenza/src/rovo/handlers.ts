// The Forge entry points of the Credenza agent's actions (manifest.yml, `action` modules), after Qorren's
// src/rovo/handlers.ts. Each one takes the account from the function's context, never from an input
// (Forge: "Your app should never rely on values passed as inputs ... read it from the context"), checks
// that Credenza's tables are ready, runs the action with Jira and Confluence as the person asking, and
// logs one line: the action, its outcome and its time, never the payload or the context (REVIEW.md
// rule 1). The agent gets the action's answer; a failure is one plain sentence, with the detail in the
// log. Forge's consent error is passed on, so the platform can ask the person. Each call that ran is
// recorded as an `agent_step` row (Phase 4, task 3), which the finding page checks a saved explanation
// against. Before any action runs, the person asking must be allowed to use Credenza (D4, src/access/access.ts);
// otherwise the answer is one sentence, and the refusal is recorded as a step like any other.

import { randomUUID } from 'node:crypto';
import { insertStepStatement, SAVE_EXPLANATION, sqlDateTime, stepNumbers } from '@credenza/core';
import { ACCESS_TEXT } from '../access/access';
import { forgeAccess } from '../access/service';
import { isAuthError, isJiraAdmin } from '../atlassian/admin';
import { asUserClient, confluenceInstalled, hasScopes } from '../atlassian/client';
import { asUserGraph, isCloudId } from '../atlassian/graph';
import { forgeSql } from '../db/forge-sql';
import { kvsFollowUpProjectStore } from '../follow-ups/store';
import { isSetupReady } from '../setup/service';
import { explainCdrChange, findPolicyContext, getCohortCurves, type AgentDeps } from './actions';
import { saveExplanation } from './explanation';
import { getFollowUps, proposeFollowUps } from './follow-ups';
import { getDecisionHistory } from './history';
import { getPortfolioOverview } from './overview';
import { findRelatedWork } from './related';
import type { Inputs } from './inputs';
import { globalPagePath, siteUrl, type LinkBase } from './links';
import { plain, type ActionResponse, type Outcome } from './respond';

const log = (line: string) => console.log(`[credenza-rovo] ${line}`);

/**
 * Who is asking, from the function's context: Forge documents `accountId` there for actions, and other
 * Forge functions carry it as `principal.accountId` (where Qorren's agent reads it), so both are read.
 * The payload, which the model fills in, is never looked at for it.
 */
export function accountFrom(context: unknown): string | null {
  if (!context || typeof context !== 'object') return null;
  const c = context as { accountId?: unknown; principal?: unknown };
  const principal = c.principal && typeof c.principal === 'object' ? (c.principal as { accountId?: unknown }).accountId : c.principal;
  for (const v of [principal, c.accountId]) if (typeof v === 'string' && /^[A-Za-z0-9:_-]{1,128}$/.test(v)) return v;
  return null;
}

/**
 * The site's cloud id, for Teamwork Graph's ids: from the function's context (`installContext`, the site's
 * ARI, as Forge sets it), else the `cloudId` in the context Rovo adds to the payload. Never from an input.
 */
export function cloudIdFrom(payload: unknown, context: unknown): string | null {
  const install = context && typeof context === 'object' ? (context as { installContext?: unknown }).installContext : undefined;
  const fromInstall = typeof install === 'string' ? /^ari:cloud:[a-z]+::site\/([0-9a-f-]{36})$/i.exec(install)?.[1] : undefined;
  const ctx = payload && typeof payload === 'object' ? (payload as { context?: unknown }).context : undefined;
  const fromPayload = ctx && typeof ctx === 'object' ? (ctx as { cloudId?: unknown }).cloudId : undefined;
  for (const v of [fromInstall, fromPayload]) if (isCloudId(v)) return v;
  return null;
}

/** The action's inputs: the payload without the context Forge adds to it. */
export function inputsOf(payload: unknown): Inputs {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return {};
  const inputs: Inputs = { ...(payload as Inputs) };
  delete inputs.context;
  return inputs;
}

export const NO_ACCOUNT = 'Credenza could not tell who is asking, so it did nothing. Ask again from Rovo while signed in.';
export const NOT_READY = 'Credenza is still setting up its tables on this site. Try again in a few minutes.';
export const FAILED = 'Credenza hit a problem answering that. Try again in a moment.';

export type Run = (deps: AgentDeps, inputs: Inputs, accountId: string) => Promise<Outcome>;

/** The deps on Forge: SQL, Jira, Confluence and Teamwork Graph as the person asking, the site's address read once if needed. */
function forgeDeps(cloudId: string | null): AgentDeps {
  const atl = asUserClient();
  let base: Promise<LinkBase> | null = null;
  return {
    runner: forgeSql,
    atl,
    confluenceInstalled,
    hasScopes,
    graph: asUserGraph,
    cloudId,
    linkBase: () => (base ??= siteUrl(atl).then((site) => ({ site, page: globalPagePath() }))),
    followUpProject: kvsFollowUpProjectStore.read,
    isAdmin: () => isJiraAdmin(),
    access: forgeAccess,
    clock: () => new Date(),
    newId: () => randomUUID(),
    now: () => performance.now(),
    log,
  };
}

/**
 * Records the call as an `agent_step` row (docs/data-model.md): who asked, the action, the finding it was
 * about, the outcome, and the figures and numbers its answer returned, so the finding page can check a
 * saved explanation against them. Quoted site text is left out. A failure is logged in one line and
 * never changes the answer.
 */
export async function recordStep(deps: AgentDeps, key: string, accountId: string, outcome: Outcome): Promise<void> {
  try {
    const r = outcome.response;
    const figures = r.figures.map(({ name, value, about, source }) => ({ name, value, about, source }));
    await deps.runner.write(
      insertStepStatement({
        stepId: deps.newId(),
        accountId,
        actionKey: key,
        findingId: outcome.findingId ?? null,
        outcome: outcome.outcome,
        figures,
        numbers: stepNumbers({ summary: r.summary, figures, items: r.items }),
        explanation: null,
        createdAt: sqlDateTime(deps.clock()),
      }),
    );
  } catch (error) {
    deps.log(`${key}: step not recorded: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Wraps an action: who is asking, setup, the run, its step, and the log line. Tests pass their own deps. */
export async function runAction(key: string, run: Run, payload: unknown, context: unknown, deps: (cloudId: string | null) => AgentDeps = forgeDeps, ready: () => Promise<boolean> = isSetupReady): Promise<ActionResponse> {
  const started = performance.now();
  const accountId = accountFrom(context);
  if (!accountId) {
    log(`${key}: NO_ACCOUNT`);
    return plain(NO_ACCOUNT);
  }
  let outcome: Outcome;
  let d: AgentDeps | null = null;
  try {
    if (await ready()) {
      d = deps(cloudIdFrom(payload, context));
      // D4: only someone Jira says may browse the follow-up project, or a Jira admin, gets an answer.
      const access = await d.access();
      outcome = access.state === 'OPEN' ? await run(d, inputsOf(payload), accountId) : { outcome: 'NO_ACCESS', response: plain(ACCESS_TEXT[access.state]) };
    } else {
      outcome = { outcome: 'NO_SETUP', response: plain(NOT_READY) };
    }
  } catch (error) {
    if (isAuthError(error)) throw error;
    log(`${key} failed: ${error instanceof Error ? error.message : String(error)}`);
    outcome = { outcome: 'ERROR', response: plain(FAILED) };
  }
  // save-explanation writes its own step, with the explanation, only when it saves.
  if (d && key !== SAVE_EXPLANATION) await recordStep(d, key, accountId, outcome);
  log(`${key}: ${outcome.outcome} in ${Math.round(performance.now() - started)} ms`);
  return outcome.response;
}

const handler =
  (key: string, run: Run) =>
  (payload: unknown, context: unknown): Promise<ActionResponse> =>
    runAction(key, run, payload, context);

export const rovoCurves = handler('get-cohort-curves', getCohortCurves);
export const rovoExplain = handler('explain-cdr-change', explainCdrChange);
export const rovoPolicy = handler('find-policy-context', findPolicyContext);
export const rovoRelated = handler('find-related-work', findRelatedWork);
export const rovoFollowUps = handler('get-follow-ups', getFollowUps);
export const rovoPropose = handler('propose-follow-ups', proposeFollowUps);
export const rovoExplanation = handler('save-explanation', saveExplanation);
export const rovoHistory = handler('get-decision-history', getDecisionHistory);
export const rovoOverview = handler('get-portfolio-overview', getPortfolioOverview);
