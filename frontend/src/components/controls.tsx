import { Check, ChevronDown, ChevronLeft, ChevronRight, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

/** A labelled button that opens a menu. Closes on outside click or Escape. */
function Dropdown(props: { id?: string; label: string; summary: string; align?: "left" | "right"; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} data-ref={props.id} className="relative">
      <button type="button" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}
              className={`flex items-center gap-3 rounded-sm border bg-surface py-1.5 pl-3 pr-2 text-left ${open ? "border-ink" : "border-line hover:border-ink"}`}>
        <span>
          <span className="chrome block leading-none">{props.label}</span>
          <span className="mt-1 block max-w-[220px] truncate text-[13px] leading-tight">{props.summary}</span>
        </span>
        <ChevronDown size={14} className={`text-muted transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>
      {open && (
        <div role="listbox"
             className={`absolute top-full z-30 mt-1 max-h-80 min-w-[220px] overflow-y-auto rounded-sm border border-ink bg-surface py-1 shadow-flatSoft ${props.align === "right" ? "right-0" : "left-0"}`}>
          {props.children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

export interface Option<T extends string> {
  value: T;
  label: string;
  note?: ReactNode;
  disabled?: boolean;
}

const OPTION = "flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-[13px] hover:bg-well disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent";

export function Select<T extends string>(props: { id?: string; label: string; value: T; options: Option<T>[]; onChange: (value: T) => void; align?: "left" | "right" }) {
  const current = props.options.find((option) => option.value === props.value);
  return (
    <Dropdown id={props.id} label={props.label} summary={current?.label ?? props.value} align={props.align}>
      {(close) => props.options.map((option) => (
        <button key={option.value} type="button" role="option" aria-selected={option.value === props.value} disabled={option.disabled}
                className={OPTION} onClick={() => { props.onChange(option.value); close(); }}>
          <Check size={13} className={option.value === props.value ? "" : "invisible"} aria-hidden />
          <span className="flex-1">{option.label}</span>
          {option.note}
        </button>
      ))}
    </Dropdown>
  );
}

/** Pick any number of options. An empty selection means "all". */
export function MultiSelect(props: { id?: string; label: string; all: string; options: string[]; selected: string[]; onChange: (selected: string[]) => void }) {
  const { selected, options } = props;
  const everything = selected.length === 0 || selected.length === options.length;
  const summary = everything ? props.all : selected.length <= 2 ? selected.join(", ") : `${selected.length} selected`;
  const toggle = (value: string) => {
    const base = everything ? options : selected;
    const next = base.includes(value) ? base.filter((v) => v !== value) : [...base, value];
    props.onChange(next.length === options.length ? [] : next);
  };
  return (
    <Dropdown id={props.id} label={props.label} summary={summary}>
      {() => (
        <>
          <div className="flex gap-3 border-b border-hair px-3 pb-1.5 pt-1">
            <button type="button" className="chrome underline hover:text-ink" onClick={() => props.onChange([])}>Select all</button>
          </div>
          {options.map((option) => {
            const on = everything || selected.includes(option);
            return (
              <button key={option} type="button" role="option" aria-selected={on} className={OPTION} onClick={() => toggle(option)}>
                <Checkbox on={on} />
                {option}
              </button>
            );
          })}
        </>
      )}
    </Dropdown>
  );
}

export function Checkbox({ on, color }: { on: boolean; color?: string }) {
  return (
    <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[2px] border"
          style={{ borderColor: color ?? "rgb(var(--ink))", background: on ? color ?? "rgb(var(--ink))" : "transparent" }} aria-hidden>
      {on && <Check size={11} strokeWidth={3} color="rgb(var(--surface))" />}
    </span>
  );
}

export function Modal(props: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && props.onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [props.onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-6" onClick={props.onClose}>
      <div role="dialog" aria-modal="true" aria-label={props.title} onClick={(event) => event.stopPropagation()}
           className="max-h-full w-full max-w-xl overflow-y-auto rounded-sm border border-ink bg-surface shadow-flat">
        <header className="flex items-start justify-between gap-4 border-b border-hair px-5 py-4">
          <h2 className="text-[15px] font-medium">{props.title}</h2>
          <button type="button" onClick={props.onClose} aria-label="Close" className="text-muted hover:text-ink"><X size={16} /></button>
        </header>
        <div className="px-5 py-4">{props.children}</div>
      </div>
    </div>
  );
}

const MAX_PAGE_BUTTONS = 7;

/** Page numbers to show: all of them when few, otherwise the ends and a window around the current page. */
function pageNumbers(current: number, pages: number): (number | null)[] {
  if (pages <= MAX_PAGE_BUTTONS) return Array.from({ length: pages }, (_, i) => i + 1);
  const window = [current - 1, current, current + 1].filter((p) => p > 1 && p < pages);
  return [1, window[0] > 2 ? null : undefined, ...window, window[window.length - 1] < pages - 1 ? null : undefined, pages]
    .filter((p): p is number | null => p !== undefined);
}

function Pager(props: { page: number; pages: number; total: number; size: number; onPage: (page: number) => void }) {
  const { page, pages, total, size } = props;
  if (pages <= 1) return null;
  const PAGE = "num flex h-7 min-w-7 items-center justify-center rounded-sm border px-1.5 text-xs disabled:opacity-30";
  return (
    <nav className="mt-3 flex items-center justify-between gap-4 border-t border-hair pt-3" aria-label="Pages">
      <span className="num text-xs text-muted">{(page - 1) * size + 1}–{Math.min(page * size, total)} of {total}</span>
      <div className="flex items-center gap-1">
        <button type="button" className={`${PAGE} border-line`} disabled={page === 1} onClick={() => props.onPage(page - 1)} aria-label="Previous page">
          <ChevronLeft size={13} />
        </button>
        {pageNumbers(page, pages).map((number, index) =>
          number == null ? (
            <span key={`gap-${index}`} className="px-1 text-xs text-faint">…</span>
          ) : (
            <button key={number} type="button" aria-current={number === page ? "page" : undefined} onClick={() => props.onPage(number)}
                    className={`${PAGE} ${number === page ? "border-ink bg-ink text-paper" : "border-line hover:border-ink"}`}>
              {number}
            </button>
          ),
        )}
        <button type="button" className={`${PAGE} border-line`} disabled={page === pages} onClick={() => props.onPage(page + 1)} aria-label="Next page">
          <ChevronRight size={13} />
        </button>
      </div>
    </nav>
  );
}

/** Slice a list into pages. Returns the rows of the current page and the pager to render under them. */
export function usePaged<T>(items: T[], size: number): { rows: T[]; pager: ReactNode } {
  const [requested, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(items.length / size));
  const page = Math.min(requested, pages);
  return {
    rows: items.slice((page - 1) * size, page * size),
    pager: <Pager page={page} pages={pages} total={items.length} size={size} onPage={setPage} />,
  };
}

export interface Selection {
  isOn: (key: string) => boolean;
  toggle: (key: string) => void;
  all: () => void;
  none: () => void;
}

/** Which series of a chart are shown. Everything is shown until the reader hides something. */
export function useSelection(keys: string[]): Selection {
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  return {
    isOn: (key) => !hidden.has(key),
    toggle: (key) => {
      const next = new Set(hidden);
      if (!next.delete(key)) next.add(key);
      setHidden(next);
    },
    all: () => setHidden(new Set()),
    none: () => setHidden(new Set(keys)),
  };
}

export function AllNone({ selection }: { selection: Selection }) {
  return (
    <span className="flex items-center gap-2">
      <button type="button" className="chrome underline hover:text-ink" onClick={selection.all}>All</button>
      <button type="button" className="chrome underline hover:text-ink" onClick={selection.none}>None</button>
    </span>
  );
}

/** A chart legend whose entries switch their series on and off. */
export function SeriesLegend({ items, selection }: { items: { key: string; color?: string }[]; selection: Selection }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
      <AllNone selection={selection} />
      {items.map((item) => {
        const on = selection.isOn(item.key);
        return (
          <button key={item.key} type="button" aria-pressed={on} onClick={() => selection.toggle(item.key)}
                  className={`flex items-center gap-1.5 text-xs ${on ? "text-ink" : "text-faint line-through"}`}
                  title={on ? "Click to hide" : "Click to show"}>
            <Checkbox on={on} color={item.color} />
            {item.key}
          </button>
        );
      })}
    </div>
  );
}
