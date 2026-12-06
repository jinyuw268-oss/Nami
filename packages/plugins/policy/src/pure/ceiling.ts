// 权限上限、执行边界、方案里网站的写法（05 第 5.2、7.2、9.2 节），都是纯函数；引擎从推算取状态后调这里。
import type { ApprovalMode, Grant, GrantMatcher, Layer, PermissionCeiling, SiteRule } from '@product/protocol';
import type { ExecBoundary, PathRule } from '@product/contracts';
import { PUBLIC_SUFFIXES } from './data.js';
import { applies, type Who } from './grants.js';
import { isIp, normalizeHost } from './site.js';

const MODE_RANK: Readonly<Record<ApprovalMode, number>> = { read_only: 0, workspace_auto: 1, full_access: 2 };

function both<T>(a: 'any' | T[], b: 'any' | T[], same: (x: T, y: T) => boolean): 'any' | T[] {
  if (a === 'any') return b === 'any' ? 'any' : [...b];
  return b === 'any' ? [...a] : a.filter((x) => b.some((y) => same(x, y)));
}

/** 交集（7.2）：maxMode 取较严，层、软件、外部工具服务器取交集（any 视为全集）。 */
export function effectiveCeiling(own: PermissionCeiling, lead?: PermissionCeiling): PermissionCeiling {
  if (lead === undefined) return own;
  return {
    maxMode: MODE_RANK[own.maxMode] <= MODE_RANK[lead.maxMode] ? own.maxMode : lead.maxMode,
    layers: own.layers.filter((l) => lead.layers.includes(l)),
    apps: both(own.apps, lead.apps, (x, y) => x.id === y.id),
    mcpServers: both(own.mcpServers, lead.mcpServers, (x, y) => x === y),
  };
}

/** 方案新建的 Agent（7.1）：负责人的有效上限，层再与方案项的 layers 取交集。 */
export const ceilingForLayers = (lead: PermissionCeiling, layers: readonly Layer[]): PermissionCeiling =>
  ({ ...lead, layers: lead.layers.filter((l) => layers.includes(l)) });

/** 被压回的字段（7.2 policy.ceiling_applied.clipped）。 */
export function clippedFields(requested: PermissionCeiling, effective: PermissionCeiling): (keyof PermissionCeiling)[] {
  const out: (keyof PermissionCeiling)[] = [];
  if (requested.maxMode !== effective.maxMode) out.push('maxMode');
  if (requested.layers.length !== effective.layers.length) out.push('layers');
  if (requested.apps !== effective.apps && (requested.apps === 'any' || effective.apps === 'any' || requested.apps.length !== effective.apps.length)) out.push('apps');
  if (requested.mcpServers !== effective.mcpServers
    && (requested.mcpServers === 'any' || effective.mcpServers === 'any' || requested.mcpServers.length !== effective.mcpServers.length)) out.push('mcpServers');
  return out;
}

/** 文件工具“只这一次”批准的对象：写类进可写，读禁读位置进可读。命令的“只这一次”不进这里。 */
export function oncePaths(matchers: readonly GrantMatcher[]): { writable: PathRule[]; readable: PathRule[] } {
  const writable: PathRule[] = [];
  const readable: PathRule[] = [];
  const has = (list: readonly PathRule[], rule: PathRule): boolean => list.some((item) => item.path === rule.path && item.subtree === rule.subtree);
  for (const matcher of matchers) {
    if (matcher.kind !== 'path') continue;
    const rule = { path: matcher.root, subtree: matcher.subtree };
    if ((matcher.category === 'fs_outside' || matcher.category === 'auto_exec_config') && matcher.ops.includes('write') && !has(writable, rule)) writable.push(rule);
    if (matcher.category === 'sandbox_escape' && matcher.ops.includes('read') && !has(readable, rule)) readable.push(rule);
  }
  return { writable, readable };
}

/** 执行边界（9.2）；outsideOnce：命令重跑整条出沙箱。once 只在 sandbox 为 enforce 时附上。 */
export function boundary(
  mode: ApprovalMode, grants: readonly Grant[], who: Who, outsideOnce: boolean,
  once: { writable: readonly PathRule[]; readable: readonly PathRule[] } = { writable: [], readable: [] },
): ExecBoundary {
  const none = mode === 'full_access' || outsideOnce;
  const rules = (pick: (g: Grant) => boolean): PathRule[] => mode === 'read_only' ? [] : grants
    .filter((g) => g.scope !== 'once' && applies(g, who) && pick(g))
    .flatMap((g) => g.matcher.kind === 'path' ? [{ path: g.matcher.root, subtree: g.matcher.subtree }] : []);
  const out: ExecBoundary = {
    mode, sandbox: none ? 'none' : 'enforce',
    extraWritable: none ? [] : rules((g) => g.matcher.kind === 'path' && (g.matcher.category === 'fs_outside' || g.matcher.category === 'auto_exec_config') && g.matcher.ops.includes('write')),
    extraReadable: none ? [] : rules((g) => g.matcher.kind === 'path' && g.matcher.category === 'sandbox_escape' && g.matcher.ops.includes('read')),
  };
  if (!none && once.writable.length > 0) out.onceWritable = [...once.writable];
  if (!none && once.readable.length > 0) out.onceReadable = [...once.readable];
  return out;
}

const HOST = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}$/;

/** 方案里的网站写法（5.2 末条）：example.com 只这一个，*.example.com 含子域名；其他写法记进 problems。 */
export function validateSites(entries: readonly string[]): { rules: SiteRule[]; problems: string[] } {
  const rules: SiteRule[] = [];
  const problems: string[] = [];
  for (const entry of entries) {
    const wild = entry.startsWith('*.');
    const host = normalizeHost(wild ? entry.slice(2) : entry);
    if (!isIp(host) && !HOST.test(host)) problems.push(`${entry}：不是主机名，写成 example.com 或 *.example.com`);
    else if (wild && (isIp(host) || PUBLIC_SUFFIXES.has(host) || !host.includes('.'))) problems.push(`${entry}：公共后缀、共享托管域和 IP 不能含子域名`);
    else if (!rules.some((r) => r.host === host && r.subdomains === wild)) rules.push({ host, subdomains: wild });
  }
  return { rules, problems };
}
