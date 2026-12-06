// Topbar (07 Section 4): Product name, view switching, connectivity, number of "when you handle"... dialogue and tasks can be seen; setting only for desktop sessions (by pressing)settings.set Permissions shown, 13.2.
// Root task selection, slot, fees added to each function. Disable (12.1). scene view is stage 3, not here.
// While awaiting processing, the product name on the page is added to the number (07 Section 8.1). Window titles remain in the shell tube (Section 4).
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
