// 地址片段的读写（07 第 2.3 节）：选中和视图写进地址，刷新后还在：`#/<视图>?agent=…&task=…`。
// 桌面窗口的登录码也在片段里（`#login=lgc_…`，08 第 9.4 节），换会话后马上抹掉。
// 片段里不认识的参数（如 15.3 的 probe=1）原样保留，顺序不变；不认识的视图、格式不对的标识当作没写。
// 纯函数：不碰 `location`，调用方把 `location.hash` 传进来、把结果写回去。
import { id, type AgentId, type TaskId } from '@product/protocol';
import type { ViewKind } from './local.js';

export interface FragmentState {
  view?: ViewKind;
  selection: { agentId?: AgentId; taskId?: TaskId };
  /** 不认识的参数，按出现的顺序。 */
  extra: [string, string][];
}

export interface ParsedFragment extends FragmentState { login?: string }

const VIEWS: readonly ViewKind[] = ['chat', 'scene', 'tasks', 'settings'];
const agentSchema = id('agt');
const taskSchema = id('tsk');

function split(hash: string): { path: string | undefined; params: URLSearchParams } {
  const body = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!body.startsWith('/')) return { path: undefined, params: new URLSearchParams(body) };
  const mark = body.indexOf('?');
  return mark < 0
    ? { path: body.slice(1), params: new URLSearchParams() }
    : { path: body.slice(1, mark), params: new URLSearchParams(body.slice(mark + 1)) };
}

export function parseFragment(hash: string): ParsedFragment {
  const { path, params } = split(hash);
  const parsed: ParsedFragment = { selection: {}, extra: [] };
  const view = VIEWS.find((known) => known === path);
  if (view !== undefined) parsed.view = view;
  for (const [key, value] of params) {
    if (key === 'agent') {
      const checked = agentSchema.check(value);
      if (checked.ok) parsed.selection.agentId = checked.value;
    } else if (key === 'task') {
      const checked = taskSchema.check(value);
      if (checked.ok) parsed.selection.taskId = checked.value;
    } else if (key === 'login') {
      parsed.login = value;
    } else {
      parsed.extra.push([key, value]);
    }
  }
  return parsed;
}

/** 写出片段；login 永远不写出。 */
export function formatFragment(state: FragmentState & { view: ViewKind }): string {
  const params = new URLSearchParams();
  if (state.selection.agentId !== undefined) params.set('agent', state.selection.agentId);
  if (state.selection.taskId !== undefined) params.set('task', state.selection.taskId);
  for (const [key, value] of state.extra) params.append(key, value);
  const query = params.toString();
  return query === '' ? `#/${state.view}` : `#/${state.view}?${query}`;
}

/** 抹掉 login 参数；没有 login 就原样返回；抹完什么都没剩（不带路径时）返回空串。 */
export function withoutLogin(hash: string): string {
  const { path, params } = split(hash);
  if (!params.has('login')) return hash;
  params.delete('login');
  const query = params.toString();
  if (path === undefined) return query === '' ? '' : `#${query}`;
  return query === '' ? `#/${path}` : `#/${path}?${query}`;
}
