#!/usr/bin/env bash
# FOCUS Lens launcher for macOS, Linux, WSL and Git Bash.
# The only requirement is Docker (or Podman).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
IMAGE="focus-lens"
CONTAINER="focus-lens"
VOLUME="focus-lens-pgdata"
PORT="${LENS_PORT:-8642}"
DATA_DIR="${LENS_DATA_DIR:-$ROOT/data}"
DEMO_URL="${LENS_DEMO_URL:-https://github.com/VarunOjha/focus-lens/releases/download/demo-data-v1}"
DEMO_DATASET="focus-sample-1.0"
DEMO_FILES="focus-sample-1.0.parquet"
MIN_MEMORY_MB=2500
RUNTIME=""

say()  { printf 'focus-lens: %s\n' "$*"; }
fail() { printf 'focus-lens: error: %s\n' "$1" >&2; shift; for hint in "$@"; do printf '  %s\n' "$hint" >&2; done; exit 1; }

usage() {
    cat <<EOF
Usage: scripts/lens.sh <command>

  start     Build the image if needed and start FOCUS Lens
  stop      Stop FOCUS Lens (loaded data is kept)
  restart   Stop, then start
  rebuild   Rebuild the image from source, then start
  status    Show whether FOCUS Lens is running and each file's state
  logs      Follow the application log
  reset     Delete all loaded data so every file is loaded again on next start
  samples   Copy the bundled sample datasets into the data folder, then start
  demo      Like samples, and also download the large FOCUS sample (214 MB)
  test      Run the backend tests inside the image
  help      Show this message

Settings (environment variables):
  LENS_PORT      Port on localhost (default 8642)
  LENS_DATA_DIR  Folder holding your datasets (default ./data)
  LENS_RUNTIME   docker or podman (default: whichever is installed)
EOF
}

find_runtime() {
    if [ -n "${LENS_RUNTIME:-}" ]; then
        command -v "$LENS_RUNTIME" >/dev/null 2>&1 || fail "LENS_RUNTIME is set to '$LENS_RUNTIME' but that command was not found."
        RUNTIME="$LENS_RUNTIME"
    elif command -v docker >/dev/null 2>&1; then
        RUNTIME="docker"
    elif command -v podman >/dev/null 2>&1; then
        RUNTIME="podman"
    else
        fail "Docker was not found." \
            "Install Docker Desktop: https://docs.docker.com/get-docker/" \
            "Podman also works: https://podman.io/docs/installation"
    fi
    if ! "$RUNTIME" info >/dev/null 2>&1; then
        if [ "$RUNTIME" = "podman" ]; then
            fail "Podman is installed but not running." "Start it with: podman machine start"
        fi
        fail "Docker is installed but not running." "Start Docker Desktop (or the docker service) and try again."
    fi
}

check_memory() {
    local bytes
    bytes="$("$RUNTIME" info --format '{{.MemTotal}}' 2>/dev/null || true)"
    case "$bytes" in ''|*[!0-9]*) bytes="$("$RUNTIME" info --format '{{.Host.MemTotal}}' 2>/dev/null || true)" ;; esac
    case "$bytes" in ''|*[!0-9]*) return 0 ;; esac
    if [ $((bytes / 1048576)) -lt "$MIN_MEMORY_MB" ]; then
        say "warning: $RUNTIME has $((bytes / 1048576)) MB of memory; large files load more reliably with ${MIN_MEMORY_MB} MB or more."
    fi
}

check_data_dir() {
    [ -d "$DATA_DIR" ] || fail "Data folder not found: $DATA_DIR" "Create it and add FOCUS .parquet files, or set LENS_DATA_DIR."
    [ -r "$DATA_DIR" ] || fail "Data folder is not readable: $DATA_DIR"
    local count
    count="$(find "$DATA_DIR" -name '*.parquet' -type f | wc -l | tr -d ' ')"
    if [ "$count" -eq 0 ]; then
        say "warning: no .parquet files in $DATA_DIR. The app will start empty."
        say "         Add a folder of Parquet files there, or run: scripts/lens.sh demo"
    else
        say "found $count Parquet file(s) in $DATA_DIR"
    fi
}

is_running() { [ "$("$RUNTIME" inspect -f '{{.State.Running}}' "$CONTAINER" 2>/dev/null || true)" = "true" ]; }
image_exists() { "$RUNTIME" image inspect "$IMAGE" >/dev/null 2>&1; }

check_port() {
    case "$PORT" in ''|*[!0-9]*) fail "LENS_PORT must be a number, got '$PORT'." ;; esac
    if (exec 3<>"/dev/tcp/127.0.0.1/$PORT") 2>/dev/null; then
        fail "Port $PORT is already in use." "Stop the program using it, or pick another port: LENS_PORT=8700 scripts/lens.sh start"
    fi
}

build_image() {
    [ -f "$ROOT/Dockerfile" ] || fail "Dockerfile not found in $ROOT. Run this script from a complete checkout."
    say "building the image (the first build downloads about 1 GB and takes a few minutes)"
    "$RUNTIME" build -t "$IMAGE" "$ROOT" || fail "The image build failed." "Check your internet connection and the output above."
}

wait_until_healthy() {
    local attempt
    for attempt in $(seq 1 90); do
        if ! is_running; then
            "$RUNTIME" logs --tail 30 "$CONTAINER" >&2 || true
            fail "FOCUS Lens stopped during startup. The last log lines are shown above."
        fi
        if "$RUNTIME" exec "$CONTAINER" /opt/venv/bin/python -c \
            "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8080/api/health', timeout=2)" >/dev/null 2>&1; then
            return 0
        fi
        sleep 1
    done
    fail "FOCUS Lens did not become ready within 90 seconds." "See what happened with: scripts/lens.sh logs"
}

start() {
    check_memory
    check_data_dir
    if is_running; then
        "$RUNTIME" exec "$CONTAINER" /opt/venv/bin/python -c \
            "import urllib.request; urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:8080/api/rescan', method='POST'), timeout=5)" \
            >/dev/null 2>&1 || true
        say "already running at http://localhost:$PORT; rescanning the data folder for new files"
        return 0
    fi
    "$RUNTIME" rm -f "$CONTAINER" >/dev/null 2>&1 || true
    check_port
    image_exists || build_image
    "$RUNTIME" run -d --name "$CONTAINER" \
        -p "127.0.0.1:$PORT:8080" \
        -v "$DATA_DIR:/data:ro" \
        -v "$VOLUME:/var/lib/postgresql/data" \
        "$IMAGE" >/dev/null || fail "The container could not be started."
    say "starting"
    wait_until_healthy
    say "ready at http://localhost:$PORT"
    say "files are validated and loaded in the background; the page shows progress"
}

stop() {
    if "$RUNTIME" rm -f "$CONTAINER" >/dev/null 2>&1; then say "stopped"; else say "not running"; fi
}

status() {
    if ! is_running; then
        say "not running"
        return 0
    fi
    say "running at http://localhost:$PORT"
    "$RUNTIME" exec "$CONTAINER" psql -U lens -d lens -c \
        "SELECT dataset, name AS file, status, coalesce(step, error, '') AS detail, row_count AS rows, to_char(loaded_at, 'YYYY-MM-DD HH24:MI') AS loaded FROM lens.files ORDER BY dataset, name"
}

reset() {
    printf 'focus-lens: this deletes all loaded data (your .parquet files are not touched). Continue? [y/N] '
    read -r answer
    case "$answer" in y|Y|yes|YES) ;; *) say "cancelled"; return 0 ;; esac
    "$RUNTIME" rm -f "$CONTAINER" >/dev/null 2>&1 || true
    "$RUNTIME" volume rm -f "$VOLUME" >/dev/null 2>&1 || true
    say "loaded data deleted; run 'scripts/lens.sh start' to load the files again"
}

copy_samples() {
    [ -d "$ROOT/samples" ] || fail "The samples folder is missing from $ROOT. Run this script from a complete checkout."
    mkdir -p "$DATA_DIR" || fail "Could not create $DATA_DIR"
    local source name
    for source in "$ROOT"/samples/*/; do
        name="$(basename "$source")"
        if [ -d "$DATA_DIR/$name" ]; then
            say "$name already present"
            continue
        fi
        mkdir -p "$DATA_DIR/$name" && cp "$source"*.parquet "$DATA_DIR/$name/" || fail "Could not copy $name into $DATA_DIR"
        say "added sample dataset $name"
    done
}

demo() {
    copy_samples
    command -v curl >/dev/null 2>&1 || fail "curl is needed to download the demo files." "Install curl, or download the files by hand from $DEMO_URL"
    local folder="$DATA_DIR/$DEMO_DATASET" file
    mkdir -p "$folder" || fail "Could not create $folder"
    for file in $DEMO_FILES; do
        if [ -s "$folder/$file" ]; then
            say "$file already present"
            continue
        fi
        say "downloading $file"
        if ! curl -fL --progress-bar -o "$folder/$file.part" "$DEMO_URL/$file"; then
            rm -f "$folder/$file.part"
            fail "Could not download $file from $DEMO_URL" "Check your internet connection, or set LENS_DEMO_URL."
        fi
        mv "$folder/$file.part" "$folder/$file"
    done
    start
}

run_tests() {
    image_exists || build_image
    "$RUNTIME" run --rm --entrypoint /opt/venv/bin/python "$IMAGE" -m pytest -q /app/tests
}

command="${1:-help}"
case "$command" in
    help|-h|--help) usage; exit 0 ;;
    start|stop|restart|rebuild|status|logs|reset|samples|demo|test) ;;
    *) usage >&2; fail "Unknown command: $command" ;;
esac

find_runtime
case "$command" in
    start)   start ;;
    stop)    stop ;;
    restart) stop; start ;;
    rebuild) stop; build_image; start ;;
    status)  status ;;
    logs)    is_running || fail "FOCUS Lens is not running."; "$RUNTIME" logs -f "$CONTAINER" ;;
    reset)   reset ;;
    samples) copy_samples; start ;;
    demo)    demo ;;
    test)    run_tests ;;
esac
