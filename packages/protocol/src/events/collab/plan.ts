// plan 领域（01 第 3.4 节；数据照 04b 第 2.1、16 节）。方案项的 brief、rationale 等写成 TextField：主管提的是模型文字，
// 你修改的、按固定流程生成的是普通字符串（04b 第 4.2、4.4 节）。
import { defineEvents } from '../../catalog.js';
import { id, type AgentId, type PlanId, type TaskId, type TeamTemplateId } from '../../ids.js';
import { array, literal, named, object, oneOf, optional, union, type Schema } from '../../schema.js';
import {
  agentRole, expectedOutput, layer, modelRef, subAgentProviderId, textField, userAttachmentRef, type AgentRole, type ExpectedOutput, type Layer, type ModelRef, type TextField,
} from '../shared.js';
import { nonEmpty, positive } from './common.js';

/** 方案项的负责人（04b 第 2.1 节）。 */
export type PlanAssignee =
  | { kind: 'existing'; agentId: AgentId; modelRef?: ModelRef }
  | { kind: 'new'; slotKey: string; name: TextField; role: AgentRole; modelRef: ModelRef; layers: Layer[] };
export const planAssignee: Schema<PlanAssignee> = named('PlanAssignee', union(
  object({ kind: literal('existing'), agentId: id('agt'), modelRef: optional(modelRef) }),
  object({
    kind: literal('new'), slotKey: nonEmpty, name: textField, role: agentRole, modelRef, layers: array(layer),
  }),
));

/** 方案项（04b 第 2.1 节）。provider 是 SubAgentProviderId，默认 'builtin'。 */
export interface PlanItem {
  itemId: string;                      // 方案内唯一，一经提出不再改
  title: TextField;
  brief: TextField;
  assignee: PlanAssignee;
  layers: Layer[];
  dependsOn: string[];                 // 依赖的 itemId
  expectedOutputs: ExpectedOutput[];   // 至少一项
  sites?: string[];                    // 预计要访问的网站（N-15）
  provider: string;
  userAttachments?: string[];          // 交给这一项的你的附件，写 UserAttachment.ref（04b 第 2.6 节）；阶段 2
}
export type PlanItemInput = Omit<PlanItem, 'provider'> & { provider?: string };

const itemFields = {
  itemId: nonEmpty, title: textField, brief: textField, assignee: planAssignee, layers: array(layer), dependsOn: array(nonEmpty),
  expectedOutputs: array(expectedOutput, { minLength: 1 }), sites: optional(array(nonEmpty)),
  userAttachments: optional(array(userAttachmentRef)),
};
export const planItem: Schema<PlanItem> = named('PlanItem', object({ ...itemFields, provider: subAgentProviderId }));
export const planItemInput: Schema<PlanItemInput> = named('PlanItemInput', object({ ...itemFields, provider: optional(subAgentProviderId) }));

/** 方案修订里的一处变化（04b 第 2.1 节）；主管和你用同一种写法。 */
export type PlanChange =
  | { op: 'add'; item: PlanItemInput }
  | { op: 'remove'; itemId: string }
  | { op: 'update'; itemId: string; set: Partial<Omit<PlanItem, 'itemId'>> };
export const planChange: Schema<PlanChange> = named('PlanChange', union(
  object({ op: literal('add'), item: planItemInput }),
  object({ op: literal('remove'), itemId: nonEmpty }),
  object({
    op: literal('update'), itemId: nonEmpty,
    set: object({
      title: optional(textField), brief: optional(textField), assignee: optional(planAssignee), layers: optional(array(layer)),
      dependsOn: optional(array(nonEmpty)), expectedOutputs: optional(array(expectedOutput, { minLength: 1 })), sites: optional(array(nonEmpty)),
      provider: optional(subAgentProviderId),
      userAttachments: optional(array(userAttachmentRef)),
    }),
  }),
));

// 1 至 20 项：04b 第 4.1 节第 1 条，提出、重提、确认前都查。
const items = array(planItem, { minLength: 1, maxLength: 20 });

export interface PlanProposedData { planId: PlanId; rootTaskId: TaskId; revision: 1; items: PlanItem[]; rationale: TextField }
export const planProposedData: Schema<PlanProposedData> = named('PlanProposedData', object({
  planId: id('pln'), rootTaskId: id('tsk'), revision: literal(1), items, rationale: textField,
}));

/** items 是改后的全份。 */
export interface PlanRevisedData { planId: PlanId; revision: number; base: number; changes: PlanChange[]; items: PlanItem[]; reason?: TextField }
export const planRevisedData: Schema<PlanRevisedData> = named('PlanRevisedData', object({
  planId: id('pln'), revision: positive, base: positive, changes: array(planChange), items, reason: optional(textField),
}));

/** by 为 lead：开工后主管的修订随写随生效（04b 第 4.3 节）。 */
export interface PlanConfirmedData { planId: PlanId; revision: number; by: 'user' | 'template' | 'lead'; templateId?: TeamTemplateId; templateVersion?: number }
export const planConfirmedData: Schema<PlanConfirmedData> = named('PlanConfirmedData', object({
  planId: id('pln'), revision: positive, by: oneOf(['user', 'template', 'lead']), templateId: optional(id('tmp')), templateVersion: optional(positive),
}));

export interface PlanDiscardedData { planId: PlanId; revision: number }
export const planDiscardedData: Schema<PlanDiscardedData> = named('PlanDiscardedData', object({ planId: id('pln'), revision: positive }));

export interface PlanEventData {
  'plan.proposed': PlanProposedData;
  'plan.revised': PlanRevisedData;
  'plan.confirmed': PlanConfirmedData;
  'plan.discarded': PlanDiscardedData;
}

// corr 是 planId（01 第 2.3 节）。没写必填关联，scope 为空（01 第 2.3 节）。
// 带 TextField 的两种可能经 ModelText.fullRef 引用大块内容，blobs 为 optional。
const PLAN = { owner: '04', producers: ['orchestrator'], corr: 'required' } as const;

export const PLAN_EVENTS = defineEvents<PlanEventData>({
  'plan.proposed': { ...PLAN, scope: [], payload: planProposedData, blobs: 'optional' },
  'plan.revised': { ...PLAN, scope: [], payload: planRevisedData, blobs: 'optional' },
  'plan.confirmed': { ...PLAN, scope: [], payload: planConfirmedData, blobs: 'none' },
  'plan.discarded': { ...PLAN, scope: [], payload: planDiscardedData, blobs: 'none' },
});
