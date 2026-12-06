// 快照引导（01 第 8.1 节；08 第 8.4 节第 1、5 条，第 10 节 bootstrap）：从快照的序号开流；收到 resync 或 409 cursor_ahead，
// resync 帧照样交给界面，再重取快照、经 onSnapshot 交出新快照（暂定的出口），从新快照的序号开一条新流。
import type { LiveChannel, Seq, Snapshot, StreamFrame } from '@product/protocol';
import { ApiError, unauthenticatedReason } from './errors.js';
import { sleep } from './http.js';
import { backoffMs, isRefusal, rejectedState } from './stream.js';
import type { BootstrapStream, ClientClock, ConnectionState, StreamHandle } from './types.js';

export interface BootstrapDeps {
  readonly clock: ClientClock;
  readonly random: { next(): number } | undefined;
  fetchSnapshot(): Promise<Snapshot>;
  open(after: Seq): StreamHandle;
}

export class BootstrapConnection implements BootstrapStream {
  readonly #deps: BootstrapDeps;
  readonly #frameListeners = new Set<(frame: StreamFrame) => void>();
  readonly #stateListeners = new Set<(state: ConnectionState) => void>();
  readonly #snapshotListeners = new Set<(snapshot: Snapshot) => void>();
  #inner: StreamHandle;
  #state: ConnectionState;
  #live: LiveChannel[] = [];
  #closed = false;

  constructor(deps: BootstrapDeps, snapshot: Snapshot) {
    this.#deps = deps;
    this.#inner = this.#attach(snapshot.atSeq);
    this.#state = this.#inner.state();
  }

  state(): ConnectionState {
    return this.#state;
  }

  onState(fn: (state: ConnectionState) => void): () => void {
    this.#stateListeners.add(fn);
    return () => {
      this.#stateListeners.delete(fn);
    };
  }

  onFrame(fn: (frame: StreamFrame) => void): () => void {
    this.#frameListeners.add(fn);
    return () => {
      this.#frameListeners.delete(fn);
    };
  }

  onSnapshot(fn: (snapshot: Snapshot) => void): () => void {
    this.#snapshotListeners.add(fn);
    return () => {
      this.#snapshotListeners.delete(fn);
    };
  }

  /** 记下来，换流时带给新的那条。 */
  subscribeLive(channels: LiveChannel[]): Promise<void> {
    this.#live = [...channels];
    return this.#inner.subscribeLive(this.#live);
  }

  /** 正在重取快照时里面那条已经关了，什么都不做。 */
  wake(): void {
    this.#inner.wake();
  }

  close(): void {
    this.#closed = true;
    this.#inner.close();
    this.#frameListeners.clear();
    this.#stateListeners.clear();
    this.#snapshotListeners.clear();
  }

  #attach(after: Seq): StreamHandle {
    const inner = this.#deps.open(after);
    inner.onFrame((frame) => {
      for (const listener of [...this.#frameListeners]) listener(frame);
    });
    inner.onState((state) => {
      this.#setState(state);
      // void：重新引导自己报告结果（状态变化、onSnapshot），抛出的只会是缺陷，让它成为未处理的拒绝。
      if (state.kind === 'resyncing') void this.#resync(inner);
    });
    return inner;
  }

  // 重取快照：失败按推送流同样的退避再试；401 就停在 unauthorized，不可重试的 403 停在 rejected。
  async #resync(stale: StreamHandle): Promise<void> {
    stale.close();
    for (let attempt = 1; !this.#closed; attempt += 1) {
      let snapshot: Snapshot;
      try {
        snapshot = await this.#deps.fetchSnapshot();
      } catch (error) {
        // 预期失败：取快照被拒或连不上（ApiError）。其余重新抛出。
        if (!(error instanceof ApiError)) throw error;
        if (error.status === 401) {
          this.#setState({ kind: 'unauthorized', reason: unauthenticatedReason(error) });
          return;
        }
        if (isRefusal(error)) {
          this.#setState(rejectedState(error));
          return;
        }
        await sleep(this.#deps.clock, backoffMs(attempt, this.#deps.random));
        continue;
      }
      if (this.#closed) return;
      for (const listener of [...this.#snapshotListeners]) listener(snapshot);
      this.#inner = this.#attach(snapshot.atSeq);
      if (this.#live.length > 0) await this.#inner.subscribeLive(this.#live);
      return;
    }
  }

  #setState(state: ConnectionState): void {
    if (this.#closed) return;
    this.#state = state;
    for (const listener of [...this.#stateListeners]) listener(state);
  }
}
