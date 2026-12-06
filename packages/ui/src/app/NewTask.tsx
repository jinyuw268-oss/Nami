// New task input box (07 Section 5.4): Enter a state of the box, not full screen; the line above states "Who is given this sentence as a new task" by the dialogue view painting. Here are only forms: ways, work folders, one sentence, pure display.
// Stage 1 is "for one."Agent"Able, default selected default Agent; "Team Team" displays the team template but ash (the list of team templates will be taken later)team.list I'm not answering right now.
// Not done: Budget (optional). Annex Article under input box (Section 5.6, 07). The work folder on the mobile phone can only be selected from the used (Section 13.6, 07): no "option..." and hand-check boxes.
import type { AgentId, CommandMap, TaskId, UserAttachmentInput } from '@product/protocol';
import { AttachmentBar } from './AttachmentBar.js';
import { uploadsInProgress, type AttachmentRow } from './attachments.js';
import { ModelTextView } from '../text/ModelTextView.js';
import { modelText, type NewTaskAgent } from '../store/select/newTaskAgents.js';
import { TEST_IDS } from '../text/testIds.js';

export type NewTaskMode = 'adhoc' | 'template' | 'solo';
export interface NewTaskDraft { readonly request: string; readonly workspace: string; readonly mode: NewTaskMode; readonly agentId?: AgentId }
/** Stage 1 is "for one."Agent"It works; who takes care of it by default Agent Or the decision you chose.agentId Empty means default.*/
export const EMPTY_NEW_TASK: NewTaskDraft = Object.freeze({ request: '', workspace: '', mode: 'solo' });

export const NEW_TASK_TEXTS = Object.freeze({
  title: '交代新任务',
  modeAdhoc: '临时组队',
  modeTemplate: '用团队模板',
  modeSolo: '交给某个 Agent',
  later: '还没开放',
  pickAgent: '选一个 Agent',
  noAgent: '还没有可以接活的 Agent',
  folder: '工作文件夹',
  pick: '选择…',
  manual: '路径（手填）',
  recent: '最近用过的',
  request: '你要交代的事',
  submit: '开始',
  picking: '正在等你在系统的选择框里选…',
  goModels: '去设置模型',
});

export type CreateParams = CommandMap['task.create']['params'];

/** Can you send: If you want, if you have a folder, you pick the pick-up.Agent- Phase 1 - Temporary team and team template are still open.*/
export function canSubmit(draft: NewTaskDraft): boolean {
  if (draft.request.trim() === '' || draft.workspace.trim() === '') return false;
  return draft.mode === 'solo' && draft.agentId !== undefined;
}

export function buildCreateParams(draft: NewTaskDraft, taskId: TaskId, attachments?: readonly UserAttachmentInput[]): CreateParams | undefined {
  if (!canSubmit(draft)) return undefined;
  const base = { taskId, request: draft.request.trim(), workspace: draft.workspace.trim() };
  return {
    ...base, mode: { kind: 'solo', agentId: draft.agentId as AgentId },
    ...(attachments === undefined || attachments.length === 0 ? {} : { userAttachments: [...attachments] }),
  };
}

export interface NewTaskFormProps {
  readonly draft: NewTaskDraft;
  /** Candidates Agent (on board); draft.agentId It's already "by default."*/
  readonly agents: readonly NewTaskAgent[];
  /** Only desktop sessions can select folders and handfills; mobile phones can only be selected from used ones.*/
  readonly canBrowse: boolean;
  readonly recentWorkspaces: readonly string[];
  readonly picking: boolean;
  readonly busy: boolean;
  /** Disconnect with the service: Start, select folder to disable.*/
  readonly frozen?: boolean;
  readonly errorText?: string;
  /** 409 has not been set up, or the default model is not working: the "go set model" next to the error.*/
  readonly onGoModels?: () => void;
  /** Only those that have just been changed. Users merge with the current draft and avoid using the old draft to cover the other when they are filled in consecutively.*/
  readonly onChange: (patch: Partial<NewTaskDraft>) => void;
  readonly onPick: () => void;
  readonly onSubmit: () => void;
  readonly attachments?: readonly AttachmentRow[];
  readonly onPickFiles?: (files: readonly File[]) => void;
  readonly onRemoveFile?: (id: string) => void;
}

export function NewTaskForm(props: NewTaskFormProps) {
  const T = NEW_TASK_TEXTS;
  const { draft } = props;
  const set = (patch: Partial<NewTaskDraft>): void => { props.onChange(patch); };
  const rows = props.attachments ?? [];
  const waiting = uploadsInProgress(rows);
  // The one that has been filled in the box (or selected on the phone) is not listed again: two buttons with the same name appear to be duplicated.
  const others = props.recentWorkspaces.filter((path) => path !== draft.workspace);
  return (
    <form className="c-newtask" data-test={TEST_IDS.newTask} onSubmit={(event) => { event.preventDefault(); props.onSubmit(); }}>
      <fieldset className="c-newtask__modes">
        <label className="c-newtask__later"><input type="radio" name="newtask-mode" checked={false} disabled readOnly />{T.modeAdhoc}（{T.later}）</label>
        <label className="c-newtask__later"><input type="radio" name="newtask-mode" checked={false} disabled readOnly />{T.modeTemplate}（{T.later}）</label>
        <label><input type="radio" name="newtask-mode" checked readOnly />{T.modeSolo}</label>
      </fieldset>
      <div className="c-newtask__agents" data-test={TEST_IDS.newTaskAgents}>
        {props.agents.length === 0 ? <span>{T.noAgent}</span> : props.agents.map((agent) => (
          <label key={agent.agentId}>
            <input type="radio" name="newtask-agent" checked={draft.agentId === agent.agentId} onChange={() => { set({ agentId: agent.agentId }); }} />
            {typeof agent.name === 'string' ? agent.name : <ModelTextView text={agent.name} variant="inline" />}
            <small className="c-newtask__model" data-test={TEST_IDS.newTaskModel}>{modelText(agent.model)}</small>
          </label>
        ))}
      </div>
      <div className="c-newtask__folder">
        <span>{T.folder}</span>
        {props.canBrowse ? (
          <>
            <input type="text" aria-label={T.manual} value={draft.workspace} data-test={TEST_IDS.newTaskWorkspace} onChange={(event) => { set({ workspace: event.target.value }); }} />
            <button type="button" data-test={TEST_IDS.newTaskPick} disabled={props.picking || props.frozen === true} onClick={props.onPick}>{props.picking ? T.picking : T.pick}</button>
          </>
        ) : <span className="c-newtask__chosen">{draft.workspace === '' ? '—' : draft.workspace}</span>}
        {others.length === 0 ? null : (
          <ul className="c-newtask__recent" aria-label={T.recent}>
            {others.map((path) => (
              <li key={path}><button type="button" onClick={() => { set({ workspace: path }); }}>{path}</button></li>
            ))}
          </ul>
        )}
      </div>
      <label className="c-newtask__request">
        {T.request}
        <textarea value={draft.request} rows={4} data-test={TEST_IDS.newTaskRequest} onChange={(event) => { set({ request: event.target.value }); }} />
      </label>
      <AttachmentBar rows={rows} disabled={props.frozen === true} onPick={(files) => { props.onPickFiles?.(files); }} onRemove={(id) => { props.onRemoveFile?.(id); }} />
      <div className="c-newtask__foot">
        <button type="submit" data-test={TEST_IDS.newTaskSubmit} disabled={props.busy || props.frozen === true || waiting || !canSubmit(draft)}>{T.submit}</button>
      </div>
      {props.errorText === undefined ? null : (
        <p className="c-newtask__error" role="alert" data-test={TEST_IDS.newTaskError}>
          {props.errorText}
          {props.onGoModels === undefined ? null : <> <button type="button" data-test={TEST_IDS.newTaskModelSetup} onClick={props.onGoModels}>{T.goModels}</button></>}
        </p>
      )}
    </form>
  );
}
