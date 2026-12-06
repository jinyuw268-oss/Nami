// 新任务输入框（07 第 5.4 节）：输入框的一种状态，不占整屏；上面那一行写明“这句话作为新任务交给谁”由对话视图画。这里只有表单：方式、工作文件夹、一句话。纯展示。
// 阶段 1 只有“交给某个 Agent”能用，默认选默认 Agent；“临时组队”“用团队模板”显示但置灰（团队模板的列表以后也要取 team.list，现在不接）。
// 没做：预算（可选）。附件条在输入框下（07 第 5.6 节）。手机上工作文件夹只能从用过的里选（07 第 13.6 节）：不给“选择…”和手填框。
import type { AgentId, CommandMap, TaskId, UserAttachmentInput } from '@product/protocol';
import { AttachmentBar } from './AttachmentBar.js';
import { uploadsInProgress, type AttachmentRow } from './attachments.js';
import { ModelTextView } from '../text/ModelTextView.js';
import { modelText, type NewTaskAgent } from '../store/select/newTaskAgents.js';
import { TEST_IDS } from '../text/testIds.js';

export type NewTaskMode = 'adhoc' | 'template' | 'solo';
export interface NewTaskDraft { readonly request: string; readonly workspace: string; readonly mode: NewTaskMode; readonly agentId?: AgentId }
/** 阶段 1 只有“交给某个 Agent”能用；谁接活由默认 Agent 或你选的那个决定（草稿里 agentId 空着表示用默认的）。 */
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

/** 能不能发：要有话、有文件夹、选了接活的 Agent；阶段 1 临时组队和团队模板都还没放开。 */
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
  /** 候选的 Agent（在职的）；draft.agentId 已经是“用默认的”算出来的结果。 */
  readonly agents: readonly NewTaskAgent[];
  /** 只有桌面会话能选文件夹和手填；手机只能从用过的里选。 */
  readonly canBrowse: boolean;
  readonly recentWorkspaces: readonly string[];
  readonly picking: boolean;
  readonly busy: boolean;
  /** 与本机服务断开：开始、选择文件夹停用。 */
  readonly frozen?: boolean;
  readonly errorText?: string;
  /** 409 还没设默认模型、或默认模型用不了：错误旁边的“去设置模型”。 */
  readonly onGoModels?: () => void;
  /** 只交刚改的那几项。使用方按当前草稿合并，避免连续填写时用旧草稿盖掉另一项。 */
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
  // 已经填在框里（或手机上已选中）的那个不再列一遍：同名的两个按钮看着像重复。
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
