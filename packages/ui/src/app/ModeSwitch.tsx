// Topbar slot (07 Section 8.3): Only see and automatically directly dispatch within the working area policy.setMode.
// Full liberalization only occurs at desktop sessions; first clicks the confirmation box, then cancels the point, and then you can have a little more time.Esc Or out of context.
import type { ApprovalMode } from '@product/protocol';
import { openApprovals, isWorldState } from '../store/select/approvals.js';
import { withDraft } from '../store/local.js';
import { useStore, useStoreSelector } from '../store/react.js';
import { TEXTS } from '../text/texts.js';
import { TEST_IDS } from '../text/testIds.js';
import { FullAccessConfirm } from './FullAccessConfirm.js';

const CONFIRM = 'policy.mode.confirm';

const MODES: readonly { readonly mode: ApprovalMode; readonly label: string; readonly testId: string }[] = [
  { mode: 'read_only', label: TEXTS.modeReadOnly, testId: TEST_IDS.policyModeReadOnly },
  { mode: 'workspace_auto', label: TEXTS.modeWorkspace, testId: TEST_IDS.policyModeWorkspace },
  { mode: 'full_access', label: TEXTS.modeFull, testId: TEST_IDS.policyModeFull },
];

export function ModeSwitch({ disabled }: { readonly disabled: boolean }) {
  const store = useStore();
  const world = useStoreSelector((snapshot) => (isWorldState(snapshot.world) ? snapshot.world : undefined));
  const scope = useStoreSelector((snapshot) => snapshot.hello?.session.scope);
  const confirming = useStoreSelector((snapshot) => snapshot.local.drafts[CONFIRM] === '1');
  const current = world?.mode.value ?? 'workspace_auto';
  const label = MODES.find((entry) => entry.mode === current)?.label ?? current;
  const desktop = scope !== 'device';
  const choose = (mode: ApprovalMode): void => {
    if (disabled || mode === current) return;
    if (mode === 'full_access') {
      store.local((local) => withDraft(local, CONFIRM, '1'));
      return;
    }
    store.local((local) => withDraft(local, CONFIRM, ''));
    // void: expected failure to remain pending Lee, the defect is the throw.
    void store.send('policy.setMode', { mode }, 'policy.mode');
  };
  const cancel = (): void => { store.local((local) => withDraft(local, CONFIRM, '')); };
  const confirm = (): void => {
    store.local((local) => withDraft(local, CONFIRM, ''));
    if (disabled) return;
    // void: expected failure to remain pending Lee, the defect is the throw.
    void store.send('policy.setMode', { mode: 'full_access' }, 'policy.mode');
  };
  return (
    <>
      <details className="c-mode" data-test={TEST_IDS.policyMode}>
        <summary className="c-top-bar__tab">{label}</summary>
        {disabled ? null : (
          <div className="c-mode__menu">
            {MODES.filter((entry) => entry.mode !== 'full_access' || desktop).map((entry) => (
              <button key={entry.mode} type="button" data-test={entry.testId} disabled={entry.mode === current} onClick={() => { choose(entry.mode); }}>{entry.label}</button>
            ))}
          </div>
        )}
      </details>
      {confirming && desktop ? (
        <FullAccessConfirm queued={world === undefined ? 0 : openApprovals(world).length} schedules={0} onConfirm={confirm} onCancel={cancel} />
      ) : null}
    </>
  );
}
