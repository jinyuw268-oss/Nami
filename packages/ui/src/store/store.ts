// State packagings (07 Section 2.3, 3.1-3.3, 3.5). The interface has only two types of state: extrapolation results (from only)client..shows, pushes and commands back) and interface local status.
// - The world.`world`♪ From the injection ♪WorldModel Insulation: B Line WorldState Pre-merger pan, test toy model (Section 1 of the Plan).
// - Notifications are sent only once: events are calculated as they are, but the snapshot objects and the subscriber ' s notice are waiting for the next frame of the video clock (3.2); no frame is drawn while free.
// - Orders are not up to date.D-03: Only after dispatch pending The scenes are from the subsequent incident; the person who was sent back to the chase seq Just pull out.
// - Server time by hello, heartbeat (3.5) Stop when disconnected; this module does not read any clocks, only by video clocks and server clocks (or a video clock)CR-08).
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

/** Error extrapolation or interface version inconsistent with the machine service: the page displays static statements, correct without error (section 2, article 1, 6 of the plan).*/
export type StoreFault =
  | { kind: 'projection_mismatch'; expected: string; actual: string }
  | { kind: 'bad_snapshot'; issues: readonly SchemaIssue[] }
  | { kind: 'projection_error'; message: string };

export interface StoreSnapshot<S> {
  readonly world: Readonly<Projected<S>>;
  readonly headSeq: Seq;
  /** The first snapshot is already in use.*/
  readonly ready: boolean;
  readonly hello: HelloFrame | null;
  readonly connection: ConnectionState;
  readonly serverOffsetMs: number;
  /** Only the latest frame for each temporary channel is left with the key `browser_view:'.*/
  readonly live: Readonly<Partial<Record<string, LiveFrame>>>;
  readonly local: LocalUiState;
  /** Model List (Present)models.list: display name, etc.; take it back, or it's empty, and the interface returns the model identification. It's not extrapolation, not replay.*/
  readonly models: readonly ModelSummary[];
  readonly mode: { readonly kind: 'live'; readonly speed: number } | { readonly kind: 'replay'; readonly rootTaskId: TaskId };
  /** Server time for this frame: all views in a frame are the same now (3.2). */
  readonly now: EpochMs;
  readonly fault: StoreFault | null;
  /** The program card is open with a preview of the privileges and revisions.*/
  readonly planCard: PlanCardSlot;
}

export type CommandOutcome = { ok: true; result: CommandResult } | { ok: false; error: ApiError };

export interface UiStore<S> {
  /** It's not gonna change; anything changes is gonna change a new object, and it's gonna happen in the frame of the video clock.*/
  getSnapshot(): StoreSnapshot<S>;
  subscribe(fn: () => void): () => void;
  local(change: (state: LocalUiState) => LocalUiState): void;
  send<N extends CommandName>(name: N, params: CommandMap[N]['params'], control: string): Promise<CommandOutcome>;
  /** Select the event from the panel (%1)events.list?seqs= up to 200 per trip, permanent cache recovered; skipping in the record, by serial number from small to large. Failed to throw ApiError. */
  events(seqs: readonly Seq[]): Promise<EventEnvelope[]>;
  /** Retake list of models (store service providers in settings, key, default model after); expected failure (interface error) keeps old, undiscarded.*/
  refreshModels(): Promise<void>;
  /** Set the "model" page: Pre-set service provider and ready-made configuration template (Performance)catalog.providers..failures ApiError. */
  catalogProviders(): Promise<QueryMap['catalog.providers']['result']>;
  /** A connection test report later written by a serial number: provider.connection_tested No extrapolation status, by type from events.list Take, and take the next page.ApiError. */
  connectionTests(afterSeq: Seq): Promise<ConnectionTestReport[]>;
  /** Identification of new tasks: Client generation (Section 6.4 of 08).*/
  newTaskId(): TaskId;
  /** Question question mark: Same client generation, entry.*/
  newMessageId(): MessageId;
  /** "Selection...": folder selection box for shell casings (07 Section 5.4); expected failure turned back to text, not to throw.*/
  pickFolder(purpose: string): Promise<PickFolderOutcome>;
  /** Uploading an attachment, returning the quote (Section 6.8 of 08). Failed throw ApiError. */
  uploadAttachment(bytes: Uint8Array, name: string): Promise<UserAttachmentInput>;
  /** Thumbnails in the dialogue: GET blob.get, as long as bytes (07 Section 5.6).*/
  fetchBlob(hash: string): Promise<Uint8Array>;
  /**
 * Open or turn off the program card currently available (Section 5.3 of 07).
 * When opening, take plan.preview and programme events; cards are open, slots, authorizations, caps or new versions of the programme are triggered and retrieved.
 * null Turn off the 409, wait for the new edition, and ask for the old revision.
*/
  watchPlan(target: { planId: PlanId; revision: number } | null): void;
  /** This is a mission.Agent It's...tool.call_finished modified files, merged by path (04b Section 10.2.*/
  taskFiles(agentId: AgentId, taskId: TaskId): Promise<ChangedFile[]>;
  /** One proposal, revision, confirmation (Section 6.1 corner mark of 07). Program events are not linked to the mandate and are taken by the relevant number.*/
  planHistory(planId: PlanId): Promise<EventEnvelope[]>;
  /** History of the current root mission (07 Section 3.1 Article 4): Events other than two output segments, taken out by page.*/
  rootEvents(rootTaskId: TaskId): Promise<EventEnvelope[]>;
  /** blob.get bytes;There is no text..404 And when the expectations fail,. */
  readBlob(hash: string): Promise<string | undefined>;
  /** Get a snapshot, push the stream. Repeat, call no more.*/
  start(): void;
  /** Return to the reception: Try again as soon as you are retreating and be connected to the flow check (Section 8.4, Article 4).*/
  wake(): void;
  /** Rejected (rejected After user point "reconnection": turn off the old stream and retake the snapshot... and do nothing else; interface does not retry (07 § 12.1).*/
  reconnect(): void;
  stop(): void;
}

/** Access to address clip: In the browser location.hash and hashchange It's in the memory.*/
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
  /** The thiomers are generated before the first dispatch (07 Section 3.3 Article 1); random parts are injected by the entry.*/
  readonly newCommandId: () => CommandId;
  /** The task identifier is also generated by the client (08 Section 6.4); and the command identifier is taken separately and not pushed from one other (the two formats may later differ).*/
  readonly newTaskId: () => TaskId;
  /** Message Identification (Present)message.send It's...messageId,08 I'm sorry 6.4 Section):Same as the rest.,Injection of the entrance.. */
  readonly newMessageId: () => MessageId;
  readonly storage?: KeyValueStorage;
  readonly fragment?: FragmentPort;
}

/** Send 5 seconds before you can trace the order back, write "Submit, and so on."*/
export const PUSH_LATE_MS = 5000;

/** Refraining from first snapshot failure (ms), capping last; without random shaking (Section 2 of the Plan, Article 5).*/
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

  // Local status of starting point: address segment priority, second localStorage, final default value (Section 2 of the Plan, Article 9)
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

  // Every frame: change the snapshot, notify once; the next time you draw, the first five seconds of the "push-up" boundary.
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
      // In anticipation of failure: the rule of extrapolation is in a disorderly order.I-04 I'm not satisfied with the fall.Error;in fault, the static statement is displayed on the page and subsequent events are no longer used.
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
      // Expected failure: 404 does not show, 409 does not show, and the push brings a new version. Other interface errors do not impersonate the old results.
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
        // Expected failure: the list of events cannot be read for the time being. The difference is empty, not as a loss of reason.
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
    // The difference is that the expected failure does not show that the fallout is just a defect.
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
        // Heart beats are worth drawing only when the time lag is real, so that every beat in the free interface is not redrawn.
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
      // Expected failure: inability to read this session or service is temporarily unavailable (ApiError; displaying a name without an interface and writing a model identifier.
      if (!(error instanceof ApiError)) throw error;
    }
  };

  const connect = async (): Promise<void> => {
    let result: { snapshot: Snapshot; stream: BootstrapStream };
    try {
      result = await client.bootstrap();
    } catch (error) {
      // Expected failure: Cables denied or not connected (%)ApiError- The rest is defective.
      if (!(error instanceof ApiError)) throw error;
      if (stopped) return;
      if (error.status === 401) {
        connection = { kind: 'unauthorized', reason: unauthenticatedReason(error) };
      } else if (error.status === 403 && !error.retryable) {
        // Non-renewal 403 bad_host Category I: Stop, wait for the user point "reconnection" (08 Section 8.4, Article 5).
        connection = { kind: 'rejected', status: 403, code: error.code, message: error.message };
      } else {
        attempt += 1;
        disconnectedSince ??= clock.peek();
        connection = { kind: 'disconnected', since: disconnectedSince, attempt };
        const delay = BOOTSTRAP_BACKOFF_MS[Math.min(attempt - 1, BOOTSTRAP_BACKOFF_MS.length - 1)] ?? 0;
        retryHandle = clientClock.setTimeout(() => {
          retryHandle = undefined;
          // void: connect Dealing with the expected failure, throwing it out is just a flaw, making it an unprocessed rejection.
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
    // void: refreshModels Dealing with the expected failure will only be a flaw.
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
      // The difference is that the expected failure does not show that the fallout is just a defect.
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
        // Expected failure: copies have been cleaned or not present... do not leave copies when points are opened.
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
      // Errors from last failed same control are cleared at the next operation (3.3, 4.).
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
        // Expected failure: denial of service, unconnected (ApiError_Other Organiser pending The bottom of the button is shown in the in-line. The rest is defective: take "delaying" and throw it out.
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
      // void: connect Dealing with the expected failure, throwing it out is just a flaw, making it an unprocessed rejection.
      void connect();
    },
    wake() {
      if (retryHandle !== undefined) {
        clientClock.clearTimeout(retryHandle);
        retryHandle = undefined;
        // void: Idem.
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
      // void: connect Dealing with the expected failure, throwing it out is just a flaw, making it an unprocessed rejection.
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
