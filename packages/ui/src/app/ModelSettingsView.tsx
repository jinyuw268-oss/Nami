// The drawing of the page "Model" in the settings (07 sect. 11.1): Pure display, data, in-transit, error is the user (ModelSettings Here.
// Keys only show "seted" (written only; read only); no keys to read models.list. The problem code (no_credentials, key_store_locked; secrets.status No shapes have been asked.
// "Ttest Connection" not allowed when key is not available (D); problem code in Chinese by comparison, unknown "this model is not working" and originals under "original"; model returns not verified.
import type { ConnectionState } from '@product/client';
import type { ConnectionTestReport, EpochMs, ModelRef, ModelSummary, QueryMap } from '@product/protocol';
import { MODELS_TEXTS as T, TEST_ITEMS, TEST_ITEM_TEXT, problemText, testResultText } from '../text/models.js';
import { escapeInvisible } from '../text/escape.js';
import { ModelTextView } from '../text/ModelTextView.js';
import { TEST_IDS } from '../text/testIds.js';

export type Offer = QueryMap['catalog.providers']['result'][number];
export type KeyState = 'set' | 'missing' | 'locked';
export interface Status { readonly busy: boolean; readonly errorText?: string }

/** When the test results are broken or synchronized: the cancelled test does not write the results (phase 1 only the stop-off service will cancel it), no longer.*/
export function interruptsTest(connection: ConnectionState['kind']): boolean {
  return connection === 'disconnected' || connection === 'resyncing';
}

/** Does the service provider have a key? It hasn't been found yet.models.list Lee (never matched) or model belt no_credentials It's not set.key_store_locked It's locked.*/
export function keyState(models: readonly ModelSummary[], providerId: string): KeyState {
  const mine = models.filter((model) => model.ref.providerId === providerId);
  if (mine.some((model) => model.problems.includes('key_store_locked'))) return 'locked';
  return mine.length === 0 || mine.some((model) => model.problems.includes('no_credentials')) ? 'missing' : 'set';
}

export interface ModelSettingsViewProps {
  readonly offer: Offer;
  /** models.list Everything; this page is just for this family.*/
  readonly models: readonly ModelSummary[];
  readonly defaultModel: ModelRef | null;
  /** Selected models (set default, use all tests).*/
  readonly choice?: string;
  readonly keyValue: string;
  readonly keyStatus: Status;
  readonly defaultStatus: Status;
  readonly testStatus: Status;
  /** It's accepted, wait for the results.*/
  readonly testing: boolean;
  /** Disconnect from the service: Save key, set default, test connection disabled.*/
  readonly frozen?: boolean;
  /** When the results were out of service or synchronized, the last test was not finished.*/
  readonly unfinished?: boolean;
  readonly report?: ConnectionTestReport;
  readonly formatTime: (at: EpochMs) => string;
  readonly onKey: (value: string) => void;
  readonly onSaveKey: () => void;
  readonly onChoose: (modelId: string) => void;
  readonly onSetDefault: () => void;
  readonly onTest: () => void;
}

const imagesText = (images: boolean | null): string => (images === true ? T.images.yes : images === false ? T.images.no : T.images.unknown);

function Problems({ codes }: { readonly codes: readonly string[] }) {
  if (codes.length === 0) return null;
  return (
    <span className="c-models__problems">
      {codes.map((code) => {
        const shown = problemText(code);
        return <span key={code} className="c-models__problem">{shown.text}{shown.known ? null : <small>{`${T.raw}${code}`}</small>}</span>;
      })}
    </span>
  );
}

function ErrorLine({ status, testId }: { readonly status: Status; readonly testId: string }) {
  return status.errorText === undefined ? null : <span className="c-settings__error" role="alert" data-test={testId}>{status.errorText}</span>;
}

function Report({ report, formatTime }: { readonly report: ConnectionTestReport; readonly formatTime: (at: EpochMs) => string }) {
  return (
    <div data-test={TEST_IDS.modelsTestResult}>
      <p className="c-settings__item-line">{T.testDone(formatTime(report.at))}</p>
      <ul className="c-settings__list">
        {TEST_ITEMS.map((item) => {
          const result = report.results[item];
          return (
            <li key={item} data-item={item} data-outcome={result.outcome}>{`${TEST_ITEM_TEXT[item]}：${testResultText(item, result)}`}
              {result.observed === undefined ? null : <><br />{T.observed}<ModelTextView text={result.observed} variant="inline" /></>}
              {result.message === undefined ? null : <><br />{T.unverifiedMessage}{escapeInvisible(result.message)}</>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function ModelSettingsView(props: ModelSettingsViewProps) {
  const { offer } = props;
  const listed = props.models.filter((model) => model.ref.providerId === offer.providerId);
  const configured = listed.length > 0;
  const rows = configured
    ? listed.map((model) => ({ modelId: model.ref.modelId, displayName: model.displayName, images: model.images, problems: model.problems as readonly string[] }))
    : offer.models.map((model) => ({ modelId: model.modelId, displayName: model.displayName, images: model.images, problems: [] as readonly string[] }));
  const key = keyState(props.models, offer.providerId);
  const chosen = rows.find((row) => row.modelId === props.choice);
  const isDefault = (modelId: string): boolean => props.defaultModel?.providerId === offer.providerId && props.defaultModel.modelId === modelId;
  return (
    <section className="c-settings__block c-models" data-test={TEST_IDS.modelsPage}>
      <h3>{T.title}</h3>
      <p className="c-settings__note">{T.note}</p>
      <h4 className="c-settings__item-title">{offer.displayName}</h4>
      <div className="c-models__key">
        <p className="c-settings__item-line">{`${T.keyTitle}：`}<strong data-test={TEST_IDS.modelsKeyState} data-state={key}>{key === 'set' ? T.keySet : key === 'locked' ? T.keyLocked : T.keyMissing}</strong></p>
        <div className="c-settings__actions">
          <input type="password" autoComplete="off" value={props.keyValue} placeholder={T.keyPlaceholder} data-test={TEST_IDS.modelsKeyInput} onChange={(event) => { props.onKey(event.target.value); }} />
          <button type="button" data-test={TEST_IDS.modelsKeySave} disabled={props.frozen === true || props.keyStatus.busy || props.keyValue.trim() === ''} onClick={props.onSaveKey}>{props.keyStatus.busy ? T.keySaving : T.keySave}</button>
          <ErrorLine status={props.keyStatus} testId={TEST_IDS.modelsKeyError} />
        </div>
        <p className="c-settings__hint">{T.keyNote}</p>
        {offer.keyHelpUrl === '' ? null : <p className="c-settings__hint">{T.keyHelp(offer.keyHelpUrl)}</p>}
      </div>
      <fieldset className="c-models__choice">
        <legend>{T.modelTitle}</legend>
        <p className="c-settings__hint">{configured ? T.modelNote : T.needsConfig}</p>
        {rows.map((row) => (
          <label key={row.modelId} className="c-settings__field c-settings__field--switch" data-model={row.modelId}>
            <input type="radio" name="models-choice" checked={props.choice === row.modelId} onChange={() => { props.onChoose(row.modelId); }} />
            {`${row.displayName} · ${imagesText(row.images)}${isDefault(row.modelId) ? `（${T.isDefault}）` : ''}`}
            <Problems codes={row.problems} />
          </label>
        ))}
        <div className="c-settings__actions">
          <button type="button" data-test={TEST_IDS.modelsSetDefault} disabled={props.frozen === true || !configured || chosen === undefined || props.defaultStatus.busy} onClick={props.onSetDefault}>{T.setDefault}</button>
          <ErrorLine status={props.defaultStatus} testId={TEST_IDS.modelsDefaultError} />
        </div>
      </fieldset>
      <div className="c-models__test">
        <div className="c-settings__actions">
          <button type="button" data-test={TEST_IDS.modelsTest} disabled={props.frozen === true || key !== 'set' || chosen === undefined || props.testing || props.testStatus.busy} onClick={props.onTest}>{T.test}</button>
          {key === 'set' ? (chosen === undefined ? null : <span>{T.testWhich(chosen.displayName)}</span>) : <span className="c-settings__hint">{T.testNeedsKey}</span>}
          <ErrorLine status={props.testStatus} testId={TEST_IDS.modelsTestError} />
        </div>
        {props.testing ? <p className="c-settings__hint" data-test={TEST_IDS.modelsTestPending}>{T.testAccepted}</p> : null}
        {props.unfinished === true ? <p className="c-settings__hint" data-test={TEST_IDS.modelsTestUnfinished}>{T.testUnfinished}</p> : null}
        {props.report === undefined ? null : <Report report={props.report} formatTime={props.formatTime} />}
      </div>
    </section>
  );
}
