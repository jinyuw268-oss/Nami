// List of entries for the dialogue view (07 Section 5.2): the work log, in order of serial number. Pure display: data by selectChat Launch, command and status by user render The property is connected.
// On the left is time, on the right is the event serial number label (point is based on panel, 9.1). Text written by the model (summary of questions and text, etc.)Agent"The name of the person who passed the law"ModelTextView (9.2).
// Showcasing of questions (tentative, in the text/chat.ts): pending Write "Wait till you answer" and take the box.answered Write "Assponded", voided Write "Cancelled: This assignment..." and replace the answer box.
import type { ReactNode } from 'react';
import type { EpochMs, Seq, TextField } from '@product/protocol';
import type { MessageState } from '@product/projection';
import type { ChatEntry } from '../store/select/chat.js';
import { ChatFiles } from './ChatFiles.js';
import { ModelTextView } from '../text/ModelTextView.js';
import { CHAT_TEXTS as T, TOOL_STATUS_TEXT, endedText } from '../text/chat.js';
import { escapeInvisible } from '../text/escape.js';
import { TEST_IDS } from '../text/testIds.js';
import { SANDBOX_NONE_TAG, toolFailureText, waitedText } from '../text/waiting.js';

export interface ChatListProps {
  readonly entries: readonly ChatEntry[];
  readonly nameOf: (agentId: string | undefined) => TextField | undefined;
  readonly taskTitle: (taskId: string) => TextField | undefined;
  readonly formatTime: (at: EpochMs) => string;
  readonly now: EpochMs;
  readonly renderApproval: (state: Extract<ChatEntry, { kind: 'approval' }>['approval']) => ReactNode;
  readonly renderAnswer: (message: MessageState) => ReactNode;
  readonly onBasis: (seq: Seq) => void;
  /** Bytes of graphic thumbnails. Show only names without giving them (Section 5.6.07).*/
  readonly loadAttachment?: (hash: string) => Promise<Uint8Array>;
}

function Name({ name, fallback }: { readonly name: TextField | undefined; readonly fallback: string }) {
  if (name === undefined) return <>{fallback}</>;
  return typeof name === 'string' ? <>{name}</> : <ModelTextView text={name} variant="inline" />;
}

function plain(name: TextField | undefined, fallback: string): string {
  return typeof name === 'string' ? name : fallback;
}

function Row({ entry, props, className, children }: { readonly entry: ChatEntry; readonly props: ChatListProps; readonly className: string; readonly children: ReactNode }) {
  return (
    <li className={`c-chat__row ${className}`} data-test={TEST_IDS.chatEntry} data-kind={entry.kind}>
      <time className="c-chat__time">{props.formatTime(entry.ts)}</time>
      <div className="c-chat__body">{children}</div>
      <button type="button" className="c-chat__seq" data-test={TEST_IDS.chatSeq} onClick={() => { props.onBasis(entry.seq); }}>{T.seqTag(entry.seq)}</button>
    </li>
  );
}

function questionState(message: MessageState, props: ChatListProps, ended: string): ReactNode {
  switch (message.status.value) {
    case 'pending':
    case 'delivered':
      return <><p className="c-chat__qstate" data-state="pending">{T.waitingAnswer}</p>{props.renderAnswer(message)}</>;
    case 'answered':
      return <p className="c-chat__qstate" data-state="answered">{T.answered}</p>;
    case 'voided':
      return <><p className="c-chat__qstate" data-state="voided">{T.voided(ended)}</p><p className="c-chat__voidedbox">{T.voidedBox}</p></>;
    case 'undelivered':
      return null;
  }
}

function Entry({ entry, props }: { readonly entry: ChatEntry; readonly props: ChatListProps }) {
  switch (entry.kind) {
    case 'user_request': {
      const lead = entry.task.root?.leadAgentId;
      const name = props.nameOf(lead);
      return (
        <Row entry={entry} props={props} className="c-chat__row--you">
          <div className="c-chat__bubble c-chat__bubble--you">
            <small>{T.toAgent(plain(name, lead ?? ''))}</small>
            <p>{entry.task.root?.request}</p>
            <ChatFiles items={entry.task.root?.openedWith} load={props.loadAttachment} />
            <small className="c-chat__workspace">{entry.task.root?.workspace}</small>
          </div>
        </Row>
      );
    }
    case 'user_message': {
      const { message } = entry;
      const target = message.to.kind === 'agent' ? props.nameOf(message.to.agentId) : undefined;
      return (
        <Row entry={entry} props={props} className="c-chat__row--you">
          <div className="c-chat__bubble c-chat__bubble--you">
            <small>{message.kind === 'answer' ? `${T.toAgent(plain(target, ''))} · ${T.inReply}` : T.you}</small>
            {typeof message.body === 'string' ? <p>{message.body}</p> : <ModelTextView text={message.body} variant="block" />}
            <ChatFiles items={message.userAttachments} load={props.loadAttachment} />
          </div>
        </Row>
      );
    }
    case 'instruction': {
      const { instruction: item } = entry;
      const name = plain(props.nameOf(item.agentId), item.agentId);
      return (
        <Row entry={entry} props={props} className="c-chat__row--you">
          <div className="c-chat__bubble c-chat__bubble--you">
            <small>{item.kind === 'approval_note' ? T.approvalNote(name) : T.instructionTo(name)}</small>
            <p>{item.text}</p>
            <ChatFiles items={item.userAttachments} load={props.loadAttachment} />
            <small className="c-chat__seen" data-seen={entry.seen ? 'true' : 'false'}>{entry.seen ? T.seen(name) : T.unseen(name)}</small>
          </div>
        </Row>
      );
    }
    case 'assignment': {
      const a = entry.assignment;
      const name = plain(props.nameOf(a.assigneeAgentId), a.assigneeAgentId);
      return (
        <Row entry={entry} props={props} className="c-chat__row--system">
          <p className="c-chat__system">{a.status.value === 'queued' ? T.queued(name) : T.assignment(name, plain(props.taskTitle(a.taskId), a.taskId), a.attempt)}</p>
        </Row>
      );
    }
    case 'tool_call': {
      const { call } = entry;
      const failed = call.status.value === 'failed' || call.status.value === 'rejected';
      const reason = toolFailureText(call.failure);
      return (
        <Row entry={entry} props={props} className={failed ? 'c-chat__row--tool c-chat__row--failed' : 'c-chat__row--tool'}>
          <p className="c-chat__tool">
            <Name name={props.nameOf(call.agentId)} fallback={call.agentId} /> · <span className="c-chat__toolsummary">{escapeInvisible(call.summary)}</span>
            {' · '}<span data-status={call.status.value}>{TOOL_STATUS_TEXT[call.status.value] ?? call.status.value}</span>
            {call.sandbox === 'none' ? <> · <span data-test={TEST_IDS.toolSandbox}>{SANDBOX_NONE_TAG}</span></> : null}
            {reason === undefined ? null : <> · <span data-test={TEST_IDS.toolFailure}>{reason}</span></>}
            {call.status.value === 'awaiting_approval' || call.status.value === 'awaiting_dispatch_approval' ? (entry.approval === undefined ? null : ` · ${waitedText(entry.approval.requestedAt, props.now)}`) : null}
          </p>
          {entry.approval === undefined ? null : props.renderApproval(entry.approval)}
        </Row>
      );
    }
    case 'question': {
      const { message } = entry;
      const agentId = message.from.kind === 'agent' ? message.from.agentId : undefined;
      return (
        <Row entry={entry} props={props} className="c-chat__row--agent">
          <div className="c-chat__bubble c-chat__bubble--agent" data-status={message.status.value}>
            <small><Name name={props.nameOf(agentId)} fallback={agentId ?? ''} /> · <b className="c-chat__qtag">{T.question}</b></small>
            <p className="c-chat__qsummary">{typeof message.summary === 'string' ? message.summary : <ModelTextView text={message.summary} variant="inline" />}</p>
            {typeof message.body === 'string' ? <p>{message.body}</p> : <ModelTextView text={message.body} variant="block" />}
            {questionState(message, props, endedText(entry.assignment?.status.value))}
          </div>
        </Row>
      );
    }
    case 'approval':
      return <Row entry={entry} props={props} className="c-chat__row--approval">{props.renderApproval(entry.approval)}</Row>;
  }
}

export function ChatList(props: ChatListProps) {
  return (
    <ol className="c-chat__list" data-test={TEST_IDS.chatList}>
      {props.entries.map((entry) => <Entry key={entry.key} entry={entry} props={props} />)}
    </ol>
  );
}
