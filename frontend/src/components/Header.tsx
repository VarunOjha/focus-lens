import { Palette } from "lucide-react";
import { useState } from "react";

import { currentTheme, setTheme, THEMES, type ThemeId } from "../lib/theme";

export function Header() {
  const [theme, setCurrent] = useState<ThemeId>(currentTheme);
  const choose = (id: ThemeId) => {
    setTheme(id);
    setCurrent(id);
  };
  return (
    <header data-ref="SH-02" className="sticky top-0 z-40 border-b border-ink bg-paper">
      <div className="mx-auto flex max-w-[1320px] items-center justify-between px-6 py-3">
        <a data-ref="SH-03" href="#/" className="flex items-baseline gap-3">
          <span className="font-mono text-sm font-bold tracking-chrome">FOCUS LENS</span>
          <span className="chrome hidden sm:inline">cloud cost, from your FOCUS files</span>
        </a>
        <label data-ref="SH-04" className="flex items-center gap-2">
          <Palette size={14} className="text-muted" aria-hidden />
          <span className="sr-only">Theme</span>
          <select
            value={theme}
            onChange={(event) => choose(event.target.value as ThemeId)}
            className="rounded-sm border border-line bg-surface px-2 py-1 font-mono text-[11px] uppercase tracking-chrome"
          >
            {THEMES.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
          </select>
        </label>
      </div>
    </header>
  );
}
