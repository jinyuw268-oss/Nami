// Maximum permission, execution boundaries, writing of the website in the program (Section 5.2,7.2,9.2) are pure functions; engines are adjusted here from extrapolation status.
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

/** Intersection (7.2): maxMode Stricter, layered, software, external tool servers to cross-set (any♪ It's a whole set ♪*/
export function effectiveCeiling(own: PermissionCeiling, lead?: PermissionCeiling): PermissionCeiling {
  if (lead === undefined) return own;
  return {
    maxMode: MODE_RANK[own.maxMode] <= MODE_RANK[lead.maxMode] ? own.maxMode : lead.maxMode,
    layers: own.layers.filter((l) => lead.layers.includes(l)),
    apps: both(own.apps, lead.apps, (x, y) => x.id === y.id),
    mcpServers: both(own.mcpServers, lead.mcpServers, (x, y) => x === y),
  };
}

/** New project Agent (7.1): Effective ceiling for responsible persons, tiers of re-engineering and programme layers Take the intersection.*/
export const ceilingForLayers = (lead: PermissionCeiling, layers: readonly Layer[]): PermissionCeiling =>
  ({ ...lead, layers: lead.layers.filter((l) => layers.includes(l)) });

/** Fields under pressure (7.2)policy.ceiling_applied.clipped). */
export function clippedFields(requested: PermissionCeiling, effective: PermissionCeiling): (keyof PermissionCeiling)[] {
  const out: (keyof PermissionCeiling)[] = [];
  if (requested.maxMode !== effective.maxMode) out.push('maxMode');
  if (requested.layers.length !== effective.layers.length) out.push('layers');
  if (requested.apps !== effective.apps && (requested.apps === 'any' || effective.apps === 'any' || requested.apps.length !== effective.apps.length)) out.push('apps');
  if (requested.mcpServers !== effective.mcpServers
    && (requested.mcpServers === 'any' || effective.mcpServers === 'any' || requested.mcpServers.length !== effective.mcpServers.length)) out.push('mcpServers');
  return out;
}

/** The document tool "only this time" is approved: write writing to write, read to read. The "only this time" command is not here.*/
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

/** Implementation of the border (9.2); outsideOnce- Orders to rerun the whole sandbox.once Only sandbox Yes enforce It's attached.*/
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

/** The website of the programme (Article 5.2, end): example.com Just this one, *.example.com ensacore domain names;other writing entries problems. */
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
