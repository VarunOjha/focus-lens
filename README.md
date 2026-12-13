# FOCUS Lens

Put a folder of [FOCUS](https://focus.finops.org/) Parquet files in `data/`, run one command, and explore your cloud costs on localhost.
The only thing you need installed is Docker.

FOCUS Lens checks each file against the FOCUS specification, loads it into a Postgres database inside the container, and
serves a dashboard that also tells you which of its own numbers the data can support. It runs entirely on fixed rules:
no AI service is involved at any point.

![Walkthrough: datasets, spend, breakdown, anomalies, a caution explained, data health](docs/walkthrough.gif)

## Quick start

Try it with the sample datasets that ship in the repository:

```bash
git clone https://github.com/VarunOjha/focus-lens && cd focus-lens
scripts/lens.sh samples          # Windows PowerShell: scripts\lens.ps1 samples
```

`scripts/lens.sh demo` does the same and also downloads the official FOCUS sample (214 MB, 5.5 million rows).

Or use your own FOCUS exports:

```bash
mkdir data/my-company && cp /path/to/your/*.parquet data/my-company/
scripts/lens.sh start
```

Open http://localhost:8642. The first start builds the image, which takes a few minutes. Files are validated and loaded in
the background; the page shows progress per file.

## Datasets

A dataset is a folder inside `data/`, and it holds every Parquet file below that folder. The folder name is the dataset name.
A Parquet file placed directly in `data/` is a dataset of its own, named after the file.

```
data/
  my-company/            <- dataset "my-company"
    aws-2024-09.parquet
    azure-2024-09.parquet
  one-off-export.parquet <- dataset "one-off-export"
```

Each file is checked and loaded on its own, and the home page shows when each one was processed. A file whose content has
not changed is never processed again; adding a file to a dataset loads only that file.

| Command | What it does |
|---|---|
| `start` | Build the image if needed and start |
| `stop` | Stop; loaded data is kept |
| `restart` | Stop, then start |
| `rebuild` | Rebuild the image from source, then start |
| `status` | Show whether it is running, and each file's state and processing time |
| `logs` | Follow the application log |
| `reset` | Delete all loaded data so every file loads again |
| `samples` | Copy the bundled sample datasets into `data/`, then start |
| `demo` | Like `samples`, and also download the large FOCUS sample (214 MB) |
| `test` | Run the backend tests inside the image |

The scripts check for what they need (a container runtime that is running, the data folder, a free port) and say what is
missing. Podman works in place of Docker.

| Setting | Default | Meaning |
|---|---|---|
| `LENS_PORT` | `8642` | Port on localhost |
| `LENS_DATA_DIR` | `./data` | Folder holding your datasets |
| `LENS_RUNTIME` | auto | `docker` or `podman` |

## What happens to a file

| Step | Detail |
|---|---|
| Discover | Every `*.parquet` in the data folder is registered under its dataset. On each start (or **Rescan folder**) new and changed files load, deleted files are dropped. Unchanged files (same checksum) are not reloaded. |
| Detect version | The newest of FOCUS 1.0, 1.2 and 1.3 for which the file has at least half of the columns that version added. A file with only one or two newer columns keeps the older version. |
| Core check | Seven columns must exist and be usable: `ChargePeriodStart`, `ChargePeriodEnd`, `BilledCost`, `BillingCurrency`, `ProviderName`, `ServiceName`, `ChargeCategory`. A file that fails is **rejected** and not loaded; its issues are still shown. |
| Conformance checks | Every column of the detected version: presence, data type, nulls, allowed values, and value format. Formats are regular expressions in `backend/lens/rules/formats.json`, for example `^[A-Z]{3}$` for `BillingCurrency`. |
| Trust checks | Data that conforms but would mislead: `EffectiveCost` rounded to whole units, `ListCost` that does not equal unit price × quantity, days with no rows, too little history, mixed currencies, identical rows. |
| Load | All rows go to a Postgres table `raw.f<id>_<name>`. Daily rollups, tag and resource rollups and anomalies go to the `lens` schema. |

Every issue is stored in `lens.issues` and shown in the **Data health** segment with a line saying what conformant data
would contain. Each issue names the dashboard areas it weakens, so the other segments show a caution where a number rests
on unreliable data.

## The dashboard

The home page lists every dataset with its files. Click a dataset to open its dashboard. When two or more datasets are
loaded, an extra row opens one dashboard across all of them.

![Home page listing datasets and their files](docs/screenshots/home.png)

| Segment | Question it answers |
|---|---|
| Pulse | What did we spend, and is it rising? |
| Breakdown | Where did the money go: service, region, sub-account, charge and pricing category? |
| Owners | Who spent it: sub-accounts, tag coverage, cost by tag, costliest resources? |
| Rates | Are we paying a good price: list to effective cost, savings rate, commitment utilization? |
| Anomalies | What changed unexpectedly? |
| Data health | Can I trust these numbers? |

Filters apply across segments: provider, cost metric (billed, effective, list), currency and date range (7D, 30D, 180D, all,
or any two dates). The date pickers are limited to the days the dataset actually covers, and preset ranges count back from
its last day, not from today.

On every chart, the legend entries and the tick boxes beside rows switch a series on or off, with **All** and **None**
shortcuts. Long lists are split into numbered pages.

**Anomalies.** For each provider, service and sub-account, a day's usage cost is compared with the median of its previous 14
days. A day is flagged when it sits more than 3.5 robust deviations from that median and the difference is at least 2% of the
provider's typical daily spend. A slice needs 7 days of history.

**Themes.** Paper, Ink, Slate, Terminal and High contrast, from the picker in the header.

**Region ids.** Press Alt+R to outline every region with a stable id such as `PU-06`, which makes it easy to say exactly
which part of the screen you mean.

| | |
|---|---|
| ![Data health](docs/screenshots/health.png) | ![Anomalies, Ink theme](docs/screenshots/anomalies.png) |

## How it is built

One container image holds everything.

| Part | Technology | Where |
|---|---|---|
| Loader | Python, DuckDB (reads Parquet, runs the checks, builds rollups) | `backend/lens/loader/` |
| Database | PostgreSQL 17, data kept in the `focus-lens-pgdata` volume | `backend/lens/schema.sql` |
| API | FastAPI | `backend/lens/api/` |
| UI | React, TypeScript, Tailwind, hand-built SVG charts | `frontend/src/` |
| FOCUS rules | One JSON file per version, generated from the specification | `backend/lens/rules/` |

To support another FOCUS version, generate its rule file with `backend/tools/build_rules.py` and add the version to
`SUPPORTED_VERSIONS` in `backend/lens/config.py`.

The database is reachable only inside the container. To query it yourself:

```bash
docker exec -it focus-lens psql -U lens -d lens
```

## Development

```bash
scripts/lens.sh rebuild   # rebuild the image after changing code, then start
scripts/lens.sh test      # backend tests (pytest, inside the image)
```

For UI work with hot reload, start the app as usual, then run the Vite dev server against it:

```bash
cd frontend && npm ci
LENS_API=http://localhost:8642 npm run dev
```

Changing the checks or the tables? Raise `SCHEMA_VERSION` in `backend/lens/db.py` so every file is validated and loaded again.

## Limits

| Limit | Detail |
|---|---|
| FOCUS versions | 1.0, 1.2 and 1.3. Newer files load, but are checked against 1.3. |
| Dataset types | Cost and Usage only. A FOCUS 1.3 Contract Commitment file is recognised and set aside. |
| Conformance | The checks cover column-level rules. This is not the official [FOCUS Validator](https://github.com/finopsfoundation/focus_validator) and does not certify conformance. |
| Currencies | Costs are never converted or added across currencies; pick one in the filter bar. |
| Multi-day charges | A charge is counted on the day its charge period starts. |
| Resources and tags | The 300 costliest resources and the 200 largest values per tag key are kept per file. |
| Overlapping files | Two files holding the same charges are counted twice; the combined dashboard warns when providers and dates overlap. |
| Windows | `scripts/lens.ps1` mirrors `lens.sh` but has not yet been run on Windows. |

## Sample data

Four small datasets ship in [`samples/`](samples/README.md): a real Microsoft demo export, synthetic FOCUS 1.2 and 1.3
files for three providers, and a deliberately messy merged file. Their sources and licences are listed there.


The screenshots use the [FOCUS Sample Data](https://github.com/FinOps-Open-Cost-and-Usage-Spec/FOCUS-Sample-Data) (FOCUS 1.0),
published by the FinOps Foundation under CC BY 4.0, converted from CSV to a single Parquet file. The `demo` command
downloads that file from this repository's [demo-data-v1 release](https://github.com/VarunOjha/focus-lens/releases/tag/demo-data-v1). FOCUS Lens flags that
file's own quirks, including `EffectiveCost` rounded to whole dollars for AWS and Oracle.

## License

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

FOCUS Lens is an independent project. It is not affiliated with or endorsed by the FinOps Foundation or the Linux Foundation.
FOCUS™ is a trademark of its owner.
