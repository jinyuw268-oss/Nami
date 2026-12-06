// Debiting frame (Section 7.2, 7.5): WorldState..for each field field to be filled by Projector pipe, synthesize the whole state by field name, apply the event by article.
// Pure function to extrapolate "event sequence + extrapolation version of the rule state": no reading clock, random number, no doing I/O, apply in a fixed order by field name (check:purity- What?
import type { EventEnvelope, Seq } from '@product/protocol';
import { basisViolations, deepFreeze } from './basis.js';

/** (a) The rule of extrapolation in a field: pure function; apply Return as you do when you encounter an unknown type state (01 § 7.2 ). Return to the same quote without change.
 *  before The whole state before the event (read only): the event only carries id Time (if assignment.started (i) To determine on this basis who it belongs to;
 * All the fields are the same.before So the sequence of application doesn't affect the result.*/
export interface Projector<S, W = unknown> { name: string; version: number; initial(): S; apply(state: S, event: EventEnvelope, before: W): S }

/** Three headers for the whole state (01 Section 7.2)WorldState I'm not gonna be able to get a job.*/
export interface ProjectionHead { headSeq: Seq; projectionVersion: string; unknownEventCount: number }
export type Projected<S> = ProjectionHead & S;

export interface ProjectionSpec<S> {
  /** A rule of extrapolation for each field. The key is: WorldState The field name in it.*/
  parts: { readonly [K in keyof S]: Projector<S[K], Projected<S>> };
  /** The event known goes back to the current version (01 § 5.3 ) and the unknown returns undefined: Skip and count (01 Section 7.5 Article 4, 5)*/
  recognize(event: EventEnvelope): EventEnvelope | undefined;
}

export interface Projection<S> {
  /** Field names and versions in various fields, sorted by field name; different means that the extrapolation rules have changed and old snapshots are invalidated (01 Section 7.5 Article 6).*/
  readonly projectionVersion: string;
  initial(): Projected<S>;
  apply(state: Projected<S>, event: EventEnvelope): Projected<S>;
}

const HEAD_KEYS: readonly string[] = ['headSeq', 'projectionVersion', 'unknownEventCount'];

function fieldPath(key: string, inner: string): string {
  if (inner === '') return key;
  return inner.startsWith('[') ? `${key}${inner}` : `${key}.${inner}`;
}

/** checkBasis: develop and test models, pre-calculate the last state and event, extrapolate the later check I-04 (01 Section 7.4); non-satisfaction is procedural defect, error is thrown.*/
export function createProjection<S extends object>(spec: ProjectionSpec<S>, options: { checkBasis?: boolean } = {}): Projection<S> {
  const keys = (Object.keys(spec.parts) as (keyof S & string)[]).sort();
  const clash = keys.find((key) => HEAD_KEYS.includes(key));
  if (clash !== undefined) throw new Error(`领域字段 ${clash} 与整份状态的头字段重名（01 第 7.2 节）`);
  const projectionVersion = keys.map((key) => `${key}@${spec.parts[key].version}`).join(',');
  const checkBasis = options.checkBasis === true;
  const finish = (state: Projected<S>): Projected<S> => (checkBasis ? deepFreeze(state) : state);

  return {
    projectionVersion,
    initial() {
      const slices = {} as S;
      for (const key of keys) slices[key] = spec.parts[key].initial();
      return finish({ ...slices, headSeq: 0, projectionVersion, unknownEventCount: 0 });
    },
    apply(state, event) {
      if (event.seq <= state.headSeq) {
        throw new Error(`第 ${event.seq} 条事件不在已推到的第 ${state.headSeq} 条之后：同一条推了两次，或者顺序乱了`);
      }
      if (checkBasis) {
        deepFreeze(state);
        deepFreeze(event);
      }
      const current = spec.recognize(event);
      if (current === undefined) return finish({ ...state, headSeq: event.seq, unknownEventCount: state.unknownEventCount + 1 });
      const slices: S = state;
      let next: Projected<S> = state;
      for (const key of keys) {
        const part = spec.parts[key];
        const before = slices[key];
        const after = part.apply(before, current, state);
        if (after === before) continue;
        if (checkBasis) {
          const missing = basisViolations(before, after, event.seq).map((inner) => fieldPath(key, inner));
          if (missing.length > 0) {
            throw new Error(`I-04：推算规则 ${part.name} 改了 ${missing.join('、')} 的值，依据里却没有第 ${event.seq} 条事件（01 第 7.4 节）`);
          }
        }
        next = { ...next, [key]: after };
      }
      return finish({ ...next, headSeq: event.seq });
    },
  };
}
