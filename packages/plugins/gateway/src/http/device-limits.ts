// 08 第 6.5 节的“取值限制”：设备也能调的路由里，个别取值只给桌面。哪些路由设备能调只看 routePermissions，这里只管取值。
// 由本机接口按发起者是不是设备令牌判，不靠手机界面；解码之后、交给宿主之前查。H2 打开时那几类批准要看策略状态，归 05 在宿主那边判。
import { array, usedWorkspace, type JsonValue } from '@product/protocol';
import type { GatewayHost, UserActor } from '../host.js';
import { rejectionResponse } from './rejection.js';
import { failure, type ApiResponse } from './respond.js';

type Check = (params: Readonly<Record<string, JsonValue>>) => ApiResponse | undefined;

const valueOnly = (field: string): ApiResponse => failure('insufficient_scope', '这个取值只能在电脑上选', { details: { reason: 'value', field } });

function field(params: Readonly<Record<string, JsonValue>>, name: string): JsonValue | undefined {
  return params[name];
}

function objectField(value: JsonValue | undefined, name: string): JsonValue | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value[name] : undefined;
}

const LIMITS: Readonly<Record<string, Check>> = Object.freeze({
  'policy.setMode': (params) => (field(params, 'mode') === 'full_access' ? valueOnly('mode') : undefined),
  'budget.set': (params) => (field(params, 'budget') === 'unlimited' ? valueOnly('budget') : undefined),
  'task.create': (params) => (field(params, 'budget') === 'unlimited' ? valueOnly('budget') : undefined),
  'approval.resolve': (params) => {
    const answer = field(params, 'answer');
    if (objectField(answer, 'kind') !== 'budget' || objectField(answer, 'unlimited') !== true) return undefined;
    return failure('answer_not_allowed_for_device', '预算选“不设上限”只能在电脑上', { details: { reason: 'answer_kind' } });
  },
});

export function deviceValueLimit(routeName: string, params: Readonly<Record<string, JsonValue>>): ApiResponse | undefined {
  return Object.entries(LIMITS).find(([name]) => name === routeName)?.[1](params);
}

const usedWorkspaces = array(usedWorkspace);

/**
 * 设备发 task.create 时 workspace 要与 workspace.listUsed 里某一项的 path 原样相同（08 第 6.4 节）。清单向宿主要，
 * 与界面拿到的是同一份；宿主拒绝就照它的拒绝回，不交给 04b。
*/
export async function deviceWorkspaceLimit(
  host: GatewayHost, actor: UserActor, routeName: string, params: Readonly<Record<string, JsonValue>>, errorId: () => string,
): Promise<ApiResponse | undefined> {
  if (routeName !== 'task.create') return undefined;
  const listed = await host.query('workspace.listUsed', {}, actor);
  if (!listed.ok) return rejectionResponse(listed.rejection, errorId);
  const used = usedWorkspaces.check(listed.value);
  if (!used.ok) throw new Error('宿主的 workspace.listUsed 回的不是 UsedWorkspace[]');
  return used.value.some((entry) => entry.path === field(params, 'workspace')) ? undefined : valueOnly('workspace');
}
