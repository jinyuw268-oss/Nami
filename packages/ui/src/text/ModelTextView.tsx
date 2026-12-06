// 模型写的文字的统一显示（07 第 9.2 节）：界面里唯一把 ModelText 的内容画到页面上的组件。
// 一律纯文本：React 把文字当文字转义，不识别链接、不渲染 Markdown；只看类型认模型文字，不猜内容。
// 行内：点状下划线加悬停提示；整段：左侧竖线、浅底的框，框上标“模型写的 · 未核实”，默认前 300 个字，可展开。
// 超过 16 KB 被截断的（truncated）展开时全文要另取（fetchBytes），由使用方取到后用 fullText 传进来。
import type { ModelText } from '@product/protocol';
import { TEXTS } from './texts.js';
import { TEST_IDS } from './testIds.js';

export const PREVIEW_CHARS = 300;

export interface ModelTextViewProps {
  readonly text: ModelText;
  readonly variant: 'inline' | 'block';
  /** 整段是否展开；状态由使用方保管（展开状态属于界面本地状态）。 */
  readonly expanded?: boolean;
  readonly onToggle?: () => void;
  /** 被截断的文字的全文，取到之后传进来。 */
  readonly fullText?: string;
}

// 读 ModelText 内容的只有这一行（豁免条目按这一行的文字对）。
const readText = (value: ModelText): { body: string; truncated: boolean } => ({ body: value.modelText, truncated: value.truncated === true });

/** 前 n 个字符（按码位数，不劈开表情）；够短时原样返回。 */
function preview(body: string, n: number): { shown: string; cut: boolean } {
  const chars = Array.from(body);
  return chars.length <= n ? { shown: body, cut: false } : { shown: chars.slice(0, n).join(''), cut: true };
}

export function ModelTextView(props: ModelTextViewProps) {
  const { body, truncated } = readText(props.text);
  if (props.variant === 'inline') {
    return <span className="c-model c-model--inline" data-test={TEST_IDS.modelTextInline} title={TEXTS.modelWrote}>{body}</span>;
  }
  const expanded = props.expanded === true;
  const { shown, cut } = preview(body, PREVIEW_CHARS);
  const waiting = expanded && truncated && props.fullText === undefined;
  const content = expanded ? (props.fullText ?? body) : cut ? `${shown}…` : body;
  const canToggle = cut || truncated;
  return (
    <div className="c-model c-model--block" data-test={TEST_IDS.modelTextBlock}>
      <div className="c-model__label">{TEXTS.modelWroteLabel}</div>
      <p className="c-model__body">{content}</p>
      {waiting ? <p className="c-model__hint">{TEXTS.modelFetchingFull}</p> : null}
      {canToggle ? (
        <button type="button" className="c-model__toggle" data-test={TEST_IDS.modelTextToggle} {...(props.onToggle === undefined ? {} : { onClick: props.onToggle })}>
          {expanded ? TEXTS.modelCollapse : TEXTS.modelExpand}
        </button>
      ) : null}
      {!expanded && truncated ? <p className="c-model__hint">{TEXTS.modelTruncatedHint}</p> : null}
    </div>
  );
}
