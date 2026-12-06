import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exposedToolName, RuntimeToolRegistry } from '../src/index.js';
import { fakeTool, RecordingLog, TOOLSET_CTX } from './tools-support.js';

const names = (tools: { name: string }[]): string[] => tools.map((t) => t.name);

test('04 5.1：合并各提供者的工具；内置工具记为 builtin，按工具查得到提供者与原名', async () => {
  const reg = new RuntimeToolRegistry({ log: new RecordingLog() });
  reg.register({ id: 'fs', toolsFor: () => [fakeTool('fs_read'), fakeTool('fs_write')] });
  reg.register({ id: 'context', toolsFor: async () => [fakeTool('read_result')] });
  const tools = await reg.toolsetFor(TOOLSET_CTX);
  assert.deepEqual(names(tools), ['fs_read', 'fs_write', 'read_result']);
  const [first] = tools;
  assert.ok(first !== undefined);
  assert.deepEqual(reg.providerOf(first), { providerId: 'fs', trust: 'builtin', name: 'fs_read' });
  assert.equal(reg.providerOf(fakeTool('fs_read')), undefined);
});

test('04 5.1：同一个提供者标识登记两次是装配错误，直接抛出', () => {
  const reg = new RuntimeToolRegistry({ log: new RecordingLog() });
  reg.register({ id: 'fs', toolsFor: () => [] });
  assert.throws(() => reg.register({ id: 'fs', toolsFor: () => [] }), /fs/);
});

test('04 5.1：内置工具重名时拒绝后登记的那个并报错；保留前缀、不合 03 写法的名字不登记', async () => {
  const log = new RecordingLog();
  const reg = new RuntimeToolRegistry({ log });
  reg.register({ id: 'fs', toolsFor: () => [fakeTool('fs_read'), fakeTool('mcp__x'), fakeTool('ext__y'), fakeTool('Bad-Name')] });
  reg.register({ id: 'collab', toolsFor: () => [fakeTool('fs_read', { title: '后来的' }), fakeTool('ask')] });
  const tools = await reg.toolsetFor(TOOLSET_CTX);
  assert.deepEqual(names(tools), ['fs_read', 'ask']);
  assert.equal(tools[0]?.title, '假工具 fs_read');
  assert.equal(log.lines.filter((l) => l.level === 'error').length, 4);
  assert.deepEqual(log.lines.find((l) => l.msg.includes('重名'))?.fields, { providerId: 'collab', name: 'fs_read' });
});

test('04 5.1、8.3：对外名映射：转小写、不合规的换成下划线、不以字母开头加 m、超过 64 截断', () => {
  assert.equal(exposedToolName('ext', 'com.Example-CRM', 'find_contact'), 'ext__com_example_crm__find_contact');
  assert.equal(exposedToolName('mcp', '9srv', 'x'), 'mcp__9srv__x');
  assert.equal(exposedToolName('ext', 'p'.repeat(40), 't'.repeat(40)).length, 64);
  assert.ok(exposedToolName('ext', 'p'.repeat(40), 't').startsWith(`ext__${'p'.repeat(32)}__`));
});

test('04 5.1：第三方工具换成对外名、描述截到 2 KB；重名按（提供者，原名）的字典序加序号；thirdPartyTools 记最近一次', async () => {
  const log = new RecordingLog();
  const reg = new RuntimeToolRegistry({ log });
  assert.deepEqual(reg.thirdPartyTools('com.b'), []);
  reg.register({ id: 'com.b/main', toolsFor: () => [fakeTool('find', { description: '长'.repeat(1000) }), fakeTool('Bad Name')] }, { trust: 'trusted' });
  reg.register({ id: 'com.a/main', toolsFor: () => [fakeTool('find', { readOnly: false })] });
  const tools = await reg.toolsetFor(TOOLSET_CTX);
  assert.deepEqual(names(tools), ['ext__com_b__find', 'ext__com_a__find']);
  const b = tools[0];
  assert.ok(b !== undefined);
  assert.equal(new TextEncoder().encode(b.description).length <= 2048, true);
  assert.deepEqual(reg.providerOf(b), { providerId: 'com.b/main', trust: 'trusted', name: 'find' });
  const a = tools[1];
  assert.ok(a !== undefined);
  assert.equal(reg.providerOf(a)?.trust, 'third_party');
  assert.deepEqual(reg.thirdPartyTools('com.a'), [
    { providerId: 'com.a/main', exposedAs: 'ext__com_a__find', name: 'find', description: '说明 find', readOnlyClaimed: false },
  ]);
  assert.equal(log.lines.filter((l) => l.level === 'warn' && l.fields?.['name'] === 'Bad Name').length, 1);
  const same = new RuntimeToolRegistry({ log });
  same.register({ id: 'x.y/a', toolsFor: () => [fakeTool('t')] });
  same.register({ id: 'x.y/b', toolsFor: () => [fakeTool('t')] });
  assert.deepEqual(names(await same.toolsetFor(TOOLSET_CTX)), ['ext__x_y__t', 'ext__x_y__t_2']);
});
