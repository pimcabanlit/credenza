// The global page's sections: the routes the app reads match the sidebar the manifest declares, in the
// same order; an investigation opens under Investigations at its id, each section of its menu at its own
// address, and an address from when the section was Findings at the same place; any other address opens the overview.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { parseRoute, PARTS, routePath, ROUTES, routeTitle } from '../src/frontend/routing';
import { pageHeight, pinnedHeight } from '../src/frontend/pinned-height';

interface Page {
  title: string;
  route: string;
}
const manifest = parse(readFileSync(new URL('../manifest.yml', import.meta.url), 'utf8')) as {
  modules: { 'jira:globalPage': { layout?: string; sections: { header: string; pages: Page[] }[] }[] };
};
const [globalPage] = manifest.modules['jira:globalPage'];
const ID = '0f3c2a1b-9d8e-8c7b-a6f5-e4d3c2b1a090';
const OVERVIEW = { section: 'overview', findingId: null, part: null };

describe("the global page's sections", () => {
  it("are the manifest's sidebar, under the steps a risk manager works in, each named as the page names it", () => {
    expect(globalPage!.layout).toBe('basic');
    expect(globalPage!.sections.map((s) => [s.header, s.pages.map((p) => p.route)])).toEqual([
      ['Monitor', ['overview']],
      ['Investigate', ['curves', 'drivers', 'investigations']],
      ['Act', ['remediation']],
      ['Govern', ['history']],
    ]);
    const pages = globalPage!.sections.flatMap((s) => s.pages);
    expect(pages.map((p) => p.route)).toEqual([...ROUTES]);
    for (const p of pages) expect(routeTitle(p.route as (typeof ROUTES)[number])).toBe(p.title);
  });

  it('read the address after the app, and open the overview for anything else', () => {
    for (const section of ROUTES) expect(parseRoute(routePath(section))).toEqual({ section, findingId: null, part: null });
    expect(parseRoute('/drivers/')).toEqual({ section: 'drivers', findingId: null, part: null });
    expect(parseRoute('/curves?x=1')).toEqual({ section: 'curves', findingId: null, part: null });
    expect(parseRoute('/investigations')).toEqual({ section: 'investigations', findingId: null, part: null });
    expect(parseRoute('/remediation')).toEqual({ section: 'remediation', findingId: null, part: null });
    expect(parseRoute('/remediation/ca9d4ea6-2236-8e43-aea8-25fa2ee87cd1')).toEqual({ section: 'overview', findingId: null, part: null });
    // Decision history, for every investigation or for one, and nothing deeper.
    expect(parseRoute('/history')).toEqual({ section: 'history', findingId: null, part: null });
    expect(parseRoute('/history/ca9d4ea6-2236-8e43-aea8-25fa2ee87cd1')).toEqual({ section: 'history', findingId: 'ca9d4ea6-2236-8e43-aea8-25fa2ee87cd1', part: null });
    expect(parseRoute('/history/not-an-id')).toEqual({ section: 'overview', findingId: null, part: null });
    expect(parseRoute('/history/ca9d4ea6-2236-8e43-aea8-25fa2ee87cd1/summary')).toEqual({ section: 'overview', findingId: null, part: null });
    expect(routePath({ section: 'history', findingId: 'ca9d4ea6-2236-8e43-aea8-25fa2ee87cd1' })).toBe('/history/ca9d4ea6-2236-8e43-aea8-25fa2ee87cd1');
    expect(routePath('history')).toBe('/history');
    for (const path of ['', undefined, '/drivers/extra', '/nowhere', '/investigations/a/b', '/findings/a/b']) expect(parseRoute(path)).toEqual(OVERVIEW);
  });

  it('open an investigation under Investigations at its id, and nothing else there', () => {
    const route = { section: 'investigations', findingId: ID, part: null } as const;
    expect(routePath(route)).toBe(`/investigations/${ID}`);
    expect(routePath({ section: 'investigations', findingId: ID })).toBe(`/investigations/${ID}`);
    expect(parseRoute(routePath(route))).toEqual(route);
    expect(parseRoute(`/investigations/${ID}?from=list`)).toEqual(route);
    // Only a lower-case UUID: anything else is not an investigation's address.
    for (const id of [ID.toUpperCase(), 'x', "x' OR '1'='1", `${ID}0`]) expect(parseRoute(`/investigations/${id}`)).toEqual(OVERVIEW);
    expect(parseRoute(`/curves/${ID}`)).toEqual(OVERVIEW);
  });

  it("open each section of an investigation's menu at its own address, Summary at the investigation's", () => {
    for (const part of PARTS) {
      const route = { section: 'investigations', findingId: ID, part } as const;
      expect(routePath(route)).toBe(part === 'summary' ? `/investigations/${ID}` : `/investigations/${ID}/${part}`);
      expect(parseRoute(`/investigations/${ID}/${part}`)).toEqual({ ...route, part: part === 'summary' ? null : part });
    }
    expect(PARTS).toEqual(['summary', 'analysis', 'policies', 'tickets', 'decisions', 'related', 'explanation', 'follow-ups', 'activity']);
    for (const path of [`/investigations/${ID}/nowhere`, `/investigations/${ID}/policies/more`, `/investigations/${ID}/Policies`, `/curves/${ID}/policies`]) expect(parseRoute(path)).toEqual(OVERVIEW);
  });

  it('open an address saved while Investigations was Findings at the same place', () => {
    expect(parseRoute('/findings')).toEqual({ section: 'investigations', findingId: null, part: null });
    expect(parseRoute(`/findings/${ID}`)).toEqual({ section: 'investigations', findingId: ID, part: null });
    expect(parseRoute(`/findings/${ID}/follow-ups`)).toEqual({ section: 'investigations', findingId: ID, part: 'follow-ups' });
  });

  it('give the section under the pinned header the window less the browser, Jira and the header', () => {
    // A 1280 x 800 window with 150px of browser bars leaves 650px; Jira's bar and breadcrumbs take 96.
    expect(pinnedHeight(pageHeight({ outerHeight: 800, screenHeight: 1080, availHeight: 1040, fullScreen: false }))).toBe(554);
    // Full screen: the whole screen, no browser bars.
    expect(pinnedHeight(pageHeight({ outerHeight: 1080, screenHeight: 1080, availHeight: 1040, fullScreen: true }))).toBe(984);
    // Nothing known: a fair guess, never less than 360.
    expect(pinnedHeight(pageHeight({ outerHeight: 0, screenHeight: 0, availHeight: 0, fullScreen: false }))).toBe(604);
  });
});
