// Toys extrapolation model: Only a few incidents were received. Really.WorldState Yes.B Line projection Lee P1-09 (a) The second step, which is replaced by the combined;
// Status container pair WorldModel<S So the toys here are enough to measure its process.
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

/** It's in the photo.state: It's pushed to the beginning seq- The strip. - Count it.events Article. 12*/
export function toyStateAt(seq: Seq, events: number = seq): Projected<ToyState> {
  return { events, headSeq: seq, projectionVersion: toyProjection.projectionVersion, unknownEventCount: 0 };
}

/** Toy models are all you see.seq;the remaining fields of the envelope are legitimate (types are self-determined)toy.counted The data is...unknown).
 * From the same thing as the events on the line JSON Text protocol The letter is only available for execution (in the case of the case of the case).CR-10 Only "receive, verify" on the side of the interface.*/
export function toyEvent(seq: Seq): EventEnvelope {
  const id = `evt_${String(seq).padStart(26, '0')}`;
  const text = `{"seq":${seq},"id":"${id}","ts":${1_000_000 + seq},"type":"toy.counted","v":1,"provenance":"observed",`
    + '"source":{"plugin":"test.toy","version":"0.0.0"},"actor":{"kind":"system","module":"toy"},"scope":{},"data":{},'
    + `"hash":"${'0'.repeat(64)}"}`;
  const parsed = parseJson(text, eventEnvelope);
  if (!parsed.ok) throw new Error(`玩具事件不合格：${JSON.stringify(parsed.issues)}`);
  return parsed.value;
}
