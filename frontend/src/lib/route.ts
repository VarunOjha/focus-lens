import { useEffect, useState } from "react";

export const SEGMENTS = ["pulse", "breakdown", "owners", "rates", "anomalies", "health"] as const;
export type Segment = (typeof SEGMENTS)[number];

/** `dataset` is the dataset's name, or null for every dataset combined. */
export type Route =
  | { page: "home" }
  | { page: "view"; dataset: string | null; segment: Segment; query: URLSearchParams };

export type ViewRoute = Extract<Route, { page: "view" }>;

function parse(hash: string): Route {
  const [path, search = ""] = hash.replace(/^#\/?/, "").split("?");
  const parts = path.split("/");
  const query = new URLSearchParams(search);
  const isSegment = (value: string): value is Segment => SEGMENTS.includes(value as Segment);
  if (parts[0] === "dataset" && parts[1] && isSegment(parts[2])) {
    return { page: "view", dataset: decodeURIComponent(parts[1]), segment: parts[2], query };
  }
  if (parts[0] === "combined" && isSegment(parts[1])) {
    return { page: "view", dataset: null, segment: parts[1], query };
  }
  return { page: "home" };
}

export function viewHref(dataset: string | null, segment: Segment, query?: URLSearchParams): string {
  const search = query?.toString();
  const base = dataset == null ? "#/combined" : `#/dataset/${encodeURIComponent(dataset)}`;
  return `${base}/${segment}${search ? `?${search}` : ""}`;
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parse(window.location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parse(window.location.hash));
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return route;
}

/** Update query keys on the current view; an empty value removes the key. */
export function setQuery(route: ViewRoute, changes: Record<string, string | null>) {
  const query = new URLSearchParams(route.query);
  for (const [key, value] of Object.entries(changes)) {
    if (value) query.set(key, value);
    else query.delete(key);
  }
  window.location.hash = viewHref(route.dataset, route.segment, query);
}
