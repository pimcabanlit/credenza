# Interface design preferences

Nov 30, 2026. From Pim's feedback while Qorren was built (Nov 15 to 30, 2026).

Pim wants interfaces that feel like a real product: intuitive, calm, and never overwhelming. These rules
come from about 60 pieces of feedback Pim gave while Qorren was built. Follow them for every screen,
page, diagram and video in this repo. The editable version is the
[Interface design preferences](https://claude.ai/artifact/SP6KvJpffLyA42pzTXdVzC) doc.

## Rules

**Goal**

- Build it like a real product a stranger could use without help. Intuitive, easy to follow, not overwhelming.
- Match the host platform's own design system (components, fonts, buttons, spacing, wording). Don't invent a look.

**Navigation and structure**

- Never make people scroll one long page through many sections. Use a grouped side menu or tabs, one section per view.
- Give each distinct thing its own section. Don't merge two concepts into one tab to save space.
- Order sections the way the user thinks through the task, and put the final decision last.
- Keep the menu, the page title and the main buttons fixed while the content scrolls.
- Menu group headings are larger and bold. Items under them are smaller and plain.

**Layout and spacing**

- Give text ample padding. Text must never sit close to a border or cell edge.
- Keep a description right under the label it describes. Keep a caption right next to the visual it describes.
- Cluster related fields into clear groups with even spacing.
- Use the whole screen, including full screen (F11). The main action button must be visible without scrolling.
- Fill large empty areas with something useful or illustrative, so the page looks balanced.
- Long lists show the top 5, then scroll inside their box.

**Cards and separation**

- Put separate ideas in separate cards with clear boundaries (for example, a recommendation and a comparison table; a "before" and an "after").
- Card borders are complete on all four sides, neutral, and in the platform's standard style. No coloured accent borders.
- Cards side by side are one height and end on one line. In a row of figure tiles, each label, figure, period before, change and link sits on the same line across the row, and a text beside a name, a lozenge or a slash sits on its line, not below it.
- No grey background boxes behind table cells.

**Wording**

- Plain words the user understands, not system output. "1 error, 1 warning" is not an explanation.
- Human dates and times: "Dec 9, 2026, 10 AM to 6 PM", never "2026-12-09 10:00 UTC".
- Label every value ("What happened", "Recommended option").
- Name tabs and sections after what the user is doing (Analyze, Scenario Analysis, Similar Cases, Final Approval), not after the system's internals.
- Cut anything redundant: a word already in the column header, a sentence already in a tooltip, a status that is obvious, a title repeated in a box below it.
- In overviews and diagrams, use generic words ("Purchase order", "Part"), not internal codes.

**Tables**

- Never cut words off or end them with "…". Scroll sideways rather than squeeze a column.
- Don't wrap short values onto two lines; widen the column.
- Give header rows a band, the same size on every table.
- Show clickable cells in link blue.
- Remove columns that don't help the decision.
- When adding a diagram or visual, keep the table too.

**Numbers and explanations**

- Every ranking, risk level or score gets a tooltip that explains its basis.
- Every figure can be opened to show the rows behind it, so the user can check it.
- Show change as before and after, side by side, with labels on every bar or row that moved. Make it obvious which row changed.
- State assumptions on screen.
- Frame trade-offs as "least damage", not only pass or fail.
- Sample and demo data must be realistic. No case where nothing happens or nothing changes.

**Emphasis and control**

- One primary (blue) button per view, on the action the user most needs. Don't highlight the wrong one.
- Never act on the user's behalf. A button opens a chat box ready to type; it doesn't send a prompt.

**Presentations and video**

- One focal point at a time. Grey out everything else.
- Show the static base at once, then reveal new items one by one.
- Keep every layout organised and balanced, with numbers aligned and thin dividers between rows.
- Introduce a product by name only when it first appears in the story.
- Show a still or mock-up first, before changing a video or a page.

## Tendencies to avoid

These habits came back across Qorren threads, and each cost Pim at least one round of feedback.

| Tendency | What happened in Qorren | Do this instead |
| --- | --- | --- |
| Explaining on screen | Helper sentences, a ranking-rules paragraph, "Options: computed", a question label above the options | Put the explanation in a tooltip; show status only when something is wrong |
| Saying it twice | "Option B" in a column already headed Option; the title repeated in a box; letters and dots before names | Say each thing once, where the eye looks for it |
| System language | "1 error, 1 warning", ISO dates in UTC, internal codes in overview diagrams | Plain words, human dates, generic nouns in overviews |
| Squeezing text | Headers cut with "…", a short value split over two lines | Scroll sideways or widen the column; never truncate |
| Tight or uneven spacing | Text against borders, a caption far from its visual, a big empty area, misaligned numbers | Ample padding, captions beside their visuals, balance the page, align on a grid |
| Not checking real screen sizes | Content and the approve button cut off at full screen; cards with cut side borders | Check at the user's real window and in full screen before calling it done |
| Decorative colour | A green accent border, grey cell boxes, the primary blue on the wrong button | Neutral platform styles; blue only for the main action and for links |
| Merging or splitting wrongly | Jira and Confluence in one tab; insight and comparison in one block | One idea per card or tab, with clear boundaries |
| Unrealistic examples | Idle machines, a three-week breakdown, an option where nothing changes | Busy, plausible data where every option shows a real trade-off |
| Too much at once | Everything on screen together in the video; long replies with many asks | One focal point; one step at a time |

Two smaller ones: placing a change somewhere other than where Pim meant, and doing things automatically
for the user. When a request names a place, confirm it against Pim's screenshot first.

## Working with Pim on design

- One step at a time, in plain words, assuming no prior knowledge. Don't send many asks or options at once.
- Explain where each figure came from, from data Pim can check.
- Show a still, mock-up or reply first on big changes, before building.
- Sample snips are inspiration, not something to copy, and a snip leaving something out doesn't mean it goes.
