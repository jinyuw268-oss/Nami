// replay-check diff-run (11) Section 6.1: Two times as opposed to the operation.strict Byte more regularized than each envelope JSON; normalized Use the frame of the scene to regularize and compare.
// Discrepancies exit code 1, print first difference serial number, event type, field path; no difference 0; incorrect parameters, source not readable 2.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { EventEnvelope } from '@product/protocol';
import { diffRuns } from '../../replay-check/diff-run.js';
import { loadRun, type LoadedRun } from '../../replay-check/sources.js';
import { makeTempDir } from '../support.js';
import { collabRecord } from './collab-record.js';
import { reseal, writeDataDir, writeExport } from './support.js';

const MAIN = fileURLToPath(new URL('../../replay-check/main.js', import.meta.url));
const K = 4;

function writeEventsFile(events: readonly EventEnvelope[]): string {
  const file = path.join(makeTempDir('events'), 'run.events.jsonl');
  fs.writeFileSync(file, events.map((e) => `${JSON.stringify(e)}\n`).join(''));
  return file;
}

function loaded(target: string): Extract<LoadedRun, { ok: true }> {
  const run = loadRun(target);
  assert.ok(run.ok, run.ok ? '' : run.message);
  return run;
}

/** I'm sorry.K The strip.data One more field, recalculate the back.hash. */
function changedAtK(events: readonly EventEnvelope[]): EventEnvelope[] {
  return reseal(events.map((e) => (e.seq === K ? { ...e, data: { ...(e.data as Record<string, unknown>), zz: 1 } } as EventEnvelope : e)));
}

/** Time is different only (hash Follow change: normalized The next one, like, strict It's different down there.*/
function shiftedTs(events: readonly EventEnvelope[]): EventEnvelope[] {
  return reseal(events.map((e) => ({ ...e, ts: e.ts + 500 })));
}

test('diff-run：同一份记录（数据目录对事件文件）两种级别都没有差别', async () => {
  const events = collabRecord();
  const a = loaded(writeDataDir(events));
  const b = loaded(writeEventsFile(events));
  assert.equal(await diffRuns(a, b, 'strict'), undefined);
  assert.equal(await diffRuns(a, b, 'normalized'), undefined);
});

test('diff-run strict：报第一处差别的序号、类型、字段路径', async () => {
  const events = collabRecord();
  const diff = await diffRuns(loaded(writeEventsFile(events)), loaded(writeEventsFile(changedAtK(events))), 'strict');
  assert.deepEqual({ seq: diff?.seq, type: diff?.type, path: diff?.path }, { seq: K, type: events[K - 1]?.type, path: 'data.zz' });
});

test('diff-run：只差时间和 hash 时 normalized 一样、strict 不一样', async () => {
  const events = collabRecord();
  const a = loaded(writeEventsFile(events));
  const b = loaded(writeEventsFile(shiftedTs(events)));
  assert.equal(await diffRuns(a, b, 'normalized'), undefined);
  const strict = await diffRuns(a, b, 'strict');
  assert.equal(strict?.seq, 1);
});

test('diff-run normalized：差别的序号按原记录报（规范化按 Agent 分组重排过）', async () => {
  const events = collabRecord();
  const diff = await diffRuns(loaded(writeDataDir(events)), loaded(writeDataDir(changedAtK(events))), 'normalized');
  assert.deepEqual({ seq: diff?.seq, type: diff?.type, path: diff?.path }, { seq: K, type: events[K - 1]?.type, path: 'data.zz' });
});

test('diff-run：一边短了，差别在多出的第一条', async () => {
  const events = collabRecord();
  const last = events.at(-1);
  const diff = await diffRuns(loaded(writeEventsFile(events)), loaded(writeEventsFile(events.slice(0, -1))), 'strict');
  assert.deepEqual({ seq: diff?.seq, type: diff?.type, path: diff?.path, right: diff?.right }, { seq: last?.seq, type: last?.type, path: '（整条）', right: '（没有）' });
});

test('diff-run 命令行：有差别退出码 1 并打印序号、类型、路径；没差别 0；参数不对、导出目录 2', () => {
  const events = collabRecord();
  const a = writeDataDir(events);
  const same = spawnSync(process.execPath, [MAIN, 'diff-run', a, writeEventsFile(events)], { encoding: 'utf8' });
  assert.equal(same.status, 0, same.stdout + same.stderr);
  assert.match(same.stdout, /^REPLAY-CHECK diff-run SAME level=strict /m);
  const changed = spawnSync(process.execPath, [MAIN, 'diff-run', a, writeDataDir(changedAtK(events)), '--level', 'normalized'], { encoding: 'utf8' });
  assert.equal(changed.status, 1, changed.stdout + changed.stderr);
  assert.match(changed.stdout, new RegExp(`^DIFF seq=${String(K)} type=${events[K - 1]?.type ?? ''} path=data\\.zz$`, 'm'));
  assert.match(changed.stdout, /^REPLAY-CHECK diff-run DIFFERENT level=normalized /m);
  for (const args of [['diff-run', a], ['diff-run', a, a, '--level', 'loose'], ['diff-run', a, writeExport(events)]]) {
    const bad = spawnSync(process.execPath, [MAIN, ...args], { encoding: 'utf8' });
    assert.equal(bad.status, 2, `${args.join(' ')}：${bad.stdout}${bad.stderr}`);
  }
});
