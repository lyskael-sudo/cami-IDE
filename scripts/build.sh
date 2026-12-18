#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"

cd "$ROOT_DIR"
npm --prefix gole ci --ignore-scripts
npm run dist:dir

APP_PATH="$ROOT_DIR/release/linux-unpacked/cami"
if [[ ! -x "$APP_PATH" ]]; then
  printf 'L’application compilée est absente ou non exécutable : %s\n' "$APP_PATH" >&2
  exit 1
fi

printf '\nBuild terminé. Lancez Cami avec :\n  "%s"\n' "$APP_PATH"
printf 'Pour tester cette version pendant que Cami est déjà ouvert :\n  "%s" --cami-preview-instance\n' "$APP_PATH"
