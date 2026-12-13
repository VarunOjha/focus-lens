import { useEffect, useState } from "react";

import { addDays } from "./format";
import type { ViewRoute } from "./route";

export type Severity = "blocker" | "error" | "warning" | "info";
export type Metric = "billed" | "effective" | "list";

export interface ProviderSummary {
  name: string;
  first_day: string;
  last_day: string;
  rows?: number;
  billed?: number | null;
  effective?: number | null;
}

export type FileStatus = "pending" | "loading" | "ready" | "rejected" | "failed";

export interface DatasetFile {
  id: number;
  name: string;
  status: FileStatus;
  step: string | null;
  error: string | null;
  size_bytes: number;
  focus_version: string | null;
  row_count: number | null;
  load_seconds: number | null;
  loaded_at: string | null;
  period_start: string | null;
  period_end: string | null;
}

/** A folder of Parquet files in the data folder, or one loose file. */
export interface Dataset {
  name: string;
  status: "loading" | "ready" | "rejected";
  files: DatasetFile[];
  providers: { name: string; billed: number }[];
  currencies: string[];
  row_count: number;
  first_day: string | null;
  last_day: string | null;
  versions: string[];
  issue_counts: Partial<Record<Severity, number>>;
}

export interface DatasetsResponse {
  datasets: Dataset[];
  loading: boolean;
}

export interface ColumnReport {
  name: string;
  level: string;
  expected: string;
  present: boolean;
  status: "ok" | "issue" | "missing";
  type?: string;
  null_share?: number;
}

export interface Issue {
  id: number;
  file_id: number;
  rule_id: string;
  category: "conformance" | "trust";
  severity: Severity;
  column_name: string | null;
  provider: string | null;
  title: string;
  detail: string;
  expected: string | null;
  affected_rows: number | null;
  total_rows: number | null;
  examples: { value: string | null; rows?: number }[];
  affects: string[];
}

export interface ScopeInfo {
  files: { id: number; name: string; dataset: string; focus_version: string }[];
  first_day: string;
  last_day: string;
  providers: ProviderSummary[];
  currencies: string[];
  currency: string;
  capabilities: Record<string, boolean>;
  cautions: Pick<Issue, "file_id" | "rule_id" | "severity" | "provider" | "title" | "detail" | "expected" | "affects">[];
  notices: string[];
}

export interface KeyValue {
  key: string;
  value: number | null;
  rows?: number;
}

export interface DayValue {
  day: string;
  value: number | null;
}

export interface Anomaly {
  file_id: number;
  file_name: string;
  day: string;
  provider: string;
  service_name: string | null;
  sub_account: string | null;
  cost: number;
  baseline: number;
  spread: number;
  score: number;
  impact: number;
}

export interface Filters {
  range: string;
  start: string;
  end: string;
  providers: string[];
  metric: Metric;
  currency: string;
}

export const DEFAULT_RANGE = "30d";

export const RANGES = [
  { id: "7d", label: "7D", days: 7 },
  { id: "30d", label: "30D", days: 30 },
  { id: "180d", label: "180D", days: 180 },
  { id: "all", label: "All", days: null },
] as const;

/** Preset ranges count back from the last day of data, not from today. */
export function readFilters(route: ViewRoute, scope: ScopeInfo): Filters {
  const query = route.query;
  const range = query.get("range") ?? DEFAULT_RANGE;
  const preset = RANGES.find((r) => r.id === range);
  let start = scope.first_day;
  let end = scope.last_day;
  if (range === "custom") {
    start = query.get("start") ?? start;
    end = query.get("end") ?? end;
  } else if (preset?.days) {
    const candidate = addDays(end, 1 - preset.days);
    start = candidate > start ? candidate : start;
  }
  const metric = (query.get("metric") ?? "billed") as Metric;
  return {
    range,
    start,
    end,
    providers: query.get("providers")?.split(",").filter(Boolean) ?? [],
    metric: ["billed", "effective", "list"].includes(metric) ? metric : "billed",
    currency: query.get("currency") ?? scope.currency,
  };
}

export function datasetQuery(dataset: string | null): string {
  return dataset == null ? "" : `dataset=${encodeURIComponent(dataset)}`;
}

export function scopeQuery(dataset: string | null, filters: Filters, extra: Record<string, string | null | undefined> = {}): string {
  const query = new URLSearchParams({
    start: filters.start,
    end: filters.end,
    metric: filters.metric,
    currency: filters.currency,
  });
  if (dataset != null) query.set("dataset", dataset);
  if (filters.providers.length) query.set("providers", filters.providers.join(","));
  for (const [key, value] of Object.entries(extra)) if (value) query.set(key, value);
  return query.toString();
}

export interface ApiState<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
}

/** Fetch JSON from the API. Keeps the previous data on screen while a new request is in flight. */
export function useApi<T>(path: string | null, refreshKey = 0): ApiState<T> {
  const [state, setState] = useState<ApiState<T>>({ data: null, error: null, loading: Boolean(path) });
  useEffect(() => {
    if (!path) {
      setState({ data: null, error: null, loading: false });
      return;
    }
    const controller = new AbortController();
    setState((previous) => ({ ...previous, loading: true }));
    fetch(`/api/${path}`, { signal: controller.signal })
      .then(async (response) => {
        const body = await response.json().catch(() => null);
        if (!response.ok) throw new Error(body?.detail ?? `Request failed (${response.status})`);
        setState({ data: body as T, error: null, loading: false });
      })
      .catch((error: Error) => {
        if (error.name !== "AbortError") setState({ data: null, error: error.message, loading: false });
      });
    return () => controller.abort();
  }, [path, refreshKey]);
  return state;
}
