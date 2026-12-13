"""Open a Parquet file in DuckDB and expose it as two views.

`file` is the Parquet file untouched. `src` is the same rows with the columns
the dashboard needs, under stable names, with text nulls and letter case
normalised. Columns the file lacks become NULL.
"""

from pathlib import Path

import duckdb

from .. import config
from .rules import RuleSet

NUMERIC_TYPES = ("DECIMAL", "DOUBLE", "FLOAT", "REAL", "BIGINT", "INTEGER", "HUGEINT", "SMALLINT", "TINYINT", "UBIGINT", "UINTEGER")
TEMPORAL_TYPES = ("TIMESTAMP", "DATE")

TEXT_FIELDS = {
    "provider": "ProviderName",
    "currency": "BillingCurrency",
    "service_category": "ServiceCategory",
    "service_name": "ServiceName",
    "region_id": "RegionId",
    "region_name": "RegionName",
    "sub_account_id": "SubAccountId",
    "sub_account_name": "SubAccountName",
    "charge_category": "ChargeCategory",
    "pricing_category": "PricingCategory",
    "commitment_id": "CommitmentDiscountId",
    "commitment_type": "CommitmentDiscountType",
    "commitment_status": "CommitmentDiscountStatus",
    "resource_id": "ResourceId",
    "resource_name": "ResourceName",
    "resource_type": "ResourceType",
}
NUMBER_FIELDS = {
    "billed": "BilledCost",
    "effective": "EffectiveCost",
    "list": "ListCost",
    "contracted": "ContractedCost",
    "list_unit_price": "ListUnitPrice",
    "contracted_unit_price": "ContractedUnitPrice",
    "pricing_quantity": "PricingQuantity",
}
TIME_FIELDS = {"charge_start": "ChargePeriodStart", "charge_end": "ChargePeriodEnd"}


def quote(identifier: str) -> str:
    return '"' + identifier.replace('"', '""') + '"'


def literal(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def is_numeric(duckdb_type: str) -> bool:
    return duckdb_type.startswith(NUMERIC_TYPES)


def is_temporal(duckdb_type: str) -> bool:
    return duckdb_type.startswith(TEMPORAL_TYPES)


def is_text(duckdb_type: str) -> bool:
    return duckdb_type == "VARCHAR"


def open_session() -> duckdb.DuckDBPyConnection:
    Path(config.DUCKDB_TEMP).mkdir(parents=True, exist_ok=True)
    session = duckdb.connect()
    session.execute(f"SET memory_limit = {literal(config.DUCKDB_MEMORY)}")
    session.execute(f"SET temp_directory = {literal(config.DUCKDB_TEMP)}")
    session.execute("SET TimeZone = 'UTC'")
    session.execute("SET preserve_insertion_order = false")
    return session


def describe(session: duckdb.DuckDBPyConnection, path: Path) -> dict[str, str]:
    session.execute(f"CREATE OR REPLACE VIEW file AS SELECT * FROM read_parquet({literal(str(path))})")
    return {name: duckdb_type for name, duckdb_type, *_ in session.execute("DESCRIBE file").fetchall()}


def text_or_null(column: str) -> str:
    return f"nullif(nullif(trim(CAST({quote(column)} AS VARCHAR)), ''), 'NULL')"


def canonical_case(expression: str, allowed: tuple[str, ...]) -> str:
    if not allowed:
        return expression
    cases = " ".join(f"WHEN {literal(value.lower())} THEN {literal(value)}" for value in allowed)
    return f"CASE lower({expression}) {cases} ELSE {expression} END"


def create_src_view(session: duckdb.DuckDBPyConnection, types: dict[str, str], rules: RuleSet) -> None:
    fields = []
    for alias, column in TEXT_FIELDS.items():
        if column not in types:
            fields.append(f"CAST(NULL AS VARCHAR) AS {alias}")
            continue
        rule = rules.get(column)
        fields.append(f"{canonical_case(text_or_null(column), rule.allowed if rule else ())} AS {alias}")
    for alias, column in NUMBER_FIELDS.items():
        expression = f"TRY_CAST({quote(column)} AS DOUBLE)" if column in types else "CAST(NULL AS DOUBLE)"
        fields.append(f"{expression} AS {alias}")
    for alias, column in TIME_FIELDS.items():
        expression = f"CAST(TRY_CAST({quote(column)} AS TIMESTAMPTZ) AS TIMESTAMP)" if column in types else "CAST(NULL AS TIMESTAMP)"
        fields.append(f"{expression} AS {alias}")
    tags = text_or_null("Tags") if "Tags" in types else "CAST(NULL AS VARCHAR)"
    fields.append(f"nullif({tags}, '{{}}') AS tags")
    session.execute(
        f"""
        CREATE OR REPLACE VIEW src AS
        SELECT *, CAST(charge_start AS DATE) AS charge_date,
               coalesce(region_name, region_id) AS region,
               coalesce(sub_account_name, sub_account_id) AS sub_account
        FROM (SELECT {", ".join(fields)} FROM file)
        WHERE charge_start IS NOT NULL AND provider IS NOT NULL AND currency IS NOT NULL
        """
    )
