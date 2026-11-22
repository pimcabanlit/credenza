# Data sources and licensing

Credenza ships **synthetic data only**. The public datasets below shaped the
schema (field names, code lists, the origination-plus-monthly-panel layout).
None of their rows are included, and none are used to fit the generator except
Bondora, as described.

| Source | Used for | May we use the data? |
|---|---|---|
| [Freddie Mac Single-Family Loan-Level Dataset](https://freddiemac.com/research/datasets/sf-loanlevel-dataset) ([terms](https://capitalmarkets.freddiemac.com/crt/docs/pdfs/fre_terms_conditions_sflld.pdf), [user guide](https://www.freddiemac.com/fmac-resources/research/pdf/general_user_guide_july_2026.pdf)) | Layout of the origination and monthly performance files, zero balance codes, removal and sale-proceeds fields | **Structure only.** The terms restrict redistribution and products derived from the data, so no Freddie Mac values, not even summary statistics, go into this repository. |
| [Fannie Mae Single-Family Loan Performance Data](https://capitalmarkets.fanniemae.com/credit-risk-transfer/single-family-credit-risk-transfer/fannie-mae-single-family-loan-performance-data) | Confirms the same layout | **Structure only**, for the same reason. |
| [Bondora peer-to-peer lending data on IEEE DataPort](https://ieee-dataport.org/open-access/bondora-peer-peer-lending-data) | Consumer-loan fields (rating, PD, income verification, recoveries, recovery stage); future calibration of the generator | **Yes, with attribution.** The IEEE DataPort copy is released under CC BY 4.0. |
| EU Commission Delegated Regulation (EU) 2020/1225, Annex VI (consumer loan template) | Code lists for income verification (CMRL18), channel (CMRL24), account status (CMRL55) and default reason (CMRL56) | Public regulation; codes reused as identifiers. |
| [Microsoft loan credit-risk and default modelling architecture](https://web.archive.org/web/2024/https://learn.microsoft.com/en-us/azure/architecture/example-scenario/ai/loan-credit-risk-analyzer-default-modeling) (archived) | Reference for the ingest, store, model and serve split | Ideas only, no code or text reused. |

## Calibration

The parameters in
[`generator/config.ts`](../packages/core/src/generator/config.ts) are
placeholders chosen to give plausible unsecured consumer-loan curves. If they
are calibrated, it will be to Bondora only, and the README will carry the
attribution:

> Contains information derived from the Bondora peer-to-peer lending dataset,
> published on IEEE DataPort under CC BY 4.0.

## What is never used

- Freddie Mac or Fannie Mae values, statistics or fitted parameters.
- Any data, parameter or code from a current or past employer.
- Any protected attribute (age, sex, religion, ethnicity and the like). The
  data model has no field for one, and the drill-down dimensions are listed in
  `SEGMENT_DIMENSIONS`.
