// 审批卡片（07 第 8.2 节；做法见 05 第 8 节）：三栏把系统事实、网页或软件里的文字、Agent 的理由分开
// 标题和按钮只取系统写的字，Agent 的理由永远不进标题和按钮（05 D-13）。纯展示：状态、命令都由使用方传入（ApprovalQueue 接 store）。
// 没有倒计时：只有“已等 {elapsed}”，从 ApprovalState.requestedAt（approval.requested 的 ts）算到本帧的服务器时间。
// 视觉：样式在 app.css 的 .c-approval 下，都是先给的、可换的。
import type { ApprovalAnswer, EpochMs, GrantScope, TextField } from '@product/protocol';
import { ACTION_CATEGORY_LABELS, RECOGNITION_LABELS, RULE_CODE_LABELS } from '@product/protocol';
import type { ApprovalState } from '@product/projection';
import { ModelTextView } from '../text/ModelTextView.js';
import { APPROVAL_TEXTS as T, SCOPE_TEXT, describeMatcher, reversibleText, ruleShown, verifiedFacts } from '../text/approval.js';
import { hitNeedles, punycodeIn, splitHits } from '../text/chars.js';
import { escapeInvisible } from '../text/escape.js';
import { TEST_IDS } from '../text/testIds.js';
import { abortedText, waitedText } from '../text/waiting.js';

/** 卡片上还没提交的选择；存在界面本地的 drafts 里（见 ApprovalQueue）。 */
export interface ApprovalDraft { readonly scope?: GrantScope; readonly wider: boolean; readonly note: string }

export const EMPTY_DRAFT: ApprovalDraft = Object.freeze({ wider: false, note: '' });

/** 范围默认“只这一次”；选项里没有它就取第一项（07 第 8.2 节）。 */
export function effectiveScope(state: ApprovalState, draft: ApprovalDraft): GrantScope | undefined {
  const { scopes } = state.request.options;
  if (draft.scope !== undefined && scopes.includes(draft.scope)) return draft.scope;
  return scopes.includes('once') ? 'once' : scopes[0];
}

export type AnswerButton = 'approve' | 'deny' | 'handover_done' | 'handover_declined' | 'unlimited_budget' | 'keep_paused';

/** 按钮对应的回答；提高上限要金额，卡片还没有金额输入，所以这里不出（见回复）。 */
export function buildAnswer(state: ApprovalState, button: AnswerButton, draft: ApprovalDraft): ApprovalAnswer | undefined {
  const note = draft.note.trim();
  switch (button) {
    case 'approve': {
      const scope = effectiveScope(state, draft);
      if (scope === undefined) return undefined;
      const objects = state.request.options.objects.map((entry) => (draft.wider && entry.wider !== undefined ? entry.wider : entry.default));
      return { kind: 'approve', scope, ...(objects.length === 0 ? {} : { objects }), ...(note === '' ? {} : { note }) };
    }
    case 'deny': return note === '' ? { kind: 'deny' } : { kind: 'deny', note };
    case 'handover_done': return { kind: 'handover_done' };
    case 'handover_declined': return { kind: 'handover_declined' };
    case 'unlimited_budget': return { kind: 'budget', unlimited: true };
    case 'keep_paused': return { kind: 'keep_paused' };
  }
}

const BUTTON_TEXT: Readonly<Record<AnswerButton, string>> = {
  approve: T.approve, deny: T.deny, handover_done: T.handoverDone, handover_declined: T.handoverDeclined,
  unlimited_budget: T.unlimited, keep_paused: T.keepPaused,
};
const BUTTON_TEST: Partial<Record<AnswerButton, string>> = { approve: TEST_IDS.approvalApprove, deny: TEST_IDS.approvalDeny };

function availableButtons(state: ApprovalState): AnswerButton[] {
  const out: AnswerButton[] = [];
  for (const answer of state.request.options.answers) {
    if (answer === 'raise_budget') continue;
    out.push(answer);
  }
  return out;
}

export interface ApprovalCardProps {
  readonly state: ApprovalState;
  readonly agentName?: TextField;
  readonly now: EpochMs;
  readonly draft: ApprovalDraft;
  readonly reasonExpanded: boolean;
  /** 命令在途：按钮置灰。 */
  readonly busy: boolean;
  /** 与本机服务断开（含重新同步、连接被拒绝）：会发命令的按钮停用（07 第 12.1 节）。 */
  readonly frozen?: boolean;
  /** 上次回答没成功：写在按钮下面（07 第 3.3 节）。 */
  readonly errorText?: string;
  /** 这个 Agent 最近一次模型调用的外来内容短名（推算的 sources）。不传表示还没有这次调用。 */
  readonly recentReads?: readonly string[];
  readonly onDraft: (next: ApprovalDraft) => void;
  readonly onToggleReason: () => void;
  readonly onAnswer: (answer: ApprovalAnswer) => void;
}

function Shown({ text, hits }: { readonly text: string; readonly hits: readonly string[] }) {
  const parts = splitHits(text, hits);
  const puny = punycodeIn(text);
  const plain = puny === undefined && parts.length === 1 && parts[0]?.hit !== true;
  if (plain) return <>{escapeInvisible(text)}</>;
  return (
    <>
      {parts.map((part, index) => (part.hit
        ? <mark key={index} className="c-approval__hit">{escapeInvisible(part.text)}</mark>
        : escapeInvisible(part.text)))}
      {puny === undefined ? null : <span className="c-approval__punycode">{`（${puny}）`}</span>}
    </>
  );
}

function recentLine(reads: readonly string[] | undefined): string {
  if (reads === undefined) return '最近读过：还没有记到这次调用读过什么';
  if (reads.length === 0) return '最近读过：这次没有外来内容';
  const shown = reads.slice(0, 5).map((item) => escapeInvisible(item));
  const extra = reads.length - shown.length;
  const body = shown.join('、');
  return extra > 0 ? `最近读过：${body} 等 ${extra} 项` : `最近读过：${body}`;
}

function RecentReads({ reads }: { readonly reads: readonly string[] | undefined }) {
  const line = recentLine(reads);
  if (reads === undefined || reads.length <= 5) return <p data-test={TEST_IDS.approvalRecent}>{line}</p>;
  return (
    <details data-test={TEST_IDS.approvalRecent}>
      <summary>{line}</summary>
      <ul>{reads.map((item, index) => <li key={`${index}:${item}`}>{escapeInvisible(item)}</li>)}</ul>
    </details>
  );
}
function AgentName({ name, fallback }: { readonly name: TextField | undefined; readonly fallback: string }) {
  if (name === undefined) return <>{fallback}</>;
  return typeof name === 'string' ? <>{name}</> : <ModelTextView text={name} variant="inline" />;
}

function resolvedLine(state: ApprovalState): string {
  const { resolution } = state;
  if (resolution === undefined) return '';
  if (resolution.decision === 'aborted') return resolution.abortReason === undefined ? '已作废' : abortedText(resolution.abortReason);
  const by = resolution.by === 'reviewer' ? `${T.byReviewer}` : resolution.by === 'grant' ? T.byGrant : '';
  const what = { approved: T.approved, denied: T.denied, done: T.done }[resolution.decision];
  const scope = resolution.scope === undefined ? '' : `（${SCOPE_TEXT[resolution.scope]}）`;
  return `${by}${what}${scope}`;
}

export function ApprovalCard(props: ApprovalCardProps) {
  const { state, draft } = props;
  const { request } = state;
  const agentFallback = request.agentId ?? '';
  const open = state.status.value === 'reviewing' || state.status.value === 'pending';
  const waited = waitedText(state.requestedAt, props.now);
  const hits = hitNeedles(request.options.objects);
  const title = request.kind === 'handover'
    ? <><AgentName name={props.agentName} fallback={agentFallback} />{T.handoverTitle}</>
    : <><AgentName name={props.agentName} fallback={agentFallback} /> {T.requests}<Shown text={request.action.summary} hits={hits} /></>;

  if (!open) {
    const aborted = state.resolution?.decision === 'aborted';
    return (
      <article className={`c-approval c-approval--resolved${aborted ? ' c-approval--aborted' : ''}`} data-test={TEST_IDS.approvalCard} data-status={state.status.value}>
        <header className="c-approval__head"><h3 className="c-approval__title">{title}</h3></header>
        <p className="c-approval__resolved">{resolvedLine(state)}</p>
      </article>
    );
  }

  const label = ACTION_CATEGORY_LABELS[request.action.category] ?? request.action.category;
  const rule = RULE_CODE_LABELS[request.rule] ?? request.rule;
  const shownFacts = verifiedFacts(request.action.facts);
  const held = props.busy || props.frozen === true;
  const sandboxRerun = request.kind === 'sandbox_denied';
  const scopes = request.options.scopes;
  const scope = effectiveScope(state, draft);
  const widerMatchers = request.options.objects.flatMap((entry) => (entry.wider === undefined ? [] : [entry.wider]));
  const widerAvailable = widerMatchers.length > 0;
  const buttons = availableButtons(state);
  return (
    <article className="c-approval" data-test={TEST_IDS.approvalCard} data-status={state.status.value} data-kind={request.kind}>
      <header className="c-approval__head">
        <h3 className="c-approval__title">{title}</h3>
        <span className="c-approval__waited" data-test={TEST_IDS.approvalWaited}>{waited}</span>
      </header>
      {state.status.value === 'reviewing' ? <p className="c-approval__reviewing">{T.reviewing}</p> : null}
      <div className="c-approval__cols">
        <section className="c-approval__col c-approval__col--facts">
          <h4>{T.factsTitle}</h4>
          <dl>
            <dt>{T.who}</dt><dd><AgentName name={props.agentName} fallback={agentFallback} /></dd>
            {/* “做什么”几行取判定写的 facts，界面不从 target 自己拼；没有事实时写动作摘要，不留空。类别名只在“规则”里（07 第 8.2 节）。 */}
            <dt>{T.what}</dt>
            <dd>
              {request.action.facts.length === 0
                ? <code><Shown text={request.action.summary} hits={hits} /></code>
                : shownFacts.length === 0
                  ? <span>{T.none}</span>
                  : shownFacts.map((fact) => (
                    <span key={`${fact.label}:${fact.value}`} className="c-approval__fact">
                      {escapeInvisible(fact.label)}：<code><Shown text={fact.value} hits={hits} /></code>（{RECOGNITION_LABELS[fact.recognizedBy] ?? fact.recognizedBy}）
                    </span>
                  ))}
            </dd>
            <dt>{T.rule}</dt><dd>{ruleShown(rule, label)}</dd>
            <dt>{T.consequence}</dt><dd>{escapeInvisible(request.consequence.text)}；{reversibleText(request.consequence.reversible)}</dd>
          </dl>
          {sandboxRerun ? <p className="c-approval__sandbox">{T.sandboxRerun}</p> : null}
          <RecentReads reads={props.recentReads} />
        </section>
        <section className="c-approval__col c-approval__col--external">
          <h4>{T.externalTitle}</h4>
          {request.external === undefined || request.external.length === 0
            ? <p>{T.none}</p>
            : request.external.map((item, index) => (
              <blockquote key={`${item.from}:${index}`} className="c-approval__external">
                <small>{T.externalFrom(item.from)}</small>
                <pre><Shown text={item.text} hits={hits} /></pre>
              </blockquote>
            ))}
        </section>
        <section className="c-approval__col c-approval__col--reason">
          <h4>{T.reasonTitle}</h4>
          {request.reason === undefined
            ? <p>{T.none}</p>
            : <ModelTextView text={request.reason} variant="block" expanded={props.reasonExpanded} onToggle={props.onToggleReason} />}
        </section>
      </div>
      <footer className="c-approval__foot">
        {scopes.length === 0 ? null : (
          <fieldset className="c-approval__scopes">
            <legend>{T.scope}</legend>
            {scopes.map((value) => (
              <label key={value}>
                <input type="radio" name={`scope-${state.approvalId}`} checked={scope === value} onChange={() => { props.onDraft({ ...draft, scope: value }); }} />
                {SCOPE_TEXT[value]}
              </label>
            ))}
          </fieldset>
        )}
        {request.options.objects.length === 0 ? null : (
          <div className="c-approval__objects">
            <span>{T.object}</span>
            {request.options.objects.map((entry, index) => (
              <span key={index} className="c-approval__object">
                {escapeInvisible(describeMatcher(draft.wider && entry.wider !== undefined ? entry.wider : entry.default))}
              </span>
            ))}
            {widerAvailable ? (
              <label>
                <input type="checkbox" checked={draft.wider} onChange={() => { props.onDraft({ ...draft, wider: !draft.wider }); }} />
                {T.objectWider}（{escapeInvisible(widerMatchers.map(describeMatcher).join('；'))}）
              </label>
            ) : null}
          </div>
        )}
        <label className="c-approval__note">
          {T.note}
          <input type="text" value={draft.note} data-test={TEST_IDS.approvalNote} onChange={(event) => { props.onDraft({ ...draft, note: event.target.value }); }} />
        </label>
        <div className="c-approval__buttons">
          {buttons.map((button) => {
            const answer = buildAnswer(state, button, draft);
            return (
              <button key={button} type="button" data-test={BUTTON_TEST[button] ?? TEST_IDS.approvalAnswer} data-answer={button}
                disabled={held || answer === undefined} onClick={() => { if (answer !== undefined) props.onAnswer(answer); }}>
                {BUTTON_TEXT[button]}
              </button>
            );
          })}
        </div>
        {props.errorText === undefined ? null : <p className="c-approval__error" role="alert" data-test={TEST_IDS.approvalError}>{props.errorText}</p>}
      </footer>
    </article>
  );
}
