"""SQL behind each dashboard segment. Every function takes a Scope and returns plain dicts."""

from datetime import timedelta
from statistics import median

from .. import config, db
from .scope import WHERE, Scope

DIMENSIONS = ("provider", "service_category", "service_name", "region", "sub_account", "charge_category", "pricing_category")
REST = "All others"
SEVERITY_ORDER = "CASE severity WHEN 'blocker' THEN 0 WHEN 'error' THEN 1 WHEN 'warning' THEN 2 ELSE 3 END"


def anomaly_metric(scope: Scope) -> str:
    return "effective" if scope.metric == "effective" else "billed"


def scope_info(scope: Scope, files: list[dict]) -> dict:
    issues = db.query(
        f"""
        SELECT file_id, rule_id, severity, provider, title, detail, expected, affects
        FROM lens.issues
        WHERE file_id = ANY(%s) AND affects <> '[]'
        ORDER BY {SEVERITY_ORDER}
        """,
        (scope.files,),
    )
    providers: dict[str, dict] = {}
    for row in files:
        for p in row["providers"]:
            seen = providers.setdefault(p["name"], {"name": p["name"], "first_day": p["first_day"], "last_day": p["last_day"]})
            seen["first_day"] = min(seen["first_day"], p["first_day"])
            seen["last_day"] = max(seen["last_day"], p["last_day"])
    capabilities = {key: any(row["capabilities"].get(key) for row in files) for key in files[0]["capabilities"]}
    return {
        "files": [{"id": r["id"], "name": r["name"], "dataset": r["dataset"], "focus_version": r["focus_version"]} for r in files],
        "first_day": min(r["period_start"] for r in files),
        "last_day": max(r["period_end"] for r in files),
        "providers": sorted(providers.values(), key=lambda p: p["name"]),
        "currencies": sorted({c for r in files for c in r["currencies"]}),
        "currency": scope.currency,
        "capabilities": capabilities,
        "cautions": issues,
        "notices": workspace_notices(files),
    }


def workspace_notices(files: list[dict]) -> list[str]:
    notices = []
    versions = sorted({r["focus_version"] for r in files})
    if len(versions) > 1:
        notices.append(f"Files use FOCUS versions {', '.join(versions)}. They are combined on the columns they share.")
    overlaps = [
        (first["name"], second["name"], a["name"])
        for index, first in enumerate(files)
        for second in files[index + 1:]
        for a in first["providers"]
        for b in second["providers"]
        if a["name"] == b["name"] and a["first_day"] <= b["last_day"] and b["first_day"] <= a["last_day"]
    ]
    if overlaps:
        first, second, provider = overlaps[0]
        more = f" and {len(overlaps) - 1} more pair(s)" if len(overlaps) > 1 else ""
        notices.append(
            f"{first} and {second} both hold {provider} charges for overlapping dates{more}. "
            "If files describe the same accounts, totals are counted twice."
        )
    return notices


def pulse(scope: Scope) -> dict:
    m = scope.metric
    daily = db.query(
        f"""
        SELECT charge_date AS day, provider, coalesce(charge_category, '(none)') AS category, sum({m}) AS value
        FROM lens.daily WHERE {WHERE} GROUP BY 1, 2, 3 ORDER BY 1, 2, 3
        """,
        scope.params,
    )
    categories = db.query(
        f"""
        SELECT coalesce(charge_category, '(none)') AS key, sum({m}) AS value, sum(row_count) AS rows
        FROM lens.daily WHERE {WHERE} GROUP BY 1 ORDER BY abs(sum({m})) DESC NULLS LAST
        """,
        scope.params,
    )
    previous = db.query(
        f"SELECT sum({m}) AS value, count(DISTINCT charge_date) AS days FROM lens.daily WHERE {WHERE}",
        {**scope.params, "start": scope.start - timedelta(days=scope.days), "end": scope.start - timedelta(days=1)},
    )[0]
    middle = scope.start + timedelta(days=scope.days // 2)
    movers = db.query(
        f"""
        SELECT provider, service_name AS key,
               coalesce(sum({m}) FILTER (WHERE charge_date < %(middle)s), 0) / %(early_days)s AS early,
               coalesce(sum({m}) FILTER (WHERE charge_date >= %(middle)s), 0) / %(late_days)s AS late
        FROM lens.daily WHERE {WHERE} AND charge_category = 'Usage'
        GROUP BY 1, 2
        ORDER BY abs(coalesce(sum({m}) FILTER (WHERE charge_date >= %(middle)s), 0) / %(late_days)s
                   - coalesce(sum({m}) FILTER (WHERE charge_date < %(middle)s), 0) / %(early_days)s) DESC NULLS LAST
        LIMIT 8
        """,
        {**scope.params, "middle": middle, "early_days": max((middle - scope.start).days, 1),
         "late_days": max((scope.end - middle).days + 1, 1)},
    ) if scope.days >= 4 else []
    anomaly_days = db.query(
        f"""
        SELECT charge_date AS day, count(*) AS count, sum(impact) AS impact
        FROM lens.anomalies WHERE {WHERE} AND metric = %(metric)s GROUP BY 1 ORDER BY 1
        """,
        {**scope.params, "metric": anomaly_metric(scope)},
    )
    return {
        "daily": daily,
        "categories": categories,
        "previous": previous if previous["days"] else None,
        "movers": movers,
        "anomaly_days": anomaly_days,
    }


def breakdown(scope: Scope, dimension: str, filter_dimension: str | None, filter_value: str | None) -> dict:
    m = scope.metric
    condition, params = WHERE, dict(scope.params)
    if filter_dimension:
        condition += f" AND coalesce({filter_dimension}, '(none)') = %(filter_value)s"
        params["filter_value"] = filter_value
    items = db.query(
        f"""
        SELECT coalesce({dimension}, '(none)') AS key, sum({m}) AS value, sum(row_count) AS rows
        FROM lens.daily WHERE {condition} GROUP BY 1 ORDER BY abs(sum({m})) DESC NULLS LAST LIMIT 200
        """,
        params,
    )
    top = [item["key"] for item in items[:6]]
    trend = db.query(
        f"""
        SELECT charge_date AS day,
               CASE WHEN coalesce({dimension}, '(none)') = ANY(%(top)s) THEN coalesce({dimension}, '(none)') ELSE %(rest)s END AS key,
               sum({m}) AS value
        FROM lens.daily WHERE {condition} GROUP BY 1, 2 ORDER BY 1
        """,
        {**params, "top": top, "rest": REST},
    )
    return {"items": items, "trend": trend, "top": top}


def matrix(scope: Scope) -> list[dict]:
    return db.query(
        f"""
        SELECT coalesce(service_category, '(none)') AS row, provider AS col, sum({scope.metric}) AS value
        FROM lens.daily WHERE {WHERE} GROUP BY 1, 2
        """,
        scope.params,
    )


def owners(scope: Scope) -> dict:
    m = scope.metric
    coverage = db.query(
        f"""
        SELECT provider, sum({m}) FILTER (WHERE tagged) AS tagged, sum({m}) AS total,
               sum(row_count) FILTER (WHERE tagged) AS tagged_rows, sum(row_count) AS total_rows
        FROM lens.daily WHERE {WHERE} AND charge_category = 'Usage' GROUP BY 1 ORDER BY 1
        """,
        scope.params,
    )
    keys = db.query(
        f"""
        SELECT tag_key AS key, sum({m}) AS value, count(DISTINCT tag_value) AS values, sum(row_count) AS rows
        FROM lens.tag_daily WHERE {WHERE} GROUP BY 1 ORDER BY sum({m}) DESC NULLS LAST LIMIT 40
        """,
        scope.params,
    )
    resources = db.query(
        f"""
        SELECT provider, resource_id, max(resource_name) AS resource_name, max(resource_type) AS resource_type,
               max(service_name) AS service_name, sum({m}) AS value, count(DISTINCT charge_date) AS days
        FROM lens.resource_daily WHERE {WHERE} GROUP BY 1, 2 ORDER BY sum({m}) DESC NULLS LAST LIMIT 100
        """,
        scope.params,
    )
    return {"coverage": coverage, "keys": keys, "resources": resources}


def tag_values(scope: Scope, key: str) -> list[dict]:
    return db.query(
        f"""
        SELECT tag_value AS key, sum({scope.metric}) AS value, sum(row_count) AS rows
        FROM lens.tag_daily WHERE {WHERE} AND tag_key = %(key)s
        GROUP BY 1 ORDER BY sum({scope.metric}) DESC NULLS LAST LIMIT 200
        """,
        {**scope.params, "key": key},
    )


def rates(scope: Scope) -> dict:
    by_provider = db.query(
        f"""
        SELECT provider, sum(list) AS list, sum(contracted) AS contracted, sum(effective) AS effective, sum(billed) AS billed
        FROM lens.daily WHERE {WHERE} AND charge_category = 'Usage' GROUP BY 1 ORDER BY 1
        """,
        scope.params,
    )
    pricing = db.query(
        f"""
        SELECT coalesce(pricing_category, '(none)') AS key, sum(list) AS list, sum(effective) AS effective, sum(row_count) AS rows
        FROM lens.daily WHERE {WHERE} AND charge_category = 'Usage' GROUP BY 1 ORDER BY sum(list) DESC NULLS LAST
        """,
        scope.params,
    )
    commitments = db.query(
        f"""
        SELECT provider, commitment_type AS type,
               sum(effective) FILTER (WHERE commitment_status = 'Used') AS used,
               sum(effective) FILTER (WHERE commitment_status = 'Unused') AS unused,
               sum(list) AS list, sum(row_count) AS rows
        FROM lens.daily WHERE {WHERE} AND charge_category = 'Usage' AND commitment_type IS NOT NULL
        GROUP BY 1, 2 ORDER BY 1, 2
        """,
        scope.params,
    )
    purchases = db.query(
        f"""
        SELECT provider, coalesce(commitment_type, service_name) AS key, sum(billed) AS billed, sum(row_count) AS rows
        FROM lens.daily WHERE {WHERE} AND charge_category = 'Purchase' GROUP BY 1, 2 ORDER BY sum(billed) DESC NULLS LAST
        """,
        scope.params,
    )
    return {"by_provider": by_provider, "pricing": pricing, "commitments": commitments, "purchases": purchases}


def anomalies(scope: Scope) -> list[dict]:
    return db.query(
        f"""
        SELECT a.file_id, f.name AS file_name, charge_date AS day, provider, service_name, sub_account,
               cost, baseline, spread, score, impact
        FROM lens.anomalies a JOIN lens.files f ON f.id = a.file_id
        WHERE {WHERE} AND metric = %(metric)s
        ORDER BY abs(impact) DESC LIMIT 200
        """,
        {**scope.params, "metric": anomaly_metric(scope)},
    )


def anomaly_series(file_id: int, provider: str, service_name: str | None, sub_account: str | None, metric: str) -> list[dict]:
    rows = db.query(
        f"""
        WITH span AS (
            SELECT min(charge_date) AS first_day, max(charge_date) AS last_day
            FROM lens.daily WHERE file_id = %(file)s AND provider = %(provider)s AND charge_category = 'Usage'
        ),
        costs AS (
            SELECT charge_date, sum({metric}) AS cost
            FROM lens.daily
            WHERE file_id = %(file)s AND provider = %(provider)s AND charge_category = 'Usage'
              AND service_name IS NOT DISTINCT FROM %(service)s AND sub_account IS NOT DISTINCT FROM %(sub_account)s
            GROUP BY 1
        )
        SELECT day::date AS day, coalesce(cost, 0) AS cost
        FROM span, generate_series(span.first_day, span.last_day, interval '1 day') AS day
        LEFT JOIN costs ON costs.charge_date = day::date
        ORDER BY 1
        """,
        {"file": file_id, "provider": provider, "service": service_name, "sub_account": sub_account},
    )
    costs = [row["cost"] for row in rows]
    for index, row in enumerate(rows):
        window = costs[max(0, index - config.ANOMALY_WINDOW_DAYS):index]
        if len(window) < config.ANOMALY_MIN_HISTORY_DAYS:
            row["baseline"] = row["low"] = row["high"] = None
            continue
        baseline = median(window)
        spread = 1.4826 * median(abs(value - baseline) for value in window)
        band = config.ANOMALY_SCORE * max(spread, 0.1 * abs(baseline), 0.01)
        row.update(baseline=baseline, low=max(baseline - band, 0), high=baseline + band)
    return rows


def datasets() -> list[dict]:
    """One entry per dataset with its files and what they hold in total."""
    files = db.query("SELECT * FROM lens.files ORDER BY dataset, name")
    counts = db.query("SELECT file_id, severity, count(*) AS count FROM lens.issues GROUP BY 1, 2")
    grouped: dict[str, dict] = {}
    for row in files:
        entry = grouped.setdefault(row["dataset"], {"name": row["dataset"], "files": [], "providers": {}, "issue_counts": {}})
        entry["files"].append({key: row[key] for key in (
            "id", "name", "status", "step", "error", "size_bytes", "focus_version", "row_count", "load_seconds", "loaded_at",
            "period_start", "period_end")})
        for count in counts:
            if count["file_id"] == row["id"]:
                entry["issue_counts"][count["severity"]] = entry["issue_counts"].get(count["severity"], 0) + count["count"]
        if row["status"] != "ready":
            continue
        entry.setdefault("currencies", []).extend(c for c in row["currencies"] if c not in entry.get("currencies", []))
        for provider in row["providers"]:
            total = entry["providers"].setdefault(provider["name"], {"name": provider["name"], "billed": 0.0})
            total["billed"] += provider["billed"] or 0
    for entry in grouped.values():
        ready = [f for f in entry["files"] if f["status"] == "ready"]
        busy = any(f["status"] in ("pending", "loading") for f in entry["files"])
        entry["status"] = "loading" if busy else "ready" if ready else "rejected"
        entry["providers"] = list(entry["providers"].values())
        entry["currencies"] = entry.get("currencies", [])
        entry["row_count"] = sum(f["row_count"] or 0 for f in ready)
        entry["first_day"] = min((f["period_start"] for f in ready), default=None)
        entry["last_day"] = max((f["period_end"] for f in ready), default=None)
        entry["versions"] = sorted({f["focus_version"] for f in ready if f["focus_version"]})
    return list(grouped.values())


def file_health(files: list[dict]) -> dict:
    ids = [row["id"] for row in files]
    issues = db.query(
        f"SELECT * FROM lens.issues WHERE file_id = ANY(%s) ORDER BY {SEVERITY_ORDER}, affected_rows DESC NULLS LAST, id",
        (ids,),
    )
    coverage = db.query(
        """
        SELECT file_id, provider, charge_date AS day, sum(row_count) AS rows
        FROM lens.daily WHERE file_id = ANY(%s) GROUP BY 1, 2, 3 ORDER BY 1, 2, 3
        """,
        (ids,),
    )
    return {"files": files, "issues": issues, "coverage": coverage}
