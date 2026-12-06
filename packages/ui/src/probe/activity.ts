// Every one of the probes.Agent"Showing activity" (07 Section 15.1 ProbeAgent: to take projection It's...deriveDisplay (01 Section 7.3; interface and service end same extrapolation)
// activity, activityRef, basis 3 fields as they are; when disconnected activity All of them.unknown, without reference and basis (07 § 12.1, 15.1; acceptance 1-4).
// display It is extrapolated to show the activity as it is (the summary of the error and the type of failure, for reasons you decide...): the net is disconnected, the state of the activity is read from here when restarting (the error is not the cause of the failure)G 1 - 3, 1 - 8 for example;
// It's off-lined when it's off.unreachable,01 I'm sorry 7.3 Section).
import { deriveDisplay, type ConnectionView, type DisplayActivity, type WorldState } from '@product/projection';
import type { AgentId, EpochMs, Seq } from '@product/protocol';

export type ProbeActivityKind = DisplayActivity['kind'];

export interface ProbeAgent {
  readonly agentId: AgentId;
  /** Break 'at 'unknown': The picture is no longer credible.*/
  readonly activity: ProbeActivityKind | 'unknown';
  /** Model calls, tools, approval, accreditation, taking over the session logo (see type of activity); null And when it's off, too.null. */
  readonly activityRef: string | null;
  /** The activity is based on the execution record serial number (in the case of the project activity)`Tracked`It's...basis; When disconnected, it's empty.*/
  readonly basis: readonly Seq[];
  /** The calculated display activity is as it is (systemic writing and identification, not text without model writing).*/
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

/** All active staff in range Agent (Exclose archived) by marking row.disconnected I'm just giving it away from my service.lastUpdateAt It's the last time you get the frame.*/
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
