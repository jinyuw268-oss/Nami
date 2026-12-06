// Mandates and orders for intervention (08 Section 6.2 Tables; 04b Section 14: Presented to orchestrator Positioner (Performer)builtin.orchestrator).
// OrchestratorError Map by 08 Section 7.4: Belt domain The number of people who have been killed is about 409.details- Yeah.current)not_found → 404, precondition_failed → 409, invalid → 422.
// task.create Check job folders first with root matching (06 Section 3.1, only executed)checkWorkspacePath One copy, not eligible for return 422.task.invalid.
import type { CommandOutcome, HostOutcome, Orchestrator, OrchestratorError } from '@product/contracts';
import type { WorkspaceCheck, WorkspaceRefusal } from '@product/exec';
import {
  agentInstructParams, agentRole, agentUpdatedData, array, id, integer, interventionStopParams, layer, messageSendParams, modelRef, object, oneOf, optional, planChange, string,
  taskCreateParams, union, type DomainErrorKind, type JsonValue,
} from '@product/protocol';
import { done, rejected, withParams, type CommandRoutes } from './outcome.js';

export type HostOrchestrator = Pick<
  Orchestrator,
  'createRootTask' | 'updateAgent' | 'addInstruction' | 'answer' | 'stop' | 'pause' | 'resume' | 'retry' | 'reassign' | 'cancelTask'
  | 'confirmPlan' | 'revisePlan' | 'discardPlan'
>;

const WORKSPACE_REFUSED: Readonly<Record<WorkspaceRefusal, string>> = {
  not_absolute: '工作文件夹要写完整的路径',
  not_a_directory: '工作文件夹不在，或者不是文件夹',
  filesystem_root: '不能把整个磁盘的根目录当工作文件夹',
  home_directory: '不能把你的主目录本身当工作文件夹',
  data_directory: '工作文件夹不能在本产品的数据目录里',
  app_bundle: '工作文件夹不能在本产品的安装位置里',
  sensitive_location: '工作文件夹不能在敏感位置里（比如凭据目录、你设置的沙箱里不能读的位置）',
  contains_protected: '工作文件夹不能包含本产品的数据目录、安装位置或敏感位置',
};

const KIND: Readonly<Record<Exclude<OrchestratorError['code'], 'forbidden'>, DomainErrorKind>> = { not_found: 'not_found', precondition_failed: 'guard', invalid: 'invalid' };

function isOrchestratorError(error: unknown): error is OrchestratorError & Error {
  return error instanceof Error && error.name === 'OrchestratorError' && typeof (error as { code?: unknown }).code === 'string';
}

/** forbidden Reverting the error number of 403 (decision 21:45); insufficient evidence insufficient_scope Not here.present Only commands to bring back results (in the case of the case)plan.revise I'm not sure I'm gonna be able to do this.*/
async function applying(domain: string, run: () => Promise<unknown>, present?: (value: unknown) => JsonValue): Promise<HostOutcome<CommandOutcome>> {
  try {
    const value = await run();
    return present === undefined ? done('applied') : done('applied', present(value));
  } catch (error) {
    if (!isOrchestratorError(error)) throw error;
    if (error.code === 'forbidden') return rejected('forbidden', 'guard', error.message);
    const details: Record<string, JsonValue> = {
      ...(error.current === undefined ? {} : { current: error.current }), ...(error.problems === undefined ? {} : { problems: error.problems }),
    };
    if (error.domain !== undefined) return rejected(error.domain, 'guard', error.message, details);
    return rejected(`${domain}.${error.code}`, KIND[error.code], error.message, details);
  }
}

function revisedRevision(value: unknown): JsonValue {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) throw new Error('plan.revise 没有交回版本号');
  return { revision: value };
}

const rootTaskParams = object({ rootTaskId: id('tsk') });
const taskParams = object({ taskId: id('tsk') });
const retryParams = object({ taskId: id('tsk'), modelRef: optional(modelRef) });
const reassignParams = object({
  taskId: id('tsk'),
  fromAgentId: id('agt'),
  to: union(id('agt'), object({ name: string({ minLength: 1 }), role: agentRole, modelRef, layers: array(layer) })),
  carryOver: oneOf(['evidence', 'none']),
});
const planIdParams = object({ planId: id('pln') });
const confirmParams = object({ planId: id('pln'), revision: integer({ min: 1 }) });
const reviseParams = object({ planId: id('pln'), baseRevision: integer({ min: 1 }), changes: array(planChange) });

export function orchestratorCommands(orch: () => HostOrchestrator, checkWorkspace: (path: string) => WorkspaceCheck): CommandRoutes {
  return {
    'task.create': (params, actor) => withParams('task', taskCreateParams, params, (p) => {
      const checked = checkWorkspace(p.workspace);
      if (!checked.ok) return Promise.resolve(rejected('task.invalid', 'invalid', WORKSPACE_REFUSED[checked.reason], { reason: checked.reason }));
      return applying('task', () => orch().createRootTask(p, actor));
    }),
    // Request =AgentUpdatedData (04 Section 2.1; 08 § 6.4 /04b §14).
    'agent.update': (params, actor) => withParams('agent', agentUpdatedData, params, (p) => applying('agent', () => orch().updateAgent(p, actor))),
    'agent.instruct': (params, actor) => withParams('agent', agentInstructParams, params, (p) => applying('agent', () => orch().addInstruction(p, actor))),
    'message.send': (params, actor) => withParams('message', messageSendParams, params, (p) => applying('message', () => orch().answer(p, actor))),
    'intervention.stop': (params, actor) => withParams('intervention', interventionStopParams, params, (p) => applying('intervention', () => orch().stop(p.target, actor))),
    'task.pause': (params, actor) => withParams('task', rootTaskParams, params, (p) => applying('task', () => orch().pause(p.rootTaskId, actor))),
    'task.resume': (params, actor) => withParams('task', rootTaskParams, params, (p) => applying('task', () => orch().resume(p.rootTaskId, actor))),
    'task.cancel': (params, actor) => withParams('task', taskParams, params, (p) => applying('task', () => orch().cancelTask(p.taskId, actor))),
    'task.retry': (params, actor) => withParams('task', retryParams, params, (p) => applying('task', () => orch().retry(p, actor))),
    'task.reassign': (params, actor) => withParams('task', reassignParams, params, (p) => applying('task', () => orch().reassign(p, actor))),
    // Section 6.4: Confirmation, amendment, null and void plan.preview Not yet on the router.
    'plan.confirm': (params, actor) => withParams('plan', confirmParams, params, (p) => applying('plan', () => orch().confirmPlan(p.planId, p.revision, actor))),
    'plan.revise': (params, actor) => withParams('plan', reviseParams, params, (p) => applying(
      'plan', () => orch().revisePlan(p.planId, p.baseRevision, p.changes, actor), revisedRevision,
    )),
    'plan.discard': (params, actor) => withParams('plan', planIdParams, params, (p) => applying('plan', () => orch().discardPlan(p.planId, actor))),
  };
}
