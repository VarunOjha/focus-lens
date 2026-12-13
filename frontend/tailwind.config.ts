import type { Config } from "tailwindcss";

const token = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

// Every colour is a theme token defined in src/index.css. Components never use literals.
const config: Config = {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        paper: token("paper"),
        surface: token("surface"),
        well: token("well"),
        ink: token("ink"),
        muted: token("muted"),
        faint: token("faint"),
        line: token("line"),
        hair: token("hair"),
        good: token("good"),
        warn: token("warn"),
        danger: token("danger"),
      },
      fontFamily: {
        mono: ["'JetBrains Mono'", "ui-monospace", "monospace"],
        sans: ["'Inter'", "ui-sans-serif", "system-ui", "sans-serif"],
      },
      letterSpacing: { chrome: "0.16em" },
      boxShadow: {
        flat: "4px 4px 0 rgb(var(--ink))",
        flatSoft: "3px 3px 0 rgb(var(--line))",
      },
    },
  },
  plugins: [],
};

export default config;
