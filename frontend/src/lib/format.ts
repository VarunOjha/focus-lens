export function money(value: number | null | undefined, currency: string, compact = false): string {
  if (value == null || Number.isNaN(value)) return "–";
  if (compact && value === 0) return "0";
  const large = Math.abs(value) >= 1000;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    notation: compact && large ? "compact" : "standard",
    maximumFractionDigits: compact && large ? 1 : large ? 0 : 2,
    minimumFractionDigits: large ? 0 : 2,
  }).format(value);
}

export function count(value: number | null | undefined): string {
  return value == null ? "–" : new Intl.NumberFormat("en-US").format(value);
}

export function compact(value: number): string {
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

export function percent(value: number | null | undefined, digits = 0): string {
  if (value == null || !Number.isFinite(value)) return "–";
  return `${(value * 100).toFixed(digits)}%`;
}

export function signedPercent(value: number): string {
  return `${value >= 0 ? "+" : "−"}${Math.abs(value * 100).toFixed(1)}%`;
}

const DAY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const DAY_YEAR = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

export function day(iso: string, withYear = false): string {
  return (withYear ? DAY_YEAR : DAY).format(new Date(`${iso}T00:00:00Z`));
}

const MOMENT = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** A timestamp in the viewer's own time zone, for "processed at" labels. */
export function moment(iso: string): string {
  return MOMENT.format(new Date(iso));
}

export function addDays(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function daysBetween(start: string, end: string): string[] {
  const days: string[] = [];
  for (let cursor = start; cursor <= end; cursor = addDays(cursor, 1)) days.push(cursor);
  return days;
}

export function bytes(value: number): string {
  const units = ["B", "KB", "MB", "GB"];
  let index = 0;
  let size = value;
  while (size >= 1024 && index < units.length - 1) {
    size /= 1024;
    index += 1;
  }
  return `${size.toFixed(size >= 10 || index === 0 ? 0 : 1)} ${units[index]}`;
}

/** Round axis maximum up to a clean number and return evenly spaced ticks. */
export function niceTicks(min: number, max: number, target = 4): number[] {
  if (min === max) return [min, max || 1];
  const rough = (max - min) / target;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= rough) ?? rough;
  const ticks: number[] = [];
  for (let tick = Math.floor(min / step) * step; tick < max + step; tick += step) ticks.push(Number(tick.toPrecision(12)));
  return ticks;
}
