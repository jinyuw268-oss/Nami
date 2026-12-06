// Show Status Export DisplayStateProbe Minimum version (07 sect. 15): Automation testing (Playwright It says, "What's the picture now?" It doesn't depend on the screenshot.
// Read-only: No proof, no business data on the image, no orders. Address clips probe=1 to hang (15.3), code always goes in, nobody makes it, no frame, no memory.
// Frame = the moment the state container replaced a new snapshot. The frame has "Wait for your processing."
// The scene-related fields, the action log is still missing (phase 1 does not move, motions Constantly empty; scene is stage 3).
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

/** 15.3: Keep the nearest 600 frames.*/
export const PROBE_CAPACITY = 600;

export interface ProbeFrame {
  /** From 1, add 1.*/
  readonly frameId: number;
  /** It's for this frame.now (server time)*/
  readonly at: EpochMs;
  /** Local time at the end of the drawing (system time at the beginning of the page plus single-moderation time, millisecond).*/
  readonly wallAt: number;
  readonly headSeq: Seq;
  readonly mode: 'live' | 'replay';
  readonly speed: number;
  readonly connection: ConnectionState['kind'];
  readonly view: ViewKind;
  readonly rootTaskId: TaskId | null;
  readonly selection: { readonly agentId?: AgentId; readonly taskId?: TaskId };
  readonly agents: readonly ProbeAgent[];
  /** This is the banner of the moment on the page (07 Section 4), in the same order as the page; fold "and N"All before the strip. Nothing is empty.*/
  readonly banners: readonly ProbeBanner[];
  /** This moment, "Wait till you take care of it," is the same order as the extrapolation.*/
  readonly inbox: readonly InboxItem[];
}

export type ProbeBanner = Pick<Banner, 'id' | 'tone' | 'text' | 'closable'> & { readonly detail?: string };

export interface ProbeChatEntry {
  readonly kind: ChatEntry['kind'];
  /** The stability key for the entry (and in the interface)key Unanimously.*/
  readonly key: string;
  /** The number of the execution record on which the entry is based.*/
  readonly seqs: readonly Seq[];
  readonly toolCallId?: ToolCallId;
  readonly approvalId?: ApprovalId;
  readonly messageId?: MessageId;
  readonly assignmentId?: AssignmentId;
  /** Additional instructions: Agent See?*/
  readonly seen?: boolean;
  /** Tool calls, assignment, message, approval of current status (system status, not modeled words).*/
  readonly status?: string;
}

export interface DisplayStateProbe {
  readonly version: 1;
  /** The frame of the last painting; it's not done yet.null. */
  current(): ProbeFrame | null;
  /** Wait.frameId- Yeah.afterFrameId The first frame is finished; the frame is already ready; the second frame is ready; the second frame is over.*/
  next(afterFrameId: number, timeoutMs: number): Promise<ProbeFrame>;
  /** When the time is free, give the nearest frame; refuse.*/
  settled(timeoutMs: number): Promise<ProbeFrame>;
  /** Actions that have started since the page was opened; Stage 1 does not have actions, is always empty.*/
  motions(): readonly never[];
  /** The dialogue entries that are already included in the current root mandate, in order of display.*/
  chatEntries(): ProbeChatEntry[];
}

export type RunningProbe = DisplayStateProbe & { stop(): void };

/** Did you get any of that in the address footage?probe= 1.*/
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
  /** Take the world as it was.WorldState The real application is itself, and the test toy world does not provide probes.*/
  readonly worldOf: (world: Readonly<Projected<S>>) => WorldState;
  /** The exact time in the banner text is the same as the page.*/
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
        // The free call is only once: the frame is not written down (before login) and then wait for the next free time.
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
