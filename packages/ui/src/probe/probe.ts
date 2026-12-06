// 显示状态导出 DisplayStateProbe 最小版（07 第 15 节）：自动化测试（Playwright）经它读“画面当前算出来的是什么”，不靠截图猜。
// 只读：不含凭据，不含画面上没有的业务数据，不能发命令。地址片段带 probe=1 才挂出（15.3），代码始终编进去，不带时没人造它、不记帧、不占内存。
// 帧 = 状态容器换出一份新快照的那一刻（画面时钟的一帧）。帧里有“等你处理”（07 第 8.1、15.1 节）。
// 场景相关的字段、动作日志仍没有（阶段 1 没有动作，motions 恒为空；场景是阶段 3）。
import type { ConnectionState } from '@product/client';
import { inboxItems, type InboxItem, type Projected, type WorldState } from '@product/projection';
import type { AgentId, ApprovalId, AssignmentId, EpochMs, MessageId, Seq, TaskId, ToolCallId } from '@product/protocol';
import type { ClockEnv, FrameClock } from '../clock/frameClock.js';
import { parseFragment } from '../store/fragment.js';
import type { ViewKind } from '../store/local.js';
import { selectBanners, type Banner } from '../store/select/banners.js';
import { effectiveRoot, selectChat, type ChatEntry } from '../store/select/chat.js';
import type { StoreSnapshot, UiStore } from '../store/store.js';
import { probeAgents, type ProbeAgent } from './activity.js';

export type { ProbeAgent, ProbeActivityKind } from './activity.js';

/** 15.3：留最近 600 帧。 */
export const PROBE_CAPACITY = 600;

export interface ProbeFrame {
  /** 从 1 起，每帧加 1。 */
  readonly frameId: number;
  /** 这一帧用的 now（服务器时间）。 */
  readonly at: EpochMs;
  /** 画完时的本地时间（页面起点的系统时间加单调时间，毫秒）。 */
  readonly wallAt: number;
  readonly headSeq: Seq;
  readonly mode: 'live' | 'replay';
  readonly speed: number;
  readonly connection: ConnectionState['kind'];
  readonly view: ViewKind;
  readonly rootTaskId: TaskId | null;
  readonly selection: { readonly agentId?: AgentId; readonly taskId?: TaskId };
  readonly agents: readonly ProbeAgent[];
  /** 页面上这一刻的横幅（07 第 4 节），顺序和页面一致；折叠成“还有 N 条”之前的全部。没有就是空数组。 */
  readonly banners: readonly ProbeBanner[];
  /** 这一刻的“等你处理”（07 第 8.1 节），顺序与推算一致。 */
  readonly inbox: readonly InboxItem[];
}

export type ProbeBanner = Pick<Banner, 'id' | 'tone' | 'text' | 'closable'> & { readonly detail?: string };

export interface ProbeChatEntry {
  readonly kind: ChatEntry['kind'];
  /** 条目的稳定键（和界面里的 key 一致）。 */
  readonly key: string;
  /** 条目依据的执行记录序号。 */
  readonly seqs: readonly Seq[];
  readonly toolCallId?: ToolCallId;
  readonly approvalId?: ApprovalId;
  readonly messageId?: MessageId;
  readonly assignmentId?: AssignmentId;
  /** 补充指示：Agent 看到了没有（第一次被列进模型调用的输入就算看到）。 */
  readonly seen?: boolean;
  /** 工具调用、委派、消息、审批当前的状态（系统的状态名，不是模型写的字）。 */
  readonly status?: string;
}

export interface DisplayStateProbe {
  readonly version: 1;
  /** 最近一次画的帧；还没画过（登录前、第一份快照前）是 null。 */
  current(): ProbeFrame | null;
  /** 等 frameId 比 afterFrameId 大的第一帧画完；已经有就立刻给（要的帧已被挤出缓冲就给最老的新帧）；超时拒绝。 */
  next(afterFrameId: number, timeoutMs: number): Promise<ProbeFrame>;
  /** 等画面时钟空闲（没有排着的帧、不在动画），给最近一帧；超时拒绝。 */
  settled(timeoutMs: number): Promise<ProbeFrame>;
  /** 页面打开以来开始过的动作；阶段 1 没有动作，恒为空。 */
  motions(): readonly never[];
  /** 当前根任务已载入的对话条目，按显示顺序。 */
  chatEntries(): ProbeChatEntry[];
}

export type RunningProbe = DisplayStateProbe & { stop(): void };

/** 地址片段里有没有 probe=1（只认这一种写法）。 */
export function probeRequested(hash: string): boolean {
  return parseFragment(hash).extra.some(([key, value]) => key === 'probe' && value === '1');
}

function entryOf(entry: ChatEntry): ProbeChatEntry {
  const base = { kind: entry.kind, key: entry.key };
  switch (entry.kind) {
    case 'user_request': return { ...base, seqs: [...entry.task.status.basis], status: entry.task.status.value };
    case 'instruction': return { ...base, seqs: [entry.instruction.seq], seen: entry.seen };
    case 'user_message': return { ...base, seqs: [entry.message.seq], messageId: entry.message.messageId, status: entry.message.status.value };
    case 'question': return { ...base, seqs: [entry.message.seq], messageId: entry.message.messageId, status: entry.message.status.value, ...(entry.assignment === undefined ? {} : { assignmentId: entry.assignment.assignmentId }) };
    case 'assignment': return { ...base, seqs: [...entry.assignment.status.basis], assignmentId: entry.assignment.assignmentId, status: entry.assignment.status.value };
    case 'tool_call': return {
      ...base, seqs: [...entry.call.status.basis], toolCallId: entry.call.toolCallId, ...(entry.approval === undefined ? {} : { approvalId: entry.approval.approvalId }), status: entry.call.status.value,
    };
    case 'approval': return { ...base, seqs: [entry.approval.requestedSeq], approvalId: entry.approval.approvalId, status: entry.approval.status.value };
  }
}

function bannerOf(banner: Banner): ProbeBanner {
  return { id: banner.id, tone: banner.tone, text: banner.text, closable: banner.closable, ...(banner.detail === undefined ? {} : { detail: banner.detail }) };
}

export interface ProbeOptions<S> {
  readonly store: Pick<UiStore<S>, 'getSnapshot' | 'subscribe'>;
  readonly clock: Pick<FrameClock, 'isIdle' | 'onSettled'>;
  readonly env: Pick<ClockEnv, 'localNow' | 'setTimer' | 'clearTimer'>;
  /** 把推算出的世界取成 WorldState（真实的应用里就是它本身，测试用的玩具世界不提供探针）。 */
  readonly worldOf: (world: Readonly<Projected<S>>) => WorldState;
  /** 横幅文字里的绝对时间（“最后更新 …”）的写法，和页面用同一个。 */
  readonly formatTime: (at: EpochMs) => string;
  readonly capacity?: number;
}

export function createDisplayStateProbe<S>(options: ProbeOptions<S>): RunningProbe {
  const { store, clock, env, worldOf, formatTime } = options;
  const capacity = options.capacity ?? PROBE_CAPACITY;
  const frames: ProbeFrame[] = [];
  const waiters = new Set<(frame: ProbeFrame) => void>();
  let frameId = 0;

  const record = (): void => {
    const snapshot: StoreSnapshot<S> = store.getSnapshot();
    const world = worldOf(snapshot.world);
    const root = effectiveRoot(world, snapshot.local.rootTaskId) ?? null;
    const { connection } = snapshot;
    const disconnected = connection.kind === 'disconnected' ? { lastUpdateAt: connection.lastFrameAt ?? connection.since } : undefined;
    frameId += 1;
    const frame: ProbeFrame = {
      frameId, at: snapshot.now, wallAt: env.localNow(), headSeq: snapshot.headSeq,
      mode: snapshot.mode.kind, speed: snapshot.mode.kind === 'live' ? snapshot.mode.speed : 1,
      connection: snapshot.connection.kind, view: snapshot.local.view, rootTaskId: root, selection: { ...snapshot.local.selection },
      agents: probeAgents(world, snapshot.now, disconnected),
      banners: selectBanners({ connection: snapshot.connection, hello: snapshot.hello }, formatTime).map(bannerOf),
      inbox: inboxItems(world),
    };
    frames.push(frame);
    if (frames.length > capacity) frames.splice(0, frames.length - capacity);
    for (const fn of [...waiters]) fn(frame);
  };
  const off = store.subscribe(record);

  const current = (): ProbeFrame | null => frames.at(-1) ?? null;

  const waitWithTimeout = <T,>(what: string, timeoutMs: number, arm: (done: (value: T) => void) => () => void): Promise<T> => new Promise<T>((resolve, reject) => {
    let timer: number | undefined;
    let disarm: (() => void) | undefined;
    const done = (value: T): void => {
      if (timer !== undefined) env.clearTimer(timer);
      disarm?.();
      resolve(value);
    };
    disarm = arm(done);
    timer = env.setTimer(() => {
      disarm?.();
      reject(new Error(`${what}，等了 ${timeoutMs} 毫秒还没有`));
    }, timeoutMs);
  });

  return {
    version: 1,
    current,
    next(afterFrameId, timeoutMs) {
      const have = frames.find((frame) => frame.frameId > afterFrameId);
      if (have !== undefined) return Promise.resolve(have);
      return waitWithTimeout<ProbeFrame>('等下一帧', timeoutMs, (done) => {
        const waiter = (frame: ProbeFrame): void => { if (frame.frameId > afterFrameId) done(frame); };
        waiters.add(waiter);
        return () => { waiters.delete(waiter); };
      });
    },
    settled(timeoutMs) {
      const latest = current();
      if (latest !== null && clock.isIdle()) return Promise.resolve(latest);
      return waitWithTimeout<ProbeFrame>('等画面时钟空闲', timeoutMs, (done) => {
        // 空闲回调只用一次：那一帧还没有帧记下来（登录前）就接着等下一次空闲。
        let off: () => void = () => undefined;
        let active = true;
        const arm = (): void => {
          off = clock.onSettled(() => {
            const frame = current();
            if (!active) return;
            if (frame === null) { arm(); return; }
            done(frame);
          });
        };
        arm();
        return () => { active = false; off(); };
      });
    },
    motions: () => [],
    chatEntries() {
      const snapshot = store.getSnapshot();
      const world = worldOf(snapshot.world);
      const root = effectiveRoot(world, snapshot.local.rootTaskId);
      return root === undefined ? [] : selectChat(world, root).map(entryOf);
    },
    stop() {
      off();
      waiters.clear();
    },
  };
}
