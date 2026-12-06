// 设置里最小的“模型”一页接 store（07 第 11.1 节）：阶段 1 只有预置的 DeepSeek，步骤照：
// 读 catalog.providers 和 models.list → 填密钥（secret.set，只写不读；这家还没配过就接着 provider.save，请求体原样是目录给的模板）
// → 选默认模型（models.setDefault）→ “测试连接”（provider.test 回“已受理”，结果等之后写下的 provider.connection_tested，三项照实写）。
// 密钥只放在这个组件自己的状态里，不进界面本地状态，保存成功就清掉。不做乐观更新。画法在 ModelSettingsView。
import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '@product/client';
import type { WorldState } from '@product/projection';
import type { ConnectionTestReport, EpochMs, ModelSummary, Seq } from '@product/protocol';
import { withDraft } from '../store/local.js';
import { useStore, useStoreSelector } from '../store/react.js';
import { isWorldState } from '../store/select/approvals.js';
import type { CommandOutcome, UiStore } from '../store/store.js';
import { describeError } from '../text/errors.js';
import { MODELS_TEXTS as T, problemText } from '../text/models.js';
import { TEST_IDS } from '../text/testIds.js';
import { controlStatus } from './controlStatus.js';
import { useCommandsFrozen } from './frozen.js';
import { ModelSettingsView, interruptsTest, type Offer } from './ModelSettingsView.js';

export const KEY_CONTROL = 'models.key';
export const DEFAULT_CONTROL = 'models.default';
export const TEST_CONTROL = 'models.test';
const CHOICE = 'models:choice';

/** 保存密钥：secret.set；这家还没配过就接着 provider.save（模板原样交）；成功后重取模型列表。空的不发。 */
export async function saveProviderKey(store: UiStore<unknown>, offer: Offer, value: string): Promise<CommandOutcome | undefined> {
  const secret = value.trim();
  if (secret === '' || offer.secretSlot === null) return undefined;
  let outcome = await store.send('secret.set', { slot: offer.secretSlot, value: secret }, KEY_CONTROL);
  if (outcome.ok && !offer.configured) outcome = await store.send('provider.save', offer.template, KEY_CONTROL);
  if (outcome.ok) await store.refreshModels();
  return outcome;
}

export function setDefaultModel(store: UiStore<unknown>, providerId: string, modelId: string): Promise<CommandOutcome> {
  return store.send('models.setDefault', { modelRef: { providerId, modelId } }, DEFAULT_CONTROL);
}

/** 这家服务商最近一次连接测试（记录里按时间排在最后的那份）。页面重开以后还显示它。 */
export function latestConnectionReport(reports: readonly ConnectionTestReport[], providerId: string): ConnectionTestReport | undefined {
  return reports.filter((item) => item.providerId === providerId).at(-1);
}

/** 测试连接：provider.test 回“已受理”，结果在之后写下的 provider.connection_tested 里，所以记下发出时的序号。 */
export async function startConnectionTest(store: UiStore<unknown>, providerId: string, modelId: string): Promise<{ outcome: CommandOutcome; afterSeq: Seq }> {
  const afterSeq = store.getSnapshot().headSeq;
  return { outcome: await store.send('provider.test', { providerId, modelId }, TEST_CONTROL), afterSeq };
}

/** 对话视图的入口（07 第 11.1 节）：没设默认模型，或默认模型现在用不了，写一句原因；能用时没有。 */
export function modelSetupHint(world: Pick<WorldState, 'defaultModel'>, models: readonly ModelSummary[]): string | undefined {
  const ref = world.defaultModel.value;
  if (ref === null) return T.noDefault;
  const summary = models.find((model) => model.ref.providerId === ref.providerId && model.ref.modelId === ref.modelId);
  if (summary === undefined || summary.ready) return undefined;
  return T.defaultUnusable(summary.problems.map((code) => problemText(code).text).join('；'));
}

export function openModelSettings(store: Pick<UiStore<unknown>, 'local'>): void {
  store.local((local) => ({ ...local, view: 'settings' }));
}

/** 打开时取预置服务商；等测试结果时每来新事件就按类型查一次连接测试报告。 */
export function ModelSettings({ formatTime }: { readonly formatTime: (at: EpochMs) => string }) {
  const store = useStore();
  const world = useStoreSelector((snapshot) => (isWorldState(snapshot.world) ? snapshot.world : undefined));
  const models = useStoreSelector((snapshot) => snapshot.models);
  const local = useStoreSelector((snapshot) => snapshot.local);
  const headSeq = useStoreSelector((snapshot) => snapshot.headSeq);
  const connection = useStoreSelector((snapshot) => snapshot.connection.kind);
  const [unfinished, setUnfinished] = useState(false);
  const [offers, setOffers] = useState<readonly Offer[] | undefined>(undefined);
  const [loadError, setLoadError] = useState<string | undefined>(undefined);
  const [keyValue, setKeyValue] = useState('');
  const [testing, setTesting] = useState<{ readonly afterSeq: Seq; readonly modelId: string } | undefined>(undefined);
  const [report, setReport] = useState<ConnectionTestReport | undefined>(undefined);
  const frozen = useCommandsFrozen();
  const failed = useCallback((error: unknown): void => {
    // 预期失败：本机服务拒绝或连不上（ApiError），写在这一页上；别的是缺陷，照常抛出。
    if (!(error instanceof ApiError)) throw error;
    setLoadError(describeError(error).text);
  }, []);
  const reload = useCallback(() => {
    // 不等：取到了才换上，失败写在页面上。
    void store.catalogProviders().then((list) => { setOffers(list); setLoadError(undefined); }, failed);
  }, [store, failed]);
  useEffect(reload, [reload]);
  const offer = offers?.[0];
  useEffect(() => {
    if (offer === undefined) return undefined;
    let live = true;
    // 不等：打开这一页就取记录里已有的测试结果；没测过就什么都不写。
    void store.connectionTests(0).then((reports) => {
      const found = latestConnectionReport(reports, offer.providerId);
      if (!live || found === undefined) return;
      setReport((current) => current ?? found);
    }, failed);
    return () => { live = false; };
  }, [store, offer, failed]);
  useEffect(() => {
    if (testing === undefined || offer === undefined) return undefined;
    let live = true;
    // 不等：结果到了才换上；没到就等下一次有新事件再查。
    void store.connectionTests(testing.afterSeq).then((reports) => {
      const found = reports.filter((item) => item.providerId === offer.providerId && item.modelId === testing.modelId).at(-1);
      if (!live || found === undefined) return;
      setReport(found);
      setTesting(undefined);
    }, failed);
    return () => { live = false; };
  }, [store, testing, headSeq, offer, failed]);
  useEffect(() => {
    if (testing === undefined || !interruptsTest(connection)) return;
    setTesting(undefined);
    setUnfinished(true);
  }, [testing, connection]);
  const errorLine = loadError === undefined ? null : <p className="c-settings__error" role="alert">{`${T.loadFailed}${loadError}`}</p>;
  if (offer === undefined) {
    return <section className="c-settings__block c-models" data-test={TEST_IDS.modelsPage}><h3>{T.title}</h3><p className="c-settings__note">{T.note}</p>{errorLine}</section>;
  }
  const defaultModel = world?.defaultModel.value ?? null;
  const choice = local.drafts[CHOICE] ?? (defaultModel?.providerId === offer.providerId ? defaultModel.modelId : undefined);
  return (
    <>
      {errorLine}
      <ModelSettingsView offer={offer} models={models} defaultModel={defaultModel} {...(choice === undefined ? {} : { choice })} keyValue={keyValue}
        keyStatus={controlStatus(local, KEY_CONTROL)} defaultStatus={controlStatus(local, DEFAULT_CONTROL)} testStatus={controlStatus(local, TEST_CONTROL)}
        testing={testing !== undefined} unfinished={unfinished} frozen={frozen} {...(report === undefined ? {} : { report })} formatTime={formatTime}
        onKey={setKeyValue}
        onSaveKey={() => {
          // 不等：结果经 pending 显示在按钮旁；成功才清掉输入框、重取预置服务商（configured 变了）。
          void saveProviderKey(store, offer, keyValue).then((outcome) => { if (outcome?.ok === true) { setKeyValue(''); reload(); } });
        }}
        onChoose={(modelId) => { store.local((current) => withDraft(current, CHOICE, modelId)); }}
        // 不等：命令的预期失败在 pending 里显示，抛出来的只会是缺陷。
        onSetDefault={() => { if (choice !== undefined) void setDefaultModel(store, offer.providerId, choice); }}
        onTest={() => {
          if (choice === undefined) return;
          setUnfinished(false);
          // 不等：已受理以后开始等结果；被拒的写在按钮旁。
          void startConnectionTest(store, offer.providerId, choice).then(({ outcome, afterSeq }) => { if (outcome.ok) setTesting({ afterSeq, modelId: choice }); });
        }} />
    </>
  );
}
