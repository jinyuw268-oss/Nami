// I confirm (Section 9.2)owner_confirm ↔ owner_confirm_result;02 Section 8.2:
// Blast System Dialogue box, text as it is; result press id The one that sent the request back to run.
// Log Only id, level and result, without title and body (the body is a preview of kernel generation, possibly with path).
import type { ConfirmDecision, ConfirmLevel, OwnerConfirmRequest } from '@product/protocol';
import type { Clock, ShellLog, TimerId, Timers } from './deps.js';
import type { ConfirmSpec, Dialogs } from './dialogs.js';
import type { ServiceHandle } from './supervisor.js';

// busy: A confirmation box is open, this is not in front of anyone; kernel 409 owner_confirm_busy No, I don't.service.owner_confirm_declined.
export type FinalDecision = ConfirmDecision;

export interface OwnerConfirmDeps {
  clock: Clock;
  timers: Timers;
  dialogs: Dialogs;
  log: ShellLog;
}

interface Active {
  id: string;
  controller: AbortController;
  timer: TimerId;
  service: ServiceHandle;
  needsAcknowledge: boolean;
}

export function confirmSpecFor(request: OwnerConfirmRequest): ConfirmSpec {
  const spec: ConfirmSpec = {
    title: request.title,
    paragraphs: request.body,
    confirmLabel: '确认',
    cancelLabel: '取消',
    defaultButton: request.level === 'highest' ? 'cancel' : 'confirm',
  };
  return needsAcknowledge(request.level) ? { ...spec, acknowledgeLabel: '我明白' } : spec;
}

function needsAcknowledge(level: ConfirmLevel): boolean {
  return level !== 'normal';
}

export class OwnerConfirmCoordinator {
  readonly #deps: OwnerConfirmDeps;
  #active: Active | undefined;

  constructor(deps: OwnerConfirmDeps) {
    this.#deps = deps;
  }

  get busy(): boolean {
    return this.#active !== undefined;
  }

  handle(request: OwnerConfirmRequest, service: ServiceHandle): void {
    const { clock, timers, dialogs, log } = this.#deps;
    if (this.#active !== undefined) {
      log.warn(`本人确认 ${request.id}：已有一个在等，回 busy`);
      this.#reply(service, request.id, 'busy');
      return;
    }
    const remaining = request.expiresAt - clock.now();
    if (remaining <= 0) {
      log.warn(`本人确认 ${request.id}：到达时已过期`);
      this.#reply(service, request.id, 'expired');
      return;
    }
    const controller = new AbortController();
    const active: Active = {
      id: request.id,
      controller,
      service,
      needsAcknowledge: needsAcknowledge(request.level),
      timer: timers.set(() => this.#settle(active, 'expired'), remaining),
    };
    this.#active = active;
    log.info(`本人确认 ${request.id}：弹出对话框（级别 ${request.level}）`);
    // Wait for this.Promise: The results and the errors are handled in two reverses, and there are no errors left unaccepted.
    void dialogs.confirm(confirmSpecFor(request), controller.signal).then(
      (answer) => {
        const confirmed = answer?.button === 'confirm' && (!active.needsAcknowledge || answer.acknowledged);
        this.#settle(active, confirmed ? 'confirmed' : 'declined');
      },
      () => {
        log.error(`本人确认 ${request.id}：对话框出错，按拒绝处理`);
        this.#settle(active, 'declined');
      },
    );
  }

  /** This machine service is gone (exit, restart): Turn off the dialogue box and don't reply.*/
  abortAll(): void {
    const active = this.#active;
    if (active === undefined) return;
    this.#settle(active, undefined);
  }

  #settle(active: Active, decision: FinalDecision | undefined): void {
    if (this.#active !== active) return;
    this.#active = undefined;
    this.#deps.timers.clear(active.timer);
    active.controller.abort();
    if (decision === undefined) {
      this.#deps.log.info(`本人确认 ${active.id}：本机服务已经没了，对话框已关`);
      return;
    }
    this.#deps.log.info(`本人确认 ${active.id}：${decision}`);
    this.#reply(active.service, active.id, decision);
  }

  #reply(service: ServiceHandle, id: string, decision: FinalDecision): void {
    if (!service.send({ type: 'owner_confirm_result', id, decision })) {
      this.#deps.log.warn(`本人确认 ${id}：结果没能写给本机服务`);
    }
  }
}
