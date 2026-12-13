"""Builds small FOCUS Parquet files so the loader can be tested without Postgres."""

from pathlib import Path

import pytest

from lens.loader import rules, source

BASE_ROWS = """
SELECT
    CAST(NULL AS VARCHAR) AS AvailabilityZone,
    CAST(1.25 AS DOUBLE) AS BilledCost,
    'acct-1' AS BillingAccountId, 'Main' AS BillingAccountName, 'USD' AS BillingCurrency,
    TIMESTAMP '2025-02-01' AS BillingPeriodEnd, TIMESTAMP '2025-01-01' AS BillingPeriodStart,
    'Usage' AS ChargeCategory, CAST(NULL AS VARCHAR) AS ChargeClass, 'Compute hours' AS ChargeDescription,
    'Usage-Based' AS ChargeFrequency,
    day + INTERVAL 1 DAY AS ChargePeriodEnd, day AS ChargePeriodStart,
    CAST(NULL AS VARCHAR) AS CommitmentDiscountCategory, CAST(NULL AS VARCHAR) AS CommitmentDiscountId,
    CAST(NULL AS VARCHAR) AS CommitmentDiscountName, CAST(NULL AS VARCHAR) AS CommitmentDiscountStatus,
    CAST(NULL AS VARCHAR) AS CommitmentDiscountType,
    CAST(10 AS DOUBLE) AS ConsumedQuantity, 'Hours' AS ConsumedUnit,
    CAST(1.25 AS DOUBLE) AS ContractedCost, CAST(0.125 AS DOUBLE) AS ContractedUnitPrice,
    CAST(1.25 AS DOUBLE) AS EffectiveCost, 'Acme Cloud' AS InvoiceIssuerName,
    CAST(1.5 AS DOUBLE) AS ListCost, CAST(0.15 AS DOUBLE) AS ListUnitPrice,
    'Standard' AS PricingCategory, CAST(10 AS DOUBLE) AS PricingQuantity, 'Hours' AS PricingUnit,
    'Acme Cloud' AS ProviderName, 'Acme Cloud' AS PublisherName,
    'north-1' AS RegionId, 'North 1' AS RegionName,
    'vm-' || (n % 3) AS ResourceId, 'vm' AS ResourceName, 'Virtual machine' AS ResourceType,
    'Compute' AS ServiceCategory, 'Virtual Machines' AS ServiceName,
    'sku-1' AS SkuId, 'price-1' AS SkuPriceId,
    'sub-1' AS SubAccountId, 'Team A' AS SubAccountName,
    '{"team": "a", "env": "prod"}' AS Tags
FROM (
    SELECT CAST(day AS TIMESTAMP) AS day, n
    FROM generate_series(TIMESTAMP '2025-01-01', TIMESTAMP '2025-01-20', INTERVAL 1 DAY) AS days(day), range(4) AS copies(n)
)
"""


class FocusFile:
    """A Parquet file written from the base rows, with optional column changes."""

    def __init__(self, directory: Path):
        self.path = directory / "sample.parquet"
        self.session = source.open_session()

    def write(self, replace: dict[str, str] | None = None, exclude: tuple[str, ...] = (), extra: str = "") -> "FocusFile":
        select = "*"
        if exclude:
            select += f" EXCLUDE ({', '.join(exclude)})"
        if replace:
            select += " REPLACE (" + ", ".join(f"{expr} AS {name}" for name, expr in replace.items()) + ")"
        if extra:
            select += f", {extra}"
        self.session.execute(f"COPY (SELECT {select} FROM ({BASE_ROWS})) TO '{self.path}' (FORMAT parquet)")
        return self

    def open(self):
        types = source.describe(self.session, self.path)
        ruleset = rules.load(rules.detect_version(set(types)))
        return types, ruleset


@pytest.fixture
def focus_file(tmp_path, monkeypatch):
    monkeypatch.setattr("lens.config.DUCKDB_TEMP", str(tmp_path / "duckdb"))
    return FocusFile(tmp_path)
