import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  API_PREFIX, API_VERSION, PICK_FOLDER_HOLD_MS, requiresIdempotencyKey, routeByName, routePermissions, ROUTES, urlPathOf,
  type RouteSpec,
} from '../../src/index.js';

// 08 Name in section 6.2, 6.3, 6.4, in order of the table.
const SECTION_6_2 = [
  'static.get', 'plugin.panelFile', 'session.exchange', 'session.end', 'session.mintLoginCode', 'pairing.redeem', 'pairing.open',
  'pairing.get', 'pairing.decide', 'pairing.cancel', 'whoami', 'devices.list', 'devices.rename', 'devices.revoke', 'devices.unpairSelf',
  'lan.get', 'lan.set', 'service.info', 'service.stop',
];
const SECTION_6_3 = [
  'snapshot.get', 'events.list', 'replay.get', 'blob.get', 'avatar.list', 'avatar.manifest', 'avatar.file', 'system.permissions',
  'scratch.status', 'secrets.status', 'team.list', 'catalog.providers', 'models.list', 'plan.preview', 'workspace.listUsed', 'skill.list', 'plugin.list', 'plugin.tools', 'plugin.panelEvents',
  'stream.open', 'stream.poll', 'stream.ws', 'stream.live',
];
const SECTION_6_4 = [
  'task.create', 'plan.revise', 'plan.confirm', 'plan.discard', 'message.send', 'agent.instruct', 'attachment.upload', 'intervention.stop',
  'task.reassign', 'task.retry', 'task.resume', 'task.cancel', 'task.pause', 'computer.takeover', 'computer.release', 'computer.input',
  'computer.close', 'computer.openWindow', 'agent.create', 'agent.update', 'agent.archive', 'memory.update', 'memory.revert',
  'team.save', 'team.delete', 'schedule.save', 'schedule.delete', 'approval.resolve', 'policy.setMode', 'policy.updateSettings',
  'grant.create', 'grant.revoke', 'provider.save', 'provider.remove', 'provider.test', 'mcp.save', 'mcp.remove', 'models.discover',
  'models.detectLocal', 'models.setDefault', 'prices.update', 'prices.setManual', 'secret.set', 'secret.remove', 'budget.set',
  'plugin.install', 'plugin.remove', 'plugin.setPermissions', 'assembly.replaceSlot', 'plugin.setEnabled', 'plugin.setSettings',
  'assembly.accept', 'plugin.preview', 'plugin.panelAction', 'system.openSettings', 'dialog.pickFolder', 'skill.install', 'skill.remove',
  'avatar.import', 'avatar.remove', 'settings.set', 'scratch.clear', 'journal.clearAll', 'journal.setRetention', 'blob.purge', 'export.create',
];
// 08 Section 6.5 "Equipable (used)" (02:50); static page with pairing.redeem It's public, and it's separate.
const DEVICE = [
  'whoami', 'service.info', 'snapshot.get', 'events.list', 'replay.get', 'blob.get', 'avatar.list', 'avatar.manifest', 'avatar.file',
  'stream.open', 'stream.poll', 'stream.ws', 'stream.live', 'devices.unpairSelf', 'task.create', 'workspace.listUsed', 'team.list', 'skill.list', 'models.list', 'plan.preview',
  'message.send', 'agent.instruct', 'attachment.upload', 'task.reassign', 'plan.confirm', 'plan.discard', 'plan.revise', 'task.retry', 'task.cancel', 'budget.set',
  'task.pause', 'task.resume', 'intervention.stop', 'approval.resolve', 'policy.setMode',
];
const PUBLIC = ['static.get', 'plugin.panelFile', 'session.exchange', 'pairing.redeem'];

function names(pick: (route: RouteSpec) => boolean): string[] {
  return ROUTES.filter(pick).map((route) => route.name).sort();
}

function spec(name: string): RouteSpec {
  const found = routeByName(name);
  if (found === undefined) throw new Error(`路由表里没有 ${name}`);
  return found;
}

test('[E-14] 路由表：08 第 6.2 至 6.4 节共 108 条，顺序照表，名字不重复，方法加路径不重复', () => {
  assert.deepEqual(ROUTES.map((route) => route.name), [...SECTION_6_2, ...SECTION_6_3, ...SECTION_6_4]);
  assert.equal(ROUTES.length, 108);
  assert.equal(new Set(ROUTES.map((route) => `${route.method} ${urlPathOf(route)}`)).size, 108);
  assert.equal(API_PREFIX, '/api/v1');
  assert.equal(API_VERSION, 1);
  assert.ok(Object.isFrozen(ROUTES) && ROUTES.every((route) => Object.isFrozen(route)));
});

test('[E-14] 不要凭据的只有静态页面、面板文件、登录码换会话、配对兑换（08 第 6.2 节，00 E-14）', () => {
  assert.deepEqual(names((route) => route.permission === 'public'), [...PUBLIC].sort());
});

test('[E-14] 设备令牌能调的正好是 08 第 6.5 节“用”的清单，其余 69 条“管”的只给桌面会话', () => {
  assert.deepEqual(names((route) => route.permission === 'device'), [...DEVICE].sort());
  assert.equal(names((route) => route.permission === 'desktop').length, 108 - PUBLIC.length - DEVICE.length);
  for (const name of ['computer.takeover', 'computer.input', 'settings.set', 'grant.create', 'dialog.pickFolder', 'secret.set', 'plugin.install', 'devices.revoke']) {
    assert.equal(routePermissions[name], 'desktop', name);
  }
});

test('08 D-14 定了：task.pause、task.resume 手机与电脑一样能用', () => {
  assert.equal(routePermissions['task.pause'], 'device');
  assert.equal(routePermissions['task.resume'], 'device');
});

test('08 第 6.3 节 plan.preview：设备可读，归 05（Z-397、Z-535）', () => {
  assert.deepEqual(spec('plan.preview'), {
    name: 'plan.preview', kind: 'query', method: 'GET', path: '/plans/{planId}/preview', permission: 'device', owner: '05',
  });
});

test('08 第 6.3 节 workspace.listUsed：设备也可的只读查询，归 04b（Z-342）', () => {
  assert.deepEqual(spec('workspace.listUsed'), { name: 'workspace.listUsed', kind: 'query', method: 'GET', path: '/workspaces/used', permission: 'device', owner: '04b' });
});

test('routePermissions 由 ROUTES 生成：每条路由一项，改不动', () => {
  assert.deepEqual(Object.keys(routePermissions).sort(), ROUTES.map((route) => route.name).sort());
  for (const route of ROUTES) assert.equal(routePermissions[route.name], route.permission, route.name);
  assert.ok(Object.isFrozen(routePermissions));
  assert.equal(routeByName('whoami')?.path, '/whoami');
  assert.equal(routeByName('no.such'), undefined);
});

test('08 第 6.1 节新增的 13 条：面板文件公开、只在回环、归 02；team.list、skill.list 设备也可（6.5），其余只给桌面；归属章照 6.1', () => {
  const panel = routeByName('plugin.panelFile');
  assert.deepEqual(panel, {
    name: 'plugin.panelFile', kind: 'static', method: 'GET', path: '/plugin-ui/{pluginId}/{version}/{path…}', permission: 'public', owner: '02', listeners: ['loopback'],
  });
  const owners: Record<string, string> = {
    'plugin.setEnabled': '02', 'plugin.setSettings': '02', 'assembly.accept': '02', 'plugin.list': '02', 'mcp.save': '04', 'mcp.remove': '04',
    'skill.list': '04', 'plugin.tools': '04', 'team.list': '04b', 'scratch.status': '06', 'scratch.clear': '06', 'journal.clearAll': '02',
  };
  for (const [name, owner] of Object.entries(owners)) {
    assert.equal(routeByName(name)?.owner, owner, name);
    assert.equal(routePermissions[name], name === 'team.list' || name === 'skill.list' ? 'device' : 'desktop', name);
  }
});

test('挂起的路由：配对 60 秒，选文件夹与 7.5 第 6 条的三种需要本人确认的命令 300 秒（Z-280）', () => {
  const held = Object.fromEntries(ROUTES.filter((route) => route.holdMs !== undefined).map((route) => [route.name, route.holdMs]));
  assert.deepEqual(held, {
    'pairing.redeem': 60_000, 'dialog.pickFolder': 300_000, 'assembly.replaceSlot': 300_000, 'assembly.accept': 300_000, 'journal.clearAll': 300_000,
  });
  assert.equal(spec('dialog.pickFolder').holdMs, PICK_FOLDER_HOLD_MS, '网关挂起选文件夹和内核等外壳用同一个时限（Z-464）');
});

test('回放服务器子集是 08 第 6.1 节列的 9 条；只有登录码换会话与面板文件限回环', () => {
  assert.deepEqual(names((route) => route.replayServer === true), [
    'avatar.file', 'avatar.list', 'avatar.manifest', 'blob.get', 'service.info', 'snapshot.get', 'static.get', 'stream.open', 'whoami',
  ]);
  assert.deepEqual(names((route) => route.listeners !== undefined), ['plugin.panelFile', 'session.exchange']);
  for (const route of ROUTES) if (route.listeners !== undefined) assert.deepEqual(route.listeners, ['loopback'], route.name);
});

test('种类与方法：GET 的是查询、静态或推送流，其余方法都是命令；静态的两条不在 /api/v1 下', () => {
  for (const route of ROUTES) {
    if (route.method === 'GET') assert.ok(route.kind !== 'command', route.name);
    else assert.equal(route.kind, 'command', route.name);
  }
  assert.deepEqual(names((route) => route.kind === 'static'), ['plugin.panelFile', 'static.get']);
  assert.deepEqual(names((route) => route.kind === 'stream'), ['stream.open', 'stream.poll', 'stream.ws']);
  assert.equal(urlPathOf(spec('static.get')), '/{path…}');
  assert.equal(urlPathOf(spec('approval.resolve')), '/api/v1/approvals/{approvalId}/resolve');
});

test('幂等键：写请求除两个公开的 POST（session.exchange、pairing.redeem）外都要带（08 第 2.2 节）', () => {
  const writes = ROUTES.filter((route) => route.method !== 'GET');
  assert.deepEqual(writes.filter((route) => !requiresIdempotencyKey(route)).map((route) => route.name).sort(), ['pairing.redeem', 'session.exchange']);
  assert.equal(ROUTES.filter((route) => route.method === 'GET').some(requiresIdempotencyKey), false);
});
