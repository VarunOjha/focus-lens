import { useState } from "react";

import { day as dayLabel, niceTicks } from "../lib/format";
import { MARGIN, scaleLinear, Tooltip, TooltipRow, useWidth, XAxis, YAxis } from "./base";

export interface ColumnSeries {
  key: string;
  color: string;
  values: number[];
}

interface Props {
  days: string[];
  series: ColumnSeries[];
  format: (value: number, compact?: boolean) => string;
  marks?: Record<string, string>;
  height?: number;
}

const MAX_BAR = 24;
const GAP = 2;

function roundedTop(x: number, y: number, width: number, height: number, radius: number): string {
  const r = Math.min(radius, width / 2, height);
  return `M${x},${y + height} V${y + r} Q${x},${y} ${x + r},${y} H${x + width - r} Q${x + width},${y} ${x + width},${y + r} V${y + height} Z`;
}

/** Stacked daily columns. Positive values stack up from zero, negative values (credits) stack down. */
export function TimeColumns({ days, series, format, marks = {}, height = 260 }: Props) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);

  const positive = days.map((_, i) => series.reduce((sum, s) => sum + Math.max(s.values[i] ?? 0, 0), 0));
  const negative = days.map((_, i) => series.reduce((sum, s) => sum + Math.min(s.values[i] ?? 0, 0), 0));
  const ticks = niceTicks(Math.min(0, ...negative), Math.max(0, ...positive, 1e-9));
  const y = scaleLinear(ticks[0], ticks[ticks.length - 1], height - MARGIN.bottom, MARGIN.top);
  const band = Math.max((width - MARGIN.left - MARGIN.right) / Math.max(days.length, 1), 0);
  const bar = Math.max(Math.min(band * 0.72, MAX_BAR), 1);
  const center = (index: number) => MARGIN.left + band * (index + 0.5);
  const gap = bar >= 6 ? GAP : 0;

  const onMove = (event: React.MouseEvent<SVGSVGElement>) => {
    const offset = event.clientX - event.currentTarget.getBoundingClientRect().left - MARGIN.left;
    const index = Math.floor(offset / band);
    setHover(index >= 0 && index < days.length ? index : null);
  };

  return (
    <div ref={ref} className="relative">
      {width > 0 && (
        <svg width={width} height={height} onMouseMove={onMove} onMouseLeave={() => setHover(null)} role="img"
             aria-label="Daily cost, stacked">
          <YAxis ticks={ticks} y={y} width={width} format={(v) => format(v, true)} />
          {hover != null && <rect x={MARGIN.left + band * hover} y={MARGIN.top} width={band} height={height - MARGIN.top - MARGIN.bottom} fill="rgb(var(--well))" />}
          {days.map((dayKey, i) => {
            let up = 0;
            let down = 0;
            const lastPositive = series.map((s) => s.values[i] ?? 0).findLastIndex((v) => v > 0);
            return (
              <g key={dayKey}>
                {series.map((s, index) => {
                  const value = s.values[i] ?? 0;
                  if (!value) return null;
                  const from = value > 0 ? up : down;
                  const to = from + value;
                  if (value > 0) up = to;
                  else down = to;
                  const top = y(Math.max(from, to));
                  const size = Math.abs(y(from) - y(to));
                  const inset = size > gap + 1 ? gap : 0;
                  const x = center(i) - bar / 2;
                  return index === lastPositive && bar >= 6
                    ? <path key={s.key} d={roundedTop(x, top, bar, size - inset, 4)} fill={s.color} />
                    : <rect key={s.key} x={x} y={value > 0 ? top : top + inset} width={bar} height={Math.max(size - inset, 0.5)} fill={s.color} />;
                })}
                {marks[dayKey] && (
                  <path d={`M${center(i) - 4},${height - MARGIN.bottom + 9} h8 l-4,-7 z`} fill="rgb(var(--danger))">
                    <title>{marks[dayKey]}</title>
                  </path>
                )}
              </g>
            );
          })}
          <XAxis labels={days.map((d) => dayLabel(d))} x={center} y={height - 4} />
        </svg>
      )}
      {hover != null && (
        <Tooltip x={center(hover)} width={width}>
          <div className="mb-1 font-medium">{dayLabel(days[hover], true)}</div>
          {series.filter((s) => s.values[hover]).map((s) => (
            <TooltipRow key={s.key} color={s.color} label={s.key} value={format(s.values[hover])} />
          ))}
          {series.length > 1 && (
            <div className="mt-1 border-t border-hair pt-1">
              <TooltipRow label="Total" value={format(positive[hover] + negative[hover])} />
            </div>
          )}
          {marks[days[hover]] && <div className="mt-1 text-danger">{marks[days[hover]]}</div>}
        </Tooltip>
      )}
    </div>
  );
}
