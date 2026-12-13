import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

export function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!ref.current) return;
    setWidth(ref.current.getBoundingClientRect().width);
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

export const MARGIN = { top: 10, right: 10, bottom: 24, left: 54 };

export function scaleLinear(domainMin: number, domainMax: number, rangeMin: number, rangeMax: number) {
  const span = domainMax - domainMin || 1;
  return (value: number) => rangeMin + ((value - domainMin) / span) * (rangeMax - rangeMin);
}

/** Evenly spaced label positions along a day axis, at most `target` of them. */
export function labelIndexes(length: number, target = 6): number[] {
  if (length <= target) return Array.from({ length }, (_, index) => index);
  const step = Math.ceil(length / target);
  const indexes: number[] = [];
  for (let index = 0; index < length; index += step) indexes.push(index);
  return indexes;
}

export function Tooltip({ x, width, children }: { x: number; width: number; children: ReactNode }) {
  const onRight = x < width * 0.6;
  return (
    <div
      className="pointer-events-none absolute top-1 z-20 min-w-[150px] rounded-sm border border-ink bg-surface px-3 py-2 text-xs shadow-flatSoft"
      style={onRight ? { left: x + 12 } : { right: width - x + 12 }}
    >
      {children}
    </div>
  );
}

export function TooltipRow({ color, label, value }: { color?: string; label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 py-px">
      <span className="flex items-center gap-1.5 text-muted">
        {color && <span className="h-2 w-2 rounded-[2px]" style={{ background: color }} aria-hidden />}
        {label}
      </span>
      <span className="num">{value}</span>
    </div>
  );
}

export function YAxis(props: { ticks: number[]; y: (value: number) => number; width: number; format: (value: number) => string }) {
  return (
    <g>
      {props.ticks.map((tick) => (
        <g key={tick}>
          <line x1={MARGIN.left} x2={props.width - MARGIN.right} y1={props.y(tick)} y2={props.y(tick)}
                stroke={tick === 0 ? "rgb(var(--line))" : "rgb(var(--hair))"} strokeWidth={1} />
          <text x={MARGIN.left - 8} y={props.y(tick)} dy="0.32em" textAnchor="end" className="num fill-muted text-[10px]">
            {props.format(tick)}
          </text>
        </g>
      ))}
    </g>
  );
}

export function XAxis(props: { labels: string[]; x: (index: number) => number; y: number }) {
  return (
    <g>
      {labelIndexes(props.labels.length).map((index) => (
        <text key={index} x={props.x(index)} y={props.y} textAnchor="middle" className="num fill-muted text-[10px]">
          {props.labels[index]}
        </text>
      ))}
    </g>
  );
}
