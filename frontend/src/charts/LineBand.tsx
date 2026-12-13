import { useState } from "react";

import { day as dayLabel, niceTicks } from "../lib/format";
import { MARGIN, scaleLinear, Tooltip, TooltipRow, useWidth, XAxis, YAxis } from "./base";

export interface Line {
  key: string;
  color: string;
  values: (number | null)[];
  area?: boolean;
  thin?: boolean;
}

interface Props {
  days: string[];
  lines: Line[];
  format: (value: number, compact?: boolean) => string;
  band?: { low: (number | null)[]; high: (number | null)[]; label: string };
  marks?: number[];
  height?: number;
}

function path(values: (number | null)[], x: (i: number) => number, y: (v: number) => number): string {
  let d = "";
  let drawing = false;
  values.forEach((value, index) => {
    if (value == null) {
      drawing = false;
      return;
    }
    d += `${drawing ? "L" : "M"}${x(index)},${y(value)} `;
    drawing = true;
  });
  return d;
}

/** Lines over days, with an optional expected-range band and marked points on the first line. */
export function LineBand({ days, lines, format, band, marks = [], height = 240 }: Props) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);

  const all = [...lines.flatMap((line) => line.values), ...(band?.high ?? [])].filter((v): v is number => v != null);
  const ticks = niceTicks(Math.min(0, ...all), Math.max(...all, 1e-9));
  const y = scaleLinear(ticks[0], ticks[ticks.length - 1], height - MARGIN.bottom, MARGIN.top);
  const inner = width - MARGIN.left - MARGIN.right;
  const x = (index: number) => MARGIN.left + (days.length > 1 ? (inner * index) / (days.length - 1) : inner / 2);

  const onMove = (event: React.MouseEvent<SVGSVGElement>) => {
    const offset = event.clientX - event.currentTarget.getBoundingClientRect().left - MARGIN.left;
    const index = Math.round((offset / Math.max(inner, 1)) * (days.length - 1));
    setHover(index >= 0 && index < days.length ? index : null);
  };

  const bandPath = () => {
    if (!band) return "";
    const points = days.map((_, i) => i).filter((i) => band.low[i] != null && band.high[i] != null);
    if (points.length < 2) return "";
    const upper = points.map((i) => `${x(i)},${y(band.high[i]!)}`).join(" L");
    const lower = [...points].reverse().map((i) => `${x(i)},${y(band.low[i]!)}`).join(" L");
    return `M${upper} L${lower} Z`;
  };

  return (
    <div ref={ref} className="relative">
      {width > 0 && (
        <svg width={width} height={height} onMouseMove={onMove} onMouseLeave={() => setHover(null)} role="img" aria-label="Cost over time">
          <YAxis ticks={ticks} y={y} width={width} format={(v) => format(v, true)} />
          {band && <path d={bandPath()} fill="rgb(var(--muted))" opacity={0.14} />}
          {lines.map((line) => (
            <g key={line.key}>
              {line.area && (
                <path d={`${path(line.values, x, y)} L${x(days.length - 1)},${y(0)} L${x(0)},${y(0)} Z`} fill={line.color} opacity={0.1} />
              )}
              <path d={path(line.values, x, y)} fill="none" stroke={line.color} strokeWidth={line.thin ? 1 : 2}
                    strokeLinejoin="round" strokeLinecap="round" />
            </g>
          ))}
          {marks.map((index) => lines[0].values[index] != null && (
            <circle key={index} cx={x(index)} cy={y(lines[0].values[index]!)} r={5} fill="rgb(var(--danger))"
                    stroke="rgb(var(--surface))" strokeWidth={2} />
          ))}
          {hover != null && (
            <line x1={x(hover)} x2={x(hover)} y1={MARGIN.top} y2={height - MARGIN.bottom} stroke="rgb(var(--ink))" strokeWidth={1} />
          )}
          <XAxis labels={days.map((d) => dayLabel(d))} x={x} y={height - 4} />
        </svg>
      )}
      {hover != null && (
        <Tooltip x={x(hover)} width={width}>
          <div className="mb-1 font-medium">{dayLabel(days[hover], true)}</div>
          {lines.map((line) => line.values[hover] != null && (
            <TooltipRow key={line.key} color={line.color} label={line.key} value={format(line.values[hover]!)} />
          ))}
          {band && band.low[hover] != null && (
            <TooltipRow label={band.label} value={`${format(band.low[hover]!)} – ${format(band.high[hover]!)}`} />
          )}
        </Tooltip>
      )}
    </div>
  );
}
