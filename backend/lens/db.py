from contextlib import contextmanager
from pathlib import Path

import psycopg
from psycopg.rows import dict_row

from . import config


@contextmanager
def connect():
    with psycopg.connect(config.DSN, autocommit=True, row_factory=dict_row) as connection:
        yield connection


def query(sql: str, params: dict | tuple | None = None) -> list[dict]:
    with connect() as connection:
        return connection.execute(sql, params).fetchall()


def execute(sql: str, params: dict | tuple | None = None) -> None:
    with connect() as connection:
        connection.execute(sql, params)


# Postgres only caches what is in the data folder. Raise this when the tables or the
# checks change, and every file is validated and loaded again on the next start.
SCHEMA_VERSION = 3


def migrate() -> None:
    execute("CREATE SCHEMA IF NOT EXISTS lens")
    execute("CREATE TABLE IF NOT EXISTS lens.meta (schema_version integer NOT NULL)")
    stored = query("SELECT schema_version FROM lens.meta")
    if not stored or stored[0]["schema_version"] != SCHEMA_VERSION:
        execute("DROP SCHEMA IF EXISTS raw CASCADE")
        execute("DROP SCHEMA lens CASCADE")
        execute("CREATE SCHEMA lens")
        execute("CREATE TABLE lens.meta (schema_version integer NOT NULL)")
        execute("INSERT INTO lens.meta VALUES (%s)", (SCHEMA_VERSION,))
    execute(Path(__file__).with_name("schema.sql").read_text())
