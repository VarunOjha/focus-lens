import { Checkbox, type Selection } from "../components/controls";
import { percent } from "../lib/format";

export interface BarItem {
  key: string;
  value: number;
  color?: string;
}

interface Props {
  items: BarItem[];
  format: (value: number) => string;
  selection?: Selection;
  onOpen?: (key: string) => void;
}

/**
 * Ranked horizontal bars on one shared scale. With a selection, each row has a
 * checkbox; unticked rows leave the scale and the shares.
 */
export function BarList({ items, format, selection, onOpen }: Props) {
  const shown = items.filter((item) => !selection || selection.isOn(item.key));
  const max = Math.max(...shown.map((item) => Math.abs(item.value)), 1e-9);
  const total = shown.reduce((sum, item) => sum + item.value, 0);
  return (
    <ul className="flex flex-col">
      {items.map((item) => {
        const on = !selection || selection.isOn(item.key);
        return (
          <li key={item.key} className="grid grid-cols-[auto_minmax(0,2fr)_minmax(0,3fr)_6.5rem_2.75rem] items-center gap-3 rounded-sm px-2 py-1.5 text-[13px] hover:bg-well">
            {selection ? (
              <button type="button" aria-pressed={on} aria-label={`${on ? "Hide" : "Show"} ${item.key}`} onClick={() => selection.toggle(item.key)}>
                <Checkbox on={on} color={item.color} />
              </button>
            ) : <span />}
            {onOpen ? (
              <button type="button" className={`truncate text-left underline-offset-2 hover:underline ${on ? "" : "text-faint line-through"}`}
                      title={`Look inside ${item.key}`} onClick={() => onOpen(item.key)}>
                {item.key}
              </button>
            ) : (
              <span className={`truncate ${on ? "" : "text-faint line-through"}`} title={item.key}>{item.key}</span>
            )}
            <span className="h-2.5 rounded-[2px] bg-well">
              {on && (
                <span className="block h-full rounded-r-[3px]"
                      style={{ width: `${(Math.abs(item.value) / max) * 100}%`, background: item.value < 0 ? "var(--s-other)" : item.color ?? "var(--s1)" }} />
              )}
            </span>
            <span className={`num text-right ${on ? "" : "text-faint"}`}>{format(item.value)}</span>
            <span className="num text-right text-xs text-muted">{on && total ? percent(item.value / total) : ""}</span>
          </li>
        );
      })}
    </ul>
  );
}
