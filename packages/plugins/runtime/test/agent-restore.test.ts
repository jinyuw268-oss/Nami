// Continue with the same assignment (04 § 4.8, first line); 04b Section 13: Re-establishment start Timeband job.resume, take back the process by the last model call list,
// Then we'll take on the call and the tool results.after: interrupted Next call and system tip.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { BlobStore, ModelGateway } from '@product/contracts';
import type { BlobRef, EventEnvelope, ModelCallId } from '@product/protocol';
import { array, blobRef, object, parseJson, string } from '@product/protocol';
import { FakeModelGateway, SeededIds, type ScriptedReply } from '@product/testkit';
import { BuiltinAgentRuntime } from '../src/agent/index.js';
import { JOB, call, events, hostOf, loopRig, type LoopRig } from './agent-rig.js';

function again(r: LoopRig, seed: number): FakeModelGateway {
  return new FakeModelGateway({
    journal: r.journal, clock: r.clock, ids: new SeededIds({ seed, clock: r.clock }),
    script: {
      format: 1, name: 'resume', clock: { startAt: 0 }, ids: { seed }, models: {
        m: {
          caps: { contextWindow: 64_000, maxOutput: 4_000, tools: true, images: false },
          turns: [{ id: 'again', reply: { toolCalls: [call('complete', { text: '继续' })], pace: { firstByteMs: 0, gapMs: 0 } } }],
        },
      },
    },
  });
}

test('继续被中断的委派：下一次调用带着以前的工具结果，并写明本机服务重启过（04 第 4.8 节）', async () => {
  const rig = loopRig([{ toolCalls: [call('look')] }, { toolCalls: [call('complete', { text: '好了' })] }]);
  assert.equal((await rig.start().done).outcome, 'completed');
  rig.host.set('running');
  const gateway = again(rig, 11);
  const runtime = new BuiltinAgentRuntime({ ...rig.deps, model: gateway });
  const done = await runtime.start({ ...JOB, resume: { after: 'interrupted' } }, hostOf(rig.host)).done;
  assert.equal(done.outcome, 'completed');
  const first = gateway.calls[0];
  assert.ok(first !== undefined);
  const text = JSON.stringify(first.messages);
  assert.match(text, /做了 a/);
  assert.match(text, /已完成/);
  assert.match(text, /本机服务重启过/);
  assert.deepEqual(first.meta.includes.notices, ['resumed_after_restart']);
});

test('暂停后继续：过程同样取回，不写“本机服务重启过”（04 第 4.8 节“如是”）', async () => {
  const rig = loopRig([{ toolCalls: [call('look')] }, { toolCalls: [call('complete', { text: '好了' })] }]);
  assert.equal((await rig.start().done).outcome, 'completed');
  rig.host.set('running');
  const gateway = again(rig, 13);
  const runtime = new BuiltinAgentRuntime({ ...rig.deps, model: gateway });
  const done = await runtime.start({ ...JOB, resume: { after: 'paused' } }, hostOf(rig.host)).done;
  assert.equal(done.outcome, 'completed');
  const first = gateway.calls[0];
  assert.ok(first !== undefined);
  assert.match(JSON.stringify(first.messages), /做了 a/);
  assert.deepEqual(first.meta.includes.notices, []);
});

test('继续时步数接着数：已经用完上限就不再调用模型（04 第 3.2 节第 3 条）', async () => {
  const rig = loopRig([{ toolCalls: [call('look')] }, { toolCalls: [call('complete', { text: '好了' })] }]);
  assert.equal((await rig.start().done).outcome, 'completed');
  rig.host.set('running');
  const gateway = again(rig, 17);
  const runtime = new BuiltinAgentRuntime({ ...rig.deps, model: gateway, limits: { maxSteps: 2 } });
  const done = await runtime.start({ ...JOB, resume: { after: 'interrupted' } }, hostOf(rig.host)).done;
  assert.equal(done.outcome, 'failed');
  assert.equal(done.error?.kind, 'step_limit');
  assert.equal(gateway.calls.length, 0);
});

/** Compression: n Look at one thing in one step, one last step in the input.token And push the estimate to 70% of the capacity.*/
function looks(n: number, lastInput: number): ScriptedReply[] {
  return Array.from({ length: n }, (_, i) => ({
    toolCalls: [call('look', { text: String(i + 1) })], ...(i === n - 1 ? { usage: { input: lastInput, output: 10 } } : {}),
  }));
}

test('压缩后继续：这次委派已经看过的指示仍在 instructions 段，上一任带过来的不重复（04 第 4.3、4.8 节）', async () => {
  const r = loopRig([...looks(8, 8_000), { text: '看过 1 和 2' }, { toolCalls: [call('complete')] }], {}, undefined, 10_000);
  const agentId = JOB.agent.agentId;
  r.host.world.instructions = {
    1: { seq: 1, ts: 0, kind: 'instruction', agentId, taskId: JOB.taskId, text: '上一任看过的', includedIn: { seq: 0 } },
    5: { seq: 5, ts: 0, kind: 'instruction', agentId, taskId: JOB.taskId, text: '只看偶数' },
  };
  assert.equal((await r.start().done).outcome, 'completed');
  const before = r.gateway.calls.at(-1)?.messages.find((m) => m.label?.kind === 'instructions');
  assert.match(JSON.stringify(before), /只看偶数/);
  const first = (await events(r.journal)).filter((e): e is EventEnvelope<'model.call_started'> => e.type === 'model.call_started').find((e) => e.data.purpose === 'step');
  assert.ok(first !== undefined);
  const seen = r.host.world.instructions[5];
  assert.ok(seen !== undefined);
  seen.includedIn = { seq: first.seq };
  r.host.set('running');
  const gateway = again(r, 19);
  const done = await new BuiltinAgentRuntime({ ...r.deps, model: gateway }).start({ ...JOB, resume: { after: 'paused' } }, hostOf(r.host)).done;
  assert.equal(done.outcome, 'completed');
  const text = (gateway.calls[0]?.messages ?? []).filter((m) => m.label?.kind === 'instructions')
    .map((m) => m.content.map((p) => (p.type === 'text' ? p.text : '')).join('\n')).join('\n');
  assert.match(text, /只看偶数/);
  assert.match(text, /上一任看过的/);
  assert.equal(text.split('只看偶数').length, 2);
  assert.equal(text.split('上一任看过的').length, 2);
});

/** The formal call that has begun without a normal end: the list is recycled the part that you have assembled. When cancelled, the assignment is marked as over, the cycle is no longer called down.*/
function stoppedCall(r: LoopRig, kind: 'interrupted' | 'cancelled'): Pick<ModelGateway, 'call' | 'capabilities'> {
  const inner = r.gateway;
  let once = false;
  return {
    capabilities: (ref) => inner.capabilities(ref),
    call: async (req, opts) => {
      if (!once && (req.meta.purpose === 'step' || req.meta.purpose === 'plan')) {
        once = true;
        const callId: ModelCallId = r.deps.ids.next('mdl');
        const scope = { rootTaskId: JOB.rootTaskId, taskId: JOB.taskId, agentId: JOB.agent.agentId, assignmentId: JOB.assignmentId };
        const actor = { kind: 'agent' as const, agentId: JOB.agent.agentId };
        await r.journal.append([
          {
            type: 'model.call_started', provenance: 'observed', actor, scope, corr: callId, blobs: [req.meta.manifest],
            data: { callId, purpose: 'step', input: { manifest: req.meta.manifest } },
          },
          {
            type: 'model.call_failed', provenance: 'observed', actor, scope, corr: callId,
            data: { callId, kind, stage: 'stream', message: kind === 'interrupted' ? '本机服务重启时这次调用还没结束' : '调用被取消', retryable: false, willRetry: false },
          },
        ]);
        if (kind === 'cancelled') r.host.set('cancelled');
        return { ok: false, failure: { callId, kind, stage: 'stream', message: '停在这一次', retryable: false, attempts: 1 } };
      }
      return inner.call(req, opts);
    },
  };
}

test('重启补写的 model.call_failed（kind: interrupted）算一步，取消的仍不算（04 第 3.2 节）', async () => {
  const interrupted = loopRig([{ toolCalls: [call('complete')] }]);
  const stopped = await new BuiltinAgentRuntime({ ...interrupted.deps, model: stoppedCall(interrupted, 'interrupted') })
    .start(JOB, hostOf(interrupted.host)).done;
  assert.equal(stopped.outcome, 'failed');
  assert.equal(stopped.error?.kind, 'model');
  interrupted.host.set('running');
  const gateway = again(interrupted, 23);
  const done = await new BuiltinAgentRuntime({ ...interrupted.deps, model: gateway, limits: { maxSteps: 1 } })
    .start({ ...JOB, resume: { after: 'interrupted' } }, hostOf(interrupted.host)).done;
  assert.equal(done.outcome, 'failed');
  assert.equal(done.error?.kind, 'step_limit');
  assert.equal(gateway.calls.length, 0);

  const cancelled = loopRig([{ toolCalls: [call('complete')] }]);
  const halted = await new BuiltinAgentRuntime({ ...cancelled.deps, model: stoppedCall(cancelled, 'cancelled') })
    .start(JOB, hostOf(cancelled.host)).done;
  assert.equal(halted.outcome, 'cancelled');
  cancelled.host.set('running');
  const next = again(cancelled, 29);
  const resumed = await new BuiltinAgentRuntime({ ...cancelled.deps, model: next, limits: { maxSteps: 1 } })
    .start({ ...JOB, resume: { after: 'paused' } }, hostOf(cancelled.host)).done;
  assert.equal(resumed.outcome, 'completed');
  assert.equal(next.calls.length, 1);
});

async function readBlob(blobs: BlobStore, ref: BlobRef): Promise<string> {
  const opened = await blobs.open(ref);
  assert.ok(!('purged' in opened));
  const parts: Buffer[] = [];
  for await (const part of opened) parts.push(Buffer.from(part));
  return Buffer.concat(parts).toString('utf8');
}

function hide(blobs: BlobStore, hashes: readonly string[]): void {
  const gone = new Set(hashes);
  const open = blobs.open.bind(blobs);
  blobs.open = (ref) => (gone.has(ref.hash) ? Promise.resolve({ purged: true }) : open(ref));
}

async function stepCalls(r: LoopRig): Promise<EventEnvelope<'model.call_started'>[]> {
  const list = await events(r.journal);
  return list.filter((e): e is EventEnvelope<'model.call_started'> => e.type === 'model.call_started')
    .filter((e) => e.data.purpose === 'step' || e.data.purpose === 'plan');
}

test('大块内容被清理时用事件里的摘要代替并注明，不因此失败（04 第 4.8 节）', async () => {
  const manifestGone = loopRig([{ toolCalls: [call('look')] }, { toolCalls: [call('complete', { text: '好了' })] }]);
  assert.equal((await manifestGone.start().done).outcome, 'completed');
  const last = (await stepCalls(manifestGone)).at(-1);
  assert.ok(last !== undefined);
  hide(manifestGone.journal.blobs, [last.data.input.manifest.hash]);
  manifestGone.host.set('running');
  const afterManifest = again(manifestGone, 31);
  const manifestDone = await new BuiltinAgentRuntime({ ...manifestGone.deps, model: afterManifest })
    .start({ ...JOB, resume: { after: 'paused' } }, hostOf(manifestGone.host)).done;
  assert.equal(manifestDone.outcome, 'completed');
  const manifestText = JSON.stringify(afterManifest.calls[0]?.messages ?? []);
  assert.match(manifestText, /look：a/);
  assert.match(manifestText, /清理/);

  const historyGone = loopRig([{ toolCalls: [call('look')] }, { toolCalls: [call('complete', { text: '好了' })] }]);
  assert.equal((await historyGone.start().done).outcome, 'completed');
  const historyLast = (await stepCalls(historyGone)).at(-1);
  assert.ok(historyLast !== undefined);
  const parsed = parseJson(await readBlob(historyGone.journal.blobs, historyLast.data.input.manifest), object({
    segments: array(object({ kind: string(), blob: blobRef }, { unknownKeys: 'ignore' })),
  }, { unknownKeys: 'ignore' }));
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  const history = parsed.value.segments.find((segment) => segment.kind === 'history');
  assert.ok(history !== undefined);
  hide(historyGone.journal.blobs, [history.blob.hash]);
  historyGone.host.set('running');
  const afterHistory = again(historyGone, 37);
  const historyDone = await new BuiltinAgentRuntime({ ...historyGone.deps, model: afterHistory })
    .start({ ...JOB, resume: { after: 'paused' } }, hostOf(historyGone.host)).done;
  assert.equal(historyDone.outcome, 'completed');
  const historyText = JSON.stringify(afterHistory.calls[0]?.messages ?? []);
  assert.match(historyText, /look：a/);
  assert.match(historyText, /清理/);

  const resultGone = loopRig([{ toolCalls: [call('look')] }, { toolCalls: [call('complete', { text: '好了' })] }]);
  assert.equal((await resultGone.start().done).outcome, 'completed');
  const list = await events(resultGone.journal);
  const finished = list.filter((e): e is EventEnvelope<'tool.call_finished'> => e.type === 'tool.call_finished');
  const reply = list.filter((e): e is EventEnvelope<'model.call_finished'> => e.type === 'model.call_finished');
  const result = finished.at(-1);
  const response = reply.at(-1);
  assert.ok(result !== undefined && response !== undefined);
  hide(resultGone.journal.blobs, [result.data.result.hash, response.data.response.hash]);
  resultGone.host.set('running');
  const afterResult = again(resultGone, 41);
  const resultDone = await new BuiltinAgentRuntime({ ...resultGone.deps, model: afterResult })
    .start({ ...JOB, resume: { after: 'paused' } }, hostOf(resultGone.host)).done;
  assert.equal(resultDone.outcome, 'completed');
  const resultText = JSON.stringify(afterResult.calls[0]?.messages ?? []);
  assert.match(resultText, /complete：好了/);
  assert.match(resultText, /清理/);
  assert.doesNotMatch(resultText, /已完成/);
});
