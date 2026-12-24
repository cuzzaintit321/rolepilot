#!/usr/bin/env bash
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

if [[ "${1:-}" == "-h" || "${1:-}" == "--help" ]]; then
  printf 'Usage: bash start.sh [port-number]\n'
  exit 0
fi

if [[ $# -gt 1 ]]; then
  printf 'Usage: bash start.sh [port-number]\n' >&2
  exit 1
fi

app_port="${1:-4173}"
if [[ ! "$app_port" =~ ^[0-9]+$ ]] || ((10#$app_port < 1 || 10#$app_port > 65535)); then
  printf 'Usage: bash start.sh [port-number] (1-65535)\n' >&2
  exit 1
fi
app_port="$((10#$app_port))"

if [[ ! -f dist/index.html ]]; then
  printf 'Build the app first: npm ci && npm run build\n' >&2
  exit 1
fi

if ! command -v python3 >/dev/null 2>&1; then
  printf 'Python 3 is required to serve the built app.\n' >&2
  exit 1
fi

printf 'RolePilot: http://127.0.0.1:%s\nKeep this terminal open. Press Ctrl+C to stop.\n' "$app_port"
exec python3 -m http.server "$app_port" --bind 127.0.0.1 --directory dist
