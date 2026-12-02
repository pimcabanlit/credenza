// A side menu for the sections of one investigation, taken from Qorren (app/src/frontend/components/
// disruptions/SectionNav.tsx) and styled like Jira's sidebar: each group is a row with a chevron that folds
// it away, its sections sit indented under it with an icon each, a count badge where a section has a count,
// the open section highlighted, and a button that hides the menu so the tables get the whole width. A
// folded group opens again when one of its sections is opened from elsewhere (such as the Summary's next
// step). The header (the title and the main button) sits beside the menu, above the open section. UI Kit's
// Sidebar is for an app's routed pages, so this is built from Pressable rows. A section is drawn once it
// has been opened and is then only hidden, so it keeps its state and doesn't load again.
// The menu, the title and the button stay put while the section scrolls: UI Kit allows no sticky position,
// so the menu and each section get a height (pinned-height.ts) and scroll on their own. A section opens at
// its top, and keeps where it was scrolled to when the person comes back to it.

import React, { useState } from 'react';
import { Badge, Box, Button, Icon, Inline, Pressable, Stack, Text, xcss } from '@forge/react';
import { useSectionHeight } from '../useSectionHeight';

export type NavIcon = React.ComponentProps<typeof Icon>['glyph'];

export interface NavSection<K extends string> {
  key: K;
  label: string;
  /** Shown as a badge next to the label, such as the number of exception tickets. */
  count?: number;
  /** Shown before the label, as in Jira's sidebar. */
  icon?: NavIcon;
  content: React.ReactNode;
}

export interface NavGroup<K extends string> {
  heading: string;
  sections: Array<NavSection<K>>;
}

/** The title and the button (32px) and the space under them (16px), above the open section. */
const HEADER = 48;

const menu = (height: number) =>
  xcss({
    maxHeight: `${height}px`,
    overflowY: 'auto',
    width: '248px',
    minWidth: '248px',
    paddingInlineEnd: 'space.200',
    borderInlineEndWidth: 'border.width',
    borderRightStyle: 'solid',
    borderInlineEndColor: 'color.border',
  });

const row = xcss({
  width: '100%',
  borderRadius: 'radius.small',
  textAlign: 'left',
  backgroundColor: 'color.background.neutral.subtle',
  ':hover': { backgroundColor: 'color.background.neutral.subtle.hovered' },
});

const rowSelected = xcss({
  width: '100%',
  borderRadius: 'radius.small',
  textAlign: 'left',
  backgroundColor: 'color.background.selected',
  ':hover': { backgroundColor: 'color.background.selected.hovered' },
});

/** The open section takes the rest of the width, and may shrink below its tables' natural width. */
const body = xcss({ flexGrow: 1, minWidth: '0' });
const pinned = (height: number) => xcss({ maxHeight: `${height}px`, overflowY: 'auto', overflowX: 'hidden' });
const pinnedBody = (height: number) => xcss({ flexGrow: 1, minWidth: '0', maxHeight: `${height}px`, overflowY: 'auto' });
const hidden = xcss({ display: 'none' });

interface Props<K extends string> {
  groups: Array<NavGroup<K>>;
  selected: K;
  onSelect: (key: K) => void;
  /** Shown above whichever section is open: the page's title and main button. */
  header?: React.ReactNode;
  /** Shown at the top of the open section, inside what scrolls: a notice the header has no room for. */
  notice?: React.ReactNode;
  /** What is above the menu besides Jira's bar and the breadcrumbs, in pixels. */
  above?: number;
}

export function SectionNav<K extends string>({ groups, selected, onSelect, header, notice, above = 0 }: Props<K>) {
  const [open, setOpen] = useState(true);
  // Follows the window: going full screen, leaving it, or resizing the window changes the space there is.
  const height = useSectionHeight(above);
  const [visited, setVisited] = useState<ReadonlySet<K>>(() => new Set([selected]));
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set());
  const [shown, setShown] = useState(selected);
  // Opening a section adds it to the ones drawn and unfolds its group; state updates during render, so
  // they apply at once.
  if (!visited.has(selected)) setVisited(new Set([...visited, selected]));
  if (shown !== selected) {
    setShown(selected);
    const group = groups.find((g) => g.sections.some((s) => s.key === selected));
    if (group && folded.has(group.heading)) setFolded(new Set([...folded].filter((h) => h !== group.heading)));
  }
  const toggle = (heading: string) => setFolded(folded.has(heading) ? new Set([...folded].filter((h) => h !== heading)) : new Set([...folded, heading]));
  const sections = groups.flatMap((g) => g.sections);
  const current = sections.find((s) => s.key === selected);

  const content = (
    <Box xcss={open ? pinnedBody(height) : body}>
      <Stack space="space.200">
        {header ?? null}
        {/* Each section scrolls on its own, so one opens at its top and keeps its place when the person comes back. */}
        {sections
          .filter((s) => s.key === selected || visited.has(s.key))
          .map((s) => (
            <Box key={s.key} xcss={s.key !== selected ? hidden : open && header ? pinned(height - HEADER) : undefined}>
              {s.key === selected && notice ? (
                <Stack space="space.200">
                  {notice}
                  {s.content}
                </Stack>
              ) : (
                s.content
              )}
            </Box>
          ))}
      </Stack>
    </Box>
  );

  if (!open) {
    return (
      <Stack space="space.100">
        <Box>
          <Button appearance="subtle" spacing="compact" iconBefore="chevron-right" onClick={() => setOpen(true)}>
            {current ? `Show menu · ${current.label}${current.count === undefined ? '' : ` (${current.count})`}` : 'Show menu'}
          </Button>
        </Box>
        {content}
      </Stack>
    );
  }

  return (
    <Inline space="space.300" alignBlock="start">
      <Box xcss={menu(height)}>
        <Stack space="space.200">
          {groups.map((group) => {
            const unfolded = !folded.has(group.heading);
            return (
              <Stack key={group.heading} space="space.025">
                <Pressable testId="credenza-section-group" xcss={row} paddingInline="space.100" paddingBlock="space.075" onClick={() => toggle(group.heading)}>
                  <Inline space="space.100" alignBlock="center">
                    <Icon glyph={unfolded ? 'chevron-down' : 'chevron-right'} label={unfolded ? `Fold ${group.heading}` : `Unfold ${group.heading}`} size="small" color="color.text.subtle" />
                    <Text weight="bold">{group.heading}</Text>
                  </Inline>
                </Pressable>
                {unfolded
                  ? group.sections.map((s) => (
                      <Box key={s.key} paddingInlineStart="space.300">
                        <Pressable testId="credenza-section-row" xcss={s.key === selected ? rowSelected : row} paddingInline="space.100" paddingBlock="space.075" onClick={() => onSelect(s.key)}>
                          <Inline spread="space-between" alignBlock="center" space="space.100">
                            <Inline space="space.100" alignBlock="center">
                              {s.icon ? <Icon glyph={s.icon} label="" size="small" color={s.key === selected ? 'color.text.selected' : 'color.text.subtle'} /> : null}
                              <Text weight={s.key === selected ? 'medium' : 'regular'} color={s.key === selected ? 'color.text.selected' : 'color.text'}>
                                {s.label}
                              </Text>
                            </Inline>
                            {s.count === undefined ? null : <Badge appearance={s.key === selected ? 'primary' : 'default'}>{s.count}</Badge>}
                          </Inline>
                        </Pressable>
                      </Box>
                    ))
                  : null}
              </Stack>
            );
          })}
          <Box>
            <Button appearance="subtle" spacing="compact" iconBefore="chevron-left" onClick={() => setOpen(false)}>
              Hide menu
            </Button>
          </Box>
        </Stack>
      </Box>
      {content}
    </Inline>
  );
}
