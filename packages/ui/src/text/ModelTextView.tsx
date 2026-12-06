// The uniform display of the text written by the model (07 Section 9.2): the only one in the interface ModelText The contents are painted on the page.
// Plain text without distinction: React Translating text as text, unrecognized links, unrendered Markdown; only type-id model text, not guessing content.
// Line: Point underline and suspend the hint; whole segment: left vertical line, shallow bottom box, box top "unverified model" and 300 words before default, to expand.
// More than 16 KB Interrupted (in %2)truncated) is to be expanded by replacing the full text (fetchBytes) by the user to use later fullText Pass it in.
import type { ModelText } from '@product/protocol';
import { TEXTS } from './texts.js';
import { TEST_IDS } from './testIds.js';

export const PREVIEW_CHARS = 300;

export interface ModelTextViewProps {
  readonly text: ModelText;
  readonly variant: 'inline' | 'block';
  /** Whether the whole segment is expanded; the status is held by the user (the expansion is in the local state of the interface).*/
  readonly expanded?: boolean;
  readonly onToggle?: () => void;
  /** The full text of the cut-off text is taken and sent in later.*/
  readonly fullText?: string;
}

// Read it.ModelText This line is the only one that contains the content (the exemption entry is text-based).
const readText = (value: ModelText): { body: string; truncated: boolean } => ({ body: value.modelText, truncated: value.truncated === true });

/** Front n Characters (in code digits, no split expression); returns as it is in shortness.*/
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
