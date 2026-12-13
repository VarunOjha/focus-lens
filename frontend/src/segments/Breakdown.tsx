import { X } from "lucide-react";

import { BarList } from "../charts/BarList";
import { HeatMatrix } from "../charts/small";
import { TimeColumns } from "../charts/TimeColumns";
import { AllNone, SeriesLegend, usePaged, useSelection } from "../components/controls";
import { Async, Empty, Panel } from "../components/ui";
import { useApi, type KeyValue } from "../lib/api";
import { daysBetween } from "../lib/format";
import { setQuery } from "../lib/route";
import { colorsFor, OTHER, REST } from "../lib/theme";
import type { View } from "../lib/view";

interface BreakdownData {
  items: KeyValue[];
  trend: { day: string; key: string; value: number | null }[];
  top: string[];
}

const DIMENSIONS = [
  { id: "service_category", label: "Service category", capability: "service_categories" },
  { id: "service_name", label: "Service", capability: null },
  { id: "region", label: "Region", capability: "regions" },
  { id: "sub_account", label: "Sub-account", capability: "sub_accounts" },
  { id: "provider", label: "Provider", capability: null },
  { id: "charge_category", label: "Charge category", capability: null },
  { id: "pricing_category", label: "Pricing category", capability: "pricing_categories" },
] as const;

const PAGE_SIZE = 12;

export function Breakdown({ view }: { view: View }) {
  const query = view.route.query;
  const by = DIMENSIONS.find((d) => d.id === query.get("by")) ?? DIMENSIONS[0];
  const filterBy = DIMENSIONS.find((d) => d.id === query.get("within"));
  const filterValue = query.get("value");
  const state = useApi<BreakdownData>(view.path("breakdown", { by: by.id, filter_by: filterBy?.id, filter_value: filterBy ? filterValue : null }));
  const matrix = useApi<{ row: string; col: string; value: number | null }[]>(view.path("matrix"));

  const drill = (key: string) => {
    const next = by.id === "service_name" ? "region" : "service_name";
    setQuery(view.route, { within: by.id, value: key, by: next });
  };

  return (
    <div className="flex flex-col gap-4">
      <div data-ref="BR-01" className="flex flex-wrap items-center gap-2">
        <span className="chrome">Group by</span>
        {DIMENSIONS.map((dimension) => (
          <button key={dimension.id} type="button" className="button disabled:cursor-not-allowed disabled:opacity-40"
                  aria-pressed={dimension.id === by.id}
                  disabled={dimension.capability != null && !view.scope.capabilities[dimension.capability]}
                  onClick={() => setQuery(view.route, { by: dimension.id })}>
            {dimension.label}
          </button>
        ))}
        {filterBy && (
          <button type="button" className="button border-dashed" onClick={() => setQuery(view.route, { within: null, value: null })}>
            {filterBy.label}: {filterValue} <X size={12} aria-label="Clear filter" />
          </button>
        )}
      </div>

      <Async state={state}>
        {(data) => data.items.length
          ? <Ranking view={view} data={data} label={by.label} onOpen={drill} />
          : <Empty title="Nothing to break down">No charges match this selection.</Empty>}
      </Async>

      <Panel id="BR-04" title="Service category by provider" question="Darker cells hold more cost. Empty cells have no charges.">
        <Async state={matrix}>
          {(cells) => <Matrix view={view} cells={cells} />}
        </Async>
      </Panel>
    </div>
  );
}

function Ranking(props: { view: View; data: BreakdownData; label: string; onOpen: (key: string) => void }) {
  const { view, data } = props;
  const days = daysBetween(view.filters.start, view.filters.end);
  const index = Object.fromEntries(days.map((d, i) => [d, i]));
  const keys = [...data.top, ...(data.trend.some((row) => row.key === REST) ? [REST] : [])];
  const colors = colorsFor(keys);
  const series = keys.map((key) => {
    const values = days.map(() => 0);
    for (const row of data.trend) if (row.key === key) values[index[row.day]] = row.value ?? 0;
    return { key, color: colors[key], values };
  });
  const ranked = useSelection(data.items.map((item) => item.key));
  const trended = useSelection(keys);
  const page = usePaged(data.items, PAGE_SIZE);
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Panel id="BR-02" title={`Cost by ${props.label.toLowerCase()}`} question="Tick a box to include or leave out a row. Click a name to look inside it."
             action={<AllNone selection={ranked} />}>
        <BarList items={page.rows.map((item) => ({ key: item.key, value: item.value ?? 0, color: colors[item.key] ?? OTHER }))}
                 format={(v) => view.money(v)} selection={ranked} onOpen={props.onOpen} />
        {page.pager}
      </Panel>
      <Panel id="BR-03" title="Trend of the largest" question={`Daily cost of the top ${data.top.length}; everything else is grouped.`}>
        <div className="mb-3"><SeriesLegend items={series} selection={trended} /></div>
        <TimeColumns days={days} series={series.filter((s) => trended.isOn(s.key))} format={view.money} />
      </Panel>
    </div>
  );
}

function Matrix({ view, cells }: { view: View; cells: { row: string; col: string; value: number | null }[] }) {
  const allCols = [...new Set(cells.map((c) => c.col))].sort();
  const shown = useSelection(allCols);
  const cols = allCols.filter((col) => shown.isOn(col));
  const lookup = new Map(cells.map((c) => [`${c.row}|${c.col}`, c.value]));
  const rowTotal = (row: string) => cols.reduce((sum, col) => sum + Math.abs(lookup.get(`${row}|${col}`) ?? 0), 0);
  const rows = [...new Set(cells.map((c) => c.row))].sort((a, b) => rowTotal(b) - rowTotal(a));
  return (
    <>
      <div className="mb-3"><SeriesLegend items={allCols.map((key) => ({ key }))} selection={shown} /></div>
      <HeatMatrix rows={rows} cols={cols} value={(row, col) => lookup.get(`${row}|${col}`) ?? null} format={(v) => view.money(v, true)} />
    </>
  );
}
