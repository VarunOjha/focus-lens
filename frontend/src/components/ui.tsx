import { AlertTriangle, CircleAlert, Info, LoaderCircle } from "lucide-react";
import type { ReactNode } from "react";

import type { ApiState, Severity } from "../lib/api";

export function Panel(props: { id: string; title: string; question?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section data-ref={props.id} className={`card flex flex-col ${props.className ?? ""}`}>
      <header className="flex items-start justify-between gap-4 border-b border-hair px-4 py-3">
        <div>
          <h2 className="chrome text-ink">{props.title}</h2>
          {props.question && <p className="mt-1 text-[13px] text-muted">{props.question}</p>}
        </div>
        {props.action}
      </header>
      <div className="flex-1 p-4">{props.children}</div>
    </section>
  );
}

export function Stat(props: { id: string; label: string; value: string; note?: ReactNode; tone?: "good" | "warn" | "danger" }) {
  const tone = { good: "text-good", warn: "text-warn", danger: "text-danger" }[props.tone ?? "good"];
  return (
    <div data-ref={props.id} className="card px-4 py-3">
      <div className="chrome">{props.label}</div>
      <div className="num mt-1.5 text-[26px] font-medium leading-none tracking-tight">{props.value}</div>
      {props.note && <div className={`mt-2 text-xs ${props.tone ? tone : "text-muted"}`}>{props.note}</div>}
    </div>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-xs text-muted">
      <LoaderCircle size={14} className="animate-spin" aria-hidden />
      {label}
    </span>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex min-h-[120px] flex-col items-center justify-center gap-1 rounded-sm bg-well px-6 py-8 text-center">
      <div className="chrome text-ink">{title}</div>
      {children && <div className="max-w-xl text-[13px] text-muted">{children}</div>}
    </div>
  );
}

/** Renders the loading, error and empty states of a request so segments only handle data. */
export function Async<T>({ state, children }: { state: ApiState<T>; children: (data: T) => ReactNode }) {
  if (state.error) return <Empty title="Could not load">{state.error}</Empty>;
  if (!state.data) return <div className="flex min-h-[120px] items-center justify-center"><Spinner label="Loading" /></div>;
  return <div className={state.loading ? "opacity-60 transition-opacity" : "transition-opacity"}>{children(state.data)}</div>;
}

const SEVERITY = {
  blocker: { label: "Blocker", className: "border-danger bg-danger text-surface", icon: CircleAlert },
  error: { label: "Error", className: "border-danger text-danger", icon: CircleAlert },
  warning: { label: "Warning", className: "border-warn text-warn", icon: AlertTriangle },
  info: { label: "Note", className: "border-line text-muted", icon: Info },
} as const;

export function SeverityPill({ severity, count }: { severity: Severity; count?: number }) {
  const { label, className, icon: Icon } = SEVERITY[severity];
  return (
    <span className={`chip ${className}`}>
      <Icon size={11} aria-hidden />
      {count != null ? `${count} ${label}${count === 1 ? "" : "s"}` : label}
    </span>
  );
}

export function Caution({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="note" className="flex gap-3 rounded-sm border border-warn bg-surface px-4 py-3">
      <AlertTriangle size={16} className="mt-0.5 shrink-0 text-warn" aria-hidden />
      <div>
        <div className="text-[13px] font-medium">{title}</div>
        <div className="mt-0.5 text-[13px] text-muted">{children}</div>
      </div>
    </div>
  );
}

export function Meter({ share, tone = "ink" }: { share: number; tone?: "ink" | "good" | "warn" | "danger" }) {
  const fill = { ink: "bg-ink", good: "bg-good", warn: "bg-warn", danger: "bg-danger" }[tone];
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-sm bg-well" role="img" aria-label={`${Math.round(share * 100)}%`}>
      <div className={`h-full ${fill}`} style={{ width: `${Math.max(0, Math.min(1, share)) * 100}%` }} />
    </div>
  );
}

export function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-1.5 text-xs text-muted">
          <span className="h-2.5 w-2.5 rounded-[2px]" style={{ background: item.color }} aria-hidden />
          {item.label}
        </li>
      ))}
    </ul>
  );
}
