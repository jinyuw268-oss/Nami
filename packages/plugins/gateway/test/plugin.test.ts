// Inline Plugins builtin.gateway (02 Section 5.1;08 Section 1.2, 9.3): gateway location; session events written into the executive record; page directory from options.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { request as httpRequest } from 'node:http';
import path from 'node:path';
import { object, parseJson, string, type ComponentsReport } from '@product/protocol';
import { FakeClock, MemoryJournal, SeededIds, tempDir } from '@product/testkit';
import { gatewayFromContext, gatewayPlugin, type GatewayPluginOptions } from '../src/index.js';
import { countingRandom, MemoryLog } from './support.js';

const BOOT = `lgc_${'b'.repeat(43)}`;
const REPORT: ComponentsReport = { components: [], assembly: { source: 'data_dir', revision: 0, drift: false } };

function options(uiDir: string): GatewayPluginOptions {
  return {
    version: '0.0.0', projectionVersion: 'p1', uiDir, components: () => REPORT,
    query: async (name) => ({ ok: false, rejection: { code: 'service.not_wired', kind: 'not_found', message: name } }),
    command: async (name) => ({ ok: false, rejection: { code: 'service.not_wired', kind: 'not_found', message: name } }),
  };
}

function get(port: number, method: string, url: string, body?: string, headers: Record<string, string> = {}): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port, method, path: url, headers: body === undefined ? headers : { 'content-type': 'application/json', ...headers } }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => {
        text += chunk;
      });
      res.on('end', () => resolve({ status: res.statusCode ?? 0, text }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

test('[E-14] builtin.gateway 的清单：担任 gateway 位置、要执行记录（02 第 5.1 节）', () => {
  const { manifest } = gatewayPlugin(options('out/tmp/unused'));
  assert.deepEqual([manifest.id, manifest.requires, manifest.contributes], ['builtin.gateway', ['journal'], [{ kind: 'slot', slot: 'gateway', version: 1 }]]);
});

test('[E-14] 从插件上下文建出的本机接口：出页面、登录码换会话、会话事件写进执行记录', async () => {
  const dir = tempDir('gw-plugin-ui');
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html>');
  const clock = new FakeClock();
  const ids = new SeededIds({ seed: 9, clock });
  const journal = new MemoryJournal({ clock, ids });
  const api = gatewayFromContext({ journal, clock, ids, secureRandom: countingRandom(), log: new MemoryLog() }, options(dir));
  const { port } = await api.start({ dataDir: 'out/tmp/gw-plugin', mode: 'desktop' });
  try {
    assert.deepEqual(await get(port, 'GET', '/'), { status: 200, text: '<!doctype html>' });
    await api.registerBootSecret(BOOT);
    const exchanged = await get(port, 'POST', '/api/v1/session', JSON.stringify({ loginCode: BOOT }));
    assert.equal(exchanged.status, 200);
    await clock.advance(0);
    const types: string[] = [];
    journal.subscribe(0, (event) => types.push(event.type));
    await clock.advance(0);
    assert.deepEqual(types, ['api.session_created']);
  } finally {
    await api.stop({ reason: 'user', graceMs: 0 });
  }
});

test('[Z-458] settings.set 经插件上下文的执行记录写下 settings.changed：发起者是你、带这次的幂等键', async () => {
  const clock = new FakeClock();
  const ids = new SeededIds({ seed: 9, clock });
  const journal = new MemoryJournal({ clock, ids });
  const api = gatewayFromContext({ journal, clock, ids, secureRandom: countingRandom(), log: new MemoryLog() }, options(tempDir('gw-plugin-settings')));
  const { port } = await api.start({ dataDir: 'out/tmp/gw-plugin', mode: 'desktop' });
  try {
    await api.registerBootSecret(BOOT);
    const session = parseJson((await get(port, 'POST', '/api/v1/session', JSON.stringify({ loginCode: BOOT }))).text, object({ token: string() }, { unknownKeys: 'ignore' }));
    const token = session.ok ? session.value.token : '';
    const key = 'cmd_01ARYZ6S41TSV4RRFFQ69G5FAV';
    const set = await get(port, 'PUT', '/api/v1/settings/exec.netAllowAll', JSON.stringify({ value: true }), { authorization: `Bearer ${token}`, 'idempotency-key': key });
    assert.equal(set.status, 200, set.text);
    const changed: unknown[] = [];
    journal.subscribe(0, (event) => {
      if (event.type === 'settings.changed') changed.push({ actor: event.actor, data: event.data });
    });
    await clock.advance(0);
    assert.deepEqual(changed, [{ actor: { kind: 'user', commandId: key }, data: { key: 'exec.netAllowAll', value: true } }]);
  } finally {
    await api.stop({ reason: 'user', graceMs: 0 });
  }
});
