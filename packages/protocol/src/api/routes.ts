// 本机接口的路由表（08 第 6 节）：一条路由一行，照 6.2 至 6.4 节的表抄，顺序照表。
// 路由表测试、routePermissions、路由匹配、client 拼请求都从它生成；请求体和响应体的格式在 shapes.ts。
// 这个文件不导入别的模块：check:routes 把它单独转译了再加载。

export type Permission = 'public' | 'device' | 'desktop';   // device = 设备令牌或桌面会话都行；desktop = 只有桌面会话
export type ListenerKind = 'loopback' | 'lan_plain';         // 预留 'lan_tls' | 'remote'（08 第 11 节）
export type RouteKind = 'static' | 'query' | 'command' | 'stream';
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export type OwnerChapter = '01' | '02' | '03' | '04' | '04b' | '05' | '06' | '08' | '09';

export interface RouteSpec {
  readonly name: string;
  readonly kind: RouteKind;
  readonly method: HttpMethod;
  readonly path: string;                          // 不含 /api/v1；kind 为 static 的两条不在 /api/v1 下（urlPathOf）
  readonly permission: Permission;
  readonly listeners?: readonly ListenerKind[];   // 缺省：两个监听器都可
  readonly owner: OwnerChapter;
  readonly holdMs?: number;                       // 请求最长挂起多久；缺省不挂起（08 第 7.1 节）
  readonly replayServer?: true;                   // 11 的回放服务器要实现的读取路由
}

export const API_VERSION = 1;
export const API_PREFIX = '/api/v1';

const PAIRING_HOLD_MS = 60_000;          // 3.3：等电脑确认
const PICK_FOLDER_HOLD_MS = 300_000;     // 6.4：等你选完；和 pipe 的 PICK_FOLDER_HOLD_MS 是同一个数（routes.test 核对）
const OWNER_CONFIRM_HOLD_MS = 300_000;   // 7.5：需要本人确认的三种

interface Extra { listeners?: readonly ListenerKind[]; holdMs?: number; replayServer?: true }

const LOOPBACK_ONLY: readonly ListenerKind[] = Object.freeze(['loopback']);
const REPLAY: Extra = { replayServer: true };
const CONFIRM: Extra = { holdMs: OWNER_CONFIRM_HOLD_MS };

function route(name: string, kind: RouteKind, method: HttpMethod, path: string, permission: Permission, owner: OwnerChapter, extra: Extra = {}): RouteSpec {
  return Object.freeze({ name, kind, method, path, permission, owner, ...extra });
}

function query(name: string, path: string, permission: Permission, owner: OwnerChapter, extra: Extra = {}): RouteSpec {
  return route(name, 'query', 'GET', path, permission, owner, extra);
}

function command(name: string, method: HttpMethod, path: string, permission: Permission, owner: OwnerChapter, extra: Extra = {}): RouteSpec {
  return route(name, 'command', method, path, permission, owner, extra);
}

export const ROUTES: readonly RouteSpec[] = Object.freeze([
  // 6.2 公开入口、会话、设备、局域网。static.get 的 HEAD 由 gateway 当 GET 处理；/api/ 下不回退到它。
  route('static.get', 'static', 'GET', '/{path…}', 'public', '08', REPLAY),
  route('plugin.panelFile', 'static', 'GET', '/plugin-ui/{pluginId}/{version}/{path…}', 'public', '02', { listeners: LOOPBACK_ONLY }),
  command('session.exchange', 'POST', '/session', 'public', '08', { listeners: LOOPBACK_ONLY }),
  command('session.end', 'DELETE', '/session', 'desktop', '08'),
  command('session.mintLoginCode', 'POST', '/session/login-codes', 'desktop', '08'),
  command('pairing.redeem', 'POST', '/pairing/redeem', 'public', '08', { holdMs: PAIRING_HOLD_MS }),
  command('pairing.open', 'POST', '/pairing', 'desktop', '08'),
  query('pairing.get', '/pairing', 'desktop', '08'),
  command('pairing.decide', 'POST', '/pairing/{pairingId}/decision', 'desktop', '08'),
  command('pairing.cancel', 'DELETE', '/pairing/{pairingId}', 'desktop', '08'),
  query('whoami', '/whoami', 'device', '08', REPLAY),
  query('devices.list', '/devices', 'desktop', '08'),
  command('devices.rename', 'PATCH', '/devices/{deviceId}', 'desktop', '08'),
  command('devices.revoke', 'DELETE', '/devices/{deviceId}', 'desktop', '08'),
  command('devices.unpairSelf', 'DELETE', '/devices/self', 'device', '08'),   // 只认设备令牌，由 gateway 判
  query('lan.get', '/lan', 'desktop', '08'),
  command('lan.set', 'PUT', '/lan', 'desktop', '08'),
  query('service.info', '/service/info', 'device', '08', REPLAY),
  command('service.stop', 'POST', '/service/stop', 'desktop', '08'),
  // 6.3 查询与推送。stream.live 是写请求、返回 CommandResult，按命令处理。
  query('snapshot.get', '/snapshot', 'device', '01', REPLAY),
  query('events.list', '/events', 'device', '01'),
  query('replay.get', '/replay/{rootTaskId}', 'device', '01'),
  query('blob.get', '/blobs/{hash}', 'device', '01', REPLAY),
  query('avatar.list', '/avatars', 'device', '09', REPLAY),
  query('avatar.manifest', '/avatars/{packId}/manifest', 'device', '09', REPLAY),
  query('avatar.file', '/avatars/{packId}/files/{path}', 'device', '09', REPLAY),
  query('system.permissions', '/system/permissions', 'desktop', '06'),
  query('scratch.status', '/agents/{agentId}/scratch', 'desktop', '06'),
  query('secrets.status', '/secrets', 'desktop', '03'),
  query('team.list', '/team-templates', 'device', '04b'),
  query('catalog.providers', '/catalog/providers', 'desktop', '03'),   // 预置服务商和现成的配置模板
  query('models.list', '/models', 'device', '03'),
  query('plan.preview', '/plans/{planId}/preview', 'device', '05'),   // 05 previewPlan 的原样
  query('workspace.listUsed', '/workspaces/used', 'device', '04b'),
  query('skill.list', '/skills', 'device', '04'),
  query('plugin.list', '/plugins', 'desktop', '02'),
  query('plugin.tools', '/plugins/{pluginId}/tools', 'desktop', '04'),
  query('plugin.panelEvents', '/plugins/{pluginId}/panel/events', 'desktop', '02'),
  route('stream.open', 'stream', 'GET', '/stream', 'device', '08', REPLAY),
  route('stream.poll', 'stream', 'GET', '/poll', 'device', '08'),
  route('stream.ws', 'stream', 'GET', '/ws', 'device', '08'),   // 只有引入 ws 依赖后才存在（08 第 8.6 节）
  command('stream.live', 'PUT', '/streams/{streamId}/live', 'device', '08'),
  // 6.4 命令。
  command('task.create', 'POST', '/tasks', 'device', '04b'),
  command('plan.revise', 'POST', '/plans/{planId}/revise', 'device', '04b'),
  command('plan.confirm', 'POST', '/plans/{planId}/confirm', 'device', '04b'),
  command('plan.discard', 'POST', '/plans/{planId}/discard', 'device', '04b'),
  command('message.send', 'POST', '/messages', 'device', '04b'),
  command('agent.instruct', 'POST', '/agents/{agentId}/instructions', 'device', '04b'),
  command('attachment.upload', 'POST', '/attachments', 'device', '08'),   // 请求体是文件字节（6.8）
  command('intervention.stop', 'POST', '/interventions/stop', 'device', '04b'),
  command('task.reassign', 'POST', '/tasks/{taskId}/reassign', 'device', '04b'),
  command('task.retry', 'POST', '/tasks/{taskId}/retry', 'device', '04b'),
  command('task.resume', 'POST', '/tasks/{rootTaskId}/resume', 'device', '04b'),
  command('task.cancel', 'POST', '/tasks/{taskId}/cancel', 'device', '04b'),
  command('task.pause', 'POST', '/tasks/{rootTaskId}/pause', 'device', '04b'),
  command('computer.takeover', 'POST', '/computers/{computerSessionId}/takeover', 'desktop', '04'),
  command('computer.release', 'POST', '/computers/{computerSessionId}/release', 'desktop', '04'),
  command('computer.input', 'POST', '/computers/{computerSessionId}/input', 'desktop', '06'),
  command('computer.close', 'POST', '/computers/{computerSessionId}/close', 'desktop', '06'),
  command('computer.openWindow', 'POST', '/computers/{computerSessionId}/open-window', 'desktop', '06'),
  command('agent.create', 'POST', '/agents', 'desktop', '04'),
  command('agent.update', 'PATCH', '/agents/{agentId}', 'desktop', '04'),
  command('agent.archive', 'POST', '/agents/{agentId}/archive', 'desktop', '04'),
  command('memory.update', 'PUT', '/agents/{agentId}/memory', 'desktop', '04'),
  command('memory.revert', 'POST', '/agents/{agentId}/memory/revert', 'desktop', '04'),
  command('team.save', 'PUT', '/team-templates/{templateId}', 'desktop', '04b'),
  command('team.delete', 'DELETE', '/team-templates/{templateId}', 'desktop', '04b'),
  command('schedule.save', 'PUT', '/schedules/{scheduleId}', 'desktop', '04b'),
  command('schedule.delete', 'DELETE', '/schedules/{scheduleId}', 'desktop', '04b'),
  command('approval.resolve', 'POST', '/approvals/{approvalId}/resolve', 'device', '05'),
  command('policy.setMode', 'PUT', '/policy/mode', 'device', '05'),
  command('policy.updateSettings', 'PUT', '/policy/settings', 'desktop', '05'),
  command('grant.create', 'POST', '/grants', 'desktop', '05'),
  command('grant.revoke', 'DELETE', '/grants/{grantId}', 'desktop', '05'),
  command('provider.save', 'PUT', '/providers/{providerId}', 'desktop', '03'),
  command('provider.remove', 'DELETE', '/providers/{providerId}', 'desktop', '03'),
  command('provider.test', 'POST', '/providers/{providerId}/test', 'desktop', '03'),
  command('mcp.save', 'PUT', '/mcp/servers/{serverId}', 'desktop', '04'),
  command('mcp.remove', 'DELETE', '/mcp/servers/{serverId}', 'desktop', '04'),
  command('models.discover', 'POST', '/providers/{providerId}/discover', 'desktop', '03'),
  command('models.detectLocal', 'POST', '/providers/detect-local', 'desktop', '03'),
  command('models.setDefault', 'PUT', '/models/default', 'desktop', '03'),
  command('prices.update', 'POST', '/prices/update', 'desktop', '03'),
  command('prices.setManual', 'PUT', '/prices/manual', 'desktop', '03'),
  command('secret.set', 'PUT', '/secrets/{slot}', 'desktop', '03'),
  command('secret.remove', 'DELETE', '/secrets/{slot}', 'desktop', '03'),
  command('budget.set', 'PUT', '/budgets/{rootTaskId}', 'device', '03'),
  command('plugin.install', 'POST', '/plugins', 'desktop', '02'),
  command('plugin.remove', 'DELETE', '/plugins/{pluginId}', 'desktop', '02'),
  command('plugin.setPermissions', 'PUT', '/plugins/{pluginId}/permissions', 'desktop', '02'),
  command('assembly.replaceSlot', 'PUT', '/assembly/slots/{slot}', 'desktop', '02', CONFIRM),
  command('plugin.setEnabled', 'PUT', '/plugins/{pluginId}/enabled', 'desktop', '02'),
  command('plugin.setSettings', 'PUT', '/plugins/{pluginId}/settings', 'desktop', '02'),
  command('assembly.accept', 'POST', '/assembly/accept', 'desktop', '02', CONFIRM),
  command('plugin.preview', 'POST', '/plugins/preview', 'desktop', '02'),
  command('plugin.panelAction', 'POST', '/plugins/{pluginId}/panel/action', 'desktop', '02'),
  command('system.openSettings', 'POST', '/system/permissions/{kind}/open-settings', 'desktop', '06'),
  command('dialog.pickFolder', 'POST', '/dialogs/pick-folder', 'desktop', '08', { holdMs: PICK_FOLDER_HOLD_MS }),
  command('skill.install', 'POST', '/skills', 'desktop', '04'),
  command('skill.remove', 'DELETE', '/skills/{skillId}', 'desktop', '04'),
  command('avatar.import', 'POST', '/avatars', 'desktop', '09'),   // 请求体是压缩包，查询参数 replace（6.4）
  command('avatar.remove', 'DELETE', '/avatars/{packId}', 'desktop', '09'),
  command('settings.set', 'PUT', '/settings/{key}', 'desktop', '08'),
  command('scratch.clear', 'POST', '/agents/{agentId}/scratch/clear', 'desktop', '06'),
  command('journal.clearAll', 'POST', '/journal/clear-all', 'desktop', '02', CONFIRM),
  command('journal.setRetention', 'PUT', '/journal/retention', 'desktop', '01'),
  command('blob.purge', 'POST', '/blobs/purge', 'desktop', '01'),
  command('export.create', 'POST', '/exports', 'desktop', '01'),
]);

const BY_NAME: ReadonlyMap<string, RouteSpec> = new Map(ROUTES.map((spec) => [spec.name, spec]));

/** 命令名 → 要求的权限（08 第 6.1 节）；07 按它隐藏手机上不可用的入口。 */
export const routePermissions: Readonly<Record<string, Permission>> = Object.freeze(
  Object.fromEntries(ROUTES.map((spec) => [spec.name, spec.permission])),
);

export function routeByName(name: string): RouteSpec | undefined {
  return BY_NAME.get(name);
}

/** 完整的路径模板：接口在 /api/v1 下，静态页面和面板文件不在（08 第 2.1、6.2 节）。 */
export function urlPathOf(spec: RouteSpec): string {
  return spec.kind === 'static' ? spec.path : `${API_PREFIX}${spec.path}`;
}

/** 写请求除两个公开的 POST（session.exchange、pairing.redeem）外都要带 Idempotency-Key（08 第 2.2 节）。 */
export function requiresIdempotencyKey(spec: RouteSpec): boolean {
  return spec.method !== 'GET' && spec.permission !== 'public';
}
