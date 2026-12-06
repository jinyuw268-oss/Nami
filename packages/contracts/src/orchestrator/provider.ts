// 子 Agent 提供者（04b 第 8 节，D-23）：扩展点“子 Agent 提供者”（00 第 4.2 节、02 第 5.1 节的 subagent_provider）。
// 内置提供者（04 第 10 节）的 start 直接调 AgentRuntime.start；第三方提供者一律按 visibility: 'opaque' 对待（02 第 5.6 节）。
import type { AssignmentId, AssignmentPurpose, Layer, ModelRef, SubAgentProviderId, TaskId } from '@product/protocol';
import type { AgentRun, AgentSpec } from '../runtime/index.js';
import type { CollabPort } from './collab.js';

export interface SubAgentProvider {
  readonly id: SubAgentProviderId;
  readonly info: SubAgentProviderInfo;
  start(job: AssignmentJob, host: SubAgentHost): SubAgentRun;
}

export interface SubAgentProviderInfo {
  displayName: string;
  /** opaque：内部过程不可见。 */
  visibility: 'full' | 'opaque';
  supports: { instructions: boolean; messages: boolean; stop: 'immediate' | 'best_effort'; takeover: boolean; resume: boolean };
  /** 它能做哪几层。 */
  layers: Layer[];
}

export interface AssignmentJob {
  assignmentId: AssignmentId;
  taskId: TaskId;
  rootTaskId: TaskId;
  purpose: AssignmentPurpose;
  role: 'lead' | 'member' | 'solo';
  agent: AgentSpec;
  modelRef: ModelRef;
  layers: Layer[];
  workspace: string;
  /** 方案项 itemId；子任务有，solo / 无方案项省略。 */
  planItemId?: string;
  /** 继续同一个委派时。 */
  resume?: { after: 'interrupted' | 'paused' };
}

/** 提供者回调本产品的唯一入口：已绑定到这次委派，所有写记录的动作都经协作编排核对。 */
export interface SubAgentHost extends CollabPort {
  /** → assignment.progress_reported（external）。 */
  progress(note: { text: string; stage?: string }): Promise<void>;
  /** 停止、改派、取消时触发。 */
  readonly signal: AbortSignal;
}

/** 04 第 3.1 节。 */
export type SubAgentRun = AgentRun;
