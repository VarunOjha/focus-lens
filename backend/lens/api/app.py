import logging
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from .. import config, db
from ..loader import sync
from . import queries
from .scope import Scope, ready_files, resolve

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(message)s")


@asynccontextmanager
async def lifespan(_: FastAPI):
    db.migrate()
    sync.sync_in_background()
    yield


app = FastAPI(title="FOCUS Lens", lifespan=lifespan)


def dimension(name: str) -> str:
    if name not in queries.DIMENSIONS:
        raise HTTPException(400, f"dimension must be one of {', '.join(queries.DIMENSIONS)}")
    return name


@app.get("/api/health")
def health():
    db.query("SELECT 1")
    return {"status": "ok"}


@app.get("/api/datasets")
def datasets():
    return {"datasets": queries.datasets(), "loading": sync.is_running()}


@app.post("/api/rescan")
def rescan():
    sync.sync_in_background()
    return {"started": True}


@app.get("/api/scope")
def scope_info(scope: Scope = Depends(resolve), dataset: str | None = Query(None)):
    return queries.scope_info(scope, ready_files(dataset))


@app.get("/api/pulse")
def pulse(scope: Scope = Depends(resolve)):
    return queries.pulse(scope)


@app.get("/api/breakdown")
def breakdown(
    scope: Scope = Depends(resolve),
    by: str = "service_name",
    filter_by: str | None = None,
    filter_value: str | None = None,
):
    return queries.breakdown(scope, dimension(by), dimension(filter_by) if filter_by else None, filter_value)


@app.get("/api/matrix")
def matrix(scope: Scope = Depends(resolve)):
    return queries.matrix(scope)


@app.get("/api/owners")
def owners(scope: Scope = Depends(resolve)):
    return queries.owners(scope)


@app.get("/api/tags")
def tags(key: str, scope: Scope = Depends(resolve)):
    return queries.tag_values(scope, key)


@app.get("/api/rates")
def rates(scope: Scope = Depends(resolve)):
    return queries.rates(scope)


@app.get("/api/anomalies")
def anomalies(scope: Scope = Depends(resolve)):
    return queries.anomalies(scope)


@app.get("/api/anomaly-series")
def anomaly_series(
    file_id: int,
    provider: str,
    service_name: str | None = None,
    sub_account: str | None = None,
    metric: str = "billed",
):
    return queries.anomaly_series(file_id, provider, service_name, sub_account, "effective" if metric == "effective" else "billed")


@app.get("/api/file-health")
def file_health(dataset: str | None = Query(None)):
    rows = db.query(
        """
        SELECT * FROM lens.files
        WHERE status IN ('ready', 'rejected') AND (%(dataset)s::text IS NULL OR dataset = %(dataset)s)
        ORDER BY name
        """,
        {"dataset": dataset},
    )
    if not rows:
        raise HTTPException(404, "No such dataset")
    return queries.file_health(rows)


if config.STATIC_DIR.is_dir():
    app.mount("/assets", StaticFiles(directory=config.STATIC_DIR / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        candidate = config.STATIC_DIR / path
        if path and candidate.is_file() and config.STATIC_DIR in candidate.resolve().parents:
            return FileResponse(candidate)
        return FileResponse(config.STATIC_DIR / "index.html")
