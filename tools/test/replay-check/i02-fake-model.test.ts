// 1-notes The model access is replaced by test.fake-model... when writing seal Press the assembly module table to recognize it as models
// Offline I-02 We must replace it with the same generator.I-02 By a real non-catalogue generator still fails.
import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { notes } from '../../scenarios/1-notes.js';
import { Scenario } from '../../scenarios/harness.js';
import { discoverInvariants } from '../../replay-check/invariant.js';
import { loadRecord } from '../../replay-check/record.js';
import { mutations } from '../../replay-check/src/mutations/I-02.js';
import { runVerify } from '../../replay-check/verify.js';
import { writeExport } from './support.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const checks = await discoverInvariants(fileURLToPath(new URL('../../replay-check/src/invariants/', import.meta.url)));

test('[I-02][Z-519] 1-notes 加 fake-model 装配：替身按 models 认，I-02 通过；不在目录里的产生者仍然失败', async () => {
  const s = await Scenario.open({ root: ROOT, script: '1-notes', fakeModel: true });
  try {
    const { events } = await notes(s);
    assert.ok(events.some((e) => e.type === 'task.completed'), `1-notes 没完成：${events.slice(-8).map((e) => e.type).join(', ')}`);
    assert.ok(events.some((e) => e.type === 'model.call_started' && e.source.plugin === 'test.fake-model'), '模型事件应来自 test.fake-model');
    await s.stop();
    const good = await runVerify({ source: { kind: 'data_dir', path: s.dirs.data }, mode: 'final', selection: ['I-02'] }, checks);
    const passed = good.invariants.find((i) => i.id === 'I-02');
    assert.equal(passed?.status, 'pass', JSON.stringify(passed?.violations.slice(0, 4)));

    const loaded = loadRecord({ kind: 'data_dir', path: s.dirs.data }, 'final');
    assert.equal(loaded.ok, true);
    if (!loaded.ok) return;
    const mutation = mutations.find((m) => m.name === '不在名单里的产生者');
    assert.ok(mutation);
    const bad = mutation.apply(loaded.record.events);
    const failed = await runVerify({ source: { kind: 'export', path: writeExport(bad.events) }, mode: 'final', selection: ['I-02'] }, checks);
    const i02 = failed.invariants.find((i) => i.id === 'I-02');
    assert.equal(i02?.status, 'fail');
    assert.deepEqual(i02?.violations.map((v) => v.seq), [bad.at]);
  } finally {
    await s.close();
  }
});
