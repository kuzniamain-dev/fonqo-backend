#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DATA_DIR="$ROOT/.pgdata"
ENV_FILE="$ROOT/.env"
PG_BIN="${PG_BIN:-}"
export LC_ALL="${LC_ALL:-en_US.UTF-8}"

find_pg_bin() {
  if [ -n "$PG_BIN" ] && [ -x "$PG_BIN/initdb" ]; then return; fi
  for candidate in /opt/homebrew/opt/postgresql@17/bin /opt/homebrew/opt/postgresql@16/bin /usr/local/opt/postgresql@17/bin /usr/lib/postgresql/17/bin /usr/lib/postgresql/16/bin; do
    if [ -x "$candidate/initdb" ]; then PG_BIN="$candidate"; return; fi
  done
  if command -v initdb >/dev/null 2>&1; then PG_BIN="$(dirname "$(command -v initdb)")"; return; fi
  echo "PostgreSQL binaries not found. Install PostgreSQL 16+ or set PG_BIN, or use docker compose up -d." >&2
  exit 1
}

ensure_env() {
  if [ ! -f "$ENV_FILE" ]; then
    local password
    password="$(openssl rand -hex 16)"
    sed "s/CHANGE_ME_LOCAL_PASSWORD/$password/g" "$ROOT/.env.example" > "$ENV_FILE"
    chmod 600 "$ENV_FILE"
    echo "Created .env with a generated local database password."
  fi
}

read_var() {
  grep -E "^$1=" "$ENV_FILE" | head -n1 | cut -d= -f2-
}

start() {
  find_pg_bin
  ensure_env
  local password port
  password="$(read_var DB_PASSWORD)"
  port="$(read_var DB_PORT)"
  port="${port:-5434}"

  if [ ! -d "$DATA_DIR" ]; then
    local pwfile
    pwfile="$(mktemp)"
    printf '%s' "$password" > "$pwfile"
    "$PG_BIN/initdb" -D "$DATA_DIR" --username=fonqo --auth=scram-sha-256 --pwfile="$pwfile" --encoding=UTF8 --locale=en_US.UTF-8 >/dev/null
    rm -f "$pwfile"
  fi

  if "$PG_BIN/pg_ctl" -D "$DATA_DIR" status >/dev/null 2>&1; then
    echo "Local PostgreSQL is already running on 127.0.0.1:$port"
  else
    "$PG_BIN/pg_ctl" -D "$DATA_DIR" -l "$DATA_DIR/server.log" -w \
      -o "-p $port -c listen_addresses=127.0.0.1 -c unix_socket_directories=$DATA_DIR" start >/dev/null
    echo "Local PostgreSQL started on 127.0.0.1:$port"
  fi

  for db in fonqo fonqo_test; do
    exists="$(PGPASSWORD="$password" "$PG_BIN/psql" -h 127.0.0.1 -p "$port" -U fonqo -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='$db'")"
    if [ "$exists" != "1" ]; then
      PGPASSWORD="$password" "$PG_BIN/createdb" -h 127.0.0.1 -p "$port" -U fonqo "$db"
      echo "Created database $db"
    fi
  done
}

stop() {
  find_pg_bin
  if [ -d "$DATA_DIR" ] && "$PG_BIN/pg_ctl" -D "$DATA_DIR" status >/dev/null 2>&1; then
    "$PG_BIN/pg_ctl" -D "$DATA_DIR" -m fast -w stop >/dev/null
    echo "Local PostgreSQL stopped"
  else
    echo "Local PostgreSQL is not running"
  fi
}

reset() {
  stop
  case "$DATA_DIR" in
    "$ROOT"/.pgdata) rm -rf "$DATA_DIR" ;;
    *) echo "Refusing to delete unexpected path: $DATA_DIR" >&2; exit 1 ;;
  esac
  start
}

createdb_named() {
  local name="${1:-}"
  if [[ ! "$name" =~ ^fonqo_[a-z0-9_]*test[a-z0-9_]*$ ]]; then
    echo "Database name must match fonqo_*test* (letters, digits, underscore)." >&2
    exit 1
  fi
  find_pg_bin
  ensure_env
  local password port exists
  password="$(read_var DB_PASSWORD)"
  port="$(read_var DB_PORT)"
  port="${port:-5434}"
  exists="$(PGPASSWORD="$password" "$PG_BIN/psql" -h 127.0.0.1 -p "$port" -U fonqo -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='$name'")"
  if [ "$exists" != "1" ]; then
    PGPASSWORD="$password" "$PG_BIN/createdb" -h 127.0.0.1 -p "$port" -U fonqo "$name"
    echo "Created database $name"
  else
    echo "Database $name already exists"
  fi
}

case "${1:-}" in
  createdb) createdb_named "${2:-}" ;;
  start) start ;;
  stop) stop ;;
  reset) reset ;;
  *) echo "Usage: scripts/dev-db.sh start|stop|reset|createdb <fonqo_..._test_...>" >&2; exit 1 ;;
esac
