// Read and write address clip (07 Section 2.3): Select and view to address and update to: `#/ < View>? angent=... &task=... `..
// The login code for desktop windows is also in the clip (in the text box).`#login=lgc_…`I'll erase it as soon as I change the conversation.
// Parameters not known in the clip (e. g. 15.3)probe= 1) Keep as it is, in the same order; unknown view, not in the wrong format mark as not written.
// Pure function: Not touch `location`Call the guy.`location.hash`Send it in. Write the results back.
import { id, type AgentId, type TaskId } from '@product/protocol';
import type { ViewKind } from './local.js';

export interface FragmentState {
  view?: ViewKind;
  selection: { agentId?: AgentId; taskId?: TaskId };
  /** I don't know parameters, in the order in which they appear.*/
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

/** (b) Write a clip; login Never write.*/
export function formatFragment(state: FragmentState & { view: ViewKind }): string {
  const params = new URLSearchParams();
  if (state.selection.agentId !== undefined) params.set('agent', state.selection.agentId);
  if (state.selection.taskId !== undefined) params.set('task', state.selection.taskId);
  for (const [key, value] of state.extra) params.append(key, value);
  const query = params.toString();
  return query === '' ? `#/${state.view}` : `#/${state.view}?${query}`;
}

/** Erase it.login parameters;no login Return as it is; remove nothing (without path) and return empty strings.*/
export function withoutLogin(hash: string): string {
  const { path, params } = split(hash);
  if (!params.has('login')) return hash;
  params.delete('login');
  const query = params.toString();
  if (path === undefined) return query === '' ? '' : `#${query}`;
  return query === '' ? `#/${path}` : `#/${path}?${query}`;
}
