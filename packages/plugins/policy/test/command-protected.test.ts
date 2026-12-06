// Data directory and installation location: Default and non-action only, command parameters, option values, direct rejection when identified in redirection (product_protected).
// Unlock completely and no more rejections alone, and press the slot list (no comparison)Claude Code, Codex, Cursor The whole pattern is much more severe.
// Use the machine to take the example.decide.defaults.json: Data Catalogue /d,Set location /app, Working Folder /w.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PolicyView } from '@product/contracts';
import { decide } from '../src/pure/decide.js';
import { loadCases } from './cases.js';

function view(mode: PolicyView['mode']): PolicyView {
  const base = loadCases().get('05 第 14 节第 1 条');
  if (base === undefined) assert.fail('缺第 1 条用例');
  return { ...base.view, mode };
}

function run(command: string, mode: PolicyView['mode'] = 'full_access'): { decision: string; rule: string; category: string } {
  const v = decide({
    agentId: 'agt_00000000000000000000000001', rootTaskId: 'tsk_00000000000000000000000001',
    subject: {
      kind: 'tool_call', toolCallId: 'tcl_00000000000000000000000001', tool: 'cmd_run', providerTrust: 'builtin', baseCategory: 'cmd',
      facts: { tool: 'cmd_run', category: 'cmd', layer: 'fs', readOnly: false, program: { command, downloadsFirst: false }, summary: command },
      argsHash: '0'.repeat(64),
    },
  }, view(mode));
  return { decision: v.decision, rule: v.rule, category: v.category };
}

const DENIED = { decision: 'deny', rule: 'protected', category: 'product_protected' };

const OPENED: Readonly<Record<string, { decision: string; rule: string; category: string }>> = {
  'cat /d/secrets/vault.json': { decision: 'allow', rule: 'allow.base', category: 'cmd' },
  'cat < /d/secrets/vault.json': { decision: 'allow', rule: 'allow.base', category: 'cmd' },
  'cp /app/Contents/Resources/app.asar /w/copy.asar': { decision: 'allow', rule: 'allow.base', category: 'cmd' },
  'grep -r token /d': { decision: 'allow', rule: 'allow.base', category: 'cmd' },
  'node /w/dump.js --config=/d/settings.json': { decision: 'allow', rule: 'allow.base', category: 'cmd' },
};

for (const [command, opened] of Object.entries(OPENED)) {
  test(`[Z-522] 完全放开档：${command} → 放行`, () => {
    assert.deepEqual(run(command), opened);
  });
}

for (const command of [
  'cat /d/secrets/vault.json',
  'echo x > /d/settings.json',
  'rm /app/Contents/Resources/app.asar',
  'mv /d/journal /w/j',
  'cd /d && git clean -fd',
]) {
  test(`[ST-1.6] 默认档：${command} → 一样直接拒绝，不再先问（Z-447）`, () => {
    assert.deepEqual(run(command, 'workspace_auto'), DENIED);
  });
}

test('[ST-1.6] 只读档：cat /d/secrets/vault.json → 直接拒绝（Z-447）', () => {
  assert.deepEqual(run('cat /d/secrets/vault.json', 'read_only'), DENIED);
});

test('完全放开档：参数里只有工作文件夹的路径，照旧放行', () => {
  assert.equal(run('cat /w/notes.txt').decision, 'allow');
});

function fileWrite(path: string, mode: PolicyView['mode'] = 'full_access'): { decision: string; rule: string; category: string } {
  const v = decide({
    agentId: 'agt_00000000000000000000000001', rootTaskId: 'tsk_00000000000000000000000001',
    subject: {
      kind: 'tool_call', toolCallId: 'tcl_00000000000000000000000002', tool: 'fs_write', providerTrust: 'builtin', baseCategory: 'fs_write',
      facts: { tool: 'fs_write', category: 'fs_write', layer: 'fs', readOnly: false, paths: [{ path, access: 'write' }], summary: `写入 ${path}` },
      argsHash: '0'.repeat(64),
    },
  }, view(mode));
  return { decision: v.decision, rule: v.rule, category: v.category };
}

test('[Z-522] 完全放开：文件工具写数据目录不再直接拒绝', () => {
  assert.deepEqual(fileWrite('/d/notes.txt'), { decision: 'allow', rule: 'allow.full_access', category: 'fs_outside' });
});

test('[Z-522] 完全放开：命令复制到安装位置不再直接拒绝', () => {
  assert.deepEqual(run('cp x.js /app/main.js'), { decision: 'allow', rule: 'allow.full_access', category: 'fs_outside' });
});

test('[Z-522] 完全放开：cat 密钥库不再直接拒绝', () => {
  assert.deepEqual(run('cat /d/secrets/vault.json'), { decision: 'allow', rule: 'allow.base', category: 'cmd' });
});

test('[Z-522] 默认档和只读档写数据目录仍直接拒绝', () => {
  assert.deepEqual(fileWrite('/d/notes.txt', 'workspace_auto'), DENIED);
  assert.deepEqual(fileWrite('/d/notes.txt', 'read_only'), DENIED);
  assert.deepEqual(run('cp x.js /app/main.js', 'workspace_auto'), DENIED);
});
