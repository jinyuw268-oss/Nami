// Register of sandbox operations (06 Section 4.3 "When Calles Recognized"): only port recognition Agent The same one.Agent The same order was shared by one port, and the same order was issued.
// So you need to know how many times this subject runs at this point: only once it is; and on a few occasions, the online logs are written every time, the suspended approvals are tied to the first time.
// This class is not recognized (who knows who the connection is injected by assembly), only is responsible for handing over "the current running of a subject" to the agent and giving the host name of each operation to be connected.
import type { AgentId, RunId, TaskId, ToolCallId } from '@product/protocol';
import type { ProxyOwner, ProxyRun } from './types.js';

export interface RunStart {
  agentId: AgentId;
  rootTaskId: TaskId;
  runId: RunId;
  toolCallId: ToolCallId;
}

export interface RunHandle {
  readonly run: ProxyRun;
  /** The hostname that has been released so far, in the first place, does not repeat.*/
  hosts(): readonly string[];
  /** This operation is over (orders to quit, stop, time out): run.ended, and then never again.ownerOf Lee; no side effects of repeated calls.*/
  end(): void;
}

interface Entry { readonly start: RunStart; readonly handle: RunHandle }

export class ProxyRuns {
  readonly #live = new Map<RunId, Entry>();

  /** One start of operation (registration before starting sandbox process, with a proxy on the chain).runId Two registrations are a fault of the caller.*/
  begin(start: RunStart): RunHandle {
    if (this.#live.has(start.runId)) throw new Error(`运行 ${start.runId} 已经登记过`);
    const hosts = new Set<string>();
    let finish: () => void = () => undefined;
    const ended = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const handle: RunHandle = {
      run: { runId: start.runId, toolCallId: start.toolCallId, ended, recordHost: (host) => { hosts.add(host); } },
      hosts: () => [...hosts],
      end: () => {
        this.#live.delete(start.runId);
        finish();
      },
    };
    this.#live.set(start.runId, { start, handle });
    return handle;
  }

  /** This subject is still running, in order of registration, the first one in the front.*/
  ownerOf(agentId: AgentId, rootTaskId: TaskId): ProxyOwner {
    const runs = [...this.#live.values()]
      .filter((entry) => entry.start.agentId === agentId && entry.start.rootTaskId === rootTaskId)
      .map((entry) => entry.handle.run);
    return { agentId, rootTaskId, runs };
  }
}
