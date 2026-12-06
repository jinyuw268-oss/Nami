// 根组件：先弄清登录，再进页面骨架（07 第 3.1 节第 1 条）。登录没成功时不创建任何状态订阅。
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
