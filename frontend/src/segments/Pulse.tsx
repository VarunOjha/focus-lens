import { LineBand } from "../charts/LineBand";
import { SegmentedBar } from "../charts/small";
import { TimeColumns } from "../charts/TimeColumns";
import { SeriesLegend, useSelection } from "../components/controls";
import { Async, Empty, Panel, Stat } from "../components/ui";
import { useState } from "react";

import { useApi, type KeyValue } from "../lib/api";
import { count, daysBetween, signedPercent } from "../lib/format";
import { viewHref } from "../lib/route";
import { colorsFor, OTHER, SERIES } from "../lib/theme";
import { METRIC_LABEL, type View } from "../lib/view";

interface PulseData {
  daily: { day: string; provider: string; category: string; value: number | null }[];
  categories: KeyValue[];
  previous: { value: number | null; days: number } | null;
  movers: { provider: string; key: string | null; early: number; late: number }[];
  anomaly_days: { day: string; count: number; impact: number }[];
}

const CATEGORY_COLORS: Record<string, string> = {
  Usage: SERIES[0],
  Purchase: SERIES[1],
  Tax: SERIES[2],
  Credit: SERIES[3],
  Adjustment: SERIES[4],
};

type Split = "provider" | "category";

export function Pulse({ view }: { view: View }) {
  const state = useApi<PulseData>(view.path("pulse"));
  const [chosenSplit, setSplit] = useState<Split | null>(null);
  const shown = useSelection([...view.scope.providers.map((p) => p.name), ...Object.keys(CATEGORY_COLORS)]);
  const categories = useSelection(Object.keys(CATEGORY_COLORS));
  const metric = METRIC_LABEL[view.filters.metric];
  return (
    <Async state={state}>
      {(data) => {
        const days = daysBetween(view.filters.start, view.filters.end);
        const providers = [...new Set(data.daily.map((row) => row.provider))].sort();
        const split: Split = chosenSplit ?? (providers.length > 1 ? "provider" : "category");
        const colors = split === "provider" ? colorsFor(view.scope.providers.map((p) => p.name)) : CATEGORY_COLORS;
        const keys = split === "provider" ? providers : data.categories.map((c) => c.key);
        const index = Object.fromEntries(days.map((d, i) => [d, i]));
        const series = keys.map((key) => {
          const values = days.map(() => 0);
          for (const row of data.daily) if (row[split] === key) values[index[row.day]] += row.value ?? 0;
          return { key, color: colors[key] ?? OTHER, values };
        });
        const visible = series.filter((s) => shown.isOn(s.key));
        const totals = days.map((_, i) => series.reduce((sum, s) => sum + s.values[i], 0));
        const total = totals.reduce((sum, v) => sum + v, 0);
        const cumulative = totals.reduce<number[]>((acc, v) => [...acc, (acc[acc.length - 1] ?? 0) + v], []);
        const credits = data.categories.find((c) => c.key === "Credit")?.value ?? 0;
        const usage = data.categories.find((c) => c.key === "Usage")?.value ?? 0;
        const anomalies = data.anomaly_days.reduce((sum, d) => sum + d.count, 0);
        const marks = Object.fromEntries(data.anomaly_days.map((d) => [d.day, `${d.count} anomal${d.count === 1 ? "y" : "ies"}, ${view.money(d.impact)} vs typical`]));
        const previous = data.previous?.value;

        if (!data.daily.length) return <Empty title="No charges in this range">Widen the date range or clear the provider filter.</Empty>;
        return (
          <div className="flex flex-col gap-4">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
              <Stat id="PU-01" label={`${metric} cost`} value={view.money(total)} note={`${days.length} days · ${view.filters.currency}`} />
              <Stat id="PU-02" label="Daily average" value={view.money(total / days.length)} note="total ÷ days in range" />
              <Stat id="PU-03" label="vs previous period"
                    value={previous ? signedPercent((total - previous) / Math.abs(previous)) : "–"}
                    note={previous ? `${view.money(previous)} in the ${days.length} days before` : "No earlier data in this selection"} />
              <Stat id="PU-04" label="Usage before credits" value={view.money(usage)}
                    note={credits ? `${view.money(credits)} in credits` : "No credits in range"} />
              <a href={viewHref(view.dataset, "anomalies", view.route.query)}>
                <Stat id="PU-05" label="Anomalies" value={count(anomalies)}
                      note={anomalies ? "Open the Anomalies segment" : "None flagged in range"} tone={anomalies ? "danger" : undefined} />
              </a>
            </div>

            <Panel id="PU-06" title="Daily spend"
                   question={`${metric} cost per day. Credits stack below zero. Triangles mark days with anomalies.`}
                   action={
                     <div className="flex">
                       <button type="button" className="button" aria-pressed={split === "provider"} onClick={() => setSplit("provider")}>By provider</button>
                       <button type="button" className="button -ml-px" aria-pressed={split === "category"} onClick={() => setSplit("category")}>By charge category</button>
                     </div>
                   }>
              <div className="mb-3"><SeriesLegend items={series} selection={shown} /></div>
              <TimeColumns days={days} series={visible} format={view.money} marks={marks} height={280} />
            </Panel>

            <div className="grid gap-4 xl:grid-cols-2">
              <Panel id="PU-07" title="Running total" question="Cumulative cost across the selected range.">
                <LineBand days={days} lines={[{ key: "Running total", color: SERIES[0], values: cumulative, area: true }]} format={view.money} />
              </Panel>
              <Panel id="PU-08" title="Charge categories" question="Usage, purchases, tax, credits and adjustments.">
                <SegmentedBar format={(v) => view.money(v)} selection={categories}
                              parts={data.categories.map((c) => ({ key: c.key, value: c.value ?? 0, color: CATEGORY_COLORS[c.key] ?? OTHER }))} />
              </Panel>
            </div>

            <Panel id="PU-09" title="Biggest movers" question="Services whose average daily usage cost changed most between the first and second half of the range.">
              {data.movers.length ? (
                <table className="w-full text-[13px]">
                  <thead>
                    <tr className="chrome border-b border-hair text-left">
                      <th className="py-2 font-normal">Service</th>
                      <th className="py-2 font-normal">Provider</th>
                      <th className="py-2 text-right font-normal">First half / day</th>
                      <th className="py-2 text-right font-normal">Second half / day</th>
                      <th className="py-2 text-right font-normal">Change / day</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.movers.filter((m) => Math.abs(m.late - m.early) >= 0.005).map((mover) => {
                      const change = mover.late - mover.early;
                      return (
                        <tr key={`${mover.provider}/${mover.key}`} className="border-b border-hair last:border-0">
                          <td className="py-2">{mover.key ?? "(none)"}</td>
                          <td className="py-2 text-muted">{mover.provider}</td>
                          <td className="num py-2 text-right">{view.money(mover.early)}</td>
                          <td className="num py-2 text-right">{view.money(mover.late)}</td>
                          <td className={`num py-2 text-right ${change > 0 ? "text-danger" : "text-good"}`}>
                            {change > 0 ? "▲" : "▼"} {view.money(Math.abs(change))}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ) : (
                <Empty title="Range too short">Pick at least four days to compare two halves.</Empty>
              )}
            </Panel>
          </div>
        );
      }}
    </Async>
  );
}
