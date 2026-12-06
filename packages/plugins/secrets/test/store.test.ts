import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { SecretRedactor, SecretStore } from '@product/contracts';
import { coreEventCatalog, type ActorRef, type EventEnvelope, type SourceRef } from '@product/protocol';
import { FakeClock, MemoryJournal, SeededIds, fakeSecret, tempDir } from '@product/testkit';
import { createSecrets } from '../src/store.js';

const USER: ActorRef = { kind: 'user' };
const SOURCE: SourceRef = { plugin: 'builtin.secrets', version: '0.1.0' };

function fixedBytes(): { bytes(n: number): Uint8Array } {
  let n = 0;
  return { bytes: (length) => Uint8Array.from({ length }, () => (n += 53) & 0xff) };
}

async function setup(label: string): Promise<{ secrets: SecretStore & SecretRedactor; journal: MemoryJournal; dataDir: string; clock: FakeClock }> {
  const clock = new FakeClock(1_767_225_600_000);
  const journal = new MemoryJournal({ clock, ids: new SeededIds({ seed: 7, clock }), catalog: coreEventCatalog, source: SOURCE });
  const dataDir = tempDir(label);
  const secrets = await createSecrets({ dataDir, journal, clock, secureRandom: fixedBytes() });
  return { secrets, journal, dataDir, clock };
}

async function events(journal: MemoryJournal): Promise<EventEnvelope[]> {
  const out: EventEnvelope[] = [];
  for await (const e of journal.read({ afterSeq: 0 })) out.push(e);
  return out;
}

test('03 9.3：set 写 secret.set（slot、fingerprint、setAt，不含值），remove 写 secret.removed；文件在 <数据目录>/secrets', async () => {
  const { secrets, journal, dataDir } = await setup('store-events');
  const value = fakeSecret('model-key');
  const { fingerprint } = await secrets.set('provider:deepseek', value, USER);
  await secrets.remove('provider:deepseek', USER);
  await secrets.remove('provider:deepseek', USER);
  const written = await events(journal);
  assert.deepEqual(written.map((e) => [e.type, e.data]), [
    ['secret.set', { slot: 'provider:deepseek', fingerprint, setAt: 1_767_225_600_000 }],
    ['secret.removed', { slot: 'provider:deepseek', fingerprint, setAt: 1_767_225_600_000 }],
  ]);
  assert.ok(!JSON.stringify(written).includes(value));
  assert.deepEqual(fs.readdirSync(path.join(dataDir, 'secrets')).sort(), ['master.key', 'vault.json']);
});

test('status 只给元数据、可按前缀；use 只在回调里给值，没有的给 { missing: true }', async () => {
  const { secrets } = await setup('store-status');
  const value = fakeSecret('a');
  const { fingerprint } = await secrets.set('ext.acme.weather/token', value, { kind: 'system', module: 'kernel' });
  await secrets.set('provider:deepseek', fakeSecret('b'), USER);
  assert.deepEqual(await secrets.status('ext.'), [{ slot: 'ext.acme.weather/token', setAt: 1_767_225_600_000, fingerprint }]);
  assert.equal(await secrets.use('ext.acme.weather/token', async (v) => v === value), true);
  assert.deepEqual(await secrets.use('provider:openai', async () => 1), { missing: true });
});

test('Z-103：readPluginSecret 只读 ext.<插件>/<名字>；没有就 null', async () => {
  const { secrets } = await setup('store-plugin');
  const value = fakeSecret('plugin');
  await secrets.set('ext.acme.weather/token', value, { kind: 'system', module: 'kernel' });
  assert.equal(await secrets.readPluginSecret('acme.weather', 'token'), value);
  assert.equal(await secrets.readPluginSecret('acme.weather', 'other'), null);
  assert.equal(await secrets.readPluginSecret('acme.other', 'token'), null);
});

test('Z-28：findByDigest 只返回命中的设备密钥位；设备令牌哈希不参与脱敏（Z-27）', async () => {
  const { secrets } = await setup('store-digest');
  const digest = 'd'.repeat(64);
  await secrets.set('gateway.device.dev_01HZX3K8Q9V2M4N6P7R8S9T0VW', digest, { kind: 'system', module: 'gateway' });
  assert.equal(await secrets.findByDigest('gateway.device.', digest), 'gateway.device.dev_01HZX3K8Q9V2M4N6P7R8S9T0VW');
  assert.equal(await secrets.findByDigest('gateway.device.', 'e'.repeat(64)), null);
  assert.deepEqual(secrets.check(`token ${digest}`), []);
});

test('不合 03 第 9.3 节写法的密钥位是程序缺陷，set 抛错、不写事件', async () => {
  const { secrets, journal } = await setup('store-badslot');
  const loose: { set(slot: string, value: string, actor: ActorRef): Promise<unknown> } = secrets;
  await assert.rejects(loose.set('nonsense', fakeSecret(), USER), /密钥位/);
  assert.deepEqual(await events(journal), []);
});

test('10 4.4：check 只报告；redact 替换；scanner 只给密钥位；version 随密钥集合变', async () => {
  const { secrets } = await setup('store-redact');
  const value = fakeSecret('model-key');
  const before = secrets.version;
  await secrets.set('provider:deepseek', value, USER);
  assert.notEqual(secrets.version, before);
  const text = `error: bad key ${value}`;
  assert.deepEqual(secrets.check(text).map((h) => [h.kind, h.slot, h.match]), [['stored', 'provider:deepseek', 'full']]);
  assert.deepEqual(secrets.redact(text, 'log').value, 'error: bad key [已隐去：provider:deepseek]');
  assert.deepEqual(secrets.scanner().find(`${text} ${value.slice(2, 20)}`), ['provider:deepseek']);
  const v2 = secrets.version;
  await secrets.remove('provider:deepseek', USER);
  assert.notEqual(secrets.version, v2);
  assert.deepEqual(secrets.check(text), []);
});

test('redactJson 遍历每个字符串，含键名；不是字符串的原样保留', async () => {
  const { secrets } = await setup('store-json');
  const value = fakeSecret('model-key');
  await secrets.set('provider:deepseek', value, USER);
  const { value: out, hits } = secrets.redactJson({ [value]: [1, true, null, { msg: `x ${value}` }] }, 'journal');
  assert.deepEqual(out, { '[已隐去：provider:deepseek]': [1, true, null, { msg: 'x [已隐去：provider:deepseek]' }] });
  assert.equal(hits.length, 2);
});

test('stream 用开流那一刻的密钥集合；被切开的密钥也认得出', async () => {
  const { secrets } = await setup('store-stream');
  const value = fakeSecret('model-key');
  await secrets.set('provider:deepseek', value, USER);
  const s = secrets.stream('model_input');
  const out = s.push(`a ${value.slice(0, 10)}`) + s.push(`${value.slice(10)} b`) + s.flush();
  assert.equal(out, 'a [已隐去：provider:deepseek] b');
  assert.deepEqual(s.hits.map((h) => h.slot), ['provider:deepseek']);
});

const PRODUCT_TOKEN = `lgc_${'A'.repeat(43)}`;

/** Four methods of dissensitization when unsustainable return as usual: this product is licensed, and the key is not recognized (10 § 4.4 rule 7).*/
function assertPatternOnly(secrets: SecretRedactor, stored: string): void {
  const text = `t ${PRODUCT_TOKEN} k ${stored}`;
  assert.deepEqual(secrets.check(text).map((h) => h.kind), ['product_token']);
  assert.equal(secrets.redact(text, 'journal').value, `t [已隐去：本产品令牌] k ${stored}`);
  assert.deepEqual(secrets.redactJson({ m: text }, 'journal').value, { m: `t [已隐去：本产品令牌] k ${stored}` });
  const s = secrets.stream('journal');
  assert.equal(s.push(text) + s.flush(), `t [已隐去：本产品令牌] k ${stored}`);
}

test('Z-386 规则 7：主密钥读不出来（文件打不开）算“解不开”：照常起来，脱敏只认本产品令牌；重新保存后恢复认已保存的', async () => {
  const { secrets, journal, dataDir, clock } = await setup('store-unreadable');
  const old = fakeSecret('old-key');
  await secrets.set('provider:deepseek', old, USER);
  const keyFile = path.join(dataDir, 'secrets', 'master.key');
  fs.rmSync(keyFile);
  fs.mkdirSync(keyFile);   // Read it and throw it.EISDIR It's a key string. The file doesn't open the file.
  const locked = await createSecrets({ dataDir, journal, clock, secureRandom: fixedBytes() });
  assert.equal(locked.health().usable, false);
  assertPatternOnly(locked, old);
  fs.rmdirSync(keyFile);
  const before = locked.version;
  const fresh = fakeSecret('new-key');
  await locked.set('provider:deepseek', fresh, USER);
  assert.notEqual(locked.version, before);
  assert.equal(locked.redact(`k ${fresh}`, 'journal').value, 'k [已隐去：provider:deepseek]');
});

test('Z-386 规则 7：主密钥来源自己抛错（以后的钥匙串）也算“解不开”，不让密钥库起不来', async () => {
  const clock = new FakeClock(1_767_225_600_000);
  const journal = new MemoryJournal({ clock, ids: new SeededIds({ seed: 7, clock }), catalog: coreEventCatalog, source: SOURCE });
  const source = { kind: 'local_file' as const, load: () => Promise.reject(new Error('钥匙串打不开')), create: () => Promise.reject(new Error('钥匙串打不开')) };
  const secrets = await createSecrets({ dataDir: tempDir('store-keychain'), journal, clock, secureRandom: fixedBytes(), source });
  assert.equal(secrets.health().usable, false);
  assert.match(secrets.health().problem ?? '', /钥匙串打不开/);
  assertPatternOnly(secrets, fakeSecret('x'));
});

test('health：首版 local_file、未受系统保护；主密钥丢了就不可用，use 报缺', async () => {
  const { secrets, journal, dataDir, clock } = await setup('store-health');
  assert.deepEqual(secrets.health(), { usable: true, masterKeySource: 'local_file', protectedByOs: false });
  await secrets.set('provider:deepseek', fakeSecret(), USER);
  fs.rmSync(path.join(dataDir, 'secrets', 'master.key'));
  const reopened = await createSecrets({ dataDir, journal, clock, secureRandom: fixedBytes() });
  assert.equal(reopened.health().usable, false);
  assert.deepEqual(await reopened.use('provider:deepseek', async () => 1), { missing: true });
});
