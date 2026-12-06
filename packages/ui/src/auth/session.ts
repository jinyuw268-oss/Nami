// Login to attend (07, section 3.1, article 1; 08, section 9.4). Address clips of desktop windows `login=`Time, use client.login Change desktop sessions,
// Then you erase it from the address.whoami- I can't.
// Cellular matching pages (13.4) with phase 7.
import { ApiError } from '@product/client';
import type { ApiClient } from '@product/client';
import { describeError } from '../text/errors.js';
import { parseFragment, withoutLogin } from '../store/fragment.js';
import type { FragmentPort } from '../store/store.js';

export type AuthPhase =
  | { kind: 'logging_in' }
  | { kind: 'needs_login'; failure?: string }
  | { kind: 'ready' };

export interface AuthState {
  get(): AuthPhase;
  set(phase: AuthPhase): void;
  subscribe(fn: () => void): () => void;
}

export function createAuthState(): AuthState {
  let phase: AuthPhase = { kind: 'logging_in' };
  const listeners = new Set<() => void>();
  return {
    get: () => phase,
    set(next) {
      phase = next;
      for (const fn of [...listeners]) fn();
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
  };
}

export interface SessionDeps {
  readonly client: ApiClient;
  readonly fragment: FragmentPort;
  readonly auth: AuthState;
}

/** Find out if it's on the login. Write the results in.auth...expected failure (...)ApiError All turned into state; the rest was defective, as usual.*/
export async function beginSession(deps: SessionDeps): Promise<void> {
  const { client, fragment, auth } = deps;
  const hash = fragment.read();
  const { login } = parseFragment(hash);
  if (login !== undefined) {
    // Smash it and change it: once in a while, it's only copied in the address, left in the history.
    fragment.write(withoutLogin(hash));
    try {
      await client.login(login);
    } catch (error) {
      // Expected failure: invalid login code, expired, used or not connected to the service (in the first place)ApiError).
      if (!(error instanceof ApiError)) throw error;
      auth.set({ kind: 'needs_login', failure: describeError(error).text });
      return;
    }
    auth.set({ kind: 'ready' });
    return;
  }
  try {
    await client.whoami();
  } catch (error) {
    // Expected failure: no log-in (401); no other ApiError Release first, let the status container show "disconnected" and press the backlink.
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) {
      auth.set({ kind: 'needs_login' });
      return;
    }
  }
  auth.set({ kind: 'ready' });
}
