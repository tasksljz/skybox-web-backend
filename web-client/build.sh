#!/usr/bin/env bash
# 把上游 Skybox 客户端编译成浏览器版，输出到 public/play/build/。
# 用法: ./build.sh <Skybox 仓库路径>
# 依赖（Ubuntu 24.04）: apt install clang lld wasi-libc libc++-dev-wasm32 libclang-rt-dev-wasm32 ；以及 Node.js 26
set -euo pipefail
repo=$(realpath "${1:?请提供 Skybox 仓库路径}"); here=$(cd "$(dirname "$0")" && pwd); src=$repo/src
out=$here/../public/play/build; work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
rm -rf "$out"; mkdir -p "$out" "$work/o"
cxx=${CXX:-clang++}

node "$here/../patches/apply.js" "$src" "$work/src"; src=$work/src   # 在副本上打补丁，上游仓库不动
node "$here/prepare.js" "$src" "$work"   # 裁掉上游的截图测试代码，生成 game.inc 与 sound.cpp

flags=(--target=wasm32-wasi -std=c++17 -O2 -msimd128 -mbulk-memory -w -fno-exceptions -fno-access-control -ffp-contract=off
  -I"$here/compat" -I"$work" -I"$here" -I"$src/client" -I"$src" -I"$repo/third_party" -include "$here/compat/web.hpp")
job() { "$cxx" "${flags[@]}" "${@:3}" -c "$1" -o "$work/o/$2.o"; }
echo "== 编译"
pids=()
run() { job "$@" & pids+=($!); while [ "$(jobs -rp | wc -l)" -ge "$(nproc)" ]; do wait -n || true; done; }
run "$here/glue.cpp" c-glue
for f in client/{renderer,ui,furniture,forms,visuals,gl} net; do run "$src/$f.cpp" "c-$(basename $f)"; done
run "$work/sound.cpp" c-sound
run "$here/runtime.cpp" s-runtime
for f in client/{plants,grove,foliage,textures} world; do run "$src/$f.cpp" "s-$(basename $f)"; done
run "$src/client/mesh.cpp" c-mesh -DbuildLandscape=buildLandscapeHere   # 主实例的同名函数改为向 Worker 发请求
run "$src/client/mesh.cpp" w-mesh -DSKYBOX_WORKER
run "$here/worker.cpp" w-worker -DSKYBOX_WORKER
for p in "${pids[@]}"; do wait "$p"; done
link=(--target=wasm32-wasi -mexec-model=reactor -O2 -Wl,--strip-all -Wl,--max-memory=2147483648 -Wl,-z,stack-size=4194304 -Wl,--stack-first)
"$cxx" "${link[@]}" "$work"/o/{c,s}-*.o -o "$out/client.wasm"
"$cxx" "${link[@]}" "$work"/o/{w,s}-*.o -o "$out/terrain.wasm"
echo "== 打包资源"
node "$here/assets.js" "$repo" "$out" "$src/client"
