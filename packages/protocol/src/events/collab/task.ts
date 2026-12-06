// task 领域（01 第 3.4 节；数据照 04b 第 2.2、4.3、10、16 节）。“已完成”只来自系统观察（I-05）：来源性质只许 observed。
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

/** 团队从哪来（04b 第 2.2 节）；none：单独交代。 */
export interface TeamRef { source: 'preset' | 'adhoc' | 'custom' | 'none'; templateId?: TeamTemplateId; templateVersion?: number }
export const teamRef: Schema<TeamRef> = named('TeamRef', object({
  source: oneOf(['preset', 'adhoc', 'custom', 'none']), templateId: optional(id('tmp')), templateVersion: optional(positive),
}));

/** 根任务（parentId 为 null）或方案项产生的子任务（04b 第 2.2 节）。 */
export type TaskCreatedData =
  | { taskId: TaskId; parentId: null; title: string;                // title 取你原话的前 40 个字
      request: string;                                              // 你的原话
      workspace: string; team: TeamRef;
      start: 'plan_first' | 'workflow' | 'solo'; leadAgentId: AgentId; maxParallel: number;
      userAttachments?: UserAttachment[] }                          // 你发起时附的（04b 第 2.6 节）；阶段 2
  | { taskId: TaskId; parentId: TaskId; title: TextField; brief: TextField;
      planId: PlanId; planItemId: string; revision: number;         // 由哪个修订号产生
      assigneeAgentId: AgentId; dependsOn: TaskId[]; expectedOutputs: ExpectedOutput[];
      layers: Layer[]; provider: string;                            // provider 是 SubAgentProviderId
      userAttachments?: UserAttachment[] };                         // 方案项 userAttachments 解析后的全文（04b 第 2.6 节）；阶段 2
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

/** 04b 第 2.2 节：resumed 不带 reason。 */
export interface TaskResumedData { taskId: TaskId }
export const taskResumedData: Schema<TaskResumedData> = named('TaskResumedData', object({ taskId: id('tsk') }));

/** 暂定：set 的形状 01 第 3.4 节、04b 第 16 节只写了字段名；按 04b 第 4.3 节的表（标题、说明、预期产出、依赖、层、负责人）
 *  取 task.created 子任务的同名字段，都可选。 */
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

// 必填关联：updated、stopped 为 rootTaskId 和 taskId（01 第 3.4 节末段、04b 第 16 节）；其余文档没写，暂定不要求。
// corr：01 第 2.3 节没给任务定关联号，暂定 optional。带 TextField、ModelText 的可能经 fullRef 引用大块内容，blobs 为 optional。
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
