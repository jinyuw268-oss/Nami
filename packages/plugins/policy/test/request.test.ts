// Several of the requested system (05 Section 8.1): Group key, if you can remove by category, consequences by category.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ActionTarget } from '@product/protocol';
import { consequenceFor, groupKey } from '../src/pure/request.js';
import { asked, events, rig } from './rig.js';

const ROOT = 'tsk_00000000000000000000000001';

test('分组键：根任务、类别、对象用一个空格连；对象按 target 的写法，不是 JSON', () => {
  const cases: [ActionTarget, string][] = [
    [{ kind: 'path', path: '/w/out/a.txt', op: 'write' }, '/w/out/a.txt'],
    [{ kind: 'site', host: 'example.org', port: 443, scheme: 'https' }, 'example.org'],
    [{ kind: 'site', host: 'example.org', port: 8443, scheme: 'https' }, 'example.org:8443'],
    [{ kind: 'command', key: ['git', 'push', 'origin'], text: 'git push origin main' }, 'git push origin'],
    [{ kind: 'app', app: { id: 'com.apple.mail', name: '邮件' } }, 'com.apple.mail'],
    [{ kind: 'mcp', serverId: 'mcp_00000000000000000000000001', tool: 'create_issue' }, 'mcp_00000000000000000000000001/create_issue'],
    [{ kind: 'mcp', serverId: 'mcp_00000000000000000000000001' }, 'mcp_00000000000000000000000001'],
    [{ kind: 'outward', channel: 'browser', to: 'mail.example.com' }, 'mail.example.com'],
    [{ kind: 'none' }, '-'],
  ];
  for (const [target, object] of cases) assert.equal(groupKey(ROOT, 'fs_outside', target), `${ROOT} fs_outside ${object}`);
});

test('能否撤销按类别给，多项取最差的（no、unknown、partly、yes）', () => {
  const r = (...categories: Parameters<typeof consequenceFor>[1]) => consequenceFor('action', categories).reversible;
  assert.equal(r('mcp_connect'), 'yes');
  assert.equal(r('self_permission', 'mcp_connect'), 'yes');
  assert.equal(r('fs_delete'), 'partly');
  assert.equal(r('fs_delete', 'mcp_connect'), 'partly');
  assert.equal(r('site'), 'unknown');
  assert.equal(r('fs_delete', 'site'), 'unknown');
  assert.equal(r('publish', 'fs_delete'), 'no');
  assert.equal(consequenceFor('sandbox_denied', ['sandbox_escape']).reversible, 'no');
});

test('后果文案按类别固定：出沙箱、对外动作、丢弃改动', () => {
  assert.match(consequenceFor('sandbox_denied', ['sandbox_escape']).text, /整条在沙箱外运行一次/);
  assert.equal(consequenceFor('action', ['publish']).text, '会对外发出，对方会收到');
  assert.equal(consequenceFor('action', ['discard_changes']).text, '未提交的改动会丢失');
});

test('引擎写的请求用这几项', async () => {
  const r = rig();
  await asked(r, '05 第 14 节第 9 条');
  const [requested] = (await events(r.journal)).filter((e) => e.type === 'approval.requested');
  const data = requested?.data as { group: string; consequence: { reversible: string } };
  assert.equal(data.group, `${ROOT} publish git push origin`);
  assert.equal(data.consequence.reversible, 'no');
});
