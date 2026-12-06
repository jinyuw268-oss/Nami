// Page skeleton (07 Section 4): The top bar, banner layer, main sector, detailed column. The main area shows what view is given by the caller ()renderView),
// The skeleton itself does not contain any view.renderView The blogger says that the government is not going to give the message.chat Draw dialogue view, 07 Section 5.2; several static statements for the entire page are by connect status and fault Switch (12.1).
import { useMemo, type ReactNode } from 'react';
import type { EpochMs } from '@product/protocol';
import type { ViewKind } from '../store/local.js';
import { useStoreSelector } from '../store/react.js';
import { selectBanners } from '../store/select/banners.js';
import { isWorldState } from '../store/select/approvals.js';
import { TEST_IDS } from '../text/testIds.js';
import { BannerLayer } from './BannerLayer.js';
import { DetailPane } from './DetailPane.js';
import { ConnectingPage, FaultPage, UnauthorizedPage } from './pages.js';
import { ApprovalQueue } from './ApprovalQueue.js';
import { ChatView } from './ChatView.js';
import { TaskView } from './TaskView.js';
import { SafetyIntro } from './SafetyPage.js';
import { SettingsPage } from './SettingsPage.js';
import { commandsFrozen } from './frozen.js';
import { TopBar } from './TopBar.js';

export interface AppProps {
  /** Content of current view; empty main area.*/
  readonly renderView?: (view: ViewKind) => ReactNode;
  /** Absolute time (in the page, in the time zone, in the test)UTC). */
  readonly formatTime: (at: EpochMs) => string;
}

export function App({ renderView, formatTime }: AppProps) {
  const fault = useStoreSelector((snapshot) => snapshot.fault);
  const connection = useStoreSelector((snapshot) => snapshot.connection);
  const hello = useStoreSelector((snapshot) => snapshot.hello);
  const ready = useStoreSelector((snapshot) => snapshot.ready);
  const view = useStoreSelector((snapshot) => snapshot.local.view);
  const mode = useStoreSelector((snapshot) => (isWorldState(snapshot.world) ? snapshot.world.mode.value : undefined));
  const banners = useMemo(() => selectBanners({ connection, hello, ...(mode === undefined ? {} : { mode }) }, formatTime), [connection, hello, formatTime, mode]);

  if (fault !== null) return <FaultPage fault={fault} />;
  if (connection.kind === 'unauthorized') return <UnauthorizedPage reason={connection.reason} />;
  if (!ready && connection.kind === 'connecting') return <ConnectingPage />;

  // Ash the screen when disconnected and resynchronized, the command button is disabled (12.1). Page buttons read them again commandsFrozen.
  const frozen = commandsFrozen(connection.kind);
  const full = mode === 'full_access';
  const appClass = `${frozen ? 'c-app c-app--grayed' : 'c-app'}${full ? ' c-app--full-access' : ''}`;
  return (
    <div className={appClass} data-test={TEST_IDS.app} aria-busy={frozen}>
      <TopBar disabled={frozen} />
      <BannerLayer banners={banners} />
      <SafetyIntro />
      <ApprovalQueue formatTime={formatTime} />
      <div className="c-app__body">
        <main className="c-app__main" data-test={TEST_IDS.mainArea}>{renderView?.(view) ?? (view === 'chat' ? <ChatView formatTime={formatTime} /> : view === 'tasks' ? <TaskView formatTime={formatTime} /> : view === 'settings' ? <SettingsPage formatTime={formatTime} /> : null)}</main>
        <DetailPane formatTime={formatTime} />
      </div>
    </div>
  );
}
