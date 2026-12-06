// 选文件夹（08 第 9.2 节 pick_folder ↔ folder_picked）：弹系统的选择框，选完把路径回给发请求的那一次运行。
// 一次只开一个；已经有一个在等，新的立刻回 null。`purpose` 是内核给的内部用途名，不显示、不记日志。
import type { ShellLog } from './deps.js';
import type { Dialogs } from './dialogs.js';
import type { PickFolderRequest } from './service-run.js';
import type { ServiceHandle } from './supervisor.js';

export interface FolderPickDeps {
  dialogs: Dialogs;
  log: ShellLog;
}

interface Active {
  id: number;
  controller: AbortController;
}

export class FolderPickCoordinator {
  readonly #deps: FolderPickDeps;
  #active: Active | undefined;

  constructor(deps: FolderPickDeps) {
    this.#deps = deps;
  }

  handle(request: PickFolderRequest, service: ServiceHandle): void {
    const { dialogs, log } = this.#deps;
    if (this.#active !== undefined) {
      log.warn(`选文件夹 ${request.id}：已有一个在等，直接回取消`);
      this.#reply(service, request.id, null);
      return;
    }
    const active: Active = { id: request.id, controller: new AbortController() };
    this.#active = active;
    log.info(`选文件夹 ${request.id}：弹出选择框`);
    // 不等这个 Promise：结果和出错都在下面两个回调里处理，不会有没人接的错误。
    void dialogs.pickFolder({ title: '选择文件夹', multiple: request.multiple }, active.controller.signal).then(
      (paths) => {
        const chosen = paths === null || paths.length === 0 ? null : request.multiple ? [...paths] : [paths[0] ?? ''];
        this.#finish(active, service, chosen);
      },
      () => {
        log.error(`选文件夹 ${request.id}：选择框出错，按取消处理`);
        this.#finish(active, service, null);
      },
    );
  }

  /** 本机服务没了：关掉选择框，不再回复。 */
  abortAll(): void {
    const active = this.#active;
    if (active === undefined) return;
    this.#active = undefined;
    active.controller.abort();
    this.#deps.log.info(`选文件夹 ${active.id}：本机服务已经没了，选择框已关`);
  }

  #finish(active: Active, service: ServiceHandle, paths: string[] | null): void {
    if (this.#active !== active) return;
    this.#active = undefined;
    this.#deps.log.info(`选文件夹 ${active.id}：${paths === null ? '取消' : `选了 ${paths.length} 个`}`);
    this.#reply(service, active.id, paths);
  }

  #reply(service: ServiceHandle, id: number, paths: string[] | null): void {
    if (!service.send({ type: 'folder_picked', id, paths })) {
      this.#deps.log.warn(`选文件夹 ${id}：结果没能写给本机服务`);
    }
  }
}
