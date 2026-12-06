// 本机服务自己的、执行记录的、密钥库的路由（08 第 6.2 至 6.4 节）：service.info、service.stop、snapshot.get、events.list、
// secrets.status、secret.set、secret.remove。权限（桌面、设备）gateway 已按路由表核过，这里只做领域的事。
import type { Journal, SecretStore } from '@product/contracts';
import {
  eventsListParams, integer, literal, object, optional, secretSlot, string, type EventEnvelope, type SecretSlot, type ServiceInfo,
} from '@product/protocol';
import { asJson, done, ok, rejected, withParams, type CommandRoutes, type QueryRoutes } from './outcome.js';

/** 路由用到的密钥库方法：只写、只看元数据，没有读值的（08 第 6.4 节）。 */
export type HostSecrets = Pick<SecretStore, 'set' | 'remove' | 'status' | 'health'>;

export interface CoreRouteDeps {
  journal: Journal;
  /** 按请求取：gateway 启动时装配根还没拿到内核。 */
  secrets(): HostSecrets;
  /** service.info 里除 headSeq 以外的部分（08 第 6.2 节）。 */
  info(): Omit<ServiceInfo, 'headSeq'>;
  /** service.stop：和管道里的 stop、信号走同一条停止路径（08 第 9.2 节）。 */
  stop(): void;
}

/** 08 第 6.4 节：secret.set 的值不超过 16 KB。 */
const SECRET_VALUE_MAX = 16 * 1024;
/** 暂定：一页没给 limit 时取这么多（08 第 6.3 节只定了上限 1000）。 */
const EVENTS_DEFAULT_LIMIT = 200;

const snapshotParams = object({ at: optional(integer({ min: 0 })) });
const secretSetParams = object({ slot: secretSlot, value: string({ minLength: 1, maxLength: SECRET_VALUE_MAX }) });
const secretRemoveParams = object({ slot: secretSlot });

/** 暂定：手机设备令牌的哈希只由 gateway 的配对写（03 第 9.3 节），界面不能改。 */
function reservedSlot(slot: SecretSlot): boolean {
  return slot.startsWith('gateway.device.');
}

export function coreQueries(deps: CoreRouteDeps): QueryRoutes {
  const { journal, secrets } = deps;
  return {
    'service.info': async () => ok(asJson({ ...deps.info(), headSeq: journal.head() })),
    'snapshot.get': (params) => withParams('snapshot', snapshotParams, params, async ({ at }) => ok(asJson(await journal.snapshot(at)))),
    'events.list': (params) => withParams('events', eventsListParams, params, async (q) => {
      const headSeq = journal.head();
      if ('seqs' in q) return ok(asJson({ events: await journal.get(q.seqs), headSeq }));
      const { excludeTypes, limit = EVENTS_DEFAULT_LIMIT, ...range } = q;
      const excluded = new Set(excludeTypes ?? []);
      const events: EventEnvelope[] = [];
      for await (const event of journal.read(range)) {
        if (excluded.has(event.type)) continue;
        events.push(event);
        if (events.length === limit) break;
      }
      const last = events.at(-1);
      return ok(asJson(events.length === limit && last !== undefined ? { events, headSeq, nextAfterSeq: last.seq } : { events, headSeq }));
    }),
    'secrets.status': async () => {
      const store = secrets();
      return ok(asJson({ slots: await store.status(), health: store.health() }));
    },
  };
}

export function coreCommands(deps: CoreRouteDeps): CommandRoutes {
  const { secrets } = deps;
  return {
    'service.stop': (params) => withParams('service', object({ reason: literal('user') }), params, async () => {
      deps.stop();
      return done('accepted');
    }),
    'secret.set': (params, actor) => withParams('secrets', secretSetParams, params, async ({ slot, value }) => {
      if (reservedSlot(slot)) return rejected('secrets.reserved_slot', 'invalid', '这个密钥位只由配对手机时写');
      const { fingerprint } = await secrets().set(slot, value, actor);
      return done('applied', { fingerprint });
    }),
    'secret.remove': (params, actor) => withParams('secrets', secretRemoveParams, params, async ({ slot }) => {
      if (reservedSlot(slot)) return rejected('secrets.reserved_slot', 'invalid', '这个密钥位只由解除配对时删');
      await secrets().remove(slot, actor);
      return done('applied');
    }),
  };
}
