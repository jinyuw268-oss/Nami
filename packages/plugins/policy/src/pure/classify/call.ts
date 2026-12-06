// Determines the four mains entered.Found (05 Section 4.2 step 1: Tool call is 3.4 to 3.7, section 10, pre-issuance review is 4.4, intercept is 9.1 and first connection is 3.7.
// A basic category that doesn't fit in the time tools.
import type { ActionCategory, ClassifiedAction, DeclaredEffect, Recognition, ToolCallFacts } from '@product/protocol';
import type { DispatchSignals, Interception } from '@product/contracts';
import { PROGRAM_EXTENSIONS } from '../data.js';
import { isAutoExecPath, isWithin } from '../paths.js';
import { normalizeHost, splitHostPort } from '../site.js';
import { classifyCommand } from './command.js';
import type { Found } from './found.js';
import { blocksProductPath, deleteCategory, isCatastrophic, isProduct, writeCategory, writeOverlays } from './place.js';
import { browserInput, desktop, openUrl, parseUrl, type Surface } from './surface.js';

export interface CallContext extends Surface {
  readonly outsideSandbox: boolean;
  readonly readOnlyPluginTools: readonly { readonly providerId: string; readonly tool: string }[];
}
interface Call { tool: string; baseCategory: ActionCategory; facts: ToolCallFacts; declaredEffect?: DeclaredEffect; providerTrust?: string }

const act = (category: ActionCategory, target: ClassifiedAction['target'], recognizedBy: Recognition, evidence: string): ClassifiedAction =>
  ({ category, target, recognizedBy, evidence: [evidence] });
const base = (call: Call): Found => ({ action: act(call.baseCategory, { kind: 'none' }, 'fact', `工具 ${call.tool} 的基本类别`), ...(call.facts.layer === undefined ? {} : { layer: call.facts.layer }) });

// File tool (3.4): Each path is classified according to access mode, with the writing of the documented file and the configuration position superseded
function files(facts: ToolCallFacts, at: CallContext): Found[] {
  const out: Found[] = [];
  const layer = facts.layer ?? 'fs';
  const push = (category: ActionCategory, path: string, op: 'read' | 'write' | 'delete' | 'move', evidence: string): void => {
    out.push({ action: act(category, { kind: 'path', path, op }, 'fact', evidence), layer });
  };
  const paths = facts.paths ?? [];
  const moving = paths.filter((p) => p.access === 'move_from' || p.access === 'move_to');
  for (const { path, access } of paths) {
    if (access === 'read' || access === 'execute') push(blocksProductPath(path, at) ? 'product_protected' : 'fs_read', path, 'read', `读 ${path}`);
    else if (access === 'delete') {
      const category = deleteCategory(path, at);
      push(category, path, 'delete', category === 'fs_outside' ? `${path} 在工作文件夹外` : `删除 ${path}`);
    } else if (access === 'write') {
      const category = writeCategory(path, at);
      push(category, path, 'write', category === 'fs_outside' ? `${path} 在工作文件夹外` : `写入 ${path}`);
      for (const overlay of writeOverlays(path, at)) push(overlay, path, 'write', `写入 ${path}`);
    }
  }
  if (moving.length > 0) {
    const cats = moving.map((p) => writeCategory(p.path, at));
    const target = moving.find((p) => p.access === 'move_to') ?? moving[0];
    const category: ActionCategory = cats.includes('product_protected') ? 'product_protected'
      : cats.includes('fs_outside') ? 'fs_outside' : moving.some((p) => p.access === 'move_to' && isAutoExecPath(p.path, at.workspace)) ? 'auto_exec_config' : 'fs_write';
    const outside = moving.find((p) => writeCategory(p.path, at) === category) ?? target;
    if (outside !== undefined) push(category, outside.path, 'move', `移动 ${moving.map((p) => p.path).join(' → ')}`);
  }
  return out;
}

// request_permission (7.3): The application is based on ToolCallFacts.permission; desktop software returned desktop_app Any slots first.
function permission(facts: ToolCallFacts, at: CallContext): Found[] {
  const change = facts.permission;
  if (change === undefined) return [];
  const asSelf = (target: ClassifiedAction['target'], extra: Partial<Found> = {}): Found[] => [{ action: act('self_permission', target, 'fact', facts.summary), ...extra }];
  switch (change.kind) {
    case 'site': return asSelf({ kind: 'site', host: normalizeHost(change.host), port: change.port ?? 443, scheme: change.port === 80 ? 'http' : 'https' });
    case 'path':
      if (isProduct(change.path, at) || isCatastrophic(change.path, at)) return [{ action: act('product_protected', { kind: 'path', path: change.path, op: change.access }, 'fact', `${change.path} 不能申请`) }];
      return asSelf({ kind: 'path', path: change.path, op: change.access });
    case 'command': {
      const classified = classifyCommand(change.command, { ...at, cwd: at.workspace });
      return asSelf({ kind: 'command', key: classified.key, text: change.command }, { grantAs: classified.actions[0]?.category ?? 'cmd' });
    }
    case 'mcp_tool': return asSelf({ kind: 'mcp', serverId: change.serverId, tool: change.tool }, { mcpServer: change.serverId });
    case 'desktop_app': {
      const app = { id: change.app, name: change.app };
      return [{ action: act('desktop_app', { kind: 'app', app }, 'fact', facts.summary), app, layer: 'desktop' }];
    }
  }
}

/** A tool call (before start or at pre-referral).*/
export function classifyCall(call: Call, at: CallContext, signals?: DispatchSignals): Found[] {
  const { facts } = call;
  if (call.providerTrust !== undefined && call.providerTrust !== 'builtin') {
    const plugin = facts.plugin ?? { providerId: '-', tool: call.tool };
    const readOnly = at.readOnlyPluginTools.some((t) => t.providerId === plugin.providerId && t.tool === plugin.tool);
    return [{ action: act(readOnly ? 'mcp_read' : 'plugin_tool', { kind: 'none' }, 'fact', readOnly ? '你确认过这个插件工具只读' : `第三方插件 ${plugin.providerId} 的工具 ${plugin.tool}`), plugin }];
  }
  if (facts.mcp !== undefined) {
    const { serverId, tool, readOnly } = facts.mcp;
    return [{ action: act(readOnly ? 'mcp_read' : 'mcp_write', { kind: 'mcp', serverId, tool }, 'fact', readOnly ? `${tool} 在你确认的只读清单里` : `${tool} 不在只读清单里`), mcpServer: serverId }];
  }
  if (call.baseCategory === 'self_permission') {
    const asked = permission(facts, at);
    return asked.length > 0 ? asked : [base(call)];
  }
  if (signals?.layer === 'host_write') return files({ ...facts, paths: [{ path: signals.path.real, access: 'write' }] }, at);
  let found: Found[] = [];
  if (facts.program !== undefined) {
    const cwd = facts.program.cwd ?? at.workspace;
    found = classifyCommand(facts.program.command, { ...at, cwd }).actions.map((action) => ({ action, layer: facts.layer ?? 'fs' }));
  } else if (facts.layer === 'desktop') {
    found = desktop(facts, call.declaredEffect, signals?.layer === 'desktop' ? signals.probe : undefined, at);
  } else if (facts.layer === 'browser' && call.baseCategory === 'site') {
    found = (facts.urls ?? []).map((url) => openUrl(url, 'browser', at));
  } else if (facts.layer === 'browser' && call.baseCategory === 'browse' && !facts.readOnly) {
    found = browserInput(facts, call.declaredEffect, signals?.layer === 'browser' ? signals.page : undefined);
  } else if (facts.paths !== undefined) {
    found = files(facts, at);
  }
  return found.length > 0 ? found : [base(call)];
}

/** 06 Reported interception (9.1); call It's the tool that was stopped calling, asking for the command key.*/
/**
 * The readout stopped the sandbox and got "where it can't be read."exec.denyRead Which article: the execution match is filled in sandbox.denied It's...denyReadEntry,
 * As the user wrote. Read only the tape; the value of the fact column is this one, without a separate statement.
*/
export function denyReadEntryOf(record: Interception): string | undefined {
  if (record.kind !== 'sandbox' || record.denial.op !== 'read') return undefined;
  const entry = record.denial.denyReadEntry;
  return entry === undefined || entry === '' ? undefined : entry;
}

export function classifyInterception(record: Interception, call: { tool: string; facts: ToolCallFacts } | undefined, at: CallContext): Found[] {
  const command = call?.facts.program?.command;
  const key = command === undefined ? [call?.tool ?? '-'] : classifyCommand(command, { ...at, cwd: call?.facts.program?.cwd ?? at.workspace }).key;
  const byKey = (category: ActionCategory, evidence: string): Found[] =>
    [{ action: act(category, { kind: 'command', key, text: command ?? key.join(' ') }, 'boundary', evidence), layer: 'fs' }];
  if (record.kind === 'sandbox') {
    const { op, target, resolved, held } = record.denial;
    const path = target.startsWith('/') ? target : undefined;
    const onPath = (category: ActionCategory, mode: 'read' | 'write', evidence: string): Found[] =>
      [{ action: act(category, { kind: 'path', path: path ?? target, op: mode }, 'boundary', evidence), layer: 'fs' }];
    if (op === 'write') {
      if (path === undefined) return byKey('sandbox_escape', '被系统拦下，未能确定位置');
      const category = writeCategory(path, at);
      if (category === 'fs_write') return onPath('sandbox_escape', 'write', `沙箱拦下了写 ${path}`);
      return onPath(category, 'write', category === 'fs_outside' ? `${path} 在工作文件夹外` : `沙箱拦下了写 ${path}`);
    }
    if (op === 'read') {
      if (path !== undefined && isWithin(path, at.machine.dataDir) && at.fullAccess !== true) return onPath('product_protected', 'read', `${path} 在数据目录里`);
      return path === undefined ? byKey('sandbox_escape', '沙箱拦下了一次读') : onPath('sandbox_escape', 'read', `沙箱拦下了读 ${path}`);
    }
    if (op === 'net' && held) {
      const hp = splitHostPort(target) ?? { host: normalizeHost(target), port: 443 };
      const site = { channel: 'proxy' as const, ...(resolved === undefined ? {} : { resolved }) };
      if (at.productEndpoints.some((e) => e.port === hp.port && (normalizeHost(e.host) === hp.host || (resolved !== undefined && normalizeHost(e.host) === normalizeHost(resolved))))) {
        return [{ action: act('product_protected', { kind: 'site', host: hp.host, port: hp.port, scheme: 'https' }, 'boundary', '本产品的端口'), layer: 'fs' }];
      }
      return [{ action: act('site', { kind: 'site', host: hp.host, port: hp.port, scheme: hp.port === 80 ? 'http' : 'https' }, 'boundary', `代理挂起了到 ${target} 的连接`), layer: 'fs', site }];
    }
    if (op === 'net') return byKey('net_direct', '不经代理的直连被拒');
    return byKey('sandbox_escape', '沙箱拦下了一次系统服务调用');
  }
  if (record.kind === 'navigation') {
    const { reason, url, download } = record.block;
    if (reason === 'not_listed' || reason === 'popup' || reason === 'scheme' || reason === 'product_address') return [openUrl(url, 'browser', at)];
    const host = normalizeHost(parseUrl(url)?.hostname || '-');
    if (reason === 'download') {
      const name = (download?.filename ?? url).toLowerCase();
      const program = PROGRAM_EXTENSIONS.some((ext) => name.endsWith(ext));
      return [{ action: act(program ? 'download_program' : 'download', { kind: 'site', host, port: 443, scheme: 'https' }, 'fact', `下载 ${download?.filename ?? url}`), layer: 'browser' }];
    }
    return [{ action: act('submit', { kind: 'outward', channel: 'browser', to: host }, 'signal', '未声明的 POST 提交'), layer: 'browser' }];
  }
  const { app, reason } = record.blocked;
  const surface = desktop({ tool: 'desktop', category: 'desktop_input', layer: 'desktop', readOnly: false, app, summary: '' }, undefined, undefined, at);
  const blocked = surface.filter((f) => f.action.category !== 'desktop_input');
  if ((reason === 'not_authorized' || reason === 'unknown_app') && blocked.length > 0) return blocked;
  return [{ action: act('desktop_app', { kind: 'app', app }, 'boundary', `辅助程序没有发出：${reason}`), layer: 'desktop', app, deny: true }];
}
