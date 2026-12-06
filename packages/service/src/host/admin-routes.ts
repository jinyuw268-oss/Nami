// Three orders to make a personal confirmation of the passage (08 Section 6.4, 7.5; 02 Section 8.1): to be placed in the nuclear management operation, with the request to be hung to a fruitful or expired date.
// Clear all history in phase 9:1 and go back.unsupported No kernel, no confirmation.
// Four of them have no code. Yes.G (b) Exceptions to release; root_tasks_running Same as 08, common code (409).
import type { CommandOutcome, HostOutcome, UserActor } from '@product/contracts';
import type { AdminContext, AdminFailure, AdminResult, OwnerAction } from '@product/kernel';
import { object, pluginId, slotId, type DomainErrorKind } from '@product/protocol';
import { done, rejected, withParams, type CommandRoutes } from './outcome.js';

export interface HostAdmin {
  execute(action: OwnerAction, session: { scope: 'desktop' }, ctx: AdminContext): Promise<AdminResult>;
}

const FAILURE: Readonly<Record<AdminFailure, { kind: DomainErrorKind; message: string }>> = {
  owner_declined: { kind: 'guard', message: '你在确认框里点了取消' },
  owner_confirm_expired: { kind: 'guard', message: '确认框到期没有回答，按取消处理' },
  owner_confirm_busy: { kind: 'guard', message: '已有一个确认在等你回答' },
  owner_confirm_unavailable: { kind: 'guard', message: '没有能问你本人的通道（没有外壳，也没有终端）' },
  root_tasks_running: { kind: 'guard', message: '还有进行中的任务，先停下再清空' },
  insufficient_scope: { kind: 'guard', message: '这件事只能在电脑上做' },
  'assembly.no_drift': { kind: 'guard', message: '装配清单和记录一致，没有要认可的' },
  'assembly.read_only': { kind: 'guard', message: '这次是用 --assembly 指定的清单启动的，清单只读' },
  'assembly.unknown_provider': { kind: 'invalid', message: '要换上的插件不在，或没有声明这个位置' },
  unsupported: { kind: 'invalid', message: '这个管理操作这一阶段还没有' },
};

const replaceParams = object({ slot: slotId, to: pluginId });

async function outcomeOf(result: Promise<AdminResult>): Promise<HostOutcome<CommandOutcome>> {
  const settled = await result;
  if (settled.ok) return done('applied');
  const failure = FAILURE[settled.reason];
  return rejected(settled.reason, failure.kind, failure.message);
}

/**Who did it? Plus this order.commandId (kernel in case of incident)corr). */
function by(actor: UserActor): AdminContext {
  return actor.commandId === undefined ? { actor } : { actor, commandId: actor.commandId };
}

export function adminCommands(admin: () => HostAdmin): CommandRoutes {
  const desktop = { scope: 'desktop' } as const;
  return {
    'assembly.replaceSlot': (params, actor) => withParams('assembly', replaceParams, params,
      (p) => outcomeOf(admin().execute({ kind: 'replace_slot', slot: p.slot, to: p.to }, desktop, by(actor)))),
    'assembly.accept': (_params, actor) => outcomeOf(admin().execute({ kind: 'accept_assembly' }, desktop, by(actor))),
    'journal.clearAll': async () => rejected('unsupported', 'invalid', FAILURE.unsupported.message),
  };
}
