"""Keep Postgres in step with the Parquet files in the data folder."""

import hashlib
import json
import logging
import re
import threading
import time
from pathlib import Path

import duckdb

from .. import config, db
from . import checks, rollups, rules, source

log = logging.getLogger("lens.loader")
_lock = threading.Lock()


def checksum(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        while chunk := handle.read(1 << 20):
            digest.update(chunk)
    return digest.hexdigest()


def table_name(file_id: int, name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "_", Path(name).stem.lower()).strip("_")[:40]
    return f"f{file_id}_{slug}"


def set_state(file_id: int, **fields) -> None:
    assignments = ", ".join(f"{key} = %({key})s" for key in fields)
    db.execute(f"UPDATE lens.files SET {assignments} WHERE id = %(id)s", {**fields, "id": file_id})


def drop_file(file_row: dict) -> None:
    if file_row["table_name"]:
        db.execute(f"DROP TABLE IF EXISTS raw.{source.quote(file_row['table_name'])}")
    db.execute("DELETE FROM lens.files WHERE id = %s", (file_row["id"],))


def dataset_files() -> dict[str, tuple[Path, str]]:
    """Map each Parquet file's relative path to (path, dataset name).

    A folder in the data folder is a dataset holding every Parquet file below it.
    A Parquet file directly in the data folder is a dataset of its own.
    """
    found: dict[str, tuple[Path, str]] = {}
    for entry in sorted(config.DATA_DIR.iterdir()):
        if entry.name.startswith("."):
            continue
        if entry.is_dir():
            for path in sorted(entry.rglob("*.parquet")):
                if path.is_file():
                    found[path.relative_to(config.DATA_DIR).as_posix()] = (path, entry.name)
        elif entry.is_file() and entry.suffix == ".parquet":
            found[entry.name] = (entry, entry.stem)
    return found


def discover() -> list[int]:
    """Register new and changed files, forget deleted ones. Returns ids to load.

    A file whose checksum is unchanged is never loaded again.
    """
    on_disk = dict(sorted(dataset_files().items(), key=lambda item: item[1][0].stat().st_size))
    known = {row["name"]: row for row in db.query("SELECT * FROM lens.files")}
    for name, row in known.items():
        if name not in on_disk:
            log.info("removed: %s", name)
            drop_file(row)

    pending = []
    for name, (path, dataset) in on_disk.items():
        row = known.get(name)
        size = path.stat().st_size
        digest = checksum(path)
        if row and row["checksum"] == digest and row["status"] in ("ready", "rejected"):
            continue
        if row:
            drop_file(row)
        created = db.query(
            "INSERT INTO lens.files (dataset, name, size_bytes, checksum, status, step) "
            "VALUES (%s, %s, %s, %s, 'pending', 'Waiting') RETURNING id",
            (dataset, name, size, digest),
        )
        pending.append(created[0]["id"])
    return pending


def save_report(file_id: int, report: checks.Report) -> None:
    with db.connect() as connection:
        connection.execute("DELETE FROM lens.issues WHERE file_id = %s", (file_id,))
        for issue in report.issues:
            row = issue.as_row()
            row.update(file_id=file_id, examples=json.dumps(row["examples"], default=str), affects=json.dumps(row["affects"]))
            connection.execute(
                """
                INSERT INTO lens.issues (file_id, rule_id, category, severity, column_name, provider, title, detail,
                                         expected, affected_rows, total_rows, examples, affects)
                VALUES (%(file_id)s, %(rule_id)s, %(category)s, %(severity)s, %(column_name)s, %(provider)s, %(title)s,
                        %(detail)s, %(expected)s, %(affected_rows)s, %(total_rows)s, %(examples)s, %(affects)s)
                """,
                row,
            )
    set_state(
        file_id,
        focus_version=report.version,
        row_count=report.row_count,
        checks_total=report.checks_total,
        checks_passed=report.checks_passed,
        columns=json.dumps(report.columns),
    )


def load_file(file_id: int) -> None:
    row = db.query("SELECT * FROM lens.files WHERE id = %s", (file_id,))[0]
    path = config.DATA_DIR / row["name"]
    started = time.monotonic()
    session = source.open_session()
    try:
        set_state(file_id, status="loading", step="Reading columns")
        try:
            types = source.describe(session, path)
        except duckdb.Error:
            unreadable = checks.Report(version="")
            unreadable.add(checks.Issue("file-unreadable", checks.CONFORMANCE, checks.BLOCKER, "Not a readable Parquet file",
                                        "The file could not be opened as Parquet. It may be truncated or in another format.",
                                        expected="A complete Apache Parquet file."))
            save_report(file_id, unreadable)
            set_state(file_id, status="rejected", step=None, focus_version=None, error="Not a readable Parquet file")
            return
        if aside := checks.other_dataset(types):
            report = checks.Report(version="")
            report.add(aside)
            save_report(file_id, report)
            set_state(file_id, status="rejected", step=None, focus_version=None, error=aside.title)
            return
        ruleset = rules.load(rules.detect_version(set(types)))

        set_state(file_id, step=f"Checking against FOCUS {ruleset.version}")
        report = checks.check_conformance(session, types, ruleset)
        if report.blocked:
            save_report(file_id, report)
            set_state(file_id, status="rejected", step=None, error="Missing or unusable core columns")
            return

        source.create_src_view(session, types, ruleset)
        set_state(file_id, step="Checking data trust")
        checks.check_trust(session, types, ruleset, report)
        save_report(file_id, report)

        raw_table = table_name(file_id, row["name"])
        set_state(file_id, step=f"Copying {report.row_count:,} rows to Postgres", table_name=raw_table)
        session.execute(f"ATTACH {source.literal(config.DSN)} AS pg (TYPE postgres)")
        session.execute(f"CREATE TABLE pg.raw.{source.quote(raw_table)} AS SELECT * FROM file")

        rollups.build(session, file_id, lambda name: set_state(file_id, step=f"Building {name.replace('_', ' ')}"))
        summary = rollups.summary(session)
        set_state(
            file_id,
            status="ready",
            step=None,
            error=None,
            providers=json.dumps(summary["providers"]),
            currencies=json.dumps(summary["currencies"]),
            period_start=summary["period_start"],
            period_end=summary["period_end"],
            capabilities=json.dumps(checks.capabilities(session)),
            load_seconds=time.monotonic() - started,
        )
        db.execute("UPDATE lens.files SET loaded_at = now() WHERE id = %s", (file_id,))
        log.info("loaded %s in %.1fs", row["name"], time.monotonic() - started)
    except Exception as error:  # noqa: BLE001 - one bad file must not stop the others
        log.exception("failed to load %s", row["name"])
        set_state(file_id, status="failed", step=None, error=str(error).splitlines()[0][:500])
    finally:
        session.close()


def sync() -> None:
    """Run one sync pass. Concurrent calls are ignored."""
    if not _lock.acquire(blocking=False):
        return
    try:
        for row in db.query("SELECT * FROM lens.files WHERE status IN ('pending', 'loading', 'failed')"):
            drop_file(row)
        for file_id in discover():
            load_file(file_id)
    finally:
        _lock.release()


def sync_in_background() -> None:
    threading.Thread(target=sync, name="lens-loader", daemon=True).start()


def is_running() -> bool:
    return _lock.locked()
