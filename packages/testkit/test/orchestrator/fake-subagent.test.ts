// FakeSubAgentProvider (11 Section 5.4; 04b Section 8: Press ProviderScript Report progress, write documents, send messages, complete/fail Stop it and finish it immediately.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import type { AssignmentJob, CollabResult, DeclaredOutput, SubAgentHost } from '@product/contracts';
import { FakeClock, tempDir } from '../../src/core/index.js';
import {
  FakeSubAgentProvider, loadProviderScript, type ProviderScript,
} from '../../src/orchestrator/fake-subagent.js';

class RecordingHost implements SubAgentHost {
  readonly calls: string[] = [];
  readonly signal: AbortSignal;
  readonly #stop: AbortController;
  workspace: string;

  constructor(workspace: string, stop = new AbortController()) {
    this.workspace = workspace;
    this.#stop = stop;
    this.signal = stop.signal;
  }

  abort(): void { this.#stop.abort(); }

  progress(note: { text: string; stage?: string }): Promise<void> {
    this.calls.push(`progress:${note.stage ?? ''}:${note.text}`);
    return Promise.resolve();
  }
  proposePlan(): Promise<CollabResult> { return Promise.resolve({ ok: true, text: '' }); }
  revisePlan(): Promise<CollabResult> { return Promise.resolve({ ok: true, text: '' }); }
  listAgents(): Promise<never[]> { return Promise.resolve([]); }
  complete(outputs: DeclaredOutput[], summary: string): Promise<CollabResult> {
    this.calls.push(`complete:${summary}:${outputs.map((o) => o.kind === 'file' ? o.path : o.kind).join(',')}`);
    return Promise.resolve({ ok: true, text: 'ok' });
  }
  deliver(): Promise<CollabResult> { return Promise.resolve({ ok: true, text: '' }); }
  fail(reason: string): Promise<CollabResult> {
    this.calls.push(`fail:${reason}`);
    return Promise.resolve({ ok: true, text: 'failed' });
  }
  sendMessage(to: string, summary: string, body: string): Promise<CollabResult> {
    this.calls.push(`sendMessage:${to}:${summary}:${body}`);
    return Promise.resolve({ ok: true, text: '' });
  }
  ask(to: string, summary: string, question: string): Promise<CollabResult> {
    this.calls.push(`ask:${to}:${summary}:${question}`);
    return Promise.resolve({ ok: true, text: '' });
  }
  reply(): Promise<CollabResult> { return Promise.resolve({ ok: true, text: '' }); }
  returnForRevision(): Promise<CollabResult> { return Promise.resolve({ ok: true, text: '' }); }
  reportStatus(): Promise<CollabResult> { return Promise.resolve({ ok: true, text: '' }); }
}

const JOB: AssignmentJob = {
  assignmentId: 'asg_01JD0000000000000000000001',
  taskId: 'tsk_01JD0000000000000000000002',
  rootTaskId: 'tsk_01JD0000000000000000000001',
  purpose: 'work', role: 'member',
  agent: {
    agentId: 'agt_01JD0000000000000000000001', name: '写页面', role: { title: '实现', duties: '写' },
    modelRef: { providerId: 'fake', modelId: 'm' }, avatarRef: 'builtin.a', avatarPinned: false, origin: 'adhoc',
    layers: ['fs'], skills: 'all', mcpServers: [], providerId: 'fake',
    permissionCeiling: { maxMode: 'workspace_auto', layers: ['fs'], apps: 'any', mcpServers: 'any' },
  },
  modelRef: { providerId: 'fake', modelId: 'm' }, layers: ['fs'], workspace: '',
};

function script(steps: ProviderScript['jobs'][string]['steps']): ProviderScript {
  return {
    format: 1,
    name: 'demo',
    jobs: {
      '写页面': { visibility: 'opaque', onStop: 'end_immediately', steps },
    },
  };
}

test('info：visibility opaque、停止 immediate；id 默认 fake', () => {
  const provider = new FakeSubAgentProvider(script([{ complete: { outputs: [] } }]));
  assert.equal(provider.id, 'fake');
  assert.equal(provider.info.visibility, 'opaque');
  assert.equal(provider.info.supports.stop, 'immediate');
});

test('按脚本：progress → writeFile → sendMessage → complete', async () => {
  const workspace = tempDir('fake-subagent');
  fs.mkdirSync(workspace, { recursive: true });
  const host = new RecordingHost(workspace);
  const provider = new FakeSubAgentProvider(script([
    { progress: '开始写', stage: 'draft' },
    { writeFile: { path: 'out.txt', content: 'hello' } },
    { sendMessage: { to: 'supervisor', kind: 'notice', body: '写好了' } },
    { complete: { outputs: ['out.txt'] } },
  ]));
  const run = provider.start({ ...JOB, workspace }, host);
  const done = await run.done;
  assert.equal(done.outcome, 'completed');
  assert.equal(fs.readFileSync(`${workspace}/out.txt`, 'utf8'), 'hello');
  assert.deepEqual(host.calls, [
    'progress:draft:开始写',
    'sendMessage:supervisor:notice:写好了',
    'complete:完成:out.txt',
  ]);
});

test('fail 步骤：host.fail，done 为 failed', async () => {
  const workspace = tempDir('fake-subagent-fail');
  fs.mkdirSync(workspace, { recursive: true });
  const host = new RecordingHost(workspace);
  const provider = new FakeSubAgentProvider(script([{ fail: { error: '做不了' } }]));
  const done = await provider.start({ ...JOB, workspace }, host).done;
  assert.equal(done.outcome, 'failed');
  assert.deepEqual(host.calls, ['fail:做不了']);
});

test('waitMs 经 FakeClock；signal 中止立即结束且不再 complete', async () => {
  const clock = new FakeClock();
  const workspace = tempDir('fake-subagent-stop');
  fs.mkdirSync(workspace, { recursive: true });
  const host = new RecordingHost(workspace);
  const provider = new FakeSubAgentProvider(script([
    { waitMs: 100 },
    { progress: '不该到' },
    { complete: { outputs: [] } },
  ]), { clock });
  const run = provider.start({ ...JOB, workspace }, host);
  await clock.advance(50);
  host.abort();
  const done = await run.done;
  assert.equal(done.outcome, 'cancelled');
  assert.deepEqual(host.calls, []);
});

test('stop()：立即结束', async () => {
  const clock = new FakeClock();
  const workspace = tempDir('fake-subagent-stop2');
  fs.mkdirSync(workspace, { recursive: true });
  const host = new RecordingHost(workspace);
  const provider = new FakeSubAgentProvider(script([{ waitMs: 1000 }, { complete: { outputs: [] } }]), { clock });
  const run = provider.start({ ...JOB, workspace }, host);
  await run.stop('stopped');
  assert.equal((await run.done).outcome, 'cancelled');
});

test('loadProviderScript 认 format 与 jobs', () => {
  const loaded = loadProviderScript({
    format: 1, name: 'x',
    jobs: { a: { visibility: 'opaque', onStop: 'end_immediately', steps: [{ progress: 'p' }] } },
  });
  assert.equal(loaded.name, 'x');
  const first = loaded.jobs['a']?.steps[0];
  assert.ok(first !== undefined && 'progress' in first);
});

// More job Time planItemId Priority agent.name / role.title
test('匹配：planItemId 优先于同名的 agent.name', async () => {
  const workspace = tempDir('fake-subagent-itemid');
  fs.mkdirSync(workspace, { recursive: true });
  const host = new RecordingHost(workspace);
  const provider = new FakeSubAgentProvider({
    format: 1,
    name: 'multi',
    jobs: {
      ext: { visibility: 'opaque', onStop: 'end_immediately', steps: [{ progress: 'by-itemId' }, { complete: { outputs: [] } }] },
      '写页面': { visibility: 'opaque', onStop: 'end_immediately', steps: [{ progress: 'by-name' }, { complete: { outputs: [] } }] },
    },
  });
  const done = await provider.start({ ...JOB, workspace, planItemId: 'ext' }, host).done;
  assert.equal(done.outcome, 'completed');
  assert.deepEqual(host.calls, ['progress::by-itemId', 'complete:完成:']);
});
