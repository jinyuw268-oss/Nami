// Root component: Check login, then enter the skeletal skeletal (07 Section 3.1, Art. 1). Do not create any status subscriptions when login is unsuccessful.
import { useSyncExternalStore, type ReactNode } from 'react';
import type { EpochMs } from '@product/protocol';
import type { AuthState } from '../auth/session.js';
import type { ViewKind } from '../store/local.js';
import { StoreProvider } from '../store/react.js';
import type { UiStore } from '../store/store.js';
import { App } from './App.js';
import { LoginPage } from './pages.js';

export interface RootProps {
  readonly auth: AuthState;
  readonly store: UiStore<unknown>;
  readonly formatTime: (at: EpochMs) => string;
  readonly renderView?: (view: ViewKind) => ReactNode;
}

export function Root({ auth, store, formatTime, renderView }: RootProps) {
  const phase = useSyncExternalStore(auth.subscribe, auth.get, auth.get);
  if (phase.kind === 'logging_in') return <LoginPage working />;
  if (phase.kind === 'needs_login') return phase.failure === undefined ? <LoginPage /> : <LoginPage failure={phase.failure} />;
  return (
    <StoreProvider store={store}>
      <App formatTime={formatTime} {...(renderView === undefined ? {} : { renderView })} />
    </StoreProvider>
  );
}
