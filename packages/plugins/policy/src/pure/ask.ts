// 先问时给你的选项（05 第 6.2、6.3、7.3、8.1 节）：每个要问的动作的默认对象和可放宽的对象，可选的范围，可选的回答。
// 默认范围永远是第一个（“只这一次”）；secrets、system_config 不给“以后都”；权限申请只给“本次任务内”；every_action 的软件只给“只这一次”。
import type { AskOptions, GrantMatcher, GrantScope } from '@product/protocol';
import { NO_ALWAYS } from './data.js';
import type { Found } from './classify/found.js';
import { isUngrantable, type Place } from './classify/place.js';
import { widerSite } from './site.js';

type PathCategory = Extract<GrantMatcher, { kind: 'path' }>['category'];
const PATH_CATEGORIES: ReadonlySet<string> = new Set(['fs_outside', 'fs_delete', 'secrets', 'system_config', 'auto_exec_config', 'sandbox_escape']);
const isPathCategory = (c: string): c is PathCategory => PATH_CATEGORIES.has(c);
const OP = { read: 'read', write: 'write', move: 'write', delete: 'delete' } as const;

function parent(path: string): string {
  const cut = path.lastIndexOf('/');
  return cut <= 0 ? '/' : path.slice(0, cut);
}

// 权限申请批准后建的授权对象（7.3）：申请的那一项
function permissionObject(found: Found): GrantMatcher | undefined {
  const { target } = found.action;
  switch (target.kind) {
    case 'site': return { kind: 'site', rule: { host: target.host, subdomains: false, ...(target.port === 80 || target.port === 443 ? {} : { ports: [target.port] }) } };
    case 'path': return { kind: 'path', category: target.op === 'read' ? 'sandbox_escape' : target.op === 'delete' ? 'fs_delete' : 'fs_outside', root: target.path, subtree: false, ops: [OP[target.op]] };
    case 'command': return { kind: 'command', category: found.grantAs ?? 'cmd', key: target.key };
    case 'mcp': return { kind: 'mcp', category: 'mcp_write', serverId: target.serverId, ...(target.tool === undefined ? {} : { tool: target.tool }) };
    default: return undefined;
  }
}

/** 一个要问的动作：默认对象、可放宽的对象（6.2 的表）。 */
export function objectsFor(found: Found, at: Place): { default: GrantMatcher; wider?: GrantMatcher } | undefined {
  const { category, target } = found.action;
  if (category === 'self_permission') {
    const object = permissionObject(found);
    return object === undefined ? undefined : { default: object };
  }
  switch (target.kind) {
    case 'path': {
      if (!isPathCategory(category)) return undefined;
      const ops = [OP[target.op]];
      const dir = parent(target.path);
      const exact: GrantMatcher = { kind: 'path', category, root: target.path, subtree: false, ops };
      return isUngrantable(dir, at) ? { default: exact } : { default: exact, wider: { kind: 'path', category, root: dir, subtree: true, ops } };
    }
    case 'command': return { default: { kind: 'command', category, key: target.key } };
    case 'site': {
      const rule = { host: target.host, subdomains: false, ...(target.port === 80 || target.port === 443 ? {} : { ports: [target.port] }) };
      const wider = widerSite(target.host);
      const widened = wider === undefined || (wider.host === target.host && rule.ports === undefined) ? undefined : { ...wider, ...(rule.ports === undefined ? {} : { ports: rule.ports }) };
      return widened === undefined ? { default: { kind: 'site', rule } } : { default: { kind: 'site', rule }, wider: { kind: 'site', rule: widened } };
    }
    case 'app': return { default: { kind: 'app', app: target.app, matchSigner: target.app.signer !== undefined } };
    case 'mcp':
      if (category === 'mcp_connect') return { default: { kind: 'mcp', category, serverId: target.serverId, ...(found.configHash === undefined ? {} : { configHash: found.configHash }) } };
      if (category !== 'mcp_write') return undefined;
      return { default: { kind: 'mcp', category, serverId: target.serverId, ...(target.tool === undefined ? {} : { tool: target.tool }) }, wider: { kind: 'mcp', category, serverId: target.serverId } };
    case 'outward':
      if (category !== 'send' && category !== 'publish' && category !== 'submit') return undefined;
      return { default: { kind: 'outward', category, channel: target.channel, to: target.to } };
    case 'none':
      return found.plugin === undefined ? undefined : { default: { kind: 'plugin_tool', providerId: found.plugin.providerId, tool: found.plugin.tool } };
  }
}

/** 一个要问的动作可选的范围。 */
export function scopesFor(found: Found): GrantScope[] {
  if (found.action.category === 'self_permission') return ['task'];
  const base: GrantScope[] = NO_ALWAYS.has(found.action.category) ? ['once', 'task'] : ['once', 'task', 'always'];
  return found.scopes === undefined ? base : base.filter((s) => found.scopes?.includes(s));
}

/** 几个要问的动作合成一条请求的选项（4.2 第 3 步）：范围取交集，对象逐个列出。 */
export function askFor(asked: readonly Found[], handover: boolean, at: Place): AskOptions {
  if (handover) return { answers: ['handover_done', 'handover_declined'], scopes: [], objects: [] };
  const scopeSets = asked.map(scopesFor);
  const scopes = (['once', 'task', 'always'] as const).filter((s) => scopeSets.every((set) => set.includes(s)));
  const objects = asked.map((f) => objectsFor(f, at)).filter((o) => o !== undefined);
  return { answers: ['approve', 'deny'], scopes, objects };
}
