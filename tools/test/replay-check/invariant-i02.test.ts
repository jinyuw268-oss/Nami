// I-02 (01 Section 10; 11 Section 6.3): Re-check each item with the catalogue of events. The catalogue is now available only service/journal/blob and plugin Two clusters,
// The two sets of records are good; the core catalogue does not contain the type of link required, the "unfilled link" is first used in a type of kernel in Riga, and the other fields are combined and applied.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { CORE_EVENT_SPECS, createEventCatalog, defineEvents, integer, object, type EventEnvelope } from '@product/protocol';
import { discoverInvariants } from '../../replay-check/invariant.js';
import { loadRecord } from '../../replay-check/record.js';
import { catalogInvariant } from '../../replay-check/src/invariants/I-02.js';
import { mutations, mutationsFor } from '../../replay-check/src/mutations/I-02.js';
import { runVerify } from '../../replay-check/verify.js';
import { draft, reseal, writeExport } from './support.js';

const IDS = ['I-01', 'I-02', 'I-03', 'I-21'];
const checks = await discoverInvariants(fileURLToPath(new URL('../../replay-check/src/invariants/', import.meta.url)));
const system = { kind: 'system', module: 'test' } as const;

function serviceRecord(): EventEnvelope[] {
  const service = { plugin: 'builtin.service', version: '0.1.0' } as const;
  const journal = { plugin: 'builtin.journal', version: '0.1.0' } as const;
  return reseal([
    draft(1, { type: 'service.recovered', source: service, actor: system, scope: {}, data: { interrupted: [] } }),
    draft(2, { type: 'journal.retention_changed', source: journal, actor: system, scope: {}, cause: 1, data: { policy: { keyframes: { days: 7, maxBytes: 1 }, otherBlobs: { days: 30, maxBytes: 2 } } } }),
    draft(3, { type: 'service.stopping', source: service, actor: system, scope: {}, cause: 2, data: { reason: 'user' } }),
    draft(4, { type: 'service.stopping', source: service, actor: system, scope: {}, cause: 3, data: { reason: 'signal' } }),
  ]);
}

test('[I-02] 好记录：每条都合乎目录，I-02 通过', async () => {
  const report = await runVerify({ source: { kind: 'export', path: writeExport(serviceRecord()) }, mode: 'final', selection: IDS }, checks);
  assert.deepEqual(report.invariants.map((i) => [i.id, i.status]), IDS.map((id) => [id, 'pass']));
});

test('[I-02] 未知类型、不在名单里的产生者：各只报 I-02，序号准确', async () => {
  for (const mutation of mutations) {
    const bad = mutation.apply(serviceRecord());
    const report = await runVerify({ source: { kind: 'export', path: writeExport(bad.events) }, mode: 'final', selection: IDS }, checks);
    const failing = report.invariants.filter((i) => i.status !== 'pass');
    assert.deepEqual(failing.map((i) => i.id), ['I-02'], mutation.name);
    assert.deepEqual(failing[0]?.violations.map((v) => v.seq), [bad.at], mutation.name);
  }
});

test('[I-02] 缺必填关联：目录里有带必填关联的类型就能造，只报那一条', () => {
  const catalog = createEventCatalog('test', [
    ...CORE_EVENT_SPECS,
    ...defineEvents<{ 'testonly.scoped': { n: number } }>({
      'testonly.scoped': { owner: '01', producers: ['service'], scope: ['rootTaskId'], corr: 'optional', blobs: 'none', payload: object({ n: integer() }) },
    }),
  ]);
  const good = [...serviceRecord()];
  const last = good.at(-1);
  assert.ok(last);
  good.push({ ...draft(5, { type: 'testonly.scoped', source: last.source, actor: system, cause: 4, data: { n: 1 } }) });
  const sealed = reseal(good);
  const invariant = catalogInvariant(catalog);
  const load = (events: EventEnvelope[]) => {
    const loaded = loadRecord({ kind: 'export', path: writeExport(events) }, 'final');
    assert.ok(loaded.ok);
    return loaded.record;
  };
  assert.deepEqual(invariant.check(load(sealed))?.violations, []);
  const scoped = mutationsFor(catalog).find((m) => m.name === '缺必填关联');
  assert.ok(scoped);
  const bad = scoped.apply(sealed);
  assert.deepEqual(invariant.check(load(bad.events))?.violations.map((v) => [v.seq, v.message.includes('scope.rootTaskId')]), [[5, true]]);
  assert.throws(() => scoped.apply(serviceRecord()), /必填关联/);
});
