// Cycle of business (04 Section 3.2-3.6, 4.3, 4.7, 4.8): one-step model to be called; waiting between two steps; ending event to be programmed in a collaborative manner.
import type {
  AgentRun, AgentRuntime, AppendOptions, AssignmentJob, BlobStore, Clock, IdGenerator, Journal, ModelGateway, ModelMessage, ModelRequest, PauseReason, RunInput,
  StopOutcome, StopReason, SubAgentHost, Tool, ToolCallBatchContext, ToolResultPart,
} from '@product/contracts';
import { tmpdir } from 'node:os';
import type {
  AgentLoopDetectedData, AssignmentError, BlobRef, CallSource, ContextIncludes, EpochMs, EventDraft, EventType, MessageId, ModelCallId, NoticeKind, Scope, Seq, ToolCallId, UserAttachment, WaitOutcome,
  WaitTarget,
} from '@product/protocol';
import { compactionAction, planCompaction, SUMMARY_PROMPT, type CompactionPlan, type ManifestSegmentInput } from '../context/index.js';
import { sha256Hex, utf8Bytes } from '../digest.js';
import { failingWarningNotice, LoopGuard, loopWarningNotice } from '../loop-guard/index.js';
import { SERVICE_STOPPING, type RuntimeToolPipeline, type SettledCall } from '../tools/index.js';
import { AttachmentDir } from './attachment-dir.js';
import { attachmentPack, attachmentPath, renderAttachments, seesImages, taskAttachmentsOf, toAttachmentView } from './attachment-context.js';
import { attachmentSourceNames, compactHistory, contextManifest, manifestFields } from './loop-model.js';
import { imageRecordFrom, retainRecentToolImages } from './tool-images.js';
import { bytesOf, History } from './history.js';
import { answered, inboxMessage, pendingFor, type InboxMessages } from './inbox.js';
import { inboxInstruction, instructionsFor, resumeInstructions, segmentInstructions, type InboxInstruction, type InboxInstructions } from './instructions.js';
import { nudgeText, NOTICE_TEXT } from './notices.js';
import { withReportStatus } from './report-status.js';
import { restoreContext } from './restore.js';
import { upstreamDone } from './upstream.js';
import { waitOpen } from './wait-open.js';

type AssignmentStatus = 'queued' | 'running' | 'waiting' | 'interrupted' | 'completed' | 'failed' | 'cancelled';

/** The extrapolation of the cycle to read: WorldState This shape.04b Section 3.3.*/
export interface LoopWorld {
  assignments: Readonly<Record<string, { status: { value: AssignmentStatus }; paused: boolean; takenOver: boolean }>>;
  /** In between two steps.inbox The news, did you get the answer?04b Section 15 MessageState). */
  messages: InboxMessages;
  /** User's instructions and Agent See?04b Section 15 InstructionState). */
  instructions: InboxInstructions;
}

export interface AgentLoopDeps {
  journal: Pick<Journal<LoopWorld>, 'append' | 'view' | 'read'> & { blobs: BlobStore };
  /** capabilities Take the capacity, and decide whether to compress (04 Section 4.6); uncorded models do not compress.*/
  model: Pick<ModelGateway, 'call' | 'capabilities'>;
  /** When assembled, build a shared, dependent pipe line, plus this operation pre-screening and onSettled (Crunching)*/
  pipeline(hooks: { startGuard: NonNullable<AppendOptions['guard']>; onSettled(call: SettledCall): void }): Pick<RuntimeToolPipeline, 'run'>;
  tools(job: AssignmentJob): Promise<Tool[]>;
  providerOf(tool: Tool): { providerId: string } | undefined;
  /** The text of the identity and task paragraphs, which is assembled by context (04 Section 4.1); circular unread model text.*/
  brief(job: AssignmentJob): { system: string; task: string };
  clock: Clock;
  /** Waiting.waitId. */
  ids: Pick<IdGenerator, 'next'>;
  limits?: { maxSteps?: number; noCompletion?: number };
}

type Yield = NonNullable<SettledCall['yield']>;

/** done Result: Failures are cause-driven, and collaborative programming is done accordingly assignment.failed (04 Section 3.1)*/
export type RunEnd = Awaited<AgentRun['done']>;

const MAX_STEPS = 200;
const NO_COMPLETION = 3;
const RULES_VERSION = 'agent-loop-1';
const FINAL: Readonly<Partial<Record<AssignmentStatus, RunEnd['outcome']>>> = { completed: 'completed', failed: 'failed', cancelled: 'cancelled', interrupted: 'interrupted' };
const MODEL_CANCEL: Readonly<Record<PauseReason, 'pause' | 'takeover'>> = { budget: 'pause', user: 'pause', takeover: 'takeover' };

function isLoopWorld(state: unknown): state is LoopWorld {
  return typeof state === 'object' && state !== null && typeof Reflect.get(state, 'assignments') === 'object';
}

/** Summary value of one step to text only (4.7)text_only).check:modeltext The exemption is limited to this function: summary only, no resolution, no setting, no log.*/
function textDigest(message: ModelMessage): string {
  return sha256Hex(utf8Bytes(message.content.map((p) => (p.type === 'text' ? p.text : '')).join('')));
}

const OVERFLOW_TEXT = '上下文超过模型容量，压缩后仍放不下；请换一个容量更大的模型重试';
const REPLY_TIMEOUT = '对方没有在期限内回答';
type Section = [ManifestSegmentInput['kind'], unknown];
function sectionsOf(system: string, task: string, instructions: ModelMessage[], summary: ModelMessage[], history: ModelMessage[]): Section[] {
  return [['identity', system], ['task', task], ...(instructions.length === 0 ? [] : [['instructions', instructions] satisfies Section]), ...(summary.length === 0 ? [] : [['summary', summary] satisfies Section]), ['history', history]];
}
function taskMessage(task: string): ModelMessage {
  return { role: 'user', label: { kind: 'task' }, content: [{ type: 'text', text: task }] };
}
function toModelParts(parts: ToolResultPart[]): ({ type: 'text'; text: string } | { type: 'image'; image: BlobRef })[] {
  return parts.map((p) => (p.kind === 'image' ? { type: 'image', image: p.blob } : { type: 'text', text: p.kind === 'text' ? p.text : p.note }));
}

export class BuiltinAgentRuntime implements AgentRuntime {
  readonly #deps: AgentLoopDeps;
  constructor(deps: AgentLoopDeps) { this.#deps = deps; }
  start(job: AssignmentJob, host: SubAgentHost): AgentRun {
    return new Loop(this.#deps, job, withReportStatus(host, this.#deps.journal, job));
  }
}

class Loop implements AgentRun {
  readonly done: Promise<RunEnd>;
  readonly #d: AgentLoopDeps;
  readonly #job: AssignmentJob;
  readonly #host: SubAgentHost;
  readonly #guard = new LoopGuard();
  readonly #tools = new AbortController();
  readonly #history = new History();
  /** This step was said by the service provider to be too long, and has been compressed once.*/
  #overflowed = false;
  #notices: { kind: NoticeKind; text: string }[] = [];
  #pause: PauseReason | undefined;
  #stopped: StopReason | undefined;
  #model: AbortController | undefined;
  #aborted: ModelCallId | undefined;
  #wake: (() => void) | undefined;
  #idle: (() => void)[] = [];
  #batch: StopOutcome['tools'] = [];
  #found: AgentLoopDetectedData[] = [];
  readonly #failed = new Set<ToolCallId>();
  /** This batch of models gives you a call; outside the sandbox, the settlement is not reruning to the original call that just came through (lines by line, sequentially).*/
  #calls = new Set<ToolCallId>();
  #last: ToolCallId | undefined;
  readonly #retried = new Map<ToolCallId, ToolCallId>();
  #started = false;
  #finished = false;
  /** The first item in this instalment (04 Section 3.5).*/
  #yielded: Yield | undefined;
  /** The one that was not there when he woke up.*/
  #open: Yield | undefined;
  /** I've been in.inbox# I've never seen a model call #undelivered Next time you're stopped from the preparation phase.*/
  readonly #taken = new Set<MessageId>();
  #undelivered: MessageId[] = [];
  /** I've been in.inbox Instructions, as in the message: not yet used with the model that has begun includes# In the #unlisted. */
  readonly #seen = new Set<Seq>();
  #unlisted: Seq[] = [];
  #carried: InboxInstruction[] = [];
  readonly #mine: InboxInstruction[] = [];
  #prior: ReturnType<typeof resumeInstructions> | undefined;
  #step = 0;
  #nudges = 0;
  readonly #dir: AttachmentDir;

  constructor(deps: AgentLoopDeps, job: AssignmentJob, host: SubAgentHost) {
    this.#d = deps;
    this.#job = job;
    this.#host = host;
    this.#dir = new AttachmentDir(tmpdir(), deps.journal.blobs);
    this.done = this.#main();
  }

  /** Just wake up: wake up and read what the extrapolation sees, not the text of the notice.
 * "Step-into-time" is the word for the "sequence"urgent (04 Section 4.3): Only call off ongoing models, without touching tools.*/
  notify(input: RunInput): void {
    if (input.kind === 'instruction' && this.#instructionUrgent(input.seq)) this.#model?.abort('urgent_instruction');
    this.#wake?.();
  }

  #instructionUrgent(seq: Seq): boolean {
    return this.#d.journal.view().instructions[seq]?.urgent === true;
  }

  pause(reason: PauseReason): Promise<void> {
    this.#pause = reason;
    this.#model?.abort(MODEL_CANCEL[reason]);
    if (this.#finished || this.#wake !== undefined) return Promise.resolve();
    return new Promise((resolve) => { this.#idle.push(resolve); });
  }

  resume(): void {
    this.#pause = undefined;
    this.#wake?.();
  }

  async stop(reason: StopReason): Promise<StopOutcome> {
    this.#stopped = reason;
    this.#model?.abort('stop');
    this.#tools.abort(reason === 'service_stopping' ? SERVICE_STOPPING : 'stop');
    this.#wake?.();
    await this.done;
    return { ...(this.#aborted === undefined ? {} : { abortedModelCall: this.#aborted }), tools: this.#batch };
  }

  #state(world: LoopWorld = this.#d.journal.view()): LoopWorld['assignments'][string] | undefined {
    return world.assignments[this.#job.assignmentId];
  }

  #ended(): RunEnd | undefined {
    const fromStatus = FINAL[this.#state()?.status.value ?? 'cancelled' as AssignmentStatus];
    if (fromStatus !== undefined) return { outcome: fromStatus };
    if (this.#stopped !== undefined) return { outcome: this.#stopped === 'service_stopping' ? 'interrupted' : 'cancelled' };
    return undefined;
  }

  #held(): boolean {
    const s = this.#state();
    return this.#pause !== undefined || s?.paused === true || s?.takenOver === true;
  }

  /** Write tool.call_started, model.call_started The premise of the time (5.3 Step 5, 3.2 Article 7); the reasons given are taken into account in the line of reference by. */
  readonly #startGuard = (state: unknown): true | { reject: string } => {
    const s = isLoopWorld(state) ? this.#state(state) : undefined;
    if (this.#stopped !== undefined || s === undefined || s.status.value !== 'running') return { reject: 'stop' };
    if (this.#pause === 'takeover' || s.takenOver) return { reject: 'takeover' };
    if (this.#pause !== undefined || s.paused) return { reject: 'paused' };
    return true;
  };

  async #main(): Promise<RunEnd> {
    try {
      return await this.#loop();
    } finally {
      this.#finished = true;
      for (const resolve of this.#idle.splice(0)) resolve();
    }
  }

  async #loop(): Promise<RunEnd> {
    const tools = await this.#d.tools(this.#job);
    const pipeline = this.#d.pipeline({ startGuard: this.#startedBy, onSettled: (c) => this.#settled(c) });
    const { system, task } = this.#d.brief(this.#job);
    const seen = this.#instructions().filter((i) => i.includedIn !== undefined);
    if (this.#job.resume === undefined) {
      this.#carried = seen;
      // The first call for new assignment listed the instructions brought; calculated includedIn Still only the first time.
      this.#unlisted = seen.map((i) => i.seq);
    } else {
      const restored = await restoreContext(this.#d.journal, this.#job);
      if (!restored.ok) return this.#fail('internal', restored.message);
      const prior = resumeInstructions(restored.instructions, restored.compactedThrough !== undefined, seen, restored.firstSeq);
      this.#carried = prior.carried;
      this.#mine.push(...prior.mine);
      this.#prior = prior;
      this.#unlisted = [];
      this.#history.seed(restored.step, restored.history, restored.summary, restored.compactedThrough);
      this.#step = restored.step;
      for (const call of restored.calls) {
        this.#guard.recordCall(call);
        this.#history.recordCall(call.tool, call.status, call.resultText);
      }
      if (restored.notice !== undefined) this.#notice('resumed_after_restart', restored.notice);
    }
    const maxSteps = this.#d.limits?.maxSteps ?? MAX_STEPS;
    for (;;) {
      const ended = this.#ended();
      if (ended !== undefined) return ended;
      if (this.#held()) {
        await this.#between();
        continue;
      }
      if (this.#step >= maxSteps) return this.#fail('step_limit', `已经调用了 ${maxSteps} 次模型，超过每次委派的上限`);
      // 3.2 Article 5: Before the original order has arrived, and there are no new instructions or messages, then you return to waiting. If new input comes, you call the model first.
      if (this.#stillWaiting() && this.#fresh().length === 0 && !this.#freshMessages()) {
        const y = this.#open;
        if (y !== undefined) {
          const back = await this.#wait(y);
          if (back !== undefined) return back;
          continue;
        }
      }
      const fixed = bytesOf(system) + bytesOf(task);
      const tight = await this.#beforeCall(system, task, fixed);
      if (tight !== undefined) return tight;
      const req = await this.#request(system, task, tools);
      const ctl = new AbortController();
      this.#model = ctl;
      const out = await this.#d.model.call(req, { signal: ctl.signal, guard: this.#startGuard });
      this.#model = undefined;
      await this.#delivered(out.ok ? out.response.callId : out.failure.stage === 'prepare' ? undefined : out.failure.callId);
      if (!out.ok) {
        if (out.failure.kind === 'cancelled') {
          if (this.#stopped !== undefined) this.#aborted = out.failure.callId;
          continue;
        }
        this.#step += 1;
        if (out.failure.kind !== 'context_overflow') return this.#fail('model', out.failure.message, out.failure.callId);
        const retried = await this.#overflow(system, task, fixed, out.failure.message, out.failure.callId);
        if (retried !== undefined) return retried;
        continue;
      }
      this.#step += 1;
      this.#overflowed = false;
      const res = out.response;
      this.#history.called(res.usage.quality === 'missing' ? undefined : res.usage.input);
      this.#history.push(this.#step, res.message);
      if (res.toolCalls.length === 0) {
        const end = await this.#textOnly(res.message, res.stopReason);
        if (end !== undefined) return end;
        continue;
      }
      this.#nudges = 0;
      this.#batch = [];
      this.#found = [];
      this.#calls = new Set(res.toolCalls.map((c) => c.toolCallId));
      const ctx: ToolCallBatchContext = {
        agent: this.#job.agent, assignmentId: this.#job.assignmentId, rootTaskId: this.#job.rootTaskId, tools, signal: this.#tools.signal,
        workspace: this.#job.workspace, layers: this.#job.layers, collab: this.#host,
      };
      const results = await pipeline.run({ modelCallId: res.callId, calls: res.toolCalls.map((c) => ({ toolCallId: c.toolCallId, name: c.name, args: c.args })) }, ctx);
      this.#history.push(this.#step, {
        role: 'tool', label: { kind: 'tool_results', ref: res.callId },
        content: res.toolCalls.map((c, i) => ({
          type: 'tool_result', toolCallId: c.toolCallId, providerCallId: c.providerCallId, content: toModelParts(results[i] ?? []),
          isError: this.#failed.has(this.#retried.get(c.toolCallId) ?? c.toolCallId),
        })),
      });
      const stuck = await this.#report(this.#found);
      if (stuck !== undefined) return stuck;
      const wait = this.#yielded;
      this.#yielded = undefined;
      if (wait !== undefined) {
        const end = await this.#wait(wait);
        if (end !== undefined) return end;
      }
      if (this.#batch.some((b) => b.outcome === 'not_started') && this.#held()) this.#notice('paused_calls', NOTICE_TEXT.paused_calls);
    }
  }

  /** Presume check for pipe lines: release means this call is written.tool.call_started It's over. It's "started, not finished."*/
  readonly #startedBy = (state: unknown): true | { reject: string } => {
    const verdict = this.#startGuard(state);
    if (verdict === true) this.#started = true;
    return verdict;
  };

  #settled(c: SettledCall): void {
    const started = this.#started;
    this.#started = false;
    if (c.yield !== undefined) this.#yielded ??= c.yield;
    const outcome: StopOutcome['tools'][number]['outcome'] =
      c.outcome ?? (c.by !== undefined ? 'not_started' : c.status === 'ok' || c.status === 'failed' ? 'finished' : started ? 'unknown' : 'not_started');
    if (c.status !== 'ok') this.#failed.add(c.toolCallId);
    this.#history.recordCall(c.tool, c.status, c.resultText);
    if (this.#calls.has(c.toolCallId)) this.#last = c.toolCallId;
    else if (this.#last !== undefined) this.#retried.set(this.#last, c.toolCallId);
    this.#batch.push({ toolCallId: c.toolCallId, outcome });
    this.#found.push(...this.#guard.recordCall({
      toolCallId: c.toolCallId, tool: c.tool, argsHash: c.argsHash, status: c.status,
      ...(c.resultText === undefined ? {} : { resultText: c.resultText }), ...(c.pollable === true ? { pollable: true } : {}),
    }));
  }

  /** 3.4: Write only. The original wait is not yet there, this time, not counting the call.*/
  async #textOnly(message: ModelMessage, stopReason: string): Promise<RunEnd | undefined> {
    if (this.#stillWaiting()) return undefined;
    const warning = this.#guard.recordTextOnly(textDigest(message));
    if (warning !== null) await this.#report([warning]);
    this.#nudges += 1;
    const limit = this.#d.limits?.noCompletion ?? NO_COMPLETION;
    const refused = stopReason === 'refused' || stopReason === 'content_filter';
    if (this.#nudges >= limit) return this.#fail('no_completion', refused ? `连续 ${limit} 次被模型或服务商拒绝` : `连续 ${limit} 次只写文字、没有调用 complete 或 fail`);
    if (refused) this.#notice('refused', NOTICE_TEXT.refused);
    else if (stopReason === 'max_tokens') this.#notice('max_tokens', NOTICE_TEXT.max_tokens);
    else this.#notice('nudge_finish', nudgeText(this.#job));
    return undefined;
  }

  /** Write agent.loop_detected; end if you have a stuck (4.7) and remind next call.*/
  async #report(found: AgentLoopDetectedData[]): Promise<RunEnd | undefined> {
    if (found.length === 0) return undefined;
    const { agentId } = this.#job.agent;
    await this.#d.journal.append(found.map((data): EventDraft => ({
      type: 'agent.loop_detected', provenance: 'observed', actor: { kind: 'agent', agentId }, scope: this.#scope(), corr: this.#job.assignmentId, data,
    })));
    if (found.some((f) => f.level === 'stuck')) return this.#fail('stuck', '原地打转：同一件事反复做、结果不变');
    for (const f of found) {
      if (f.rule === 'repeat') this.#notice('loop_warning', loopWarningNotice(f.count));
      else if (f.rule === 'failing') this.#notice('loop_warning', failingWarningNotice(f.count));
    }
    return undefined;
  }

  #notice(kind: NoticeKind, text: string): void {
    if (!this.#notices.some((n) => n.kind === kind)) this.#notices.push({ kind, text });
  }

  #fail(kind: AssignmentError['kind'], message: string, modelCallId?: ModelCallId): RunEnd {
    return { outcome: 'failed', error: { kind, message, ...(modelCallId === undefined ? {} : { modelCallId }) } };
  }

  #scope(): Scope {
    return { rootTaskId: this.#job.rootTaskId, taskId: this.#job.taskId, agentId: this.#job.agent.agentId, assignmentId: this.#job.assignmentId };
  }

  /** Stop between two steps: tell me what to do.pause () People, etc.resume, notify or stop Wake up; yes.deadline And the point is awake.*/
  async #between(deadline?: EpochMs): Promise<void> {
    for (const resolve of this.#idle.splice(0)) resolve();
    const timer = new AbortController();
    await new Promise<void>((resolve) => {
      this.#wake = resolve;
      // No, no.await: When someone else wakes up timer.abort () Jean sleep To abort the refusal; at point, the suspension was just waking up and then re-recycling the time.
      if (deadline !== undefined) void this.#d.clock.sleep(Math.max(0, deadline - this.#d.clock.now()), timer.signal).then(() => resolve(), () => resolve());
    });
    timer.abort();
    this.#wake = undefined;
  }

  /** 3.5: Between two steps and so on; organized waiting_ended Do not fill (I-11). */
  async #wait(y: Yield): Promise<RunEnd | undefined> {
    this.#open = y;
    const { agentId } = this.#job.agent;
    const waitId = this.#d.ids.next('wai');
    await this.#write('agent.waiting_started', { agentId, waitId, on: y.on });
    this.#batch = [];
    const open = (): boolean => waitOpen(this.#d.journal.view() as object, agentId, waitId);
    const end = (o: WaitOutcome): Promise<unknown> => this.#write('agent.waiting_ended', { agentId, waitId, outcome: o });
    for (;;) {
      const ended = this.#ended();
      if (ended !== undefined) {
        if (open()) await end(ended.outcome === 'interrupted' ? 'interrupted' : 'cancelled');
        this.#open = undefined;
        return ended;
      }
      if (!open()) { this.#open = undefined; return this.#ended() ?? { outcome: 'completed' }; }
      const outcome = this.#wokenBy(y.on);
      if (outcome !== undefined) {
        await end(outcome);
        if (outcome === 'satisfied') this.#open = undefined;
        return undefined;
      }
      if (y.deadline !== undefined && this.#d.clock.now() >= y.deadline) {
        await end('timeout');
        this.#open = undefined;
        this.#notice('reply_timeout', REPLY_TIMEOUT);
        return undefined;
      }
      await this.#between(y.deadline);
    }
  }

  /** Send this to me.Agent I haven't heard from the model yet.*/
  #freshMessages(): boolean {
    return pendingFor(this.#d.journal.view().messages, this.#job.agent.agentId, this.#job.assignmentId, this.#job.rootTaskId).some((m) => !this.#taken.has(m.messageId));
  }

  /** 3.4: The original wait is not yet due and it's not expired. Answers are cleared when the deadline is reached or has passed; the expiry is replaced by "the other party has not answered within the deadline".*/
  #stillWaiting(): boolean {
    const y = this.#open;
    if (y === undefined) return false;
    if (y.on.kind === 'reply' && answered(this.#d.journal.view().messages, y.on.messageId)) {
      this.#open = undefined;
      return false;
    }
    if (y.on.kind === 'upstream') return upstreamDone(this.#d.journal.view(), y.on.taskIds) ? (this.#open = undefined, false) : true;
    if (y.deadline !== undefined && this.#d.clock.now() >= y.deadline) {
      this.#open = undefined;
      this.#notice('reply_timeout', REPLY_TIMEOUT);
      return false;
    }
    return true;
  }
  #wokenBy(on: WaitTarget): WaitOutcome | undefined {
    if (on.kind === 'reply' && answered(this.#d.journal.view().messages, on.messageId)) return 'satisfied';
    if (on.kind === 'upstream') return upstreamDone(this.#d.journal.view(), on.taskIds) ? 'satisfied' : undefined;
    if (this.#fresh().length > 0) return 'instruction';
    return this.#freshMessages() ? 'woken' : undefined;
  }

  #instructions(): InboxInstruction[] {
    return instructionsFor(this.#d.journal.view().instructions, this.#job.agent.agentId, this.#job.taskId);
  }

  /** No sign of instructions yet: No one in the calculations.includedIn And this assignment was confiscated.inbox. */
  #fresh(): InboxInstruction[] {
    return this.#instructions().filter((i) => i.includedIn === undefined && !this.#seen.has(i.seq));
  }

  #instructionsSegment(): ModelMessage[] {
    const prior = this.#prior;
    return segmentInstructions(prior?.kept, this.#history.compactedThrough() !== undefined, this.#carried, this.#mine, prior?.already, (attachment) => this.#attachmentPath(attachment), seesImages(this.#d.model.capabilities(this.#job.modelRef)), (attachment) => this.#dir.isPurged(this.#job.agent.agentId, this.#job.rootTaskId, attachment.ref));
  }

  #attachmentPath(attachment: UserAttachment): string {
    const known = this.#dir.knownPath(this.#job.agent.agentId, this.#job.rootTaskId, attachment.ref);
    return known ?? attachmentPath(tmpdir(), this.#job.agent.agentId, this.#job.rootTaskId, attachment.ref, attachment.name);
  }

  async #pack(task: string, more: readonly UserAttachment[]) {
    const taskItems = taskAttachmentsOf(this.#d.journal.view(), this.#job.taskId);
    await this.#dir.prepare(this.#job.agent.agentId, this.#job.rootTaskId, [...taskItems, ...more]);
    return attachmentPack(task, taskItems, more, (attachment) => this.#attachmentPath(attachment), seesImages(this.#d.model.capabilities(this.#job.modelRef)), (attachment) => this.#dir.isPurged(this.#job.agent.agentId, this.#job.rootTaskId, attachment.ref));
  }

  /** 4.3: Enter this one.model.call_started The instructions and the message, the call starts (not being stopped during the preparation phase), is counted, delivered.*/
  async #delivered(callId: ModelCallId | undefined): Promise<void> {
    if (callId === undefined) return;
    this.#unlisted = [];
    if (this.#undelivered.length === 0) return;
    const ids = this.#undelivered;
    this.#undelivered = [];
    const { agentId } = this.#job.agent;
    await this.#d.journal.append(ids.map((messageId): EventDraft => ({
      type: 'message.delivered', provenance: 'observed', actor: { kind: 'agent', agentId }, scope: this.#scope(), corr: messageId, data: { messageId, modelCallId: callId },
    })));
  }

  #write(type: EventType, data: unknown): Promise<unknown> {
    return this.#d.journal.append([{ type, provenance: 'observed', actor: { kind: 'agent', agentId: this.#job.agent.agentId }, scope: this.#scope(), corr: this.#job.assignmentId, data }]);
  }

  /** 3.2 Article 6: Pre-call estimates, 70% of capacity, compression; no alternative step, more than 90%, fails (4.6%).*/
  async #beforeCall(system: string, task: string, fixed: number): Promise<RunEnd | undefined> {
    const capacity = this.#d.model.capabilities(this.#job.modelRef)?.contextWindow ?? null;
    if (capacity === null) return undefined;
    const estTokens = this.#history.estimate(fixed);
    const action = compactionAction({ estTokens, capacity, steps: this.#history.steps() });
    if (action.kind === 'call') return undefined;
    if (action.kind === 'overflow') return this.#fail('context_overflow', OVERFLOW_TEXT);
    return this.#compact(action.plan, { system, task, fixed, estTokens, capacity });
  }

  /** The service provider said it was too long (4.6, last): before it was compressed, it would be compressed again immediately, or it would fail.*/
  async #overflow(system: string, task: string, fixed: number, message: string, callId: ModelCallId): Promise<RunEnd | undefined> {
    if (this.#overflowed) return this.#fail('context_overflow', message, callId);
    this.#overflowed = true;
    const capacity = this.#d.model.capabilities(this.#job.modelRef)?.contextWindow ?? null;
    const plan = planCompaction({ steps: this.#history.steps(), capacity: capacity ?? 0 });
    if (plan === null) return this.#fail('context_overflow', message, callId);
    return this.#compact(plan, { system, task, fixed, estTokens: this.#history.estimate(fixed), capacity });
  }

  /** 4.6: The steps to replace the same model summary leave only the list of facts; agent.context_compacted I'll be on the next call.*/
  #compact(plan: CompactionPlan, at: { system: string; task: string; fixed: number; estTokens: number; capacity: number | null }): Promise<RunEnd | undefined> {
    return compactHistory({
      job: this.#job, blobs: this.#d.journal.blobs, history: this.#history, scope: () => this.#scope(),
      fail: (kind, message, callId) => this.#fail(kind, message, callId),
      summarize: (system, task, replaced) => this.#summarize(system, task, replaced),
      append: (data) => this.#d.journal.append([{
        type: 'agent.context_compacted', provenance: 'observed', actor: { kind: 'agent', agentId: this.#job.agent.agentId }, scope: this.#scope(), corr: this.#job.assignmentId, data,
      }]),
    }, plan, at);
  }

  /** Summary Call(s)purpose summary, the costs are always included; not one step (tentative). Rejected, failed, cancelled, treated as "failed summary".*/
  async #summarize(system: string, task: string, replaced: ModelMessage[]): Promise<{ message: ModelMessage; callId: ModelCallId } | undefined> {
    const summary = [...this.#history.summary()];
    const prompt: ModelMessage = { role: 'user', label: { kind: 'rules', ref: SUMMARY_PROMPT.version }, content: [{ type: 'text', text: SUMMARY_PROMPT.text }] };
    const pack = await this.#pack(task, [...this.#carried, ...this.#mine].flatMap((item) => item.userAttachments ?? []));
    const instructions = this.#instructionsSegment();
    const shown = retainRecentToolImages(replaced, (toolCallId) => imageRecordFrom(this.#d.journal.view(), toolCallId));
    const sections = sectionsOf(system, pack.taskText, instructions, summary, shown);
    const includes = { instructions: [], messages: [], reports: [], notices: [], ...(pack.refs.length === 0 ? {} : { userAttachments: pack.refs }) };
    const ctl = new AbortController();
    this.#model = ctl;
    const out = await this.#d.model.call({
      model: this.#job.modelRef, system, messages: [taskMessage(pack.taskText), ...pack.taskImages, ...instructions, ...pack.moreImages, ...summary, ...shown, prompt], tools: [],
      meta: { purpose: 'summary', scope: this.#scope(), actor: { kind: 'agent', agentId: this.#job.agent.agentId }, ...manifestFields(await this.#manifest(sections, [], includes, pack)), includes },
    }, { signal: ctl.signal, guard: this.#startGuard });
    this.#model = undefined;
    return out.ok ? { message: out.response.message, callId: out.response.callId } : undefined;
  }

  /** 4.1. Lists of the paragraphs in the order in which they are listed, with short names for external content.*/
  #manifest(sections: Section[], tools: Tool[], includes: ContextIncludes, pack?: { externalTask: { kind: 'attachment'; ref: string }[]; externalInstructions: { kind: 'attachment'; ref: string }[] }): Promise<{ ref: BlobRef; sources?: CallSource[] }> {
    const named = [
      ...taskAttachmentsOf(this.#d.journal.view(), this.#job.taskId),
      ...[...this.#carried, ...this.#mine].flatMap((item) => item.userAttachments ?? []),
    ];
    return contextManifest(
      { job: this.#job, blobs: this.#d.journal.blobs, history: this.#history }, sections, tools, includes,
      (tool) => this.#d.providerOf(tool), RULES_VERSION, this.#step + 1, pack, attachmentSourceNames(named),
      this.#d.journal.read({ types: ['tool.call_requested'] }),
    );
  }

  async #request(system: string, task: string, tools: Tool[]): Promise<ModelRequest> {
    const freshInstructions = this.#fresh();
    const pack = await this.#pack(task, [...this.#carried, ...this.#mine, ...freshInstructions].flatMap((item) => item.userAttachments ?? []));
    const sees = seesImages(this.#d.model.capabilities(this.#job.modelRef));
    const allowed = new Set([...pack.externalTask, ...pack.externalInstructions].map((item) => item.ref));
    for (const i of freshInstructions) {
      this.#seen.add(i.seq);
      this.#unlisted.push(i.seq);
      this.#mine.push(i);
      this.#history.push(this.#step + 1, inboxInstruction(i, (attachment) => this.#attachmentPath(attachment), sees, (attachment) => this.#dir.isPurged(this.#job.agent.agentId, this.#job.rootTaskId, attachment.ref)));
      const images = renderAttachments((i.userAttachments ?? []).map((attachment) => toAttachmentView(attachment, this.#attachmentPath(attachment), this.#dir.isPurged(this.#job.agent.agentId, this.#job.rootTaskId, attachment.ref))), sees, allowed).messages;
      for (const image of images) this.#history.push(this.#step + 1, image);
    }
    const fresh = pendingFor(this.#d.journal.view().messages, this.#job.agent.agentId, this.#job.assignmentId, this.#job.rootTaskId).filter((m) => !this.#taken.has(m.messageId));
    for (const m of fresh) {
      this.#taken.add(m.messageId);
      this.#undelivered.push(m.messageId);
      this.#history.push(this.#step + 1, inboxMessage(m));
    }
    const notices = this.#notices;
    this.#notices = [];
    if (notices.length > 0) this.#history.push(this.#step + 1, { role: 'user', label: { kind: 'notice' }, content: notices.map((n) => ({ type: 'text', text: n.text })) });
    const summary = [...this.#history.summary()];
    const history = retainRecentToolImages(this.#history.messages(), (toolCallId) => imageRecordFrom(this.#d.journal.view(), toolCallId));
    const instructions = this.#instructionsSegment();
    const carriedImages = renderAttachments(this.#carried.flatMap((item) => item.userAttachments ?? []).map((attachment) => toAttachmentView(attachment, this.#attachmentPath(attachment), this.#dir.isPurged(this.#job.agent.agentId, this.#job.rootTaskId, attachment.ref))), sees, allowed).messages;
    const sections = sectionsOf(system, pack.taskText, instructions, summary, history);
    const includes = {
      instructions: [...this.#unlisted], messages: [...this.#undelivered], reports: [], notices: notices.map((n) => n.kind),
      ...(pack.refs.length === 0 ? {} : { userAttachments: pack.refs }),
    };
    // TODO (P1-17-2 I've been assigned to work hours.job.modelRef; modified model effective from next call (04 Section 2.2) not done.
    return {
      model: this.#job.modelRef, system, messages: [taskMessage(pack.taskText), ...pack.taskImages, ...instructions, ...carriedImages, ...summary, ...history],
      tools: tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })),
      meta: { purpose: this.#job.purpose === 'plan' ? 'plan' : 'step', scope: this.#scope(), actor: { kind: 'agent', agentId: this.#job.agent.agentId }, ...manifestFields(await this.#manifest(sections, tools, includes, pack)), includes },
    };
  }
}
