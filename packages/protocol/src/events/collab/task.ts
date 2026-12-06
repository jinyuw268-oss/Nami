// task Area (01 Section 3.4; data exposure)04b Section 2.2, 4.3, 10, 16. "Faced" only from systematic observation (Sections 2.2, 4.3, 10, 16).I-05: Source nature only observed.
import { defineEvents } from '../../catalog.js';
import { modelText, type ModelText } from '../../envelope.js';
import { id, type AgentId, type ArtifactId, type AssignmentId, type PlanId, type TaskId, type TeamTemplateId } from '../../ids.js';
import { array, literal, named, object, oneOf, optional, string, union, type Schema } from '../../schema.js';
import {
  expectedOutput, layer, subAgentProviderId, textField, userAttachment,
  type ExpectedOutput, type Layer, type StopTarget, type TextField, type UserAttachment,
} from '../shared.js';
import { assignmentError, type AssignmentError } from './assignment.js';
import { nonEmpty, positive } from './common.js';

/** Where's the team from?04b Section 2.2; none: Separated.*/
export interface TeamRef { source: 'preset' | 'adhoc' | 'custom' | 'none'; templateId?: TeamTemplateId; templateVersion?: number }
export const teamRef: Schema<TeamRef> = named('TeamRef', object({
  source: oneOf(['preset', 'adhoc', 'custom', 'none']), templateId: optional(id('tmp')), templateVersion: optional(positive),
}));

/** Root Task (Performance)parentId Yes null (iii) Sub-tasks arising from programme items (04b Section 2.2.*/
export type TaskCreatedData =
  | { taskId: TaskId; parentId: null; title: string;                // title Take 40 words from your original words.
      request: string;                                              // Your words.
      workspace: string; team: TeamRef;
      start: 'plan_first' | 'workflow' | 'solo'; leadAgentId: AgentId; maxParallel: number;
      userAttachments?: UserAttachment[] }                          // You started it with this.04b Section 2.6; Phase 2
  | { taskId: TaskId; parentId: TaskId; title: TextField; brief: TextField;
      planId: PlanId; planItemId: string; revision: number;         // Which amendment number is generated
      assigneeAgentId: AgentId; dependsOn: TaskId[]; expectedOutputs: ExpectedOutput[];
      layers: Layer[]; provider: string;                            // provider Yes.SubAgentProviderId
      userAttachments?: UserAttachment[] };                         // Programme userAttachments The full text after the resolution (in %1)04b Section 2.6; Phase 2
export const taskCreatedData: Schema<TaskCreatedData> = named('TaskCreatedData', union(
  object({
    taskId: id('tsk'), parentId: literal(null), title: string(), request: string(), workspace: nonEmpty, team: teamRef,
    start: oneOf(['plan_first', 'workflow', 'solo']), leadAgentId: id('agt'), maxParallel: positive, userAttachments: optional(array(userAttachment)),
  }),
  object({
    taskId: id('tsk'), parentId: id('tsk'), title: textField, brief: textField, planId: id('pln'), planItemId: nonEmpty, revision: positive,
    assigneeAgentId: id('agt'), dependsOn: array(id('tsk')), expectedOutputs: array(expectedOutput, { minLength: 1 }), layers: array(layer),
    provider: subAgentProviderId, userAttachments: optional(array(userAttachment)),
  }),
));

export interface TaskReadyData { taskId: TaskId }
export const taskReadyData: Schema<TaskReadyData> = named('TaskReadyData', object({ taskId: id('tsk') }));

export interface TaskCompletedData { taskId: TaskId; artifacts: ArtifactId[]; assignmentId: AssignmentId }
export const taskCompletedData: Schema<TaskCompletedData> = named('TaskCompletedData', object({
  taskId: id('tsk'), artifacts: array(id('art')), assignmentId: id('asg'),
}));

export interface TaskFailedData { taskId: TaskId; assignmentId: AssignmentId; error: AssignmentError }
export const taskFailedData: Schema<TaskFailedData> = named('TaskFailedData', object({ taskId: id('tsk'), assignmentId: id('asg'), error: assignmentError }));

export interface TaskCancelledData { taskId: TaskId; reason: 'user' | 'stopped_root' | 'plan_discarded' | 'plan_changed' }
export const taskCancelledData: Schema<TaskCancelledData> = named('TaskCancelledData', object({
  taskId: id('tsk'), reason: oneOf(['user', 'stopped_root', 'plan_discarded', 'plan_changed']),
}));

export interface TaskReopenedData { taskId: TaskId; byAgentId: AgentId; reason: ModelText; returnCount: number }
export const taskReopenedData: Schema<TaskReopenedData> = named('TaskReopenedData', object({
  taskId: id('tsk'), byAgentId: id('agt'), reason: modelText, returnCount: positive,
}));

export interface TaskPausedData { taskId: TaskId; reason: 'budget' | 'interrupted' | 'user' }
export const taskPausedData: Schema<TaskPausedData> = named('TaskPausedData', object({ taskId: id('tsk'), reason: oneOf(['budget', 'interrupted', 'user']) }));

/** 04b Section 2.2: resumed No, I don't.reason. */
export interface TaskResumedData { taskId: TaskId }
export const taskResumedData: Schema<TaskResumedData> = named('TaskResumedData', object({ taskId: id('tsk') }));

/** Provisional: set Shape 01 Section 3.4, 04b Section 16 only has field names; press 04b Table for section 4.3 (title, description of expected output, dependency, layer, responsible)
 * Remove task.created The same name section for the submission, all options.*/
export interface TaskUpdatedData {
  taskId: TaskId; planId: PlanId; revision: number;
  set: { title?: TextField; brief?: TextField; expectedOutputs?: ExpectedOutput[]; dependsOn?: TaskId[]; layers?: Layer[]; assigneeAgentId?: AgentId };
}
export const taskUpdatedData: Schema<TaskUpdatedData> = named('TaskUpdatedData', object({
  taskId: id('tsk'), planId: id('pln'), revision: positive,
  set: object({
    title: optional(textField), brief: optional(textField), expectedOutputs: optional(array(expectedOutput, { minLength: 1 })),
    dependsOn: optional(array(id('tsk'))), layers: optional(array(layer)), assigneeAgentId: optional(id('agt')),
  }),
}));

export interface TaskStoppedData { taskId: TaskId; assignmentId?: AssignmentId; by: StopTarget['kind'] }
export const taskStoppedData: Schema<TaskStoppedData> = named('TaskStoppedData', object({
  taskId: id('tsk'), assignmentId: optional(id('asg')), by: oneOf(['root', 'task', 'agent']),
}));

export interface TaskEventData {
  'task.created': TaskCreatedData;
  'task.ready': TaskReadyData;
  'task.completed': TaskCompletedData;
  'task.failed': TaskFailedData;
  'task.cancelled': TaskCancelledData;
  'task.reopened': TaskReopenedData;
  'task.paused': TaskPausedData;
  'task.resumed': TaskResumedData;
  'task.updated': TaskUpdatedData;
  'task.stopped': TaskStoppedData;
}

// To fill in association: updated, stopped Yes rootTaskId and taskId (01 Section 3.4, end, 04b Section 16; the remaining documents are not written and are not requested for the time being.
// corr:01 Section 2.3 does not assign a link number to the mission, tentative optional I'm not sure.TextField, ModelText Possible history fullRef The blogger says: blobs Yes optional.
const TASK = { owner: '04', producers: ['orchestrator'], corr: 'optional' } as const;

export const TASK_EVENTS = defineEvents<TaskEventData>({
  'task.created': { ...TASK, scope: [], payload: taskCreatedData, blobs: 'optional' },
  'task.ready': { ...TASK, scope: [], payload: taskReadyData, blobs: 'none' },
  'task.completed': { ...TASK, scope: [], payload: taskCompletedData, blobs: 'none' },
  'task.failed': { ...TASK, scope: [], payload: taskFailedData, blobs: 'optional' },
  'task.cancelled': { ...TASK, scope: [], payload: taskCancelledData, blobs: 'none' },
  'task.reopened': { ...TASK, scope: [], payload: taskReopenedData, blobs: 'optional' },
  'task.paused': { ...TASK, scope: [], payload: taskPausedData, blobs: 'none' },
  'task.resumed': { ...TASK, scope: [], payload: taskResumedData, blobs: 'none' },
  'task.updated': { ...TASK, scope: ['rootTaskId', 'taskId'], payload: taskUpdatedData, blobs: 'optional' },
  'task.stopped': { ...TASK, scope: ['rootTaskId', 'taskId'], payload: taskStoppedData, blobs: 'none' },
});
