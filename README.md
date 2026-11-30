# Credenza

Credenza is an Atlassian Forge app for credit-risk investigations. When a loan
cohort starts defaulting faster than the last one, a risk analyst has to find
out which loans are driving it, why, and who should do what about it. Today
that means a spreadsheet, a hunt through Confluence for the policy that
changed, and a Jira ticket written by hand. Credenza does the quantitative
drill-down, pulls the policy pages and past tickets that explain it, and
proposes follow-up work that a person approves before anything is created in
Jira.

It is being built for [Codegeist 2026](https://community.developer.atlassian.com/t/heads-up-developers-codegeist-2026-is-officially-open/103506).

> **Status:** early. The platform-free core (data model, synthetic data
> generator, risk metrics, drill-down and the Forge SQL schema) is built and
> tested. The Forge app is deployed to the development environment and
> installed in Jira and Confluence on the demo site. Its Forge SQL tables are
> created on install by a jobs queue, and a Jira admin loads the synthetic book
> (67,500 loans) from its admin page. The Jira page charts the cohort curves
> and finds the segments that drive a rise; the evidence and follow-ups are next.
> See [docs/forge-setup.md](docs/forge-setup.md) and
> [docs/requirements-map.md](docs/requirements-map.md).

## What is here

```
packages/core            @credenza/core: no Forge dependencies, runs anywhere Node runs
  src/types.ts           loan data model (origination, monthly performance, events)
  src/generator/         seeded synthetic portfolio with a planted policy story
  src/metrics/           CDR, observed PD12, NPL ratio, EAD, recovery rate/LGD, roll rates
  src/analysis/          rate/mix decomposition, driver ranking, greedy drill-down, cohort aggregates
  src/sql/               Forge SQL migrations, the rows built from the book, read queries
  scripts/               portfolio-summary.ts prints the headline numbers
  test/                  vitest suite (test/integration: the schema on a real TiDB)
apps/credenza            @credenza/app: the Forge app (manifest, resolvers, UI Kit page)
docs/                    data model, data sources and licensing, architecture, Forge setup,
                         requirements map
docs/forge/              draft manifest (not validated; see the file header)
```

## Quick start

Needs Node 24 or later (the Forge app runs on `nodejs24.x`).

```sh
npm ci
npm run check       # lint, typecheck and tests, including the planted-story checks
npm run summary     # generate the book and print the investigation for 2024 vs 2023
```

## The demo story

The generator books 1,500 loans a month from January 2022 to September 2025
(67,500 loans, 918,690 monthly rows) and runs each one month by month to an
October 2025 cut-off. Each origination month has its own random stream, so any
month can be generated on its own and comes out the same as in the whole book.
One thing changes along the way: underwriting policy UL-v3, effective April
2024, raised the debt-to-income cap for band C web applications from 40% to 50%
and let them through on stated income.

No default rate is hard-coded for those loans. Their extra risk comes only
from the mechanism every loan follows: a hazard multiplier for DTI above 40%
and for unverified income, which raises missed payments and roll rates and
lowers cures. With the default seed, `npm run summary` shows:

| | 2023 cohort | 2024 cohort |
|---|---|---|
| 12-month CDR, whole book | 6.21% | 7.88% |
| Band C | 5.64% | 9.93% |
| Web channel | 6.22% | 9.18% |

and the drill-down finds the path on its own:

```
channel=WEBI        6.22% -> 9.18%   explains 80% of the change
riskBand=C          5.99% -> 14.81%  explains 87% of the change
incomeVerified=NVRF 18.17% -> 27.75% explains 46% of the change
```

Each step's share is of the change left at that step: band C explains 87% of
the web channel's rise, and stated income 46% of band C web's. A share can go
above 100% when the other segments move the other way. The tests check that
the same path comes out for other seeds too, so the story is not an accident
of one random draw.

The drill-down only steps into a segment when it explains at least a quarter of
the remaining change, more than its size alone would (lift of 1.25 or more),
and beyond noise (z-score of 2 or more on loan counts). Policy version is not a
drill dimension, because its segments are periods of time; the agent reads
which policies the flagged loans were booked under and fetches those pages. No
protected attribute is in the data model at all.

## Metrics

Definitions are in [docs/data-model.md](docs/data-model.md#metrics). In short:
default means 90+ days past due or unlikely to pay. CDR is cumulative,
balance-weighted on original principal, and censored (a loan counts at month
*m* only once it has been observed for *m* months). The change between two
cohorts splits exactly into a rate effect and a mix effect per segment.

## Data

All data is synthetic. The structure follows the public loan-level datasets
(Freddie Mac, Fannie Mae, Bondora) and the EU securitisation template for
consumer loans, but no row from any of them is included or used. Calibration,
when it is done, uses only the Bondora public dataset (CC BY 4.0). See
[docs/data-sources.md](docs/data-sources.md) for the licensing reasons.

## Licence

All rights reserved. The code may be viewed and evaluated, including by the
Codegeist 2026 judges, but not used or copied without permission. See
[LICENSE](LICENSE).
