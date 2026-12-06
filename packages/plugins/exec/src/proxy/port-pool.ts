// 代理端口池（06 第 4.3 节“按端口认人”，术语 proxyPortPool）：本机服务启动时在回环地址上预留一批端口（先 64 个，用满再加，最多 256 个）
// 每个 Agent 在每个根任务里分到一个专用端口；代理按“连进来的是哪个端口”认出是哪个 Agent、哪个根任务；根任务结束或这个 Agent 离开这个任务时端口收回。
// 池满时不共用端口，调用方让这次运行以 sandbox_setup_failed 失败（说明写“同时干活的 Agent 太多”）。
// 本类只管分配，不监听、不认连接：怎么开监听端口由注入的 open 做（EgressProxy.listen），认连接属于谁由装配处用 whoHas 拼出 identify。
import type { AgentId, TaskId } from '@product/protocol';

export interface PortPoolOptions {
  /** 在回环地址上再开一个监听端口，返回端口号。 */
  open: () => Promise<number>;
  /** 一开始预留几个，默认 64。 */
  initial?: number;
  /** 最多几个，默认 256。 */
  max?: number;
  /** 用满以后一次加几个，默认 64。 */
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
  /** 空闲的端口，先收回的排在前面：尽量晚一点再分给别人，上一个主体留下的进程连过来时不会马上认成新主体。 */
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

  /** 预留起始的那批端口。启动时调一次。 */
  async open(): Promise<void> {
    await this.#grow(this.#initial - this.#ports.length);
  }

  /** 池里现在全部的端口（含空闲的），升序。 */
  ports(): readonly number[] {
    return [...this.#ports].sort((a, b) => a - b);
  }

  /** 给（Agent、根任务）分一个专用端口；已经有就还是它。池满返回 pool_exhausted，不共用。 */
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

  /** 这个 Agent 离开这个根任务：收回它的端口。 */
  release(agentId: AgentId, rootTaskId: TaskId): void {
    const key = keyOf(agentId, rootTaskId);
    const port = this.#leases.get(key);
    if (port === undefined) return;
    this.#leases.delete(key);
    this.#holders.delete(port);
    this.#free.push(port);
  }

  /** 根任务结束：收回它名下所有 Agent 的端口。 */
  releaseTask(rootTaskId: TaskId): void {
    for (const holder of [...this.#holders.values()]) {
      if (holder.rootTaskId === rootTaskId) this.release(holder.agentId, holder.rootTaskId);
    }
  }

  /** 这个端口现在分给了谁；没分出去（空闲、收回了、不是池里的）返回 undefined。 */
  whoHas(port: number): PortHolder | undefined {
    return this.#holders.get(port);
  }

  /** 沙箱策略的 denyPorts：池里除了自己那个以外的全部端口，含空闲的（06 第 4.3 节）。 */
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
