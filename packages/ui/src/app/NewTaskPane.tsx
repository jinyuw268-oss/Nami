// 新任务输入框接 store（07 第 5.4 节）：输入框的一种状态，由对话视图放在底部（没有正在看的根任务，或你点了“新任务”时），不占整屏。输入的话和选择存在界面本地的 drafts 里（刷新还在）；
// 发 task.create，不做乐观更新；成功后清掉那句话，并切到新任务。“选择…”经 store.pickFolder，失败（含单独运行时的 409）就只剩手填。
import { useState } from 'react';
import type { AgentId, TaskId } from '@product/protocol';
import { canUse } from '../store/permissions.js';
import { withDraft, type LocalUiState } from '../store/local.js';
import { useStore, useStoreSelector } from '../store/react.js';
import { isWorldState } from '../store/select/approvals.js';
import { defaultAgentId, selectNewTaskAgents } from '../store/select/newTaskAgents.js';
import { recentWorkspaces } from '../store/select/workspaces.js';
import type { CommandOutcome, UiStore } from '../store/store.js';
import { describeError } from '../text/errors.js';
import { useCommandsFrozen } from './frozen.js';
import { openModelSettings } from './ModelSettings.js';
import { readyAttachments, uploadPicked, withoutRow, type AttachmentRow } from './attachments.js';
import { buildCreateParams, EMPTY_NEW_TASK, NewTaskForm, type NewTaskDraft } from './NewTask.js';

export const NEW_TASK_CONTROL = 'newtask.submit';
/** 你在对话视图点了“新任务”：本地的一个开关，成功建出任务或点“返回对话”就关。 */
export const NEW_TASK_OPEN = 'newtask:open';
const K = { request: 'newtask:request', workspace: 'newtask:workspace', agent: 'newtask:agent' } as const;

export function readNewTaskDraft(local: LocalUiState): NewTaskDraft {
  const agent = local.drafts[K.agent];
  return {
    request: local.drafts[K.request] ?? '', workspace: local.drafts[K.workspace] ?? '', mode: EMPTY_NEW_TASK.mode,
    ...(agent === undefined ? {} : { agentId: agent as AgentId }),
  };
}

function draftWritten(local: LocalUiState, draft: NewTaskDraft): LocalUiState {
  let next = withDraft(local, K.request, draft.request);
  next = withDraft(next, K.workspace, draft.workspace);
  return withDraft(next, K.agent, draft.agentId ?? '');
}

export function writeNewTaskDraft(store: UiStore<unknown>, draft: NewTaskDraft): void {
  store.local((local) => draftWritten(local, draft));
}

/** 表单一次只报改了的项，和当前草稿合并后再写。连续填两项时，后一次不会拿渲染时的旧草稿把前一次盖掉。 */
export function patchNewTaskDraft(store: UiStore<unknown>, patch: Partial<NewTaskDraft>): void {
  store.local((local) => draftWritten(local, { ...readNewTaskDraft(local), ...patch }));
}

/** 发 task.create；成功：清掉那句话、切到新任务；失败：留在 pending 里，表单写错误。草稿不够发就什么也不做。 */
export async function submitNewTask(
  store: UiStore<unknown>, draft: NewTaskDraft, attachments?: ReturnType<typeof readyAttachments>,
): Promise<CommandOutcome | undefined> {
  const taskId: TaskId = store.newTaskId();
  const params = buildCreateParams(draft, taskId, attachments);
  if (params === undefined) return undefined;
  const outcome = await store.send('task.create', params, NEW_TASK_CONTROL);
  if (outcome.ok) {
    store.local((local) => ({ ...withDraft(withDraft(local, K.request, ''), NEW_TASK_OPEN, ''), rootTaskId: taskId }));
  }
  return outcome;
}

/** 新任务被 409 拒成“还没设默认模型”或“默认模型用不了”时，错误旁边给“去设置模型”（07 第 3.3 节）。别的错误没有这个去处。 */
export function newTaskGoesToModels(error: Parameters<typeof describeError>[0]): boolean {
  const next = describeError(error).next;
  return next === 'set_default_model' || next === 'model_settings';
}

export function NewTaskPane() {
  const store = useStore();
  const world = useStoreSelector((snapshot) => (isWorldState(snapshot.world) ? snapshot.world : undefined));
  const local = useStoreSelector((snapshot) => snapshot.local);
  const scope = useStoreSelector((snapshot) => snapshot.hello?.session.scope);
  const models = useStoreSelector((snapshot) => snapshot.models);
  const [picking, setPicking] = useState(false);
  const [pickText, setPickText] = useState<string | undefined>(undefined);
  const [attachments, setAttachments] = useState<readonly AttachmentRow[]>([]);
  const frozen = useCommandsFrozen();
  if (world === undefined) return null;
  // 工作文件夹没填过就默认最近用的那个（N-14）；填了的以填的为准。
  const recent = recentWorkspaces(world);
  const stored = readNewTaskDraft(local);
  // 接活的 Agent 没选过（或选的那个已经不在职）就用默认 Agent。
  const agents = selectNewTaskAgents(world, models);
  const chosen = stored.agentId !== undefined && agents.some((agent) => agent.agentId === stored.agentId) ? stored.agentId : defaultAgentId(agents);
  const draft: NewTaskDraft = {
    request: stored.request, mode: stored.mode, workspace: stored.workspace === '' && recent[0] !== undefined ? recent[0] : stored.workspace,
    ...(chosen === undefined ? {} : { agentId: chosen }),
  };
  let busy = false;
  let errorText: string | undefined;
  let goModels = false;
  for (const entry of Object.values(local.pending)) {
    if (entry.control !== NEW_TASK_CONTROL) continue;
    if (entry.error === undefined) busy = true;
    else {
      errorText = describeError(entry.error).text;
      goModels = newTaskGoesToModels(entry.error);
    }
  }
  const shownError = errorText ?? pickText;
  return (
    <NewTaskForm draft={draft} agents={agents} canBrowse={scope !== undefined && canUse(scope, 'dialog.pickFolder')} recentWorkspaces={recent}
      picking={picking} busy={busy} frozen={frozen} {...(shownError === undefined ? {} : { errorText: shownError })}
      {...(goModels ? { onGoModels: () => { openModelSettings(store); } } : {})}
      attachments={attachments}
      onPickFiles={(files) => {
        // void：上传的成败写在附件条上，不挡住输入。
        void uploadPicked(store, files, setAttachments);
      }}
      onRemoveFile={(id) => { setAttachments((rows) => withoutRow(rows, id)); }}
      onChange={(patch) => { patchNewTaskDraft(store, patch); }}
      onPick={() => {
        setPicking(true);
        setPickText(undefined);
        // void：pickFolder 自己处理预期失败（翻成文字），抛出来的只会是缺陷，让它成为未处理的拒绝。
        void store.pickFolder('workspace').then((outcome) => {
          if (outcome.kind === 'picked' && outcome.paths[0] !== undefined) writeNewTaskDraft(store, { ...draft, workspace: outcome.paths[0] });
          if (outcome.kind === 'failed') setPickText(outcome.text);
        }).finally(() => { setPicking(false); });
      }}
      // void：命令的预期失败在 pending 里显示，抛出来的只会是缺陷。
      onSubmit={() => {
        // void：命令的预期失败在 pending 里显示，抛出来的只会是缺陷。
        void submitNewTask(store, draft, readyAttachments(attachments)).then((outcome) => {
          if (outcome?.ok === true) setAttachments([]);
        });
      }} />
  );
}
