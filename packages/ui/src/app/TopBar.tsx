// 顶栏（07 第 4 节）：产品名、视图切换、连接状态、“等你处理”的数量。对话和任务都能看；设置只给桌面会话（按 settings.set 的权限显示，13.2）。
// 根任务选择、档位、费用随各自的功能再加。断开时按钮禁用（12.1）。场景视图是阶段 3，这里不加。
// 有待处理时，页面里的产品名前加数量（07 第 8.1 节）。窗口标题仍由外壳管（第 4 节）。
import { inboxItems } from '@product/projection';
import { useStore, useStoreSelector } from '../store/react.js';
import type { ViewKind } from '../store/local.js';
import { connectionLabel } from '../store/select/banners.js';
import { isWorldState } from '../store/select/approvals.js';
import { canUse } from '../store/permissions.js';
import { APPROVAL_TEXTS } from '../text/approval.js';
import { waitedText } from '../text/waiting.js';
import { PRODUCT_NAME, TEXTS } from '../text/texts.js';
import { TEST_IDS } from '../text/testIds.js';
import { ModeSwitch } from './ModeSwitch.js';

const VIEWS: readonly { readonly kind: ViewKind; readonly label: string; readonly route?: string }[] = [
  { kind: 'chat', label: TEXTS.viewChat },
  { kind: 'tasks', label: TEXTS.viewTasks },
  { kind: 'settings', label: TEXTS.viewSettings, route: 'settings.set' },
];

export function TopBar({ disabled }: { readonly disabled: boolean }) {
  const store = useStore();
  const view = useStoreSelector((snapshot) => snapshot.local.view);
  const connection = useStoreSelector((snapshot) => snapshot.connection);
  const scope = useStoreSelector((snapshot) => snapshot.hello?.session.scope);
  const inboxOpen = useStoreSelector((snapshot) => snapshot.local.drawers.inbox);
  const now = useStoreSelector((snapshot) => snapshot.now);
  const world = useStoreSelector((snapshot) => snapshot.world);
  const waiting = isWorldState(world) ? inboxItems(world) : [];
  const oldest = waiting.find((item) => item.kind === 'approval' || item.kind === 'plan' || item.kind === 'question');
  return (
    <header className="c-top-bar" data-test={TEST_IDS.topBar}>
      <span className="c-top-bar__name">{waiting.length > 0 ? `(${waiting.length}) ${PRODUCT_NAME}` : PRODUCT_NAME}</span>
      <nav className="c-top-bar__views" data-test={TEST_IDS.viewTabs}>
        {VIEWS.filter((entry) => entry.route === undefined || (scope !== undefined && canUse(scope, entry.route))).map((entry) => (
          <button
            key={entry.kind}
            type="button"
            className="c-top-bar__tab"
            aria-current={view === entry.kind ? 'page' : undefined}
            disabled={disabled}
            onClick={() => { store.local((state) => ({ ...state, view: entry.kind })); }}
          >
            {entry.label}
          </button>
        ))}
      </nav>
      <button
        type="button"
        className="c-top-bar__tab"
        data-test={TEST_IDS.inboxOpen}
        aria-expanded={inboxOpen}
        disabled={disabled}
        onClick={() => { store.local((local) => ({ ...local, drawers: { ...local.drawers, inbox: !local.drawers.inbox } })); }}
      >
        {`${APPROVAL_TEXTS.queueTitle} ${waiting.length}`}
        {oldest === undefined ? null : ` · ${waitedText(oldest.since, now)}`}
      </button>
      <ModeSwitch disabled={disabled} />
      <span className={`c-top-bar__connection c-top-bar__connection--${connection.kind}`} data-test={TEST_IDS.connectionStatus}>
        {connectionLabel(connection)}
      </span>
    </header>
  );
}
