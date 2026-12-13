"""Validate a FOCUS file.

Conformance checks compare the file to the FOCUS column definitions.
Trust checks look for data that conforms on paper but would mislead analysis.
Every finding is an Issue; `affects` names the dashboard areas it weakens.
"""

from dataclasses import asdict, dataclass, field

import duckdb

from .. import config
from .rules import Column, RuleSet
from .source import is_numeric, is_temporal, is_text, literal, quote

BLOCKER, ERROR, WARNING, INFO = "blocker", "error", "warning", "info"
CONFORMANCE, TRUST = "conformance", "trust"

ROUNDED_SHARE = 0.95
ARITHMETIC_TOLERANCE_SHARE = 0.05
MIN_ROWS_FOR_PATTERN = 50

MISSING_COLUMN_EFFECTS = {
    "EffectiveCost": ["effective", "rates"],
    "ListCost": ["list", "rates"],
    "ContractedCost": ["rates"],
    "PricingCategory": ["rates"],
    "CommitmentDiscountStatus": ["rates"],
    "CommitmentDiscountType": ["rates"],
    "Tags": ["owners"],
    "SubAccountId": ["owners"],
    "SubAccountName": ["owners"],
    "ResourceId": ["owners"],
    "ServiceCategory": ["breakdown"],
    "RegionId": ["breakdown"],
    "RegionName": ["breakdown"],
}


@dataclass
class Issue:
    rule_id: str
    category: str
    severity: str
    title: str
    detail: str
    column_name: str | None = None
    expected: str | None = None
    provider: str | None = None
    affected_rows: int | None = None
    total_rows: int | None = None
    examples: list = field(default_factory=list)
    affects: list = field(default_factory=list)

    def as_row(self) -> dict:
        return asdict(self)


@dataclass
class Report:
    version: str
    row_count: int = 0
    issues: list[Issue] = field(default_factory=list)
    columns: list[dict] = field(default_factory=list)
    checks_total: int = 0

    @property
    def blocked(self) -> bool:
        return any(issue.severity == BLOCKER for issue in self.issues)

    @property
    def checks_passed(self) -> int:
        failed = {(i.rule_id, i.column_name, i.provider) for i in self.issues if i.severity != INFO}
        return max(self.checks_total - len(failed), 0)

    def add(self, issue: Issue) -> None:
        self.issues.append(issue)


def expected_type_ok(column: Column, duckdb_type: str) -> bool:
    if column.type == "decimal":
        return is_numeric(duckdb_type)
    if column.type == "date/time":
        return is_temporal(duckdb_type)
    if column.type == "json":
        return duckdb_type.startswith(("VARCHAR", "JSON", "MAP", "STRUCT"))
    return is_text(duckdb_type)


TYPE_WORDS = {"decimal": "a decimal number", "date/time": "a date and time", "json": "a JSON object", "string": "text"}


def describe_type(column: Column) -> str:
    return TYPE_WORDS.get(column.type, column.type)


def describe_column(column: Column) -> str:
    """One line saying what a conformant file holds in this column."""
    parts = [f"A {column.level} column named {column.name} holding {describe_type(column)}"]
    if column.allowed:
        parts.append("one of: " + ", ".join(column.allowed[:8]) + ("…" if len(column.allowed) > 8 else ""))
    elif column.format:
        parts.append(f"{column.format.describe}, for example {column.format.example}")
    parts.append("nulls allowed" if column.nullable else "never null")
    return "; ".join(parts) + "."


def not_blank(column: str) -> str:
    return f"{quote(column)} IS NOT NULL AND CAST({quote(column)} AS VARCHAR) NOT IN ('NULL', '')"


def stat_expressions(column: Column, duckdb_type: str) -> dict[str, str]:
    name = quote(column.name)
    stats = {"nulls": f"count(*) FILTER ({name} IS NULL)"}
    if not is_text(duckdb_type):
        return stats
    stats["text_nulls"] = f"count(*) FILTER ({name} IN ('NULL', ''))"
    present = not_blank(column.name)
    if column.type == "decimal":
        stats["uncastable"] = f"count(*) FILTER ({present} AND TRY_CAST({name} AS DOUBLE) IS NULL)"
    if column.type == "date/time":
        stats["uncastable"] = f"count(*) FILTER ({present} AND TRY_CAST({name} AS TIMESTAMPTZ) IS NULL)"
    if column.type == "json":
        stats["invalid_json"] = f"count(*) FILTER ({present} AND NOT json_valid({name}))"
    if column.format:
        stats["format_mismatch"] = f"count(*) FILTER ({present} AND NOT regexp_full_match({name}, {literal(column.format.pattern)}))"
    if column.allowed:
        exact = ", ".join(literal(v) for v in column.allowed)
        folded = ", ".join(literal(v.lower()) for v in column.allowed)
        stats["not_allowed"] = f"count(*) FILTER ({present} AND {name} NOT IN ({exact}))"
        stats["not_allowed_any_case"] = f"count(*) FILTER ({present} AND lower({name}) NOT IN ({folded}))"
    return stats


def top_values(session: duckdb.DuckDBPyConnection, column: str, condition: str) -> list:
    rows = session.execute(
        f"SELECT CAST({quote(column)} AS VARCHAR), count(*) FROM file WHERE {condition} GROUP BY 1 ORDER BY 2 DESC LIMIT 5"
    ).fetchall()
    return [{"value": value, "rows": count} for value, count in rows]


OTHER_DATASETS = {"ContractCommitment": "Contract Commitment"}


def other_dataset(types: dict[str, str]) -> Issue | None:
    """FOCUS 1.3 added datasets that are not charges. They are recognised and set aside, not scored."""
    if "BilledCost" in types:
        return None
    for prefix, name in OTHER_DATASETS.items():
        if any(column.startswith(prefix) for column in types):
            return Issue(
                "other-dataset", CONFORMANCE, BLOCKER, f"This is a FOCUS {name} dataset",
                f"The file holds {name.lower()} records, not charges. FOCUS Lens charts Cost and Usage datasets only.",
                expected="A FOCUS Cost and Usage dataset, with one row per charge.",
            )
    return None


def check_conformance(session: duckdb.DuckDBPyConnection, types: dict[str, str], rules: RuleSet) -> Report:
    report = Report(version=rules.version)
    report.row_count = session.execute("SELECT count(*) FROM file").fetchone()[0]
    if report.row_count == 0:
        report.add(Issue("file-empty", CONFORMANCE, BLOCKER, "File has no rows", "There is nothing to load.",
                         expected="At least one row of charges."))
        return report

    present = [c for c in rules.columns if c.name in types]
    expressions = {(c.name, stat): sql for c in present for stat, sql in stat_expressions(c, types[c.name]).items()}
    values = session.execute(f"SELECT {', '.join(expressions.values())} FROM file").fetchone()
    stats: dict[str, dict[str, int]] = {}
    for (column, stat), value in zip(expressions, values):
        stats.setdefault(column, {})[stat] = value

    text_null_columns = []
    for column in rules.columns:
        report.checks_total += 1
        entry = {"name": column.name, "level": column.level, "expected": column.type, "present": column.name in types}
        report.columns.append(entry)
        if column.name not in types:
            report.add(missing_column_issue(column))
            entry["status"] = "missing"
            continue

        before = len(report.issues)
        duckdb_type, found = types[column.name], stats[column.name]
        entry["type"] = duckdb_type
        missing_values = found["nulls"] + found.get("text_nulls", 0)
        entry["null_share"] = missing_values / report.row_count
        if found.get("text_nulls"):
            text_null_columns.append((column.name, found["text_nulls"]))
        report.checks_total += 2 + bool(column.allowed) + ("format_mismatch" in found)
        check_type(report, column, duckdb_type, found)
        check_format(session, report, column, found)
        check_nulls(report, column, missing_values)
        check_allowed(session, report, column, found)
        entry["status"] = "issue" if len(report.issues) > before else "ok"

    if text_null_columns:
        worst = max(count for _, count in text_null_columns)
        report.add(
            Issue(
                "text-null", CONFORMANCE, WARNING, "Missing values written as text",
                "These columns hold the text NULL or an empty string where FOCUS expects a real null. "
                "FOCUS Lens treats them as null: " + ", ".join(name for name, _ in text_null_columns) + ".",
                expected="A real null where a value is missing, never the text NULL or an empty string.",
                affected_rows=worst, total_rows=report.row_count,
            )
        )
    extra = sorted(name for name in types if name not in rules.names and not name.startswith("x_"))
    if extra:
        report.add(
            Issue(
                "unknown-column", CONFORMANCE, INFO, "Columns outside the specification",
                f"Not defined in FOCUS {rules.version} and not prefixed x_ as custom columns must be: {', '.join(extra)}.",
                expected="Custom column names that match ^x_, for example x_CostCenter.",
                examples=[{"value": name} for name in extra[:10]],
            )
        )
    return report


def missing_column_issue(column: Column) -> Issue:
    affects = MISSING_COLUMN_EFFECTS.get(column.name, [])
    expected = describe_column(column)
    if column.name in config.CORE_COLUMNS:
        return Issue("core-column", CONFORMANCE, BLOCKER, f"{column.name} is missing",
                     "FOCUS Lens cannot chart a file without this column.", column.name, expected)
    if column.level == "mandatory":
        return Issue("column-missing", CONFORMANCE, ERROR, f"{column.name} is missing",
                     "FOCUS marks this column mandatory.", column.name, expected, affects=affects)
    severity = WARNING if column.level == "recommended" else INFO
    return Issue("column-missing", CONFORMANCE, severity, f"{column.name} is missing",
                 f"FOCUS marks this column {column.level}; views that need it are unavailable.", column.name, expected,
                 affects=affects)


def check_type(report: Report, column: Column, duckdb_type: str, found: dict[str, int]) -> None:
    total = report.row_count
    if found.get("invalid_json"):
        report.add(Issue("type", CONFORMANCE, ERROR, f"{column.name} holds invalid JSON",
                         "Rows that cannot be parsed are left out of tag analysis.", column.name, describe_column(column),
                         affected_rows=found["invalid_json"], total_rows=total, affects=["owners"]))
    if expected_type_ok(column, duckdb_type):
        return
    uncastable = found.get("uncastable", 0)
    core = column.name in config.CORE_COLUMNS
    filled = total - found["nulls"] - found.get("text_nulls", 0)
    if core and (not is_text(duckdb_type) or uncastable >= filled):
        report.add(Issue("core-column", CONFORMANCE, BLOCKER, f"{column.name} is not usable",
                         f"Expected {column.type}, found {duckdb_type} with no convertible values.", column.name,
                         describe_column(column)))
    elif uncastable:
        report.add(Issue("type", CONFORMANCE, ERROR, f"{column.name} has values that are not {column.type}",
                         f"Stored as {duckdb_type}; these rows are read as null.", column.name, describe_column(column),
                         affected_rows=uncastable, total_rows=total))
    else:
        report.add(Issue("type", CONFORMANCE, WARNING, f"{column.name} is stored as {duckdb_type}",
                         f"FOCUS expects {column.type}. Every value converts cleanly, so nothing is lost.", column.name,
                         f"A Parquet column typed as {describe_type(column)}, not text."))


def check_nulls(report: Report, column: Column, missing_values: int) -> None:
    if column.nullable or not missing_values:
        return
    total = report.row_count
    if column.name in config.CORE_COLUMNS and missing_values == total:
        report.add(Issue("core-column", CONFORMANCE, BLOCKER, f"{column.name} is empty",
                         "Every row is null.", column.name, describe_column(column), affected_rows=missing_values, total_rows=total))
        return
    detail = "FOCUS does not allow nulls in this column."
    if column.name in config.CORE_COLUMNS:
        detail += " Rows without it are left out of the dashboard."
    report.add(Issue("null", CONFORMANCE, ERROR, f"{column.name} has nulls", detail, column.name,
                     f"A value in every row of {column.name}.",
                     affected_rows=missing_values, total_rows=total,
                     affects=MISSING_COLUMN_EFFECTS.get(column.name, [])))


def check_allowed(session: duckdb.DuckDBPyConnection, report: Report, column: Column, found: dict[str, int]) -> None:
    not_allowed = found.get("not_allowed", 0)
    if not not_allowed:
        return
    exact = ", ".join(literal(v) for v in column.allowed)
    examples = top_values(session, column.name, f"{not_blank(column.name)} AND {quote(column.name)} NOT IN ({exact})")
    only_case = found["not_allowed_any_case"] == 0
    detail = (
        "The values match an allowed value except for letter case. FOCUS Lens reads them as the allowed value."
        if only_case
        else "Allowed: " + ", ".join(column.allowed[:12]) + ("…" if len(column.allowed) > 12 else "") + "."
    )
    report.add(Issue("allowed-value", CONFORMANCE, WARNING if only_case else ERROR,
                     f"{column.name} has values outside the allowed list", detail, column.name,
                     "Exactly one of: " + ", ".join(column.allowed) + ".",
                     affected_rows=not_allowed, total_rows=report.row_count, examples=examples))


def check_format(session: duckdb.DuckDBPyConnection, report: Report, column: Column, found: dict[str, int]) -> None:
    mismatched = found.get("format_mismatch", 0)
    if not mismatched:
        return
    pattern = literal(column.format.pattern)
    examples = top_values(session, column.name, f"{not_blank(column.name)} AND NOT regexp_full_match({quote(column.name)}, {pattern})")
    report.add(Issue("format", CONFORMANCE, ERROR, f"{column.name} has values in the wrong format",
                     f"FOCUS requires {column.format.describe}.", column.name,
                     f"Text matching {column.format.pattern}, for example {column.format.example}.",
                     affected_rows=mismatched, total_rows=report.row_count, examples=examples))


def check_trust(session: duckdb.DuckDBPyConnection, types: dict[str, str], rules: RuleSet, report: Report) -> None:
    rows = session.execute(
        """
        SELECT provider,
               count(*) AS total,
               count(*) FILTER (effective <> 0) AS effective_nonzero,
               count(*) FILTER (effective <> 0 AND effective = round(effective)) AS effective_whole,
               count(*) FILTER (billed <> 0) AS billed_nonzero,
               count(*) FILTER (billed <> 0 AND billed = round(billed)) AS billed_whole,
               count(*) FILTER (list_unit_price IS NOT NULL AND pricing_quantity IS NOT NULL AND list IS NOT NULL) AS list_checkable,
               count(*) FILTER (abs(list - list_unit_price * pricing_quantity) > greatest(0.01, 0.01 * abs(list))) AS list_off,
               count(*) FILTER (contracted_unit_price IS NOT NULL AND pricing_quantity IS NOT NULL AND contracted IS NOT NULL) AS contracted_checkable,
               count(*) FILTER (abs(contracted - contracted_unit_price * pricing_quantity) > greatest(0.01, 0.01 * abs(contracted))) AS contracted_off,
               count(*) FILTER (charge_end <= charge_start) AS bad_period,
               count(DISTINCT charge_date) AS days,
               min(charge_date) AS first_day,
               max(charge_date) AS last_day,
               count(DISTINCT currency) AS currencies
        FROM src GROUP BY provider ORDER BY provider
        """
    ).fetchall()
    names = [d[0] for d in session.description]
    providers = [dict(zip(names, row)) for row in rows]

    for p in providers:
        report.checks_total += 5
        name, total = p["provider"], p["total"]
        if (
            p["effective_nonzero"] >= MIN_ROWS_FOR_PATTERN
            and p["effective_whole"] / p["effective_nonzero"] >= ROUNDED_SHARE
            and p["billed_nonzero"]
            and p["billed_whole"] / p["billed_nonzero"] < 0.5
        ):
            report.add(Issue(
                "effective-rounded", TRUST, ERROR, "EffectiveCost looks rounded to whole units",
                f"{p['effective_whole']:,} of {p['effective_nonzero']:,} non-zero EffectiveCost values are whole numbers while "
                "BilledCost keeps its decimals. Small charges round to zero, so effective-cost totals and savings figures "
                "for this provider are unreliable. Use billed cost.",
                "EffectiveCost", "EffectiveCost with the same decimal precision as BilledCost.", name,
                p["effective_whole"], total, affects=["effective", "rates"]))
        for label, column, checkable, off in (
            ("ListCost", "ListUnitPrice", p["list_checkable"], p["list_off"]),
            ("ContractedCost", "ContractedUnitPrice", p["contracted_checkable"], p["contracted_off"]),
        ):
            if checkable and off / checkable > ARITHMETIC_TOLERANCE_SHARE:
                report.add(Issue(
                    f"{label.lower()}-arithmetic", TRUST, WARNING, f"{label} does not equal {column} × PricingQuantity",
                    f"{off:,} of {checkable:,} rows that carry a unit price differ by more than 1%. "
                    "Discount and savings figures built on this column are approximate.",
                    label, f"{label} equal to {column} × PricingQuantity on every row that has a unit price.", name,
                    off, total, affects=["rates"]))
        if p["bad_period"]:
            report.add(Issue("charge-period", TRUST, ERROR, "Charge period ends before it starts",
                             "ChargePeriodEnd must be later than ChargePeriodStart.", "ChargePeriodEnd",
                             "ChargePeriodEnd later than ChargePeriodStart on every row.", name, p["bad_period"], total))
        span = (p["last_day"] - p["first_day"]).days + 1
        if p["days"] < span:
            report.add(Issue("coverage-gap", TRUST, WARNING, "Days without any charges",
                             f"{span - p['days']} of {span} days between {p['first_day']} and {p['last_day']} have no rows. "
                             "Trends and anomaly baselines treat these days as zero spend.",
                             expected="At least one charge for every day in the period, or a known reason for the gap.",
                             provider=name, affects=["pulse", "anomalies"]))
        if p["days"] < config.ANOMALY_WINDOW_DAYS:
            report.add(Issue("thin-history", TRUST, INFO, "Too little history for anomaly detection",
                             f"{p['days']} day(s) of data. Anomaly detection needs about {config.ANOMALY_WINDOW_DAYS} days per slice.",
                             expected=f"At least {config.ANOMALY_WINDOW_DAYS} days of charges per provider.",
                             provider=name, affects=["anomalies"]))

    report.checks_total += 3
    ranges = {(p["first_day"], p["last_day"]) for p in providers}
    if len(ranges) > 1:
        listing = "; ".join(f"{p['provider']} {p['first_day']} to {p['last_day']}" for p in providers)
        report.add(Issue("period-mismatch", TRUST, INFO, "Providers cover different periods",
                         f"Totals compared across providers describe different time spans: {listing}.",
                         expected="The same charge period for every provider being compared.", affects=["breakdown"]))
    if session.execute("SELECT count(DISTINCT currency) FROM src").fetchone()[0] > 1:
        report.add(Issue("multi-currency", TRUST, WARNING, "More than one billing currency",
                         "Costs are never added across currencies. Pick a currency in the filter bar.",
                         "BillingCurrency", "One billing currency per dataset if totals are to be compared."))
    hashed = ", ".join(quote(c.name) for c in rules.columns if c.name in types)
    duplicates = session.execute(f"SELECT count(*) - count(DISTINCT hash({hashed})) FROM file").fetchone()[0]
    if duplicates:
        report.add(Issue("identical-rows", TRUST, INFO, "Rows identical in every FOCUS column",
                         "FOCUS allows identical rows (each is a separate charge), but a large count can mean a file was "
                         "exported or merged twice.", expected="Nothing to fix unless the file was exported or merged twice.",
                         affected_rows=duplicates, total_rows=report.row_count))


def capabilities(session: duckdb.DuckDBPyConnection) -> dict[str, bool]:
    row = session.execute(
        """
        SELECT count(effective) > 0, count(list) > 0, count(contracted) > 0, count(tags) > 0,
               count(resource_id) > 0, count(commitment_id) > 0 OR count(commitment_type) > 0,
               count(region) > 0, count(sub_account) > 0, count(service_category) > 0, count(pricing_category) > 0
        FROM src
        """
    ).fetchone()
    keys = ("effective", "list", "contracted", "tags", "resources", "commitments", "regions", "sub_accounts",
            "service_categories", "pricing_categories")
    return dict(zip(keys, map(bool, row)))
