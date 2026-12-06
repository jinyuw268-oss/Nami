// Scratch guide (01 § 8.1;08 § 8.4 Article 1,5, 10 bootstrap: Run from the serial number of the snapshot; copy resync or 409 cursor_ahead,
// resync The frame is also sent to the interface, then the snapshot is retrieved, and then the photo is taken.onSnapshot Give me a new snapshot, and start a new stream from the new one's serial number.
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

  /** Write it down. Bring the new one when you change.*/
  subscribeLive(channels: LiveChannel[]): Promise<void> {
    this.#live = [...channels];
    return this.#inner.subscribeLive(this.#live);
  }

  /** The one in there was closed when the snapshot was being retrieved. Nothing.*/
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
      // void: Redirecting themselves to report results (change of state, onSnapshot It's just a defect, and it's an unprocessed rejection.
      if (state.kind === 'resyncing') void this.#resync(inner);
    });
    return inner;
  }

  // Retake snapshot: failure to push the stream to try again; 401 stops unauthorized No retrying 403 in rejected.
  async #resync(stale: StreamHandle): Promise<void> {
    stale.close();
    for (let attempt = 1; !this.#closed; attempt += 1) {
      let snapshot: Snapshot;
      try {
        snapshot = await this.#deps.fetchSnapshot();
      } catch (error) {
        // Expected failure: Cables denied or not connected (%)ApiError The rest of you throw it back.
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
