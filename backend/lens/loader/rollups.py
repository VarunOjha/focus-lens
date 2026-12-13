"""Build the aggregate tables the dashboard reads.

Everything is computed in DuckDB from the `src` view, then copied to Postgres
through the attached `pg` database.
"""

import duckdb

from .. import config

DAILY = """
CREATE OR REPLACE TEMP TABLE daily AS
SELECT charge_date, provider, currency, service_category, service_name, region, sub_account,
       charge_category, pricing_category, commitment_type, commitment_status,
       tags IS NOT NULL AS tagged,
       sum(billed) AS billed, sum(effective) AS effective, sum(list) AS list, sum(contracted) AS contracted,
       count(*) AS row_count
FROM src
GROUP BY ALL
"""

TAG_DAILY = f"""
CREATE OR REPLACE TEMP TABLE tag_daily AS
WITH pairs AS (
    SELECT charge_date, provider, currency, billed, effective, list, tags,
           unnest(json_keys(tags)) AS tag_key
    FROM src
    WHERE tags IS NOT NULL AND json_valid(tags) AND json_type(tags) = 'OBJECT'
),
valued AS (
    SELECT * EXCLUDE (tags),
           coalesce(nullif(json_extract_string(tags, '$."' || replace(tag_key, '"', '\\"') || '"'), ''), '(empty)') AS tag_value
    FROM pairs
),
ranked AS (
    SELECT tag_key, tag_value,
           row_number() OVER (PARTITION BY tag_key ORDER BY sum(abs(coalesce(billed, 0))) DESC) AS position
    FROM valued GROUP BY tag_key, tag_value
)
SELECT charge_date, provider, currency, tag_key,
       CASE WHEN position <= {config.TOP_TAG_VALUES} THEN tag_value ELSE '(other values)' END AS tag_value,
       sum(billed) AS billed, sum(effective) AS effective, sum(list) AS list, count(*) AS row_count
FROM valued JOIN ranked USING (tag_key, tag_value)
GROUP BY ALL
"""

RESOURCE_DAILY = f"""
CREATE OR REPLACE TEMP TABLE resource_daily AS
WITH top AS (
    SELECT provider, resource_id
    FROM src WHERE resource_id IS NOT NULL
    GROUP BY ALL
    ORDER BY sum(abs(coalesce(billed, 0))) + sum(abs(coalesce(effective, 0))) DESC
    LIMIT {config.TOP_RESOURCES}
)
SELECT charge_date, provider, currency, any_value(service_name) AS service_name, resource_id,
       any_value(resource_name) AS resource_name, any_value(resource_type) AS resource_type,
       sum(billed) AS billed, sum(effective) AS effective, sum(list) AS list
FROM src JOIN top USING (provider, resource_id)
GROUP BY charge_date, provider, currency, resource_id
"""

# Each slice (provider, service, sub-account) is compared with its own trailing
# window. Days a slice has no rows count as zero spend.
ANOMALIES = f"""
CREATE OR REPLACE TEMP TABLE anomalies AS
WITH usage AS (
    SELECT provider, currency, service_name, coalesce(sub_account, '') AS sub_account, charge_date,
           sum(billed) AS billed, sum(effective) AS effective
    FROM daily WHERE charge_category = 'Usage'
    GROUP BY ALL
),
costs AS (UNPIVOT usage ON billed, effective INTO NAME metric VALUE cost),
span AS (SELECT provider, min(charge_date) AS first_day, max(charge_date) AS last_day FROM usage GROUP BY provider),
slices AS (SELECT DISTINCT provider, currency, service_name, sub_account, metric FROM costs),
spine AS (
    SELECT slices.*, CAST(days.day AS DATE) AS charge_date
    FROM slices JOIN span USING (provider), generate_series(span.first_day, span.last_day, INTERVAL 1 DAY) AS days(day)
),
filled AS (
    SELECT spine.*, coalesce(costs.cost, 0) AS cost
    FROM spine LEFT JOIN costs USING (provider, currency, service_name, sub_account, metric, charge_date)
),
typical AS (
    SELECT provider, metric, median(total) AS daily_spend
    FROM (SELECT provider, metric, charge_date, sum(cost) AS total FROM filled GROUP BY ALL)
    GROUP BY ALL
),
scored AS (
    SELECT today.provider, today.currency, today.service_name, today.sub_account, today.metric,
           today.charge_date, today.cost,
           median(past.cost) AS baseline, 1.4826 * mad(past.cost) AS spread, count(*) AS history
    FROM filled AS today
    JOIN filled AS past
      ON past.provider = today.provider AND past.currency = today.currency
     AND past.service_name IS NOT DISTINCT FROM today.service_name
     AND past.sub_account = today.sub_account AND past.metric = today.metric
     AND past.charge_date >= today.charge_date - {config.ANOMALY_WINDOW_DAYS}
     AND past.charge_date < today.charge_date
    GROUP BY ALL
)
SELECT provider, currency, service_name, nullif(sub_account, '') AS sub_account, metric, charge_date,
       cost, baseline, spread,
       (cost - baseline) / greatest(spread, 0.1 * abs(baseline), 0.01) AS score,
       cost - baseline AS impact
FROM scored JOIN typical USING (provider, metric)
WHERE history >= {config.ANOMALY_MIN_HISTORY_DAYS}
  AND abs(cost - baseline) / greatest(spread, 0.1 * abs(baseline), 0.01) >= {config.ANOMALY_SCORE}
  AND abs(cost - baseline) >= greatest({config.ANOMALY_MIN_SHARE_OF_DAILY_SPEND} * abs(daily_spend), 1)
"""

TABLES = {
    "daily": DAILY,
    "tag_daily": TAG_DAILY,
    "resource_daily": RESOURCE_DAILY,
    "anomalies": ANOMALIES,
}


def compute(session: duckdb.DuckDBPyConnection, table: str) -> None:
    session.execute(TABLES[table])


def build(session: duckdb.DuckDBPyConnection, file_id: int, on_step=lambda name: None) -> None:
    for table in TABLES:
        on_step(table)
        compute(session, table)
        columns = [row[0] for row in session.execute(f"DESCRIBE {table}").fetchall()]
        listing = ", ".join(columns)
        session.execute(f"INSERT INTO pg.lens.{table} (file_id, {listing}) SELECT {file_id}, {listing} FROM {table}")


def summary(session: duckdb.DuckDBPyConnection) -> dict:
    providers = session.execute(
        """
        SELECT provider, min(charge_date), max(charge_date), sum(row_count), sum(billed), sum(effective)
        FROM daily GROUP BY provider ORDER BY sum(abs(coalesce(billed, 0))) DESC
        """
    ).fetchall()
    currencies = session.execute("SELECT currency FROM daily GROUP BY 1 ORDER BY sum(row_count) DESC").fetchall()
    return {
        "providers": [
            {"name": name, "first_day": str(first), "last_day": str(last), "rows": rows, "billed": billed, "effective": effective}
            for name, first, last, rows, billed, effective in providers
        ],
        "currencies": [c[0] for c in currencies],
        "period_start": min(p[1] for p in providers),
        "period_end": max(p[2] for p in providers),
    }
