import { useState } from "react";

import { BarList } from "../charts/BarList";
import { AllNone, usePaged, useSelection } from "../components/controls";
import { Async, Empty, Meter, Panel, Stat } from "../components/ui";
import { useApi, type KeyValue } from "../lib/api";
import { count, percent } from "../lib/format";
import type { View } from "../lib/view";

interface OwnersData {
  coverage: { provider: string; tagged: number | null; total: number | null; tagged_rows: number | null; total_rows: number }[];
  keys: (KeyValue & { values: number })[];
  resources: { provider: string; resource_id: string; resource_name: string | null; resource_type: string | null; service_name: string | null; value: number | null; days: number }[];
}

const PAGE_SIZE = 10;

export function Owners({ view }: { view: View }) {
  const state = useApi<OwnersData>(view.path("owners"));
  const accounts = useApi<{ items: KeyValue[] }>(view.path("breakdown", { by: "sub_account" }));
  const [chosenKey, setChosenKey] = useState<string | null>(null);

  return (
    <Async state={state}>
      {(data) => {
        const tagged = data.coverage.reduce((sum, c) => sum + (c.tagged ?? 0), 0);
        const total = data.coverage.reduce((sum, c) => sum + (c.total ?? 0), 0);
        const tagKey = data.keys.some((k) => k.key === chosenKey) ? chosenKey! : data.keys[0]?.key ?? null;
        return (
          <div className="flex flex-col gap-4">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <Stat id="OW-01" label="Tagged usage cost" value={total ? percent(tagged / total) : "–"} note={`${view.money(tagged)} of ${view.money(total)}`} />
              <Stat id="OW-02" label="Untagged usage cost" value={view.money(total - tagged)} note="No one can be asked about this spend"
                    tone={total - tagged > 0 ? "warn" : undefined} />
              <Stat id="OW-03" label="Sub-accounts" value={count(accounts.data?.items.length)} note="Accounts, subscriptions or projects" />
              <Stat id="OW-04" label="Tag keys" value={count(data.keys.length)} note={data.keys.length === 40 ? "Showing the 40 largest" : "Keys found on charges"} />
            </div>

            <div className="grid gap-4 xl:grid-cols-2">
              <Panel id="OW-05" title="Cost by sub-account" question="The account, subscription or project each charge belongs to.">
                <Async state={accounts}>
                  {({ items }) => view.scope.capabilities.sub_accounts
                    ? <PagedBars view={view} items={items} />
                    : <Empty title="No sub-accounts">SubAccountId and SubAccountName are missing or empty.</Empty>}
                </Async>
              </Panel>

              <Panel id="OW-06" title="Tag coverage by provider" question="Share of usage cost that carries at least one tag.">
                {view.scope.capabilities.tags ? (
                  <ul className="flex flex-col gap-4">
                    {data.coverage.map((row) => {
                      const share = row.total ? (row.tagged ?? 0) / row.total : 0;
                      return (
                        <li key={row.provider}>
                          <div className="mb-1.5 flex items-baseline justify-between text-[13px]">
                            <span>{row.provider}</span>
                            <span className="num">{percent(share)} <span className="text-xs text-muted">· {count(row.tagged_rows ?? 0)} of {count(row.total_rows)} rows</span></span>
                          </div>
                          <Meter share={share} tone={share >= 0.8 ? "good" : share >= 0.5 ? "warn" : "danger"} />
                        </li>
                      );
                    })}
                  </ul>
                ) : <Empty title="No tags">The Tags column is missing or empty.</Empty>}
              </Panel>
            </div>

            {tagKey && (
              <Panel id="OW-07" title="Cost by tag" question="Pick a tag key to see how cost splits across its values."
                     action={<span className="chrome">{data.keys.find((k) => k.key === tagKey)?.values} values</span>}>
                <div className="mb-3 flex flex-wrap gap-1.5">
                  {data.keys.slice(0, 12).map((key) => (
                    <button key={key.key} type="button" className="button normal-case tracking-normal" aria-pressed={key.key === tagKey}
                            onClick={() => setChosenKey(key.key)}>
                      {key.key === key.key.trim() ? key.key : JSON.stringify(key.key)}
                    </button>
                  ))}
                </div>
                <TagValues view={view} tagKey={tagKey} />
              </Panel>
            )}

            <Panel id="OW-08" title="Most expensive resources" question="The 100 costliest in this selection, from the 300 kept per file.">
              {data.resources.length
                ? <Resources view={view} resources={data.resources} />
                : <Empty title="No resources">ResourceId is missing or empty in this selection.</Empty>}
            </Panel>
          </div>
        );
      }}
    </Async>
  );
}

function TagValues({ view, tagKey }: { view: View; tagKey: string }) {
  const state = useApi<KeyValue[]>(view.path("tags", { key: tagKey }));
  return <Async state={state}>{(values) => <PagedBars key={tagKey} view={view} items={values} />}</Async>;
}

/** A ranked bar list with tick boxes and page numbers. */
function PagedBars({ view, items }: { view: View; items: KeyValue[] }) {
  const selection = useSelection(items.map((item) => item.key));
  const page = usePaged(items, PAGE_SIZE);
  return (
    <>
      <div className="mb-2 px-2"><AllNone selection={selection} /></div>
      <BarList items={page.rows.map((item) => ({ key: item.key, value: item.value ?? 0 }))} format={(v) => view.money(v)} selection={selection} />
      {page.pager}
    </>
  );
}

function Resources({ view, resources }: { view: View; resources: OwnersData["resources"] }) {
  const page = usePaged(resources, PAGE_SIZE);
  return (
    <>
      <table className="w-full text-[13px]">
        <thead>
          <tr className="chrome border-b border-hair text-left">
            <th className="py-2 font-normal">Resource</th>
            <th className="py-2 font-normal">Type</th>
            <th className="py-2 font-normal">Service</th>
            <th className="py-2 font-normal">Provider</th>
            <th className="py-2 text-right font-normal">Days</th>
            <th className="py-2 text-right font-normal">Cost</th>
          </tr>
        </thead>
        <tbody>
          {page.rows.map((resource) => (
            <tr key={`${resource.provider}/${resource.resource_id}`} className="border-b border-hair last:border-0">
              <td className="max-w-[320px] truncate py-2 font-mono text-xs" title={resource.resource_id}>
                {resource.resource_name ?? resource.resource_id}
              </td>
              <td className="py-2 text-muted">{resource.resource_type ?? "–"}</td>
              <td className="py-2 text-muted">{resource.service_name ?? "–"}</td>
              <td className="py-2 text-muted">{resource.provider}</td>
              <td className="num py-2 text-right">{resource.days}</td>
              <td className="num py-2 text-right">{view.money(resource.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {page.pager}
    </>
  );
}
