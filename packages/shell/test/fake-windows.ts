// 假的窗口宿主（窗口管理的测试用）。不开真窗口、不发鼠标键盘事件。
import type { LoginCodeGrant } from '../src/service-run.js';
import type { ServiceHandle } from '../src/supervisor.js';
import type { ShellWindow, WindowHost, WindowSpec } from '../src/window-manager.js';

export class FakeWindow implements ShellWindow {
  loads: string[] = [];
  titles: string[] = [];
  focused = 0;
  readonly spec: WindowSpec;
  readonly close: () => void;
  constructor(spec: WindowSpec, close: () => void) {
    this.spec = spec;
    this.close = close;
  }
  load(url: string): void { this.loads.push(url); }
  setTitle(title: string): void { this.titles.push(title); }
  focus(): void { this.focused += 1; }
}
export class FakeHost implements WindowHost {
  windows: FakeWindow[] = [];
  create(spec: WindowSpec, onClosed: () => void): ShellWindow {
    const window = new FakeWindow(spec, onClosed);
    this.windows.push(window);
    return window;
  }
}
export class MintService implements ServiceHandle {
  minted = 0;
  failMint = false;
  send(): boolean { return true; }
  mintLoginCode(): Promise<LoginCodeGrant> {
    if (this.failMint) return Promise.reject(new Error('没有'));
    this.minted += 1;
    return Promise.resolve({ code: `lgc_minted${this.minted}`, expiresAt: 0 });
  }
}
