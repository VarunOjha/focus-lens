import json
from dataclasses import dataclass
from functools import cache
from pathlib import Path

from .. import config

RULES_DIR = Path(__file__).resolve().parent.parent / "rules"


@dataclass(frozen=True)
class Format:
    """A value format from the specification, expressed as a regular expression."""

    pattern: str
    describe: str
    example: str


@dataclass(frozen=True)
class Column:
    name: str
    level: str
    nullable: bool
    type: str
    allowed: tuple[str, ...]
    introduced: str
    format: Format | None


@dataclass(frozen=True)
class RuleSet:
    version: str
    columns: tuple[Column, ...]

    def get(self, name: str) -> Column | None:
        return next((c for c in self.columns if c.name == name), None)

    @property
    def names(self) -> set[str]:
        return {c.name for c in self.columns}


@cache
def formats() -> dict[str, Format]:
    """Formats keyed by each name the specification has used for them, ignoring case and punctuation."""
    raw = json.loads((RULES_DIR / "formats.json").read_text())
    return {
        normalise(name): Format(f["pattern"], f["describe"], f["example"])
        for f in raw.values()
        for name in f["matches"]
    }


def normalise(format_name: str) -> str:
    return "".join(ch for ch in format_name.lower() if ch.isalnum())


@cache
def load(version: str) -> RuleSet:
    raw = json.loads((RULES_DIR / f"focus-{version}.json").read_text())
    columns = tuple(
        Column(c["name"], c["level"], c["nullable"], c["type"], tuple(c["allowed"]), c["introduced"],
               formats().get(normalise(c.get("format", ""))))
        for c in raw["columns"]
    )
    return RuleSet(raw["version"], columns)


def detect_version(present: set[str]) -> str:
    """Pick the newest supported version whose own columns appear in the file."""
    versions = sorted(config.SUPPORTED_VERSIONS, reverse=True)
    for newer, older in zip(versions, versions[1:]):
        added = load(newer).names - load(older).names
        if present & added:
            return newer
    return versions[-1]
