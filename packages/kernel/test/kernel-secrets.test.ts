import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { JournalCore } from '@product/contracts';
import type { EventDraft, EventEnvelope } from '@product/protocol';
import { Kernel, KernelStartError } from '../src/index.js';
import { harness, kernelOptions, memorySecrets, secretsStub, stub } from './support.js';

const stopping: EventDraft = { type: 'service.stopping', provenance: 'observed', actor: { kind: 'system', module: 'x' }, scope: {}, data: { reason: 'user' } };

test('[Z-384] 执行记录和密钥库都有担任者之前，插件的写入先留在内存里，密钥库 provide 之后按先后写入', async () => {
  const calls: string[] = [];
  const h = harness(calls);
  let early: Promise<EventEnvelope[]> | undefined;
  let headBeforeProvide = -1;
  const secrets = secretsStub(calls, {
    start: (ctx) => {
      early = ctx.slot('journal').append([stopping]);
      headBeforeProvide = h.journal.head();
      ctx.provide('secrets', memorySecrets());
    },
  });
  // Photo B2 It's...builtin.journal: Take each time written secrets No location, no access (Section 6.5, Article 5).
  const strict = stub('test.memory-journal', calls, {
    contributes: [{ kind: 'slot', slot: 'journal', version: 1 }],
    start: (ctx) => {
      const core = h.journal;
      const guarded: JournalCore = {
        appendAs: async (source, drafts, opts) => {
          try {
            ctx.slot('secrets');
          } catch (error) {
            // Expected failure: Key Library not yet active, photo B2 Refuse writing.
            throw new Error(`密钥库没有担任者，拒绝写入：${error instanceof Error ? error.message : String(error)}`);
          }
          return core.appendAs(source, drafts, opts);
        },
        append: (drafts, opts) => core.append(drafts, opts), read: (q) => core.read(q), get: (seqs) => core.get(seqs), head: () => core.head(),
        view: () => core.view(), snapshot: (at) => core.snapshot(at), subscribe: (after, sink) => core.subscribe(after, sink), blobs: core.blobs,
        clearAll: (opts) => core.clearAll(opts),
      };
      ctx.provide('journal', guarded);
    },
  });
  const kernel = new Kernel(kernelOptions(h, [strict, secrets], { secrets: 'test.memory-secrets' }));
  await kernel.start();
  assert.equal(headBeforeProvide, 0);
  const written = await early;
  assert.deepEqual(written?.map((e) => [e.seq, e.source.plugin]), [[1, 'test.memory-secrets']]);
});

test('[Z-386] 密钥库位置没有在运行的担任者：拒绝启动（受保护位置，不降级），已启动的停下', async () => {
  const calls: string[] = [];
  const h = harness(calls);
  const missing = new Kernel(kernelOptions(h, [h.journalPlugin], {}, { secrets: false }));
  await assert.rejects(missing.start(), (error: unknown) => error instanceof KernelStartError && /密钥库/.test(error.message));
  assert.ok(calls.includes('stop test.memory-journal'));
  const silent = new Kernel(kernelOptions(harness([]), [h.journalPlugin, secretsStub([], { start: () => undefined })], { secrets: 'test.memory-secrets' }));
  await assert.rejects(silent.start(), (error: unknown) => error instanceof KernelStartError && /密钥库/.test(error.message));
});
