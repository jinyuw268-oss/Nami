// 直接读世界状态的查询（08 第 6.2 节表）：workspace.listUsed 读 WorldState.usedWorkspaces（01 第 7.2 节），新的在前、不碰文件系统。
import { array, usedWorkspace } from '@product/protocol';
import { asJson, ok, type QueryRoutes } from './outcome.js';

const USED = array(usedWorkspace);

export function worldQueries(view: () => unknown): QueryRoutes {
  return {
    'workspace.listUsed': () => {
      const used = (view() as { readonly usedWorkspaces?: unknown }).usedWorkspaces;
      if (typeof used !== 'object' || used === null) throw new Error('执行记录的投影里没有 usedWorkspaces：本机服务要用世界状态的投影');
      const checked = USED.check(Object.values(used));
      if (!checked.ok) throw new Error(`世界状态里的 usedWorkspaces 不合格：${checked.issues.map((i) => i.path).join('、')}`);
      const newestFirst = checked.value.sort((a, b) => b.lastUsedAt - a.lastUsedAt || a.path.localeCompare(b.path));
      return Promise.resolve(ok(asJson(newestFirst)));
    },
  };
}
