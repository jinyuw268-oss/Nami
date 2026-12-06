// 探针里每个 Agent 的“显示活动”（07 第 15.1 节的 ProbeAgent）：取 projection 的 deriveDisplay（01 第 7.3 节；界面和服务端同一份推算）。
// activity、activityRef、basis 三个字段照旧；断开时 activity 一律 unknown、不带引用和依据（07 第 12.1、15.1 节；验收 1-4）。
// display 是推算出的显示活动原样（出错的摘要和失败种类、等你决定的原因……）：断网、断开、重启时的状态从这里读（G 的 1-3、1-8 用例）；
// 断开时它按断开算（在工作的几种变成 unreachable，01 第 7.3 节）。
import { deriveDisplay, type ConnectionView, type DisplayActivity, type WorldState } from '@product/projection';
import type { AgentId, EpochMs, Seq } from '@product/protocol';

export type ProbeActivityKind = DisplayActivity['kind'];

export interface ProbeAgent {
  readonly agentId: AgentId;
  /** 断开时是 'unknown'：画面不再可信。 */
  readonly activity: ProbeActivityKind | 'unknown';
  /** 模型调用、工具调用、审批、委派、接管会话的标识（看活动种类）；别的是 null。断开时也是 null。 */
  readonly activityRef: string | null;
  /** 这个活动依据的执行记录序号（`Tracked` 的 basis）；断开时是空的。 */
  readonly basis: readonly Seq[];
  /** 推算出的显示活动原样（系统写的字和标识，不含模型写的文字）。 */
  readonly display: DisplayActivity;
}

function refOf(activity: DisplayActivity): string | null {
  switch (activity.kind) {
    case 'awaiting_model':
    case 'streaming': return activity.callId;
    case 'running_tool': return activity.toolCallId;
    case 'awaiting_approval': return activity.approvalId;
    case 'outsourced': return activity.assignmentId;
    case 'paused_by_user': return activity.computerSessionId;
    default: return null;
  }
}

/** 范围内全部在职 Agent（已归档的不列），按标识排。disconnected 给了就是和本机服务断开了（lastUpdateAt 是最后一次收到帧的时刻）。 */
export function probeAgents(world: WorldState, now: EpochMs, disconnected?: { readonly lastUpdateAt: EpochMs }): ProbeAgent[] {
  const connection: ConnectionView = disconnected === undefined ? { state: 'connected' } : { state: 'disconnected', lastUpdateAt: disconnected.lastUpdateAt };
  const shown = deriveDisplay(world, now, connection).agents;
  return (Object.keys(world.agents) as AgentId[]).sort().flatMap((agentId): ProbeAgent[] => {
    const agent = world.agents[agentId];
    const activity = shown[agentId]?.activity;
    if (agent === undefined || agent.archived || activity === undefined) return [];
    if (disconnected !== undefined) return [{ agentId, activity: 'unknown', activityRef: null, basis: [], display: activity.value }];
    return [{ agentId, activity: activity.value.kind, activityRef: refOf(activity.value), basis: [...activity.basis], display: activity.value }];
  });
}
