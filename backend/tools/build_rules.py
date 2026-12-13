"""Generate a FOCUS Lens rule file from a FOCUS_Spec checkout.

Usage:
    git clone --depth 1 --branch v1.2 https://github.com/FinOps-Open-Cost-and-Usage-Spec/FOCUS_Spec
    python backend/tools/build_rules.py FOCUS_Spec/specification/columns 1.2 backend/lens/rules/focus-1.2.json
"""

import json
import pathlib
import re
import sys


def clean(text: str) -> str:
    text = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", text)
    return re.sub(r"\s+", " ", text.replace("*", "")).strip()


def sections(markdown: str) -> dict[str, list[str]]:
    out: dict[str, list[str]] = {}
    current = None
    for line in markdown.splitlines():
        if line.startswith("## "):
            current = line[3:].strip().lower()
            out[current] = []
        elif current:
            out[current].append(line)
    return out


def table_rows(lines: list[str]) -> list[list[str]]:
    rows = []
    for line in lines:
        stripped = line.strip()
        if stripped.startswith("|") and not re.match(r"^\|\s*:?-", stripped):
            rows.append([clean(cell) for cell in stripped.strip("|").split("|")])
    return rows


def parse_column(path: pathlib.Path) -> dict | None:
    parts = sections(path.read_text())
    if "column id" not in parts:
        return None
    constraint_lines = next(v for k, v in parts.items() if k.startswith("content constraint"))
    split = next((i for i, line in enumerate(constraint_lines) if "allowed values:" in line.lower()), None)
    constraints = {row[0]: row[1] for row in table_rows(constraint_lines[:split])[1:] if len(row) >= 2}
    display_name = clean(" ".join(parts.get("display name", [])))
    allowed = []
    if split is not None:
        header, *rows = table_rows(constraint_lines[split:])
        value_index = header.index(display_name) if display_name in header else 0
        allowed = [row[value_index] for row in rows]
    return {
        "name": clean(" ".join(parts["column id"])),
        "displayName": display_name,
        "level": constraints.get("Feature level", "").split()[0].lower(),
        "nullable": constraints.get("Allows nulls", "True").lower().startswith("true"),
        "type": constraints.get("Data type", "String").split()[0].lower(),
        "allowed": allowed,
        "format": constraints.get("Value format", ""),
        "introduced": clean(" ".join(parts.get("introduced (version)", []))),
    }


def main() -> None:
    source, version, target = pathlib.Path(sys.argv[1]), sys.argv[2], pathlib.Path(sys.argv[3])
    columns = [c for c in (parse_column(p) for p in sorted(source.glob("*.md"))) if c]
    target.write_text(
        json.dumps(
            {
                "version": version,
                "source": f"https://github.com/FinOps-Open-Cost-and-Usage-Spec/FOCUS_Spec/tree/v{version}/specification/columns",
                "columns": columns,
            },
            indent=2,
        )
        + "\n"
    )
    print(f"{len(columns)} columns -> {target}")


if __name__ == "__main__":
    main()
