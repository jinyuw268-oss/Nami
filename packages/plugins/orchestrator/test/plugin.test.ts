// builtin.orchestrator 插件（02 第 5.1、5.4 节）：清单担任 orchestrator 位置；start 后 provide；ready 后开始调度，
// 内置提供者取 runtime 位置；recover 补写中断与暂停（01 第 9.1 节第 4 步）；stop 停下进行中的循环再补写。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PluginContext } from '@product/contracts';
import { createOrchestratorPlugin, type SoloOrchestrator } from '../src/index.js';
import { FakeRuntime, rig, settle, USER } from './rig.js';

async function context(): Promise<{ ctx: PluginContext; provided: { target: string; impl: unknown }[]; runtime: FakeRuntime; r: Awaited<ReturnType<typeof rig>> }> {
  const r = await rig(9);
  const runtime = new FakeRuntime();
  const provided: { target: string; impl: unknown }[] = [];
  const unused = (name: string) => () => { throw new Error(`测试里不该调 ${name}`); };
  const slots: Record<string, unknown> = {
    journal: r.journal, runtime,
    policy: {
      queue: { abort: () => Promise.resolve([]) },
      validateSites: () => ({ rules: [], problems: [] }),
      ceilingForNewAgent: (_lead: unknown, _root: unknown, layers: string[]) => (
        { maxMode: 'workspace_auto', layers, apps: 'any', mcpServers: 'any' }
      ),
    },
  };
  const ctx: PluginContext = {
    self: { id: 'builtin.orchestrator', version: '0.1.0', trust: 'builtin' }, dataDir: r.workspace,
    provide: (target, impl) => { provided.push({ target, impl }); return true; },
    slot: ((id: string) => slots[id] ?? unused(`slot(${id})`)()) as PluginContext['slot'],
    points: (() => []) as PluginContext['points'], onPointsChanged: unused('onPointsChanged'), remote: unused('remote'),
    log: { debug: () => undefined, info: () => undefined, warn: () => undefined, error: () => undefined },
    clock: r.clock, random: { next: () => 0.5 } as PluginContext['random'], secureRandom: { bytes: (n) => new Uint8Array(n) }, ids: r.ids,
  };
  return { ctx, provided, runtime, r };
}

test('[P1-18] builtin.orchestrator：担任 orchestrator；ready 后单独交代由 runtime 位置的做事循环接手；recover、stop 补写中断与暂停', async () => {
  const plugin = createOrchestratorPlugin();
  assert.equal(plugin.manifest.id, 'builtin.orchestrator');
  assert.deepEqual(plugin.manifest.contributes, [{ kind: 'slot', slot: 'orchestrator', version: 1 }]);
  const { ctx, provided, runtime, r } = await context();
  await plugin.start(ctx);
  assert.equal(provided[0]?.target, 'orchestrator');
  const orch = provided[0]?.impl as SoloOrchestrator;
  await plugin.ready?.();
  const taskId = r.ids.next('tsk');
  await orch.createRootTask({ taskId, request: '整理笔记', workspace: r.workspace, mode: { kind: 'solo', agentId: r.agentId } }, USER);
  await settle();
  assert.equal(runtime.runs.length, 1);
  assert.deepEqual((await plugin.recover?.(ctx))?.map((d) => d.type), ['task.paused', 'assignment.interrupted']);
  await plugin.stop?.('service_stopping');
  assert.deepEqual(runtime.last().calls, ['stop:service_stopping']);
  assert.equal(r.journal.view().tasks[taskId]?.root?.paused.value, 'interrupted');
});
