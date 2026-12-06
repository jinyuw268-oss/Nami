// Start: take the video clock, server clock, status container, log in and hand it over.render Draw (07 Section 2.2, 3.1).
// Real environment (clocks, timers, random numbers, location.hash, localStorage, react-dom It's...createRoot The following is the name of the user:
// They read the system time and random numbers.check:injected The exemption is open to users (see annex II).P1-25 Plan 3) so don't touch it here.
import type { ReactElement, ReactNode } from 'react';
import type { ApiClient, ClientClock } from '@product/client';
import type { Projected, WorldState } from '@product/projection';
import type { CommandId, EpochMs, MessageId, TaskId } from '@product/protocol';
import { Root } from './app/Root.js';
import { createDisplayStateProbe, probeRequested, type DisplayStateProbe, type RunningProbe } from './probe/probe.js';
import { beginSession, createAuthState } from './auth/session.js';
import { createFrameClock, type ClockEnv } from './clock/frameClock.js';
import { createServerClock } from './clock/serverTime.js';
import type { ViewKind } from './store/local.js';
import type { KeyValueStorage } from './store/persist.js';
import { createUiStore, type FragmentPort, type UiStore } from './store/store.js';
import type { WorldModel } from './store/world.js';

export interface AppDeps<S> {
  /** The client uses the local clock given by the video clock (overtime, evasive, command number), so it's built.*/
  readonly createClient: (clock: ClientClock) => ApiClient;
  readonly world: WorldModel<S>;
  readonly env: ClockEnv;
  readonly newCommandId: () => CommandId;
  readonly newTaskId: () => TaskId;
  readonly newMessageId: () => MessageId;
  readonly fragment: FragmentPort;
  readonly storage?: KeyValueStorage;
  readonly formatTime: (at: EpochMs) => string;
  readonly renderView?: (view: ViewKind) => ReactNode;
  /** Show status export (07 Section 15): address clip only probe It's not built until it's made.expose Hang on to the page; do nothing without giving it.*/
  readonly probe?: {
    readonly expose: (probe: DisplayStateProbe) => void;
    readonly worldOf: (world: Readonly<Projected<S>>) => WorldState;
  };
  /** Once the status container is completed, it is handed over to the caller (preview entry opens panel by address parameters; official entrance is not transmitted).*/
  readonly onStore?: (store: UiStore<S>) => void;
  /** Draw root elements on the page.createRoot (...).render). */
  readonly render: (element: ReactElement) => void;
}

export interface RunningApp { stop(): void }

export function startApp<S>(deps: AppDeps<S>): RunningApp {
  const server = createServerClock();
  const clock = createFrameClock(deps.env, server);
  const client = deps.createClient(clock.clientClock());
  const store = createUiStore<S>({
    client, world: deps.world, clock, server, newCommandId: deps.newCommandId, newTaskId: deps.newTaskId, newMessageId: deps.newMessageId, fragment: deps.fragment,
    ...(deps.storage === undefined ? {} : { storage: deps.storage }),
  });
  deps.onStore?.(store);
  let probe: RunningProbe | undefined;
  if (deps.probe !== undefined && probeRequested(deps.fragment.read())) {
    probe = createDisplayStateProbe({ store, clock, env: deps.env, worldOf: deps.probe.worldOf, formatTime: deps.formatTime });
    // (a) The method of showing only reading on the page; stop Leave it to the application.stop () Dismissed subscriptions.
    const { version, current, next, settled, motions, chatEntries } = probe;
    deps.probe.expose({ version, current, next, settled, motions, chatEntries });
  }
  const auth = createAuthState();
  let storeStarted = false;
  const offAuth = auth.subscribe(() => {
    if (auth.get().kind === 'ready' && !storeStarted) {
      storeStarted = true;
      store.start();
    }
  });
  // Back to the front desk, check the connection immediately (08 Section 8.4 Article 4); the video clock itself will draw a frame when it returns to the front desk.
  const offVisibility = deps.env.onVisibilityChange(() => {
    if (deps.env.isVisible() && storeStarted) store.wake();
  });
  deps.render(<Root auth={auth} store={store} formatTime={deps.formatTime} {...(deps.renderView === undefined ? {} : { renderView: deps.renderView })} />);
  // void: beginSession Turning the expected failure into a state; the only thing left to throw is a flaw, making it an unprocessed refusal.
  void beginSession({ client, fragment: deps.fragment, auth });
  return {
    stop() {
      offAuth();
      offVisibility();
      probe?.stop();
      store.stop();
      clock.dispose();
    },
  };
}
