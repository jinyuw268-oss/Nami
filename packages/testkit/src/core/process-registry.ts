// processRegistry (11) Section 4.2: The process initiated by the test is registered here and must be terminated at the end of the test, otherwise the test fails.
// Usage: spawn After processRegistry.add (child, 'name'); end of test (or afterEach- I'm sorry.processRegistry.assertAllExited ().
import type { ChildProcess } from 'node:child_process';

interface Entry { readonly label: string; readonly child: ChildProcess }

const exited = (child: ChildProcess): boolean => child.exitCode !== null || child.signalCode !== null;

class ProcessRegistry {
  #entries: Entry[] = [];

  add<P extends ChildProcess>(child: P, label: string): P {
    const entry: Entry = { label, child };
    const forget = (): void => {
      this.#entries = this.#entries.filter((other) => other !== entry);
    };
    this.#entries.push(entry);
    child.once('exit', forget);
    // The ones who didn't start up don't count as running.
    child.once('error', () => {
      if (child.pid === undefined) forget();
    });
    return child;
  }

  running(): { label: string; pid: number | undefined }[] {
    return this.#entries.filter((entry) => !exited(entry.child)).map((entry) => ({ label: entry.label, pid: entry.child.pid }));
  }

  /** And the ones that didn't quit: first.SIGKILL Take it off and throw the wrong name and process number.*/
  assertAllExited(): void {
    const left = this.#entries.filter((entry) => !exited(entry.child));
    if (left.length === 0) return;
    for (const entry of left) entry.child.kill('SIGKILL');
    const names = left.map((entry) => `${entry.label}（进程号 ${String(entry.child.pid)}）`).join('、');
    throw new Error(`测试结束时还有进程没退出，已强制结束：${names}`);
  }
}

export const processRegistry = new ProcessRegistry();
