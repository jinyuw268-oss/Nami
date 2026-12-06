// Script-up model.meta.sources Copy model.call_started;almost omitted without or empty arrays.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { coreEventCatalog } from '@product/protocol';
import { FakeClock } from '../../src/core/fake-clock.js';
import { MemoryJournal } from '../../src/core/memory-journal.js';
import { SeededIds } from '../../src/core/seeded.js';
import { FakeModelGateway } from '../../src/models/fake-gateway.js';
import type { ModelScript } from '../../src/models/scripted.js';

async function drive<T>(clock: FakeClock, pending: Promise<T>): Promise<T> {
  let settled = false;
  void Promise.allSettled([pending]).then(() => { settled = true; }); // It's only for the back-scraping cycle, the result and the error.return pending Hand it over.
  for (let i = 0; i < 40 && !settled; i += 1) await clock.advance(clock.nextDue() ?? 50);
  return pending;
}

test('[Z-540] 假模型照抄 sources；没有或空数组就省略字段', async () => {
  const clock = new FakeClock(0);
  const ids = new SeededIds({ seed: 3, clock });
  const journal = new MemoryJournal({
    clock, ids, catalog: coreEventCatalog, source: { plugin: 'test.fake-model', version: '0.1.0' }, modules: { 'test.fake-model': 'models' },
    projection: { projectionVersion: 'test', initial: () => ({}), apply: (state) => state },
  });
  const script: ModelScript = {
    format: 1, name: 's', clock: { startAt: 0 }, ids: { seed: 3 },
    models: { m: { caps: { contextWindow: 8_000, maxOutput: 1_000, tools: false, images: false }, turns: [{ id: 't1', reply: { text: '好' } }, { id: 't2', reply: { text: '好' } }] } },
  };
  const gateway = new FakeModelGateway({ journal, clock, ids, script });
  const manifest = await journal.blobs.put(new TextEncoder().encode('{}'), 'application/json');
  const sources = [{ kind: 'attachment' as const, label: '报错截图.png' }];
  const base = { purpose: 'step' as const, scope: {}, actor: { kind: 'user' as const }, manifest, includes: { instructions: [], messages: [], reports: [], notices: [] } };
  const out = await drive(clock, gateway.call({ model: gateway.ref('m'), messages: [], meta: { ...base, sources } }, { signal: new AbortController().signal }));
  assert.equal(out.ok, true);
  const events = [];
  for await (const event of journal.read({ afterSeq: 0 })) events.push(event);
  const started = events.find((event) => event.type === 'model.call_started');
  assert.deepEqual((started?.data as { sources?: unknown }).sources, sources);
  const again = await drive(clock, gateway.call({ model: gateway.ref('m'), messages: [], meta: { ...base, sources: [] } }, { signal: new AbortController().signal }));
  assert.equal(again.ok, true);
  const later = [];
  for await (const event of journal.read({ afterSeq: started?.seq ?? 0 })) later.push(event);
  const second = later.find((event) => event.type === 'model.call_started');
  assert.equal('sources' in (second?.data as object), false);
});
