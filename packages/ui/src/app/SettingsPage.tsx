// 设置页的最小版（07 第 11.1 节）：阶段 1 有“模型”（只在桌面会话里，ModelSettings）、“命令的沙箱”四项和“安全说明”。四项经 settings.set 发出（不做乐观更新），只对以后启动的命令生效
// 现在生效的值取 WorldState.settings（B4 的 commandSandboxSettings，没改过的是默认值）：输入框没改过就是它，每项下面写“现在生效：…”。
// 改过（改成空也算）的记一个标记，草稿是空的时候也不退回现在的值。
import { commandSandboxSettings } from '@product/projection';
import type { EpochMs, SettingsSetParams } from '@product/protocol';
import { withDraft, type LocalUiState } from '../store/local.js';
import { canUse } from '../store/permissions.js';
import { isWorldState } from '../store/select/approvals.js';
import { useStore, useStoreSelector } from '../store/react.js';
import type { CommandOutcome, UiStore } from '../store/store.js';
import { SANDBOX_ITEMS, SETTINGS_TEXTS as T, type SandboxItemText, type SandboxKey } from '../text/settings.js';
import { TEST_IDS } from '../text/testIds.js';
import { SAFETY_ITEMS } from '../safety/items.js';
import { controlStatus } from './controlStatus.js';
import { useCommandsFrozen } from './frozen.js';
import { ModelSettings } from './ModelSettings.js';
import { GrantsSection } from './GrantsSection.js';
import { Plain, SafetyPage } from './SafetyPage.js';

export const settingControl = (key: SandboxKey): string => `settings.${key}`;
const draftKey = (key: SandboxKey): string => `settings:${key}`;
const savedKey = (key: SandboxKey): string => `settings:saved:${key}`;
const touchedKey = (key: SandboxKey): string => `settings:touched:${key}`;

/** 现在生效的值写成输入框的样子（路径一行一个，开关是 '1' 或 ''）；世界里没有设置这一块时是 undefined。 */
export function currentDraft(world: unknown, key: SandboxKey): string | undefined {
  if (!isWorldState(world)) return undefined;
  const now = commandSandboxSettings(world);
  switch (key) {
    case 'exec.denyRead': return now.denyRead.join('\n');
    case 'exec.allowUnixSockets': return now.allowUnixSockets.join('\n');
    case 'exec.allowLocalBinding': return now.allowLocalBinding ? '1' : '';
    case 'exec.netAllowAll': return now.netAllowAll ? '1' : '';
  }
}

/** 输入框里的值：有草稿用草稿；改成了空的就是空；没改过用现在生效的值。 */
function effectiveDraft(local: LocalUiState, current: string | undefined, key: SandboxKey): string {
  const draft = local.drafts[draftKey(key)];
  if (draft !== undefined) return draft;
  return local.drafts[touchedKey(key)] === '1' ? '' : current ?? '';
}

export function editSetting(store: Pick<UiStore<unknown>, 'local'>, key: SandboxKey, next: string): void {
  store.local((current) => withDraft(withDraft(withDraft(current, draftKey(key), next), touchedKey(key), '1'), savedKey(key), ''));
}

function currentText(kind: SandboxItemText['kind'], current: string): string {
  if (kind === 'switch') return current === '1' ? T.currentOn : T.currentOff;
  const paths = parsePathList(current);
  return paths.length === 0 ? T.currentEmpty : paths.join('、');
}

/** 一行一个路径：去掉首尾空白和空行，保留顺序。 */
export function parsePathList(text: string): string[] {
  return text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== '');
}

function paramsOf(key: SandboxKey, draft: string): SettingsSetParams {
  switch (key) {
    case 'exec.denyRead': return { key, value: parsePathList(draft) };
    case 'exec.allowUnixSockets': return { key, value: parsePathList(draft) };
    case 'exec.allowLocalBinding': return { key, value: draft === '1' };
    case 'exec.netAllowAll': return { key, value: draft === '1' };
  }
}

/** 保存一项：发 settings.set；成功记一笔“已保存”（改草稿时清掉）。 */
export async function saveSetting(store: UiStore<unknown>, key: SandboxKey): Promise<CommandOutcome> {
  const snapshot = store.getSnapshot();
  const draft = effectiveDraft(snapshot.local, currentDraft(snapshot.world, key), key);
  const outcome = await store.send('settings.set', paramsOf(key, draft), settingControl(key));
  if (outcome.ok) store.local((local) => withDraft(local, savedKey(key), '1'));
  return outcome;
}

function Item({ item }: { readonly item: SandboxItemText }) {
  const store = useStore();
  const local = useStoreSelector((snapshot) => snapshot.local);
  const current = useStoreSelector((snapshot) => currentDraft(snapshot.world, item.key));
  const draft = effectiveDraft(local, current, item.key);
  const status = controlStatus(local, settingControl(item.key));
  const frozen = useCommandsFrozen();
  const saved = local.drafts[savedKey(item.key)] === '1';
  const edit = (next: string): void => { editSetting(store, item.key, next); };
  return (
    <li className="c-settings__item" data-key={item.key}>
      <h4 className="c-settings__item-title">{item.title}</h4>
      {item.lines.map((line) => <p key={line} className="c-settings__item-line"><Plain text={line} /></p>)}
      {item.kind === 'paths' ? (
        <label className="c-settings__field">
          <span className="c-settings__hint">{T.pathsHint}</span>
          <textarea rows={3} value={draft} onChange={(event) => { edit(event.target.value); }} />
        </label>
      ) : (
        <label className="c-settings__field c-settings__field--switch">
          <input type="checkbox" checked={draft === '1'} onChange={(event) => { edit(event.target.checked ? '1' : ''); }} />
          {T.on}
        </label>
      )}
      {current === undefined ? null : <p className="c-settings__hint" data-test={TEST_IDS.settingsCurrent}>{`${T.current}${currentText(item.kind, current)}`}</p>}
      <div className="c-settings__actions">
        <button type="button" data-test={TEST_IDS.settingsSave} disabled={status.busy || frozen} onClick={() => { void saveSetting(store, item.key); /* 不等：结果经 pending 和草稿显示在这一项旁边 */ }}>{status.busy ? T.saving : T.save}</button>
        {saved && !status.busy && status.errorText === undefined ? <span className="c-settings__saved" data-test={TEST_IDS.settingsSaved}>{T.saved}</span> : null}
        {status.errorText === undefined ? null : <span className="c-settings__error" role="alert" data-test={TEST_IDS.settingsError}>{status.errorText}</span>}
      </div>
    </li>
  );
}

export function SettingsPage({ formatTime }: { readonly formatTime: (at: EpochMs) => string }) {
  const scope = useStoreSelector((snapshot) => snapshot.hello?.session.scope);
  return (
    <section className="c-settings" data-test={TEST_IDS.settingsPage}>
      <h2 className="c-settings__title">{T.title}</h2>
      {scope !== undefined && canUse(scope, 'catalog.providers') ? <ModelSettings formatTime={formatTime} /> : null}
      <GrantsSection formatTime={formatTime} />
      <section className="c-settings__block">
        <h3>{T.sandboxTitle}</h3>
        <p className="c-settings__note">{T.sandboxNote}</p>
        <ul className="c-settings__list">{SANDBOX_ITEMS.map((item) => <Item key={item.key} item={item} />)}</ul>
      </section>
      <SafetyPage items={SAFETY_ITEMS} />
    </section>
  );
}
