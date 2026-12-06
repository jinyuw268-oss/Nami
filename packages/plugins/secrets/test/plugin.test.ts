import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { ImplOf, PluginContext } from '@product/contracts';
import { coreEventCatalog, type PointId, type SlotId } from '@product/protocol';
import { FakeClock, MemoryJournal, SeededIds, SeededRandom, fakeSecret, tempDir } from '@product/testkit';
import { secretsPlugin } from '../src/plugin.js';

function context(dataDir: string, bytesAsked: number[], accept = true): { ctx: PluginContext; provided: unknown[] } {
  const clock = new FakeClock(1_767_225_600_000);
  const ids = new SeededIds({ seed: 9, clock });
  const journal = new MemoryJournal({ clock, ids, catalog: coreEventCatalog, source: { plugin: 'builtin.secrets', version: '0.1.0' } });
  const provided: unknown[] = [];
  const unused = (what: string) => (): never => {
    throw new Error(`密钥库的 start 不该用 ${what}`);
  };
  const ctx: PluginContext = {
    self: { id: 'builtin.secrets', version: '0.1.0', trust: 'builtin' },
    dataDir,
    provide: <K extends SlotId | PointId>(target: K, impl: ImplOf<K>): boolean => {
      assert.equal(target, 'secrets');
      provided.push(impl);
      return accept;
    },
    slot: <K extends SlotId>(id: K): ImplOf<K> => {
      assert.equal(id, 'journal');
      const slots: { [S in SlotId]?: ImplOf<S> } = { journal };
      const impl = slots[id];
      if (impl === undefined) throw new Error(`没有 ${id}`);
      return impl;
    },
    points: unused('points'), onPointsChanged: unused('onPointsChanged'), remote: unused('remote'),
    log: { debug: () => undefined, info: () => undefined, warn: () => undefined, error: () => undefined },
    clock, random: new SeededRandom(1), ids,
    secureRandom: { bytes: (n) => { bytesAsked.push(n); return Uint8Array.from({ length: n }, (_, i) => (i * 31 + n) & 0xff); } },
  };
  return { ctx, provided };
}

test('02 5.4：清单只担任 secrets 位置、启动时要用 journal；start 用 ctx.secureRandom 生成主密钥、盐和 iv（Z-297）', async () => {
  const m = secretsPlugin.manifest;
  assert.deepEqual([m.id, m.contributes, m.requires, m.capabilities], ['builtin.secrets', [{ kind: 'slot', slot: 'secrets', version: 1 }], ['journal'], []]);
  const dataDir = tempDir('secrets-plugin');
  const asked: number[] = [];
  const { ctx, provided } = context(dataDir, asked);
  await secretsPlugin.start(ctx);
  assert.equal(provided.length, 1);
  const impl = provided[0] as ImplOf<'secrets'>;
  await impl.set('provider:deepseek', fakeSecret(), { kind: 'user' });
  assert.deepEqual(asked.sort((a, b) => a - b), [12, 16, 32]);
  assert.deepEqual(fs.readdirSync(path.join(dataDir, 'secrets')).sort(), ['master.key', 'vault.json']);
});

test('位置已经绑给别人时 provide 返回 false：start 照常结束，不抛错', async () => {
  const { ctx, provided } = context(tempDir('secrets-plugin-taken'), [], false);
  await secretsPlugin.start(ctx);
  assert.equal(provided.length, 1);
});
