// Agent Port Pool (06 Section 4.3 "Acknowledge by Port", Terminology proxyPortPool): Leave a number of ports on the return ring address when the service is started (64 first, full then added, up to 256)
// Every one.Agent A special port is assigned to each mission; the agent identified the "port that's in the chain" by which.Agent, which mission; which mission is over or this Agent Port is back when you leave this job.
// When the pool is full, no port is shared. Call the operator to run this.sandbox_setup_failed- I'm not.Agent Too much."
// This class only allocates, does not listen, does not recognize connections: how to open the listening port from the infusion open Do (do)EgressProxy.listen) ) who belongs to the connection is to be used by the assembly whoHas Spell identify.
import type { AgentId, TaskId } from '@product/protocol';

export interface PortPoolOptions {
  /** Open another listening port at the loop address and return the port number.*/
  open: () => Promise<number>;
  /** First set-up, default 64.*/
  initial?: number;
  /** Up to a few, default 256.*/
  max?: number;
  /** A few more at a time, with full time. Default 64.*/
  step?: number;
}

export type AcquireResult = { ok: true; port: number } | { ok: false; reason: 'pool_exhausted' };

export interface PortHolder { agentId: AgentId; rootTaskId: TaskId }

const DEFAULT_INITIAL = 64;
const DEFAULT_MAX = 256;
const DEFAULT_STEP = 64;
const keyOf = (agentId: AgentId, rootTaskId: TaskId): string => `${agentId} ${rootTaskId}`;

export class ProxyPortPool {
  readonly #open: () => Promise<number>;
  readonly #initial: number;
  readonly #max: number;
  readonly #step: number;
  readonly #ports: number[] = [];
  /** The empty port, first, is in front: as late as possible, and the process left by the previous subject will not be recognized as a new subject immediately.*/
  readonly #free: number[] = [];
  readonly #leases = new Map<string, number>();
  readonly #holders = new Map<number, PortHolder>();
  #growing: Promise<void> | undefined;

  constructor(options: PortPoolOptions) {
    this.#open = options.open;
    this.#initial = options.initial ?? DEFAULT_INITIAL;
    this.#max = options.max ?? DEFAULT_MAX;
    this.#step = options.step ?? DEFAULT_STEP;
    if (this.#initial < 1 || this.#max < this.#initial || this.#step < 1) throw new Error('端口池的大小设置不合理：要 1 ≤ initial ≤ max，step ≥ 1');
  }

  /** Keep the initial port. On startup, change it.*/
  async open(): Promise<void> {
    await this.#grow(this.#initial - this.#ports.length);
  }

  /** All the ports in the pool now, up.*/
  ports(): readonly number[] {
    return [...this.#ports].sort((a, b) => a - b);
  }

  /** Here.Agent It's a special port; it's already there. I'm back.pool_exhausted Not shared.*/
  async acquire(agentId: AgentId, rootTaskId: TaskId): Promise<AcquireResult> {
    const key = keyOf(agentId, rootTaskId);
    for (;;) {
      const held = this.#leases.get(key);
      if (held !== undefined) return { ok: true, port: held };
      const port = this.#free.shift();
      if (port !== undefined) {
        this.#leases.set(key, port);
        this.#holders.set(port, { agentId, rootTaskId });
        return { ok: true, port };
      }
      if (this.#ports.length >= this.#max) return { ok: false, reason: 'pool_exhausted' };
      this.#growing ??= this.#grow(Math.min(this.#step, this.#max - this.#ports.length)).finally(() => { this.#growing = undefined; });
      await this.#growing;
    }
  }

  /** This.Agent Leave this root mission: take back its port.*/
  release(agentId: AgentId, rootTaskId: TaskId): void {
    const key = keyOf(agentId, rootTaskId);
    const port = this.#leases.get(key);
    if (port === undefined) return;
    this.#leases.delete(key);
    this.#holders.delete(port);
    this.#free.push(port);
  }

  /** End of root: take it back.Agent Port.*/
  releaseTask(rootTaskId: TaskId): void {
    for (const holder of [...this.#holders.values()]) {
      if (holder.rootTaskId === rootTaskId) this.release(holder.agentId, holder.rootTaskId);
    }
  }

  /** Who is this port now? It's not going back.undefined. */
  whoHas(port: number): PortHolder | undefined {
    return this.#holders.get(port);
  }

  /** Sandbox strategy.denyPorts: All the ports in the pool except for yourself, free (06 Section 4.3).*/
  denyPortsFor(own: number): number[] {
    return this.ports().filter((port) => port !== own);
  }

  async #grow(count: number): Promise<void> {
    for (let opened = 0; opened < count; opened += 1) {
      const port = await this.#open();
      this.#ports.push(port);
      this.#free.push(port);
    }
  }
}
