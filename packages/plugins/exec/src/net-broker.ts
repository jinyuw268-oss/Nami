// Registration of the network of commands (06 Section 4.3): a sandbox before operation begins, to (06 Section 4.3)Agent (a) a dedicated proxy port to register this operation with the agent;
// The registration is cancelled at the end of the operation and the release of the hostname to the tool results (ToolOutcome.netHosts).
// It's just a wire. It's not touched.proxy/♪ In the files ♪F3 Port pool and operation registration is sent in by assembly.
// The port is being withdrawn (the root of the mission is over) and the port is being withdrawn (the end of the mission is now being done).Agent♪ I'm not here ♪pool.release, pool.releaseTask About what.
import type { IdentifyConnection, ProxyPortPool, ProxyRuns } from './proxy/index.js';
import type { AgentId, RunId, TaskId, ToolCallId } from '@product/protocol';
import { ExecToolError } from './errors.js';

export interface NetRunStart {
  agentId: AgentId;
  rootTaskId: TaskId;
  runId: RunId;
  toolCallId: ToolCallId;
}

/** A running online registry.*/
export interface NetLease {
  /** Special Agent Port: Sandbox Policy net.proxyPort And into the proxy variable.*/
  readonly proxyPort: number;
  /** The rest of the pool.Agent The proxy port plus the product's own port: exec.allowLocalBinding Open In loopback.denyPorts. */
  readonly denyPorts: readonly number[];
  /** The hostname that has been released so far, in the first place, does not repeat.*/
  hosts(): readonly string[];
  /** Run end (exit, stopped, time out, start failure all tune); no side effects of repeated calls.*/
  end(): void;
}

export interface NetBroker {
  /** Move the port pool before starting the sandbox process. Throw it when it's full.ExecToolError ('sandbox_setup_failed"At the same time, it says, Agent Too many."*/
  begin(start: NetRunStart): Promise<NetLease>;
}

export const POOL_EXHAUSTED_MESSAGE = '同时干活的 Agent 太多，暂时没有空的代理端口，请稍后再试';

export class ProxyNetBroker implements NetBroker {
  readonly #pool: ProxyPortPool;
  readonly #runs: ProxyRuns;
  readonly #productPorts: () => readonly number[];

  /** productPorts: The port where the product is listening to itself (house service, interface) is also denied when the loop is released.*/
  constructor(pool: ProxyPortPool, runs: ProxyRuns, productPorts: () => readonly number[] = () => []) {
    this.#pool = pool;
    this.#runs = runs;
    this.#productPorts = productPorts;
  }

  async begin(start: NetRunStart): Promise<NetLease> {
    const got = await this.#pool.acquire(start.agentId, start.rootTaskId);
    if (!got.ok) throw new ExecToolError('sandbox_setup_failed', POOL_EXHAUSTED_MESSAGE);
    // Register and start: the process is connected to the agent and finds out which operation it belongs to.
    const handle = this.#runs.begin(start);
    const denyPorts = [...new Set([...this.#pool.denyPortsFor(got.port), ...this.#productPorts()])].filter((port) => port !== got.port).sort((a, b) => a - b);
    return { proxyPort: got.port, denyPorts, hosts: () => handle.hosts(), end: () => { handle.end(); } };
  }
}

/** EgressProxy It's...identify: Who is the port that enters, and the main subject is running at the moment (the port is not split, it is returned)undefined The agent refused.*/
export function identifyByPort(pool: ProxyPortPool, runs: ProxyRuns): IdentifyConnection {
  return (origin) => {
    const holder = pool.whoHas(origin.localPort);
    return holder === undefined ? undefined : runs.ownerOf(holder.agentId, holder.rootTaskId);
  };
}
