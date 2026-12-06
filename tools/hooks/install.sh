#!/bin/sh
# Install team-agent Submit hook: tools/hooks/- Yes.pre-commit, commit-msg Copy git The hook directory with execution permission.
# The hook directory by git rev-parse --git-path hooks Give;no need git config (User's rules are prohibited, § 10.3).
# Changed.tools/hooks/The hooks are to be reruned. It's the new version.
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
