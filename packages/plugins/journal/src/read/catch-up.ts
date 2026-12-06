// 某个序号时的推算状态（01 第 7.5 节第 6 条、第 9.1 节第 2 步）：取规则版本相同、序号不超过它的最新快照接着推，没有就从头推。
// 快照来自 derived.db（B 的 DerivedStore 合 SnapshotCache 的形状），是可删可重建的派生数据：状态按 schema 核不过就当没有。
import type { JournalStore } from '@product/contracts';
import type { Schema, Seq, Snapshot } from '@product/protocol';
import type { WriterProjection } from '../writer/seal.js';
import { readPages } from './pages.js';

export interface SnapshotCache {
  latestSnapshot(projectionVersion: string, maxSeq: Seq): Snapshot | undefined;
  saveSnapshot(snap: Snapshot): void;
}

/** 快照的存取，和把快照里的 state 还原成推算状态的校验规则（CR-03：从文件读回的数据先校验再用）。 */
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
