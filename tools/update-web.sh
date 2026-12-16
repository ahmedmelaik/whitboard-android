#!/usr/bin/env bash
# بيجيب آخر واجهة من نسخة الويندوز (ahmedmelaik/whitboard فرع whiteboard-app) ويحطها في web/
# الاستخدام: npm run update-web  [اسم الفرع]
set -euo pipefail
BRANCH="${1:-whiteboard-app}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
git clone --depth 1 --branch "$BRANCH" https://github.com/ahmedmelaik/whitboard "$TMP/win"
rm -rf "$ROOT/web"
cp -r "$TMP/win/src" "$ROOT/web"
git -C "$TMP/win" rev-parse --short HEAD > "$ROOT/web/.upstream"
VER="$(node -p "require('$TMP/win/package.json').version")"
node -e "const f='$ROOT/package.json';const p=require(f);p.webVersion='$VER';require('fs').writeFileSync(f,JSON.stringify(p,null,2)+'\n')"
echo "web/ اتحدّث لنسخة الويندوز $VER ($(cat "$ROOT/web/.upstream"))"
