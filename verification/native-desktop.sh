#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
if [ "${BYTEUNPACK_QA_SKIP_BUILD:-0}" != 1 ]; then
  npm run tauri -- build --bundles app --config '{"productName":"ByteUnpack QA","identifier":"app.byteunpack.nativeqa","app":{"windows":[{"label":"main","title":"ByteUnpack QA","width":1160,"height":760,"minWidth":780,"minHeight":560,"titleBarStyle":"Overlay","hiddenTitle":true}]}}'
fi
app='src-tauri/target/release/bundle/macos/ByteUnpack QA.app'
[ "$(plutil -extract CFBundleIdentifier raw "$app/Contents/Info.plist")" = 'app.byteunpack.nativeqa' ]
fixture_dir=$(mktemp -d "${TMPDIR%/}/byteunpack-nativeqa.XXXXXX")
printf '{"native":true,"message":"테스트"}' > "$fixture_dir/input.json"
"$app/Contents/MacOS/byteunpack-desktop" > "${fixture_dir}.log" 2>&1 &
app_pid=$!
cleanup() {
  kill "$app_pid" 2>/dev/null || true
  wait "$app_pid" 2>/dev/null || true
  rm -rf "$fixture_dir"
  rm -f "${fixture_dir}.log"
}
trap cleanup EXIT HUP INT TERM
swift verification/native-desktop.swift "$app_pid" "$fixture_dir"
python3 - "$fixture_dir/output.txt" <<'PYCODE'
import json
import sys
from pathlib import Path
output = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
assert output == {"native": True, "message": "테스트"}, output
print("PASS exported JSON file contents")
PYCODE
