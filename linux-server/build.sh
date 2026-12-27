#!/usr/bin/env bash
# 在 Linux 上编译 SkyboxServer 并生成可运行目录。
# 用法: ./build.sh <Skybox 仓库路径> <输出目录>
# 依赖: clang、Node.js 26、python3、libpython3.x（Debian/Ubuntu: apt install clang libpython3-dev）
# 必须用 Clang：上游植被代码依赖函数参数的求值顺序，GCC 生成的世界与 Clang 编出的 WASM 客户端不一致。
set -euo pipefail
repo=$(realpath "${1:?请提供 Skybox 仓库路径}"); mkdir -p "${2:?请提供输出目录}"; out=$(realpath "$2")
here=$(cd "$(dirname "$0")" && pwd); src=$repo/src; work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
node "$here/../patches/apply.js" "$src" "$work/src"; src=$work/src   # 在副本上打补丁，上游仓库不动

echo "== 编译"
pids=()
for f in "$src"/server/{main,assets}.cpp "$here/console_linux.cpp" "$src"/{world,net}.cpp "$src"/client/{mesh,plants,grove,foliage,textures}.cpp; do
  "${CXX:-clang++}" -std=c++17 -O2 -w -ffp-contract=off -include "$here/compat/detmath.hpp" -I"$here/compat" -I"$src" -c "$f" -o "$work/$(basename "$f" .cpp).o" & pids+=($!)
done
for p in "${pids[@]}"; do wait "$p"; done
"${CXX:-clang++}" "$work"/*.o -o "$work/SkyboxServer" -pthread -ldl
mv "$work/SkyboxServer" "$out/SkyboxServer"

echo "== 打包素材"
mkdir -p "$out/assets" "$out/engine/runtime" "$work/packs/assets"
for dir in "$repo"/server/assets/*/; do
  [ -f "$dir/asset.json" ] || continue
  # 文件名规则与上游 build.ps1 一致，否则升级时会出现重复素材包
  name=$(python3 -c '
import json, pathlib, re, sys
d = pathlib.Path(sys.argv[1]); m = json.loads((d / "asset.json").read_text("utf-8-sig"))
print(m["name"].replace(" ", "-") if m["kind"] == "critter" else "CRT-TV" if d.name == "tv"
      else re.sub(r"[^\W_]+", lambda w: w[0][0].upper() + w[0][1:].lower(), d.name))' "$dir")
  python3 -B "$repo/tools/pack.py" "$dir" "$work/packs/assets/$name.skypack" >/dev/null
done
# 与上游 build.ps1 相同的附加素材包
(cd "$repo" && python3 -B tools/venice.py "$work/packs/assets" && python3 -B tools/manhattan.py "$work/packs" --packs-only \
  && python3 -B tools/starters.py "$work/packs" --packs-only && python3 -B tools/brutalist.py "$work/packs" \
  && python3 -B tools/entertainment.py "$work/packs") >/dev/null
cp "$work"/packs/assets/*.skypack "$out/assets/"
cp "$repo"/server/runtime/*.py "$out/engine/runtime/"

# 不覆盖已有的配置和存档
[ -f "$out/admins.yaml" ] || cp "$repo/server/admins.yaml" "$out/"
[ -f "$out/world.yaml" ] || sed 's/^bind: .*/bind: 127.0.0.1/' "$repo/server/world.yaml" > "$out/world.yaml"
for w in Venice:venice Manhattan:manhattan; do
  d=$out/worlds/${w%%:*}; [ -e "$d" ] || { mkdir -p "$d"; cp -r "$repo/examples/${w##*:}/data" "$d/data"; }
done
echo "完成: $out/SkyboxServer（只监听 127.0.0.1:25565，由 Node 后端对外）"
