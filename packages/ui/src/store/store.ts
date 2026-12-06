// 状态容器（07 第 2.3、3.1–3.3、3.5 节）。界面只有两类状态：推算结果（只来自 client 的快照、推送和命令返回）和界面本地状态。
// - 世界（`world`）由注入的 WorldModel 推算：B 线的 WorldState 合并之前泛型，测试用玩具模型（计划第 1 节）。
// - 通知一帧只发一次：事件随到随推算，但快照对象和订阅者的通知都等画面时钟的下一帧（3.2）；空闲时不排任何帧。
// - 命令不做乐观更新（D-03）：发出后只在 pending 里登记，画面的变化来自之后的那条事件；推送追上返回的 seq 才撤。
// - 服务器时间由 hello、heartbeat 校（3.5），断开时停住；本模块不读任何时钟，时间只经画面时钟和服务器时钟（CR-08）。
import { ApiError, unauthenticatedReason } from '@product/client';
import type { ApiClient, BootstrapStream, ConnectionState } from '@product/client';
import type { Projected } from '@product/projection';
import { API_PREFIX, liveChannelParam } from '@product/protocol';
import type {
  AgentId, CommandId, CommandMap, CommandName, CommandResult, ConnectionTestReport, EpochMs, EventEnvelope, LiveFrame, MessageId, ModelSummary, PlanId, QueryMap, SchemaIssue, Seq,
  Snapshot, StreamFrame, TaskId, UserAttachmentInput,
} from '@product/protocol';
import type { FrameClock, FramePlan } from '../clock/frameClock.js';
import type { ServerClock } from '../clock/serverTime.js';
import { createEventCache } from './eventCache.js';
import { formatFragment, parseFragment } from './fragment.js';
import { defaultLocalState, withoutPending, withPending, type LocalUiState, type PendingCommand } from './local.js';
import { loadPersisted, savePersisted, type KeyValueStorage } from './persist.js';
import { pickFolder, type PickFolderOutcome } from './pickFolder.js';
import { diffRevision, emptyPlanCard, leadNotes, readPlanFacts, type PlanCardSlot } from './select/planCard.js';
import { loadChangedFiles, type ChangedFile } from './select/reassignFiles.js';
import { ROOT_EVENT_TYPES, loadRootEvents } from './select/rootEvents.js';
import type { WorldModel } from './world.js';

export type { WorldModel };

export type HelloFrame = Extract<StreamFrame, { kind: 'hello' }>;

/** 推算出错或界面版本与本机服务不一致：页面显示静态说明，不拿错的状态当真（计划第 2 节第 1、6 条）。 */
export type StoreFault =
  | { kind: 'projection_mismatch'; expected: string; actual: string }
  | { kind: 'bad_snapshot'; issues: readonly SchemaIssue[] }
  | { kind: 'projection_error'; message: string };

export interface StoreSnapshot<S> {
  readonly world: Readonly<Projected<S>>;
  readonly headSeq: Seq;
  /** 第一份快照已经用上了。 */
  readonly ready: boolean;
  readonly hello: HelloFrame | null;
  readonly connection: ConnectionState;
  readonly serverOffsetMs: number;
  /** 每个临时频道只留最新一帧，键是 `browser_view:<会话标识>`。 */
  readonly live: Readonly<Partial<Record<string, LiveFrame>>>;
  readonly local: LocalUiState;
  /** 模型列表（models.list）：显示名等；连上后取一次，取不到就是空的，界面退回写模型标识。不是推算结果，不进回放。 */
  readonly models: readonly ModelSummary[];
  readonly mode: { readonly kind: 'live'; readonly speed: number } | { readonly kind: 'replay'; readonly rootTaskId: TaskId };
  /** 本帧的服务器时间：一帧里所有视图用同一个 now（3.2）。 */
  readonly now: EpochMs;
  readonly fault: StoreFault | null;
  /** 方案卡片开着时的权限预览和修订差异。不在推算状态里。 */
  readonly planCard: PlanCardSlot;
}

export type CommandOutcome = { ok: true; result: CommandResult } | { ok: false; error: ApiError };

export interface UiStore<S> {
  /** 不可变；任何变化都换一个新对象，换新对象只发生在画面时钟的一帧里。 */
  getSnapshot(): StoreSnapshot<S>;
  subscribe(fn: () => void): () => void;
  local(change: (state: LocalUiState) => LocalUiState): void;
  send<N extends CommandName>(name: N, params: CommandMap[N]['params'], control: string): Promise<CommandOutcome>;
  /** 依据面板取事件（events.list?seqs=，至多 200 条一次，取回的永久缓存）；按序号从小到大，记录里没有的跳过。失败抛 ApiError。 */
  events(seqs: readonly Seq[]): Promise<EventEnvelope[]>;
  /** 重新取模型列表（设置里保存服务商、密钥、默认模型之后用）；预期失败（接口错误）留着旧的，不抛。 */
  refreshModels(): Promise<void>;
  /** 设置里“模型”一页：预置服务商和现成的配置模板（catalog.providers）。失败抛 ApiError。 */
  catalogProviders(): Promise<QueryMap['catalog.providers']['result']>;
  /** 某个序号以后写下的连接测试报告：provider.connection_tested 不进推算状态，按类型从 events.list 取，有下一页就接着取（07 第 3.4 节）。失败抛 ApiError。 */
  connectionTests(afterSeq: Seq): Promise<ConnectionTestReport[]>;
  /** 新任务的标识：客户端生成（08 第 6.4 节）。 */
  newTaskId(): TaskId;
  /** 回答提问的消息标识：同样客户端生成，入口注入。 */
  newMessageId(): MessageId;
  /** “选择…”：弹外壳的文件夹选择框（07 第 5.4 节）；预期失败翻成文字交回，不抛。 */
  pickFolder(purpose: string): Promise<PickFolderOutcome>;
  /** 上传一个附件，交回引用（08 第 6.8 节）。失败抛 ApiError。 */
  uploadAttachment(bytes: Uint8Array, name: string): Promise<UserAttachmentInput>;
  /** 对话里的缩略图：GET blob.get，只要字节（07 第 5.6 节）。 */
  fetchBlob(hash: string): Promise<Uint8Array>;
  /**
 * 打开或关掉方案卡片的现取（07 第 5.3 节）。
 * 打开时取 plan.preview 和方案事件；卡片开着时，档位、授权、上限或方案新版由推送触发再取。
 * null 是关掉。409 等新的一版，不拿旧修订号再问。
*/
  watchPlan(target: { planId: PlanId; revision: number } | null): void;
  /** 这个任务上该 Agent 的 tool.call_finished 改过的文件，按路径合并（04b 第 10.2 节）。 */
  taskFiles(agentId: AgentId, taskId: TaskId): Promise<ChangedFile[]>;
  /** 一份方案的提出、修订、确认（07 第 6.1 节的角标）。方案事件不带根任务关联，按关联号取。 */
  planHistory(planId: PlanId): Promise<EventEnvelope[]>;
  /** 当前根任务的历史（07 第 3.1 节第 4 条）：两种输出片段以外的事件，分页取完。 */
  rootEvents(rootTaskId: TaskId): Promise<EventEnvelope[]>;
  /** blob.get 的字节；不是文本就没有正文。404 等预期失败也没有。 */
  readBlob(hash: string): Promise<string | undefined>;
  /** 取快照、开推送流。重复调用不重复取。 */
  start(): void;
  /** 回到前台：正在退避就立刻重试，已连上就交给流检查（08 第 8.4 节第 4 条）。 */
  wake(): void;
  /** 被拒绝（rejected）后用户点“重新连接”：关掉旧流、重新取快照。别的状态下什么也不做；界面自己不重试（07 第 12.1 节）。 */
  reconnect(): void;
  stop(): void;
}

/** 地址片段的出入口：浏览器里是 location.hash 和 hashchange，测试里是内存。 */
export interface FragmentPort {
  read(): string;
  write(hash: string): void;
  onChange(fn: () => void): () => void;
}

export interface StoreOptions<S> {
  readonly client: ApiClient;
  readonly world: WorldModel<S>;
  readonly clock: FrameClock;
  readonly server: ServerClock;
  /** 幂等键在第一次发送前生成（07 第 3.3 节第 1 条）；随机部分由入口注入。 */
  readonly newCommandId: () => CommandId;
  /** 任务标识也是客户端生成的（08 第 6.4 节）；和命令标识各取一个，不互相推（两种格式以后可能不同）。 */
  readonly newTaskId: () => TaskId;
  /** 消息标识（message.send 的 messageId，08 第 6.4 节）：同样各取各的，入口注入。 */
  readonly newMessageId: () => MessageId;
  readonly storage?: KeyValueStorage;
  readonly fragment?: FragmentPort;
}

/** 推送 5 秒还没追上命令返回的序号，就写“已提交，等推送”（07 第 3.3 节第 3 条）。 */
export const PUSH_LATE_MS = 5000;

/** 第一次取快照失败后的退避（毫秒），封顶最后一项；不加随机抖动（计划第 2 节第 5 条）。 */
export const BOOTSTRAP_BACKOFF_MS: readonly number[] = [0, 250, 500, 1000, 2000, 4000, 5000];

export function isPushLate<S>(snapshot: StoreSnapshot<S>, commandId: CommandId): boolean {
  const entry = snapshot.local.pending[commandId];
  return entry !== undefined && entry.resultSeq !== undefined && snapshot.headSeq < entry.resultSeq && snapshot.now - entry.sentAt >= PUSH_LATE_MS;
}

function isConnectionTested(event: EventEnvelope): event is EventEnvelope<'provider.connection_tested'> {
  return event.type === 'provider.connection_tested';
}

function pendingIds(state: LocalUiState): CommandId[] {
  return Object.keys(state.pending) as CommandId[];
}

export function createUiStore<S>(options: StoreOptions<S>): UiStore<S> {
  const { client, clock, server, storage, fragment } = options;
  const { projection } = options.world;
  const clientClock = clock.clientClock();
  const subscribers = new Set<() => void>();
  const eventCache = createEventCache((seqs) => client.query('events.list', { seqs }));

  let world: Projected<S> = projection.initial();
  let ready = false;
  let hello: HelloFrame | null = null;
  let connection: ConnectionState = { kind: 'connecting' };
  let live: Partial<Record<string, LiveFrame>> = {};
  let fault: StoreFault | null = null;
  let models: readonly ModelSummary[] = [];
  let planCard: PlanCardSlot = emptyPlanCard;
  let planGeneration = 0;
  let disconnectedSince: EpochMs | undefined;
  let attempt = 0;
  let retryHandle: number | undefined;
  let stream: BootstrapStream | undefined;
  let started = false;
  let stopped = false;
  const cleanups: (() => void)[] = [];
  const streamCleanups: (() => void)[] = [];

  // 起点的本地状态：地址片段优先，其次 localStorage，最后默认值（计划第 2 节第 9 条）。
  let local: LocalUiState = { ...defaultLocalState(), ...(storage === undefined ? {} : loadPersisted(storage)) };
  let fragmentExtra: [string, string][] = [];
  if (fragment !== undefined) {
    const parsed = parseFragment(fragment.read());
    fragmentExtra = parsed.extra;
    local = { ...local, view: parsed.view ?? local.view, selection: parsed.selection };
  }

  const build = (now: EpochMs): StoreSnapshot<S> => ({
    world, headSeq: world.headSeq, ready, hello, connection, serverOffsetMs: server.offsetMs, live, local, models,
    mode: { kind: 'live', speed: 1 }, now, fault, planCard,
  });
  let snapshot = build(clock.now());

  // 每一帧：换新快照、通知一次；下一次要画的时刻是最早一个“推送还没追上”的 5 秒边界（没有就不排）。
  const frame = (now: EpochMs): FramePlan => {
    snapshot = build(now);
    for (const fn of [...subscribers]) fn();
    let next: EpochMs | null = null;
    for (const entry of Object.values(local.pending)) {
      if (entry.resultSeq === undefined || entry.resultSeq <= world.headSeq) continue;
      const due = entry.sentAt + PUSH_LATE_MS;
      if (due > now && (next === null || due < next)) next = due;
    }
    if (typeof world === 'object' && world !== null && taskRunning(world)) {
      const second = Math.floor(now / 1000) * 1000 + 1000;
      if (next === null || second < next) next = second;
    }
    return { next };
  };

  const taskRunning = (value: object): boolean => {
    const tasks = readObject(value, 'tasks');
    if (tasks === undefined) return false;
    for (const key of Object.keys(tasks).sort()) {
      const task = readObject(tasks, key);
      const status = task === undefined ? undefined : readObject(task, 'status');
      if (status === undefined) continue;
      const bag: Record<string, unknown> = {};
      Object.assign(bag, status);
      if (bag['value'] === 'running') return true;
    }
    return false;
  };

  const setLocal = (next: LocalUiState, writeOut: boolean): void => {
    const previous = local;
    local = next;
    if (writeOut) {
      if (storage !== undefined) savePersisted(storage, next, previous);
      const selectionChanged = next.selection.agentId !== previous.selection.agentId || next.selection.taskId !== previous.selection.taskId;
      if (fragment !== undefined && (next.view !== previous.view || selectionChanged)) {
        fragment.write(formatFragment({ view: next.view, selection: next.selection, extra: fragmentExtra }));
      }
    }
    clock.invalidate('local');
  };

  const settlePending = (): void => {
    let next = local;
    for (const commandId of pendingIds(local)) {
      const entry = local.pending[commandId];
      if (entry !== undefined && entry.resultSeq !== undefined && entry.resultSeq <= world.headSeq) next = withoutPending(next, commandId);
    }
    if (next !== local) setLocal(next, false);
  };

  const adoptSnapshot = (incoming: Snapshot): void => {
    if (incoming.projectionVersion !== projection.projectionVersion) {
      fault = { kind: 'projection_mismatch', expected: projection.projectionVersion, actual: incoming.projectionVersion };
      return;
    }
    const decoded = options.world.decode(incoming);
    if (!decoded.ok) {
      fault = { kind: 'bad_snapshot', issues: decoded.issues };
      return;
    }
    world = decoded.value;
    ready = true;
    fault = null;
    settlePending();
  };

  const applyEvent = (event: EventEnvelope): void => {
    if (fault !== null) return;
    try {
      world = projection.apply(world, event);
    } catch (error) {
      // 预期失败：推算规则对顺序乱了、I-04 不满足抛的是 Error；进 fault，页面显示静态说明，之后的事件不再应用。
      if (!(error instanceof Error)) throw error;
      fault = { kind: 'projection_error', message: error.message };
      return;
    }
    settlePending();
    notePlanEvent(event);
  };

  const PREVIEW_EVENTS: ReadonlySet<string> = new Set(['policy.mode_changed', 'grant.created', 'grant.revoked', 'policy.ceiling_applied', 'agent.updated', 'plan.revised']);

  const readObject = (value: object, key: string): object | undefined => {
    const record: Record<string, unknown> = {};
    Object.assign(record, value);
    const found = record[key];
    return typeof found === 'object' && found !== null ? found : undefined;
  };

  const revisionInWorld = (planId: string): number | undefined => {
    if (typeof world !== 'object' || world === null) return undefined;
    const plans = readObject(world, 'plans') ?? {};
    const plan = readObject(plans, planId);
    const latest = plan === undefined ? undefined : readObject(plan, 'latest');
    const body = latest === undefined ? undefined : readObject(latest, 'value');
    if (body === undefined) return undefined;
    const record: Record<string, unknown> = {};
    Object.assign(record, body);
    return typeof record['revision'] === 'number' ? record['revision'] : undefined;
  };

  const publishPlan = (next: PlanCardSlot): void => {
    planCard = next;
    clock.invalidate('live');
  };

  const listPlanEvents = async (planId: PlanId): Promise<EventEnvelope[]> => {
    const events: EventEnvelope[] = [];
    let cursor: Seq | undefined;
    for (;;) {
      const page = await client.query('events.list', {
        corr: planId, types: ['plan.proposed', 'plan.revised', 'plan.confirmed'],
        ...(cursor === undefined ? {} : { afterSeq: cursor }),
      });
      events.push(...page.events);
      const next = page.nextAfterSeq;
      if (next === undefined || (cursor !== undefined && next <= cursor)) return events;
      cursor = next;
    }
  };

  const loadPlanCard = async (planId: PlanId, revision: number, generation: number, what: 'all' | 'preview'): Promise<void> => {
    if (generation !== planGeneration) return;
    const kept = { diffs: what === 'all' ? [] : planCard.diffs, notes: what === 'all' ? [] : planCard.notes };
    publishPlan({ watch: { planId, revision }, preview: 'loading', clipped: [], sites: [], diffs: kept.diffs, notes: kept.notes });
    let clipped: PlanCardSlot['clipped'] = [];
    let sites: string[] = [];
    let preview: PlanCardSlot['preview'] = 'absent';
    try {
      const value = await client.query('plan.preview', { planId, revision });
      clipped = value.clipped;
      sites = value.sites.map((site) => site.host);
      preview = 'ready';
    } catch (error) {
      // 预期失败：404 不显示，409 等推送带来新的一版。别的接口错误同样不拿旧结果冒充。
      if (!(error instanceof ApiError)) throw error;
      preview = error.status === 409 && error.code === 'plan.revision_mismatch' ? 'waiting' : 'absent';
    }
    let diffs = kept.diffs;
    let notes = kept.notes;
    if (what === 'all') {
      try {
        const facts = readPlanFacts(await listPlanEvents(planId));
        diffs = diffRevision(facts, revision);
        notes = leadNotes(facts);
      } catch (error) {
        // 预期失败：事件列表暂时读不了。差异先空着，不把查询失败当成推算故障。
        if (!(error instanceof ApiError)) throw error;
      }
    }
    if (generation !== planGeneration) return;
    publishPlan({ watch: { planId, revision }, preview, clipped, sites, diffs, notes });
  };

  const refetchPlan = (revision: number, what: 'all' | 'preview'): void => {
    const watch = planCard.watch;
    if (watch === null) return;
    if (planCard.preview === 'waiting' && revision === watch.revision) return;
    planGeneration += 1;
    // 不等：预期失败收成不显示，抛出来的只会是缺陷。
    void loadPlanCard(watch.planId, revision, planGeneration, what);
  };

  const notePlanEvent = (event: EventEnvelope): void => {
    if (planCard.watch === null || !PREVIEW_EVENTS.has(event.type)) return;
    refetchPlan(revisionInWorld(planCard.watch.planId) ?? planCard.watch.revision, event.type === 'plan.revised' ? 'all' : 'preview');
  };

  const observeTime = (serverTime: EpochMs): boolean => {
    const before = server.offsetMs;
    server.observe(serverTime, clientClock.now());
    return server.offsetMs !== before;
  };

  const onFrame = (incoming: StreamFrame): void => {
    switch (incoming.kind) {
      case 'hello':
        hello = incoming;
        observeTime(incoming.serverTime);
        if (fault === null && incoming.projectionVersion !== projection.projectionVersion) {
          fault = { kind: 'projection_mismatch', expected: projection.projectionVersion, actual: incoming.projectionVersion };
        }
        clock.invalidate('live');
        return;
      case 'event':
        applyEvent(incoming.event);
        clock.invalidate('event');
        return;
      case 'heartbeat':
        // 心跳只在时差真的变了时才值得画一帧，免得空闲的界面每个心跳都重画。
        if (observeTime(incoming.serverTime)) clock.invalidate('live');
        return;
      case 'live':
        live = { ...live, [liveChannelParam(incoming.channel)]: incoming.frame };
        clock.invalidate('live');
        return;
      case 'caught_up':
      case 'resync':
        clock.invalidate('live');
    }
  };

  const onState = (state: ConnectionState): void => {
    connection = state;
    if (state.kind === 'disconnected') server.freeze(state.lastFrameAt, clientClock.now());
    else if (state.kind === 'live' || state.kind === 'catching_up') server.thaw();
    clock.invalidate('live');
  };

  const refreshModels = async (): Promise<void> => {
    try {
      const list = await client.query('models.list', {});
      if (stopped) return;
      models = list;
      clock.invalidate('live');
    } catch (error) {
      // 预期失败：这个会话读不了或服务暂时不可用（ApiError）；显示名取不到界面就写模型标识。
      if (!(error instanceof ApiError)) throw error;
    }
  };

  const connect = async (): Promise<void> => {
    let result: { snapshot: Snapshot; stream: BootstrapStream };
    try {
      result = await client.bootstrap();
    } catch (error) {
      // 预期失败：取快照被拒或连不上（ApiError）；其余是缺陷，照常抛出。
      if (!(error instanceof ApiError)) throw error;
      if (stopped) return;
      if (error.status === 401) {
        connection = { kind: 'unauthorized', reason: unauthenticatedReason(error) };
      } else if (error.status === 403 && !error.retryable) {
        // 不可重试的 403（bad_host 一类）：停住，等用户点“重新连接”（08 第 8.4 节第 5 条）。
        connection = { kind: 'rejected', status: 403, code: error.code, message: error.message };
      } else {
        attempt += 1;
        disconnectedSince ??= clock.peek();
        connection = { kind: 'disconnected', since: disconnectedSince, attempt };
        const delay = BOOTSTRAP_BACKOFF_MS[Math.min(attempt - 1, BOOTSTRAP_BACKOFF_MS.length - 1)] ?? 0;
        retryHandle = clientClock.setTimeout(() => {
          retryHandle = undefined;
          // void：connect 自己处理预期失败，抛出来的只会是缺陷，让它成为未处理的拒绝。
          void connect();
        }, delay);
      }
      clock.invalidate('live');
      return;
    }
    if (stopped) {
      result.stream.close();
      return;
    }
    attempt = 0;
    disconnectedSince = undefined;
    adoptSnapshot(result.snapshot);
    stream = result.stream;
    streamCleanups.push(stream.onFrame(onFrame), stream.onState(onState), stream.onSnapshot((next) => { adoptSnapshot(next); clock.invalidate('event'); }));
    connection = stream.state();
    clock.invalidate('live');
    // void：refreshModels 自己处理预期失败，抛出来的只会是缺陷。
    void refreshModels();
  };

  const fromFragment = (): void => {
    if (fragment === undefined) return;
    const parsed = parseFragment(fragment.read());
    fragmentExtra = parsed.extra;
    const view = parsed.view ?? local.view;
    if (view === local.view && parsed.selection.agentId === local.selection.agentId && parsed.selection.taskId === local.selection.taskId) return;
    setLocal({ ...local, view, selection: parsed.selection }, false);
  };

  return {
    getSnapshot: () => snapshot,
    subscribe(fn) {
      subscribers.add(fn);
      return () => { subscribers.delete(fn); };
    },
    local(change) {
      const next = change(local);
      if (next !== local) setLocal(next, true);
    },
    events: (seqs) => eventCache.get(seqs),
    refreshModels,
    catalogProviders: () => client.query('catalog.providers', {}),
    async connectionTests(afterSeq) {
      const reports: ConnectionTestReport[] = [];
      let cursor = afterSeq;
      for (;;) {
        const page = await client.query('events.list', { afterSeq: cursor, types: ['provider.connection_tested'] });
        for (const event of page.events) if (isConnectionTested(event)) reports.push(event.data);
        const next = page.nextAfterSeq;
        if (next === undefined || next <= cursor) return reports;
        cursor = next;
      }
    },
    newTaskId: () => options.newTaskId(),
    newMessageId: () => options.newMessageId(),
    pickFolder: (purpose) => pickFolder(client, purpose),
    uploadAttachment: (bytes, name) => client.uploadAttachment(bytes, name),
    fetchBlob: async (hash) => (await client.fetchBytes(`${API_PREFIX}/blobs/${encodeURIComponent(hash)}`)).bytes,
    watchPlan(target) {
      if (target === null) {
        planGeneration += 1;
        publishPlan(emptyPlanCard);
        return;
      }
      if (planCard.watch?.planId === target.planId && planCard.watch.revision === target.revision && planCard.preview !== 'idle') return;
      planGeneration += 1;
      // 不等：预期失败收成不显示，抛出来的只会是缺陷。
      void loadPlanCard(target.planId, target.revision, planGeneration, 'all');
    },
    planHistory: (planId) => listPlanEvents(planId),
    rootEvents: (rootTaskId) => loadRootEvents((after) => client.query('events.list', {
      rootTaskId, types: [...ROOT_EVENT_TYPES], ...(after === undefined ? {} : { afterSeq: after }),
    })),
    async readBlob(hash) {
      try {
        const got = await client.fetchBytes(`${API_PREFIX}/blobs/${hash}`);
        if (!got.contentType.startsWith('text/') && got.contentType !== 'application/json') return undefined;
        return new TextDecoder().decode(got.bytes);
      } catch (error) {
        // 预期失败：副本已清理或不存在。点开时写没有留副本。
        if (!(error instanceof ApiError)) throw error;
        return undefined;
      }
    },
    taskFiles: (agentId, taskId) => loadChangedFiles(
      (after) => client.query('events.list', { agentId, types: ['tool.call_finished'], ...(after === undefined ? {} : { afterSeq: after }) }),
      taskId,
    ),
    async send(name, params, control) {
      const commandId = options.newCommandId();
      // 同一个控件上次失败留下的错误，下次操作时清掉（3.3 第 4 条）。
      let next = local;
      for (const id of pendingIds(local)) {
        const entry = local.pending[id];
        if (entry !== undefined && entry.control === control && entry.error !== undefined) next = withoutPending(next, id);
      }
      const registered: PendingCommand = { name, control, sentAt: clock.peek() };
      setLocal(withPending(next, commandId, registered), false);
      try {
        const result = await client.command(name, params, { commandId });
        const entry = local.pending[commandId];
        if (entry !== undefined) {
          const caughtUp = result.seq === undefined || result.seq <= world.headSeq;
          setLocal(caughtUp ? withoutPending(local, commandId) : withPending(local, commandId, { ...entry, resultSeq: result.seq as Seq }), false);
        }
        return { ok: true, result };
      } catch (error) {
        // 预期失败：本机服务拒绝、连不上（ApiError）；错误留在 pending 里给按钮下方显示。其余是缺陷：撤掉“提交中”再抛出。
        const entry = local.pending[commandId];
        if (!(error instanceof ApiError)) {
          setLocal(withoutPending(local, commandId), false);
          throw error;
        }
        if (entry !== undefined) setLocal(withPending(local, commandId, { ...entry, error }), false);
        return { ok: false, error };
      }
    },
    start() {
      if (started) return;
      started = true;
      cleanups.push(clock.onFrame(frame));
      if (fragment !== undefined) cleanups.push(fragment.onChange(fromFragment));
      // void：connect 自己处理预期失败，抛出来的只会是缺陷，让它成为未处理的拒绝。
      void connect();
    },
    wake() {
      if (retryHandle !== undefined) {
        clientClock.clearTimeout(retryHandle);
        retryHandle = undefined;
        // void：同上。
        void connect();
        return;
      }
      stream?.wake();
    },
    reconnect() {
      if (stopped || connection.kind !== 'rejected') return;
      stream?.close();
      stream = undefined;
      for (const off of streamCleanups.splice(0)) off();
      connection = { kind: 'connecting' };
      clock.invalidate('live');
      // void：connect 自己处理预期失败，抛出来的只会是缺陷，让它成为未处理的拒绝。
      void connect();
    },
    stop() {
      stopped = true;
      planGeneration += 1;
      for (const off of streamCleanups.splice(0)) off();
      if (retryHandle !== undefined) { clientClock.clearTimeout(retryHandle); retryHandle = undefined; }
      for (const off of cleanups.splice(0)) off();
      stream?.close();
      stream = undefined;
    },
  };
}
