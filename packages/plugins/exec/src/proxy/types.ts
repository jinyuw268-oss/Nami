// • Filtering agents (Section 4.3) external type: several things injected into assembly.
// Recognize which connection was run (IdentifyConnection By the assembly, the agent, whatever the case; the agent himself only cares about the connection.
import type { ApprovalQueue, IdGenerator, Journal, Logger, PolicyEngine } from '@product/contracts';
import type { AgentId, RunId, TaskId, ToolCallId } from '@product/protocol';

/** A connection to the agent: which listening port (remix) is coming in, who's the opposite.*/
export interface ConnectionOrigin {
  readonly localPort: number;
  readonly remoteAddress: string;
  readonly remotePort: number;
}

/** One sandbox operation (an order): the agent takes it to the host name of the network and at the end of them they are approved for scrap.*/
export interface ProxyRun {
  readonly runId: RunId;
  readonly toolCallId: ToolCallId;
  /** The cash is paid at the end of this operation.*/
  readonly ended: Promise<void>;
  /** The hostname that was released by proxy is entered in the network log that was running and handed over to the running time with the results of the tool (06 Section 4.3, 14 for 04).*/
  recordHost(host: string): void;
}

/** Who is this connection? Which one?Agent In which mission, and how many times it runs in the sandbox at this moment.*/
export interface ProxyOwner {
  readonly agentId: AgentId;
  readonly rootTaskId: TaskId;
  /** This is the subject at the moment, the uncompleted sandbox runs, in the order of beginning, the earliest; it can be empty.*/
  readonly runs: readonly ProxyRun[];
}

/** Injection: Which connection was run. No recognition. Return.undefined The agent refused.*/
export type IdentifyConnection = (origin: ConnectionOrigin) => ProxyOwner | undefined;

/**
 * Injection: Field name is analyzed, return to the full address of the name, in order of priority.reject).
 * Product entry is undelivered and is analysed in a system; only development access (in the case of the project)tools/dev-service.ts Pass it on.ST-2.7 Resolve the test domain name to the specified address (06 Section 4.3, 11 Section 3.3).
 */
export type HostResolver = (host: string) => Promise<readonly string[]>;

/** The methods used by the agent to approve and exercise authority: PolicyEngine The whole thing is satisfied.*/
export interface ProxyPolicy {
  decideSite: PolicyEngine['decideSite'];
  intercept: PolicyEngine['intercept'];
  readonly queue: Pick<ApprovalQueue, 'abandon'>;
}

export interface EgressProxyDeps {
  ids: IdGenerator;
  /** Write sandbox.denied, sandbox.denial_resolved; stamping is to the execution record (CR-10). */
  journal: Pick<Journal, 'append'>;
  policy: ProxyPolicy;
  identify: IdentifyConnection;
  log: Logger;
  resolve?: HostResolver;
  /**
   * exec.netAllowAll (06 Section 4.2, 4.3): When opened, the decomposition results in a connection to the public network address, and the "first-in-first-in" release is awarded, and the "no" rejection is denied;
   * The local link, the Internet address, as usual, is at 05, not relaxed by this switch.05.decideSite You can push it yourself.netAllowAll When we're done, we'll never get "first questions" here.
   */
  netAllowAll?: (owner: ProxyOwner) => boolean;
  /** Each listening port is connected to a number of connections with a maximum number of connections that exceed the direct disconnect; default 256.*/
  maxConnectionsPerPort?: number;
}
