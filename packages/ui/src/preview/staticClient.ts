// 预览用的静态客户端（P1-25 的“带样例数据的预览”）：一份录好的快照和事件，不连任何服务。
// 登录总是成功；bootstrap 交出快照，流上只有 hello 和 caught_up（没有新事件）；events.list 按序号从录好的事件里取；
// models.list、catalog.providers 回注入的列表；任何命令、别的查询一律拒绝（“这是样例预览，不能操作”），界面照常把错误写出来。
// 只被预览入口引用（preview/entry.ts），正式构建的入口（entry.ts）不经过它；它自己不含任何样例内容，内容来自注入的数据。
import { ApiError } from '@product/client';
import type { ApiClient, BootstrapStream, ConnectionState } from '@product/client';
import type { EpochMs, EventEnvelope, ModelSummary, QueryMap, Snapshot, StreamFrame, Whoami } from '@product/protocol';
import { API_VERSION } from '@product/protocol';

export interface StaticData {
  readonly snapshot: Snapshot;
  readonly events: readonly EventEnvelope[];
  /** hello 里的服务器时间：界面从这个时刻起算“已等”。 */
  readonly serverTime: EpochMs;
  /** models.list 的回答（显示名）；没有就回空表。 */
  readonly models?: readonly ModelSummary[];
  /** catalog.providers 的回答（设置里“模型”一页的预置服务商）；没有就回空表。 */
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
    // 登记监听之后再发（让出一个微任务；不用定时器）。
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
