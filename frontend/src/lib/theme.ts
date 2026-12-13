export const THEMES = [
  { id: "paper", label: "Paper" },
  { id: "ink", label: "Ink" },
  { id: "slate", label: "Slate" },
  { id: "terminal", label: "Terminal" },
  { id: "contrast", label: "High contrast" },
] as const;

export type ThemeId = (typeof THEMES)[number]["id"];

const STORAGE_KEY = "focus-lens-theme";

/** A ?theme= link parameter wins over the stored choice, so a view can be shared in a given theme. */
export function currentTheme(): ThemeId {
  const stored = new URLSearchParams(window.location.search).get("theme") ?? localStorage.getItem(STORAGE_KEY);
  return THEMES.some((theme) => theme.id === stored) ? (stored as ThemeId) : "paper";
}

export function setTheme(theme: ThemeId) {
  localStorage.setItem(STORAGE_KEY, theme);
  document.documentElement.dataset.theme = theme;
}

export function applyStoredTheme() {
  document.documentElement.dataset.theme = currentTheme();
}

export const SERIES = ["var(--s1)", "var(--s2)", "var(--s3)", "var(--s4)", "var(--s5)", "var(--s6)", "var(--s7)", "var(--s8)"];
export const OTHER = "var(--s-other)";
export const REST = "All others";

/** Colour follows the entity: the same names always map to the same slots. */
export function colorsFor(names: string[]): Record<string, string> {
  const colors: Record<string, string> = {};
  [...new Set(names)]
    .filter((name) => name !== REST)
    .sort()
    .forEach((name, index) => {
      colors[name] = index < SERIES.length ? SERIES[index] : OTHER;
    });
  colors[REST] = OTHER;
  return colors;
}
