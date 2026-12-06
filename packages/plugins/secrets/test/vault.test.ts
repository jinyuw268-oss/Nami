import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { FakeClock, fakeSecret, tempDir } from '@product/testkit';
import { envSource, keyFileSource, localFileSource, type RandomBytes } from '../src/master-key.js';
import { Vault } from '../src/vault.js';

function countingBytes(): RandomBytes {
  let n = 0;
  return (length) => Uint8Array.from({ length }, () => (n += 37) & 0xff);
}

function setup(label: string): { dir: string; random: RandomBytes; clock: FakeClock } {
  return { dir: path.join(tempDir(label), 'secrets'), random: countingBytes(), clock: new FakeClock(1_767_225_600_000) };
}

test('local_file：没有 master.key 时 load 报不可用；create 写出 32 字节、权限 600，之后 load 读回同一把', async () => {
  const { dir, random } = setup('mk-local');
  const source = localFileSource(dir, random);
  assert.equal(source.kind, 'local_file');
  assert.ok('unavailable' in (await source.load()));
  const key = await source.create();
  assert.equal(key.length, 32);
  assert.equal(fs.statSync(path.join(dir, 'master.key')).mode & 0o777, 0o600);
  assert.deepEqual(await source.load(), key);
  fs.writeFileSync(path.join(dir, 'master.key'), key.subarray(0, 31));
  assert.ok('unavailable' in (await source.load()));
});

test('key_file：读写启动参数指定的文件', async () => {
  const file = path.join(tempDir('mk-keyfile'), 'elsewhere', 'vault.key');
  const source = keyFileSource(file, countingBytes());
  assert.equal(source.kind, 'key_file');
  const key = await source.create();
  assert.deepEqual(await source.load(), key);
});

test('env：读 base64 的 32 字节；照 03 第 9.4 节读完从传入的环境里删掉（这不算保护，X0-03）；长度不对报不可用', async () => {
  const key = Uint8Array.from({ length: 32 }, (_, i) => i);
  const env: Record<string, string | undefined> = { TEAM_AGENT_MASTER_KEY: Buffer.from(key).toString('base64') };
  const source = envSource(env, 'TEAM_AGENT_MASTER_KEY');
  assert.deepEqual(await source.load(), key);
  assert.equal(Object.hasOwn(env, 'TEAM_AGENT_MASTER_KEY'), false);
  assert.deepEqual(await source.load(), key);
  await assert.rejects(source.create());
  assert.ok('unavailable' in (await envSource({ K: 'c2hvcnQ=' }, 'K').load()));
  assert.ok('unavailable' in (await envSource({}, 'K').load()));
});

test('03 9.3、9.4：set 加密写进 vault.json，status 只给元数据，use 只在回调里给值；重新打开还在', async () => {
  const { dir, random, clock } = setup('vault-basic');
  const value = fakeSecret('model-key');
  const vault = await Vault.open({ dir, source: localFileSource(dir, random), randomBytes: random, clock });
  assert.deepEqual(vault.health(), { usable: true, masterKeySource: 'local_file', protectedByOs: false });
  const set = await vault.set('provider:deepseek', value);
  assert.ok('fingerprint' in set && /^[0-9a-f]{8}$/.test(set.fingerprint));
  const text = fs.readFileSync(path.join(dir, 'vault.json'), 'utf8');
  assert.ok(!text.includes(value));
  assert.deepEqual(fs.readdirSync(dir).sort(), ['master.key', 'vault.json']);
  assert.deepEqual(vault.status(), [{ slot: 'provider:deepseek', setAt: 1_767_225_600_000, fingerprint: set.fingerprint }]);
  const again = await Vault.open({ dir, source: localFileSource(dir, random), randomBytes: random, clock });
  assert.equal(await again.use('provider:deepseek', async (v) => v === value), true);
  assert.deepEqual(await again.use('provider:openai', async () => 1), { missing: true });
  assert.deepEqual(again.status(), vault.status());
});

test('status 按前缀列出、按密钥位排序；remove 之后不在了，文件里也没了', async () => {
  const { dir, random, clock } = setup('vault-remove');
  const vault = await Vault.open({ dir, source: localFileSource(dir, random), randomBytes: random, clock });
  await vault.set('ext.weather/token', fakeSecret('a'));
  await vault.set('ext.weather/api', fakeSecret('b'));
  await vault.set('provider:deepseek', fakeSecret('c'));
  assert.deepEqual(vault.status('ext.weather/').map((s) => s.slot), ['ext.weather/api', 'ext.weather/token']);
  assert.equal(await vault.remove('ext.weather/api'), true);
  assert.equal(await vault.remove('ext.weather/api'), false);
  const again = await Vault.open({ dir, source: localFileSource(dir, random), randomBytes: random, clock });
  assert.deepEqual(again.status().map((s) => s.slot), ['ext.weather/token', 'provider:deepseek']);
});

test('03 9.4：主密钥丢了或换了就 usable=false、use 报缺；重新输入生成新的主密钥和新文件，旧条目丢弃', async () => {
  const { dir, random, clock } = setup('vault-lost');
  const first = await Vault.open({ dir, source: localFileSource(dir, random), randomBytes: random, clock });
  await first.set('provider:deepseek', fakeSecret('old'));
  await first.set('provider:openai', fakeSecret('other'));
  fs.rmSync(path.join(dir, 'master.key'));
  const lost = await Vault.open({ dir, source: localFileSource(dir, random), randomBytes: random, clock });
  assert.equal(lost.health().usable, false);
  assert.ok(lost.health().problem !== undefined);
  assert.deepEqual(await lost.use('provider:deepseek', async () => 1), { missing: true });
  assert.deepEqual(lost.status(), []);
  const value = fakeSecret('new');
  assert.ok('fingerprint' in (await lost.set('provider:deepseek', value)));
  assert.equal(lost.health().usable, true);
  const reopened = await Vault.open({ dir, source: localFileSource(dir, random), randomBytes: random, clock });
  assert.deepEqual(reopened.status().map((s) => s.slot), ['provider:deepseek']);
  assert.equal(await reopened.use('provider:deepseek', async (v) => v === value), true);
});

test('env 来源时主密钥不对：不能自己生成新主密钥，set 返回不可用', async () => {
  const { dir, random, clock } = setup('vault-env');
  const key = Buffer.from(Uint8Array.from({ length: 32 }, (_, i) => i)).toString('base64');
  const vault = await Vault.open({ dir, source: envSource({ K: key }, 'K'), randomBytes: random, clock });
  await vault.set('provider:deepseek', fakeSecret());
  const other = Buffer.from(Uint8Array.from({ length: 32 }, (_, i) => 99 - i)).toString('base64');
  const wrong = await Vault.open({ dir, source: envSource({ K: other }, 'K'), randomBytes: random, clock });
  assert.equal(wrong.health().usable, false);
  assert.ok('unavailable' in (await wrong.set('provider:deepseek', fakeSecret())));
});

test('env 来源、环境变量不在、也还没有库文件：health 报不可用并说明原因，set 返回不可用', async () => {
  const { dir, random, clock } = setup('vault-env-missing');
  const vault = await Vault.open({ dir, source: envSource({}, 'K'), randomBytes: random, clock });
  const health = vault.health();
  assert.equal(health.usable, false);
  assert.match(health.problem ?? '', /环境变量 K 没有设置/);
  assert.ok('unavailable' in (await vault.set('provider:deepseek', fakeSecret())));
});

test('权限放宽了只在 health 里报问题，照常可用；短于 12 个字符的密钥报“太短，无法检测泄漏”', async () => {
  const { dir, random, clock } = setup('vault-health');
  const vault = await Vault.open({ dir, source: localFileSource(dir, random), randomBytes: random, clock });
  await vault.set('provider:deepseek', fakeSecret());
  fs.chmodSync(path.join(dir, 'vault.json'), 0o644);
  const loose = await Vault.open({ dir, source: localFileSource(dir, random), randomBytes: random, clock });
  assert.equal(loose.health().usable, true);
  assert.match(loose.health().problem ?? '', /vault\.json/);
  await loose.set('mcp:files', 'FAKE-short');
  assert.match(loose.health().problem ?? '', /太短/);
});

test('findByDigest：只认 gateway.device. 前缀，逐项比对，只返回命中的密钥位', async () => {
  const { dir, random, clock } = setup('vault-digest');
  const vault = await Vault.open({ dir, source: localFileSource(dir, random), randomBytes: random, clock });
  await vault.set('gateway.device.dev_1', 'a'.repeat(64));
  await vault.set('gateway.device.dev_2', 'b'.repeat(64));
  await vault.set('provider:deepseek', 'b'.repeat(64));
  assert.equal(vault.findByDigest('gateway.device.', 'b'.repeat(64)), 'gateway.device.dev_2');
  assert.equal(vault.findByDigest('gateway.device.', 'c'.repeat(64)), null);
  assert.equal(vault.findByDigest('gateway.device.', 'b'), null);
});
