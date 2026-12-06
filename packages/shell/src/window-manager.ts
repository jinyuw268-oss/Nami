// Window management: Open windows, login with login codes, re-entry of each window with a new code after restarting the machine service, confirmation of external links, title.
// Do not remember window address and ready Line (%1)SR-43 None of the addresses are in the log.
// Login code: The window is valid for a short period (60 seconds, 08 Section 3.1 table); first window is used ready After 120 seconds, the password is valid for start-up,
// The rest of the windows, after the password expires, are conduited mint_login_code It's a cast.
import type { Clock, ShellLog } from './deps.js';
import type { Dialogs } from './dialogs.js';
import type { ReadyInfo } from './service-run.js';
import type { ServiceHandle } from './supervisor.js';
import { HARDENED_WEB_PREFERENCES, SESSION_PARTITION, externalLink, isServiceNavigation, loginAddress } from './window-policy.js';

export interface WindowSpec {
  title: string;
  partition: string;
  webPreferences: typeof HARDENED_WEB_PREFERENCES;
  /** will-navigate Use: Return false Just stop.*/
  allowNavigation(url: string): boolean;
  /** Navigator stopped and window.open It's all here; the windows themselves are not new.*/
  onBlocked(url: string): void;
}

export interface ShellWindow {
  load(url: string): void;
  setTitle(title: string): void;
  focus(): void;
}

export interface WindowHost {
  create(spec: WindowSpec, onClosed: () => void): ShellWindow;
}

export interface ExternalOpener {
  open(href: string): void;
}

export interface WindowManagerDeps {
  host: WindowHost;
  clock: Clock;
  dialogs: Dialogs;
  opener: ExternalOpener;
  log: ShellLog;
  productName: string;
}

class Entry {
  closed = false;
  /** host.create It was empty before returning; it was worth it after.*/
  window: ShellWindow | undefined;
  readonly id: number;
  constructor(id: number) {
    this.id = id;
  }
}
interface Attached { service: ServiceHandle; info: ReadyInfo; bootSecretUsed: boolean }

export class WindowManager {
  readonly #deps: WindowManagerDeps;
  readonly #entries: Entry[] = [];
  #title: string;
  #attached: Attached | undefined;
  #opened = false;
  #nextId = 1;
  #externalPending = false;

  constructor(deps: WindowManagerDeps) {
    this.#deps = deps;
    this.#title = deps.productName;
  }

  get count(): number { return this.#entries.length; }
  get title(): string { return this.#title; }

  /** This machine service (re)ready: first window opens; then re-entry for each existing window with new login codes, not for you.*/
  attach(service: ServiceHandle, info: ReadyInfo): void {
    const attached: Attached = { service, info, bootSecretUsed: false };
    this.#attached = attached;
    if (!this.#opened) {
      this.#opened = true;
      this.#openOne(attached);
      return;
    }
    for (const entry of [...this.#entries]) this.#login(entry, attached);
  }

  /** The service is gone: the old service cast is no longer used, log in. The existing window is kept, and the page itself will be broken.*/
  detach(): void {
    this.#attached = undefined;
  }

  /** Point-Book icon type: a window is a front, no new one is open, no service is running, nothing is done.*/
  activate(): void {
    const attached = this.#attached;
    if (attached === undefined) return;
    const last = this.#entries.at(-1);
    if (last === undefined) this.#openOne(attached);
    else last.window?.focus();
  }

  /** "New window" in the menu: Always open another one. Service doesn't run, nothing.*/
  newWindow(): void {
    if (this.#attached !== undefined) this.#openOne(this.#attached);
  }

  /** Window title controlled by shell: cannot be changed (assembled in page-title-updated- I'm sorry.*/
  setTitle(title: string): void {
    this.#title = title;
    for (const entry of this.#entries) entry.window?.setTitle(title);
  }

  #openOne(attached: Attached): void {
    const id = this.#nextId;
    this.#nextId += 1;
    const entry = new Entry(id);
    entry.window = this.#deps.host.create(this.#specFor(entry), () => this.#onClosed(entry));
    this.#entries.push(entry);
    this.#deps.log.info(`窗口 ${id}：已创建`);
    this.#login(entry, attached);
  }

  #specFor(entry: Entry): WindowSpec {
    return {
      title: this.#title,
      partition: SESSION_PARTITION,
      webPreferences: HARDENED_WEB_PREFERENCES,
      allowNavigation: (url) => {
        const attached = this.#attached;
        return attached !== undefined && isServiceNavigation(url, attached.info.port);
      },
      onBlocked: (url) => this.#askExternal(entry.id, url),
    };
  }

  #onClosed(entry: Entry): void {
    entry.closed = true;
    const index = this.#entries.indexOf(entry);
    if (index >= 0) this.#entries.splice(index, 1);
    this.#deps.log.info(`窗口 ${entry.id}：已关闭`);
  }

  #login(entry: Entry, attached: Attached): void {
    const { info, service } = attached;
    if (!attached.bootSecretUsed && this.#deps.clock.now() < info.bootSecretValidUntil) {
      attached.bootSecretUsed = true;
      entry.window?.load(loginAddress(info.port, info.bootSecret));
      return;
    }
    // Wait for this.Promise: The results and the errors are handled in two reverses, and there are no errors left unaccepted.
    void service.mintLoginCode('window').then(
      (grant) => {
        if (entry.closed || this.#attached !== attached) return;
        entry.window?.load(loginAddress(info.port, grant.code));
      },
      () => this.#deps.log.error(`窗口 ${entry.id}：没能铸到登录码，窗口停在原来的页面`),
    );
  }

  #askExternal(windowId: number, url: string): void {
    const link = externalLink(url);
    if (!link.ok) {
      this.#deps.log.warn(`窗口 ${windowId}：拦下一个不是网页链接的导航`);
      return;
    }
    if (this.#externalPending) return;
    this.#externalPending = true;
    // Wait for this.Promise: The results and the errors are handled in two reverses, and there are no errors left unaccepted.
    void this.#deps.dialogs
      .confirm(
        { title: '打开外部链接', paragraphs: ['要用系统浏览器打开下面的地址吗？', link.display], confirmLabel: '打开', cancelLabel: '取消', defaultButton: 'cancel' },
        new AbortController().signal,
      )
      .then(
        (answer) => {
          if (answer?.button === 'confirm') this.#deps.opener.open(link.href);
        },
        () => this.#deps.log.error('外部链接确认框出错，没有打开'),
      )
      .finally(() => {
        this.#externalPending = false;
      });
  }
}
