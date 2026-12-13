# FOCUS Lens

Drop FOCUS Parquet files in a folder, run one command, explore your cloud costs on localhost.
The only dependency is Docker.

> Status: concept. Nothing is built yet. Open decisions are listed at the bottom.

## How it works (as understood so far)

| Step | Who acts | What happens |
|---|---|---|
| 1 | You | Put one or more FOCUS Parquet files in `data/` |
| 2 | You | Run the start script |
| 3 | Start script | Builds and starts one Docker image that contains Postgres, the loader, the API and the UI |
| 4 | Loader | Checks each Parquet file against the FOCUS specification |
| 5 | Loader | Creates one Postgres table per valid file and fills it with the file's rows |
| 6 | UI | Lists every file; clicking one opens its insights |

## Dashboard

- Divided into segments (for example overview, allocation, rate optimization, anomalies).
- Costs across providers, with filters and date ranges: 7D, 30D, 180D, custom.
- Anomalous spending patterns are flagged.
- Visual reference: [portfolio-manager-ui](https://github.com/VarunOjha/portfolio-manager-ui)
  (cream paper, ink borders, flat offset shadows, Inter + JetBrains Mono, stable region ids such as `CU-04`).

## Not a baseline

`apps/focus-explorer/` was a learning tool for exploratory SQL. FOCUS Lens is designed from scratch;
only the FinOps knowledge behind the explorer's metrics carries over.

## Demo data

`data/processed/focus-1.0/focus_full.parquet` (FOCUS 1.0 sample, 5.49M rows) is the first test file.

## Decisions

| # | Question | Decision |
|---|---|---|
| 1 | What happens to a file that is not fully FOCUS-conformant? | **Tiered.** A small core set of columns must pass for the file to load; every other rule is scored. All issues found (per file, per rule) are stored in Postgres and shown in the UI. Segments that need missing columns are greyed out with the reason. |
| 2 | Is the unit of analysis one file, or can files be combined? | **File + workspace.** Each file keeps its own table and insights page; an "All files" view queries them together. Needs rules for overlapping rows, mixed FOCUS versions and mixed currencies. |
| 3 | What happens to loaded data when the app restarts or the folder changes? | **Persistent + sync.** Postgres data sits in a Docker volume. On start the loader compares the folder to what is loaded (name, size, checksum), loads new or changed files and drops tables for deleted ones. A reset command wipes and reloads. The UI opens immediately and shows a loading state per file. |
| 4 | Which FOCUS versions are supported? | **1.0 and 1.2.** The loader detects the version per file. Charts use a common core; version-specific segments light up when their columns exist. Rules live in per-version data files so later versions are a new rule file. Needs a 1.2 test file (synthetic). |
| 5 | How is the dashboard divided into segments? | **By question.** Pulse (what did we spend, is it rising) · Breakdown (provider, service, region) · Owners (sub-account, tags) · Rates (discounts, commitments) · Anomalies (what changed unexpectedly) · File health (can I trust these numbers). Four to six visuals per segment; FinOps capability name as a subtitle; date range and filters fixed at the top. |
| 6 | How are anomalies detected and presented? | **Rolling baseline.** Per provider × service × sub-account, each day is compared to its trailing median and spread (robust z-score) with a minimum dollar impact. Computed in SQL at load time. Ranked list by dollar impact, each opening a slice chart with the baseline band; markers on the Pulse timeline. Slices with under about two weeks of history are skipped and the UI says why. |
| 7 | What is the visual identity? | **nurav family, tuned for data, with a theme picker of about five themes.** Default keeps cream paper, ink, Inter + JetBrains Mono and the accents; hairline borders on chart cards, offset shadow only on clickable things. All colour comes from theme tokens (including the chart palette) so themes swap cleanly. Stable region ids and the Alt+R overlay carry over. |
| 8 | What is the backend stack? | **Python backend** (loader + FastAPI), React + Vite + Tailwind + TypeScript frontend. Reuse the official `focus_validator` rules for the scorecard where it supports the file's version (1.0 support unconfirmed); core load checks and data-trust checks are ours. |
| 9 | How does a first-time visitor see it working without their own data? | **Demo command.** A `demo` option on the start script downloads prepared Parquet files (GitHub release assets) into `data/` and starts the app. Files are per provider (AWS, Oracle, Microsoft, Google) plus a synthetic FOCUS 1.2 file. Sample data is CC BY 4.0: credit the FinOps Foundation. README screenshots come from this set. |
| 10 | Which licence does the project use? | **Apache-2.0** (`LICENSE` added). Build self-contained so it can become its own public repository. Check FinOps Foundation naming guidelines before publishing as "FOCUS Lens". |
| 11 | What is in the first working version? | open |

## Defaults taken (say if you disagree)

| Default | Why |
|---|---|
| 7D / 30D / 180D count back from the last charge date in the data, not from today | The sample covers September 2024; ranges relative to today would be empty |
