// replay-check Test: Make a record of the seals by the Hashi chain, and make it a catalogue of exported or data.out/tmp/I'm not sure if you're going to be able to do this.CR-15).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { eventHash, FactsFile, toRow } from '@product/journal';
import type { EventEnvelope } from '@product/protocol';
import { makeTempDir } from '../support.js';

export function draft(seq: number, extra: Partial<EventEnvelope> = {}): EventEnvelope {
  return {
    seq, id: `evt_${String(seq).padStart(26, '0')}`, ts: 1000 * seq, type: 'task.created', v: 1, provenance: 'observed',
    source: { plugin: 'builtin.orchestrator', version: '0.1.0' }, actor: { kind: 'system', module: 'test' },
    scope: { rootTaskId: `tsk_${'1'.padStart(26, '0')}` }, data: { n: seq }, hash: '', ...extra,
  };
}

/** Recalculate every article in order hash (Article 1 )prev). */
export function reseal(events: readonly EventEnvelope[], prev = ''): EventEnvelope[] {
  let last = prev;
  return events.map((event) => {
    const hash = eventHash(last, event);
    assert.ok(hash.ok, JSON.stringify(hash));
    last = hash.value;
    return { ...event, hash: hash.value };
  });
}

export function goodRecord(n = 5): EventEnvelope[] {
  return reseal(Array.from({ length: n }, (_, i) => draft(i + 1, i > 0 ? { cause: i } : {})));
}

/** 01 Section 9.3 runs One: a chain of events, prevHash Default empty string.*/
export function runOf(events: readonly EventEnvelope[], prevHash = ''): { seqRange: [number, number]; prevHash: string; lastHash: string } {
  return { seqRange: [events[0]?.seq ?? 0, events.at(-1)?.seq ?? 0], prevHash, lastHash: events.at(-1)?.hash ?? '' };
}

/** manifest Follow the five keys of 01 Section 9.3; default all events count a period, manifest. The default value for the key given in the box is replaced by the default value.*/
export function writeExport(events: readonly EventEnvelope[], manifest: Record<string, unknown> = {}): string {
  const dir = makeTempDir('export');
  const base = {
    catalogVersion: 'catalog@1', projectionVersion: 'projection@1', invariantsVersion: '4', rootTaskIds: [],
    runs: events.length === 0 ? [] : [runOf(events)],
  };
  fs.writeFileSync(path.join(dir, 'manifest.json'), `${JSON.stringify({ ...base, ...manifest }, null, 2)}\n`);
  fs.writeFileSync(path.join(dir, 'events.jsonl'), events.map((e) => `${JSON.stringify(e)}\n`).join(''));
  return dir;
}

export function writeDataDir(events: readonly EventEnvelope[]): string {
  const dir = makeTempDir('data');
  fs.mkdirSync(path.join(dir, 'journal'));
  const facts = FactsFile.create(path.join(dir, 'journal', 'journal-000001.db'), { firstSeq: 1 });
  assert.deepEqual(facts.insert(events.map(toRow)), { ok: true });
  facts.close();
  return dir;
}
