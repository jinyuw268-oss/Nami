import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { GatewayHost, HostOutcome, UserActor } from '@product/contracts';
import type { JsonValue, ModelRef, PermissionCeiling, SecretSlot } from '@product/protocol';
import {
  CONTRACT_CATALOG, CONTRACT_MODULES, CONTRACT_PROJECTION, CONTRACT_SOURCE, FakeClock, FakeModelGateway, MemoryJournal, noted, SeededIds,
} from '@product/testkit';
import { scratchBusy, scratchCommands } from '../src/host/scratch-routes.js';
import { createHost, type HostAdmin, type HostDialogs, type HostOrchestrator, type HostPolicy, type HostSecrets, type HostWiring } from '../src/index.js';

const USER: UserActor = { kind: 'user' };
const EMPTY_SCRIPT = { format: 1 as const, name: 'host', clock: { startAt: 1_000 }, ids: { seed: 1 }, models: {} };

function memorySecrets(): HostSecrets & { readonly values: Map<SecretSlot, string> } {
  const values = new Map<SecretSlot, string>();
  return {
    values,
    set: async (slot, value) => { values.set(slot, value); return { fingerprint: `fp-${String(value.length)}` }; },
    remove: async (slot) => { values.delete(slot); },
    status: async () => [...values.keys()].map((slot) => ({ slot, setAt: 1_000, fingerprint: 'fp' })),
    health: () => ({ usable: true, masterKeySource: 'local_file', protectedByOs: false }),
  };
}

function policyError(code: string, details?: Record<string, JsonValue>): Error {
  return Object.assign(new Error(code), { name: 'PolicyError', code, details });
}

function fakePolicy() {
  const calls: JsonValue[] = [];
  let failWith: Error | undefined;
  const policy: HostPolicy = {
    queue: { answer: async (approvalId, answer) => { calls.push(['answer', approvalId, answer.kind]); if (failWith !== undefined) throw failWith; } },
    admin: {
      setMode: async (to) => { calls.push(['setMode', to]); if (failWith !== undefined) throw failWith; },
      addGrant: async (grant) => { calls.push(['addGrant', grant.kind, grant.scope]); if (failWith !== undefined) throw failWith; return 'grt_01ARZ3NDEKTSV4RRFFQ69G5FAV'; },
      revokeGrant: async (grantId) => { calls.push(['revokeGrant', grantId]); if (failWith !== undefined) throw failWith; },
      updateSettings: async (changes) => { calls.push(['updateSettings', Object.keys(changes).sort().join(',')]); if (failWith !== undefined) throw failWith; },
    },
    previewPlan: () => { throw new Error('这条假的不预览方案'); },
  };
  return { policy, calls, failNext: (error: Error | undefined) => { failWith = error; } };
}

function rig(opts: {
  models?: boolean; policy?: HostPolicy; orchestrator?: HostOrchestrator; admin?: HostAdmin; dialogs?: HostDialogs; checkWorkspace?: HostWiring['checkWorkspace'];
  scratch?: HostWiring['scratch'];
} = {}) {
  const clock = new FakeClock(1_000);
  const ids = new SeededIds({ seed: 1, clock });
  const journal = new MemoryJournal({ clock, ids, catalog: CONTRACT_CATALOG, projection: CONTRACT_PROJECTION, source: CONTRACT_SOURCE, modules: CONTRACT_MODULES });
  const secrets = memorySecrets();
  const modelJournal = new MemoryJournal({ clock, ids });
  const models = opts.models === true ? new FakeModelGateway({ journal: modelJournal, clock, ids, script: EMPTY_SCRIPT }) : undefined;
  let stops = 0;
  const background: { label: string; outcome: Promise<string> }[] = [];
  const stopping = new AbortController();
  const wiring: HostWiring = {
    components: () => ({ components: [], assembly: { source: 'data_dir', revision: 1, drift: false } }),
    info: () => ({ version: '0.1.0', apiVersion: 1, mode: 'standalone', startedAt: 1_000, projectionVersion: 'p@1', catalogVersion: '1', transports: ['sse', 'poll'] }),
    stop: () => { stops += 1; },
    secrets: () => secrets,
    models: () => models,
    policy: () => opts.policy,
    orchestrator: () => opts.orchestrator,
    admin: () => opts.admin,
    dialogs: () => opts.dialogs ?? { pickFolder: async () => ({ kind: 'unavailable' }) },
    background: (label, run) => {
      background.push({ label, outcome: run(stopping.signal).then(() => 'done', (error: unknown) => (error instanceof Error ? error.message : String(error))) });
    },
    checkWorkspace: (path, world) => opts.checkWorkspace?.(path, world) ?? { ok: true, real: path },
    ...(opts.scratch === undefined ? {} : { scratch: opts.scratch }),
  };
  return { host: createHost(journal, wiring), journal, modelJournal, secrets, models, background, stopping, stops: () => stops };
}

function value<T>(outcome: HostOutcome<T>): T {
  assert.ok(outcome.ok, JSON.stringify(outcome));
  return outcome.value;
}

function code(outcome: HostOutcome<unknown>): string {
  assert.equal(outcome.ok, false);
  return outcome.ok ? '' : outcome.rejection.code;
}

const query = (host: GatewayHost, name: string, params: Record<string, JsonValue> = {}) => host.query(name, params, USER);
const command = (host: GatewayHost, name: string, params: Record<string, JsonValue> = {}) => host.command(name, params, USER);

test('[P1-13] 宿主：没接上的路由回 service.not_wired；service.info 带执行记录末尾；service.stop 走停止路径', async () => {
  const { host, journal, stops } = rig();
  await journal.append([noted(1)]);
  assert.equal(code(await query(host, 'team.list')), 'service.not_wired');
  assert.equal(code(await command(host, 'task.create', { title: 'x' })), 'service.not_wired');
  assert.deepEqual(value(await query(host, 'service.info')), {
    version: '0.1.0', apiVersion: 1, mode: 'standalone', startedAt: 1_000, projectionVersion: 'p@1', catalogVersion: '1', transports: ['sse', 'poll'], headSeq: 1,
  });
  assert.equal(code(await command(host, 'service.stop', { reason: 'shell' })), 'service.invalid_params');
  assert.equal(stops(), 0);
  assert.deepEqual(value(await command(host, 'service.stop', { reason: 'user' })), { status: 'accepted' });
  assert.equal(stops(), 1);
});

test('[P1-13] 宿主：events.list 分页、排除类型、按序号取；snapshot.get 原样给执行记录的快照', async () => {
  const { host, journal } = rig();
  await journal.append([noted(1), noted(2), noted(3)]);
  const seqsOf = (page: JsonValue): JsonValue => (page !== null && typeof page === 'object' && 'events' in page && Array.isArray(page.events)
    ? page.events.map((e) => (e !== null && typeof e === 'object' && 'seq' in e ? e.seq : null)) : null);
  const first = value(await query(host, 'events.list', { limit: 2 }));
  assert.deepEqual(seqsOf(first), [1, 2]);
  assert.equal(typeof first === 'object' && first !== null && 'nextAfterSeq' in first ? first.nextAfterSeq : null, 2);
  const rest = value(await query(host, 'events.list', { afterSeq: 2 }));
  assert.deepEqual(rest, { events: [(await journal.get([3]))[0] ?? null], headSeq: 3 });
  assert.deepEqual(seqsOf(value(await query(host, 'events.list', { excludeTypes: ['contract.noted'] }))), []);
  assert.deepEqual(seqsOf(value(await query(host, 'events.list', { seqs: [1, 3] }))), [1, 3]);
  assert.equal(code(await query(host, 'events.list', { limit: 0 })), 'events.invalid_params');
  assert.equal(value(await query(host, 'snapshot.get')) !== null, true);
});

test('[P1-13] 宿主：密钥只写不读，手机设备令牌的位置界面不能改', async () => {
  const { host, secrets } = rig();
  assert.deepEqual(value(await command(host, 'secret.set', { slot: 'provider:deepseek', value: 'sk-test' })), { status: 'applied', data: { fingerprint: 'fp-7' } });
  assert.equal(secrets.values.get('provider:deepseek'), 'sk-test');
  const status = value(await query(host, 'secrets.status'));
  assert.equal(JSON.stringify(status).includes('sk-test'), false);
  assert.deepEqual(status, { slots: [{ slot: 'provider:deepseek', setAt: 1_000, fingerprint: 'fp' }], health: { usable: true, masterKeySource: 'local_file', protectedByOs: false } });
  assert.equal(code(await command(host, 'secret.set', { slot: 'gateway.device.dev_01ARZ3NDEKTSV4RRFFQ69G5FAV', value: 'x' })), 'secrets.reserved_slot');
  assert.equal(code(await command(host, 'secret.set', { slot: 'nope', value: 'x' })), 'secrets.invalid_params');
  assert.deepEqual(value(await command(host, 'secret.remove', { slot: 'provider:deepseek' })), { status: 'applied' });
  assert.equal(secrets.values.size, 0);
});

test('[P1-13] 宿主：models 位置没有担任者时模型的路由回 not_wired，有了就接到 ModelAdmin', async () => {
  assert.equal(code(await command(rig().host, 'models.setDefault', { modelRef: null })), 'service.not_wired');
  assert.equal(code(await query(rig().host, 'models.list')), 'service.not_wired');
  const { host, modelJournal } = rig({ models: true });
  assert.deepEqual(value(await query(host, 'models.list')), []);
  assert.deepEqual(value(await command(host, 'models.setDefault', { modelRef: { providerId: 'fake', modelId: 'm1' } })), { status: 'applied' });
  assert.equal(modelJournal.head(), 1);
  assert.equal(code(await command(host, 'models.setDefault', { modelRef: 'm1' })), 'models.invalid_params');
  assert.deepEqual(value(await command(host, 'budget.set', { rootTaskId: 'tsk_01ARZ3NDEKTSV4RRFFQ69G5FAV', budget: 'unlimited' })), { status: 'applied' });
  assert.equal(code(await command(host, 'provider.save', { providerId: 'fake' })), 'models.invalid_params');
});

test('[P1-13][Z-485] 宿主：provider.test 收下就回 202，连接测试在后台跑，不等它做完；后台出错只记下来，不变成请求的结果', async () => {
  const { host, models, background } = rig({ models: true });
  assert.ok(models !== undefined);
  let release: (() => void) | undefined;
  const asked: JsonValue[] = [];
  Object.assign(models, {
    testConnection: (ref: ModelRef) => {
      asked.push([ref.providerId, ref.modelId]);
      return new Promise<void>((resolve) => { release = resolve; });
    },
  });
  let answered: JsonValue = null;
  const pending = command(host, 'provider.test', { providerId: 'fake', modelId: 'm1' }).then((outcome) => { answered = value(outcome); });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(answered, { status: 'accepted' }, '连接测试还没做完就该回 202，结果靠 provider.connection_tested');
  assert.deepEqual(asked, [['fake', 'm1']]);
  release?.();
  await pending;
  Object.assign(models, { testConnection: () => Promise.reject(new Error('服务商没回话')) });
  assert.deepEqual(value(await command(host, 'provider.test', { providerId: 'fake', modelId: 'm1' })), { status: 'accepted' });
  assert.deepEqual(await Promise.all(background.map((b) => b.outcome)), ['done', '服务商没回话']);
  assert.deepEqual(background.map((b) => b.label), ['连接测试', '连接测试']);
  assert.equal(code(await command(host, 'provider.test', { providerId: 'fake' })), 'models.invalid_params');
  assert.equal(background.length, 2);
});

test('[P1-13][Z-485] 宿主：连接测试把停服务的信号传给 testConnection，取消不写成请求失败', async () => {
  const { host, models, background, stopping } = rig({ models: true });
  assert.ok(models !== undefined);
  const seen: AbortSignal[] = [];
  Object.assign(models, {
    testConnection: (_ref: ModelRef, _actor: unknown, opts?: { signal: AbortSignal }) => {
      if (opts === undefined) throw new Error('没把停服务的信号传进来');
      seen.push(opts.signal);
      return Promise.resolve({ cancelled: true });
    },
  });
  assert.deepEqual(value(await command(host, 'provider.test', { providerId: 'fake', modelId: 'm1' })), { status: 'accepted' });
  assert.deepEqual(seen, [stopping.signal]);
  assert.deepEqual(await Promise.all(background.map((b) => b.outcome)), ['done']);
});

test('[P1-13][Z-478] 宿主：task.resume 交给编排；intervention.stop 的目标是整个任务', async () => {
  const taskId = 'tsk_01ARZ3NDEKTSV4RRFFQ69G5FAV';
  const calls: JsonValue[] = [];
  const never = (): Promise<never> => Promise.reject(new Error('这条用例只调 resume 和 stop'));
  const orchestrator: HostOrchestrator = {
    createRootTask: never, updateAgent: never, addInstruction: never, answer: never,
    stop: async (target) => { calls.push(['stop', target]); },
    pause: never, resume: async (id) => { calls.push(['resume', id]); }, retry: never, reassign: never, cancelTask: never,
    confirmPlan: never, revisePlan: never, discardPlan: never,
  };
  const { host } = rig({ orchestrator });
  assert.deepEqual(value(await command(host, 'task.resume', { rootTaskId: taskId })), { status: 'applied' });
  assert.deepEqual(value(await command(host, 'intervention.stop', { target: { kind: 'root', rootTaskId: taskId } })), { status: 'applied' });
  assert.deepEqual(calls, [['resume', taskId], ['stop', { kind: 'root', rootTaskId: taskId }]]);
});

test('[Z-534] 宿主：task.reassign 交给 Orchestrator.reassign', async () => {
  const taskId = 'tsk_01ARZ3NDEKTSV4RRFFQ69G5FAV';
  const fromAgentId = 'agt_01ARZ3NDEKTSV4RRFFQ69G5FAV';
  const to = 'agt_01ARZ3NDEKTSV4RRFFQ69G5FB2';
  const calls: JsonValue[] = [];
  const never = (): Promise<never> => Promise.reject(new Error('这条用例只调 reassign'));
  const orchestrator: HostOrchestrator = {
    createRootTask: never, updateAgent: never, addInstruction: never, answer: never,
    stop: never, pause: never, resume: never, retry: never, cancelTask: never,
    reassign: async (input) => { calls.push([input.taskId, input.fromAgentId, input.carryOver]); return null; },
    confirmPlan: never, revisePlan: never, discardPlan: never,
  };
  const { host } = rig({ orchestrator });
  assert.deepEqual(value(await command(host, 'task.reassign', { taskId, fromAgentId, to, carryOver: 'none' })), { status: 'applied' });
  assert.deepEqual(calls, [[taskId, fromAgentId, 'none']]);
  assert.equal(code(await command(host, 'task.reassign', { taskId, fromAgentId, carryOver: 'none' })), 'task.invalid_params');
});

test('[P1-13][Z-456] 宿主：catalog.providers 原样交出 ModelAdmin.catalogProviders() 给的预置服务商', async () => {
  const { host, models } = rig({ models: true });
  assert.ok(models !== undefined);
  assert.deepEqual(value(await query(host, 'catalog.providers')), []);
  const offer = {
    providerId: 'deepseek', displayName: 'DeepSeek', kind: 'cloud', brand: 'deepseek', auth: 'api_key', keyHelpUrl: 'https://platform.deepseek.com/api_keys',
    secretSlot: 'provider:deepseek', wireFormats: ['anthropic'], configured: false, template: { providerId: 'deepseek' }, models: [{ modelId: 'deepseek-flash', displayName: 'Flash', images: true }],
  };
  Object.assign(models, { catalogProviders: () => Promise.resolve([offer]) });
  assert.deepEqual(value(await query(host, 'catalog.providers')), [offer]);
});

test('[P1-13][ST-1.6][Z-486] 宿主：task.create 先查工作文件夹，不合格回 422 task.invalid（details.reason 是原因码），不交给协作编排', async () => {
  const created: string[] = [];
  const never = (): Promise<never> => Promise.reject(new Error('这条用例只调 createRootTask'));
  const orchestrator: HostOrchestrator = {
    createRootTask: async (input) => { created.push(input.workspace); return input.taskId; },
    updateAgent: never, addInstruction: never, answer: never, stop: never, pause: never, resume: never, retry: never, reassign: never, cancelTask: never,
    confirmPlan: never, revisePlan: never, discardPlan: never,
  };
  const { host } = rig({ orchestrator, checkWorkspace: (path) => (path === '/w' ? { ok: true, real: '/w' } : { ok: false, reason: 'app_bundle' }) });
  const create = (workspace: string) => ({ taskId: 'tsk_01ARZ3NDEKTSV4RRFFQ69G5FAV', request: '整理目录', workspace, mode: { kind: 'solo', agentId: 'agt_01ARZ3NDEKTSV4RRFFQ69G5FAV' } });
  const refused = await command(host, 'task.create', create('out/tmp/host-ws/Product.app/proj'));
  assert.deepEqual(refused.ok ? null : [refused.rejection.code, refused.rejection.kind, refused.rejection.details], ['task.invalid', 'invalid', { reason: 'app_bundle' }]);
  assert.deepEqual(value(await command(host, 'task.create', create('/w'))), { status: 'applied' });
  assert.deepEqual(created, ['/w']);
});

test('[P1-13] 宿主：policy 位置有担任者时 approval.resolve、policy.setMode 接过去，PolicyError 按码回领域拒绝', async () => {
  const approvalId = 'apr_01ARZ3NDEKTSV4RRFFQ69G5FAV';
  assert.equal(code(await command(rig().host, 'approval.resolve', { approvalId, answer: { kind: 'deny' } })), 'service.not_wired');
  const fake = fakePolicy();
  const { host } = rig({ policy: fake.policy });
  assert.deepEqual(value(await command(host, 'approval.resolve', { approvalId, answer: { kind: 'deny' } })), { status: 'applied' });
  assert.deepEqual(value(await command(host, 'policy.setMode', { mode: 'workspace_auto' })), { status: 'applied' });
  assert.deepEqual(fake.calls, [['answer', approvalId, 'deny'], ['setMode', 'workspace_auto']]);
  assert.equal(code(await command(host, 'policy.setMode', { mode: 'yolo' })), 'policy.invalid_params');
  assert.equal(code(await command(host, 'approval.resolve', { approvalId: 'x', answer: { kind: 'deny' } })), 'approval.invalid_params');
  const resolution = { decision: 'denied', by: 'user', at: 1_000, seq: 3 };
  fake.failNext(policyError('approval.already_resolved', { resolution }));
  const resolved = await command(host, 'approval.resolve', { approvalId, answer: { kind: 'deny' } });
  assert.deepEqual(resolved.ok ? null : resolved.rejection, { code: 'approval.already_resolved', kind: 'guard', message: 'approval.already_resolved', details: { resolution } });
  fake.failNext(policyError('approval.already_resolved', { resolution: 'denied' }));
  await assert.rejects(command(host, 'approval.resolve', { approvalId, answer: { kind: 'deny' } }), /already_resolved/);
  fake.failNext(policyError('approval.invalid_answer'));
  const invalid = await command(host, 'approval.resolve', { approvalId, answer: { kind: 'deny' } });
  assert.equal(invalid.ok ? '' : `${invalid.rejection.code}/${invalid.rejection.kind}`, 'approval.invalid_answer/invalid');
  fake.failNext(policyError('answer_not_allowed_for_device', { reason: 'hardening' }));
  await assert.rejects(command(host, 'approval.resolve', { approvalId, answer: { kind: 'deny' } }), /answer_not_allowed_for_device/);
});

test('[P1-13] 宿主：grant.create、grant.revoke、policy.updateSettings 交给 PolicyAdmin；没有担任者回 not_wired', async () => {
  const grantId = 'grt_01ARZ3NDEKTSV4RRFFQ69G5FAV';
  const created = { kind: 'site', scope: 'always', matcher: { kind: 'any_site', channel: 'browser' }, appliesTo: 'team' };
  assert.equal(code(await command(rig().host, 'grant.create', created)), 'service.not_wired');
  const fake = fakePolicy();
  const { host } = rig({ policy: fake.policy });
  assert.deepEqual(value(await command(host, 'grant.create', created)), { status: 'applied', data: { grantId } });
  assert.deepEqual(value(await command(host, 'grant.revoke', { grantId })), { status: 'applied' });
  assert.deepEqual(value(await command(host, 'policy.updateSettings', { pauseOnUserInput: false })), { status: 'applied' });
  assert.equal(code(await command(host, 'grant.create', { kind: 'site' })), 'grant.invalid_params');
  assert.equal(code(await command(host, 'policy.updateSettings', { pauseOnUserInput: 'yes' })), 'policy.invalid_params');
  assert.deepEqual(fake.calls, [['addGrant', 'site', 'always'], ['revokeGrant', grantId], ['updateSettings', 'pauseOnUserInput']]);
});

test('[P1-13] 宿主：orchestrator 位置有担任者时任务与介入的命令接过去，OrchestratorError 按 domain、code 回领域拒绝', async () => {
  const taskId = 'tsk_01ARZ3NDEKTSV4RRFFQ69G5FAV';
  const create = { taskId, request: '整理目录', workspace: '/w', mode: { kind: 'solo', agentId: 'agt_01ARZ3NDEKTSV4RRFFQ69G5FAV' } };
  assert.equal(code(await command(rig().host, 'task.create', create)), 'service.not_wired');
  const calls: JsonValue[] = [];
  let failWith: Error | undefined;
  const call = async (name: string, ...args: JsonValue[]): Promise<never> => {
    calls.push([name, ...args]);
    if (failWith !== undefined) throw failWith;
    return undefined as never;
  };
  const orchestrator: HostOrchestrator = {
    createRootTask: (input) => call('createRootTask', input.taskId),
    updateAgent: (input) => call('updateAgent', input.agentId),
    addInstruction: (input) => call('addInstruction', input.agentId),
    answer: (input) => call('answer', input.messageId), stop: (target) => call('stop', target.kind), pause: (id) => call('pause', id),
    resume: (id) => call('resume', id), retry: (input) => call('retry', input.taskId),
    reassign: (input) => call('reassign', input.taskId), cancelTask: (id) => call('cancelTask', id),
    confirmPlan: () => call('confirmPlan'), revisePlan: () => call('revisePlan'), discardPlan: () => call('discardPlan'),
  };
  const { host } = rig({ orchestrator });
  assert.deepEqual(value(await command(host, 'task.create', create)), { status: 'applied' });
  assert.deepEqual(value(await command(host, 'task.pause', { rootTaskId: taskId })), { status: 'applied' });
  assert.deepEqual(calls, [['createRootTask', taskId], ['pause', taskId]]);
  assert.equal(code(await command(host, 'task.create', { ...create, workspace: '' })), 'task.invalid_params');
  const failure = (code: string, extra: Record<string, unknown> = {}) => Object.assign(new Error(code), { name: 'OrchestratorError', code, ...extra });
  failWith = failure('precondition_failed', { domain: 'task.already_exists', current: { taskId } });
  const exists = await command(host, 'task.create', create);
  assert.deepEqual(exists.ok ? null : [exists.rejection.code, exists.rejection.kind, exists.rejection.details], ['task.already_exists', 'guard', { current: { taskId } }]);
  failWith = failure('not_found');
  const missing = await command(host, 'task.cancel', { taskId });
  assert.deepEqual(missing.ok ? null : [missing.rejection.code, missing.rejection.kind], ['task.not_found', 'not_found']);
  failWith = failure('forbidden');
  const denied = await command(host, 'task.resume', { rootTaskId: taskId });
  assert.deepEqual(denied.ok ? null : [denied.rejection.code, denied.rejection.message], ['forbidden', 'forbidden']);
});

// HostOrchestrator You have to take the fake.updateAgent with 08 agent.update The line is the same.
test('[agent.update] 宿主：把 agent.update 交给 Orchestrator.updateAgent；参数不合格回 agent.invalid_params', async () => {
  const agentId = 'agt_01ARZ3NDEKTSV4RRFFQ69G5FAV';
  const ceiling = { maxMode: 'full_access', layers: ['fs', 'browser', 'desktop'], apps: 'any', mcpServers: 'any' };
  const seen: JsonValue[] = [];
  const orchestrator: HostOrchestrator = {
    createRootTask: () => Promise.resolve(undefined as never),
    updateAgent: (input) => {
      seen.push([input.agentId, (input.changes.permissionCeiling ?? null) as JsonValue]);
      return Promise.resolve();
    },
    addInstruction: () => Promise.resolve(undefined as never), answer: () => Promise.resolve(undefined as never),
    stop: () => Promise.resolve(), pause: () => Promise.resolve(), resume: () => Promise.resolve(),
    retry: () => Promise.resolve(undefined as never), reassign: () => Promise.resolve(null), cancelTask: () => Promise.resolve(),
    confirmPlan: () => Promise.resolve(), revisePlan: () => Promise.resolve(1), discardPlan: () => Promise.resolve(),
  };
  assert.equal(code(await command(rig().host, 'agent.update', { agentId, changes: { permissionCeiling: ceiling } })), 'service.not_wired');
  const { host } = rig({ orchestrator });
  assert.deepEqual(value(await command(host, 'agent.update', { agentId, changes: { permissionCeiling: ceiling } })), { status: 'applied' });
  assert.deepEqual(seen, [[agentId, ceiling]]);
  assert.equal(code(await command(host, 'agent.update', { agentId, changes: { permissionCeiling: { maxMode: 'nope' } } })), 'agent.invalid_params');
});

test('[Z-421] 宿主：没设默认模型、默认模型不可用按 OrchestratorError.domain 回 409 的码，details.problems 取 problems', async () => {
  const create = { taskId: 'tsk_01ARZ3NDEKTSV4RRFFQ69G5FAV', request: '整理目录', workspace: '/w', mode: { kind: 'solo', agentId: 'agt_01ARZ3NDEKTSV4RRFFQ69G5FAV' } };
  let extra: Record<string, unknown> = { domain: 'default_model_not_set' };
  const problems = ['没有可用的密钥'];
  const refuse = (): Promise<never> => Promise.reject(Object.assign(new Error('默认模型用不了'), { name: 'OrchestratorError', code: 'precondition_failed', ...extra }));
  const orchestrator: HostOrchestrator = {
    createRootTask: refuse, updateAgent: refuse, addInstruction: refuse, answer: refuse, stop: refuse, pause: refuse, resume: refuse, retry: refuse, reassign: refuse, cancelTask: refuse,
    confirmPlan: refuse, revisePlan: refuse, discardPlan: refuse,
  };
  const { host } = rig({ orchestrator });
  const notSet = await command(host, 'task.create', create);
  assert.deepEqual(notSet.ok ? null : [notSet.rejection.code, notSet.rejection.kind, notSet.rejection.details], ['default_model_not_set', 'guard', {}]);
  extra = { domain: 'default_model_unavailable', current: { problems }, problems };
  const unavailable = await command(host, 'task.create', create);
  assert.deepEqual(unavailable.ok ? null : [unavailable.rejection.code, unavailable.rejection.details], ['default_model_unavailable', { current: { problems }, problems }]);
});

test('[P1-13] 宿主：认可清单、换担任者交给内核的管理操作，结果按 08 第 7.5 节的码回；清空全部历史阶段 1 回 unsupported（Z-444）', async () => {
  assert.equal(code(await command(rig().host, 'assembly.accept')), 'service.not_wired');
  const actions: JsonValue[] = [];
  let next: Awaited<ReturnType<HostAdmin['execute']>> = { ok: true };
  const admin: HostAdmin = { execute: async (action, _session, ctx) => { actions.push([action.kind, ctx.actor.kind, ctx.commandId ?? null]); return next; } };
  const { host } = rig({ admin });
  assert.deepEqual(value(await command(host, 'assembly.accept')), { status: 'applied' });
  assert.deepEqual(value(await command(host, 'assembly.replaceSlot', { slot: 'policy', to: 'builtin.policy' })), { status: 'applied' });
  assert.equal(code(await command(host, 'assembly.replaceSlot', { slot: 'nope', to: 'builtin.policy' })), 'assembly.invalid_params');
  next = { ok: false, reason: 'owner_confirm_busy' };
  const busy = await host.command('assembly.accept', {}, { kind: 'user', commandId: 'cmd_01ARZ3NDEKTSV4RRFFQ69G5FAV' });
  assert.deepEqual(busy.ok ? null : [busy.rejection.code, busy.rejection.kind], ['owner_confirm_busy', 'guard']);
  assert.equal(code(await command(host, 'journal.clearAll')), 'unsupported');
  assert.deepEqual(actions, [['accept_assembly', 'user', null], ['replace_slot', 'user', null], ['accept_assembly', 'user', 'cmd_01ARZ3NDEKTSV4RRFFQ69G5FAV']]);
});

test('[P1-13][P1-23] 宿主：dialog.pickFolder 交给内核通道，选了回 { paths }，取消回 { paths: null }，没有外壳回 409 dialog_unavailable', async () => {
  const asked: JsonValue[] = [];
  let next: Awaited<ReturnType<HostDialogs['pickFolder']>> = { kind: 'picked', paths: ['out/tmp/host-pick/项目'] };
  const { host } = rig({ dialogs: { pickFolder: async (purpose, multiple) => { asked.push([purpose, multiple]); return next; } } });
  assert.deepEqual(value(await command(host, 'dialog.pickFolder', { purpose: '选工作文件夹' })), { status: 'applied', data: { paths: ['out/tmp/host-pick/项目'] } });
  next = { kind: 'cancelled' };
  assert.deepEqual(value(await command(host, 'dialog.pickFolder', { purpose: '选工作文件夹', multiple: true })), { status: 'applied', data: { paths: null } });
  next = { kind: 'unavailable' };
  const unavailable = await command(host, 'dialog.pickFolder', { purpose: '选工作文件夹' });
  assert.deepEqual(unavailable.ok ? null : [unavailable.rejection.code, unavailable.rejection.kind], ['dialog_unavailable', 'guard']);
  assert.equal(code(await command(host, 'dialog.pickFolder', { purpose: '' })), 'dialog.invalid_params');
  assert.deepEqual(asked, [['选工作文件夹', false], ['选工作文件夹', true], ['选工作文件夹', false]]);
});

test('[P2-12] 宿主：plan.confirm、plan.revise、plan.discard 交给编排', async () => {
  const planId = 'pln_01ARZ3NDEKTSV4RRFFQ69G5FAV';
  const calls: JsonValue[] = [];
  const never = (): Promise<never> => Promise.reject(new Error('这条用例只调方案三条'));
  let failWith: Error | undefined;
  const orchestrator: HostOrchestrator = {
    createRootTask: never, updateAgent: never, addInstruction: never, answer: never,
    stop: never, pause: never, resume: never, retry: never, reassign: never, cancelTask: never,
    confirmPlan: async (id, revision) => {
      calls.push(['confirm', id, revision]);
      if (failWith !== undefined) throw failWith;
    },
    revisePlan: async (id, base, changes) => {
      calls.push(['revise', id, base, changes.length]);
      return base + 1;
    },
    discardPlan: async (id) => { calls.push(['discard', id]); },
  };
  const { host } = rig({ orchestrator });
  const remove = { op: 'remove', itemId: 'step-1' };
  assert.deepEqual(value(await command(host, 'plan.confirm', { planId, revision: 1 })), { status: 'applied' });
  assert.deepEqual(value(await command(host, 'plan.revise', { planId, baseRevision: 1, changes: [remove] })), { status: 'applied', data: { revision: 2 } });
  assert.deepEqual(value(await command(host, 'plan.discard', { planId })), { status: 'applied' });
  assert.deepEqual(calls, [['confirm', planId, 1], ['revise', planId, 1, 1], ['discard', planId]]);
  assert.equal(code(await command(host, 'plan.confirm', { planId })), 'plan.invalid_params');
  failWith = Object.assign(new Error('版本对不上'), { name: 'OrchestratorError', code: 'precondition_failed', domain: 'plan.revision_mismatch' });
  const mismatch = await command(host, 'plan.confirm', { planId, revision: 1 });
  assert.deepEqual(mismatch.ok ? null : [mismatch.rejection.code, mismatch.rejection.kind], ['plan.revision_mismatch', 'guard']);
});

test('[P2-12][Z-535] 宿主：plan.preview 原样交出 previewPlan；没有方案 404，没有这一版 409', async () => {
  const planId = 'pln_01ARZ3NDEKTSV4RRFFQ69G5FAV';
  const seen: JsonValue[] = [];
  let failWith: Error | undefined;
  const fields: (keyof PermissionCeiling)[] = ['layers'];
  const preview = { sites: [{ host: 'example.com', subdomains: false }], problems: ['not a host'], clipped: [{ itemId: 'step-1', fields }] };
  const base = fakePolicy();
  const previewPlan: HostPolicy['previewPlan'] = (id, revision) => {
    seen.push([id, revision]);
    if (failWith !== undefined) throw failWith;
    return preview;
  };
  const { host } = rig({ policy: { ...base.policy, previewPlan } });
  assert.deepEqual(value(await query(host, 'plan.preview', { planId, revision: 2 })), preview);
  assert.deepEqual(seen, [[planId, 2]]);
  assert.equal(code(await query(host, 'plan.preview', { planId })), 'plan.invalid_params');
  failWith = Object.assign(new Error('没有这个方案'), { name: 'PolicyError', code: 'policy.unknown_call', details: { missing: 'plan' } });
  const missingPlan = await query(host, 'plan.preview', { planId, revision: 2 });
  assert.deepEqual(missingPlan.ok ? null : [missingPlan.rejection.code, missingPlan.rejection.kind], ['not_found', 'not_found']);
  failWith = Object.assign(new Error('没有这一版'), { name: 'PolicyError', code: 'policy.unknown_call', details: { missing: 'revision' } });
  const missingRevision = await query(host, 'plan.preview', { planId, revision: 2 });
  assert.deepEqual(missingRevision.ok ? null : [missingRevision.rejection.code, missingRevision.rejection.kind], ['plan.revision_mismatch', 'guard']);
  failWith = Object.assign(new Error('内部'), { name: 'PolicyError', code: 'policy.unknown_call' });
  await assert.rejects(() => query(host, 'plan.preview', { planId, revision: 2 }), /内部/);
});

test('[06-4.2] scratch.clear：没有进行中的委派就清空并交回字节数；有则 409 scratch_in_use，不调用清空', async () => {
  const agentId = 'agt_01ARZ3NDEKTSV4RRFFQ69G5FAV';
  let cleared = 0;
  const { host } = rig({
    scratch: () => ({
      status: async () => ({ bytes: 3, files: 1 }),
      clear: async () => { cleared += 1; return { bytes: 3 }; },
    }),
  });
  assert.deepEqual(value(await query(host, 'scratch.status', { agentId })), { bytes: 3, files: 1 });
  assert.deepEqual(value(await command(host, 'scratch.clear', { agentId })), { status: 'applied', data: { bytes: 3 } });
  assert.equal(cleared, 1);
  const busy = { assignments: { a: { assigneeAgentId: agentId, status: { value: 'running' } } } };
  assert.equal(scratchBusy(busy, agentId), true);
  assert.equal(scratchBusy({ assignments: { a: { assigneeAgentId: agentId, status: { value: 'completed' } } } }, agentId), false);
  let called = 0;
  const busyJournal = { view: () => busy, append: async () => [], head: () => 0, get: async () => [], read: async function* () {}, snapshot: async () => ({ atSeq: 0, projectionVersion: 'p', state: {}, headSeq: 0 }), subscribe: () => () => undefined, blobs: { put: async () => { throw new Error('不该存'); }, stage: async () => { throw new Error('不该存'); }, open: async () => ({ purged: true as const }) } };
  const clear = scratchCommands(busyJournal, () => ({ status: async () => ({ bytes: 0, files: 0 }), clear: async () => { called += 1; return { bytes: 0 }; } }))['scratch.clear'];
  assert.ok(clear !== undefined);
  assert.equal(code(await clear({ agentId }, USER)), 'scratch_in_use');
  assert.equal(called, 0);
});
