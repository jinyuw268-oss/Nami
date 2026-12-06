// SubAgentProvider (a) The contract (11 § 4.4; 04b Section 8: First half of the book is running only FakeSubAgentProvider.
// Examples of built-in providers in the same group: orchestrator Tests cannot be quoted runtime Wait for the architect to set it up.P2-11 First half of the line.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { AssignmentJob, CollabResult, DeclaredOutput, SubAgentHost, SubAgentProvider } from '@product/contracts';
import { defineContract, FakeSubAgentProvider, tempDir, type ContractEnv } from '@product/testkit';

class RecordingHost implements SubAgentHost {
  readonly calls: string[] = [];
  readonly signal: AbortSignal;
  readonly #stop: AbortController;
  constructor(stop = new AbortController()) {
    this.#stop = stop;
    this.signal = stop.signal;
  }
  abort(): void { this.#stop.abort(); }
  progress(note: { text: string; stage?: string }): Promise<void> {
    this.calls.push(`progress:${note.text}`);
    return Promise.resolve();
  }
  proposePlan(): Promise<CollabResult> { return Promise.resolve({ ok: true, text: '' }); }
  revisePlan(): Promise<CollabResult> { return Promise.resolve({ ok: true, text: '' }); }
  listAgents(): Promise<never[]> { return Promise.resolve([]); }
  complete(outputs: DeclaredOutput[], summary: string): Promise<CollabResult> {
    this.calls.push(`complete:${summary}:${outputs.length}`);
    return Promise.resolve({ ok: true, text: 'ok' });
  }
  deliver(): Promise<CollabResult> { return Promise.resolve({ ok: true, text: '' }); }
  fail(reason: string): Promise<CollabResult> {
    this.calls.push(`fail:${reason}`);
    return Promise.resolve({ ok: true, text: 'failed' });
  }
  sendMessage(to: string, _summary: string, body: string): Promise<CollabResult> {
    this.calls.push(`sendMessage:${to}:${body}`);
    return Promise.resolve({ ok: true, text: '' });
  }
  ask(to: string, _summary: string, question: string): Promise<CollabResult> {
    this.calls.push(`ask:${to}:${question}`);
    return Promise.resolve({ ok: true, text: '' });
  }
  reply(): Promise<CollabResult> { return Promise.resolve({ ok: true, text: '' }); }
  returnForRevision(): Promise<CollabResult> { return Promise.resolve({ ok: true, text: '' }); }
  reportStatus(): Promise<CollabResult> { return Promise.resolve({ ok: true, text: '' }); }
}

function job(workspace: string): AssignmentJob {
  return {
    assignmentId: 'asg_01JD0000000000000000000001',
    taskId: 'tsk_01JD0000000000000000000002',
    rootTaskId: 'tsk_01JD0000000000000000000001',
    purpose: 'work', role: 'member',
    agent: {
      agentId: 'agt_01JD0000000000000000000001', name: '实现', role: { title: '实现', duties: '写' },
      modelRef: { providerId: 'fake', modelId: 'm' }, avatarRef: 'builtin.a', avatarPinned: false, origin: 'adhoc',
      layers: ['fs'], skills: 'all', mcpServers: [], providerId: 'fake',
      permissionCeiling: { maxMode: 'workspace_auto', layers: ['fs'], apps: 'any', mcpServers: 'any' },
    },
    modelRef: { providerId: 'fake', modelId: 'm' }, layers: ['fs'], workspace,
  };
}

function makeFake(env: ContractEnv): Promise<{ impl: SubAgentProvider; close(): Promise<void> }> {
  const impl = new FakeSubAgentProvider({
    format: 1,
    name: 'contract',
    jobs: {
      实现: {
        visibility: 'opaque',
        onStop: 'end_immediately',
        steps: [
          { progress: '开工' },
          { writeFile: { path: 'done.txt', content: 'ok' } },
          { sendMessage: { to: 'supervisor', kind: 'notice', body: '好了' } },
          { complete: { outputs: ['done.txt'] } },
        ],
      },
    },
  }, { clock: env.clock });
  return Promise.resolve({ impl, close: async () => undefined });
}

export const subAgentProviderContract = defineContract<SubAgentProvider>({
  name: 'SubAgentProvider',
  ids: ['E-12', '2-16', 'S-09'],
  cases: [
    {
      title: '交付成功：写文件、发消息、complete，done=completed',
      async run(impl) {
        const workspace = tempDir('subagent-contract');
        fs.mkdirSync(workspace, { recursive: true });
        const host = new RecordingHost();
        const done = await impl.start(job(workspace), host).done;
        assert.equal(done.outcome, 'completed');
        assert.equal(fs.readFileSync(`${workspace}/done.txt`, 'utf8'), 'ok');
        assert.ok(host.calls.includes('progress:开工'));
        assert.ok(host.calls.some((c) => c.startsWith('sendMessage:supervisor:')));
        assert.ok(host.calls.some((c) => c.startsWith('complete:')));
        assert.equal(impl.info.visibility, 'opaque');
      },
    },
    {
      title: '失败回传：fail 步骤后 done=failed',
      async run() {
        const workspace = tempDir('subagent-fail');
        fs.mkdirSync(workspace, { recursive: true });
        const host = new RecordingHost();
        const failing = new FakeSubAgentProvider({
          format: 1, name: 'fail',
          jobs: { 实现: { visibility: 'opaque', onStop: 'end_immediately', steps: [{ fail: { error: '不行' } }] } },
        });
        const done = await failing.start(job(workspace), host).done;
        assert.equal(done.outcome, 'failed');
        assert.deepEqual(host.calls, ['fail:不行']);
      },
    },
    {
      title: '停止后没有新的 host 调用',
      async run(impl, env) {
        const workspace = tempDir('subagent-stop');
        fs.mkdirSync(workspace, { recursive: true });
        const host = new RecordingHost();
        const waiting = new FakeSubAgentProvider({
          format: 1, name: 'stop',
          jobs: {
            实现: {
              visibility: 'opaque', onStop: 'end_immediately',
              steps: [{ waitMs: 500 }, { progress: '不该到' }, { complete: { outputs: [] } }],
            },
          },
        }, { clock: env.clock });
        const run = waiting.start(job(workspace), host);
        await env.clock.advance(10);
        await run.stop('stopped');
        assert.equal((await run.done).outcome, 'cancelled');
        assert.deepEqual(host.calls, []);
        assert.equal(impl.id, 'fake');
      },
    },
  ],
});

subAgentProviderContract(makeFake, { label: 'FakeSubAgentProvider' });
