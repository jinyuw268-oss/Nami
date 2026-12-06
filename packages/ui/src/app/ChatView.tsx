// Dialogue View Pick store (07 Section 5.2, 5.4): Title line of the mission (state and "continue" "stop" ), working log of the current root mission, approval card embedded below the tool to which it belongs, Agent Questions with answer boxes
// Below is the input box, and the line above states to whom this sentence is sent, as to what (07, sect. 5.4): the mission is still being conducted with "additional instructions to the supervisor" and the "immediately" switch; without a root or "new task" is "new task".
// Enter box to new task sheet (NewTaskPane), the dialogue remains above, without full screen replacement. Answer message.send (Lands)inReplyTo) and additional instructions issued agent.instruct- No optimism.
// "Now" is the default. Open it and bring it on.urgent (04 Section 4.3); ongoing model calls cancelled by running time, no separate set of interfaces cancelled.
import { useCallback, useMemo, useState } from 'react';
import type { EpochMs, MessageId, TaskId } from '@product/protocol';
import type { MessageState } from '@product/projection';
import { withDraft } from '../store/local.js';
import { useStore, useStoreSelector } from '../store/react.js';
import { isWorldState } from '../store/select/approvals.js';
import { effectiveRoot, selectChat } from '../store/select/chat.js';
import { planOf } from '../store/select/planCard.js';
import type { CommandOutcome, UiStore } from '../store/store.js';
import { CHAT_TEXTS as T } from '../text/chat.js';
import { TEST_IDS } from '../text/testIds.js';
import { readyAttachments, uploadPicked, withoutRow, type AttachmentRow } from './attachments.js';
import { ApprovalCardConnected } from './ApprovalQueue.js';
import { TextBox } from './AnswerBox.js';
import { controlStatus } from './controlStatus.js';
import { ChatAgents } from './ChatAgents.js';
import { ChatList } from './ChatList.js';
import { ModelTextView } from '../text/ModelTextView.js';
import { NEW_TASK_OPEN, NewTaskPane } from './NewTaskPane.js';
import { modelSetupHint, openModelSettings } from './ModelSettings.js';
import { useCommandsFrozen } from './frozen.js';
import { PlanCardConnected } from './PlanCard.js';
import { RootTaskHead } from './TaskControls.js';
import { canUse } from '../store/permissions.js';

const ROOT_DONE: ReadonlySet<string> = new Set(['completed', 'failed', 'stopped', 'cancelled']);
export const answerControl = (messageId: string): string => `answer.${messageId}`;
export const instructControl = (taskId: string): string => `instruct.${taskId}`;
/** Not yet issued "immediately": put with the draft instructions, without adding fields to local status.*/
export const instructUrgentKey = (taskId: string): string => `instruct-urgent:${taskId}`;
const answerKey = (messageId: string): string => `answer:${messageId}`;
const instructKey = (taskId: string): string => `instruct:${taskId}`;

/** Answer!Agent Questions: message.send- Yeah.inReplyTo; successfully lost the draft.*/
export async function sendAnswer(
  store: UiStore<unknown>, question: MessageState, body: string, attachments?: ReturnType<typeof readyAttachments>,
): Promise<CommandOutcome | undefined> {
  const text = body.trim();
  if (text === '') return undefined;
  const outcome = await store.send('message.send', {
    messageId: store.newMessageId(), inReplyTo: question.messageId, body: text,
    ...(attachments === undefined ? {} : { userAttachments: attachments }),
  }, answerControl(question.messageId));
  if (outcome.ok) store.local((local) => withDraft(local, answerKey(question.messageId), ''));
  return outcome;
}

/** Additional instructions to the responsible: agent.instruct The target is the head of the mission.urgent For real, "immediately"; off without this field.*/
export async function sendInstruction(
  store: UiStore<unknown>, rootTaskId: TaskId, leadAgentId: string, text: string, urgent = false,
  attachments?: ReturnType<typeof readyAttachments>,
): Promise<CommandOutcome | undefined> {
  const body = text.trim();
  if (body === '') return undefined;
  const outcome = await store.send('agent.instruct', {
    agentId: leadAgentId as never, text: body, target: { taskId: rootTaskId }, ...(urgent ? { urgent: true } : {}),
    ...(attachments === undefined ? {} : { userAttachments: attachments }),
  }, instructControl(rootTaskId));
  if (outcome.ok) store.local((local) => withDraft(withDraft(local, instructKey(rootTaskId), ''), instructUrgentKey(rootTaskId), ''));
  return outcome;
}

export function ChatView({ formatTime }: { readonly formatTime: (at: EpochMs) => string }) {
  const store = useStore();
  const world = useStoreSelector((snapshot) => (isWorldState(snapshot.world) ? snapshot.world : undefined));
  const local = useStoreSelector((snapshot) => snapshot.local);
  const now = useStoreSelector((snapshot) => snapshot.now);
  const models = useStoreSelector((snapshot) => snapshot.models);
  const scope = useStoreSelector((snapshot) => snapshot.hello?.session.scope);
  const frozen = useCommandsFrozen();
  const [answerRows, setAnswerRows] = useState<Readonly<Record<string, readonly AttachmentRow[]>>>({});
  const [instructRows, setInstructRows] = useState<readonly AttachmentRow[]>([]);
  const root = world === undefined ? undefined : effectiveRoot(world, local.rootTaskId);
  const entries = useMemo(() => (world === undefined || root === undefined ? [] : selectChat(world, root)), [world, root]);
  const loadAttachment = useCallback((hash: string) => store.fetchBlob(hash), [store]);
  if (world === undefined) return null;
  // No rooting task in sight, or you ordered "new task": the input box is a new task sheet.
  const composing = root === undefined || local.drafts[NEW_TASK_OPEN] === '1';
  const rootTask = root === undefined ? undefined : world.tasks[root];
  const lead = rootTask?.root?.leadAgentId;
  const open = rootTask !== undefined && !ROOT_DONE.has(rootTask.status.value);
  const instruct = root === undefined ? { busy: false } : controlStatus(local, instructControl(root));
  const leadName = lead === undefined ? undefined : world.agents[lead]?.spec.value.name;
  // No default model, or default model, is not used: to give access to the "model" page in the settings (07 Section 11.1; that page is only available in desktop sessions).
  const setup = scope !== undefined && canUse(scope, 'catalog.providers') ? modelSetupHint(world, models) : undefined;
  const plan = root === undefined ? undefined : planOf(world, root);
  return (
    <section className="c-chat" data-test={TEST_IDS.chat}>
      <header className="c-chat__head">
        <h2>{T.title}</h2>
        {composing ? null : <button type="button" data-test={TEST_IDS.chatNewTask} onClick={() => { store.local((current) => withDraft(current, NEW_TASK_OPEN, '1')); }}>{T.newTask}</button>}
      </header>
      <ChatAgents />
      {setup === undefined ? null : (
        <p className="c-chat__setup" data-test={TEST_IDS.chatModelSetup}>
          {setup} <button type="button" data-test={TEST_IDS.chatModelSetupGo} onClick={() => { openModelSettings(store); }}>{T.goModelSettings}</button>
        </p>
      )}
      {rootTask === undefined ? null : <RootTaskHead task={rootTask} formatTime={formatTime} />}
      {plan === undefined ? null : <PlanCardConnected plan={plan} formatTime={formatTime} />}
      {entries.length === 0 ? <p className="c-chat__empty">{root === undefined ? T.noTask : T.empty}</p> : (
        <ChatList entries={entries} now={now} formatTime={formatTime} loadAttachment={loadAttachment}
          nameOf={(id) => (id === undefined ? undefined : world.agents[id]?.spec.value.name)}
          taskTitle={(id) => world.tasks[id]?.title}
          renderApproval={(state) => <ApprovalCardConnected state={state} world={world} now={now} local={local} store={store} formatTime={formatTime} />}
          renderAnswer={(message) => {
            const status = controlStatus(local, answerControl(message.messageId));
            return (
              <TextBox testId={TEST_IDS.answerBox} value={local.drafts[answerKey(message.messageId)] ?? ''} placeholder={T.answerPlaceholder} sendLabel={T.answerSend}
                busy={status.busy} frozen={frozen} {...(status.errorText === undefined ? {} : { errorText: status.errorText })}
                attachments={answerRows[message.messageId] ?? []}
                onPickFiles={(files) => {
                  // void: Uploaded success or failure on the attachment, without blocking input.
                  void uploadPicked(store, files, (update) => {
                    setAnswerRows((current) => ({ ...current, [message.messageId]: update(current[message.messageId] ?? []) }));
                  });
                }}
                onRemoveFile={(id) => {
                  setAnswerRows((current) => ({ ...current, [message.messageId]: withoutRow(current[message.messageId] ?? [], id) }));
                }}
                onChange={(next) => { store.local((current) => withDraft(current, answerKey(message.messageId), next)); }}
                // void: The expected failure of the command is pending It shows that the only thing to throw is a flaw, making it an unprocessed rejection.
                onSend={() => {
                  const rows = answerRows[message.messageId] ?? [];
                  // void: The expected failure of the command is pending It shows that the throw is just a flaw.
                  void sendAnswer(store, message, local.drafts[answerKey(message.messageId)] ?? '', readyAttachments(rows)).then((outcome) => {
                    if (outcome?.ok === true) setAnswerRows((current) => ({ ...current, [message.messageId]: [] }));
                  });
                }} />
            );
          }}
          onBasis={(seq) => { store.local((current) => ({ ...current, basis: { kind: 'entry', seqs: [seq] } })); }} />
      )}
      {composing ? (
        <div className="c-chat__compose">
          <p className="c-chat__to" data-test={TEST_IDS.chatTo}>
            <strong>{T.toNewTask}</strong>
            {root === undefined ? null : <button type="button" className="c-newtask__back" data-test={TEST_IDS.newTaskBack} onClick={() => { store.local((current) => withDraft(current, NEW_TASK_OPEN, '')); }}>{T.backToChat}</button>}
          </p>
          <NewTaskPane />
        </div>
      ) : root === undefined || !open || lead === undefined ? null : (
        <div className="c-chat__compose">
          <p className="c-chat__to" data-test={TEST_IDS.chatTo}>
            <strong>{T.toLead}</strong>
            {leadName === undefined ? null : <> {typeof leadName === 'string' ? leadName : <ModelTextView text={leadName} variant="inline" />}</>}
            <label className="c-chat__urgent" data-test={TEST_IDS.instructUrgent}>
              <input type="checkbox" checked={local.drafts[instructUrgentKey(root)] === '1'} onChange={(event) => {
                store.local((current) => withDraft(current, instructUrgentKey(root), event.target.checked ? '1' : ''));
              }} />
              {T.urgent}
              <span className="c-chat__urgent-note">{T.urgentMeans}</span>
            </label>
          </p>
          <TextBox testId={TEST_IDS.instructBox} value={local.drafts[instructKey(root)] ?? ''} placeholder={T.instructPlaceholder} sendLabel={T.instructSend}
            busy={instruct.busy} frozen={frozen} {...(instruct.errorText === undefined ? {} : { errorText: instruct.errorText })}
            attachments={instructRows}
            onPickFiles={(files) => {
              // void: Uploaded success or failure on the attachment, without blocking input.
              void uploadPicked(store, files, setInstructRows);
            }}
            onRemoveFile={(id) => { setInstructRows((rows) => withoutRow(rows, id)); }}
            onChange={(next) => { store.local((current) => withDraft(current, instructKey(root), next)); }}
            // void: Idem.
            onSend={() => {
              // void: The expected failure of the command is pending It shows that the throw is just a flaw.
              void sendInstruction(
                store, root, lead, local.drafts[instructKey(root)] ?? '', local.drafts[instructUrgentKey(root)] === '1', readyAttachments(instructRows),
              ).then((outcome) => { if (outcome?.ok === true) setInstructRows([]); });
            }} />
        </div>
      )}
    </section>
  );
}

export type { MessageId };
