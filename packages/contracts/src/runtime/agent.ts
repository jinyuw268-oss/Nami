// 做事循环（04 第 3.1 节）：位置“做事循环”（00 第 4.2 节、02 第 5.1 节的 runtime），首版只由内置插件担任（04 第 1.4 节）。
// 做事循环不直接写任务和委派的状态，只经 SubAgentHost 报告，由协作编排核对后写事件。
import type { AssignmentError, AssignmentId, ComputerSessionId, MessageId, ModelCallId, PlanId, Seq, TaskId, ToolCallId } from '@product/protocol';
import type { AssignmentJob, SubAgentHost } from '../orchestrator/index.js';

/** 一次 start 对应一次委派的一段运行；重启后继续时再 start 一次。 */
export interface AgentRuntime {
  start(job: AssignmentJob, host: SubAgentHost): AgentRun;
}

export interface AgentRun {
  /** 有新输入；循环在下一个两步之间取走。内置实现只当“醒一下”，输入一律从推算状态重新读。 */
  notify(input: RunInput): void;
  /** 返回时循环已停在两步之间。 */
  pause(reason: PauseReason): Promise<void>;
  resume(): void;
  /**
 * 返回时进行中的模型调用、工具调用都已写了结束事件。例外是 service_stopping：在等批准的调用和同一批里排在它后面的不等也不写，
 * 在 StopOutcome.tools 里报 not_started，由下次启动的恢复照 01 第 9.1 节补（和被强杀一样）。
*/
  stop(reason: StopReason): Promise<StopOutcome>;
  /** error：循环判出的失败（04 第 3.1 节），协作编排照它写 assignment.failed（04b 第 8 节）。 */
  readonly done: Promise<{ outcome: 'completed' | 'failed' | 'cancelled' | 'interrupted'; error?: AssignmentError }>;
}

export type RunInput =
  /** intervention.instruction_added。 */
  | { kind: 'instruction'; seq: Seq }
  | { kind: 'message'; messageId: MessageId }
  /** 给主管的结果回传。 */
  | { kind: 'report'; assignmentId: AssignmentId }
  | { kind: 'plan'; planId: PlanId; revision: number; outcome: 'confirmed' | 'rejected' }
  /** 退回的上游重新完成。 */
  | { kind: 'upstream'; taskId: TaskId }
  /** 接管后交还。 */
  | { kind: 'released'; computerSessionId: ComputerSessionId };

export type PauseReason = 'budget' | 'user' | 'takeover';
/** 与 03 的 StopReason（模型回复的停止原因）同名不同义（04 第 3.1 节照写）。 */
export type StopReason = 'stopped' | 'reassigned' | 'plan_changed' | 'parent_cancelled' | 'service_stopping';

export interface StopOutcome {
  abortedModelCall?: ModelCallId;
  tools: { toolCallId: ToolCallId; outcome: 'not_started' | 'not_done' | 'partial' | 'unknown' | 'finished' }[];
}
