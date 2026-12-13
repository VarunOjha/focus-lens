import { scopeQuery, type Filters, type ScopeInfo } from "./api";
import { money } from "./format";
import type { ViewRoute } from "./route";

/** Everything a segment needs to request and format data for the current selection. */
export interface View {
  route: ViewRoute;
  dataset: string | null;
  scope: ScopeInfo;
  filters: Filters;
  path: (endpoint: string, extra?: Record<string, string | null | undefined>) => string;
  money: (value: number | null | undefined, compact?: boolean) => string;
}

export function makeView(route: View["route"], scope: ScopeInfo, filters: Filters): View {
  return {
    route,
    dataset: route.dataset,
    scope,
    filters,
    path: (endpoint, extra) => `${endpoint}?${scopeQuery(route.dataset, filters, extra)}`,
    money: (value, compact) => money(value, filters.currency, compact),
  };
}

export const METRIC_LABEL = { billed: "Billed", effective: "Effective", list: "List" } as const;

/** Cautions that weaken the given area, limited to the providers currently in view. */
export function cautionsFor(view: View, area: string) {
  const providers = view.filters.providers;
  return view.scope.cautions.filter(
    (caution) =>
      caution.affects.includes(area) &&
      caution.severity !== "info" &&
      (!providers.length || !caution.provider || providers.includes(caution.provider)),
  );
}
