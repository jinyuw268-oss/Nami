// 授权匹配（05 第 6.2、6.3 节）：类别相同、对象匹配、授权有效（task 的根任务一致）、适用对象包含这个 Agent。
// “动作在有效上限之内”在判定的上限一步先查过，这里不再比（4.2 第 2 步）。PolicyView.grants 只放有效的授权（第 13 节）。
import type { AgentId, AppIdentity, Grant, GrantMatcher, TaskId } from '@product/protocol';
import type { Found } from './classify/found.js';
import { isWithin } from './paths.js';
import { matchSite } from './site.js';

export interface Who { readonly agentId: AgentId; readonly rootTaskId: TaskId }

export function applies(grant: Grant, who: Who): boolean {
  if (grant.scope !== 'always' && grant.rootTaskId !== who.rootTaskId) return false;
  return grant.appliesTo === 'team' || grant.appliesTo.agentId === who.agentId;
}

const sameKey = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);
const OPS = { read: 'read', write: 'write', move: 'write', delete: 'delete' } as const;

export function matches(matcher: GrantMatcher, found: Found): boolean {
  const { category, target } = found.action;
  switch (matcher.kind) {
    case 'path':
      return target.kind === 'path' && matcher.category === category && matcher.ops.includes(OPS[target.op])
        && (matcher.subtree ? isWithin(target.path, matcher.root) : target.path === matcher.root);
    case 'command':
      return target.kind === 'command' && matcher.category === category && sameKey(matcher.key, target.key);
    case 'site':
      return target.kind === 'site' && category === 'site' && matchSite(matcher.rule, target.host, target.port);
    case 'any_site':
      return target.kind === 'site' && category === 'site' && found.site?.channel === 'browser';
    case 'app':
      return target.kind === 'app' && category === 'desktop_app' && sameApp(matcher.app, target.app, matcher.matchSigner);
    case 'mcp':
      return target.kind === 'mcp' && matcher.category === category && matcher.serverId === target.serverId
        && (matcher.configHash === undefined || matcher.configHash === found.configHash) && (matcher.tool === undefined || matcher.tool === target.tool);
    case 'plugin_tool':
      return category === 'plugin_tool' && found.plugin?.providerId === matcher.providerId && found.plugin.tool === matcher.tool;
    case 'outward':
      return target.kind === 'outward' && matcher.category === category && matcher.channel === target.channel && matcher.to === target.to;
  }
}

export function sameApp(granted: AppIdentity, app: AppIdentity, signer: boolean): boolean {
  return granted.id === app.id && (!signer || granted.signer === undefined || granted.signer === app.signer);
}

/** 第一条匹配的有效授权，按 PolicyView.grants 的先后。 */
export function findGrant<G extends Grant>(grants: readonly G[], found: Found, who: Who): G | undefined {
  return grants.find((g) => applies(g, who) && matches(g.matcher, found));
}

/** 授权过的软件（10.2）：有没有、存的严格程度。 */
export function appGrant<G extends Grant>(grants: readonly G[], app: AppIdentity, who: Who): G | undefined {
  return grants.find((g) => g.matcher.kind === 'app' && applies(g, who) && sameApp(g.matcher.app, app, g.matcher.matchSigner));
}
