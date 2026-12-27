#!/usr/bin/env bash
# 验证人站在船上不会悬空。用法: ./test-boats.sh <Skybox 仓库路径> <build.sh 的输出目录>
set -euo pipefail
repo=$(realpath "$1"); built=$(realpath "$2"); here=$(cd "$(dirname "$0")" && pwd); work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
node "$here/../patches/apply.js" "$repo/src" "$work/src"
python3 - "$built/assets" "$work" <<'PY'
import json, pathlib, struct, sys, zipfile
want = {'Lagoon Canoe': 'canoe', 'Water Taxi': 'taxi'}
for file in pathlib.Path(sys.argv[1]).glob('*.skypack'):
    with zipfile.ZipFile(file) as z:
        info = json.loads(z.read('asset.json'))
        if info['name'] in want:
            data = z.read(info['model'])
            (pathlib.Path(sys.argv[2]) / want[info['name']]).write_bytes(struct.pack('<III', len(data), 0, 0) + data)
PY
"${CXX:-clang++}" -std=c++17 -O2 -w -ffp-contract=off -include "$here/compat/detmath.hpp" -I"$here/compat" -I"$work/src" "$here/boats.cpp" "$work/src/world.cpp" -o "$work/boats" -pthread
"$work/boats" "$work/canoe" "$work/taxi"
