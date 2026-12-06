// I-18 Large-sized reference valid (01 §10, 6.4; 11 §6.2, 6.3): event blobs Columns all references, each reference exists when writing, and only then because blob.purged Disappear.
// Good record: twoCalls (Each article)call_started Two large sections of reference list and request, two calls for the same request) and large sections of content into a data catalogue blobs/The real file.
// Variable (%1)mutations/I-18.ts♪ I'm just gonna let you go ♪I-18 Reported, serial numbers accurate; clean-up (blob.purged It's not against the law to disappear after.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { EventEnvelope } from '@product/protocol';
import { discoverInvariants } from '../../replay-check/invariant.js';
import type { Mutation } from '../../replay-check/mutate.js';
import { runVerify } from '../../replay-check/verify.js';
import { sequence, twoCalls, WIRE, writeBlobs, type Item, type TestBlob } from './model-calls.js';
import { goodRecord, writeDataDir, writeExport } from './support.js';

const IDS = ['I-01', 'I-02', 'I-03', 'I-18', 'I-21'];
const SRC = new URL('../../replay-check/src/', import.meta.url);
const MAIN = fileURLToPath(new URL('../../replay-check/main.js', import.meta.url));
const checks = await discoverInvariants(fileURLToPath(new URL('invariants/', SRC)));

async function mutationsOf(): Promise<readonly Mutation[]> {
  const loaded = (await import(new URL('mutations/I-18.js', SRC).href)) as { mutations: readonly Mutation[] };
  return loaded.mutations;
}

function dataDirOf(events: readonly EventEnvelope[], blobs: readonly TestBlob[]): string {
  const dir = writeDataDir(events);
  writeBlobs(dir, blobs);
  return dir;
}

async function verify(dir: string, kind: 'data_dir' | 'export' = 'data_dir', selection = IDS) {
  return runVerify({ source: { kind, path: dir }, mode: 'final', selection }, checks);
}

async function violationSeqs(dir: string, kind: 'data_dir' | 'export' = 'data_dir'): Promise<number[]> {
  const report = await verify(dir, kind, ['I-18']);
  return report.invariants[0]?.violations.map((v) => v.seq) ?? [];
}

function purged(hash: string): Item {
  return { type: 'blob.purged', plugin: 'builtin.journal', actor: { kind: 'system', module: 'journal' }, scope: {}, data: { hash, reason: 'retention' } };
}

test('[I-18] 好记录：数据目录里引用的大块内容都在，I-02 等也过；命令行退出码 0', async () => {
  const { events, blobs } = twoCalls();
  const dir = dataDirOf(events, blobs);
  const report = await verify(dir);
  assert.deepEqual(report.invariants.map((i) => [i.id, i.status]), IDS.map((id) => [id, 'pass']));
  assert.equal(report.invariants.find((i) => i.id === 'I-18')?.checked, 6);
  const run = spawnSync(process.execPath, [MAIN, 'verify', '--data-dir', dir, '--invariants', 'I-18'], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout + run.stderr);
});

test('[I-18] 没有引用大块内容的记录：不适用，不算失败', async () => {
  const report = await verify(writeExport(goodRecord(5)), 'export', ['I-18']);
  assert.deepEqual(report.invariants.map((i) => [i.status, i.checked]), [['not_applicable', 0]]);
});

test('[I-18] 每个变异只报 I-18，序号准确；命令行退出码 1', async () => {
  const mutations = await mutationsOf();
  assert.ok(mutations.length >= 3, '引用不存在的摘要、data 里的引用没列进 blobs、同一摘要两个大小都要有');
  for (const mutation of mutations) {
    const { events, blobs } = twoCalls();
    const bad = mutation.apply(events);
    const dir = dataDirOf(bad.events, blobs);
    const report = await verify(dir);
    const failing = report.invariants.filter((i) => i.status !== 'pass');
    assert.deepEqual(failing.map((i) => i.id), ['I-18'], mutation.name);
    assert.deepEqual(failing[0]?.violations.map((v) => v.seq), [bad.at], mutation.name);
    const run = spawnSync(process.execPath, [MAIN, 'verify', '--data-dir', dir, '--invariants', IDS.join(',')], { encoding: 'utf8' });
    assert.equal(run.status, 1, mutation.name);
  }
});

test('[I-18] 清理之后消失的不算违规：最后一次引用之后有 blob.purged；清理之后又被引用而文件不在的，报在清理后的第一次引用上', async () => {
  const shared = WIRE;
  const { events, blobs } = twoCalls();
  const rest = blobs.filter((blob) => blob.ref.hash !== shared.ref.hash);
  const after = sequence([...events.map(toItem), purged(shared.ref.hash)]);
  assert.deepEqual(await violationSeqs(dataDirOf(after, rest)), []);

  const middle = sequence([...events.slice(0, 8).map(toItem), purged(shared.ref.hash), ...events.slice(8).map(toItem)]);
  assert.deepEqual(await violationSeqs(dataDirOf(middle, rest)), [10]);
});

test('[I-18] 文件在但大小与引用的 size 不符：报在第一次引用上；导出目录里文件没带（默认不导出大块内容）不报，带了而大小不符的照报', async () => {
  const { events, blobs } = twoCalls();
  const first = blobs[0];
  assert.ok(first);
  const dir = dataDirOf(events, blobs);
  const file = path.join(dir, 'blobs', 'sha256', first.ref.hash.slice(0, 2), first.ref.hash.slice(2, 4), first.ref.hash);
  fs.appendFileSync(file, 'x');
  assert.deepEqual(await violationSeqs(dir), [1]);

  assert.deepEqual(await violationSeqs(writeExport(events), 'export'), []);
  const exported = writeExport(events);
  writeBlobs(exported, blobs.slice(0, 1));
  assert.deepEqual(await violationSeqs(exported, 'export'), []);
  fs.appendFileSync(path.join(exported, 'blobs', 'sha256', first.ref.hash.slice(0, 2), first.ref.hash.slice(2, 4), first.ref.hash), 'x');
  assert.deepEqual(await violationSeqs(exported, 'export'), [1]);
});

function toItem(event: EventEnvelope): Item {
  return { type: event.type, data: event.data, actor: event.actor, scope: event.scope, plugin: event.source.plugin, ...(event.corr === undefined ? {} : { corr: event.corr }), ...(event.blobs === undefined ? {} : { blobs: event.blobs }) };
}
