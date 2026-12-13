# Sample datasets

Small FOCUS datasets for trying FOCUS Lens and for testing it. `scripts/lens.sh samples` copies them into `data/` and
starts the app. `scripts/lens.sh demo` does the same and also downloads the large official sample.

| Dataset | Files | FOCUS | Rows | What it is | Source | Licence |
|---|---|---|---|---|---|---|
| `microsoft-ea-demo-1.0` | 1 | 1.0 | 135,272 | A real export from Microsoft's Enterprise Agreement demo account | [microsoft/finops-toolkit](https://github.com/microsoft/finops-toolkit/tree/dev/src/open-data/dataset-examples), `EA-Cost-FOCUS_1.0.csv` | MIT (see `LICENSE` in the folder) |
| `focus-1.2-synthetic` | 3 | 1.2 | 3 × 1,000 | Synthetic AWS, Azure and Google Cloud charges | [FOCUS-Sample-Data pull request #7](https://github.com/FinOps-Open-Cost-and-Usage-Spec/FOCUS-Sample-Data/pull/7) by guymano | CC BY 4.0 |
| `focus-1.3-synthetic` | 4 | 1.3 | 3 × 1,000 + 21 | The same for FOCUS 1.3, plus one Contract Commitment file | Same pull request | CC BY 4.0 |
| `focus-demo-unified` | 1 | 1.2 | 105 | Four providers merged by a third-party converter, in two currencies | [masha-vasilieva/focus-demo](https://github.com/masha-vasilieva/focus-demo), `unified_focus.parquet` | MIT (see `LICENSE` in the folder) |

The large official sample (FOCUS 1.0, 5.5 million rows, 214 MB) is too big for the repository. It is published as the
[demo-data-v1 release](https://github.com/VarunOjha/focus-lens/releases/tag/demo-data-v1).

## What each one shows

| Dataset | Worth looking at |
|---|---|
| `microsoft-ea-demo-1.0` | Precise `EffectiveCost`, so the Rates segment is reliable; many `x_` custom columns |
| `focus-1.2-synthetic` | A dataset made of one file per provider; passes almost every check |
| `focus-1.3-synthetic` | FOCUS 1.3 columns; the Contract Commitment file is recognised and set aside |
| `focus-demo-unified` | Real-world mess: `Tags` that are not objects, values outside allowed lists, two currencies |

## How the files were made

The CSV sources were converted to Parquet with DuckDB. Columns the specification types as text were kept as text, so
identifiers such as `BillingAccountId` stay strings. Nothing else was changed: no rows or values were added, removed or
edited. `focus-demo-unified` is the original Parquet file, unmodified.
