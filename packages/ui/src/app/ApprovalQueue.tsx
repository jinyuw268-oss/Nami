// Approval (07 Section 8.2): The card itself (ApprovalCardConnected)be embedded in the dialogue view with the tool to call line; answer go approval.resolve I'm not sure I'm going to be happy.
// Wait for it to come.approval.resolved I took the card off.
// The "waiting" here is a list of the questions that are being answered, as follows: "Approving the approval (a line for the same group), the pending programme before work starts,
// Restart interrupted root tasks (select to continue or stop in situ), wrong or stopped tasks... in order projection It's...inboxItems.
// Outside the real world.approvals Nothing.
import { useMemo, type ReactNode } from 'react';
import type { ApprovalAnswer, EpochMs, GrantScope } from '@product/protocol';
import { inboxItems, latestModelCall, type ApprovalState, type InboxItem } from '@product/projection';
import { withDraft, type LocalUiState } from '../store/local.js';
import { useStore, useStoreSelector } from '../store/react.js';
import { agentNameOf, isWorldState } from '../store/select/approvals.js';
import type { CommandOutcome, UiStore } from '../store/store.js';
import { APPROVAL_TEXTS as T } from '../text/approval.js';
import { CHAT_TEXTS } from '../text/chat.js';
import { CARD_STATUS } from '../text/task.js';
import { describeError } from '../text/errors.js';
import { escapeInvisible } from '../text/escape.js';
import { waitedText } from '../text/waiting.js';
import { ModelTextView } from '../text/ModelTextView.js';
import { TEST_IDS } from '../text/testIds.js';
import { ApprovalCard, EMPTY_DRAFT, buildAnswer, type ApprovalDraft } from './ApprovalCard.js';
import { useCommandsFrozen } from './frozen.js';
import { InterruptedItem } from './TaskControls.js';

export const approvalControl = (approvalId: string): string => `approval.${approvalId}`;
const key = (approvalId: string, field: 'scope' | 'wider' | 'note' | 'reason'): string => `approval:${approvalId}:${field}`;

const SCOPES: readonly GrantScope[] = ['once', 'task', 'always'];

export function readDraft(local: LocalUiState, approvalId: string): ApprovalDraft {
  const scope = SCOPES.find((value) => value === local.drafts[key(approvalId, 'scope')]);
  return {
    ...(scope === undefined ? {} : { scope }),
    wider: local.drafts[key(approvalId, 'wider')] === '1',
    note: local.drafts[key(approvalId, 'note')] ?? '',
  };
}

export function writeDraft(store: UiStore<unknown>, approvalId: string, draft: ApprovalDraft): void {
  store.local((local) => {
    let next = withDraft(local, key(approvalId, 'scope'), draft.scope ?? '');
    next = withDraft(next, key(approvalId, 'wider'), draft.wider ? '1' : '');
    return withDraft(next, key(approvalId, 'note'), draft.note);
  });
}

function clearDraft(store: UiStore<unknown>, approvalId: string): void {
  writeDraft(store, approvalId, EMPTY_DRAFT);
  store.local((local) => withDraft(local, key(approvalId, 'reason'), ''));
}

/** Send an answer; lose the option that was not submitted on this card.pending Lee, the card is wrong.*/
export async function answerApproval(store: UiStore<unknown>, state: ApprovalState, answer: ApprovalAnswer): Promise<CommandOutcome> {
  const outcome = await store.send('approval.resolve', { approvalId: state.approvalId, answer }, approvalControl(state.approvalId));
  if (outcome.ok) clearDraft(store, state.approvalId);
  return outcome;
}

function controlStatus(local: LocalUiState, approvalId: string, formatTime?: (at: EpochMs) => string): { busy: boolean; errorText?: string } {
  const control = approvalControl(approvalId);
  let busy = false;
  let errorText: string | undefined;
  for (const entry of Object.values(local.pending)) {
    if (entry.control !== control) continue;
    if (entry.error === undefined) busy = true;
    else errorText = describeError(entry.error, formatTime === undefined ? {} : { formatTime }).text;
  }
  return errorText === undefined ? { busy } : { busy, errorText };
}

type World = NonNullable<Parameters<typeof agentNameOf>[0]>;

/** A card caller.store: Draft, in transit, error read from local state; answer go answerApproval. */
export function ApprovalCardConnected({ state, world, now, local, store, formatTime }: {
  readonly state: ApprovalState; readonly world: World; readonly now: EpochMs; readonly local: LocalUiState; readonly store: UiStore<unknown>;
  /** Write "by time..." (Section 3.3, "At time" ).*/
  readonly formatTime?: (at: EpochMs) => string;
}) {
  const status = controlStatus(local, state.approvalId, formatTime);
  const name = agentNameOf(world, state.request.agentId);
  const frozen = useCommandsFrozen();
  const agentId = state.request.agentId;
  const call = agentId === undefined ? undefined : latestModelCall(world.modelCalls, agentId);
  const recentReads = call === undefined ? undefined : call.sources?.map((item) => item.label) ?? [];
  return (
    <ApprovalCard state={state} now={now} draft={readDraft(local, state.approvalId)}
      reasonExpanded={local.drafts[key(state.approvalId, 'reason')] === '1'} busy={status.busy} frozen={frozen}
      {...(name === undefined ? {} : { agentName: name })} {...(status.errorText === undefined ? {} : { errorText: status.errorText })}
      {...(recentReads === undefined ? {} : { recentReads })}
      onDraft={(draft) => { writeDraft(store, state.approvalId, draft); }}
      onToggleReason={() => { store.local((current) => withDraft(current, key(state.approvalId, 'reason'), current.drafts[key(state.approvalId, 'reason')] === '1' ? '' : '1')); }}
      // void: The expected failure of the command is pending It shows that the only thing to throw is a flaw, making it an unprocessed rejection.
      onAnswer={(answer) => { void answerApproval(store, state, answer); }} />
  );
}

/** All approval / All rejection: Order by article; "Access" only applies when it is provided for "only this time" for each article.*/
function GroupRow({ items, world, now, store, frozen }: { readonly items: readonly ApprovalState[]; readonly world: World; readonly now: EpochMs; readonly store: UiStore<unknown>; readonly frozen: boolean }) {
  const first = items[0];
  if (first === undefined) return null;
  const name = agentNameOf(world, first.request.agentId);
  const everyOnce = items.every((state) => state.request.options.scopes.includes('once') && state.request.options.answers.includes('approve'));
  const everyDeny = items.every((state) => state.request.options.answers.includes('deny'));
  const all = (button: 'approve' | 'deny'): void => {
    for (const state of items) {
      const answer = buildAnswer(state, button, EMPTY_DRAFT);
      // void: The expected failure of the command is pending It shows that the only thing to throw is a flaw, making it an unprocessed rejection.
      if (answer !== undefined) void answerApproval(store, state, answer);
    }
  };
  return (
    <li className="c-inbox__item" data-test={TEST_IDS.inboxItem} data-kind="approval">
      <span>
        {name === undefined ? first.request.agentId : typeof name === 'string' ? name : <ModelTextView text={name} variant="inline" />}
        {` ${T.requests}${escapeInvisible(first.request.action.summary)} · ${waitedText(first.requestedAt, now)}`}
      </span>
      {items.length < 2 ? null : (
        <span className="c-inbox__group" data-test={TEST_IDS.approvalGroup}>
          {T.groupCount(items.length)}
          <button type="button" disabled={frozen || !everyOnce} onClick={() => { all('approve'); }}>{T.approveAll}</button>
          <button type="button" disabled={frozen || !everyDeny} onClick={() => { all('deny'); }}>{T.denyAll}</button>
        </span>
      )}
    </li>
  );
}

function who(world: World, agentId: string | undefined) {
  const name = agentNameOf(world, agentId);
  if (name === undefined) return agentId;
  return typeof name === 'string' ? name : <ModelTextView text={name} variant="inline" />;
}

/** List of the same article (in millions of United States dollars)inboxItems The project is still in line with the approval process.*/
function InboxRows({ items, world, now, store, frozen, formatTime }: {
  readonly items: readonly InboxItem[]; readonly world: World; readonly now: EpochMs; readonly store: UiStore<unknown>; readonly frozen: boolean;
  readonly formatTime: (at: EpochMs) => string;
}) {
  const rows: ReactNode[] = [];
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    if (item === undefined) continue;
    if (item.kind === 'approval') {
      const grouped = [world.approvals[item.approvalId]].filter((state) => state !== undefined);
      let next = index + 1;
      while (next < items.length) {
        const later = items[next];
        const state = later?.kind === 'approval' ? world.approvals[later.approvalId] : undefined;
        if (later?.kind !== 'approval' || state === undefined || state.request.group !== grouped[0]?.request.group) break;
        grouped.push(state);
        next += 1;
      }
      index = next - 1;
      rows.push(<GroupRow key={item.approvalId} items={grouped} world={world} now={now} store={store} frozen={frozen} />);
      continue;
    }
    if (item.kind === 'question') {
      const message = world.messages[item.messageId];
      if (message === undefined) continue;
      const agentId = message.from.kind === 'agent' ? message.from.agentId : undefined;
      rows.push(
        <li key={item.messageId} className="c-inbox__item" data-test={TEST_IDS.inboxItem} data-kind="question">
          {who(world, agentId)}
          {` ${CHAT_TEXTS.question}：`}
          {typeof message.summary === 'string' ? message.summary : <ModelTextView text={message.summary} variant="inline" />}
          {` · ${waitedText(item.since, now)}`}
        </li>,
      );
      continue;
    }
    if (item.kind === 'plan') {
      const plan = world.plans[item.planId];
      rows.push(
        <li key={item.planId} className="c-inbox__item" data-test={TEST_IDS.inboxItem} data-kind="plan">
          {who(world, plan?.leadAgentId)}
          {` 方案 · 第 ${item.revision} 版 · 待你确认 · ${waitedText(item.since, now)}`}
        </li>,
      );
      continue;
    }
    if (item.kind === 'interrupted') {
      const task = world.tasks[item.rootTaskId];
      if (task !== undefined) rows.push(<InterruptedItem key={item.rootTaskId} task={task} formatTime={formatTime} />);
      continue;
    }
    const task = world.tasks[item.taskId];
    if (task === undefined) continue;
    const title = task.title;
    rows.push(
      <li key={item.taskId} className="c-inbox__item" data-test={TEST_IDS.inboxItem} data-kind="task">
        {who(world, task.assigneeAgentId.value ?? undefined)}
        {typeof title === 'string' ? ` ${title}` : <> <ModelTextView text={title} variant="inline" /></>}
        {` · ${CARD_STATUS[item.status]}`}
      </li>,
    );
  }
  return rows;
}

export function ApprovalQueue({ formatTime }: { readonly formatTime: (at: EpochMs) => string }) {
  const store = useStore();
  const world = useStoreSelector((snapshot) => (isWorldState(snapshot.world) ? snapshot.world : undefined));
  const now = useStoreSelector((snapshot) => snapshot.now);
  const items = useMemo(() => (world === undefined ? [] : inboxItems(world)), [world]);
  const frozen = useCommandsFrozen();
  if (world === undefined || items.length === 0) return null;
  return (
    <section className="c-approval-queue c-inbox" data-test={TEST_IDS.approvalQueue}>
      <h2 className="c-approval-queue__title">{T.queueTitle} · {T.queueCount(items.length)}</h2>
      <ul className="c-inbox__list">
        <InboxRows items={items} world={world} now={now} store={store} frozen={frozen} formatTime={formatTime} />
      </ul>
    </section>
  );
}
