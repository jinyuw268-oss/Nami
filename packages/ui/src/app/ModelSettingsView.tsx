// 设置里“模型”一页的画法（07 第 11.1 节）：纯展示，数据、在途、错误都由使用方（ModelSettings）给。
// 密钥只显示“已设置”（只写不读）；有没有密钥看 models.list 的问题码（no_credentials、key_store_locked；secrets.status 还没有查询的形状），
// 没有密钥时“测试连接”不让点（D 定）；问题码按对照表写中文，不认识的写“这个模型暂时不能用”、原码放在“原文”下；模型回的话标“未核实”。
import type { ConnectionState } from '@product/client';
import type { ConnectionTestReport, EpochMs, ModelRef, ModelSummary, QueryMap } from '@product/protocol';
import { MODELS_TEXTS as T, TEST_ITEMS, TEST_ITEM_TEXT, problemText, testResultText } from '../text/models.js';
import { escapeInvisible } from '../text/escape.js';
import { ModelTextView } from '../text/ModelTextView.js';
import { TEST_IDS } from '../text/testIds.js';

export type Offer = QueryMap['catalog.providers']['result'][number];
export type KeyState = 'set' | 'missing' | 'locked';
export interface Status { readonly busy: boolean; readonly errorText?: string }

/** 等测试结果时连接断了或重新同步：被取消的测试不会写结果（阶段 1 只有停本机服务会取消它），不再等。 */
export function interruptsTest(connection: ConnectionState['kind']): boolean {
  return connection === 'disconnected' || connection === 'resyncing';
}

/** 这家服务商的密钥有没有设：它还没出现在 models.list 里（没配过）或模型带 no_credentials 是没设，带 key_store_locked 是锁着。 */
export function keyState(models: readonly ModelSummary[], providerId: string): KeyState {
  const mine = models.filter((model) => model.ref.providerId === providerId);
  if (mine.some((model) => model.problems.includes('key_store_locked'))) return 'locked';
  return mine.length === 0 || mine.some((model) => model.problems.includes('no_credentials')) ? 'missing' : 'set';
}

export interface ModelSettingsViewProps {
  readonly offer: Offer;
  /** models.list 的全部；这一页只看这家的。 */
  readonly models: readonly ModelSummary[];
  readonly defaultModel: ModelRef | null;
  /** 选中的模型（设默认、测试都用它）。 */
  readonly choice?: string;
  readonly keyValue: string;
  readonly keyStatus: Status;
  readonly defaultStatus: Status;
  readonly testStatus: Status;
  /** 已受理，等结果。 */
  readonly testing: boolean;
  /** 与本机服务断开：保存密钥、设默认、测试连接停用。 */
  readonly frozen?: boolean;
  /** 等结果时本机服务断开或重新同步了，上次的测试没做完。 */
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
