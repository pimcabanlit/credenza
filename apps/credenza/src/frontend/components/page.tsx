// The building blocks every section of the global page shares, after Qorren's (app/src/frontend/components/
// page.tsx), so the page looks like Jira's own: a section's header, cards with a quiet border on all four
// sides, figure tiles, and a name with an info icon whose hint shows on hover (docs/design-preferences.md:
// explanations go in a tooltip). UI Kit only: Jira supplies the font, the shapes and dark mode.

import React from 'react';
import { Box, Heading, Icon, Inline, Pressable, Stack, Text, Tooltip, xcss } from '@forge/react';

/** A Box takes one xcss style, not a list, so the card's look is one style. */
const card = xcss({
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderColor: 'color.border',
  borderRadius: 'radius.large',
  backgroundColor: 'elevation.surface',
});

/** A bordered card. */
export const Card = ({ children, padding = 'space.200' }: { children: React.ReactNode; padding?: 'space.0' | 'space.200' }) => (
  <Box xcss={card} padding={padding}>
    {children}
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

/** A card's heading, with its hint when it has one. */
export const CardHeading = ({ title, hint }: { title: string; hint?: string }) => {
  const heading = (
    <Heading as="h2" size="small">
      {title}
    </Heading>
  );
  return hint ? <Hinted hint={hint}>{heading}</Hinted> : heading;
};

const tile = xcss({ flexGrow: 1, width: '0px', minWidth: '180px' });

/** One figure: its label, the figure large, and an optional line under it. */
export const StatTile = ({ label, value, hint }: { label: string; value: string; hint?: string }) => (
  <Box xcss={tile}>
    <Card>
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

/** A row of tiles of equal width that wraps on a narrow page. */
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

/**
 * A section's title, with the breadcrumb above it that names the app, and on a page under a section,
 * that section as a link back. UI Kit's Breadcrumbs take an address, not a click, so the trail is built here.
 */
export const SectionTitle = ({ title, parent }: { title: string; parent?: { title: string; open: () => void } }) => (
  <Stack space="space.050">
    {parent ? (
      <Inline space="space.075" alignBlock="center">
        <Text color="color.text.subtle">Credenza</Text>
        <Text color="color.text.subtlest">/</Text>
        <LinkText onClick={parent.open}>{parent.title}</LinkText>
      </Inline>
    ) : (
      <Text color="color.text.subtle">Credenza</Text>
    )}
    <Heading as="h1" size="large">
      {title}
    </Heading>
  </Stack>
);
