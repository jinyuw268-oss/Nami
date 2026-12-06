// Read directly the world status query (08 sect. 6.2 table): workspace.listUsed Read it.WorldState.usedWorkspaces (01 Section 7.2), new front, untouched file system.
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
