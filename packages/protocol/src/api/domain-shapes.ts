// 别章命令与查询的线上格式（08 第 6.1 节：随归属章的类型补进登记表）。字段照 04b 的 Orchestrator、05 的 ApprovalAnswer
// 01 的 Journal.read 与 Journal.get；路径模板里的名字（approvalId、agentId）也在参数里。CreateRootTaskInput 的类型在 contracts，
// protocol 不能依赖它，这里照抄一份校验器，两边一致由 gateway 的测试在编译期核对。
import { blobRef, eventEnvelope, type EpochMs, type EventEnvelope, type Seq } from '../envelope.js';
import { budgetInput, priceEntry } from '../events/model.js';
import { providerConfig } from '../events/model/provider.js';
import { secretSlot } from '../events/model/secret.js';
import { roleSlot, workflowStep } from '../events/agent.js';
import { approvalAnswer } from '../events/policy.js';
import { agentRole, layer, modelRef, providerId, sha256Hex, stopTarget, type ModelRef } from '../events/shared.js';
import { eventType, id, type TaskId } from '../ids.js';
import { array, boolean, integer, literal, named, object, oneOf, optional, string, union, type Schema } from '../schema.js';

const IGNORE_UNKNOWN = { unknownKeys: 'ignore' } as const;
const nonEmpty = string({ minLength: 1 });
const seq = integer({ min: 0 });
const eventSeq = integer({ min: 1 });

/** 预算的写法（04b 的 CreateRootTaskInput.budget 与 budget.set 相同）：一个数（事件和接口共用的 budgetInput），或 'unlimited' 不设上限。 */
const budgetChoice = union(budgetInput, literal('unlimited'));
/** 08 第 6.8 节上传交回的引用。个数和合计由本机接口在三条命令上查，不写进这个形状。 */
const userAttachmentInput = object({ blob: blobRef, name: nonEmpty });
const userAttachmentList = optional(array(userAttachmentInput));

/** 04b 的 CreateRootTaskInput 加客户端生成的 taskId（08 第 6.4 节）；budget 不带等于用设置里的默认预算。 */
export const taskCreateParams = named('TaskCreateParams', object({
  taskId: id('tsk'),
  request: nonEmpty,
  workspace: nonEmpty,
  mode: union(
    object({ kind: literal('adhoc') }),
    object({ kind: literal('template'), templateId: id('tmp') }),
    object({ kind: literal('solo'), agentId: id('agt') }),
  ),
  maxParallel: optional(integer({ min: 1 })),
  budget: optional(budgetChoice),
  userAttachments: userAttachmentList,
}));

/** 请求体包成 { budget }（08 第 6.4 节，05:15 裁决）；路径里的 rootTaskId 也在参数里。'unlimited' 对 03 的 setBudget(rootTaskId, null)。 */
export const budgetSetParams = named('BudgetSetParams', object({ rootTaskId: id('tsk'), budget: budgetChoice }));

/** 03 第 11.3 节的手填价格：整批换掉；条目只用 protocol 的 priceEntry 校验，别处不另写一份。 */
export const pricesSetManualParams = named('PricesSetManualParams', object({ entries: array(priceEntry) }));

/** 08 第 6.3 节 secrets.status：03 的 SecretStore.status() 和 health() 原样给，只有元数据，永远不回值。 */
export const secretsStatus = named('SecretsStatus', object({
  slots: array(object({ slot: secretSlot, setAt: integer({ min: 0 }), fingerprint: string() }, { unknownKeys: 'ignore' })),
  health: object({
    usable: boolean(), masterKeySource: oneOf(['local_file', 'key_file', 'env', 'os_keychain']), protectedByOs: boolean(), problem: optional(string()),
  }, { unknownKeys: 'ignore' }),
}, { unknownKeys: 'ignore' }));

/** 08 第 6.4 节 secret.set：PUT /secrets/{slot}，值不超过 16 KB；只写不读，响应和事件都不含值。 */
export const secretSetParams = named('SecretSetParams', object({ slot: secretSlot, value: string({ minLength: 1, maxLength: 16 * 1024 }) }));

/** 03 的 ProviderConfig（PUT /providers/{providerId}，providerId 在路径里）；configHash 由服务端算、在回应里。 */
export const providerSaveParams = providerConfig;
export const providerSaved = named('ProviderSaved', object({ configHash: sha256Hex }, { unknownKeys: 'ignore' }));

/** 03 的 testConnection(ref: ModelRef)：POST /providers/{providerId}/test 回 202，结果在 provider.connection_tested。 */
export const providerTestParams = named('ProviderTestParams', object({ providerId, modelId: string({ minLength: 1 }) }));

/** 03 的 CatalogProviderOffer（catalog.providers）：一家预置服务商；template 原样交给 provider.save，密钥另经 secret.set 写进 secretSlot。 */
export const catalogProviderOffer = named('CatalogProviderOffer', object({
  providerId, displayName: string(), kind: oneOf(['cloud', 'local', 'other']), brand: string(),
  auth: oneOf(['api_key', 'none', 'optional_key']), keyHelpUrl: string(), secretSlot: union(secretSlot, literal(null)),
  wireFormats: array(oneOf(['openai_chat', 'openai_responses', 'anthropic_messages'])),
  configured: boolean(), template: providerConfig,
  models: array(object({ modelId: string({ minLength: 1 }), displayName: string(), images: union(boolean(), literal(null)) }, { unknownKeys: 'ignore' })),
}, { unknownKeys: 'ignore' }));

/** 08 第 6.4 节 models.setDefault：PUT /models/default，null 是不设默认（03 的 ModelAdmin.setDefaultModel）。 */
export const modelsSetDefaultParams = named('ModelsSetDefaultParams', object({ modelRef: union(modelRef, literal(null)) }));

/** 04b 的 UsedWorkspace（第 14 节）：电脑上用过的工作文件夹。 */
export interface UsedWorkspace { path: string; lastUsedAt: EpochMs; lastRootTaskId: TaskId; rootTaskCount: number }

export const usedWorkspace: Schema<UsedWorkspace> = named('UsedWorkspace', object({
  path: nonEmpty, lastUsedAt: integer({ min: 0 }), lastRootTaskId: id('tsk'), rootTaskCount: integer({ min: 1 }),
}, IGNORE_UNKNOWN));

/** 04b 的 TeamTemplateEntry（第 9.1 节；contracts 的同名类型，gateway 的测试在编译期核对）：模板，或标出取不到的来源。 */
export const teamTemplateEntry = named('TeamTemplateEntry', union(
  object({
    sourceId: nonEmpty,
    template: object({
      lead: roleSlot, members: array(roleSlot), workflow: optional(array(workflowStep)),
      templateId: id('tmp'), name: string(), description: optional(string()), source: union(literal('preset'), literal('custom')), version: integer({ min: 1 }),
    }, IGNORE_UNKNOWN),
  }, IGNORE_UNKNOWN),
  object({
    sourceId: nonEmpty,
    unavailable: object({ reason: union(literal('timeout'), literal('error'), literal('invalid')), message: optional(string()), templateId: optional(id('tmp')) }, IGNORE_UNKNOWN),
  }, IGNORE_UNKNOWN),
));

/** 03 的 ModelSummary（第 3.1 节）；images 是能不能看图：true、false、null 不知道。problems 照契约，wire_missing、not_configured 是 D 加的（公告 2026-11-12 22:20）。 */
export interface ModelSummary {
  ref: ModelRef; displayName: string; providerName: string; brand: string; kind: 'cloud' | 'local' | 'other';
  ready: boolean; problems: ('no_context_window' | 'no_credentials' | 'disabled' | 'key_store_locked' | 'wire_missing' | 'not_configured')[]; images: boolean | null;
}

export const modelSummary: Schema<ModelSummary> = named('ModelSummary', object({
  ref: modelRef, displayName: string(), providerName: string(), brand: string(), kind: union(literal('cloud'), literal('local'), literal('other')),
  ready: boolean(),
  problems: array(oneOf(['no_context_window', 'no_credentials', 'disabled', 'key_store_locked', 'wire_missing', 'not_configured'])),
  images: union(boolean(), literal(null)),
}, IGNORE_UNKNOWN));

export const approvalResolveParams = named('ApprovalResolveParams', object({ approvalId: id('apr'), answer: approvalAnswer }));

/** 只用于回答 Agent 的提问（04b 的 Orchestrator.answer）。 */
export const messageSendParams = named('MessageSendParams', object({ messageId: id('msg'), inReplyTo: id('msg'), body: nonEmpty, userAttachments: userAttachmentList }));

export const agentInstructParams = named('AgentInstructParams', object({
  agentId: id('agt'),
  text: nonEmpty,
  target: optional(union(object({ assignmentId: id('asg') }), object({ taskId: id('tsk') }))),
  urgent: optional(boolean()),
  userAttachments: userAttachmentList,
}));

export const interventionStopParams = named('InterventionStopParams', object({ target: stopTarget }));

/** 04b 的 Orchestrator.resume(rootTaskId)：POST /tasks/{rootTaskId}/resume，请求体没有字段（阶段 1 用来“继续”重启后被中断的任务）。 */
export const taskResumeParams = named('TaskResumeParams', object({ rootTaskId: id('tsk') }));

/** 04b 的 Orchestrator.pause(rootTaskId)：POST /tasks/{rootTaskId}/pause，请求体没有字段。 */
export const taskPauseParams = named('TaskPauseParams', object({ rootTaskId: id('tsk') }));

/** 04b 的取消子任务、重试、改派（08 第 6.4 节）。改派的 to 可以是已有 Agent，或新 Agent 的岗位。 */
export const taskCancelParams = named('TaskCancelParams', object({ taskId: id('tsk') }));
export const taskRetryParams = named('TaskRetryParams', object({ taskId: id('tsk'), modelRef: optional(modelRef) }));
export const taskReassignParams = named('TaskReassignParams', object({
  taskId: id('tsk'),
  fromAgentId: id('agt'),
  to: union(id('agt'), object({ name: nonEmpty, role: agentRole, modelRef, layers: array(layer) })),
  carryOver: oneOf(['evidence', 'none']),
}));

export const EVENTS_LIST_LIMITS = Object.freeze({ maxLimit: 1000, maxSeqs: 200 });

/** 按范围（Journal.read）或按序号（Journal.get，取依据的事件），两种不混。 */
export const eventsListParams = named('EventsListParams', union(
  object({
    afterSeq: optional(seq), untilSeq: optional(seq), rootTaskId: optional(id('tsk')), agentId: optional(id('agt')), corr: optional(nonEmpty),
    types: optional(array(eventType)), excludeTypes: optional(array(eventType)), limit: optional(integer({ min: 1, max: EVENTS_LIST_LIMITS.maxLimit })),
  }),
  object({ seqs: array(eventSeq, { minLength: 1, maxLength: EVENTS_LIST_LIMITS.maxSeqs }) }),
));

export interface EventsPage { events: EventEnvelope[]; headSeq: Seq; nextAfterSeq?: Seq }

export const eventsPage: Schema<EventsPage> = named('EventsPage', object({
  events: array(eventEnvelope), headSeq: seq, nextAfterSeq: optional(seq),
}, IGNORE_UNKNOWN));
