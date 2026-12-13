import { RANGES, type Metric } from "../lib/api";
import { day, daysBetween } from "../lib/format";
import { setQuery } from "../lib/route";
import { cautionsFor, METRIC_LABEL, type View } from "../lib/view";
import { MultiSelect, Select } from "./controls";

const METRICS: Metric[] = ["billed", "effective", "list"];
const METRIC_HINT = {
  billed: "what the invoice charges",
  effective: "after discounts, commitments amortized",
  list: "at public prices",
};

export function FilterBar({ view }: { view: View }) {
  const { filters, scope, route } = view;
  const available = { billed: true, effective: scope.capabilities.effective, list: scope.capabilities.list };
  const effectiveUnreliable = cautionsFor(view, "effective").length > 0;
  const span = daysBetween(scope.first_day, scope.last_day).length;

  return (
    <div data-ref="FB-01" className="card flex flex-wrap items-start justify-between gap-x-8 gap-y-4 px-4 py-3">
      <div className="flex flex-wrap items-center gap-3">
        {scope.providers.length > 1 && (
          <MultiSelect id="FB-02" label="Provider" all="All providers" options={scope.providers.map((p) => p.name)}
                       selected={filters.providers} onChange={(next) => setQuery(route, { providers: next.join(",") || null })} />
        )}
        <Select id="FB-03" label="Cost" value={filters.metric}
                onChange={(metric) => setQuery(route, { metric: metric === "billed" ? null : metric })}
                options={METRICS.map((metric) => ({
                  value: metric,
                  label: `${METRIC_LABEL[metric]} cost`,
                  disabled: !available[metric],
                  note: (
                    <span className="text-xs text-faint">
                      {!available[metric] ? "not in this data" : metric === "effective" && effectiveUnreliable ? "unreliable here" : METRIC_HINT[metric]}
                    </span>
                  ),
                }))} />
        {scope.currencies.length > 1 && (
          <Select id="FB-04" label="Currency" value={filters.currency} onChange={(currency) => setQuery(route, { currency })}
                  options={scope.currencies.map((currency) => ({ value: currency, label: currency }))} />
        )}
      </div>

      <div data-ref="FB-05" className="flex flex-col items-end gap-1.5">
        <div className="flex flex-wrap items-center justify-end gap-3">
          <div className="flex" role="group" aria-label="Preset ranges">
            {RANGES.map((range) => (
              <button key={range.id} type="button" className="button -ml-px first:ml-0" aria-pressed={filters.range === range.id}
                      onClick={() => setQuery(route, { range: range.id, start: null, end: null })}>
                {range.label}
              </button>
            ))}
          </div>
          <span className="flex items-center gap-1.5">
            <DateInput label="Start date" value={filters.start} min={scope.first_day} max={filters.end}
                       onChange={(start) => setQuery(route, { range: "custom", start, end: filters.end })} />
            <span className="text-muted">to</span>
            <DateInput label="End date" value={filters.end} min={filters.start} max={scope.last_day}
                       onChange={(end) => setQuery(route, { range: "custom", start: filters.start, end })} />
          </span>
        </div>
        <p className="text-xs text-muted">
          Showing <span className="num text-ink">{day(filters.start, true)} – {day(filters.end, true)}</span> · data available{" "}
          <span className="num">{day(scope.first_day, true)} – {day(scope.last_day, true)}</span> ({span} days)
        </p>
      </div>
    </div>
  );
}

/** Dates outside the data's own range cannot be picked, so the picker never drifts to today. */
function DateInput(props: { value: string; min: string; max: string; label: string; onChange: (value: string) => void }) {
  const inRange = (value: string) => value >= props.min && value <= props.max;
  return (
    <input type="date" aria-label={props.label} value={props.value} min={props.min} max={props.max}
           onChange={(event) => inRange(event.target.value) && props.onChange(event.target.value)}
           className="rounded-sm border border-line bg-surface px-2 py-1.5 font-mono text-[12px] hover:border-ink" />
  );
}
