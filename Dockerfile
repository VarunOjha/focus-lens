FROM node:22-bookworm-slim AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM postgres:17-bookworm
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 python3-venv \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --create-home --shell /usr/sbin/nologin lens

COPY backend/requirements-dev.txt backend/requirements.txt /app/
RUN python3 -m venv /opt/venv && /opt/venv/bin/pip install --no-cache-dir -r /app/requirements-dev.txt

USER lens
RUN /opt/venv/bin/python -c "import duckdb; duckdb.connect().execute('INSTALL postgres')"
USER root

COPY backend/ /app/
COPY --from=web /web/dist /app/static
COPY docker/entrypoint.sh /usr/local/bin/focus-lens
RUN mkdir -p /data /tmp/lens-duckdb && chown lens /tmp/lens-duckdb

ENV PYTHONPATH=/app PYTHONUNBUFFERED=1
WORKDIR /app
EXPOSE 8080
VOLUME ["/data"]
ENTRYPOINT ["focus-lens"]
