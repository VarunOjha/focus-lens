import { ArrowRight, FolderOpen, Layers, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";

import { Sparkline } from "../charts/small";
import { Async, Empty, Meter, SeverityPill, Spinner } from "../components/ui";
import { useApi, type FileCard } from "../lib/api";
import { bytes, count, day, money } from "../lib/format";
import { viewHref } from "../lib/route";

interface FilesResponse {
  files: FileCard[];
  loading: boolean;
  data_dir: string;
}

const POLL_MS = 2000;

export function Home() {
  const [tick, setTick] = useState(0);
  const state = useApi<FilesResponse>("files", tick);
  const busy = state.data?.loading || state.data?.files.some((f) => f.status === "pending" || f.status === "loading");

  useEffect(() => {
    if (!busy) return;
    const timer = setTimeout(() => setTick((t) => t + 1), POLL_MS);
    return () => clearTimeout(timer);
  }, [busy, tick]);

  const rescan = async () => {
    await fetch("/api/rescan", { method: "POST" });
    setTick((t) => t + 1);
  };

  return (
    <Async state={state}>
      {({ files }) => {
        const ready = files.filter((file) => file.status === "ready");
        return (
          <div className="flex flex-col gap-6">
            <div data-ref="HM-01" className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="text-2xl font-semibold tracking-tight">Files</h1>
                <p className="mt-1 text-sm text-muted">
                  {count(files.length)} Parquet file{files.length === 1 ? "" : "s"} in the data folder
                  {ready.length ? `, ${ready.length} ready to explore` : ""}.
                </p>
              </div>
              <div className="flex items-center gap-3">
                {busy && <Spinner label="Loading files" />}
                <button data-ref="HM-02" type="button" className="button" onClick={rescan}>
                  <RefreshCw size={12} aria-hidden /> Rescan folder
                </button>
              </div>
            </div>

            {files.length === 0 && (
              <Empty title="No files yet">
                Put FOCUS Parquet files in the <span className="num">data</span> folder next to the start script, then press
                Rescan folder. To try the sample data, run <span className="num">scripts/lens.sh demo</span>.
              </Empty>
            )}

            {ready.length > 1 && <WorkspaceCard files={ready} />}

            <div data-ref="HM-04" className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {files.map((file) => <FileTile key={file.id} file={file} />)}
            </div>
          </div>
        );
      }}
    </Async>
  );
}

function WorkspaceCard({ files }: { files: FileCard[] }) {
  const providers = [...new Set(files.flatMap((file) => file.providers.map((p) => p.name)))].sort();
  const rows = files.reduce((sum, file) => sum + (file.row_count ?? 0), 0);
  return (
    <a data-ref="HM-03" href={viewHref("all", "pulse")}
       className="flex flex-wrap items-center justify-between gap-4 rounded-sm border border-ink bg-surface px-5 py-4 shadow-flat transition-transform hover:-translate-x-0.5 hover:-translate-y-0.5">
      <div className="flex items-center gap-4">
        <Layers size={22} aria-hidden />
        <div>
          <div className="chrome text-ink">All files</div>
          <div className="mt-1 text-sm text-muted">
            {files.length} files combined · {providers.join(", ")} · {count(rows)} rows
          </div>
        </div>
      </div>
      <span className="chrome flex items-center gap-1 text-ink">Open workspace <ArrowRight size={12} aria-hidden /></span>
    </a>
  );
}

function FileTile({ file }: { file: FileCard }) {
  const open = file.status === "ready" || file.status === "rejected";
  const href = viewHref(String(file.id), file.status === "ready" ? "pulse" : "health");
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <FolderOpen size={15} className="shrink-0 text-muted" aria-hidden />
          <span className="truncate font-mono text-[13px] font-medium" title={file.name}>{file.name}</span>
        </div>
        <StatusChip file={file} />
      </div>
      {file.status === "ready" && <ReadyBody file={file} />}
      {(file.status === "pending" || file.status === "loading") && (
        <div className="mt-6 flex flex-col gap-2">
          <Spinner label={file.step ?? "Waiting"} />
          <span className="text-xs text-faint">{bytes(file.size_bytes)}</span>
        </div>
      )}
      {file.status === "rejected" && (
        <p className="mt-4 text-[13px] text-muted">
          Not loaded: {file.error}. Open to see which core columns failed.
        </p>
      )}
      {file.status === "failed" && <p className="mt-4 text-[13px] text-danger">{file.error}</p>}
    </>
  );
  const className = "card block p-4 " + (open ? "transition-transform hover:-translate-x-0.5 hover:-translate-y-0.5 hover:border-ink hover:shadow-flatSoft" : "");
  return open ? <a href={href} className={className}>{body}</a> : <div className={className}>{body}</div>;
}

function StatusChip({ file }: { file: FileCard }) {
  if (file.status === "ready") return <span className="chip">FOCUS {file.focus_version}</span>;
  if (file.status === "rejected") return <span className="chip border-danger text-danger">Rejected</span>;
  if (file.status === "failed") return <span className="chip border-danger text-danger">Failed</span>;
  return <span className="chip">{file.status === "loading" ? "Loading" : "Queued"}</span>;
}

function ReadyBody({ file }: { file: FileCard }) {
  const currency = file.currencies[0] ?? "USD";
  const billed = file.providers.reduce((sum, p) => sum + (p.billed ?? 0), 0);
  const score = file.checks_total ? (file.checks_passed ?? 0) / file.checks_total : 0;
  return (
    <>
      <div className="mt-4 flex items-end justify-between gap-3">
        <div>
          <div className="num text-2xl font-medium leading-none">{money(billed, currency)}</div>
          <div className="mt-1.5 text-xs text-muted">
            billed · {day(file.period_start!)} – {day(file.period_end!, true)}
          </div>
        </div>
        <Sparkline values={file.spark} />
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {file.providers.map((provider) => <span key={provider.name} className="chip">{provider.name}</span>)}
        <span className="chip">{count(file.row_count)} rows</span>
      </div>
      <div className="mt-4 border-t border-hair pt-3">
        <div className="flex items-center justify-between text-xs text-muted">
          <span>{file.checks_passed} of {file.checks_total} checks passed</span>
          <span className="flex gap-1.5">
            {file.issue_counts.error ? <SeverityPill severity="error" count={file.issue_counts.error} /> : null}
            {file.issue_counts.warning ? <SeverityPill severity="warning" count={file.issue_counts.warning} /> : null}
          </span>
        </div>
        <div className="mt-2"><Meter share={score} tone={file.issue_counts.error ? "warn" : "good"} /></div>
      </div>
    </>
  );
}
