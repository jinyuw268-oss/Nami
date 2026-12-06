// replay-check recompute (11) Section 6.1; 1-8 for 12): from the record, from the beginning, -at-seq Push to a certain point, and output is standardized.JSON; read only.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createWorldProjection } from '@product/projection';
import { canonicalJson, json, parseJson, type EventEnvelope } from '@product/protocol';
import { recompute, stateText } from '../../replay-check/recompute.js';
import { loadRun } from '../../replay-check/sources.js';
import { makeTempDir } from '../support.js';
import { collabRecord } from './collab-record.js';
import { writeDataDir, writeExport } from './support.js';

const MAIN = fileURLToPath(new URL('../../replay-check/main.js', import.meta.url));

/** Contrast: derived.db Save a quickshot.JSON.stringify I'm guessing.undefined optional field (collabRecord Lee.model.call_failed I didn't.stage I'll take it as a no.*/
function folded(events: readonly EventEnvelope[]): string {
  const projection = createWorldProjection();
  const state = events.reduce((s, e) => projection.apply(s, e), projection.initial());
  const stored = parseJson(JSON.stringify(state), json());
  assert.ok(stored.ok);
  const text = canonicalJson(stored.value);
  assert.ok(text.ok);
  return text.value;
}

function writeEventsFile(events: readonly EventEnvelope[]): string {
  const file = path.join(makeTempDir('events'), 'run.events.jsonl');
  fs.writeFileSync(file, events.map((e) => `${JSON.stringify(e)}\n`).join(''));
  return file;
}

/** Read-only Open WAL The library of the mode, SQLite You'll build it yourself.wal,-shm (verify Same reader used) does not count; bytes of library files are not changed.*/
function listing(dir: string): string[] {
  const names = fs.readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((name) => !/-(wal|shm)$/.test(name)).sort();
  return names.map((name) => {
    const file = path.join(dir, name);
    return fs.statSync(file).isFile() ? `${name} ${createHash('sha256').update(fs.readFileSync(file)).digest('hex')}` : name;
  });
}

test('[1-8] recompute 用 projection 的推算从头推到末条，输出规范化 JSON', () => {
  const events = collabRecord();
  const result = recompute(events);
  assert.ok(result.ok, result.ok ? '' : result.message);
  assert.equal(result.headSeq, events.at(-1)?.seq);
  assert.equal(result.text, folded(events));
  const projection = createWorldProjection();
  const live = stateText(events.reduce((s, e) => projection.apply(s, e), projection.initial()));
  assert.deepEqual(live, { ok: true, value: result.text });
});

test('[1-8] --at-seq 推到指定序号为止；只在后面追加的记录推到同一个 N，逐字节相同', () => {
  const events = collabRecord();
  const n = 6;
  const before = recompute(events.slice(0, n), { atSeq: n });
  const after = recompute(events, { atSeq: n });
  assert.ok(before.ok && after.ok);
  assert.equal(after.headSeq, n);
  assert.equal(after.text, folded(events.slice(0, n)));
  assert.equal(before.text, after.text);
  const zero = recompute(events, { atSeq: 0 });
  assert.ok(zero.ok);
  assert.equal(zero.text, folded([]));
});

test('[1-8] --at-seq 超过记录末条是出错，不拿较短的状态冒充', () => {
  const events = collabRecord();
  const last = events.at(-1)?.seq ?? 0;
  const result = recompute(events, { atSeq: last + 1 });
  assert.equal(result.ok, false);
  assert.match(result.ok ? '' : result.message, new RegExp(`末条是第 ${String(last)} 条`));
});

test('[1-8] 来源：数据目录（只读读取器）和事件文件（一行一个信封）读出同样的事件；导出目录等阶段 9', () => {
  const events = collabRecord();
  const fromDir = loadRun(writeDataDir(events));
  assert.ok(fromDir.ok, fromDir.ok ? '' : fromDir.message);
  assert.equal(fromDir.source.kind, 'data_dir');
  assert.deepEqual(fromDir.events, events);
  const fromFile = loadRun(writeEventsFile(events));
  assert.ok(fromFile.ok, fromFile.ok ? '' : fromFile.message);
  assert.equal(fromFile.source.kind, 'events_file');
  assert.deepEqual(fromFile.events, events);
  const fromExport = loadRun(writeExport(events));
  assert.equal(fromExport.ok, false);
  assert.match(fromExport.ok ? '' : fromExport.message, /导出目录.*阶段 9/);
  const nothing = loadRun(makeTempDir('empty'));
  assert.equal(nothing.ok, false);
});

test('[1-8] 命令行：不给 --out 打到标准输出，给了写文件；不写数据目录；参数不对、来源读不了退出码 2', () => {
  const events = collabRecord();
  const dir = writeDataDir(events);
  const files = listing(dir);
  const stdout = spawnSync(process.execPath, [MAIN, 'recompute', dir, '--at-seq', '6'], { encoding: 'utf8' });
  assert.equal(stdout.status, 0, stdout.stderr);
  assert.equal(stdout.stdout, `${folded(events.slice(0, 6))}\n`);
  assert.deepEqual(listing(dir), files);

  const out = path.join(makeTempDir('out'), 'state.json');
  const toFile = spawnSync(process.execPath, [MAIN, 'recompute', writeEventsFile(events), '--out', out], { encoding: 'utf8' });
  assert.equal(toFile.status, 0, toFile.stderr);
  assert.equal(fs.readFileSync(out, 'utf8'), `${folded(events)}\n`);
  assert.match(toFile.stdout, new RegExp(`^REPLAY-CHECK recompute OK headSeq=${String(events.at(-1)?.seq)} `, 'm'));

  for (const args of [['recompute'], ['recompute', dir, '--at-seq', 'x'], ['recompute', dir, '--at-seq', '999'], ['recompute', writeExport(events)]]) {
    const bad = spawnSync(process.execPath, [MAIN, ...args], { encoding: 'utf8' });
    assert.equal(bad.status, 2, `${args.join(' ')}：${bad.stdout}${bad.stderr}`);
  }
});
