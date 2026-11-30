// The global page's sections: the routes the app reads match the sidebar the manifest declares, in the
// same order, and any other address opens the overview.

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

describe("the global page's sections", () => {
  it("are the manifest's sidebar, one section of three pages, each named as the page names it", () => {
    expect(globalPage!.layout).toBe('basic');
    expect(globalPage!.sections.map((s) => s.header)).toEqual(['Investigate']);
    const pages = globalPage!.sections.flatMap((s) => s.pages);
    expect(pages.map((p) => p.route)).toEqual([...ROUTES]);
    for (const p of pages) expect(routeTitle(p.route as (typeof ROUTES)[number])).toBe(p.title);
  });

  it('read the address after the app, and open the overview for anything else', () => {
    for (const route of ROUTES) expect(parseRoute(routePath(route))).toBe(route);
    expect(parseRoute('/drivers/')).toBe('drivers');
    expect(parseRoute('/curves?x=1')).toBe('curves');
    expect(parseRoute('')).toBe('overview');
    expect(parseRoute(undefined)).toBe('overview');
    expect(parseRoute('/drivers/extra')).toBe('overview');
    expect(parseRoute('/findings')).toBe('overview');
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
