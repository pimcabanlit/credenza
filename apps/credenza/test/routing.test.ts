// The global page's sections: the routes the app reads match the sidebar the manifest declares, in the
// same order; a finding opens under Findings at its id; and any other address opens the overview.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { parseRoute, routePath, ROUTES, routeTitle } from '../src/frontend/routing';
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

describe("the global page's sections", () => {
  it("are the manifest's sidebar, one section of four pages, each named as the page names it", () => {
    expect(globalPage!.layout).toBe('basic');
    expect(globalPage!.sections.map((s) => s.header)).toEqual(['Investigate']);
    const pages = globalPage!.sections.flatMap((s) => s.pages);
    expect(pages.map((p) => p.route)).toEqual([...ROUTES]);
    for (const p of pages) expect(routeTitle(p.route as (typeof ROUTES)[number])).toBe(p.title);
  });

  it('read the address after the app, and open the overview for anything else', () => {
    for (const section of ROUTES) expect(parseRoute(routePath(section))).toEqual({ section, findingId: null });
    expect(parseRoute('/drivers/')).toEqual({ section: 'drivers', findingId: null });
    expect(parseRoute('/curves?x=1')).toEqual({ section: 'curves', findingId: null });
    expect(parseRoute('/findings')).toEqual({ section: 'findings', findingId: null });
    for (const path of ['', undefined, '/drivers/extra', '/nowhere', '/findings/a/b']) expect(parseRoute(path)).toEqual({ section: 'overview', findingId: null });
  });

  it('open a finding under Findings at its id, and nothing else there', () => {
    const route = { section: 'findings', findingId: ID } as const;
    expect(routePath(route)).toBe(`/findings/${ID}`);
    expect(parseRoute(routePath(route))).toEqual(route);
    expect(parseRoute(`/findings/${ID}?from=list`)).toEqual(route);
    // Only a lower-case UUID: anything else is not a finding's address.
    for (const id of [ID.toUpperCase(), 'x', "x' OR '1'='1", `${ID}0`]) expect(parseRoute(`/findings/${id}`)).toEqual({ section: 'overview', findingId: null });
    expect(parseRoute(`/curves/${ID}`)).toEqual({ section: 'overview', findingId: null });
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
