import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { applyFuses, fuseMismatches, frameworkBinary, readFuseStates, type FuseStates } from '../../package/fuses.js';
import { makeTempDir } from '../support.js';

// Electron Melting-space tag in official documents (@)electron/fuses Internal, no export.
const SENTINEL = 'dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX';
const ON = 0x31;
const OFF = 0x30;
const REMOVED = 0x72;

// Press Electron The format is a "frame binary": prefix, sentinel bytes, bits, 1 byte per bit, suffix.
function synthetic(dir: string, wire: readonly number[], options: { version?: number; sentinels?: number } = {}): string {
  const block = Buffer.concat([Buffer.from(SENTINEL), Buffer.from([options.version ?? 1, wire.length]), Buffer.from(wire)]);
  const parts = [Buffer.from('PREFIX-bytes-'), block];
  for (let i = 1; i < (options.sentinels ?? 1); i++) parts.push(Buffer.from('-mid-'), block);
  parts.push(Buffer.from('-SUFFIX-bytes'));
  const file = path.join(dir, 'Electron Framework');
  fs.writeFileSync(file, Buffer.concat(parts));
  return file;
}

// Press @electron/fuses 2.1.3 Order (in FuseV1Options): RunAsNode, EnableCookieEncryption, EnableNodeOptionsEnvironmentVariable, EnableNodeCliInspectArguments,
// EnableEmbeddedAsarIntegrityValidation、OnlyLoadAppFromAsar、LoadBrowserProcessSpecificV8Snapshot、GrantFileProtocolExtraPrivileges、WasmTrapHandlers。
const ELECTRON_DEFAULT = [ON, OFF, ON, ON, OFF, OFF, OFF, ON, ON];

test('readFuseStates 按名字读出每一位的状态', async () => {
  const file = synthetic(makeTempDir('read'), [ON, OFF, ON, ON, OFF, OFF, REMOVED, ON, ON]);
  const result = await readFuseStates(file);
  assert.ok(result.ok, result.ok ? '' : result.reason);
  assert.deepEqual(result.states, {
    RunAsNode: 'enabled',
    EnableCookieEncryption: 'disabled',
    EnableNodeOptionsEnvironmentVariable: 'enabled',
    EnableNodeCliInspectArguments: 'enabled',
    EnableEmbeddedAsarIntegrityValidation: 'disabled',
    OnlyLoadAppFromAsar: 'disabled',
    LoadBrowserProcessSpecificV8Snapshot: 'removed',
    GrantFileProtocolExtraPrivileges: 'enabled',
    WasmTrapHandlers: 'enabled',
  });
});

test('applyFuses 只改要求的位，其余位和前后的字节不动，并读回核对', async () => {
  const dir = makeTempDir('apply');
  const file = synthetic(dir, ELECTRON_DEFAULT);
  const before = fs.readFileSync(file);
  const result = await applyFuses(file, { RunAsNode: false, EnableNodeOptionsEnvironmentVariable: false, EnableNodeCliInspectArguments: true });
  assert.ok(result.ok, result.ok ? '' : result.reason);
  const after = fs.readFileSync(file);
  assert.equal(after.length, before.length);
  const wireAt = before.indexOf(Buffer.from(SENTINEL)) + SENTINEL.length + 2;
  const changed = [...after.keys()].filter((i) => after[i] !== before[i]);
  assert.deepEqual(changed, [wireAt + 0, wireAt + 2]);
  assert.equal(after[wireAt + 0], OFF);
  assert.equal(after[wireAt + 2], OFF);
  assert.equal(after[wireAt + 3], ON);
  assert.equal(result.before['RunAsNode'], 'enabled');
  assert.equal(result.after['RunAsNode'], 'disabled');
  assert.equal(result.after['EnableCookieEncryption'], 'disabled');
});

test('applyFuses 能把关着的位打开', async () => {
  const file = synthetic(makeTempDir('open'), [OFF, OFF, OFF, OFF, OFF, OFF, OFF, OFF, OFF]);
  const result = await applyFuses(file, { EnableNodeCliInspectArguments: true });
  assert.ok(result.ok);
  assert.equal(result.after['EnableNodeCliInspectArguments'], 'enabled');
  assert.equal(result.after['RunAsNode'], 'disabled');
});

test('applyFuses：要改的位在这份 Electron 里已移除，报错且不改任何字节', async () => {
  const file = synthetic(makeTempDir('removed'), [ON, OFF, ON, REMOVED, OFF, OFF, OFF, ON, ON]);
  const before = fs.readFileSync(file);
  const result = await applyFuses(file, { RunAsNode: false, EnableNodeCliInspectArguments: true });
  assert.equal(result.ok, false);
  assert.match(result.ok ? '' : result.reason, /EnableNodeCliInspectArguments.*移除/);
  assert.deepEqual(fs.readFileSync(file), before);
});

test('applyFuses：位数比已知的少（旧版 Electron），报错不改', async () => {
  const file = synthetic(makeTempDir('short'), [ON, OFF, ON, ON]);
  const before = fs.readFileSync(file);
  const result = await applyFuses(file, { RunAsNode: false });
  assert.equal(result.ok, false);
  assert.match(result.ok ? '' : result.reason, /9/);
  assert.deepEqual(fs.readFileSync(file), before);
});

test('applyFuses：版本号不是 1，报错不改', async () => {
  const file = synthetic(makeTempDir('version'), ELECTRON_DEFAULT, { version: 2 });
  const before = fs.readFileSync(file);
  const result = await applyFuses(file, { RunAsNode: false });
  assert.equal(result.ok, false);
  assert.match(result.ok ? '' : result.reason, /版本/);
  assert.deepEqual(fs.readFileSync(file), before);
});

test('applyFuses：不认识的熔断位名，报错不改', async () => {
  const file = synthetic(makeTempDir('unknown'), ELECTRON_DEFAULT);
  const before = fs.readFileSync(file);
  const result = await applyFuses(file, { NoSuchFuse: true });
  assert.equal(result.ok, false);
  assert.match(result.ok ? '' : result.reason, /NoSuchFuse/);
  assert.deepEqual(fs.readFileSync(file), before);
});

test('文件里没有 sentinel：读和改都报问题，不抛异常', async () => {
  const dir = makeTempDir('nosentinel');
  const file = path.join(dir, 'Electron Framework');
  fs.writeFileSync(file, 'just some bytes');
  const read = await readFuseStates(file);
  assert.equal(read.ok, false);
  const write = await applyFuses(file, { RunAsNode: false });
  assert.equal(write.ok, false);
});

test('fuseMismatches 逐位列出不符的，没列的位不比', () => {
  const actual: FuseStates = { RunAsNode: 'disabled', EnableNodeCliInspectArguments: 'enabled', WasmTrapHandlers: 'removed' };
  assert.deepEqual(fuseMismatches(actual, { RunAsNode: false, EnableNodeCliInspectArguments: true }), []);
  assert.deepEqual(fuseMismatches(actual, { RunAsNode: true, EnableNodeCliInspectArguments: false }), [
    { name: 'RunAsNode', expected: 'enabled', actual: 'disabled' },
    { name: 'EnableNodeCliInspectArguments', expected: 'disabled', actual: 'enabled' },
  ]);
  assert.deepEqual(fuseMismatches(actual, { OnlyLoadAppFromAsar: false }), [{ name: 'OnlyLoadAppFromAsar', expected: 'disabled', actual: 'missing' }]);
});

test('frameworkBinary：.app 目录对应框架里的二进制', () => {
  assert.equal(frameworkBinary('/x/Product.app'), '/x/Product.app/Contents/Frameworks/Electron Framework.framework/Electron Framework');
});
