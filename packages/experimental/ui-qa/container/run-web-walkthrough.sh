#!/bin/sh
# Walk the dsh Web GUI with the UI QA agent without touching a host install:
# the GUI runs inside the container on an OS-assigned port with its own DSH_HOME.
set -eu

repo=/src/dsh
out=${1:-/tmp/uiqa-web}
home=$(mktemp -d /tmp/dsh-home.XXXXXX)
log=$(mktemp /tmp/dsh-web.XXXXXX.log)
server_pid=
url=

stop_server() {
  if [ -n "$server_pid" ]; then
    kill "$server_pid" 2>/dev/null || true
    wait "$server_pid" 2>/dev/null || true
  fi
  rm -rf "$home" "$log" 2>/dev/null || true
}
trap stop_server EXIT
trap 'stop_server; trap - EXIT; exit 130' INT TERM

cd "$repo"
DSH_HOME="$home" node --import tsx/esm apps/cli/src/bin.ts web --port 0 --no-open >"$log" 2>&1 &
server_pid=$!

# The startup line reports the URL the listener actually bound.
attempt=0
while [ "$attempt" -lt 300 ]; do
  if ! kill -0 "$server_pid" 2>/dev/null; then
    echo "dsh web exited during startup; log follows:" >&2
    cat "$log" >&2
    exit 1
  fi
  url=$(sed -n 's/^dsh web: \(http:\/\/[^[:space:]]*\).*$/\1/p' "$log" | tail -n 1)
  if [ -n "$url" ]; then break; fi
  attempt=$((attempt + 1))
  sleep 1
done
if [ -z "$url" ]; then
  echo "dsh web did not report a URL within 300 seconds; log follows:" >&2
  cat "$log" >&2
  exit 1
fi
echo "dsh web: $url"

attempt=0
while [ "$attempt" -lt 120 ]; do
  if curl -fsS -o /dev/null "$url"; then break; fi
  attempt=$((attempt + 1))
  sleep 1
done
if ! curl -fsS -o /dev/null "$url"; then
  echo "dsh web did not answer at $url; log follows:" >&2
  cat "$log" >&2
  exit 1
fi

mkdir -p "$out"
node --import tsx/esm packages/experimental/ui-qa/src/cli.ts \
  --url "$url" --viewport 1440x900 --out "$out"
