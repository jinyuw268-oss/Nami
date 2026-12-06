// 本人确认（08 第 9.2 节 owner_confirm ↔ owner_confirm_result；02 第 8.2 节）：
// 弹系统对话框，文字原样显示；结果按 id 回给发请求的那一次运行。
// 日志只记 id、级别和结果，不记标题和正文（正文是内核生成的预览，可能带路径）。
import type { ConfirmDecision, ConfirmLevel, OwnerConfirmRequest } from '@product/protocol';
import type { Clock, ShellLog, TimerId, Timers } from './deps.js';
import type { ConfirmSpec, Dialogs } from './dialogs.js';
import type { ServiceHandle } from './supervisor.js';

// busy：已有一个确认框开着，这个没送到人面前；内核回 409 owner_confirm_busy、不写 service.owner_confirm_declined。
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
    // 不等这个 Promise：结果和出错都在下面两个回调里处理，不会有没人接的错误。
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

  /** 本机服务没了（退出、重启）：关掉对话框，不再回复。 */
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
