// 页面骨架（07 第 4 节）：顶栏、横幅层、主区、详情栏。主区显示什么视图由调用方给（renderView），
// 骨架本身不含任何视图的内容（对话视图是例外：renderView 没给内容时，chat 画对话视图，07 第 5.2 节）；整页的几种静态说明按连接状态和 fault 切换（12.1）。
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
  /** 当前视图的内容；没给就是空的主区。 */
  readonly renderView?: (view: ViewKind) => ReactNode;
  /** 绝对时间的写法（页面里用本机时区，测试里给 UTC）。 */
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

  // 断开和重新同步时整屏变灰、命令按钮禁用（12.1）。各页的按钮自己再读一遍 commandsFrozen。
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
