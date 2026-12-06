import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import type { PluginContext } from '@product/contracts';
import { parseJson, type ActorRef, type AssemblyStamp, type ConfirmedVia, type PluginAssemblyDriftData, type PluginId, type RecordedAssembly, type SlotId } from '@product/protocol';
import { FakeClock, MemoryJournal, SeededIds } from '@product/testkit';
import { ASSEMBLY_FILE, assemblySchema, Kernel, OwnerAdmin, type AdminAssembly, type ConfirmOutcome, type OwnerConfirmAsk } from '../src/index.js';
import { harness, kernelOptions, memorySecrets, stub } from './support.js';

const HASH = 'a'.repeat(64);
const COMMAND = 'cmd_01ARZ3NDEKTSV4RRFFQ69G5FAV';
const USER: ActorRef = { kind: 'user', commandId: COMMAND };
const BY = { actor: USER, commandId: COMMAND };
const DESKTOP = { scope: 'desktop' } as const;
const CONFIRM_ID = 'oc-1000-1';
const RECORDED: RecordedAssembly = { stamp: { assemblyRevision: 2, assemblyHash: HASH }, plugins: {}, slots: {} };
const DRIFT: PluginAssemblyDriftData = { file: { revision: 2, hash: HASH, source: 'data_dir' }, recorded: null, held: [{ slot: 'models', what: '由 builtin.other 担任' }] };

function fakeAssembly(opts: { drift?: PluginAssemblyDriftData | null; writable?: boolean } = {}) {
  let drift = opts.drift === undefined ? DRIFT : opts.drift;
  const replaced: [SlotId, string][] = [];
  const assembly: AdminAssembly = {
    drift: () => drift,
    recorded: () => RECORDED,
    release: () => { drift = null; },
    current: (slot) => ({ ref: { plugin: 'builtin.policy', version: '0.1.0', trust: 'builtin' }, protected: slot === 'policy', title: '审批与权限' }),
    candidate: (_slot, to) => (to === 'builtin.policy2' ? { plugin: to, version: '0.2.0', trust: 'builtin' } : undefined),
    writable: () => opts.writable ?? true,
    replace: (slot, to): AssemblyStamp => { replaced.push([slot, to]); return { assemblyRevision: 3, assemblyHash: HASH }; },
  };
  return { assembly, replaced, drift: () => drift };
}

function rig(answer: ConfirmOutcome['kind'], opts: { mode?: 'desktop' | 'standalone'; drift?: PluginAssemblyDriftData | null; writable?: boolean; running?: boolean } = {}) {
  const clock = new FakeClock(1_000);
  const journal = new MemoryJournal({ clock, ids: new SeededIds({ seed: 1, clock }) });
  const asks: OwnerConfirmAsk[] = [];
  const cleared: { actor: ActorRef; confirmedVia: ConfirmedVia }[] = [];
  const fake = fakeAssembly(opts);
  const admin = new OwnerAdmin({
    mode: opts.mode ?? 'desktop',
    confirm: async (ask) => { asks.push(ask); return { kind: answer, confirmId: CONFIRM_ID }; },
    journal,
    clearAll: async (req) => { cleared.push(req); return opts.running === true ? { ok: false, reason: 'root_tasks_running' } : { ok: true, removedSegments: 1 }; },
    assembly: fake.assembly,
  });
  const events = async () => {
    const all = [];
    for await (const event of journal.read({ afterSeq: 0, limit: 100 })) all.push(event);
    return all;
  };
  return { admin, asks, cleared, events, fake };
}

test('[P1-13] 管理操作：清空全部历史经本人确认（highest，带“没发起就点取消”），确认后调 clearAll，确认方式按运行模式', async () => {
  const { admin, asks, cleared, events } = rig('confirmed', { mode: 'standalone' });
  assert.deepEqual(await admin.execute({ kind: 'journal_clear_all' }, DESKTOP, BY), { ok: true });
  assert.equal(asks[0]?.level, 'highest');
  assert.match(asks[0]?.body.at(-1) ?? '', /没有在桌面窗口里发起这个操作，请点取消/);
  assert.deepEqual(cleared, [{ actor: USER, confirmedVia: 'terminal' }]);
  assert.deepEqual(await events(), []);
  const running = rig('confirmed', { running: true });
  assert.deepEqual(await running.admin.execute({ kind: 'journal_clear_all' }, DESKTOP, BY), { ok: false, reason: 'root_tasks_running' });
});

test('[P1-13] 管理操作：拒绝、过期写 service.owner_confirm_declined（confirmId 即请求的 id，Z-455；用途、发起者 user、corr 为 commandId）；busy、unavailable 不写事件', async () => {
  for (const [answer, reason] of [['declined', 'owner_declined'], ['expired', 'owner_confirm_expired']] as const) {
    const { admin, cleared, events } = rig(answer);
    assert.deepEqual(await admin.execute({ kind: 'journal_clear_all' }, DESKTOP, BY), { ok: false, reason });
    assert.deepEqual(cleared, []);
    const [event, ...rest] = await events();
    assert.deepEqual(rest, []);
    assert.equal(event?.type, 'service.owner_confirm_declined');
    assert.equal(event?.corr, COMMAND);
    assert.deepEqual(event?.data, { confirmId: CONFIRM_ID, purpose: 'journal_clear_all', title: '清空全部历史', decision: answer, via: 'shell_dialog', requestedBy: { kind: 'user' } });
  }
  for (const [answer, reason] of [['busy', 'owner_confirm_busy'], ['unavailable', 'owner_confirm_unavailable']] as const) {
    const { admin, events } = rig(answer);
    assert.deepEqual(await admin.execute({ kind: 'accept_assembly' }, DESKTOP, BY), { ok: false, reason });
    assert.deepEqual(await events(), []);
  }
  assert.deepEqual(await rig('confirmed').admin.execute({ kind: 'journal_clear_all' }, { scope: 'device' }, BY), { ok: false, reason: 'insufficient_scope' });
});

test('[P1-13] 管理操作：认可装配清单写 plugin.assembly_accepted 后放行扣留的；没有漂移不进入确认', async () => {
  const { admin, asks, events, fake } = rig('confirmed');
  assert.deepEqual(await admin.execute({ kind: 'accept_assembly' }, DESKTOP, BY), { ok: true });
  assert.ok(asks[0]?.body.some((line) => line.includes('models')));
  const [event] = await events();
  assert.equal(event?.type, 'plugin.assembly_accepted');
  assert.deepEqual(event?.data, { stamp: RECORDED.stamp, assembly: RECORDED, accepted: DRIFT.held, confirmedVia: 'shell_dialog' });
  assert.equal(fake.drift(), null);
  const none = rig('confirmed', { drift: null });
  assert.deepEqual(await none.admin.execute({ kind: 'accept_assembly' }, DESKTOP, BY), { ok: false, reason: 'assembly.no_drift' });
  assert.deepEqual(none.asks, []);
});

test('[P1-13] 管理操作：换受保护位置的担任者经确认（highest）后写回清单、写 plugin.slot_replaced（下次启动生效）', async () => {
  const { admin, asks, events, fake } = rig('confirmed');
  assert.deepEqual(await admin.execute({ kind: 'replace_slot', slot: 'policy', to: 'builtin.policy2' }, DESKTOP, BY), { ok: true });
  assert.equal(asks[0]?.level, 'highest');
  assert.deepEqual(fake.replaced, [['policy', 'builtin.policy2']]);
  const [event] = await events();
  assert.equal(event?.type, 'plugin.slot_replaced');
  assert.deepEqual(event?.data, {
    assemblyRevision: 3, assemblyHash: HASH, slot: 'policy', from: { plugin: 'builtin.policy', version: '0.1.0', trust: 'builtin' },
    to: { plugin: 'builtin.policy2', version: '0.2.0', trust: 'builtin' }, protected: true, effective: 'next_start', confirmedVia: 'shell_dialog',
  });
  const unknown = rig('confirmed');
  assert.deepEqual(await unknown.admin.execute({ kind: 'replace_slot', slot: 'policy', to: 'builtin.nope' }, DESKTOP, BY), { ok: false, reason: 'assembly.unknown_provider' });
  const readOnly = rig('confirmed', { writable: false });
  assert.deepEqual(await readOnly.admin.execute({ kind: 'replace_slot', slot: 'policy', to: 'builtin.policy2' }, DESKTOP, BY), { ok: false, reason: 'assembly.read_only' });
  assert.deepEqual([...unknown.asks, ...readOnly.asks], []);
});

test('[P1-13] 管理操作：内核接上自己的装配——认可漂移后不再标漂移；换受保护位置的担任者写回数据目录的 assembly.json', async () => {
  const calls: string[] = [];
  const h = harness(calls);
  const slot = (id: PluginId, s: SlotId, start?: (ctx: PluginContext) => void) => stub(id, calls, { contributes: [{ kind: 'slot', slot: s, version: 1 }], ...(start === undefined ? {} : { start }) });
  const plugins = [h.journalPlugin, slot('builtin.secrets', 'secrets', (ctx) => { ctx.provide('secrets', memorySecrets()); }), slot('builtin.policy', 'policy'), slot('test.policy-b', 'policy')];
  const base = kernelOptions(h, plugins, {}, { secrets: false });
  const kernel = new Kernel({ ...base, assembly: { ...base.assembly, source: 'data_dir' } });
  await kernel.start();
  assert.equal(kernel.components().assembly.drift, true);
  const admin = kernel.ownerAdmin({ mode: 'desktop', confirm: async () => ({ kind: 'confirmed', confirmId: CONFIRM_ID }) });
  assert.deepEqual(await admin.execute({ kind: 'accept_assembly' }, DESKTOP, BY), { ok: true });
  assert.equal(kernel.components().assembly.drift, false);
  assert.deepEqual(await admin.execute({ kind: 'replace_slot', slot: 'policy', to: 'test.policy-b' }, DESKTOP, BY), { ok: true });
  const written = parseJson(readFileSync(path.join(base.dataDir, ASSEMBLY_FILE), 'utf8'), assemblySchema);
  assert.deepEqual(written.ok ? [written.value.revision, written.value.slots.policy] : written, [2, 'test.policy-b']);
  const types = (await h.journal.get([1, 2])).map((e) => `${e.type}/${e.corr ?? ''}`);
  assert.deepEqual(types, [`plugin.assembly_accepted/${COMMAND}`, `plugin.slot_replaced/${COMMAND}`]);
  await kernel.stop();
});
