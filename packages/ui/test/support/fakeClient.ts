// Fake.ApiClient: bootstrap () Hand over a flow that can be manually pushed, pushed in a state of the art and pushed in a new snapshot; command () Hang up, the test determines whether it is successful or not.
// No timer, no random number (in thousands of years)CR-08: All "wait" is manual.resolve.
import type { ApiClient, ApiError, BootstrapStream, ConnectionState } from '@product/client';
import type { CommandId, CommandMap, CommandName, CommandResult, LiveChannel, Snapshot, StreamFrame } from '@product/protocol';

export interface FakeStream extends BootstrapStream {
  emit(frame: StreamFrame): void;
  setState(state: ConnectionState): void;
  emitSnapshot(snapshot: Snapshot): void;
  readonly wakeCalls: number;
  readonly closed: boolean;
  readonly liveSubscriptions: LiveChannel[][];
  readonly listenerCounts: { frame: number; state: number; snapshot: number };
}

export interface SentCommand {
  readonly name: string;
  readonly params: unknown;
  readonly commandId: CommandId | undefined;
  resolve(result: CommandResult): void;
  reject(error: unknown): void;
}

export interface FakeClient extends ApiClient {
  readonly bootstrapCalls: number;
  readonly sent: SentCommand[];
  /** (a) The inquiries sent; answer How to get back.*/
  readonly queried: { name: string; params: unknown }[];
  answer: (name: string, params: unknown) => unknown;
  /** The first time I hung it up.bootstrap ( ) Success, surrender stream.*/
  resolveBootstrap(snapshot: Snapshot, initial?: ConnectionState): FakeStream;
  rejectBootstrap(error: ApiError): void;
}

export function createFakeStream(initial: ConnectionState = { kind: 'catching_up', from: 0 }): FakeStream {
  let state = initial;
  let wakeCalls = 0;
  let closed = false;
  const frames = new Set<(frame: StreamFrame) => void>();
  const states = new Set<(state: ConnectionState) => void>();
  const snapshots = new Set<(snapshot: Snapshot) => void>();
  const liveSubscriptions: LiveChannel[][] = [];
  return {
    state: () => state,
    onState(fn) { states.add(fn); return () => { states.delete(fn); }; },
    onFrame(fn) { frames.add(fn); return () => { frames.delete(fn); }; },
    onSnapshot(fn) { snapshots.add(fn); return () => { snapshots.delete(fn); }; },
    subscribeLive(channels) { liveSubscriptions.push(channels); return Promise.resolve(); },
    wake() { wakeCalls += 1; },
    close() { closed = true; frames.clear(); states.clear(); snapshots.clear(); },
    emit(frame) { for (const fn of [...frames]) fn(frame); },
    setState(next) { state = next; for (const fn of [...states]) fn(next); },
    emitSnapshot(snapshot) { for (const fn of [...snapshots]) fn(snapshot); },
    get wakeCalls() { return wakeCalls; },
    get closed() { return closed; },
    liveSubscriptions,
    get listenerCounts() { return { frame: frames.size, state: states.size, snapshot: snapshots.size }; },
  };
}

interface Deferred<T> { resolve(value: T): void; reject(error: unknown): void; promise: Promise<T> }
function deferred<T>(): Deferred<T> {
  let settle: { resolve(value: T): void; reject(error: unknown): void } | undefined;
  // Promise..and the controllers are running simultaneously, so...settle It's worth it in the line below.
  const promise = new Promise<T>((resolve, reject) => { settle = { resolve, reject }; });
  return { promise, resolve: (value) => { settle?.resolve(value); }, reject: (error) => { settle?.reject(error); } };
}

export function createFakeClient(): FakeClient {
  const waiting: { settle: Deferred<{ snapshot: Snapshot; stream: BootstrapStream }> }[] = [];
  const sent: SentCommand[] = [];
  const queried: { name: string; params: unknown }[] = [];
  let bootstrapCalls = 0;
  const unused = (name: string) => (): never => { throw new Error(`假客户端没有实现 ${name}`); };
  const client: FakeClient = {
    login: unused('login'),
    pair: unused('pair'),
    whoami: unused('whoami'),
    query(name, params) {
      queried.push({ name, params });
      // Test your own responses, the type is guaranteed by the test.
      return Promise.resolve(client.answer(name, params)) as never;
    },
    fetchBytes: unused('fetchBytes'),
    uploadAttachment: unused('uploadAttachment'),
    openStream: unused('openStream'),
    bootstrap() {
      bootstrapCalls += 1;
      const settle = deferred<{ snapshot: Snapshot; stream: BootstrapStream }>();
      waiting.push({ settle });
      return settle.promise;
    },
    command<N extends CommandName>(name: N, params: CommandMap[N]['params'], opts?: { commandId?: CommandId }) {
      const settle = deferred<CommandResult>();
      sent.push({ name, params, commandId: opts?.commandId, resolve: settle.resolve, reject: settle.reject });
      return settle.promise as Promise<CommandResult<CommandMap[N]['result']>>;
    },
    get bootstrapCalls() { return bootstrapCalls; },
    sent,
    queried,
    // Model list automatically takes it on startup, default return empty; no other query is scheduled.
    answer: (name) => { if (name === 'models.list') return []; throw new Error('假客户端没有安排查询的回答'); },
    resolveBootstrap(snapshot, initial) {
      const next = waiting.shift();
      if (next === undefined) throw new Error('没有挂起的 bootstrap()');
      const stream = createFakeStream(initial);
      next.settle.resolve({ snapshot, stream });
      return stream;
    },
    rejectBootstrap(error) {
      const next = waiting.shift();
      if (next === undefined) throw new Error('没有挂起的 bootstrap()');
      next.settle.reject(error);
    },
  };
  return client;
}
