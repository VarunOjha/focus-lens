import { SegmentedBar, Waterfall } from "../charts/small";
import { useSelection } from "../components/controls";
import { Async, Empty, Meter, Panel, Stat } from "../components/ui";
import { useApi } from "../lib/api";
import { count, percent } from "../lib/format";
import { colorsFor } from "../lib/theme";
import { cautionsFor, type View } from "../lib/view";

interface RatesData {
  by_provider: { provider: string; list: number | null; contracted: number | null; effective: number | null; billed: number | null }[];
  pricing: { key: string; list: number | null; effective: number | null; rows: number }[];
  commitments: { provider: string; type: string; used: number | null; unused: number | null; list: number | null; rows: number }[];
  purchases: { provider: string; key: string | null; billed: number | null; rows: number }[];
}

const sum = (values: (number | null)[]) => values.reduce<number>((total, v) => total + (v ?? 0), 0);

/** Effective savings rate: the share of list price that discounts removed. */
const savingsRate = (list: number, effective: number) => (list > 0 ? (list - effective) / list : null);

export function Rates({ view }: { view: View }) {
  const state = useApi<RatesData>(view.path("rates"));
  const pricing = useSelection(["Standard", "Committed", "Dynamic", "Other", "(none)"]);
  const { capabilities } = view.scope;
  if (!capabilities.list || !capabilities.effective) {
    return <Empty title="Rates need list and effective cost">ListCost or EffectiveCost is missing or empty in this selection.</Empty>;
  }
  return (
    <Async state={state}>
      {(data) => {
        const list = sum(data.by_provider.map((p) => p.list));
        const effective = sum(data.by_provider.map((p) => p.effective));
        const hasContracted = capabilities.contracted && data.by_provider.some((p) => p.contracted != null);
        const contracted = hasContracted ? sum(data.by_provider.map((p) => p.contracted ?? p.list)) : list;
        const unreliable = new Set(cautionsFor(view, "rates").map((caution) => caution.provider));
        const pricingColors = colorsFor(data.pricing.map((p) => p.key));
        const steps = [
          { label: "List cost", value: list, kind: "total" as const },
          ...(hasContracted ? [{ label: "Negotiated discounts", value: contracted - list, kind: "change" as const }] : []),
          { label: hasContracted ? "Commitment discounts" : "All discounts", value: effective - contracted, kind: "change" as const },
          { label: "Effective cost", value: effective, kind: "total" as const },
        ];
        return (
          <div className="flex flex-col gap-4">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <Stat id="RA-01" label="List cost" value={view.money(list)} note="Usage at public prices" />
              <Stat id="RA-02" label="Contracted cost" value={hasContracted ? view.money(contracted) : "–"}
                    note={hasContracted ? "After negotiated discounts" : "ContractedCost not provided"} />
              <Stat id="RA-03" label="Effective cost" value={view.money(effective)} note="After all discounts, commitments amortized" />
              <Stat id="RA-04" label="Effective savings rate" value={percent(savingsRate(list, effective), 1)} note="(list − effective) ÷ list" />
            </div>

            <div className="grid gap-4 xl:grid-cols-2">
              <Panel id="RA-05" title="From list price to effective cost" question="Usage charges only. Green steps are savings.">
                <Waterfall steps={steps} format={(v) => view.money(v, true)} />
              </Panel>
              <Panel id="RA-06" title="Savings by provider" question="How far each provider's effective cost sits below list price.">
                <table className="w-full text-[13px]">
                  <thead>
                    <tr className="chrome border-b border-hair text-left">
                      <th className="py-2 font-normal">Provider</th>
                      <th className="py-2 text-right font-normal">List</th>
                      <th className="py-2 text-right font-normal">Contracted</th>
                      <th className="py-2 text-right font-normal">Effective</th>
                      <th className="py-2 text-right font-normal">Savings rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.by_provider.map((row) => (
                      <tr key={row.provider} className="border-b border-hair last:border-0">
                        <td className="py-2">
                          {row.provider}
                          {unreliable.has(row.provider) && <span className="chip ml-2 border-warn text-warn">Unreliable</span>}
                        </td>
                        <td className="num py-2 text-right">{view.money(row.list)}</td>
                        <td className="num py-2 text-right">{view.money(row.contracted)}</td>
                        <td className="num py-2 text-right">{view.money(row.effective)}</td>
                        <td className="num py-2 text-right">{percent(savingsRate(row.list ?? 0, row.effective ?? 0), 1)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Panel>
            </div>

            <div className="grid gap-4 xl:grid-cols-2">
              <Panel id="RA-07" title="Pricing category mix" question="List cost of usage by how it was priced: standard, committed, dynamic or other.">
                {capabilities.pricing_categories ? (
                  <SegmentedBar format={(v) => view.money(v)} selection={pricing}
                                parts={data.pricing.map((p) => ({ key: p.key, value: p.list ?? 0, color: pricingColors[p.key] }))} />
                ) : <Empty title="No pricing categories">PricingCategory is missing or empty.</Empty>}
              </Panel>
              <Panel id="RA-08" title="Commitment utilization" question="Of each commitment's cost, how much covered real usage and how much went unused.">
                {data.commitments.length ? (
                  <ul className="flex flex-col gap-4">
                    {data.commitments.map((row) => {
                      const used = row.used ?? 0;
                      const unused = row.unused ?? 0;
                      const share = used + unused > 0 ? used / (used + unused) : null;
                      return (
                        <li key={`${row.provider}/${row.type}`}>
                          <div className="mb-1.5 flex items-baseline justify-between text-[13px]">
                            <span>{row.provider} · {row.type}</span>
                            <span className="num">
                              {percent(share, 1)}
                              <span className="text-xs text-muted"> · {view.money(used)} used, {view.money(unused)} unused · {count(row.rows)} rows</span>
                            </span>
                          </div>
                          <Meter share={share ?? 0} tone={share == null ? "ink" : share >= 0.95 ? "good" : "warn"} />
                        </li>
                      );
                    })}
                  </ul>
                ) : <Empty title="No commitment discounts">No usage in this selection was covered by a reservation or savings plan.</Empty>}
                {data.purchases.length > 0 && (
                  <div className="mt-4 border-t border-hair pt-3">
                    <div className="chrome mb-2">Purchases in range</div>
                    <ul className="text-[13px]">
                      {data.purchases.slice(0, 6).map((purchase) => (
                        <li key={`${purchase.provider}/${purchase.key}`} className="flex justify-between py-0.5">
                          <span>{purchase.provider} · {purchase.key ?? "(none)"} <span className="text-xs text-muted">· {count(purchase.rows)} rows</span></span>
                          <span className="num">{view.money(purchase.billed)} billed</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </Panel>
            </div>
          </div>
        );
      }}
    </Async>
  );
}
