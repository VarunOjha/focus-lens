import { percent } from "../lib/format";

export interface BarItem {
  key: string;
  value: number;
  note?: string;
  color?: string;
}

interface Props {
  items: BarItem[];
  format: (value: number) => string;
  total?: number;
  onSelect?: (key: string) => void;
  selected?: string | null;
}

/** Ranked horizontal bars. Bars share one scale; negative values sit on the same track in a neutral colour. */
export function BarList({ items, format, total, onSelect, selected }: Props) {
  const max = Math.max(...items.map((item) => Math.abs(item.value)), 1e-9);
  return (
    <ul className="flex flex-col">
      {items.map((item) => {
        const Row = onSelect ? "button" : "div";
        const active = selected === item.key;
        return (
          <li key={item.key}>
            <Row
              {...(onSelect ? { type: "button" as const, onClick: () => onSelect(item.key), "aria-pressed": active } : {})}
              className={`grid w-full grid-cols-[minmax(0,2fr)_minmax(0,3fr)_6.5rem_2.75rem] items-center gap-3 rounded-sm px-2 py-1.5 text-left text-[13px] ${
                onSelect ? "hover:bg-well" : ""
              } ${active ? "bg-well" : ""}`}
              title={item.key}
            >
              <span className="truncate">
                {item.key}
                {item.note && <span className="ml-2 text-xs text-faint">{item.note}</span>}
              </span>
              <span className="h-2.5 rounded-[2px] bg-well">
                <span
                  className="block h-full rounded-r-[3px]"
                  style={{
                    width: `${(Math.abs(item.value) / max) * 100}%`,
                    background: item.value < 0 ? "var(--s-other)" : item.color ?? "var(--s1)",
                  }}
                />
              </span>
              <span className="num text-right">{format(item.value)}</span>
              <span className="num text-right text-xs text-muted">{total ? percent(item.value / total) : ""}</span>
            </Row>
          </li>
        );
      })}
    </ul>
  );
}
