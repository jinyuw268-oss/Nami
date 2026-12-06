import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fakeSecret, tempDir } from '@product/testkit';
import { fingerprint, masterKeyIdOf, openEntry, sealEntry } from '../src/seal.js';
import { atomicWrite, ensurePrivateDir, loosePermissions, parseVaultFile, serializeVaultFile } from '../src/vault-file.js';

const KEY = Uint8Array.from({ length: 32 }, (_, i) => i + 1);
const OTHER_KEY = Uint8Array.from({ length: 32 }, (_, i) => 200 - i);
const IV = Uint8Array.from({ length: 12 }, (_, i) => 0xa0 + i);

test('03 9.4：AES-256-GCM 加密后能解回原值；iv、data、tag 都是 base64，密文里看不到原文', () => {
  const value = fakeSecret('model-key');
  const sealed = sealEntry(KEY, 'provider:deepseek', value, IV);
  assert.equal(Buffer.from(sealed.iv, 'base64').length, 12);
  assert.equal(Buffer.from(sealed.tag, 'base64').length, 16);
  assert.ok(!sealed.data.includes(value) && !Buffer.from(sealed.data, 'base64').toString('utf8').includes(value));
  assert.deepEqual(openEntry(KEY, 'provider:deepseek', sealed), { ok: true, value });
});

test('解不开就返回失败、不抛错：换了主密钥、改了密文、把条目挪到别的密钥位（密钥位是附加认证数据）', () => {
  const sealed = sealEntry(KEY, 'provider:deepseek', fakeSecret(), IV);
  assert.equal(openEntry(OTHER_KEY, 'provider:deepseek', sealed).ok, false);
  const data = Buffer.from(sealed.data, 'base64');
  data[0] = (data[0] ?? 0) ^ 1;
  assert.equal(openEntry(KEY, 'provider:deepseek', { ...sealed, data: data.toString('base64') }).ok, false);
  assert.equal(openEntry(KEY, 'provider:openai', sealed).ok, false);
});

test('03 9.3：指纹是带盐的 HMAC-SHA256 取前 8 个十六进制字符；同值同盐相同，换盐就不同', () => {
  const value = fakeSecret();
  const salt = Uint8Array.from({ length: 16 }, () => 7);
  const print = fingerprint(salt, value);
  assert.match(print, /^[0-9a-f]{8}$/);
  assert.equal(fingerprint(salt, value), print);
  assert.notEqual(fingerprint(Uint8Array.from({ length: 16 }, () => 8), value), print);
});

test('03 9.6：masterKeyId 是 16 个十六进制字符（在 8 至 32 之间），同一把主密钥得到同一个', () => {
  assert.match(masterKeyIdOf(KEY), /^[0-9a-f]{16}$/);
  assert.equal(masterKeyIdOf(KEY), masterKeyIdOf(Uint8Array.from(KEY)));
  assert.notEqual(masterKeyIdOf(KEY), masterKeyIdOf(OTHER_KEY));
});

test('03 9.4：vault.json 的形状 { v: 1, masterKeyId, salt, entries }，写出再读回不变；形状不对报问题、不抛错', () => {
  const file = { v: 1 as const, masterKeyId: masterKeyIdOf(KEY), salt: Buffer.from('salt-salt-salt-1').toString('base64'),
    entries: { 'provider:deepseek': { ...sealEntry(KEY, 'provider:deepseek', fakeSecret(), IV), setAt: 1_767_225_600_000 } } };
  const text = serializeVaultFile(file);
  assert.deepEqual(parseVaultFile(text), { ok: true, value: file });
  assert.equal(parseVaultFile('{"v":2}').ok, false);
  assert.equal(parseVaultFile('not json').ok, false);
  assert.equal(parseVaultFile(text.replace('"v": 1', '"v": 1, "extra": true')).ok, false);
});

test('03 9.4：目录建成 700、文件写成 600；先写临时文件再改名，目录里不留临时文件，改写覆盖旧内容', () => {
  const dir = path.join(tempDir('secrets-file'), 'secrets');
  ensurePrivateDir(dir);
  assert.equal(fs.statSync(dir).mode & 0o777, 0o700);
  const file = path.join(dir, 'vault.json');
  atomicWrite(file, Buffer.from('first\n'));
  atomicWrite(file, Buffer.from('second\n'));
  assert.equal(fs.readFileSync(file, 'utf8'), 'second\n');
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.deepEqual(fs.readdirSync(dir), ['vault.json']);
});

test('权限检查：组或其他人有任何权限就报出来（只报，不擅自改）；只有本人可读写不报', () => {
  const dir = path.join(tempDir('secrets-perm'), 'secrets');
  ensurePrivateDir(dir);
  const file = path.join(dir, 'master.key');
  atomicWrite(file, KEY);
  assert.deepEqual(loosePermissions([dir, file]), []);
  fs.chmodSync(file, 0o644);
  fs.chmodSync(dir, 0o755);
  assert.deepEqual(loosePermissions([dir, file]).map((p) => path.basename(p)), ['secrets', 'master.key']);
  assert.equal(fs.statSync(file).mode & 0o777, 0o644);
});
