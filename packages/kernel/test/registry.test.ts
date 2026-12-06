import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PluginManifest } from '@product/contracts';
import { POINT_IDS } from '@product/protocol';
import { checkBuiltinManifest, POINT_SPECS, SLOT_ORDER, SLOT_SPECS } from '../src/index.js';

function manifest(over: Partial<PluginManifest> = {}): PluginManifest {
  return {
    manifestVersion: 1, id: 'builtin.demo', version: '1.0.0', name: '示例', description: '测试用',
    engines: { host: '^1.0', protocol: [1] }, contributes: [], capabilities: [], ...over,
  };
}

test('位置顺序照 02 第 7.2 节：执行记录最先、本机接口最后，8 个位置各一次', () => {
  assert.deepEqual(SLOT_ORDER, ['journal', 'secrets', 'policy', 'sandbox', 'models', 'runtime', 'orchestrator', 'gateway']);
  assert.deepEqual(Object.keys(SLOT_SPECS).sort(), [...SLOT_ORDER].sort());
});

test('受保护的是执行记录、密钥库、审批与权限、沙箱、本机接口五个，都有被换后的后果文字（02 第 5.1、9.2 节）', () => {
  const protectedSlots = SLOT_ORDER.filter((slot) => SLOT_SPECS[slot].protected);
  assert.deepEqual(protectedSlots, ['journal', 'secrets', 'policy', 'sandbox', 'gateway']);
  for (const slot of protectedSlots) assert.ok((SLOT_SPECS[slot].consequence ?? '').length > 0, slot);
  for (const slot of SLOT_ORDER.filter((s) => !SLOT_SPECS[s].protected)) assert.equal(SLOT_SPECS[slot].consequence, undefined, slot);
});

test('默认担任者：沙箱由 builtin.exec 担任，其余是 builtin.<位置名>；阶段 1 都不能跨进程', () => {
  for (const slot of SLOT_ORDER) {
    const spec = SLOT_SPECS[slot];
    assert.equal(spec.id, slot);
    assert.equal(spec.defaultProvider, slot === 'sandbox' ? 'builtin.exec' : `builtin.${slot}`);
    assert.equal(spec.remote, null);
  }
});

test('扩展点表与 protocol 的 POINT_IDS 一致', () => {
  assert.deepEqual(Object.keys(POINT_SPECS).sort(), [...POINT_IDS].sort());
  for (const point of POINT_IDS) assert.equal(POINT_SPECS[point].id, point);
});

test('合格的内置清单与替身清单没有问题', () => {
  assert.deepEqual(checkBuiltinManifest(manifest({
    contributes: [{ kind: 'slot', slot: 'journal', version: 1 }, { kind: 'point', point: 'tool', id: 'fs_read', version: 1, title: '读文件' }],
    requires: ['secrets'],
  })), []);
  assert.deepEqual(checkBuiltinManifest(manifest({ id: 'test.fake-model', version: '0.1.0-rc.1' })), []);
});

test('标识不是 builtin. 或 test. 开头、写法不对，版本不是语义化版本，都报（02 第 2.1、2.4 节第 2 条）', () => {
  assert.match(checkBuiltinManifest(manifest({ id: 'com.example.crm' })).join('\n'), /标识/);
  assert.match(checkBuiltinManifest(manifest({ id: 'builtin.Demo' })).join('\n'), /标识/);
  assert.match(checkBuiltinManifest(manifest({ version: '1.0' })).join('\n'), /版本/);
});

test('贡献：版本不受支持、同一位置声明两次、扩展点贡献标识重复或写法不对，都报（02 第 2.4 节第 5 条）', () => {
  const problems = checkBuiltinManifest(manifest({
    contributes: [
      { kind: 'slot', slot: 'models', version: 2 },
      { kind: 'slot', slot: 'journal', version: 1 },
      { kind: 'slot', slot: 'journal', version: 1 },
      { kind: 'point', point: 'tool', id: 'a', version: 1, title: 'A' },
      { kind: 'point', point: 'tool', id: 'a', version: 1, title: 'A2' },
      { kind: 'point', point: 'tool', id: '9bad', version: 1, title: 'B' },
      { kind: 'point', point: 'tool', id: `x${'y'.repeat(64)}`, version: 1, title: 'C' },
    ],
  }));
  assert.equal(problems.length, 5, problems.join('\n'));
});

test('不认识的位置、扩展点、requires 里的位置也报（清单可能来自不经编译器的数据）', () => {
  const raw: unknown = { kind: 'slot', slot: 'ledger', version: 1 };
  const bogus = manifest();
  Reflect.set(bogus, 'contributes', [raw, { kind: 'point', point: 'widget', id: 'w', version: 1, title: 'W' }]);
  Reflect.set(bogus, 'requires', ['ledger']);
  assert.equal(checkBuiltinManifest(bogus).length, 3);
});
