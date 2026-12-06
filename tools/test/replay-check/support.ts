// replay-check 的测试用：造一份按哈希链盖好章的记录，写成导出目录或数据目录（都在 out/tmp/ 下，CR-15）。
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

/** 按顺序重算每条的 hash（第一条接 prev）。 */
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

/** 01 第 9.3 节 runs 的一项：这些事件连成的一段，prevHash 默认空串。 */
export function runOf(events: readonly EventEnvelope[], prevHash = ''): { seqRange: [number, number]; prevHash: string; lastHash: string } {
  return { seqRange: [events[0]?.seq ?? 0, events.at(-1)?.seq ?? 0], prevHash, lastHash: events.at(-1)?.hash ?? '' };
}

/** manifest 照 01 第 9.3 节的五个键；默认全部事件算一段，manifest 里给的键整个替换默认值。 */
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
