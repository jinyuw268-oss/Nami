// Line format of chapter commands and queries (08 Section 6.1: Add to the registration form with the type of chapter attributed). Fields 04b It's...Orchestrator- 05.ApprovalAnswer
// 01 Journal.read and Journal.get;names in path templates (approvalId, agentId And in the parameters.CreateRootTaskInput♪ The type in contracts,
// protocol We can't rely on it. Here, we have a checker.gateway The tests are checked during the compilation period.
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

/** Budget formulation (%)04b It's...CreateRootTaskInput.budget and budget.set Same: one number (incidents and interfaces shared)budgetInput) or 'unlimited'No caps.*/
const budgetChoice = union(budgetInput, literal('unlimited'));
/** 08 Section 6.8 uploads the returns quotes... number and sum of numbers checked on three commands by the interface, without this shape.*/
const userAttachmentInput = object({ blob: blobRef, name: nonEmpty });
const userAttachmentList = optional(array(userAttachmentInput));

/** 04b It's...CreateRootTaskInput Add Client Generated taskId (08 Section 6.4); budget Without the default budget in the settings.*/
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

/** Request package {)budget}(08 Section 6.4, 05:15 Award); in the path rootTaskId It's in the parameters.unlimited'Yep. 03'setBudget (rootTaskId, null). */
export const budgetSetParams = named('BudgetSetParams', object({ rootTaskId: id('tsk'), budget: budgetChoice }));

/** 03 Hand-filled price for section 11.3: whole batch replaced; entry used only protocol It's...priceEntry Check, no other one.*/
export const pricesSetManualParams = named('PricesSetManualParams', object({ entries: array(priceEntry) }));

/** Section 6.3 secrets.status:03 SecretStore.status () and health () As it is, only metadata, never returns value.*/
export const secretsStatus = named('SecretsStatus', object({
  slots: array(object({ slot: secretSlot, setAt: integer({ min: 0 }), fingerprint: string() }, { unknownKeys: 'ignore' })),
  health: object({
    usable: boolean(), masterKeySource: oneOf(['local_file', 'key_file', 'env', 'os_keychain']), protectedByOs: boolean(), problem: optional(string()),
  }, { unknownKeys: 'ignore' }),
}, { unknownKeys: 'ignore' }));

/** 08 Section 6.4 secret.set: PUT /secrets/{slot} Values not exceeding 16 KB; write without reading, response and event is not worth.*/
export const secretSetParams = named('SecretSetParams', object({ slot: secretSlot, value: string({ minLength: 1, maxLength: 16 * 1024 }) }));

/** 03 ProviderConfig (PUT /providers/{providerId}, providerId In the path; configHash By the service, in response.*/
export const providerSaveParams = providerConfig;
export const providerSaved = named('ProviderSaved', object({ configHash: sha256Hex }, { unknownKeys: 'ignore' }));

/** 03 testConnection (ref: ModelRef): POST /providers/{providerId}/test Back to 202, and the results are...provider.connection_tested. */
export const providerTestParams = named('ProviderTestParams', object({ providerId, modelId: string({ minLength: 1 }) }));

/** 03 CatalogProviderOffer (catalog.providers: A pre-positioned service provider; template I'll give it to you as it is.provider.save Key is different secret.set Write secretSlot. */
export const catalogProviderOffer = named('CatalogProviderOffer', object({
  providerId, displayName: string(), kind: oneOf(['cloud', 'local', 'other']), brand: string(),
  auth: oneOf(['api_key', 'none', 'optional_key']), keyHelpUrl: string(), secretSlot: union(secretSlot, literal(null)),
  wireFormats: array(oneOf(['openai_chat', 'openai_responses', 'anthropic_messages'])),
  configured: boolean(), template: providerConfig,
  models: array(object({ modelId: string({ minLength: 1 }), displayName: string(), images: union(boolean(), literal(null)) }, { unknownKeys: 'ignore' })),
}, { unknownKeys: 'ignore' }));

/** 08 Section 6.4 models.setDefault: PUT /models/default, null No default (03)ModelAdmin.setDefaultModel). */
export const modelsSetDefaultParams = named('ModelsSetDefaultParams', object({ modelRef: union(modelRef, literal(null)) }));

/** 04b It's...UsedWorkspace (Section 14): Work folders used on computers.*/
export interface UsedWorkspace { path: string; lastUsedAt: EpochMs; lastRootTaskId: TaskId; rootTaskCount: number }

export const usedWorkspace: Schema<UsedWorkspace> = named('UsedWorkspace', object({
  path: nonEmpty, lastUsedAt: integer({ min: 0 }), lastRootTaskId: id('tsk'), rootTaskCount: integer({ min: 1 }),
}, IGNORE_UNKNOWN));

/** 04b It's...TeamTemplateEntry (Section 9.1; contracts The same name type, gateway Tests are checked during compilation):Templates,or mark out the unreachable source. */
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

/** 03 ModelSummary (Section 3.1); images Is it possible to see the image: true, false, null I don't know.problems The government has been working on the issue.wire_missing, not_configured Yes.D Add (Communication 2026-11-12 22:20)*/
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

/** Only for answer Agent Question(s)04b It's...Orchestrator.answer). */
export const messageSendParams = named('MessageSendParams', object({ messageId: id('msg'), inReplyTo: id('msg'), body: nonEmpty, userAttachments: userAttachmentList }));

export const agentInstructParams = named('AgentInstructParams', object({
  agentId: id('agt'),
  text: nonEmpty,
  target: optional(union(object({ assignmentId: id('asg') }), object({ taskId: id('tsk') }))),
  urgent: optional(boolean()),
  userAttachments: userAttachmentList,
}));

export const interventionStopParams = named('InterventionStopParams', object({ target: stopTarget }));

/** 04b It's...Orchestrator.resume (rootTaskId): POST /tasks/{rootTaskId}/resume, the requested body has no fields (phase 1 for "continue" to abort a task)*/
export const taskResumeParams = named('TaskResumeParams', object({ rootTaskId: id('tsk') }));

/** 04b It's...Orchestrator.pause (rootTaskId): POST /tasks/{rootTaskId}/pause, the request body has no fields.*/
export const taskPauseParams = named('TaskPauseParams', object({ rootTaskId: id('tsk') }));

/** 04b Re-admissible, re-tested, reassigned (08 Section 6.4).to It could be already.Agent or new Agent The position.*/
export const taskCancelParams = named('TaskCancelParams', object({ taskId: id('tsk') }));
export const taskRetryParams = named('TaskRetryParams', object({ taskId: id('tsk'), modelRef: optional(modelRef) }));
export const taskReassignParams = named('TaskReassignParams', object({
  taskId: id('tsk'),
  fromAgentId: id('agt'),
  to: union(id('agt'), object({ name: nonEmpty, role: agentRole, modelRef, layers: array(layer) })),
  carryOver: oneOf(['evidence', 'none']),
}));

export const EVENTS_LIST_LIMITS = Object.freeze({ maxLimit: 1000, maxSeqs: 200 });

/** By range (%)Journal.read) or by serial number (Journal.get The two are different.*/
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
