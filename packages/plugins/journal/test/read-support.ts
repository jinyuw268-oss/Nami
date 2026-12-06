// Read the test rule for the side: the real stage 1 B (Waiting)A6 Here, use what's in the core directory.service, blob Two small rules are written in two fields.
// The long run.projection The bag.createProjection Synthesis, with a base check on it.I-04).
import { createProjection, track, type Projector, type Tracked } from '@product/projection';
import {
  array, coreEventCatalog, integer, literal, object, oneOf, record, string, union,
  type EventDraft, type Schema, type SourceRef,
} from '@product/protocol';

export interface TestState { service: Tracked<'recovered' | 'stopping'> | null; purged: Record<string, Tracked<string>> }

const service: Projector<TestState['service']> = {
  name: 'service', version: 1,
  initial: () => null,
  apply(state, e) {
    if (e.type === 'service.recovered') return track('recovered', e);
    if (e.type === 'service.stopping') return track('stopping', e);
    return state;
  },
};

const purged: Projector<TestState['purged']> = {
  name: 'purged', version: 1,
  initial: () => ({}),
  apply(state, e) {
    if (e.type !== 'blob.purged' || typeof e.data !== 'object' || e.data === null || !('hash' in e.data) || !('reason' in e.data)) return state;
    const { hash, reason } = e.data;
    return typeof hash === 'string' && typeof reason === 'string' ? { ...state, [hash]: track(reason, e) } : state;
  },
};

export const TEST_PROJECTION = createProjection<TestState>({ parts: { service, purged }, recognize: (e) => coreEventCatalog.upcast(e) }, { checkBasis: true });

const tracked = <T>(value: Schema<T>) => object({ value, since: integer(), basis: array(integer()) });
export const testStateSchema = object({
  headSeq: integer(), projectionVersion: string(), unknownEventCount: integer(),
  service: union(literal(null), tracked(oneOf(['recovered', 'stopping']))),
  purged: record(tracked(string())),
});

export const SERVICE: SourceRef = { plugin: 'builtin.service', version: '0.1.0' };
export const JOURNAL: SourceRef = { plugin: 'builtin.journal', version: '0.1.0' };

const system = { kind: 'system', module: 'test' } as const;
export const recovered = (): EventDraft => ({ type: 'service.recovered', provenance: 'observed', actor: system, scope: {}, data: { interrupted: [] } });
export const stopping = (): EventDraft => ({ type: 'service.stopping', provenance: 'observed', actor: system, scope: {}, data: { reason: 'user' } });
export const hashOf = (n: number): string => n.toString(16).padStart(64, '0');
export const purgedDraft = (n: number, extra: Partial<EventDraft> = {}): EventDraft => ({
  type: 'blob.purged', provenance: 'observed', actor: system, scope: {}, data: { hash: hashOf(n), reason: 'retention' }, ...extra,
});
