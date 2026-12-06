// The extrapolation status of a serial number (01 Section 7.5 Article 6, Section 9.1 Step 2: Same version of the rule, serial number not exceeding its latest snapshot and then push without a head start.
// Scrapshot from derived.db (B It's...DerivedStore- Yeah.SnapshotCache shape),It's a reusable derivative.:Status by schema It's just not going to work.
import type { JournalStore } from '@product/contracts';
import type { Schema, Seq, Snapshot } from '@product/protocol';
import type { WriterProjection } from '../writer/seal.js';
import { readPages } from './pages.js';

export interface SnapshotCache {
  latestSnapshot(projectionVersion: string, maxSeq: Seq): Snapshot | undefined;
  saveSnapshot(snap: Snapshot): void;
}

/** The access to the snapshot and the photo in it.state Revert to the verification rules for the extrapolation status (in the case of the "A" version).CR-03: Data read from file to be verified and used first.*/
export interface SnapshotStore<S> { cache: SnapshotCache; schema: Schema<S> }

export async function stateAt<S>(store: JournalStore, projection: WriterProjection<S>, snapshots: SnapshotStore<S> | undefined, at: Seq): Promise<{ state: S; replayed: number }> {
  let state = projection.initial();
  let from = 0;
  const saved = snapshots?.cache.latestSnapshot(projection.projectionVersion, at);
  if (snapshots !== undefined && saved !== undefined) {
    const checked = snapshots.schema.check(saved.state);
    if (checked.ok) {
      state = checked.value;
      from = saved.atSeq;
    }
  }
  let replayed = 0;
  for await (const event of readPages(store, from, at)) {
    state = projection.apply(state, event);
    replayed += 1;
  }
  return { state, replayed };
}
