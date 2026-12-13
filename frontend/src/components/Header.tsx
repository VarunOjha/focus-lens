import { useState } from "react";

import { currentTheme, setTheme, THEMES, type ThemeId } from "../lib/theme";
import { Select } from "./controls";

export function Header() {
  const [theme, setCurrent] = useState<ThemeId>(currentTheme);
  const choose = (id: ThemeId) => {
    setTheme(id);
    setCurrent(id);
  };
  return (
    <header data-ref="SH-02" className="sticky top-0 z-40 border-b border-ink bg-paper">
      <div className="mx-auto flex max-w-[1320px] items-center justify-between px-6 py-2.5">
        <a data-ref="SH-03" href="#/" className="flex items-baseline gap-3">
          <span className="font-mono text-sm font-bold tracking-chrome">FOCUS LENS</span>
          <span className="chrome hidden sm:inline">cloud cost, from your FOCUS datasets</span>
        </a>
        <Select id="SH-04" label="Theme" value={theme} align="right" onChange={choose}
                options={THEMES.map((option) => ({ value: option.id, label: option.label }))} />
      </div>
    </header>
  );
}
