// 设置里的授权（05 第 6.5 节、07 第 11.1 节）：列出有效授权，桌面上可以撤销。撤销发 grant.revoke，不做乐观更新。
import type { EpochMs, GrantId } from '@product/protocol';
import type { GrantState, WorldState } from '@product/projection';
import { agentNameOf, isWorldState } from '../store/select/approvals.js';
import { activeGrants } from '../store/select/grants.js';
import { useStore, useStoreSelector } from '../store/react.js';
import type { CommandOutcome, UiStore } from '../store/store.js';
import { SCOPE_TEXT, describeMatcher } from '../text/approval.js';
import { escapeInvisible } from '../text/escape.js';
import { GRANT_TEXTS as T, agentApplies, approvedBy, originText, plainName, usesText } from '../text/grants.js';
import { TEST_IDS } from '../text/testIds.js';
import { controlStatus } from './controlStatus.js';
import { useCommandsFrozen } from './frozen.js';

const controlOf = (grantId: GrantId): string => `grants.revoke:${grantId}`;

export function revokeGrant(store: UiStore<unknown>, grantId: GrantId): Promise<CommandOutcome> {
  return store.send('grant.revoke', { grantId }, controlOf(grantId));
}

function appliesText(world: WorldState, grant: GrantState): string {
  if (grant.appliesTo === 'team') return T.team;
  return agentApplies(escapeInvisible(plainName(agentNameOf(world, grant.appliesTo.agentId), grant.appliesTo.agentId)));
}

function GrantRow({ grant, world, desktop, formatTime }: {
  readonly grant: GrantState; readonly world: WorldState; readonly desktop: boolean; readonly formatTime: (at: EpochMs) => string;
}) {
  const store = useStore();
  const local = useStoreSelector((snapshot) => snapshot.local);
  const status = controlStatus(local, controlOf(grant.grantId));
  const frozen = useCommandsFrozen();
  return (
    <li className="c-settings__item" data-test={TEST_IDS.grantsItem} data-grant-id={grant.grantId}>
      <h4 className="c-settings__item-title">{escapeInvisible(describeMatcher(grant.matcher))}</h4>
      <p className="c-settings__item-line">{SCOPE_TEXT[grant.scope]} · {appliesText(world, grant)} · {usesText(grant.uses)}</p>
      <p className="c-settings__hint">{approvedBy(grant.createdBy, undefined)} · {formatTime(grant.status.since)} · {originText(grant.origin)}</p>
      {desktop ? (
        <div className="c-settings__actions">
          <button type="button" data-test={TEST_IDS.grantsRevoke} disabled={status.busy || frozen} onClick={() => {
            // void：预期失败留在 pending 里，抛出来的是缺陷。
            void revokeGrant(store, grant.grantId);
          }}>{status.busy ? T.revoking : T.revoke}</button>
          {status.errorText === undefined ? null : <span className="c-settings__error" role="alert">{status.errorText}</span>}
        </div>
      ) : null}
    </li>
  );
}

export function GrantsSection({ formatTime }: { readonly formatTime: (at: EpochMs) => string }) {
  const world = useStoreSelector((snapshot) => (isWorldState(snapshot.world) ? snapshot.world : undefined));
  const scope = useStoreSelector((snapshot) => snapshot.hello?.session.scope);
  const desktop = scope !== 'device';
  const list = world === undefined ? [] : activeGrants(world);
  const rows = world === undefined ? null : (
    <ul className="c-settings__list">
      {list.map((grant) => <GrantRow key={grant.grantId} grant={grant} world={world} desktop={desktop} formatTime={formatTime} />)}
    </ul>
  );
  return (
    <section className="c-settings__block" data-test={TEST_IDS.grantsSection}>
      <h3>{T.title}</h3>
      <p className="c-settings__note">{T.note}</p>
      {list.length === 0 ? <p data-test={TEST_IDS.grantsEmpty}>{T.empty}</p> : rows}
    </section>
  );
}
