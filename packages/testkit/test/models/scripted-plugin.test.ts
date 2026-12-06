import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ModelProvider } from '@product/contracts';
import { testOnlyMarks } from '../../src/accept/test-only.js';
import { ScriptedModel, type ModelScript } from '../../src/models/scripted.js';
import { scriptedModelPlugin } from '../../src/models/scripted-plugin.js';

const SCRIPT: ModelScript = {
  format: 1, name: 'plugin', clock: { startAt: 0 }, ids: { seed: 5 },
  models: { m: { caps: { contextWindow: 8_000, maxOutput: 1_000, tools: false, images: false }, turns: [{ id: 't', reply: { text: 'ok' } }] } },
};

function context(accept: boolean): { ctx: never; provided: string[]; impls: ModelProvider[]; warns: string[] } {
  const provided: string[] = [];
  const impls: ModelProvider[] = [];
  const warns: string[] = [];
  const ctx = {
    provide: (point: string, impl: ModelProvider, id: string): boolean => { provided.push(`${point}/${id}`); impls.push(impl); return accept; },
    log: { warn: (m: string) => { warns.push(m); } },
  };
  return { ctx: ctx as never, provided, impls, warns };
}

test('03 14 第 6 条：test.scripted-model 把 ScriptedModel 登记在 model_provider 上（写法 test.scripted）；文件登记为测试专用', async () => {
  const plugin = scriptedModelPlugin(SCRIPT);
  assert.deepEqual([plugin.manifest.id, plugin.manifest.requires, plugin.manifest.contributes.map((c) => (c.kind === 'point' ? `${c.point}/${c.id}` : c.kind))],
    ['test.scripted-model', [], ['model_provider/test.scripted']]);
  const { ctx, provided, impls, warns } = context(true);
  await plugin.start(ctx);
  assert.deepEqual(provided, ['model_provider/test.scripted']);
  assert.ok(impls[0] instanceof ScriptedModel);
  assert.equal(plugin.model(), impls[0]);
  assert.deepEqual(warns, []);
  assert.ok(testOnlyMarks().includes('@@test-only@@/scripted-model'));
});

test('登记不上时记一行警告', async () => {
  const { ctx, warns } = context(false);
  await scriptedModelPlugin(SCRIPT).start(ctx);
  assert.equal(warns.length, 1);
});
