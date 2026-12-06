// New Task Input Box store (07 Section 5.4): a state of input box, with a dialogue view at the bottom (no root task being looked at, or when you have ordered a "new task"), without full screen. If entered and selects the local interface, there is a local interface.drafts (Renewing still in place)
// Let's go.task.create No optimistic updates; clear that sentence when it's successful and cut to a new assignment. "Selection..."store.pickFolder And the only thing that fails is hand-filled.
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
/** You have a "new mission" on the dialogue view: a local switch, a successful mission or a "return to dialogue" off.*/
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

/** The form only changes at once and then merges with the current draft and then writes again. When you fill in two consecutive entries, the last one that doesn't render the original one will be covered.*/
export function patchNewTaskDraft(store: UiStore<unknown>, patch: Partial<NewTaskDraft>): void {
  store.local((local) => draftWritten(local, { ...readNewTaskDraft(local), ...patch }));
}

/** Let's go.task.create;success: clear that sentence and cut it to a new mission; failure: stay pending Lee, the form is wrong. The draft is not enough.*/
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

/** When the new task was rejected as "not having a default model" or "not using a default model", the error was next to "to set the model". Other errors were not made.*/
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
  // Default the last used job folder without filling in it (%1)N-14); filled in as indicated.
  const recent = recentWorkspaces(world);
  const stored = readNewTaskDraft(local);
  // He's a live worker.Agent Use default if you have not chosen (or if you have chosen someone who is no longer in service)Agent.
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
        // void: Uploaded success or failure on the attachment, without blocking input.
        void uploadPicked(store, files, setAttachments);
      }}
      onRemoveFile={(id) => { setAttachments((rows) => withoutRow(rows, id)); }}
      onChange={(patch) => { patchNewTaskDraft(store, patch); }}
      onPick={() => {
        setPicking(true);
        setPickText(undefined);
        // void: pickFolder Dealing with the expected failure, throwing it out is only a flaw, making it an unprocessed rejection.
        void store.pickFolder('workspace').then((outcome) => {
          if (outcome.kind === 'picked' && outcome.paths[0] !== undefined) writeNewTaskDraft(store, { ...draft, workspace: outcome.paths[0] });
          if (outcome.kind === 'failed') setPickText(outcome.text);
        }).finally(() => { setPicking(false); });
      }}
      // void: The expected failure of the command is pending It shows that the throw is just a flaw.
      onSubmit={() => {
        // void: The expected failure of the command is pending It shows that the throw is just a flaw.
        void submitNewTask(store, draft, readyAttachments(attachments)).then((outcome) => {
          if (outcome?.ok === true) setAttachments([]);
        });
      }} />
  );
}
