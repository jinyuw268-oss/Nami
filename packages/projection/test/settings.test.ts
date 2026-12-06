// The extrapolation rules set (01 Section 7.2, 08 Section 6.7) and four readings of the sandbox of the command: open I-04 Based on the tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commandSandboxSettings } from '../src/rules/settings.js';
import { run, type Step } from './support/usage.js';

const set = (key: string, value: unknown): Step => ['settings.changed', { key, value: value as never }];

test('settings.changed 把键的当前值推进 settings，带依据；同值再改不换依据；没改过的键不在里面', () => {
  const state = run([set('exec.netAllowAll', true), set('lan.port', 8080), set('exec.netAllowAll', true), set('exec.netAllowAll', false)]);
  assert.deepEqual(state.settings['exec.netAllowAll'], { value: false, since: 4_000, basis: [4] });
  assert.deepEqual(state.settings['lan.port'], { value: 8080, since: 2_000, basis: [2] });
  const same = run([set('exec.netAllowAll', true), set('exec.netAllowAll', true)]);
  assert.deepEqual(same.settings['exec.netAllowAll']?.basis, [1], '值没变，依据留在第一次');
  assert.deepEqual(run([]).settings, {});
});

test('命令沙箱四项：没改过取默认（空列表、false），改过读得到当前值', () => {
  assert.deepEqual(commandSandboxSettings(run([])), { denyRead: [], allowUnixSockets: [], allowLocalBinding: false, netAllowAll: false });
  const state = run([
    set('exec.denyRead', ['out/tmp/r1/secret']), set('exec.allowUnixSockets', ['out/tmp/r1/a.sock']), set('exec.allowLocalBinding', true), set('exec.netAllowAll', true),
    set('exec.denyRead', ['out/tmp/r1/secret', 'out/tmp/r1/other']),
  ]);
  assert.deepEqual(commandSandboxSettings(state), {
    denyRead: ['out/tmp/r1/secret', 'out/tmp/r1/other'], allowUnixSockets: ['out/tmp/r1/a.sock'], allowLocalBinding: true, netAllowAll: true,
  });
});

test('值的形状不对（坏数据）按默认值读，推算不抛错', () => {
  const state = run([set('exec.denyRead', 'not-a-list'), set('exec.netAllowAll', 'yes'), set('exec.allowUnixSockets', ['ok', 3])]);
  assert.deepEqual(commandSandboxSettings(state), { denyRead: [], allowUnixSockets: [], allowLocalBinding: false, netAllowAll: false });
});

test('没带 value 的 settings.changed（坏数据）跳过：不写值为 undefined 的键', () => {
  const state = run([set('exec.netAllowAll', true), ['settings.changed', { key: 'exec.netAllowAll' }], ['settings.changed', { key: 'lan.port' }]]);
  assert.deepEqual(state.settings, { 'exec.netAllowAll': { value: true, since: 1_000, basis: [1] } });
});
