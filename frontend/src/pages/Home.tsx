import { ArrowRight, Database, FileText, Layers, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";

import { Async, Empty, SeverityPill, Spinner } from "../components/ui";
import { useApi, type Dataset, type DatasetFile, type DatasetsResponse } from "../lib/api";
import { bytes, count, day, moment, money } from "../lib/format";
import { viewHref } from "../lib/route";

const POLL_MS = 2000;

export function Home() {
  const [tick, setTick] = useState(0);
  const state = useApi<DatasetsResponse>("datasets", tick);
  const busy = state.data?.loading || state.data?.datasets.some((dataset) => dataset.status === "loading");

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
      {({ datasets }) => {
        const ready = datasets.filter((dataset) => dataset.status !== "rejected" && dataset.row_count > 0);
        return (
          <div className="flex flex-col gap-5">
            <div data-ref="HM-01" className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="text-2xl font-semibold tracking-tight">Datasets</h1>
                <p className="mt-1 text-sm text-muted">
                  Each folder in the data folder is a dataset made of its Parquet files. Click a dataset to open its dashboard.
                </p>
              </div>
              <div className="flex items-center gap-3">
                {busy && <Spinner label="Processing new files" />}
                <button data-ref="HM-02" type="button" className="button" onClick={rescan}>
                  <RefreshCw size={12} aria-hidden /> Rescan folder
                </button>
              </div>
            </div>

            {datasets.length === 0 ? (
              <Empty title="No datasets yet">
                Create a folder inside the <span className="num">data</span> folder, put FOCUS Parquet files in it, then press
                Rescan folder. A single Parquet file placed directly in <span className="num">data</span> also works. To try
                the sample, run <span className="num">scripts/lens.sh demo</span>.
              </Empty>
            ) : (
              <div className="flex flex-col gap-4">
                {datasets.map((dataset) => <DatasetCard key={dataset.name} dataset={dataset} />)}
                {ready.length > 1 && (
                  <a data-ref="HM-05" href={viewHref(null, "pulse")} className="card group flex items-center justify-between gap-6 px-5 py-4 hover:border-ink">
                    <span className="flex items-center gap-4">
                      <Layers size={20} className="text-muted" aria-hidden />
                      <span>
                        <span className="block font-mono text-[15px] font-medium">All datasets combined</span>
                        <span className="mt-1 block text-[13px] text-muted">One dashboard across the {ready.length} datasets</span>
                      </span>
                    </span>
                    <ArrowRight size={16} className="text-faint transition-transform group-hover:translate-x-1 group-hover:text-ink" aria-hidden />
                  </a>
                )}
              </div>
            )}
          </div>
        );
      }}
    </Async>
  );
}

function DatasetCard({ dataset }: { dataset: Dataset }) {
  const openable = dataset.row_count > 0 || dataset.status === "rejected";
  const billed = dataset.providers.reduce((sum, provider) => sum + provider.billed, 0);
  const summary = dataset.row_count > 0
    ? `${dataset.providers.map((p) => p.name).join(", ")} · ${day(dataset.first_day!, true)} – ${day(dataset.last_day!, true)} · ${count(dataset.row_count)} rows · FOCUS ${dataset.versions.join(", ")}`
    : dataset.status === "loading" ? "Being processed" : "No file could be loaded. Open to see why.";
  const head = (
    <>
      <span className="flex min-w-0 items-center gap-4">
        <Database size={20} className="shrink-0 text-muted" aria-hidden />
        <span className="min-w-0">
          <span className="block truncate font-mono text-[15px] font-medium" title={dataset.name}>{dataset.name}</span>
          <span className="mt-1 block text-[13px] text-muted">
            {dataset.files.length} file{dataset.files.length === 1 ? "" : "s"} · {summary}
          </span>
        </span>
      </span>
      <span className="flex items-center gap-5">
        <span className="hidden items-center gap-1.5 lg:flex">
          {dataset.issue_counts.error ? <SeverityPill severity="error" count={dataset.issue_counts.error} /> : null}
          {dataset.issue_counts.warning ? <SeverityPill severity="warning" count={dataset.issue_counts.warning} /> : null}
        </span>
        {dataset.row_count > 0 && (
          <span className="text-right">
            {dataset.currencies.length > 1 ? (
              <span className="chrome block">{dataset.currencies.join(" + ")}, not added</span>
            ) : (
              <>
                <span className="num block text-lg font-medium leading-none">{money(billed, dataset.currencies[0] ?? "USD")}</span>
                <span className="chrome mt-1 block">billed</span>
              </>
            )}
          </span>
        )}
        {openable && <ArrowRight size={16} className="text-faint transition-transform group-hover:translate-x-1 group-hover:text-ink" aria-hidden />}
      </span>
    </>
  );
  const headClass = "group flex items-center justify-between gap-6 px-5 py-4";
  return (
    <section data-ref="HM-03" className="card overflow-hidden">
      {openable
        ? <a href={viewHref(dataset.name, dataset.row_count > 0 ? "pulse" : "health")} className={`${headClass} hover:bg-well`}>{head}</a>
        : <div className={headClass}>{head}</div>}
      <table data-ref="HM-04" className="w-full table-fixed border-t border-hair text-[13px]">
        <colgroup>
          <col className="w-[30%]" /><col className="w-[30%]" /><col className="w-[10%]" /><col className="w-[8%]" /><col className="w-[22%]" />
        </colgroup>
        <thead>
          <tr className="chrome text-left">
            <th className="py-2 pl-5 font-normal">File</th>
            <th className="py-2 font-normal">Status</th>
            <th className="py-2 text-right font-normal">Rows</th>
            <th className="py-2 text-right font-normal">Size</th>
            <th className="py-2 pr-5 text-right font-normal">Processed</th>
          </tr>
        </thead>
        <tbody>
          {dataset.files.map((file) => <FileRow key={file.id} file={file} dataset={dataset.name} />)}
        </tbody>
      </table>
    </section>
  );
}

function FileRow({ file, dataset }: { file: DatasetFile; dataset: string }) {
  const name = file.name.startsWith(`${dataset}/`) ? file.name.slice(dataset.length + 1) : file.name;
  return (
    <tr className="border-t border-hair">
      <td className="py-2 pl-5">
        <span className="flex items-center gap-2 font-mono text-xs">
          <FileText size={13} className="shrink-0 text-faint" aria-hidden />
          <span className="truncate" title={file.name}>{name}</span>
        </span>
      </td>
      <td className="py-2"><FileStatus file={file} /></td>
      <td className="num py-2 text-right">{count(file.row_count)}</td>
      <td className="num py-2 text-right text-muted">{bytes(file.size_bytes)}</td>
      <td className="num py-2 pr-5 text-right text-muted">
        {file.loaded_at ? `${moment(file.loaded_at)} · ${(file.load_seconds ?? 0).toFixed(1)} s` : "–"}
      </td>
    </tr>
  );
}

function FileStatus({ file }: { file: DatasetFile }) {
  if (file.status === "ready") return <span className="chip border-good text-good">Loaded</span>;
  if (file.status === "pending" || file.status === "loading") return <Spinner label={file.step ?? "Waiting"} />;
  return (
    <span className="flex items-center gap-2">
      <span className="chip border-danger text-danger">{file.status === "rejected" ? "Rejected" : "Failed"}</span>
      <span className="text-xs text-muted">{file.error}</span>
    </span>
  );
}
