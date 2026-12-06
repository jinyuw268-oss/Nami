// The smallest model in the settings is connected to the page.store (07 Section 11.1): Stage 1 only pre-set DeepSeek, steps taken:
// Read it.catalog.providers and models.list→ Key Filling (secret.set I just can't read it; this one's not good enough to go on.provider.save, request the original is the template given to the directory)
// → Select Default Model (models.setDefault) → "test connections" (provider.test"Received." The results are written after the end.provider.connection_tested Three of them.
// The key is only in the component's own state, not in the local state of the interface, and it's cleared if it's saved successfully. No optimism updates.ModelSettingsView.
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

/** Save key: secret.set I'm not ready to go on.provider.save (templates handed over as submitted); retake model list after success. empty.*/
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

/** The service provider's last connection test (the last one in the log). It was shown when the page was reopened.*/
export function latestConnectionReport(reports: readonly ConnectionTestReport[], providerId: string): ConnectionTestReport | undefined {
  return reports.filter((item) => item.providerId === providerId).at(-1);
}

/** Test connection: provider.test"Received." It was written later.provider.connection_tested Lee, so write down the serial number when it's sent.*/
export async function startConnectionTest(store: UiStore<unknown>, providerId: string, modelId: string): Promise<{ outcome: CommandOutcome; afterSeq: Seq }> {
  const afterSeq = store.getSnapshot().headSeq;
  return { outcome: await store.send('provider.test', { providerId, modelId }, TEST_CONTROL), afterSeq };
}

/** Access to the dialogue view (07 Section 11.1): No default model, or default model, is not available, for a reason; no time is available.*/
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

/** Take pre-set service providers when they open; check the connection test report by type for every new event that comes at the test.*/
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
    // Expected failure: denial or failure of connection with the service (in ApiError It's written on this page; the other is the defect, as usual.
    if (!(error instanceof ApiError)) throw error;
    setLoadError(describeError(error).text);
  }, []);
  const reload = useCallback(() => {
    // It's not: it's not changed until it's taken, it's not written on the page.
    void store.catalogProviders().then((list) => { setOffers(list); setLoadError(undefined); }, failed);
  }, [store, failed]);
  useEffect(reload, [reload]);
  const offer = offers?.[0];
  useEffect(() => {
    if (offer === undefined) return undefined;
    let live = true;
    // Different: open this page to take the results of the tests that are already in the record; write nothing without a test.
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
    // The results are changed when they arrive; the next event is followed by another incident.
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
          // Different: Results pending Show by button; only after success will the input box be cleared and preset service provider reset (configured Changed.
          void saveProviderKey(store, offer, keyValue).then((outcome) => { if (outcome?.ok === true) { setKeyValue(''); reload(); } });
        }}
        onChoose={(modelId) => { store.local((current) => withDraft(current, CHOICE, modelId)); }}
        // Different: The expected failure of the order is pending It shows that the throw is just a flaw.
        onSetDefault={() => { if (choice !== undefined) void setDefaultModel(store, offer.providerId, choice); }}
        onTest={() => {
          if (choice === undefined) return;
          setUnfinished(false);
          // Different: start waiting after acceptance; rejected by the button.
          void startConnectionTest(store, offer.providerId, choice).then(({ outcome, afterSeq }) => { if (outcome.ok) setTesting({ afterSeq, modelId: choice }); });
        }} />
    </>
  );
}
