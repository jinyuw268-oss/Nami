// 外壳的组装：监护 + 窗口 + 对话框，把本机服务的状态和管道消息接到它们该去的地方。
// 这个文件只连线，不碰 Electron、不碰进程；真实的窗口、对话框、进程由入口文件装配（deps 里的各个接缝）。
import type { PipeStopReason } from '@product/protocol';
import type { Clock, LaunchSpec, SecureRandom, ServiceLauncher, ShellLog, Timers } from './deps.js';
import type { Dialogs } from './dialogs.js';
import { FolderPickCoordinator } from './folder-picker.js';
import { OwnerConfirmCoordinator } from './owner-confirm.js';
import { Supervisor, type RestartPolicy, type ShellState } from './supervisor.js';
import { windowTitle } from './title.js';
import { WindowManager, type ExternalOpener, type WindowHost } from './window-manager.js';

export interface ShellDeps {
  clock: Clock;
  timers: Timers;
  launcher: ServiceLauncher;
  random: SecureRandom;
  log: ShellLog;
  launchSpec(): LaunchSpec;
  windowHost: WindowHost;
  dialogs: Dialogs;
  opener: ExternalOpener;
  productName: string;
  /** 真正退出应用；本机服务已经停掉之后才调。 */
  quitApp(): void;
  policy?: RestartPolicy;
}

const WRITE_FAILED_TEXT = '本机服务写不进数据目录（磁盘满了，或者没有写权限），已经停了下来，没有自动重启，以免记录丢失。请先腾出空间或检查权限，再重新启动。';
const HALTED_TEXT = '本机服务连续多次没能启动，或者刚启动就退出，已经停止重试。可以再试一次。';

export class Shell {
  readonly #deps: ShellDeps;
  readonly #supervisor: Supervisor;
  readonly #windows: WindowManager;
  readonly #confirms: OwnerConfirmCoordinator;
  readonly #folders: FolderPickCoordinator;
  #quitting: Promise<void> | undefined;
  #prompting = false;

  constructor(deps: ShellDeps) {
    this.#deps = deps;
    const { clock, timers, dialogs, log } = deps;
    this.#windows = new WindowManager({ host: deps.windowHost, clock, dialogs, opener: deps.opener, log, productName: deps.productName });
    this.#confirms = new OwnerConfirmCoordinator({ clock, timers, dialogs, log });
    this.#folders = new FolderPickCoordinator({ dialogs, log });
    this.#supervisor = new Supervisor({
      clock, timers, log, launcher: deps.launcher, random: deps.random, launchSpec: deps.launchSpec,
      ...(deps.policy === undefined ? {} : { policy: deps.policy }),
      events: {
        onState: (state) => this.#onState(state),
        onReady: (info, service) => this.#windows.attach(service, info),
        onOwnerConfirm: (request, service) => this.#confirms.handle(request, service),
        onPickFolder: (request, service) => this.#folders.handle(request, service),
        onComponents: (report) => this.#windows.setTitle(windowTitle(deps.productName, report)),
      },
    });
  }

  get state(): ShellState { return this.#supervisor.state; }

  start(): void {
    this.#supervisor.start();
  }

  /** 点程序坞图标：有窗口提到前面，没有就新开一个；本机服务没在跑什么也不做。 */
  activate(): void {
    this.#windows.activate();
  }

  newWindow(): void {
    this.#windows.newWindow();
  }

  /** 退出：先让本机服务按 stop 收尾（带宽限），进程没了才退出应用。重复调用是同一个结果。 */
  quit(reason: Extract<PipeStopReason, 'user' | 'signal'> = 'user'): Promise<void> {
    this.#quitting ??= this.#quit(reason);
    return this.#quitting;
  }

  async #quit(reason: PipeStopReason): Promise<void> {
    this.#confirms.abortAll();
    this.#folders.abortAll();
    await this.#supervisor.stop(reason);
    this.#deps.quitApp();
  }

  #onState(state: ShellState): void {
    if (state.kind !== 'running') {
      // 本机服务没了、在重启或刚起：旧服务发来的确认、选文件夹都作废，窗口不再用旧服务铸码
      this.#confirms.abortAll();
      this.#folders.abortAll();
      this.#windows.detach();
    }
    if (state.kind === 'write_failed') this.#prompt(WRITE_FAILED_TEXT);
    if (state.kind === 'halted') this.#prompt(HALTED_TEXT);
  }

  #prompt(message: string): void {
    if (this.#prompting || this.#quitting !== undefined) return;
    this.#prompting = true;
    // 不等这个 Promise：结果和出错都在下面两个回调里处理，不会有没人接的错误。
    void this.#deps.dialogs
      .alert({ title: '本机服务已停止', message, buttons: ['重新启动', '退出'], defaultIndex: 0 })
      .then(
        (index) => {
          this.#prompting = false;
          if (index === 0) return this.#supervisor.restart();
          return this.quit();
        },
        () => {
          this.#prompting = false;
          this.#deps.log.error('提示框出错，本机服务保持停止');
        },
      )
      .catch(() => this.#deps.log.error('重新启动或退出时出错'));
  }
}
