// plan, task, assignment, artifact, handoff, message Events in six areas (01 Section 3.4; complete data breakdown)04b Section 2, 16)
// By field collab/Down (reference only one direction: plan, assignment → common; task → assignment; exchange → common;and other fields shared shared.ts)..and it's synthesized and turned out.
import type { EventTypeSpec } from '../catalog.js';
import { ASSIGNMENT_EVENTS, type AssignmentEventData } from './collab/assignment.js';
import { EXCHANGE_EVENTS, type ExchangeEventData } from './collab/exchange.js';
import { PLAN_EVENTS, type PlanEventData } from './collab/plan.js';
import { TASK_EVENTS, type TaskEventData } from './collab/task.js';

export {
  planAssignee, planChange, planConfirmedData, planDiscardedData, planItem, planItemInput, planProposedData, planRevisedData,
  type PlanAssignee, type PlanChange, type PlanConfirmedData, type PlanDiscardedData, type PlanItem, type PlanItemInput,
  type PlanProposedData, type PlanRevisedData,
} from './collab/plan.js';
export {
  taskCancelledData, taskCompletedData, taskCreatedData, taskFailedData, taskPausedData, taskReadyData, taskReopenedData, taskResumedData,
  taskStoppedData, taskUpdatedData, teamRef,
  type TaskCancelledData, type TaskCompletedData, type TaskCreatedData, type TaskFailedData, type TaskPausedData, type TaskReadyData,
  type TaskReopenedData, type TaskResumedData, type TaskStoppedData, type TaskUpdatedData, type TeamRef,
} from './collab/task.js';
export {
  assignmentCancelledData, assignmentCompletedData, assignmentCreatedData, assignmentError, assignmentFailedData, assignmentInterruptedData,
  assignmentProgressReportedData, assignmentPurpose, assignmentReport, assignmentReportedData, assignmentResumedData, assignmentStartedData, evidence,
  type AssignmentCancelledData, type AssignmentCompletedData, type AssignmentCreatedData, type AssignmentError, type AssignmentFailedData,
  type AssignmentInterruptedData, type AssignmentProgressReportedData, type AssignmentPurpose, type AssignmentReport, type AssignmentReportedData,
  type AssignmentResumedData, type AssignmentStartedData, type Evidence,
} from './collab/assignment.js';
export {
  artifactRecordedData, handoffDeliveredData, messageDeliveredData, messageSentData, party,
  type ArtifactRecordedData, type HandoffDeliveredData, type MessageDeliveredData, type MessageSentData, type Party,
} from './collab/exchange.js';

export interface CollabEventData extends PlanEventData, TaskEventData, AssignmentEventData, ExchangeEventData {}

/** With one defineEvents The results are sorted by type.*/
export const COLLAB_EVENTS: readonly EventTypeSpec[] = Object.freeze(
  [...PLAN_EVENTS, ...TASK_EVENTS, ...ASSIGNMENT_EVENTS, ...EXCHANGE_EVENTS].sort((a, b) => (a.type < b.type ? -1 : a.type > b.type ? 1 : 0)),
);
