import { useState } from "react";

import { CoverageStrip } from "../charts/small";
import { Select, usePaged } from "../components/controls";
import { Async, Empty, Meter, Panel, SeverityPill, Stat } from "../components/ui";
import { datasetQuery, useApi, type ColumnReport, type DatasetFile, type Issue, type ProviderSummary, type Severity } from "../lib/api";
import { bytes, count, day, daysBetween, moment, percent } from "../lib/format";

interface HealthFile extends DatasetFile {
  columns: ColumnReport[];
  table_name: string | null;
  providers: ProviderSummary[];
  checks_total: number | null;
  checks_passed: number | null;
}

const ISSUES_PER_PAGE = 8;

interface HealthData {
  files: HealthFile[];
  issues: Issue[];
  coverage: { file_id: number; provider: string; day: string; rows: number }[];
}

const AREAS = [
  { id: "pulse", label: "Pulse" },
  { id: "breakdown", label: "Breakdown" },
  { id: "owners", label: "Owners" },
  { id: "rates", label: "Rates" },
  { id: "anomalies", label: "Anomalies" },
  { id: "effective", label: "Effective cost" },
];
const LEVELS = ["mandatory", "recommended", "conditional"];
const COLUMN_STYLE = {
  ok: "border-hair text-ink",
  issue: "border-warn text-warn",
  missing: "border-dashed border-line text-faint",
};

export function FileHealth({ dataset }: { dataset: string | null }) {
  const state = useApi<HealthData>(`file-health?${datasetQuery(dataset)}`);
  const [chosen, setChosen] = useState<number | null>(null);
  return (
    <Async state={state}>
      {(data) => {
        const file = data.files.find((f) => f.id === chosen) ?? data.files[0];
        const issues = data.issues.filter((issue) => issue.file_id === file.id);
        const tally = (severity: Severity) => issues.filter((issue) => issue.severity === severity).length;
        const score = file.checks_total ? (file.checks_passed ?? 0) / file.checks_total : 0;
        return (
          <div className="flex flex-col gap-4">
            <div data-ref="FH-01" className="flex flex-wrap items-center gap-3">
              {data.files.length > 1 ? (
                <Select label="File" value={String(file.id)} onChange={(id) => setChosen(Number(id))}
                        options={data.files.map((f) => ({ value: String(f.id), label: f.name }))} />
              ) : (
                <span className="font-mono text-[13px]">{file.name}</span>
              )}
              <span className="text-xs text-muted">
                {data.files.length} file{data.files.length === 1 ? "" : "s"} in this selection. Each file is checked on its own.
              </span>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <div data-ref="FH-02" className="card px-4 py-3">
                <div className="chrome">Checks passed</div>
                <div className="num mt-1.5 text-[26px] font-medium leading-none">{percent(score)}</div>
                <div className="mt-2 text-xs text-muted">{file.checks_passed} of {file.checks_total} against FOCUS {file.focus_version}</div>
                <div className="mt-2"><Meter share={score} tone={tally("blocker") ? "danger" : tally("error") ? "warn" : "good"} /></div>
              </div>
              <Stat id="FH-03" label="Issues" value={count(tally("blocker") + tally("error") + tally("warning"))}
                    note={`Errors ${tally("blocker") + tally("error")} · warnings ${tally("warning")} · notes ${tally("info")}`}
                    tone={tally("blocker") + tally("error") ? "danger" : undefined} />
              <Stat id="FH-04" label="Rows" value={count(file.row_count)} note={`${bytes(file.size_bytes)} Parquet`} />
              <Stat id="FH-05" label={file.status === "ready" ? "Processed" : "Not loaded"}
                    value={file.status === "ready" ? `${(file.load_seconds ?? 0).toFixed(1)} s` : "–"}
                    note={file.status === "ready" ? `${file.loaded_at ? moment(file.loaded_at) : ""} · table raw.${file.table_name}` : file.error ?? ""}
                    tone={file.status === "ready" ? undefined : "danger"} />
            </div>

            {file.status === "ready" && <Readiness issues={issues} />}

            <Panel id="FH-07" title="Issues" question="Conformance issues compare the file with the FOCUS specification. Trust issues are data that conforms but would mislead.">
              {issues.length ? <IssueList key={file.id} issues={issues} /> : <Empty title="No issues found" />}
            </Panel>

            <Panel id="FH-08" title="Columns" question={`Every FOCUS ${file.focus_version} column: present, present with an issue, or missing.`}>
              <div className="flex flex-col gap-4">
                {LEVELS.map((level) => {
                  const columns = file.columns.filter((column) => column.level === level);
                  return columns.length ? (
                    <div key={level}>
                      <div className="chrome mb-2">{level} · {columns.filter((c) => c.present).length} of {columns.length} present</div>
                      <div className="flex flex-wrap gap-1.5">
                        {columns.map((column) => (
                          <span key={column.name} className={`rounded-sm border px-2 py-1 font-mono text-[11px] ${COLUMN_STYLE[column.status]}`}
                                title={column.present ? `${column.type} · ${percent(column.null_share, 1)} null` : "Missing from the file"}>
                            {column.name}
                            {column.present && column.null_share === 1 && <span className="ml-1 text-faint">empty</span>}
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : null;
                })}
              </div>
            </Panel>

            {file.status === "ready" && file.period_start && file.period_end && (
              <Panel id="FH-09" title="Time coverage" question="One cell per day. Filled cells have charges; darker cells have more rows.">
                <CoverageStrip
                  days={daysBetween(file.period_start, file.period_end)}
                  rows={file.providers.map((provider) => ({
                    label: provider.name,
                    counts: Object.fromEntries(
                      data.coverage.filter((c) => c.file_id === file.id && c.provider === provider.name).map((c) => [c.day, c.rows]),
                    ),
                  }))}
                  describe={(d, rows) => `${day(d, true)}: ${rows ? `${count(rows)} rows` : "no rows"}`}
                />
                <p className="mt-3 text-xs text-muted">{day(file.period_start, true)} to {day(file.period_end, true)}</p>
              </Panel>
            )}
          </div>
        );
      }}
    </Async>
  );
}

/** Which dashboard areas the file's issues weaken, so a reader knows what to trust before opening them. */
function Readiness({ issues }: { issues: Issue[] }) {
  return (
    <Panel id="FH-06" title="What this file supports" question="Each dashboard area, and whether an issue in this file weakens it.">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {AREAS.map((area) => {
          const hits = issues.filter((issue) => issue.affects.includes(area.id));
          const serious = hits.filter((issue) => issue.severity === "error" || issue.severity === "warning");
          return (
            <div key={area.id} className="rounded-sm border border-hair px-3 py-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-medium">{area.label}</span>
                <span className={`chip ${serious.length ? "border-warn text-warn" : hits.length ? "" : "border-good text-good"}`}>
                  {serious.length ? "Use with care" : hits.length ? "Limited" : "Reliable"}
                </span>
              </div>
              <p className="mt-1.5 text-xs text-muted">
                {hits.length ? [...new Set(hits.map((issue) => issue.title + (issue.provider ? ` (${issue.provider})` : "")))].join("; ") : "No issue affects this area."}
              </p>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

function IssueList({ issues }: { issues: Issue[] }) {
  const page = usePaged(issues, ISSUES_PER_PAGE);
  return (
    <>
      <ul className="flex flex-col">
        {page.rows.map((issue) => <IssueRow key={issue.id} issue={issue} />)}
      </ul>
      {page.pager}
    </>
  );
}

function IssueRow({ issue }: { issue: Issue }) {
  const share = issue.affected_rows != null && issue.total_rows ? issue.affected_rows / issue.total_rows : null;
  return (
    <li className="grid grid-cols-[7rem_minmax(0,1fr)_9rem] gap-4 border-b border-hair py-3 last:border-0">
      <div className="flex flex-col items-start gap-1.5">
        <SeverityPill severity={issue.severity} />
        <span className="chrome">{issue.category}</span>
      </div>
      <div>
        <div className="text-[13px] font-medium">
          {issue.title}
          {issue.provider && <span className="ml-2 font-normal text-muted">{issue.provider}</span>}
        </div>
        <p className="mt-1 text-[13px] text-muted">{issue.detail}</p>
        {issue.expected && (
          <p className="mt-1.5 text-[13px]">
            <span className="chrome mr-2">Expected</span>
            {issue.expected}
          </p>
        )}
        {issue.examples.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {issue.examples.map((example, index) => (
              <span key={index} className="rounded-sm bg-well px-1.5 py-0.5 font-mono text-[11px]">
                {example.value ?? "null"}{example.rows != null && <span className="text-faint"> × {count(example.rows)}</span>}
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="text-right">
        {issue.affected_rows != null && (
          <>
            <div className="num text-[13px]">{count(issue.affected_rows)} rows</div>
            {share != null && <div className="num text-xs text-muted">{share < 0.0001 ? "under 0.01%" : percent(share, share < 0.01 ? 2 : 0)} of {issue.provider ? `${issue.provider} rows` : "file"}</div>}
          </>
        )}
      </div>
    </li>
  );
}
