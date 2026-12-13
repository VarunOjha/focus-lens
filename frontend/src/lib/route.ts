import { useEffect, useState } from "react";

export const SEGMENTS = ["pulse", "breakdown", "owners", "rates", "anomalies", "health"] as const;
export type Segment = (typeof SEGMENTS)[number];

export type Route =
  | { page: "home" }
  | { page: "view"; files: string; segment: Segment; query: URLSearchParams };

function parse(hash: string): Route {
  const [path, search = ""] = hash.replace(/^#\/?/, "").split("?");
  const [page, files, segment] = path.split("/");
  if (page === "view" && files && SEGMENTS.includes(segment as Segment)) {
    return { page: "view", files, segment: segment as Segment, query: new URLSearchParams(search) };
  }
  return { page: "home" };
}

export function viewHref(files: string, segment: Segment, query?: URLSearchParams): string {
  const search = query?.toString();
  return `#/view/${files}/${segment}${search ? `?${search}` : ""}`;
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
export function setQuery(route: Extract<Route, { page: "view" }>, changes: Record<string, string | null>) {
  const query = new URLSearchParams(route.query);
  for (const [key, value] of Object.entries(changes)) {
    if (value) query.set(key, value);
    else query.delete(key);
  }
  window.location.hash = viewHref(route.files, route.segment, query);
}
