// 对话视图接 store（07 第 5.2、5.4 节）：任务的标题行（状态和“继续”“停止”），当前根任务的工作日志，审批卡片嵌在所属工具调用下面，Agent 的提问带回答框
// 底下是输入框，上面一行写明这句话发给谁、作为什么（07 第 5.4 节）：任务还在进行时是“给主管的补充指示”，旁边“立即”开关；没有根任务或点了“新任务”时是“交代新任务”，
// 输入框变成新任务表单（NewTaskPane），对话仍留在上面，不整屏替换。回答发 message.send（带 inReplyTo），补充指示发 agent.instruct；都不做乐观更新。
// “立即”默认关。打开才带上已有的 urgent（04 第 4.3 节）；进行中的模型调用由运行时取消，界面不另做一套取消。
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
/** 还没发出的“立即”：跟指示草稿放在一起，不给本地状态加字段（07 第 2.3 节）。 */
export const instructUrgentKey = (taskId: string): string => `instruct-urgent:${taskId}`;
const answerKey = (messageId: string): string => `answer:${messageId}`;
const instructKey = (taskId: string): string => `instruct:${taskId}`;

/** 回答 Agent 的提问：message.send，带 inReplyTo；成功丢掉草稿。 */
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

/** 给负责人的补充指示：agent.instruct，目标是根任务的负责人。urgent 为真才带上“立即”；关掉时不带这个字段。 */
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
  // 没有正在看的根任务，或你点了“新任务”：输入框是新任务表单。
  const composing = root === undefined || local.drafts[NEW_TASK_OPEN] === '1';
  const rootTask = root === undefined ? undefined : world.tasks[root];
  const lead = rootTask?.root?.leadAgentId;
  const open = rootTask !== undefined && !ROOT_DONE.has(rootTask.status.value);
  const instruct = root === undefined ? { busy: false } : controlStatus(local, instructControl(root));
  const leadName = lead === undefined ? undefined : world.agents[lead]?.spec.value.name;
  // 没设默认模型、或默认模型用不了：给去设置里“模型”一页的入口（07 第 11.1 节；那一页只在桌面会话里有）。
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
                  // void：上传的成败写在附件条上，不挡住输入。
                  void uploadPicked(store, files, (update) => {
                    setAnswerRows((current) => ({ ...current, [message.messageId]: update(current[message.messageId] ?? []) }));
                  });
                }}
                onRemoveFile={(id) => {
                  setAnswerRows((current) => ({ ...current, [message.messageId]: withoutRow(current[message.messageId] ?? [], id) }));
                }}
                onChange={(next) => { store.local((current) => withDraft(current, answerKey(message.messageId), next)); }}
                // void：命令的预期失败在 pending 里显示，抛出来的只会是缺陷，让它成为未处理的拒绝。
                onSend={() => {
                  const rows = answerRows[message.messageId] ?? [];
                  // void：命令的预期失败在 pending 里显示，抛出来的只会是缺陷。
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
              // void：上传的成败写在附件条上，不挡住输入。
              void uploadPicked(store, files, setInstructRows);
            }}
            onRemoveFile={(id) => { setInstructRows((rows) => withoutRow(rows, id)); }}
            onChange={(next) => { store.local((current) => withDraft(current, instructKey(root), next)); }}
            // void：同上。
            onSend={() => {
              // void：命令的预期失败在 pending 里显示，抛出来的只会是缺陷。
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
