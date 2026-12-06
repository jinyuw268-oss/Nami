// 08 Section 6.5 "Restriction of value": the device can also be moved by the path, the individual value given to the desktop. Which routers can be turned to the desktop only routePermissions Here's the value.
// The interface is determined by whether the sponsor is an appliance, not by the phone interface; decoded, and sent to the host for investigation.H2 The approvals are based on the policy status, and the vote is at the host's side.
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
 * Device Release task.create Time workspace To be with workspace.listUsed In a certain part of the path Same as before (Section 6.4 of 08). The list is mainly for accommodation,
 * The same one was received with the interface; the host refused to return it, not hand it over.04b.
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
