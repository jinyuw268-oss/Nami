import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeMatcher, describeTarget, reversibleText, SCOPE_TEXT } from '../src/text/approval.js';

// Section 8.2: Scope is defined; object is to be covered (")github.com"and all its sub-domains"): The system describes the facts by the field of the event, no guess.

test('[E-01] 范围：只这一次、本次任务内（全队）、以后都；没有“只对这个 Agent”', () => {
  assert.deepEqual(SCOPE_TEXT, { once: '只这一次', task: '本次任务内（全队）', always: '以后都' });
});

test('[E-01] 对象：网站写清是不是含子域名和端口', () => {
  assert.equal(describeMatcher({ kind: 'site', rule: { host: 'github.com', subdomains: true } }), 'github.com 及其所有子域名');
  assert.equal(describeMatcher({ kind: 'site', rule: { host: 'github.com', subdomains: false } }), '这一个主机：github.com');
  assert.equal(describeMatcher({ kind: 'site', rule: { host: 'a.test', subdomains: false, ports: [8080, 9090] } }), '这一个主机：a.test（端口 8080、9090）');
  assert.equal(describeMatcher({ kind: 'any_site', channel: 'browser' }), '浏览器访问任何网站');
});

test('[E-01] 对象：路径、命令、软件、MCP 服务器、插件工具、对外动作', () => {
  assert.equal(describeMatcher({ kind: 'path', category: 'fs_outside', root: 'out/tmp/w', subtree: true, ops: ['read', 'write'] }), 'out/tmp/w 及其下所有内容（读、写）');
  assert.equal(describeMatcher({ kind: 'path', category: 'fs_delete', root: 'out/tmp/f.txt', subtree: false, ops: ['delete'] }), 'out/tmp/f.txt（删）');
  assert.equal(describeMatcher({ kind: 'command', category: 'fs_outside', key: ['git', 'status'] }), '命令：git status');
  assert.equal(describeMatcher({ kind: 'app', app: { id: 'x.y', name: '记事本' }, matchSigner: true }), '软件：记事本');
  assert.equal(describeMatcher({ kind: 'mcp', category: 'mcp_connect', serverId: 'mcp_0123456789ABCDEFGHJKMNPQRS' }), 'MCP 服务器 mcp_0123456789ABCDEFGHJKMNPQRS');
  assert.equal(describeMatcher({ kind: 'mcp', category: 'mcp_write', serverId: 'mcp_0123456789ABCDEFGHJKMNPQRS', tool: 'put' }), 'MCP 服务器 mcp_0123456789ABCDEFGHJKMNPQRS 的 put');
  assert.equal(describeMatcher({ kind: 'plugin_tool', providerId: 'ext.a', tool: 't' }), '插件 ext.a 的工具 t');
  assert.equal(describeMatcher({ kind: 'outward', category: 'send', channel: 'browser', to: 'a@b.test' }), '在浏览器里发送到 a@b.test');
});

test('[E-01] 目标：命令写全文，路径写动作加路径，网址写全，软件写名字', () => {
  assert.equal(describeTarget({ kind: 'command', key: ['python'], text: 'python stats.py' }), 'python stats.py');
  assert.equal(describeTarget({ kind: 'path', path: 'out/tmp/a', op: 'delete' }), '删除 out/tmp/a');
  assert.equal(describeTarget({ kind: 'site', host: 'a.test', port: 443, scheme: 'https' }), 'https://a.test:443');
  assert.equal(describeTarget({ kind: 'app', app: { id: 'x.y', name: '记事本' } }), '软件：记事本');
  assert.equal(describeTarget({ kind: 'none' }), '');
});

test('[E-01] 能否撤销：四种说法', () => {
  assert.deepEqual(['yes', 'partly', 'no', 'unknown'].map((v) => reversibleText(v === 'yes' || v === 'partly' || v === 'no' ? v : 'unknown')), ['可以撤销', '部分可以撤销', '不能撤销', '能否撤销不清楚']);
});
