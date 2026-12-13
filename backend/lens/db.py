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


def migrate() -> None:
    execute(Path(__file__).with_name("schema.sql").read_text())
