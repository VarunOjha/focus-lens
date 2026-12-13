import { ArrowRight, FileText, Layers, RefreshCw } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { Async, Empty, SeverityPill, Spinner } from "../components/ui";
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
          <div className="flex flex-col gap-5">
            <div data-ref="HM-01" className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="text-2xl font-semibold tracking-tight">Your FOCUS files</h1>
                <p className="mt-1 text-sm text-muted">
                  Every Parquet file in the data folder. Click a file to open its dashboard.
                </p>
              </div>
              <div className="flex items-center gap-3">
                {busy && <Spinner label="Loading files" />}
                <button data-ref="HM-02" type="button" className="button" onClick={rescan}>
                  <RefreshCw size={12} aria-hidden /> Rescan folder
                </button>
              </div>
            </div>

            {files.length === 0 ? (
              <Empty title="No files yet">
                Put FOCUS Parquet files in the <span className="num">data</span> folder next to the start script, then press
                Rescan folder. To try the sample data, run <span className="num">scripts/lens.sh demo</span>.
              </Empty>
            ) : (
              <ul data-ref="HM-03" className="card divide-y divide-hair">
                {files.map((file) => <FileRow key={file.id} file={file} />)}
                {ready.length > 1 && <CombinedRow files={ready} />}
              </ul>
            )}
          </div>
        );
      }}
    </Async>
  );
}

const ROW = "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-6 px-5 py-4";
const LINK = `${ROW} group transition-colors hover:bg-well`;

function Row(props: { href?: string; icon: ReactNode; name: string; detail: ReactNode; aside: ReactNode }) {
  const body = (
    <>
      <div className="flex min-w-0 items-center gap-4">
        <span className="shrink-0 text-muted">{props.icon}</span>
        <div className="min-w-0">
          <div className="truncate font-mono text-[15px] font-medium" title={props.name}>{props.name}</div>
          <div className="mt-1 text-[13px] text-muted">{props.detail}</div>
        </div>
      </div>
      <div className="flex items-center gap-5">
        {props.aside}
        {props.href && <ArrowRight size={16} className="text-faint transition-transform group-hover:translate-x-1 group-hover:text-ink" aria-hidden />}
      </div>
    </>
  );
  return <li>{props.href ? <a href={props.href} className={LINK}>{body}</a> : <div className={ROW}>{body}</div>}</li>;
}

function FileRow({ file }: { file: FileCard }) {
  const icon = <FileText size={20} aria-hidden />;
  if (file.status === "pending" || file.status === "loading") {
    return <Row icon={icon} name={file.name} detail={`${bytes(file.size_bytes)} · not ready yet`} aside={<Spinner label={file.step ?? "Waiting"} />} />;
  }
  if (file.status === "failed") {
    return <Row icon={icon} name={file.name} detail={<span className="text-danger">{file.error}</span>}
                aside={<span className="chip border-danger text-danger">Failed</span>} />;
  }
  if (file.status === "rejected") {
    return (
      <Row href={viewHref(String(file.id), "health")} icon={icon} name={file.name}
           detail={`Not loaded: ${file.error}. Open to see why.`}
           aside={<span className="chip border-danger text-danger">Rejected</span>} />
    );
  }
  const billed = file.providers.reduce((sum, provider) => sum + (provider.billed ?? 0), 0);
  return (
    <Row
      href={viewHref(String(file.id), "pulse")}
      icon={icon}
      name={file.name}
      detail={
        <>
          {file.providers.map((provider) => provider.name).join(", ")} · {day(file.period_start!)} – {day(file.period_end!, true)} ·{" "}
          {count(file.row_count)} rows · FOCUS {file.focus_version}
        </>
      }
      aside={
        <>
          <span className="hidden items-center gap-1.5 lg:flex">
            {file.issue_counts.error ? <SeverityPill severity="error" count={file.issue_counts.error} /> : null}
            {file.issue_counts.warning ? <SeverityPill severity="warning" count={file.issue_counts.warning} /> : null}
          </span>
          <span className="text-right">
            <span className="num block text-lg font-medium leading-none">{money(billed, file.currencies[0] ?? "USD")}</span>
            <span className="chrome mt-1 block">billed</span>
          </span>
        </>
      }
    />
  );
}

function CombinedRow({ files }: { files: FileCard[] }) {
  const rows = files.reduce((sum, file) => sum + (file.row_count ?? 0), 0);
  return (
    <Row href={viewHref("all", "pulse")} icon={<Layers size={20} aria-hidden />} name="All files combined"
         detail={`One dashboard across the ${files.length} loaded files · ${count(rows)} rows`}
         aside={<span className="chip">Combined</span>} />
  );
}
