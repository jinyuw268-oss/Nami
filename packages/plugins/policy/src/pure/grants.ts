// Authorization matching (Section 6.2, 6.3): Same category, matching object, valid authorization (Section 6.2, 6.3)task The root of the mission is the same.Agent.
// "The action is within the limit of validity" is checked first at the ceiling, and no longer compares here.PolicyView.grants Only valid authorization (Section 13).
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

/** Number 1 valid authorization, press PolicyView.grants The order of the day.*/
export function findGrant<G extends Grant>(grants: readonly G[], found: Found, who: Who): G | undefined {
  return grants.find((g) => applies(g, who) && matches(g.matcher, found));
}

/** Authorized software (10.2): yes, no, level of rigour.*/
export function appGrant<G extends Grant>(grants: readonly G[], app: AppIdentity, who: Who): G | undefined {
  return grants.find((g) => g.matcher.kind === 'app' && applies(g, who) && sameApp(g.matcher.app, app, g.matcher.matchSigner));
}
