// 沙箱运行的登记（06 第 4.3 节“认到哪次调用”）：端口只认到（Agent、根任务），同一个 Agent 并行的几条命令共用一个端口，
// 所以要知道这个主体此刻有哪几次运行在跑：只有一次就归它；有几次，联网记录写进每一次，挂起的审批绑定最早开始的那次。
// 本类不认人（认连接属于谁由装配处注入），只负责把“某个主体当前的运行”交给代理，并给每次运行记联网的主机名。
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
  /** 到现在放行过的主机名，按第一次出现的先后，不重复。 */
  hosts(): readonly string[];
  /** 这次运行结束了（命令退出、被停止、超时都调）：兑现 run.ended，之后不再出现在 ownerOf 里；重复调用没有副作用。 */
  end(): void;
}

interface Entry { readonly start: RunStart; readonly handle: RunHandle }

export class ProxyRuns {
  readonly #live = new Map<RunId, Entry>();

  /** 一次运行开始（在启动沙箱进程之前登记，进程一连上代理就找得到它）。同一个 runId 登记两次是调用方的缺陷，抛错。 */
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

  /** 这个主体此刻还没结束的运行，按登记先后，最早的在前。 */
  ownerOf(agentId: AgentId, rootTaskId: TaskId): ProxyOwner {
    const runs = [...this.#live.values()]
      .filter((entry) => entry.start.agentId === agentId && entry.start.rootTaskId === rootTaskId)
      .map((entry) => entry.handle.run);
    return { agentId, rootTaskId, runs };
  }
}
