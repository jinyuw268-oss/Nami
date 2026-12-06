// Browser Environment (2026-11-12): Only files in the interface that touch the browser directly, timer, random number, address, storage, rendering root
// Export to Only startApp I'm gonna put something in it.browserDeps; no other documents are to be touched (check:injected, check:uiclock Go ahead.
// Location statement: The award states that packages/ui/src/browserEnv.ts, but check:uiclock (CR-24♪ I'll give you a chance ♪src/clock/Down there.setTimeout and
// requestAnimationFrame There's no exemption for that list, so it's on the list.clock/Lee; the path is different from the ruling, pending confirmation by the architect.
// Page Object (%1)window The whole thing is sent in by the caller, and the test is fake; only performance, setTimeout, crypto.getRandomValues The three are directly global.
// They're...injected.json Three exemptions from the register.
import type { ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { createApiClient, type ApiClient, type ClientClock, type CredentialStore } from '@product/client';
import { makeId, type CommandId, type EpochMs, type MessageId, type TaskId } from '@product/protocol';
import type { AppDeps } from '../main.js';
import type { DisplayStateProbe } from '../probe/probe.js';
import type { KeyValueStorage } from '../store/persist.js';
import type { FragmentPort } from '../store/store.js';
import { formatClockTime } from '../text/format.js';
import type { ClockEnv } from './frameClock.js';

/** startApp The whole of the one you want, except for the extrapolation model.*/
export type BrowserDeps = Omit<AppDeps<unknown>, 'world' | 'probe'> & {
  readonly env: ClockEnv;
  /** Hang the probe to the...globalThis.__displayStateProbe (07 Section 15.3 ); the portal hands it over with the extrapolation model startApp It's...probe. */
  readonly exposeProbe: (probe: DisplayStateProbe) => void;
};

/** The small part of the page object; real window Meet it.*/
export interface BrowserWindow {
  readonly document: {
    readonly visibilityState: string;
    getElementById(id: string): RootContainer | null;
    addEventListener(type: 'visibilitychange', fn: () => void): void;
    removeEventListener(type: 'visibilitychange', fn: () => void): void;
  };
  readonly location: { readonly hash: string; readonly pathname: string; readonly search: string };
  readonly history: { replaceState(data: unknown, unused: string, url: string): void };
  readonly localStorage: KeyValueStorage;
  readonly sessionStorage: KeyValueStorage;
  addEventListener(type: 'hashchange', fn: () => void): void;
  removeEventListener(type: 'hashchange', fn: () => void): void;
  requestAnimationFrame(fn: (time: number) => void): number;
  cancelAnimationFrame(handle: number): void;
  /** Show status export hanged here (only address clips)probe= 1 hour)*/
  __displayStateProbe?: DisplayStateProbe;
}

/** The elements that are rooted in the page; the real thing is, HTMLElement It's just a node.*/
export interface RootContainer { readonly nodeType: number }

export type MakeRoot = (container: RootContainer) => { render(node: ReactElement): void };

// Real.createRoot Yes.Element;#root Must be elements (index.html- Yes.div Here, narrow the node down to it.
const realRoot: MakeRoot = (container) => createRoot(container as Element);

export function browserClockEnv(win: BrowserWindow): ClockEnv {
  return {
    // Single-telephone time on this page: system time plus single-telemetric time at the page starting point; system time changed and no backsliding.
    localNow: () => performance.timeOrigin + performance.now(),
    requestFrame: (fn) => win.requestAnimationFrame(() => { fn(); }),
    cancelFrame: (handle) => { win.cancelAnimationFrame(handle); },
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (handle) => { clearTimeout(handle); },
    isVisible: () => win.document.visibilityState === 'visible',
    onVisibilityChange(fn) {
      win.document.addEventListener('visibilitychange', fn);
      return () => { win.document.removeEventListener('visibilitychange', fn); };
    },
  };
}

/** System random numbers; no other random sources are available on the page. Each number takes 32 bits divided by 2 ^32, falling in [0, 1).*/
export function secureRandom(): { next(): number } {
  return {
    next() {
      const word = new Uint32Array(1);
      crypto.getRandomValues(word);
      return (word[0] ?? 0) / 4_294_967_296;
    },
  };
}

export function fragmentPort(win: BrowserWindow): FragmentPort {
  return {
    read: () => win.location.hash,
    // replaceState: Not stacking entries in history, and not leaving them behind after the login code is erased; it does not trigger hashchange So only outside changes are notified.
    write(hash) { win.history.replaceState(null, '', `${win.location.pathname}${win.location.search}${hash}`); },
    onChange(fn) {
      win.addEventListener('hashchange', fn);
      return () => { win.removeEventListener('hashchange', fn); };
    },
  };
}

// In privacy, for example, read.localStorage The properties themselves are going to be safe: no, no, no.
function storageOrUndefined(get: () => KeyValueStorage): KeyValueStorage | undefined {
  try {
    return get();
  } catch (error) {
    // Expected failure: Browser does not allow this page to be stored; interface preference is left in memory only, login sessions only work in this page.
    if (error instanceof DOMException) return undefined;
    throw error;
  }
}

const TOKEN_KEY = 'product.session';

/** Session proof for desktop window sessionStorage (08 Section 9.4); only memory if storage is not possible.*/
function credentialStore(win: BrowserWindow): CredentialStore {
  let memory: string | null = null;
  const session = (): KeyValueStorage | undefined => storageOrUndefined(() => win.sessionStorage);
  return {
    get: () => session()?.getItem(TOKEN_KEY) ?? memory,
    set(token) {
      memory = token;
      session()?.setItem(TOKEN_KEY, token);
    },
    clear() {
      memory = null;
      session()?.removeItem(TOKEN_KEY);
    },
  };
}

export function browserDeps(win: BrowserWindow = window, makeRoot: MakeRoot = realRoot): BrowserDeps {
  const env = browserClockEnv(win);
  const random = secureRandom();
  const credentials = credentialStore(win);
  // The time part of the command number is used for this page (only for the same prefix, which is roughly orderly, and not equal to the server time).
  const newCommandId = (): CommandId => makeId('cmd', Math.floor(env.localNow()), random);
  const newTaskId = (): TaskId => makeId('tsk', Math.floor(env.localNow()), random);
  const newMessageId = (): MessageId => makeId('msg', Math.floor(env.localNow()), random);
  const local: KeyValueStorage | undefined = storageOrUndefined(() => win.localStorage);
  let root: ReturnType<MakeRoot> | undefined;
  return {
    env,
    exposeProbe(probe) { win.__displayStateProbe = probe; },
    newCommandId,
    newTaskId,
    newMessageId,
    fragment: fragmentPort(win),
    ...(local === undefined ? {} : { storage: local }),
    formatTime: (at: EpochMs) => formatClockTime(at),
    createClient: (clock: ClientClock): ApiClient => createApiClient({ credentials, clock, newCommandId, random }),
    render(element) {
      if (root === undefined) {
        const container = win.document.getElementById('root');
        if (container === null) throw new TypeError('页面里没有 #root 元素（index.html 由 build:ui 生成，不该缺）');
        root = makeRoot(container);
      }
      root.render(element);
    },
  };
}
