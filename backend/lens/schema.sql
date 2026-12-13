CREATE SCHEMA IF NOT EXISTS lens;
CREATE SCHEMA IF NOT EXISTS raw;

-- A dataset is a folder of Parquet files in the data folder (or one loose file).
-- `name` is the file's path relative to the data folder.
CREATE TABLE IF NOT EXISTS lens.files (
    id             serial PRIMARY KEY,
    dataset        text NOT NULL,
    name           text NOT NULL UNIQUE,
    table_name     text,
    size_bytes     bigint NOT NULL,
    checksum       text NOT NULL,
    status         text NOT NULL DEFAULT 'pending',
    step           text,
    error          text,
    focus_version  text,
    row_count      bigint,
    providers      jsonb NOT NULL DEFAULT '[]',
    currencies     jsonb NOT NULL DEFAULT '[]',
    period_start   date,
    period_end     date,
    checks_total   integer,
    checks_passed  integer,
    columns        jsonb NOT NULL DEFAULT '[]',
    capabilities   jsonb NOT NULL DEFAULT '{}',
    load_seconds   real,
    loaded_at      timestamptz
);

CREATE TABLE IF NOT EXISTS lens.issues (
    id             bigserial PRIMARY KEY,
    file_id        integer NOT NULL REFERENCES lens.files ON DELETE CASCADE,
    rule_id        text NOT NULL,
    category       text NOT NULL,
    severity       text NOT NULL,
    column_name    text,
    provider       text,
    title          text NOT NULL,
    detail         text NOT NULL,
    expected       text,
    affected_rows  bigint,
    total_rows     bigint,
    examples       jsonb NOT NULL DEFAULT '[]',
    affects        jsonb NOT NULL DEFAULT '[]'
);
CREATE INDEX IF NOT EXISTS files_dataset ON lens.files (dataset);
CREATE INDEX IF NOT EXISTS issues_file ON lens.issues (file_id);

CREATE TABLE IF NOT EXISTS lens.daily (
    file_id            integer NOT NULL REFERENCES lens.files ON DELETE CASCADE,
    charge_date        date NOT NULL,
    provider           text NOT NULL,
    currency           text NOT NULL,
    service_category   text,
    service_name       text,
    region             text,
    sub_account        text,
    charge_category    text,
    pricing_category   text,
    commitment_type    text,
    commitment_status  text,
    tagged             boolean,
    billed             double precision,
    effective          double precision,
    list               double precision,
    contracted         double precision,
    row_count          bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS daily_scope ON lens.daily (file_id, charge_date);

CREATE TABLE IF NOT EXISTS lens.tag_daily (
    file_id      integer NOT NULL REFERENCES lens.files ON DELETE CASCADE,
    charge_date  date NOT NULL,
    provider     text NOT NULL,
    currency     text NOT NULL,
    tag_key      text NOT NULL,
    tag_value    text NOT NULL,
    billed       double precision,
    effective    double precision,
    list         double precision,
    row_count    bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS tag_daily_scope ON lens.tag_daily (file_id, tag_key, charge_date);

CREATE TABLE IF NOT EXISTS lens.resource_daily (
    file_id        integer NOT NULL REFERENCES lens.files ON DELETE CASCADE,
    charge_date    date NOT NULL,
    provider       text NOT NULL,
    currency       text NOT NULL,
    service_name   text,
    resource_id    text NOT NULL,
    resource_name  text,
    resource_type  text,
    billed         double precision,
    effective      double precision,
    list           double precision
);
CREATE INDEX IF NOT EXISTS resource_daily_scope ON lens.resource_daily (file_id, charge_date);

CREATE TABLE IF NOT EXISTS lens.anomalies (
    file_id       integer NOT NULL REFERENCES lens.files ON DELETE CASCADE,
    charge_date   date NOT NULL,
    provider      text NOT NULL,
    currency      text NOT NULL,
    service_name  text,
    sub_account   text,
    metric        text NOT NULL,
    cost          double precision NOT NULL,
    baseline      double precision NOT NULL,
    spread        double precision NOT NULL,
    score         double precision NOT NULL,
    impact        double precision NOT NULL
);
CREATE INDEX IF NOT EXISTS anomalies_scope ON lens.anomalies (file_id, metric, charge_date);
