// 做事循环（04 第 3.2–3.6、4.3、4.7、4.8 节）：一步一次模型调用；等待在两步之间；结束事件由协作编排写。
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

/** 循环要读的推算：WorldState 合这个形状（委派状态的取值照 04b 第 3.3 节）。 */
export interface LoopWorld {
  assignments: Readonly<Record<string, { status: { value: AssignmentStatus }; paused: boolean; takenOver: boolean }>>;
  /** 两步之间收进 inbox 的消息、等的回答到了没有（04b 第 15 节 MessageState）。 */
  messages: InboxMessages;
  /** 用户的指示和 Agent 看到了没有（04b 第 15 节 InstructionState）。 */
  instructions: InboxInstructions;
}

export interface AgentLoopDeps {
  journal: Pick<Journal<LoopWorld>, 'append' | 'view' | 'read'> & { blobs: BlobStore };
  /** capabilities 取容量，判断要不要压缩（04 第 4.6 节）；不认识的模型不压缩。 */
  model: Pick<ModelGateway, 'call' | 'capabilities'>;
  /** 装配时用共享的依赖建管线，再加上这次运行的前提检查和 onSettled（打转计数）。 */
  pipeline(hooks: { startGuard: NonNullable<AppendOptions['guard']>; onSettled(call: SettledCall): void }): Pick<RuntimeToolPipeline, 'run'>;
  tools(job: AssignmentJob): Promise<Tool[]>;
  providerOf(tool: Tool): { providerId: string } | undefined;
  /** 身份和任务两段的文字，由上下文组装给（04 第 4.1 节）；循环不读模型文字。 */
  brief(job: AssignmentJob): { system: string; task: string };
  clock: Clock;
  /** 等待的 waitId。 */
  ids: Pick<IdGenerator, 'next'>;
  limits?: { maxSteps?: number; noCompletion?: number };
}

type Yield = NonNullable<SettledCall['yield']>;

/** done 的结果：失败时带原因，协作编排照它写 assignment.failed（04 第 3.1 节）。 */
export type RunEnd = Awaited<AgentRun['done']>;

const MAX_STEPS = 200;
const NO_COMPLETION = 3;
const RULES_VERSION = 'agent-loop-1';
const FINAL: Readonly<Partial<Record<AssignmentStatus, RunEnd['outcome']>>> = { completed: 'completed', failed: 'failed', cancelled: 'cancelled', interrupted: 'interrupted' };
const MODEL_CANCEL: Readonly<Record<PauseReason, 'pause' | 'takeover'>> = { budget: 'pause', user: 'pause', takeover: 'takeover' };

function isLoopWorld(state: unknown): state is LoopWorld {
  return typeof state === 'object' && state !== null && typeof Reflect.get(state, 'assignments') === 'object';
}

/** 只写文字的一步的摘要值（4.7 text_only）。check:modeltext 的豁免只限这一个函数：只求摘要，不解析、不落盘、不进日志。 */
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
  /** 这一步服务商说过超长、已压缩过一次（04 第 4.6 节）。 */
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
  /** 这一批模型给的调用；结算里不在其中的是沙箱外重跑，归到刚结算的那个原调用（管线逐个、按顺序结算）。 */
  #calls = new Set<ToolCallId>();
  #last: ToolCallId | undefined;
  readonly #retried = new Map<ToolCallId, ToolCallId>();
  #started = false;
  #finished = false;
  /** 这一批里要求等待的第一个（04 第 3.5 节）。 */
  #yielded: Yield | undefined;
  /** 被叫醒后还没到的那一次等待（04 第 3.4 节）。到了或过期就清掉。 */
  #open: Yield | undefined;
  /** 收进过 inbox 的消息；还没随一次已开始的模型调用送出的在 #undelivered（准备阶段被拦下的下一次再列）。 */
  readonly #taken = new Set<MessageId>();
  #undelivered: MessageId[] = [];
  /** 收进过 inbox 的指示，和消息一样：还没随一次已开始的模型调用列进 includes 的在 #unlisted。 */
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

  /** 叫醒就行：醒来读推算看到了什么（指示、消息），不看通知里的正文。
 * “立即”按序号读推算里的 urgent（04 第 4.3 节）：只取消进行中的模型调用，不碰工具。*/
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

  /** 写 tool.call_started、model.call_started 时的前提（5.3 第 5 步、3.2 第 7 条）；给出的原因管线照写进 by。 */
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
      // 新委派第一次调用列出带过来的指示；推算的 includedIn 仍只记最早那次。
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
      // 3.2 第 5 条：原来等的还没到，也没有新的指示或消息，就回到等待。有新输入则先调用模型。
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

  /** 管线用的前提检查：放行就说明这个调用要写 tool.call_started 了，停止时据此报“开始了、没做完”。 */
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

  /** 3.4：只写文字。原来的等待还没到就回到等待，这次不计入催交差。 */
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

  /** 写 agent.loop_detected；有卡住的就结束（4.7），提醒进下一次调用。 */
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

  /** 停在两步之间：告诉等 pause() 的人，等 resume、notify 或 stop 叫醒；给了 deadline 的到点也醒。 */
  async #between(deadline?: EpochMs): Promise<void> {
    for (const resolve of this.#idle.splice(0)) resolve();
    const timer = new AbortController();
    await new Promise<void>((resolve) => {
      this.#wake = resolve;
      // 不 await：先被别的叫醒时 timer.abort() 让 sleep 以中止拒绝；到点、中止都只是叫醒，醒来后循环自己再核对时间。
      if (deadline !== undefined) void this.#d.clock.sleep(Math.max(0, deadline - this.#d.clock.now()), timer.signal).then(() => resolve(), () => resolve());
    });
    timer.abort();
    this.#wake = undefined;
  }

  /** 3.5：两步之间等；编排已写 waiting_ended 则不补写（I-11）。 */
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

  /** 发给这个 Agent、还没随模型调用送出的消息。 */
  #freshMessages(): boolean {
    return pendingFor(this.#d.journal.view().messages, this.#job.agent.agentId, this.#job.assignmentId, this.#job.rootTaskId).some((m) => !this.#taken.has(m.messageId));
  }

  /** 3.4：原来等的还没到、也没过期。回答到了或过了期限就清掉；过期时补“对方没有在期限内回答”。 */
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

  /** 还没看到的指示：推算里没有 includedIn，这次委派也还没收进 inbox。 */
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

  /** 4.3：列进这次 model.call_started 的指示和消息，调用开始了（不是准备阶段就被拦下）才算列过、送达。 */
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

  /** 3.2 第 6 条：调用前估算，超过容量 70% 先压缩；没有可取代的步又超过 90% 就失败（4.6）。 */
  async #beforeCall(system: string, task: string, fixed: number): Promise<RunEnd | undefined> {
    const capacity = this.#d.model.capabilities(this.#job.modelRef)?.contextWindow ?? null;
    if (capacity === null) return undefined;
    const estTokens = this.#history.estimate(fixed);
    const action = compactionAction({ estTokens, capacity, steps: this.#history.steps() });
    if (action.kind === 'call') return undefined;
    if (action.kind === 'overflow') return this.#fail('context_overflow', OVERFLOW_TEXT);
    return this.#compact(action.plan, { system, task, fixed, estTokens, capacity });
  }

  /** 服务商说超长（4.6 末条）：这一步还没压缩过就立即压缩一次再来，否则失败。 */
  async #overflow(system: string, task: string, fixed: number, message: string, callId: ModelCallId): Promise<RunEnd | undefined> {
    if (this.#overflowed) return this.#fail('context_overflow', message, callId);
    this.#overflowed = true;
    const capacity = this.#d.model.capabilities(this.#job.modelRef)?.contextWindow ?? null;
    const plan = planCompaction({ steps: this.#history.steps(), capacity: capacity ?? 0 });
    if (plan === null) return this.#fail('context_overflow', message, callId);
    return this.#compact(plan, { system, task, fixed, estTokens: this.#history.estimate(fixed), capacity });
  }

  /** 4.6：用同一个模型摘要被取代的步，失败就只留事实清单；写 agent.context_compacted 后才做下一次正式调用。 */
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

  /** 摘要调用（purpose summary，费用照常计入）；不算一步（暂定）。被拒、失败、取消都按“摘要失败”处理。 */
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

  /** 按 4.1 的顺序存各段、组上下文清单，并收外来内容的短名。 */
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
    // TODO(P1-17-2) 分派一直用开工时的 job.modelRef；改了模型从下一次调用起生效（04 第 2.2 节）还没做。
    return {
      model: this.#job.modelRef, system, messages: [taskMessage(pack.taskText), ...pack.taskImages, ...instructions, ...carriedImages, ...summary, ...history],
      tools: tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })),
      meta: { purpose: this.#job.purpose === 'plan' ? 'plan' : 'step', scope: this.#scope(), actor: { kind: 'agent', agentId: this.#job.agent.agentId }, ...manifestFields(await this.#manifest(sections, tools, includes, pack)), includes },
    };
  }
}
