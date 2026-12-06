// The route of the key library (Sections 6.2 to 6.4) which is the service of the machine itself, which executes the records: service.info, service.stop, snapshot.get, events.list,
// secrets.status, secret.set, secret.remove. Permissions (desktop, equipment)gateway We've checked the route. This is just a field trip.
import type { Journal, SecretStore } from '@product/contracts';
import {
  eventsListParams, integer, literal, object, optional, secretSlot, string, type EventEnvelope, type SecretSlot, type ServiceInfo,
} from '@product/protocol';
import { asJson, done, ok, rejected, withParams, type CommandRoutes, type QueryRoutes } from './outcome.js';

/** Path to key library method: only write, read only metadata, without reading values (Section 6.4 of 08).*/
export type HostSecrets = Pick<SecretStore, 'set' | 'remove' | 'status' | 'health'>;

export interface CoreRouteDeps {
  journal: Journal;
  /** Take as requested: gateway The frame and the root are still missing.*/
  secrets(): HostSecrets;
  /** service.info Remove headSeq Part other than this (Section 6.2.08).*/
  info(): Omit<ServiceInfo, 'headSeq'>;
  /** service.stop: and in the pipe stop, the signal follows the same stop path (08 Section 9.2).*/
  stop(): void;
}

/** Section 6.4: secret.set..not exceeding 16 KB. */
const SECRET_VALUE_MAX = 16 * 1024;
/** Provisional: one page not given limit So many times (08 Section 6.3 has a ceiling of 1000).*/
const EVENTS_DEFAULT_LIMIT = 200;

const snapshotParams = object({ at: optional(integer({ min: 0 })) });
const secretSetParams = object({ slot: secretSlot, value: string({ minLength: 1, maxLength: SECRET_VALUE_MAX }) });
const secretRemoveParams = object({ slot: secretSlot });

/** Provisional: Only Hashi of the mobile device gateway The interface cannot be changed.*/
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
