// Inline Plugins builtin.policy (02 Section 5.1, 5.4): taking the position of "approval and authority"; de-advertising the remaining writings at the time of commencement from the record back to the approval status and at the time of restart
// (cause Pointed from kernel service.started); Agent The ceiling for the root mission is read from the extrapolation; the extension point is taken from the proxy.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Contributed, ImplOf, PluginContext, PolicyEngine, Reviewer } from '@product/contracts';
import { coreEventCatalog, type AgentCreatedData, type PointId, type SlotId } from '@product/protocol';
import { createWorldProjection, type WorldState } from '@product/projection';
import { FakeClock, MemoryJournal, SeededIds, SeededRandom } from '@product/testkit';
import { createPolicyPlugin } from '../src/index.js';
import { CASES, DESKTOP, input } from './rig.js';

const isEngine = (x: unknown): x is PolicyEngine => typeof x === 'object' && x !== null && 'judge' in x && 'queue' in x;

const VIEW = (() => {
  const view = CASES.get('05 第 14 节第 2 条')?.view;
  assert.ok(view);
  return view;
})();
const AGENT: AgentCreatedData = {
  agentId: 'agt_00000000000000000000000077', name: '整理员', role: { title: '整理员', duties: '整理文件' },
  modelRef: { providerId: 'fake', modelId: 'm' }, avatarRef: 'builtin.default', avatarPinned: false, origin: 'custom',
  layers: ['fs'], skills: 'all', mcpServers: [], providerId: 'builtin',
  permissionCeiling: VIEW.ceiling,
};

function context(reviewers: Contributed<Reviewer>[] = []) {
  const clock = new FakeClock();
  const ids = new SeededIds({ seed: 21, clock });
  const journal = new MemoryJournal<WorldState>({
    clock, ids, catalog: coreEventCatalog, source: { plugin: 'builtin.policy', version: '0.1.0' }, projection: createWorldProjection(),
  });
  const provided: PolicyEngine[] = [];
  const ctx: PluginContext = {
    self: { id: 'builtin.policy', version: '0.1.0', trust: 'builtin' }, dataDir: '/nonexistent',
    provide: <K extends SlotId | PointId>(target: K, impl: ImplOf<K>): boolean => {
      assert.equal(target, 'policy');
      if (isEngine(impl)) provided.push(impl);
      return true;
    },
    slot: <K extends SlotId>(id: K): ImplOf<K> => {
      const slots: { [S in SlotId]?: ImplOf<S> } = { journal };
      const impl = slots[id];
      if (impl === undefined) throw new Error(`审批的 start 不该用 ${id}`);
      return impl;
    },
    points: <K extends PointId>(id: K): readonly Contributed<ImplOf<K>>[] => {
      const all: { [P in PointId]?: readonly Contributed<ImplOf<P>>[] } = { reviewer: reviewers };
      return all[id] ?? [];
    },
    onPointsChanged: () => () => undefined,
    remote: () => null,
    log: { debug: () => undefined, info: () => undefined, warn: () => undefined, error: () => undefined },
    clock, random: new SeededRandom(21), ids, secureRandom: { bytes: (n) => new Uint8Array(n) },
  };
  return { ctx, journal, provided };
}

function plugin() {
  const { mode: _m, ceiling: _c, grants: _g, onceApprovals: _o, settings: _s, ...base } = VIEW;
  return createPolicyPlugin({ base: () => base });
}

const engineOf = (provided: PolicyEngine[]): PolicyEngine => {
  const [engine] = provided;
  assert.ok(engine !== undefined);
  return engine;
};

test('清单只担任 policy 位置，启动时要用 journal；start 交出引擎', async () => {
  const p = plugin();
  assert.equal(p.manifest.id, 'builtin.policy');
  assert.deepEqual(p.manifest.requires, ['journal']);
  assert.deepEqual(p.manifest.contributes, [{ kind: 'slot', slot: 'policy', version: 1 }]);
  const { ctx, provided } = context();
  await p.start(ctx);
  assert.equal(provided.length, 1);
  assert.equal(typeof engineOf(provided).queue.answer, 'function');
});

test('Agent 的上限从推算里的 AgentSpec 读；推算里没有这个 Agent 是程序缺陷', async () => {
  const p = plugin();
  const { ctx, journal, provided } = context();
  await journal.appendAs({ plugin: 'builtin.orchestrator', version: '0.0.0' }, [{
    type: 'agent.created', provenance: 'observed', actor: { kind: 'user' }, scope: { agentId: AGENT.agentId }, data: AGENT,
  }]);
  await p.start(ctx);
  assert.deepEqual(engineOf(provided).ceilingFor(AGENT.agentId), AGENT.permissionCeiling);
  assert.throws(() => engineOf(provided).ceilingFor('agt_00000000000000000000000078'), /不认识的 Agent/);
});

test('重启：新实例启动时推回还在等的审批，recover 补写作废（不写 cause，由内核指向 service.started）', async () => {
  const { ctx, journal, provided } = context();
  await journal.appendAs({ plugin: 'builtin.orchestrator', version: '0.0.0' }, [{
    type: 'agent.created', provenance: 'observed', actor: { kind: 'user' }, scope: { agentId: AGENT.agentId }, data: AGENT,
  }]);
  await plugin().start(ctx);
  const judged = await engineOf(provided).judge({ ...input('05 第 14 节第 14 条'), agentId: AGENT.agentId });
  assert.ok(judged.approvalId !== undefined);
  const after = plugin();
  await after.start(ctx);
  const drafts = await after.recover?.(ctx);
  assert.deepEqual(drafts?.map((d) => [d.type, Object(d.data).approvalId, Object(d.data).abortReason, d.cause]), [['approval.resolved', judged.approvalId, 'service_restart', undefined]]);
});

test('代审用时从扩展点取：有担任者时可审的请求交代审', async () => {
  const hang: Reviewer = { id: 'fake-reviewer', review: () => new Promise(() => undefined) };
  const { ctx, journal, provided } = context([{ plugin: 'test.reviewer', id: 'r', title: '假代审', trust: 'builtin', meta: null, impl: hang }]);
  await journal.appendAs({ plugin: 'builtin.orchestrator', version: '0.0.0' }, [{
    type: 'agent.created', provenance: 'observed', actor: { kind: 'user' }, scope: { agentId: AGENT.agentId }, data: AGENT,
  }]);
  await plugin().start(ctx);
  await engineOf(provided).admin.updateSettings({ reviewer: { enabled: true } }, DESKTOP);
  const judged = await engineOf(provided).judge({ ...input('05 第 14 节第 14 条'), agentId: AGENT.agentId });
  const routes: unknown[] = [];
  for await (const e of journal.read({})) if (e.type === 'approval.requested') routes.push(Object(e.data).route);
  assert.ok(judged.approvalId !== undefined);
  assert.deepEqual(routes, ['reviewer']);
});
