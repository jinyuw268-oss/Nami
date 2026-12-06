// 玩具推算模型：只数收到了几条事件。真的 WorldState 在 B 线的 projection 里（P1-09 第二步），合并后换上；
// 状态容器对 WorldModel<S> 泛型，所以这里的玩具足够测它的流程。
import { createProjection, type Projected, type Projector } from '@product/projection';
import { eventEnvelope, integer, object, parseJson, string, type Checked, type EventEnvelope, type Seq } from '@product/protocol';
import type { WorldModel } from '../../src/store/world.js';

export interface ToyState { events: number }

const counter: Projector<number> = { name: 'events', version: 1, initial: () => 0, apply: (state) => state + 1 };

export const toyProjection = createProjection<ToyState>({ parts: { events: counter }, recognize: (event) => event });

const toyStateSchema = object({
  events: integer({ min: 0 }), headSeq: integer({ min: 0 }), projectionVersion: string({ minLength: 1 }), unknownEventCount: integer({ min: 0 }),
});

export const toyModel: WorldModel<ToyState> = {
  projection: toyProjection,
  decode(snapshot): Checked<Projected<ToyState>> { return toyStateSchema.check(snapshot.state); },
};

/** 快照里的 state：已经推到第 seq 条，数过 events 条。 */
export function toyStateAt(seq: Seq, events: number = seq): Projected<ToyState> {
  return { events, headSeq: seq, projectionVersion: toyProjection.projectionVersion, unknownEventCount: 0 };
}

/** 玩具模型只看 seq；信封的其余字段是合法的样子（类型是自定的 toy.counted，数据是 unknown）。
 *  像线上的事件一样从 JSON 文本经 protocol 的校验得到：造信封只有执行记录能做（CR-10），界面一侧只有“收到、校验”。 */
export function toyEvent(seq: Seq): EventEnvelope {
  const id = `evt_${String(seq).padStart(26, '0')}`;
  const text = `{"seq":${seq},"id":"${id}","ts":${1_000_000 + seq},"type":"toy.counted","v":1,"provenance":"observed",`
    + '"source":{"plugin":"test.toy","version":"0.0.0"},"actor":{"kind":"system","module":"toy"},"scope":{},"data":{},'
    + `"hash":"${'0'.repeat(64)}"}`;
  const parsed = parseJson(text, eventEnvelope);
  if (!parsed.ok) throw new Error(`玩具事件不合格：${JSON.stringify(parsed.issues)}`);
  return parsed.value;
}
