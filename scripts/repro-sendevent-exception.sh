#!/bin/zsh
set -euo pipefail

BIN=${1:?usage: repro-sendevent-exception.sh <static-terminal-binary>}
ROOT=$(cd "$(dirname "$0")" && pwd)
DYLIB=$(mktemp -t sendevent-exception).dylib
ERR=$(mktemp -t sendevent-exception).stderr

cleanup() {
  if [[ -n ${PID:-} ]] && kill -0 "$PID" 2>/dev/null; then
    kill "$PID" 2>/dev/null || true
    wait "$PID" 2>/dev/null || true
  fi
  rm -f "$DYLIB" "$ERR"
}
trap cleanup EXIT

clang -dynamiclib -fobjc-arc -framework AppKit -o "$DYLIB" "$ROOT/sendevent-exception.m"

DYLD_INSERT_LIBRARIES="$DYLIB" "$BIN" >/dev/null 2>"$ERR" &
PID=$!

for _ in {1..20}; do
  if ! kill -0 "$PID" 2>/dev/null; then
    echo "FAIL: process died after sendEvent exception"
    cat "$ERR"
    exit 1
  fi
  if grep -q "inject: raising inside" "$ERR"; then
    break
  fi
  sleep 0.25
done

if ! grep -q "inject: raising inside" "$ERR"; then
  echo "FAIL: injector never raised"
  cat "$ERR"
  exit 1
fi

sleep 8
if ! kill -0 "$PID" 2>/dev/null; then
  echo "FAIL: process died after sendEvent exception"
  cat "$ERR"
  exit 1
fi

echo "PASS: process survived sendEvent exception"
cat "$ERR"
