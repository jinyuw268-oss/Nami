// settings.set (08 Section 6.7): Stage 1 only makes four keys for the command sandbox, written settings.changed (Producer gateway); 6.7 other keys in the table 501 unsupported
// Matching, equipment, LAN route (phase 7) also returned unsupported; unacknowledged key-same 422.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { EventDraft, JsonValue } from '@product/protocol';
import type { ApiResponse, Outcome } from '../src/index.js';
import { dispatchHarness, request, type DispatchHarness } from './fake-host.js';

const KEY = 'cmd_01ARYZ6S41TSV4RRFFQ69G5FAV';
const OTHER_KEY = 'cmd_01ARYZ6S41TSV4RRFFQ69G5FAW';

function response(outcome: Outcome): ApiResponse {
  if (outcome.kind !== 'response') throw new Error('要的是普通回应');
  return outcome.response;
}

function errorCode(res: ApiResponse): string {
  const body = res.body;
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return '';
  const error = body['error'];
  return error !== null && typeof error === 'object' && !Array.isArray(error) && typeof error['code'] === 'string' ? error['code'] : '';
}

class FakeSettingsJournal {
  readonly drafts: EventDraft[] = [];
  async append(drafts: readonly EventDraft[]): Promise<{ seq: number }[]> {
    return drafts.map((draft) => {
      this.drafts.push(draft);
      return { seq: this.drafts.length + 40 };
    });
  }
}

async function desktop(h: DispatchHarness, key = KEY): Promise<Record<string, string>> {
  const minted = h.auth.mintLoginCode('window', 60_000);
  const body = response(await h.dispatcher.handle(request('POST', '/api/v1/session', {}, { loginCode: minted.code }))).body;
  if (body === null || typeof body !== 'object' || Array.isArray(body) || typeof body['token'] !== 'string') throw new Error('登录失败');
  return { authorization: `Bearer ${body['token']}`, 'idempotency-key': key };
}

function put(key: string, value: JsonValue, headers: Record<string, string>) {
  return request('PUT', `/api/v1/settings/${key}`, headers, { value });
}

test('[Z-458] settings.set 命令沙箱的四个键：写一条 settings.changed（产生者 gateway，发起者是你、带幂等键），回 applied 和序号', async () => {
  const cases: [string, JsonValue][] = [
    ['exec.denyRead', ['/w/out/tmp/run-1/private']], ['exec.allowUnixSockets', ['/w/out/tmp/run-1/agent.sock']],
    ['exec.allowLocalBinding', true], ['exec.netAllowAll', false],
  ];
  for (const [key, value] of cases) {
    const journal = new FakeSettingsJournal();
    const h = dispatchHarness({ settings: journal });
    const res = response(await h.dispatcher.handle(put(key, value, await desktop(h))));
    assert.equal(res.status, 200, key);
    assert.deepEqual(res.body, { commandId: KEY, status: 'applied', seq: 41, events: [41] }, key);
    assert.deepEqual(journal.drafts, [{ type: 'settings.changed', provenance: 'observed', actor: { kind: 'user', commandId: KEY }, scope: {}, data: { key, value } }], key);
  }
});

test('[Z-458] 同一个幂等键重发：照第一次的回应回，不再写一条', async () => {
  const journal = new FakeSettingsJournal();
  const h = dispatchHarness({ settings: journal });
  const headers = await desktop(h);
  const first = response(await h.dispatcher.handle(put('exec.netAllowAll', true, headers)));
  const again = response(await h.dispatcher.handle(put('exec.netAllowAll', true, headers)));
  assert.deepEqual([first.body, again.body], [{ commandId: KEY, status: 'applied', seq: 41, events: [41] }, { commandId: KEY, status: 'applied', seq: 41, events: [41], replayed: true }]);
  assert.equal(journal.drafts.length, 1);
});

test('[Z-458] 6.7 表里阶段 7 的键回 501 unsupported，不写记录；不认识的键、取值不合格的照旧 422', async () => {
  const journal = new FakeSettingsJournal();
  const h = dispatchHarness({ settings: journal });
  const later: [string, JsonValue][] = [['lan.port', 8606], ['lan.allowRouted', true], ['device.idleDays', 30], ['lan.autoOffMinutes', null], ['phone.loadImages', false], ['budget.default', null]];
  for (const [key, value] of later) {
    const res = response(await h.dispatcher.handle(put(key, value, await desktop(h, OTHER_KEY))));
    assert.deepEqual([res.status, errorCode(res)], [501, 'unsupported'], key);
  }
  for (const [key, value] of [['theme', 'dark'], ['exec.netAllowAll', 'yes']] as const) {
    const res = response(await h.dispatcher.handle(put(key, value, await desktop(h, OTHER_KEY))));
    assert.deepEqual([res.status, errorCode(res)], [422, 'invalid_body'], key);
  }
  assert.equal(journal.drafts.length, 0);
});

// ~ Two choreographys of the value set: Only when a string is saved in the record without touching the main directory; the volume is registered in tools/check/allow/tests.json.
const HOME_DIR = '~';
const HOME_SOCKET = '~/.ssh/agent-socket';

test('[Z-487] exec.denyRead、exec.allowUnixSockets：相对路径回 422、不写记录；~、~/ 开头和绝对路径照收，记录里是你写的原样、不展开', async () => {
  for (const key of ['exec.denyRead', 'exec.allowUnixSockets']) {
    const journal = new FakeSettingsJournal();
    const h = dispatchHarness({ settings: journal });
    for (const value of [['out/tmp/run-1/private'], ['./private'], ['/w/out/tmp/run-1/private', 'private']]) {
      const res = response(await h.dispatcher.handle(put(key, value, await desktop(h, OTHER_KEY))));
      assert.deepEqual([res.status, errorCode(res)], [422, 'invalid_body'], `${key} ${JSON.stringify(value)}`);
    }
    assert.equal(journal.drafts.length, 0, key);
    const kept = [HOME_DIR, HOME_SOCKET, '/w/out/tmp/run-1/private'];
    const res = response(await h.dispatcher.handle(put(key, kept, await desktop(h))));
    assert.equal(res.status, 200, key);
    assert.deepEqual(journal.drafts.map((draft) => draft.data), [{ key, value: kept }], key);
  }
});

test('[Z-458] 配对、设备、局域网的路由（阶段 7）回 501 unsupported', async () => {
  const h = dispatchHarness();
  const headers = await desktop(h);
  const calls: [string, string][] = [
    ['POST', '/api/v1/pairing'], ['GET', '/api/v1/pairing'], ['POST', '/api/v1/pairing/pr_1/decision'], ['DELETE', '/api/v1/pairing/pr_1'],
    ['GET', '/api/v1/devices'], ['PATCH', '/api/v1/devices/dev_01ARYZ6S41TSV4RRFFQ69G5FAV'], ['DELETE', '/api/v1/devices/dev_01ARYZ6S41TSV4RRFFQ69G5FAV'],
    ['GET', '/api/v1/lan'], ['PUT', '/api/v1/lan'],
  ];
  for (const [method, url] of calls) {
    const res = response(await h.dispatcher.handle(request(method, url, headers, method === 'GET' || method === 'DELETE' ? undefined : {})));
    assert.deepEqual([res.status, errorCode(res)], [501, 'unsupported'], `${method} ${url}`);
  }
  const redeem = response(await h.dispatcher.handle(request('POST', '/api/v1/pairing/redeem', {}, { code: '12345678', deviceName: '手机' })));
  assert.deepEqual([redeem.status, errorCode(redeem)], [501, 'unsupported'], '手机来兑换配对码');
});

test('[Z-480] 以后阶段的另外两条路由也回 501 unsupported：实时画面的订阅、插件面板文件', async () => {
  const h = dispatchHarness();
  const headers = await desktop(h);
  const live = response(await h.dispatcher.handle(request('PUT', '/api/v1/streams/stm_1/live', headers, { channels: [] })));
  assert.deepEqual([live.status, errorCode(live)], [501, 'unsupported'], 'stream.live');
  const panel = response(await h.dispatcher.handle(request('GET', '/plugin-ui/demo/1.0.0/index.html', {})));
  assert.deepEqual([panel.status, errorCode(panel)], [501, 'unsupported'], 'plugin.panelFile');
});
