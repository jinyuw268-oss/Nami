#!/bin/sh
# 安装 team-agent 提交钩子：把 tools/hooks/ 里的 pre-commit、commit-msg 复制进 git 的钩子目录并加执行权限。
# 钩子目录由 git rev-parse --git-path hooks 给出；不用 git config（用户的规则禁止，11 第 10.3 节）。
# 改了 tools/hooks/ 里的钩子之后要重新运行一次，装着的才是新版本。
set -e
LC_ALL=C
export LC_ALL

here=$(cd "$(dirname "${0}")" && pwd)
cd "$(git -C "${here}" rev-parse --show-toplevel)"
dest=$(git rev-parse --git-path hooks)
mkdir -p "${dest}"
for name in pre-commit commit-msg; do
  target="${dest}/${name}"
  if [ -f "${target}" ] && ! grep -q 'team-agent 提交钩子' "${target}"; then
    printf '%s\n' "install.sh：${target} 是别的钩子，没有覆盖。先弄清它是做什么的，再决定怎么处理。" >&2
    exit 1
  fi
  cp "${here}/${name}" "${target}"
  chmod +x "${target}"
  printf '%s\n' "已安装：${target}"
done
