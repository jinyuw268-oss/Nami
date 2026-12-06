// The originals of the tests shared the false drive: find --app By Application Back Window (Drive)find the shape of the output)dialog-press, press Go back to the script.
import type { DriverCall } from '../../shell-check/native.js';

export interface FakeWindow {
  readonly title?: string;
  readonly sheets?: number;
  readonly texts?: readonly string[];
  readonly buttons?: readonly string[];
  /** Number of password input boxes.*/
  readonly secure?: number;
}

/** Driven find. The output is made of one item per node (process number, window title, node).*/
export function findReply(pid: number, windows: readonly FakeWindow[]): Record<string, unknown> {
  const matches = windows.flatMap((window) => {
    const at = (node: Record<string, unknown>): Record<string, unknown> => ({ pid, window: window.title ?? null, node });
    return [
      at(window.title === undefined || window.title === '' ? { role: 'AXWindow' } : { role: 'AXWindow', title: window.title }),
      ...Array.from({ length: window.sheets ?? 0 }, () => at({ role: 'AXSheet' })),
      ...(window.texts ?? []).map((value) => at({ role: 'AXStaticText', value })),
      ...(window.buttons ?? []).map((title) => at({ role: 'AXButton', title })),
      ...Array.from({ length: window.secure ?? 0 }, () => at({ role: 'AXTextField', subrole: 'AXSecureTextField' })),
    ];
  });
  return { ok: true, count: matches.length, matches };
}

export function promptWindow(text: string, buttons: readonly string[] = ['不允许', '好'], secure = 0): FakeWindow {
  return { texts: [text], buttons, secure };
}

/**
 * windowsOf (app, round: No.round Number of times (from 0)find --app <app Which windows it has at the time >; undefined Means this application is not running.app_not_running).
 * Do not order (dialog-press, press, status Photo by @Ambassah presses Back. Write down the parameters for every call.
 */
export function fakeDriver(
  windowsOf: (app: string, round: number) => readonly FakeWindow[] | undefined,
  presses: (args: readonly string[]) => Record<string, unknown> = () => ({ ok: true }),
): { call: DriverCall; calls: string[][] } {
  const calls: string[][] = [];
  const rounds = new Map<string, number>();
  const call: DriverCall = (args) => {
    calls.push([...args]);
    if (args[0] === 'find') {
      const app = args[2] ?? '';
      const round = rounds.get(app) ?? 0;
      rounds.set(app, round + 1);
      const windows = windowsOf(app, round);
      if (windows === undefined) return Promise.resolve({ code: 2, json: { ok: false, code: 'app_not_running' } });
      return Promise.resolve({ code: 0, json: findReply(/^\d+$/.test(app) ? Number(app) : 500, windows) });
    }
    const json = presses(args);
    return Promise.resolve({ code: json['ok'] === false ? 2 : 0, json });
  };
  return { call, calls };
}
