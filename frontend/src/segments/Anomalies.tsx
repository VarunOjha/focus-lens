import { useState } from "react";

import { LineBand } from "../charts/LineBand";
import { SeriesLegend, usePaged, useSelection } from "../components/controls";
import { Async, Empty, Panel, Stat } from "../components/ui";
import { useApi, type Anomaly } from "../lib/api";
import { count, day } from "../lib/format";
import { SERIES } from "../lib/theme";
import type { View } from "../lib/view";

interface SeriesPoint {
  day: string;
  cost: number;
  baseline: number | null;
  low: number | null;
  high: number | null;
}

const PAGE_SIZE = 15;
const COST = "Daily cost";
const TYPICAL = "Typical (14-day median)";
const sliceId = (a: Anomaly) => `${a.file_id}|${a.provider}|${a.service_name}|${a.sub_account}`;

/** "4.2× typical" when there is a baseline to compare with, "new spend" when the slice had none. */
function magnitude(anomaly: Anomaly): string {
  if (Math.abs(anomaly.baseline) < 0.01) return "new spend";
  const ratio = anomaly.cost / anomaly.baseline;
  return ratio >= 10 ? `${Math.round(ratio)}× typical` : `${ratio.toFixed(1)}× typical`;
}

export function Anomalies({ view }: { view: View }) {
  const state = useApi<Anomaly[]>(view.path("anomalies"));
  const [chosen, setChosen] = useState<string | null>(null);
  const thin = view.scope.cautions.filter((c) => c.rule_id === "thin-history");
  const metric = view.filters.metric === "effective" ? "effective" : "billed";

  return (
    <Async state={state}>
      {(anomalies) => {
        const selected = anomalies.find((a) => `${sliceId(a)}|${a.day}` === chosen) ?? anomalies[0];
        const spikes = anomalies.filter((a) => a.impact > 0);
        return (
          <div className="flex flex-col gap-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <Stat id="AN-01" label="Anomalous days" value={count(anomalies.length)} note="Slice-days outside their expected range" />
              <Stat id="AN-02" label="Spend above typical" value={view.money(spikes.reduce((sum, a) => sum + a.impact, 0))}
                    note={`${spikes.length} spikes`} tone={spikes.length ? "danger" : undefined} />
              <Stat id="AN-03" label="Spend below typical" value={view.money(anomalies.filter((a) => a.impact < 0).reduce((sum, a) => sum + a.impact, 0))}
                    note={`${anomalies.length - spikes.length} drops`} />
            </div>

            {thin.map((caution, index) => (
              <p key={index} className="text-[13px] text-muted">{caution.provider}: {caution.detail}</p>
            ))}

            {!anomalies.length ? (
              <Empty title="Nothing unusual">
                No provider, service and sub-account combination left its expected range in this selection. A slice is compared
                with the median of its previous 14 days and needs at least 7 days of history.
              </Empty>
            ) : (
              <div className="grid gap-4 xl:grid-cols-[minmax(0,5fr)_minmax(0,4fr)]">
                <Ranked view={view} anomalies={anomalies} selected={selected} onChoose={setChosen} />
                {selected && <SliceChart view={view} anomaly={selected} all={anomalies} metric={metric} />}
              </div>
            )}
          </div>
        );
      }}
    </Async>
  );
}

function Ranked(props: { view: View; anomalies: Anomaly[]; selected: Anomaly | undefined; onChoose: (id: string) => void }) {
  const { view, selected } = props;
  const page = usePaged(props.anomalies, PAGE_SIZE);
  return (
    <Panel id="AN-04" title="Ranked by cost impact" question="Each row is one day of one provider, service and sub-account. Click to inspect.">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="chrome border-b border-hair text-left">
            <th className="py-2 font-normal">Day</th>
            <th className="py-2 font-normal">Service</th>
            <th className="py-2 font-normal">Sub-account</th>
            <th className="py-2 text-right font-normal">Cost</th>
            <th className="py-2 text-right font-normal">Typical</th>
            <th className="py-2 text-right font-normal">Impact</th>
          </tr>
        </thead>
        <tbody>
          {page.rows.map((anomaly) => {
            const id = `${sliceId(anomaly)}|${anomaly.day}`;
            const active = selected && id === `${sliceId(selected)}|${selected.day}`;
            return (
              <tr key={id} onClick={() => props.onChoose(id)} aria-selected={active}
                  className={`cursor-pointer border-b border-hair last:border-0 hover:bg-well ${active ? "bg-well" : ""}`}>
                <td className="num py-2 pl-2">{day(anomaly.day)}</td>
                <td className="max-w-[220px] truncate py-2" title={anomaly.service_name ?? ""}>
                  {anomaly.service_name ?? "(none)"} <span className="text-xs text-faint">{anomaly.provider}</span>
                </td>
                <td className="max-w-[140px] truncate py-2 text-muted">{anomaly.sub_account ?? "–"}</td>
                <td className="num py-2 text-right">{view.money(anomaly.cost)}</td>
                <td className="num py-2 text-right text-muted">{view.money(anomaly.baseline)}</td>
                <td className={`num py-2 pr-2 text-right ${anomaly.impact > 0 ? "text-danger" : "text-good"}`}>
                  {anomaly.impact > 0 ? "▲" : "▼"} {view.money(Math.abs(anomaly.impact))}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {page.pager}
    </Panel>
  );
}

function SliceChart({ view, anomaly, all, metric }: { view: View; anomaly: Anomaly; all: Anomaly[]; metric: string }) {
  const params = new URLSearchParams({ file_id: String(anomaly.file_id), provider: anomaly.provider, metric });
  if (anomaly.service_name) params.set("service_name", anomaly.service_name);
  if (anomaly.sub_account) params.set("sub_account", anomaly.sub_account);
  const state = useApi<SeriesPoint[]>(`anomaly-series?${params}`);
  const lines = useSelection([COST, TYPICAL]);
  const flagged = new Set(all.filter((a) => sliceId(a) === sliceId(anomaly)).map((a) => a.day));
  return (
    <Panel id="AN-05" title={anomaly.service_name ?? "(no service)"}
           question={`${anomaly.provider}${anomaly.sub_account ? ` · ${anomaly.sub_account}` : ""} · daily usage cost against its expected range`}>
      <Async state={state}>
        {(points) => (
          <>
            <div className="mb-3">
              <SeriesLegend selection={lines} items={[{ key: COST, color: SERIES[0] }, { key: TYPICAL, color: "rgb(var(--muted))" }]} />
            </div>
            <LineBand
              days={points.map((p) => p.day)}
              lines={[
                { key: COST, color: SERIES[0], values: points.map((p) => p.cost) },
                { key: TYPICAL, color: "rgb(var(--muted))", values: points.map((p) => p.baseline), thin: true },
              ].filter((line) => lines.isOn(line.key))}
              band={{ low: points.map((p) => p.low), high: points.map((p) => p.high), label: "Expected range" }}
              marks={lines.isOn(COST) ? points.map((p, i) => (flagged.has(p.day) ? i : -1)).filter((i) => i >= 0) : []}
              format={view.money}
              height={260}
            />
            <dl className="mt-4 grid grid-cols-3 gap-3 border-t border-hair pt-3 text-[13px]">
              <div><dt className="chrome">{day(anomaly.day, true)}</dt><dd className="num mt-1">{view.money(anomaly.cost)}</dd></div>
              <div><dt className="chrome">Typical</dt><dd className="num mt-1">{view.money(anomaly.baseline)}</dd></div>
              <div><dt className="chrome">Size</dt><dd className="num mt-1">{magnitude(anomaly)}</dd></div>
            </dl>
            <p className="mt-3 text-xs text-muted">
              Red dots are flagged days. The shaded band is the range this slice's previous 14 days make normal;
              the first 7 days have no band because there is too little history. From {anomaly.file_name}.
            </p>
          </>
        )}
      </Async>
    </Panel>
  );
}
