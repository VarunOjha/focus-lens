import { ArrowLeft } from "lucide-react";

import { FilterBar } from "../components/FilterBar";
import { Async, Caution } from "../components/ui";
import { readFilters, useApi, type FileCard, type ScopeInfo } from "../lib/api";
import { viewHref, type Route, type Segment } from "../lib/route";
import { cautionsFor, makeView, type View } from "../lib/view";
import { Anomalies } from "../segments/Anomalies";
import { Breakdown } from "../segments/Breakdown";
import { FileHealth } from "../segments/FileHealth";
import { Owners } from "../segments/Owners";
import { Pulse } from "../segments/Pulse";
import { Rates } from "../segments/Rates";

type ViewRoute = Extract<Route, { page: "view" }>;

const TABS: { id: Segment; label: string; question: string; capability: string }[] = [
  { id: "pulse", label: "Pulse", question: "What did we spend, and is it rising?", capability: "Spend overview" },
  { id: "breakdown", label: "Breakdown", question: "Where did the money go?", capability: "Cost analysis" },
  { id: "owners", label: "Owners", question: "Who spent it?", capability: "Allocation" },
  { id: "rates", label: "Rates", question: "Are we paying a good price?", capability: "Rate optimization" },
  { id: "anomalies", label: "Anomalies", question: "What changed unexpectedly?", capability: "Anomaly management" },
  { id: "health", label: "File health", question: "Can I trust these numbers?", capability: "Data quality" },
];

export function Dashboard({ route }: { route: ViewRoute }) {
  const files = useApi<{ files: FileCard[] }>("files");
  return (
    <Async state={files}>
      {({ files: cards }) => {
        const selected = route.files === "all" ? cards.filter((f) => f.status === "ready") : cards.filter((f) => String(f.id) === route.files);
        const title = route.files === "all" ? `All files (${selected.length})` : selected[0]?.name ?? "Unknown file";
        const explorable = selected.some((file) => file.status === "ready");
        return (
          <div className="flex flex-col gap-4">
            <div data-ref="DB-01" className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <a href="#/" className="chrome flex items-center gap-1 hover:text-ink"><ArrowLeft size={12} aria-hidden /> Files</a>
              <h1 className="font-mono text-lg font-medium">{title}</h1>
              {[...new Set(selected.map((f) => f.focus_version).filter(Boolean))].map((version) => (
                <span key={version} className="chip">FOCUS {version}</span>
              ))}
            </div>
            {explorable ? <Explorer route={route} /> : <FileHealth files={route.files} />}
          </div>
        );
      }}
    </Async>
  );
}

function Explorer({ route }: { route: ViewRoute }) {
  const scope = useApi<ScopeInfo>(`scope?files=${route.files}`);
  return (
    <Async state={scope}>
      {(info) => {
        const view = makeView(route, info, readFilters(route, info));
        const tab = TABS.find((t) => t.id === route.segment)!;
        return (
          <div className="flex flex-col gap-4">
            <nav data-ref="DB-02" className="flex flex-wrap gap-2" aria-label="Segments">
              {TABS.map((item) => (
                <a key={item.id} href={viewHref(route.files, item.id, route.query)} className="button"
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

function Notices({ view, segment }: { view: View; segment: Segment }) {
  if (segment === "health") return null;
  const areas = view.filters.metric === "effective" ? ["effective", segment] : [segment];
  const cautions = [...new Set(areas.flatMap((area) => cautionsFor(view, area)))];
  const fileName = (id: number) => view.scope.files.find((file) => file.id === id)?.name ?? "";

  // One line per rule: the same finding in several providers or files reads as a single caution.
  const groups = new Map<string, { title: string; detail: string; where: string[] }>();
  for (const caution of cautions) {
    const group = groups.get(caution.title) ?? { title: caution.title, detail: caution.detail, where: [] };
    group.where.push(caution.provider ?? fileName(caution.file_id));
    groups.set(caution.title, group);
  }
  if (!groups.size && !view.scope.notices.length) return null;
  return (
    <div data-ref="DB-04" className="flex flex-col gap-2">
      {view.scope.notices.map((notice) => <Caution key={notice} title="Combined view">{notice}</Caution>)}
      {groups.size > 0 && (
        <Caution title={`${groups.size} caution${groups.size === 1 ? "" : "s"} for this view`}>
          <ul className="mt-1 flex flex-col gap-1.5">
            {[...groups.values()].map((group) => (
              <li key={group.title}>
                <span className="text-ink">{group.title}</span>
                <span className="text-faint"> · {[...new Set(group.where)].join(", ")}</span>
                <details className="inline">
                  <summary className="ml-2 inline cursor-pointer underline">why it matters</summary>
                  <span className="block">{group.detail}</span>
                </details>
              </li>
            ))}
          </ul>
          <a href={viewHref(view.files, "health", view.route.query)} className="mt-2 inline-block underline">See file health</a>
        </Caution>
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
    case "health": return <FileHealth files={view.files} />;
  }
}
