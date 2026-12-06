import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError } from '@product/client';
import type { ModelSummary } from '@product/protocol';
import { flush, started } from './support/storeHarness.js';

// 07 Section 5.6: Display name of model models.list (ModelSummary.displayName; leave empty if not available, interface back to model identification.

const summary = (modelId: string, displayName: string): ModelSummary => ({
  ref: { providerId: 'deepseek', modelId }, displayName, providerName: 'DeepSeek', brand: 'deepseek', kind: 'cloud', ready: true, problems: [], images: null,
});

test('[E-01] 连上以后取一次 models.list，下一帧起快照里有它', async () => {
  const h = await started();
  assert.deepEqual(h.client.queried.filter((q) => q.name === 'models.list'), [{ name: 'models.list', params: {} }]);
  assert.deepEqual(h.store.getSnapshot().models, []);
});

test('[E-01] models.list 的结果进快照；refreshModels 再取一次', async () => {
  const h = await started();
  h.client.answer = (name) => (name === 'models.list' ? [summary('deepseek-v4', 'DeepSeek V4')] : []);
  await h.store.refreshModels();
  h.env.runFrame();
  assert.deepEqual(h.store.getSnapshot().models.map((m) => m.displayName), ['DeepSeek V4']);
});

test('[E-01] models.list 取不到（接口错误）：快照里还是空的，不抛、不当成故障', async () => {
  const h = await started();
  h.client.answer = () => { throw new ApiError({ code: 'forbidden', status: 403, message: '不许', retryable: false }); };
  await h.store.refreshModels();
  await flush();
  assert.deepEqual(h.store.getSnapshot().models, []);
  assert.equal(h.store.getSnapshot().fault, null);
});
