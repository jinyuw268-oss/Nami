// Fake system dialogue box and fake service handle (personal confirmation, folder selection, prompt box testing). No real dialogue box.
import type { ShellToService } from '@product/protocol';
import type { AlertSpec, ConfirmAnswer, ConfirmSpec, Dialogs, PickFolderSpec } from '../src/dialogs.js';
import type { LoginCodeGrant } from '../src/service-run.js';
import type { ServiceHandle } from '../src/supervisor.js';

/** (a) False service handle: write down the information written to the service; accepting=false The simulation "service is gone, it can't be written."*/
export class FakeService implements ServiceHandle {
  readonly sent: ShellToService[] = [];
  accepting = true;
  send(message: ShellToService): boolean {
    if (!this.accepting) return false;
    this.sent.push(message);
    return true;
  }
  mintLoginCode(): Promise<LoginCodeGrant> {
    return Promise.reject(new Error('测试里没用到'));
  }
}

interface PendingConfirm { spec: ConfirmSpec; signal: AbortSignal; answer(value: ConfirmAnswer | undefined): void; fail(): void }
interface PendingPick { spec: PickFolderSpec; signal: AbortSignal; answer(value: readonly string[] | null): void; fail(): void }

/** Fake system dialogue box: pops up only when registered, and the test determines what you ordered.signal Turn off the real deal and return the empty result when you trigger.*/
export class FakeDialogs implements Dialogs {
  readonly confirms: PendingConfirm[] = [];
  readonly picks: PendingPick[] = [];
  readonly alerts: { spec: AlertSpec; press(index: number): void; fail(): void }[] = [];

  alert(spec: AlertSpec): Promise<number> {
    return new Promise((resolve, reject) => {
      this.alerts.push({ spec, press: resolve, fail: () => reject(new Error('提示框坏了')) });
    });
  }

  confirm(spec: ConfirmSpec, signal: AbortSignal): Promise<ConfirmAnswer | undefined> {
    return new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => resolve(undefined));
      this.confirms.push({ spec, signal, answer: resolve, fail: () => reject(new Error('对话框坏了')) });
    });
  }

  pickFolder(spec: PickFolderSpec, signal: AbortSignal): Promise<readonly string[] | null> {
    return new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => resolve(null));
      this.picks.push({ spec, signal, answer: resolve, fail: () => reject(new Error('选择框坏了')) });
    });
  }
}

/** Let the already lined up.Promise Backtracking is over.*/
export async function flush(): Promise<void> {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
}
