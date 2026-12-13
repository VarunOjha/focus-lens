import os
from pathlib import Path

DATA_DIR = Path(os.environ.get("LENS_DATA_DIR", "/data"))
STATIC_DIR = Path(os.environ.get("LENS_STATIC_DIR", "/app/static"))
DSN = os.environ.get("LENS_DSN", "dbname=lens user=lens host=/var/run/postgresql")
DUCKDB_MEMORY = os.environ.get("LENS_DUCKDB_MEMORY", "1GB")
DUCKDB_TEMP = os.environ.get("LENS_DUCKDB_TEMP", "/tmp/lens-duckdb")

SUPPORTED_VERSIONS = ("1.0", "1.2", "1.3")

# A file loads only if these columns exist and hold usable values.
CORE_COLUMNS = (
    "ChargePeriodStart",
    "ChargePeriodEnd",
    "BilledCost",
    "BillingCurrency",
    "ProviderName",
    "ServiceName",
    "ChargeCategory",
)

ANOMALY_WINDOW_DAYS = 14
ANOMALY_MIN_HISTORY_DAYS = 7
ANOMALY_SCORE = 3.5
ANOMALY_MIN_SHARE_OF_DAILY_SPEND = 0.02

TOP_RESOURCES = 300
TOP_TAG_VALUES = 200
