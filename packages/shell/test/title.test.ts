import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ComponentEntry, ComponentsReport } from '@product/protocol';
import { windowTitle } from '../src/title.js';

function entry(over: Partial<ComponentEntry>): ComponentEntry {
  return { slot: 'policy', plugin: 'builtin.policy', version: '1.0.0', trust: 'trusted', builtin: true, protected: true, state: 'active', ...over } as ComponentEntry;
}
const report = (components: ComponentEntry[]): ComponentsReport => ({ components, assembly: { source: 'data_dir', revision: 1, drift: false } });

test('还没收到组件报告，或受保护位置都是自带的：标题就是产品名', () => {
  assert.equal(windowTitle('Product', undefined), 'Product');
  assert.equal(windowTitle('Product', report([entry({}), entry({ slot: 'runtime', protected: false, builtin: false })])), 'Product');
});

test('受保护位置由非自带部件担任：标识放最前面，写明是哪个位置', () => {
  const title = windowTitle('Product', report([entry({}), entry({ slot: 'sandbox', plugin: 'acme.box' as ComponentEntry['plugin'], builtin: false })]));
  assert.ok(title.startsWith('⚠ 非自带部件担任受保护位置：'));
  assert.match(title, /sandbox（acme\.box）/);
  assert.ok(title.endsWith(' — Product'));
  assert.doesNotMatch(title, /policy/);
});

test('很多个时标识截断，标题不会无限长', () => {
  const many = (['journal', 'secrets', 'policy', 'sandbox', 'gateway'] as const).map((slot) => entry({ slot, plugin: `vendor.${'x'.repeat(30)}` as ComponentEntry['plugin'], builtin: false }));
  assert.ok(windowTitle('Product', report(many)).length < 160);
});
