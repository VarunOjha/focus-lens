import { AllNone, Checkbox, type Selection } from "../components/controls";
import { percent } from "../lib/format";

export interface Part {
  key: string;
  value: number;
  color: string;
}

/** One bar split into its positive parts, with every part listed underneath. Unticked parts leave the bar. */
export function SegmentedBar({ parts, format, selection }: { parts: Part[]; format: (value: number) => string; selection: Selection }) {
  const positive = parts.filter((part) => part.value > 0 && selection.isOn(part.key));
  const total = positive.reduce((sum, part) => sum + part.value, 0);
  return (
    <div>
      <div className="flex h-3.5 gap-0.5 rounded-[2px] bg-well" role="img" aria-label="Share of total">
        {positive.map((part) => (
          <div key={part.key} className="h-full rounded-[2px]" title={`${part.key}: ${format(part.value)}`}
               style={{ width: `${(part.value / total) * 100}%`, background: part.color, minWidth: 2 }} />
        ))}
      </div>
      <div className="mt-3"><AllNone selection={selection} /></div>
      <table className="mt-1 w-full text-[13px]">
        <tbody>
          {parts.map((part) => {
            const on = selection.isOn(part.key);
            return (
              <tr key={part.key} className="border-b border-hair last:border-0">
                <td className="py-1.5">
                  <button type="button" aria-pressed={on} onClick={() => selection.toggle(part.key)}
                          className={`flex items-center gap-2 ${on ? "" : "text-faint line-through"}`}>
                    <Checkbox on={on} color={part.color} />
                    {part.key}
                  </button>
                </td>
                <td className={`num py-1.5 text-right ${on ? "" : "text-faint"}`}>{format(part.value)}</td>
                <td className="num w-14 py-1.5 text-right text-xs text-muted">{on && part.value > 0 ? percent(part.value / total) : ""}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

interface MatrixProps {
  rows: string[];
  cols: string[];
  value: (row: string, col: string) => number | null;
  format: (value: number) => string;
}

/** Table shaded by magnitude: one hue, light to dark. */
export function HeatMatrix({ rows, cols, value, format }: MatrixProps) {
  const max = Math.max(...rows.flatMap((row) => cols.map((col) => Math.abs(value(row, col) ?? 0))), 1e-9);
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-separate border-spacing-0.5 text-[12px]">
        <thead>
          <tr>
            <th />
            {cols.map((col) => <th key={col} className="chrome px-2 pb-1 text-right font-normal">{col}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row}>
              <th className="max-w-[180px] truncate pr-3 text-left font-normal" title={row}>{row}</th>
              {cols.map((col) => {
                const cell = value(row, col);
                const intensity = cell == null ? 0 : Math.sqrt(Math.abs(cell) / max);
                return (
                  <td key={col} className="num rounded-[2px] px-2 py-1.5 text-right"
                      style={{
                        background: cell == null ? "rgb(var(--well))" : `color-mix(in oklab, var(--s1) ${Math.round(intensity * 100)}%, rgb(var(--surface)))`,
                      }}>
                    {cell == null ? "" : format(cell)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export interface Step {
  label: string;
  value: number;
  kind: "total" | "change";
}

/** Totals stand on the baseline; each change floats from the running total it adjusts. */
export function Waterfall({ steps, format }: { steps: Step[]; format: (value: number) => string }) {
  const height = 200;
  const top = 26;
  let running = 0;
  const bars = steps.map((step) => {
    const from = step.kind === "total" ? 0 : running;
    const to = step.kind === "total" ? step.value : running + step.value;
    running = to;
    return { ...step, low: Math.min(from, to), high: Math.max(from, to) };
  });
  const max = Math.max(...bars.map((bar) => bar.high), 1e-9);
  const y = (value: number) => top + (1 - value / max) * (height - top);
  return (
    <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
      {bars.map((bar) => (
        <div key={bar.label} className="flex flex-col items-center">
          <svg width="100%" height={height} preserveAspectRatio="none" role="img" aria-label={`${bar.label}: ${format(bar.value)}`}>
            <text x="50%" y={y(bar.high) - 8} textAnchor="middle" className="num fill-ink text-[12px]">{format(bar.value)}</text>
            <rect x="25%" width="50%" y={y(bar.high)} height={Math.max(y(bar.low) - y(bar.high), 1)} rx={bar.kind === "total" ? 3 : 0}
                  fill={bar.kind === "total" ? "var(--s1)" : bar.value <= 0 ? "rgb(var(--good))" : "rgb(var(--danger))"} />
            <line x1="0" x2="100%" y1={height - 0.5} y2={height - 0.5} stroke="rgb(var(--line))" />
          </svg>
          <div className="mt-2 text-center text-xs text-muted">{bar.label}</div>
        </div>
      ))}
    </div>
  );
}

interface StripProps {
  days: string[];
  rows: { label: string; counts: Record<string, number> }[];
  describe: (day: string, count: number) => string;
}

/** One cell per day per provider: filled where the file has rows, empty where it has none. */
export function CoverageStrip({ days, rows, describe }: StripProps) {
  const max = Math.max(...rows.flatMap((row) => Object.values(row.counts)), 1);
  return (
    <div className="flex flex-col gap-2">
      {rows.map((row) => (
        <div key={row.label} className="grid grid-cols-[9rem_minmax(0,1fr)] items-center gap-3">
          <span className="truncate text-[13px]">{row.label}</span>
          <div className="grid gap-px" style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}>
            {days.map((day) => {
              const count = row.counts[day] ?? 0;
              const strength = 35 + Math.round(Math.sqrt(count / max) * 65);
              return (
                <div key={day} className="h-4 rounded-[1px]" title={describe(day, count)}
                     style={{ background: count ? `color-mix(in oklab, var(--s1) ${strength}%, rgb(var(--surface)))` : "rgb(var(--well))" }} />
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
