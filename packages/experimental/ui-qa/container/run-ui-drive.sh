#!/bin/sh
# Start an isolated dsh web inside the container and drive the real UI over it.
set -eu

scenario=$1
out=$2
viewport=${3:-1440x900}
case "$scenario" in
  *.json) ;;
  *) scenario="$scenario.json" ;;
esac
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

cd /src/dsh
DSH_HOME="$home" node --import tsx/esm apps/cli/src/bin.ts web --port 0 --no-open >"$log" 2>&1 &
server_pid=$!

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

mkdir -p "$out"
node --import tsx/esm /src/dsh/packages/experimental/ui-qa/container/drive-ui.ts \
  --url "$url" --out "$out" \
  --scenario "/src/dsh/packages/experimental/ui-qa/container/scenarios/$scenario" \
  --viewport "$viewport"
