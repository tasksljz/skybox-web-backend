#!/usr/bin/env bash
# 用上游自带的集成测试验证 Linux 版服务端。请用普通用户运行（terrain 测试依赖只读权限，对 root 无效）。
# 用法: ./test-upstream.sh <Skybox 仓库路径> <build.sh 的输出目录>
# 未包含: assets（写死的素材数量已过时）、regional_link（要读日志文件，Linux 版日志只输出到控制台）、
#         foliage（数量断言在本构建上不成立）、需要显卡或 Windows API 的测试。
set -uo pipefail
repo=$(realpath "$1"); built=$(realpath "$2"); work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
cp -r "$repo/tests" "$work/tests"; ln -s "$repo/examples" "$work/examples"
sed -i 's/SkyboxServer\.exe/SkyboxServer/g; s/creationflags=subprocess.CREATE_NO_WINDOW/start_new_session=True/g' "$work"/tests/*.py
failed=()
for name in integration terrain critters world_admin teleports canoe driving shore coasting seats regions water venice manhattan; do
  rm -rf "$work/game"; cp -r "$built" "$work/game"; cp "$repo"/server/{world,admins}.yaml "$work/game/"
  if (cd "$work" && timeout 180 python3 -B "tests/$name.py" game) > "$work/$name.log" 2>&1; then
    echo "通过 $name"
  else
    echo "失败 $name"; tail -n 25 "$work/$name.log"; failed+=("$name")
  fi
done
[ ${#failed[@]} -eq 0 ] || { echo "失败: ${failed[*]}"; exit 1; }
