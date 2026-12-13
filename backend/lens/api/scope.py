"""The slice of data a dashboard request looks at: files, dates, providers, currency and cost metric."""

from dataclasses import dataclass
from datetime import date

from fastapi import HTTPException, Query

from .. import db

METRICS = ("billed", "effective", "list")

WHERE = (
    "file_id = ANY(%(files)s) AND charge_date BETWEEN %(start)s AND %(end)s AND currency = %(currency)s "
    "AND (%(providers)s::text[] IS NULL OR provider = ANY(%(providers)s))"
)


@dataclass
class Scope:
    files: list[int]
    start: date
    end: date
    currency: str
    metric: str
    providers: list[str] | None

    @property
    def params(self) -> dict:
        return {"files": self.files, "start": self.start, "end": self.end, "currency": self.currency, "providers": self.providers}

    @property
    def days(self) -> int:
        return (self.end - self.start).days + 1


def ready_files(dataset: str | None) -> list[dict]:
    """Loaded files of one dataset, or of every dataset when none is named."""
    rows = db.query(
        "SELECT * FROM lens.files WHERE status = 'ready' AND (%(dataset)s::text IS NULL OR dataset = %(dataset)s) ORDER BY name",
        {"dataset": dataset},
    )
    if not rows:
        raise HTTPException(404, "No loaded data matches this selection")
    return rows


def resolve(
    dataset: str | None = Query(None),
    start: date | None = None,
    end: date | None = None,
    providers: str | None = None,
    currency: str | None = None,
    metric: str = "billed",
) -> Scope:
    rows = ready_files(dataset)
    if metric not in METRICS:
        raise HTTPException(400, f"metric must be one of {', '.join(METRICS)}")
    currencies = [c for row in rows for c in row["currencies"]]
    return Scope(
        files=[row["id"] for row in rows],
        start=start or min(row["period_start"] for row in rows),
        end=end or max(row["period_end"] for row in rows),
        currency=currency or max(currencies, key=currencies.count),
        metric=metric,
        providers=[p for p in providers.split(",") if p] if providers else None,
    )
