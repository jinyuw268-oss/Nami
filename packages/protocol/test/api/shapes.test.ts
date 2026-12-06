import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  COMMAND_SHAPES, commandResult, pairingRedeemRequest, pairingRedeemResponse, QUERY_SHAPES, requiresIdempotencyKey, routeByName,
  serviceInfo, sessionExchangeRequest, sessionExchangeResponse, SETTINGS, snapshot, whoami,
  type Command, type CommandMap, type Query, type QueryMap, type Schema,
} from '../../src/index.js';

// The tokens and the one-time code are spelled when running, and the source code does not contain a number of words like the tokens (in which the tokens are used).CR-14).
const token = (prefix: string, fill = 'A'): string => `${prefix}_${fill.repeat(43)}`;
const SESSION = 'ssn_01ARYZ6S41TSV4RRFFQ69G5FAV';
const DEVICE = 'dev_01ARYZ6S41TSV4RRFFQ69G5FAV';

function accepts<T>(schema: Schema<T>, value: unknown): boolean {
  return schema.check(value).ok;
}

// Two ~ writings in the value set: Only when string checking, without touching the main directory; the font is registered in tools/check/allow/tests.json.
const HOME_DIR = '~';
const HOME_SOCKET = '~/.ssh/agent-socket';

test('[CR-03] 登记了线上格式的路由都在路由表里：查询是 GET，命令要带幂等键（两个公开的 POST 另有专门的格式）', () => {
  for (const name of Object.keys(QUERY_SHAPES)) assert.equal(routeByName(name)?.kind, 'query', name);
  for (const name of Object.keys(COMMAND_SHAPES)) {
    const route = routeByName(name);
    assert.equal(route?.kind, 'command', name);
    assert.ok(route !== undefined && requiresIdempotencyKey(route), name);
  }
  assert.deepEqual(Object.keys(QUERY_SHAPES).sort(), [
    'catalog.providers', 'events.list', 'models.list', 'plan.preview', 'secrets.status', 'service.info', 'snapshot.get', 'team.list', 'whoami', 'workspace.listUsed',
  ]);
  assert.deepEqual(Object.keys(COMMAND_SHAPES).sort(), [
    'agent.instruct', 'approval.resolve', 'budget.set', 'dialog.pickFolder', 'grant.revoke', 'intervention.stop', 'message.send', 'models.setDefault',
    'policy.setMode', 'prices.setManual', 'provider.save', 'provider.test', 'secret.set', 'service.stop', 'session.end', 'session.mintLoginCode',
    'settings.set', 'stream.live', 'task.cancel', 'task.create', 'task.pause', 'task.reassign', 'task.resume', 'task.retry',
  ]);
});

test('[Z-535] plan.preview 的参数是 planId 加 revision，结果是 sites、problems、clipped', () => {
  const shape = QUERY_SHAPES['plan.preview'];
  const planId = 'pln_01ARZ3NDEKTSV4RRFFQ69G5FAV';
  assert.equal(accepts(shape.params, { planId, revision: 2 }), true);
  assert.equal(accepts(shape.params, { planId }), false);
  const preview = {
    sites: [{ host: 'example.com', subdomains: false }], problems: ['not a host'], clipped: [{ itemId: 'step-1', fields: ['layers'] }],
  };
  assert.equal(accepts(shape.result, preview), true);
  assert.equal(accepts(shape.result, { ...preview, clipped: [{ itemId: 'step-1', fields: ['nope'] }] }), false);
});

test('CommandMap、QueryMap、Command、Query 的类型由登记推出（编译通过即成立）', () => {
  const picked: CommandMap['dialog.pickFolder']['result'] = { paths: null };
  const none: CommandMap['session.end']['result'] = undefined;
  const at: QueryMap['snapshot.get']['params'] = { at: 3 };
  const command: Command<'settings.set'> = { name: 'settings.set', params: { key: 'phone.loadImages', value: false } };
  const query: Query<'whoami'> = { name: 'whoami', params: {} };
  assert.deepEqual([picked, none, at, command.params.key, query.name], [{ paths: null }, undefined, { at: 3 }, 'phone.loadImages', 'whoami']);
});

test('[CR-03] CommandResult（08 第 7.1 节）：已执行带序号、已受理、回放、带数据都合格；多出的字段忽略', () => {
  const samples = [
    { commandId: 'cmd_01ARYZ6S41TSV4RRFFQ69G5FAV', status: 'applied', seq: 12, events: [11, 12] },
    { commandId: 'cmd_01ARYZ6S41TSV4RRFFQ69G5FAV', status: 'accepted' },
    { commandId: 'cmd_01ARYZ6S41TSV4RRFFQ69G5FAV', status: 'applied', replayed: true, data: { paths: ['a'] }, extra: 1 },
  ];
  for (const value of samples) assert.equal(accepts(commandResult, value), true, JSON.stringify(value));
  for (const value of [{ commandId: 'tsk_01ARYZ6S41TSV4RRFFQ69G5FAV', status: 'applied' }, { commandId: samples[0]?.commandId, status: 'done' }, { commandId: samples[0]?.commandId, status: 'applied', seq: 0 }]) {
    assert.equal(accepts(commandResult, value), false, JSON.stringify(value));
  }
});

test('[CR-03] whoami 按 scope 分两种；service.info 的传输只认 sse、poll、ws；快照的 state 是任意 JSON', () => {
  assert.equal(accepts(whoami, { scope: 'desktop', sessionId: SESSION, holder: 'window', listener: 'loopback', serverTime: 1, apiVersion: 1 }), true);
  assert.equal(accepts(whoami, { scope: 'device', deviceId: DEVICE, name: '我的手机', listener: 'lan_plain', serverTime: 1, apiVersion: 1 }), true);
  assert.equal(accepts(whoami, { scope: 'device', sessionId: SESSION, listener: 'lan_plain', serverTime: 1, apiVersion: 1 }), false);
  assert.equal(accepts(whoami, { scope: 'desktop', sessionId: SESSION, listener: 'lan_tls', serverTime: 1, apiVersion: 1 }), false);
  const info = { version: '0.1.0', apiVersion: 1, mode: 'desktop', startedAt: 5, projectionVersion: 'p1', catalogVersion: 'c1', headSeq: 0, transports: ['sse', 'poll'] };
  assert.equal(accepts(serviceInfo, info), true);
  assert.equal(accepts(serviceInfo, { ...info, transports: ['grpc'] }), false);
  assert.equal(accepts(serviceInfo, { ...info, mode: 'server' }), false);
  assert.equal(accepts(snapshot, { atSeq: 0, projectionVersion: 'p1', state: { agents: [], 名字: null } }), true);
  assert.equal(accepts(snapshot, { atSeq: -1, projectionVersion: 'p1', state: {} }), false);
  assert.equal(accepts(snapshot, { atSeq: 1, projectionVersion: 'p1', state: { bad: Number.NaN } }), false);
});

test('[CR-03] 设置键正好是 08 第 6.7 节的 10 个（Z-218、Z-280 换掉两个旧 exec 键，Z-362 加 budget.default），取值按表查；不认识的键与多出的字段都不合格；两个路径键只收 / 或 ~、~/ 开头的（Z-487）', () => {
  assert.deepEqual(Object.keys(SETTINGS).sort(), [
    'budget.default', 'device.idleDays', 'exec.allowLocalBinding', 'exec.allowUnixSockets', 'exec.denyRead', 'exec.netAllowAll',
    'lan.allowRouted', 'lan.autoOffMinutes', 'lan.port', 'phone.loadImages',
  ]);
  const params = COMMAND_SHAPES['settings.set'].params;
  const good = [
    { key: 'lan.port', value: 8606 }, { key: 'lan.allowRouted', value: true }, { key: 'device.idleDays', value: 7 }, { key: 'device.idleDays', value: 365 },
    { key: 'lan.autoOffMinutes', value: null }, { key: 'lan.autoOffMinutes', value: 30 }, { key: 'phone.loadImages', value: false },
    { key: 'exec.denyRead', value: ['/w/out/tmp/run-1/keys'] }, { key: 'exec.denyRead', value: [] }, { key: 'exec.allowUnixSockets', value: ['/w/out/tmp/run-1/agent.sock'] },
    { key: 'exec.denyRead', value: [HOME_DIR, HOME_SOCKET] }, { key: 'exec.allowUnixSockets', value: [HOME_DIR, HOME_SOCKET] },
    { key: 'exec.allowLocalBinding', value: true }, { key: 'exec.netAllowAll', value: false },
    { key: 'budget.default', value: null }, { key: 'budget.default', value: { limitMicros: 5_000_000, currency: 'USD' } },
    { key: 'budget.default', value: { limitMicros: 5_000_000, currency: 'CNY', warnPermille: 800, fxRates: { USD: 7_100_000 } } },
  ];
  for (const value of good) assert.equal(accepts(params, value), true, JSON.stringify(value));
  const bad = [
    { key: 'lan.port', value: 0 }, { key: 'device.idleDays', value: 6 }, { key: 'device.idleDays', value: 366 }, { key: 'lan.autoOffMinutes', value: 4 },
    { key: 'lan.autoOffMinutes', value: 1441 }, { key: 'phone.loadImages', value: 'no' }, { key: 'exec.denyRead', value: [''] },
    { key: 'exec.denyRead', value: ['out/tmp/run-1/keys'] }, { key: 'exec.denyRead', value: ['./keys'] }, { key: 'exec.denyRead', value: ['../keys'] },
    { key: 'exec.denyRead', value: ['~someone/keys'] }, { key: 'exec.allowUnixSockets', value: ['out/tmp/run-1/agent.sock'] },
    { key: 'exec.allowUnixSockets', value: ['/w/out/tmp/run-1/agent.sock', 'agent.sock'] },
    { key: 'exec.netAllowAll', value: 'yes' }, { key: 'budget.default', value: 'unlimited' }, { key: 'budget.default', value: { limitMicros: -1, currency: 'USD' } },
    { key: 'budget.default', value: { limitMicros: 1, currency: 'USD', warnPermille: 1001 } },
    { key: 'exec.sensitiveReadDeny', value: ['.ssh'] }, { key: 'exec.envPassExtra', value: ['SSH_AUTH_SOCK'] },
    { key: 'theme', value: 'dark' }, { key: 'lan.port', value: 8606, extra: 1 },
  ];
  for (const value of bad) assert.equal(accepts(params, value), false, JSON.stringify(value));
});

test('[CR-03] 登录码换会话、配对兑换（08 第 3.2、3.3 节）：码与令牌的写法、设备名至多 40 个字符', () => {
  assert.equal(accepts(sessionExchangeRequest, { loginCode: token('lgc') }), true);
  for (const loginCode of [token('lgc').slice(0, -1), token('ses'), token('lgc', '+'), `${token('lgc')}A`]) {
    assert.equal(accepts(sessionExchangeRequest, { loginCode }), false, loginCode.slice(0, 6));
  }
  assert.equal(accepts(sessionExchangeRequest, { loginCode: token('lgc'), holder: 'shell' }), false, '经 HTTP 自报的 holder 不收（08 第 3.2 节第 4 点）');
  assert.equal(accepts(sessionExchangeResponse, { sessionId: SESSION, token: token('ses', 'b'), holder: 'window', apiVersion: 1 }), true);
  assert.equal(accepts(sessionExchangeResponse, { sessionId: SESSION, token: token('dvt'), holder: 'window', apiVersion: 1 }), false);
  assert.equal(accepts(pairingRedeemRequest, { code: '01234567', deviceName: 'x'.repeat(40) }), true);
  for (const value of [{ code: '1234567', deviceName: 'a' }, { code: '0123456a', deviceName: 'a' }, { code: '01234567', deviceName: '' }, { code: '01234567', deviceName: 'x'.repeat(41) }]) {
    assert.equal(accepts(pairingRedeemRequest, value), false, JSON.stringify(value));
  }
  assert.equal(accepts(pairingRedeemResponse, { deviceId: DEVICE, token: token('dvt', '9'), scope: 'device', computerName: '某某的电脑' }), true);
  assert.equal(accepts(pairingRedeemResponse, { deviceId: DEVICE, token: token('ses'), scope: 'device', computerName: 'x' }), false);
});

test('[CR-03] 其余几条命令：选文件夹（取消是 null）、铸登录码、停止服务、改临时频道订阅', () => {
  const pick = COMMAND_SHAPES['dialog.pickFolder'];
  assert.equal(accepts(pick.params, { purpose: 'workspace' }), true);
  assert.equal(accepts(pick.params, { purpose: '', multiple: true }), false);
  assert.equal(accepts(pick.result, { paths: null }), true);
  assert.equal(accepts(pick.result, { paths: ['a', 'b'] }), true);
  assert.equal(accepts(pick.result, { paths: [] }), true);
  assert.equal(accepts(pick.result, {}), false);
  assert.equal(accepts(COMMAND_SHAPES['session.mintLoginCode'].result, { code: token('lgc'), expiresAt: 10 }), true);
  assert.equal(accepts(COMMAND_SHAPES['service.stop'].params, { reason: 'user' }), true);
  assert.equal(accepts(COMMAND_SHAPES['service.stop'].params, { reason: 'shell' }), false);
  const live = COMMAND_SHAPES['stream.live'].params;
  assert.equal(accepts(live, { streamId: 'stm_01ARYZ6S41TSV4RRFFQ69G5FAV', channels: [{ kind: 'browser_view', computerSessionId: 'cps_01ARYZ6S41TSV4RRFFQ69G5FAV' }] }), true);
  assert.equal(accepts(live, { streamId: 'stm_01ARYZ6S41TSV4RRFFQ69G5FAV', channels: [{ kind: 'browser_view', computerSessionId: 'cps_01ARYZ6S41TSV4RRFFQ69G5FAV', x: 1 }] }), false);
  assert.equal(COMMAND_SHAPES['session.end'].result, undefined);
});
