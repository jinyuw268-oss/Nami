// Select Folder (08 Section 9.2)pick_folder ↔ folder_picked: The selection box for the bullet system, select the one that will return the path to the request.
// One at a time; one is waiting, the new one is coming back.null.`purpose`It's a kernel-giver-named internal use. No display, no log.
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
    // Wait for this.Promise: The results and the errors are handled in two reverses, and there are no errors left unaccepted.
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

  /** Our service is gone: turn off the selection box and don't reply.*/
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
