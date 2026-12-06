// Static client for preview (P1-25"Preview with sample data": a recorded snapshot and event, without any service.
// Login is always successful; bootstrap Give me the snapshot. It's all on the stream.hello and caught_up (No new incidents); events.list The video is a video of the events in the city of Zimbabwe.
// models.list, catalog.providers Return injection list; any command, any other query is rejected ("This is a sample preview, not a working one"), and the interfaces write the bugs as usual.
// Only referenced by preview entry (in English)preview/entry.ts), officially constructed entrance (entry.ts It doesn't pass it; it doesn't contain any examples, it comes from the injection data.
import { ApiError } from '@product/client';
import type { ApiClient, BootstrapStream, ConnectionState } from '@product/client';
import type { EpochMs, EventEnvelope, ModelSummary, QueryMap, Snapshot, StreamFrame, Whoami } from '@product/protocol';
import { API_VERSION } from '@product/protocol';

export interface StaticData {
  readonly snapshot: Snapshot;
  readonly events: readonly EventEnvelope[];
  /** hello Server time in: The interface is "waiting" from this moment on.*/
  readonly serverTime: EpochMs;
  /** models.list Answer (name); empty watch if not.*/
  readonly models?: readonly ModelSummary[];
  /** catalog.providers Answers (preset service provider for the "model" page in the set); empty table if not.*/
  readonly providers?: QueryMap['catalog.providers']['result'];
}

const SESSION_ID = 'ssn_00000000000000000000000001';
const readonlyError = (): ApiError => new ApiError({ code: 'preview_readonly', status: 409, message: '这是样例预览，不能操作', retryable: false });

function createStream(data: StaticData): BootstrapStream {
  const live: ConnectionState = { kind: 'live' };
  const frames = new Set<(frame: StreamFrame) => void>();
  let greeted = false;
  const greet = (): void => {
    if (greeted) return;
    greeted = true;
    // After recording the wiretapping, send it back.
    void Promise.resolve().then(() => {
      const hello: StreamFrame = {
        kind: 'hello', protocol: API_VERSION, serverTime: data.serverTime, headSeq: data.snapshot.atSeq, projectionVersion: data.snapshot.projectionVersion,
        transport: 'loopback', session: { scope: 'desktop' },
        components: { components: [], assembly: { source: 'cli', revision: 0, drift: false } },
        clock: { kind: 'live' }, warnings: [],
      };
      for (const fn of [...frames]) {
        fn(hello);
        fn({ kind: 'caught_up', seq: data.snapshot.atSeq });
      }
    });
  };
  return {
    state: () => live,
    onState: () => () => undefined,
    onFrame(fn) {
      frames.add(fn);
      greet();
      return () => { frames.delete(fn); };
    },
    onSnapshot: () => () => undefined,
    subscribeLive: () => Promise.resolve(),
    wake: () => undefined,
    close: () => { frames.clear(); },
  };
}

export function createStaticClient(data: StaticData): ApiClient {
  const whoami: Whoami = { scope: 'desktop', sessionId: SESSION_ID, listener: 'loopback', serverTime: data.serverTime, apiVersion: API_VERSION };
  return {
    login: () => Promise.resolve(),
    pair: () => Promise.reject(readonlyError()),
    whoami: () => Promise.resolve(whoami),
    query(name, params) {
      if (name === 'models.list') return Promise.resolve(data.models ?? []) as never;
      if (name === 'catalog.providers') return Promise.resolve(data.providers ?? []) as never;
      if (name !== 'events.list') return Promise.reject(readonlyError());
      const wanted = new Set('seqs' in params && params.seqs !== undefined ? params.seqs : []);
      const events = data.events.filter((event) => wanted.has(event.seq));
      return Promise.resolve({ events, headSeq: data.snapshot.atSeq }) as never;
    },
    command: () => Promise.reject(readonlyError()),
    fetchBytes: () => Promise.reject(readonlyError()),
    uploadAttachment: () => Promise.reject(readonlyError()),
    openStream: () => createStream(data),
    bootstrap: () => Promise.resolve({ snapshot: data.snapshot, stream: createStream(data) }),
  };
}
