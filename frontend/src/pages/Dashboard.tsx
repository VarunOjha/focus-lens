import { ArrowLeft } from "lucide-react";
import { useState } from "react";

import { Modal } from "../components/controls";
import { FilterBar } from "../components/FilterBar";
import { Async, Caution } from "../components/ui";
import { datasetQuery, readFilters, useApi, type DatasetsResponse, type ScopeInfo } from "../lib/api";
import { viewHref, type Segment, type ViewRoute } from "../lib/route";
import { cautionsFor, makeView, type View } from "../lib/view";
import { Anomalies } from "../segments/Anomalies";
import { Breakdown } from "../segments/Breakdown";
import { FileHealth } from "../segments/FileHealth";
import { Owners } from "../segments/Owners";
import { Pulse } from "../segments/Pulse";
import { Rates } from "../segments/Rates";

const TABS: { id: Segment; label: string; question: string; capability: string }[] = [
  { id: "pulse", label: "Pulse", question: "What did we spend, and is it rising?", capability: "Spend overview" },
  { id: "breakdown", label: "Breakdown", question: "Where did the money go?", capability: "Cost analysis" },
  { id: "owners", label: "Owners", question: "Who spent it?", capability: "Allocation" },
  { id: "rates", label: "Rates", question: "Are we paying a good price?", capability: "Rate optimization" },
  { id: "anomalies", label: "Anomalies", question: "What changed unexpectedly?", capability: "Anomaly management" },
  { id: "health", label: "Data health", question: "Can I trust these numbers?", capability: "Data quality" },
];

export function Dashboard({ route }: { route: ViewRoute }) {
  const state = useApi<DatasetsResponse>("datasets");
  return (
    <Async state={state}>
      {({ datasets }) => {
        const selected = route.dataset == null ? datasets : datasets.filter((dataset) => dataset.name === route.dataset);
        const explorable = selected.some((dataset) => dataset.row_count > 0);
        return (
          <div className="flex flex-col gap-4">
            <div data-ref="DB-01" className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <a href="#/" className="chrome flex items-center gap-1 hover:text-ink"><ArrowLeft size={12} aria-hidden /> Datasets</a>
              <h1 className="font-mono text-lg font-medium">{route.dataset ?? `All datasets (${selected.length})`}</h1>
              {[...new Set(selected.flatMap((dataset) => dataset.versions))].map((version) => (
                <span key={version} className="chip">FOCUS {version}</span>
              ))}
            </div>
            {explorable ? <Explorer route={route} /> : <FileHealth dataset={route.dataset} />}
          </div>
        );
      }}
    </Async>
  );
}

function Explorer({ route }: { route: ViewRoute }) {
  const scope = useApi<ScopeInfo>(`scope?${datasetQuery(route.dataset)}`);
  return (
    <Async state={scope}>
      {(info) => {
        const view = makeView(route, info, readFilters(route, info));
        const tab = TABS.find((t) => t.id === route.segment)!;
        return (
          <div className="flex flex-col gap-4">
            <nav data-ref="DB-02" className="flex flex-wrap gap-2" aria-label="Segments">
              {TABS.map((item) => (
                <a key={item.id} href={viewHref(route.dataset, item.id, route.query)} className="button"
                   aria-current={item.id === route.segment ? "page" : undefined}>
                  {item.label}
                  {item.id !== "health" && cautionsFor(view, item.id).length > 0 && (
                    <span className="h-1.5 w-1.5 rounded-full bg-warn" aria-label="has cautions" />
                  )}
                </a>
              ))}
            </nav>
            <div data-ref="DB-03" className="flex items-baseline gap-3">
              <p className="text-[15px]">{tab.question}</p>
              <span className="chrome">{tab.capability}</span>
            </div>
            {route.segment !== "health" && <FilterBar view={view} />}
            <Notices view={view} segment={route.segment} />
            <SegmentBody view={view} segment={route.segment} />
          </div>
        );
      }}
    </Async>
  );
}

interface CautionGroup {
  title: string;
  expected: string | null;
  findings: { where: string; detail: string }[];
}

function Notices({ view, segment }: { view: View; segment: Segment }) {
  const [open, setOpen] = useState<CautionGroup | null>(null);
  if (segment === "health") return null;
  const areas = view.filters.metric === "effective" ? ["effective", segment] : [segment];
  const cautions = [...new Set(areas.flatMap((area) => cautionsFor(view, area)))];
  const fileName = (id: number) => view.scope.files.find((file) => file.id === id)?.name ?? "";

  // One line per rule: the same finding in several providers or files reads as a single caution.
  const groups = new Map<string, CautionGroup>();
  for (const caution of cautions) {
    const group = groups.get(caution.title) ?? { title: caution.title, expected: caution.expected, findings: [] };
    group.findings.push({ where: caution.provider ?? fileName(caution.file_id), detail: caution.detail });
    groups.set(caution.title, group);
  }
  if (!groups.size && !view.scope.notices.length) return null;
  const healthHref = viewHref(view.dataset, "health", view.route.query);
  return (
    <div data-ref="DB-04" className="flex flex-col gap-2">
      {view.scope.notices.map((notice) => <Caution key={notice} title="Combined view">{notice}</Caution>)}
      {groups.size > 0 && (
        <Caution title={`${groups.size} caution${groups.size === 1 ? "" : "s"} for this view`}>
          <ul className="mt-1 flex flex-col gap-1.5">
            {[...groups.values()].map((group) => (
              <li key={group.title} className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-ink">{group.title}</span>
                <span className="text-faint">{[...new Set(group.findings.map((finding) => finding.where))].join(", ")}</span>
                <button type="button" className="underline hover:text-ink" onClick={() => setOpen(group)}>Why this matters</button>
              </li>
            ))}
          </ul>
        </Caution>
      )}
      {open && (
        <Modal title={open.title} onClose={() => setOpen(null)}>
          <dl className="flex flex-col gap-4 text-[13px]">
            {open.findings.map((finding, index) => (
              <div key={index}>
                <dt className="chrome">Why this matters · {finding.where}</dt>
                <dd className="mt-1 text-muted">{finding.detail}</dd>
              </div>
            ))}
            {open.expected && <div><dt className="chrome">What conformant data has</dt><dd className="mt-1 text-muted">{open.expected}</dd></div>}
          </dl>
          <a href={healthHref} className="button mt-5">Open data health</a>
        </Modal>
      )}
    </div>
  );
}

function SegmentBody({ view, segment }: { view: View; segment: Segment }) {
  switch (segment) {
    case "pulse": return <Pulse view={view} />;
    case "breakdown": return <Breakdown view={view} />;
    case "owners": return <Owners view={view} />;
    case "rates": return <Rates view={view} />;
    case "anomalies": return <Anomalies view={view} />;
    case "health": return <FileHealth dataset={view.dataset} />;
  }
}
