import { RANGES, type Metric } from "../lib/api";
import { day } from "../lib/format";
import { setQuery } from "../lib/route";
import { cautionsFor, METRIC_LABEL, type View } from "../lib/view";

const METRICS: Metric[] = ["billed", "effective", "list"];

export function FilterBar({ view }: { view: View }) {
  const { filters, scope, route } = view;
  const available = { billed: true, effective: scope.capabilities.effective, list: scope.capabilities.list };
  const effectiveUnreliable = cautionsFor(view, "effective").length > 0;

  const toggleProvider = (name: string) => {
    const next = filters.providers.includes(name) ? filters.providers.filter((p) => p !== name) : [...filters.providers, name];
    setQuery(route, { providers: next.length === scope.providers.length ? null : next.join(",") });
  };

  return (
    <div data-ref="FB-01" className="card flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3">
      <div data-ref="FB-02" className="flex items-center gap-2">
        <span className="chrome">Range</span>
        <div className="flex">
          {RANGES.map((range) => (
            <button key={range.id} type="button" className="button -ml-px first:ml-0" aria-pressed={filters.range === range.id}
                    onClick={() => setQuery(route, { range: range.id, start: null, end: null })}>
              {range.label}
            </button>
          ))}
          <button type="button" className="button -ml-px" aria-pressed={filters.range === "custom"}
                  onClick={() => setQuery(route, { range: "custom", start: filters.start, end: filters.end })}>
            Custom
          </button>
        </div>
        {filters.range === "custom" ? (
          <span className="flex items-center gap-1">
            <DateInput value={filters.start} min={scope.first_day} max={filters.end} onChange={(start) => setQuery(route, { start })} label="Start date" />
            <span className="text-muted">–</span>
            <DateInput value={filters.end} min={filters.start} max={scope.last_day} onChange={(end) => setQuery(route, { end })} label="End date" />
          </span>
        ) : (
          <span className="num text-xs text-muted">{day(filters.start)} – {day(filters.end, true)}</span>
        )}
      </div>

      {scope.providers.length > 1 && (
        <div data-ref="FB-03" className="flex items-center gap-2">
          <span className="chrome">Provider</span>
          <div className="flex flex-wrap gap-1.5">
            {scope.providers.map((provider) => (
              <button key={provider.name} type="button" className="button"
                      aria-pressed={filters.providers.includes(provider.name)} onClick={() => toggleProvider(provider.name)}>
                {provider.name}
              </button>
            ))}
          </div>
        </div>
      )}

      <div data-ref="FB-04" className="flex items-center gap-2">
        <span className="chrome">Cost</span>
        <div className="flex">
          {METRICS.map((metric) => (
            <button key={metric} type="button" className="button -ml-px first:ml-0 disabled:cursor-not-allowed disabled:opacity-40"
                    aria-pressed={filters.metric === metric} disabled={!available[metric]}
                    title={available[metric] ? undefined : "This column is missing or empty in the file"}
                    onClick={() => setQuery(route, { metric: metric === "billed" ? null : metric })}>
              {METRIC_LABEL[metric]}
              {metric === "effective" && effectiveUnreliable && <span className="h-1.5 w-1.5 rounded-full bg-warn" aria-label="unreliable in this data" />}
            </button>
          ))}
        </div>
      </div>

      {scope.currencies.length > 1 && (
        <label data-ref="FB-05" className="flex items-center gap-2">
          <span className="chrome">Currency</span>
          <select value={filters.currency} onChange={(event) => setQuery(route, { currency: event.target.value })}
                  className="rounded-sm border border-line bg-surface px-2 py-1 font-mono text-[11px]">
            {scope.currencies.map((currency) => <option key={currency}>{currency}</option>)}
          </select>
        </label>
      )}
    </div>
  );
}

function DateInput(props: { value: string; min: string; max: string; label: string; onChange: (value: string) => void }) {
  return (
    <input type="date" aria-label={props.label} value={props.value} min={props.min} max={props.max}
           onChange={(event) => event.target.value && props.onChange(event.target.value)}
           className="rounded-sm border border-line bg-surface px-2 py-1 font-mono text-[11px]" />
  );
}
