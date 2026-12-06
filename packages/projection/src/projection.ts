// 推算框架（01 第 7.2、7.5 节）：WorldState 的每个领域字段由一个 Projector 管，按字段名合成整份状态，逐条应用事件。
// 推算是“事件序列 + 推算规则版本 → 状态”的纯函数：不读时钟、随机数，不做 I/O，按字段名的固定顺序应用（check:purity 管着）。
import type { EventEnvelope, Seq } from '@product/protocol';
import { basisViolations, deepFreeze } from './basis.js';

/** 一个领域的推算规则：纯函数；apply 遇到不认识的类型原样返回 state（01 第 7.2 节）。没变就返回同一个引用。
 *  before 是这条事件之前的整份状态（只读）：事件只带 id 时（如 assignment.started），据此查它属于谁；
 *  各领域看到的都是同一份 before，所以应用顺序不影响结果。 */
export interface Projector<S, W = unknown> { name: string; version: number; initial(): S; apply(state: S, event: EventEnvelope, before: W): S }

/** 整份状态都有的三个头字段（01 第 7.2 节 WorldState 的前三个）。 */
export interface ProjectionHead { headSeq: Seq; projectionVersion: string; unknownEventCount: number }
export type Projected<S> = ProjectionHead & S;

export interface ProjectionSpec<S> {
  /** 每个领域字段一个推算规则，键就是 WorldState 里的字段名。 */
  parts: { readonly [K in keyof S]: Projector<S[K], Projected<S>> };
  /** 认识的事件返回升到当前版本的那一份（01 第 5.3 节），不认识的返回 undefined：跳过并计数（01 第 7.5 节第 4、5 条）。 */
  recognize(event: EventEnvelope): EventEnvelope | undefined;
}

export interface Projection<S> {
  /** 各领域的字段名与版本，按字段名排序拼成；不同就说明推算规则变了，旧快照作废（01 第 7.5 节第 6 条）。 */
  readonly projectionVersion: string;
  initial(): Projected<S>;
  apply(state: Projected<S>, event: EventEnvelope): Projected<S>;
}

const HEAD_KEYS: readonly string[] = ['headSeq', 'projectionVersion', 'unknownEventCount'];

function fieldPath(key: string, inner: string): string {
  if (inner === '') return key;
  return inner.startsWith('[') ? `${key}${inner}` : `${key}.${inner}`;
}

/** checkBasis：开发和测试模式，推算前冻住上一份状态与事件，推算后查 I-04（01 第 7.4 节）；不满足是程序缺陷，抛错。 */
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
