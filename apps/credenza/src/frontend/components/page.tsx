// The building blocks every section of the global page shares, after Qorren's (app/src/frontend/components/
// page.tsx), so the page looks like Jira's own: a section's header, cards with a quiet border on all four
// sides, figure tiles, and a name with an info icon whose hint shows on hover (docs/design-preferences.md:
// explanations go in a tooltip). UI Kit only: Jira supplies the font, the shapes and dark mode.

import React from 'react';
import { Box, Heading, Icon, Inline, Lozenge, Pressable, Stack, Text, Tooltip, xcss } from '@forge/react';
import { EVIDENCE, type EvidenceLevel } from '../workspace-text';

/** A Box takes one xcss style, not a list, so each look of the card is one style. */
const cardStyle = {
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderColor: 'color.border',
  borderRadius: 'radius.large',
  backgroundColor: 'elevation.surface',
} as const;
const card = xcss(cardStyle);
/** As tall as the column it is in. A row set to stretch makes every column as tall as the tallest. */
const cardFill = xcss({ ...cardStyle, height: '100%' });

/**
 * A bordered card. With fill, it is as tall as its column, so cards side by side in a row that stretches
 * end on one line (docs/design-preferences.md, "Cards and separation").
 */
export const Card = ({ children, padding = 'space.200', fill = false }: { children: React.ReactNode; padding?: 'space.0' | 'space.150' | 'space.200'; fill?: boolean }) => (
  <Box xcss={fill ? cardFill : card} padding={padding}>
    {children}
  </Box>
);

/**
 * A Text in a Box of its own. UI Kit spaces a Text 12px from an earlier one in the same group, as it spaces
 * paragraphs, so beside a lozenge, a name or a slash it sits 12px out of line. In a Box of its own it is the
 * first, and keeps its line.
 */
export const BoxedText = (props: React.ComponentProps<typeof Text>) => (
  <Box>
    <Text {...props} />
  </Box>
);

/** A name followed by an info icon; the hint shows when the pointer is on either. */
export const Hinted = ({ hint, children }: { hint: string; children: React.ReactNode }) => (
  <Tooltip content={hint}>
    <Inline space="space.050" alignBlock="center">
      {children}
      <Icon glyph="info" label="" size="small" primaryColor="color.icon.subtle" />
    </Inline>
  </Tooltip>
);

/**
 * How far a card's content can be relied on: one of the four evidence levels (docs/build-plan.md), as a
 * lozenge whose meaning shows on hover. `hint` replaces the level's own words where a card needs its own.
 */
export const Evidence = ({ level, hint }: { level: EvidenceLevel; hint?: string }) => (
  <Tooltip content={hint ?? EVIDENCE[level].hint}>
    <Lozenge appearance={EVIDENCE[level].appearance}>{EVIDENCE[level].text}</Lozenge>
  </Tooltip>
);

/** A card's heading, with its hint when it has one, and its evidence level at the card's right edge. */
export const CardHeading = ({ title, hint, level, levelHint }: { title: string; hint?: string; level?: EvidenceLevel; levelHint?: string }) => {
  const heading = (
    <Heading as="h2" size="small">
      {title}
    </Heading>
  );
  const named = hint ? <Hinted hint={hint}>{heading}</Hinted> : heading;
  if (!level) return named;
  return (
    <Inline space="space.200" spread="space-between" alignBlock="center">
      {named}
      <Evidence level={level} hint={levelHint} />
    </Inline>
  );
};

const tile = xcss({ flexGrow: 1, width: '0px', minWidth: '180px' });

/** One figure: its label, the figure large, and an optional line under it. */
export const StatTile = ({ label, value, hint }: { label: string; value: string; hint?: string }) => (
  <Box xcss={tile}>
    <Card fill>
      <Stack space="space.050">
        <Text size="small" weight="medium" color="color.text.subtle">
          {label}
        </Text>
        <Heading as="h3" size="large">
          {value}
        </Heading>
        {hint ? (
          <Text size="small" color="color.text.subtlest">
            {hint}
          </Text>
        ) : null}
      </Stack>
    </Card>
  </Box>
);

/** A row of tiles of equal width and height that wraps on a narrow page. */
export const Tiles = ({ children }: { children: React.ReactNode }) => (
  <Inline space="space.200" rowSpace="space.200" shouldWrap alignBlock="stretch">
    {children}
  </Inline>
);

const link = xcss({
  backgroundColor: 'color.background.neutral.subtle',
  padding: 'space.0',
  textAlign: 'left',
  ':hover': { textDecoration: 'underline' },
});

/** Text that opens another part of the page, in the link colour (docs/design-preferences.md). */
export const LinkText = ({ onClick, children, weight }: { onClick: () => void; children: string; weight?: 'regular' | 'medium' | 'bold' }) => (
  <Pressable xcss={link} onClick={onClick}>
    <Text color="color.link" weight={weight}>
      {children}
    </Text>
  </Pressable>
);

/** The trail above a page under a section: the app's name, then that section as a link back. UI Kit's Breadcrumbs take an address, not a click, so the trail is built here. */
export const Crumbs = ({ parent }: { parent: { title: string; open: () => void } }) => (
  <Inline space="space.075" alignBlock="center">
    <Text color="color.text.subtle">Credenza</Text>
    <BoxedText color="color.text.subtlest">/</BoxedText>
    <LinkText onClick={parent.open}>{parent.title}</LinkText>
  </Inline>
);

/** A section's title, with the breadcrumb above it that names the app, and on a page under a section, that section as a link back. */
export const SectionTitle = ({ title, parent }: { title: string; parent?: { title: string; open: () => void } }) => (
  <Stack space="space.050">
    {parent ? <Crumbs parent={parent} /> : <Text color="color.text.subtle">Credenza</Text>}
    <Heading as="h1" size="large">
      {title}
    </Heading>
  </Stack>
);

/** A value under its label, as the Summary's facts are set. */
export const Fact = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <Stack space="space.025">
    <Text size="small" weight="medium" color="color.text.subtle">
      {label}
    </Text>
    {children}
  </Stack>
);
