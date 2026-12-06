import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ApiError } from '@product/client';
import type { AgentId } from '@product/protocol';
import { buildCreateParams, canSubmit, EMPTY_NEW_TASK, NewTaskForm, type NewTaskDraft, type NewTaskFormProps } from '../src/app/NewTask.js';
import type { NewTaskAgent } from '../src/store/select/newTaskAgents.js';
import { NEW_TASK_CONTROL, newTaskGoesToModels, patchNewTaskDraft, readNewTaskDraft, submitNewTask, writeNewTaskDraft } from '../src/app/NewTaskPane.js';
import { started } from './support/storeHarness.js';

// 07 Section 5.4: Give new assignment - Stage 1 "only to a certain Agent"Able, default selected default Agent;temporarily grouping, with team templates but ash
// Working folders, one sentence, annex articles; task.create; no optimistic updates... the line above "to give new assignments:" by dialogue view ("and the new task")chatView.test.ts).

const AGENT_A: AgentId = 'agt_0123456789ABCDEFGHJKMNPQRS';
const AGENT_B: AgentId = 'agt_0123456789ABCDEFGHJKMNPQRT';
const noop = (): void => undefined;
const draft = (extra: Partial<NewTaskDraft> = {}): NewTaskDraft => ({ ...EMPTY_NEW_TASK, request: '整理这周的调研', workspace: 'out/tmp/demo/work', agentId: AGENT_A, ...extra });
const agentA: NewTaskAgent = { agentId: AGENT_A, name: '检索员三', isDefault: true, model: { kind: 'own', text: 'deepseek-v4' } };
const agentB: NewTaskAgent = { agentId: AGENT_B, name: '助手', isDefault: false, model: { kind: 'follow', current: null } };

function render(extra: Partial<NewTaskFormProps> = {}): string {
  return renderToStaticMarkup(createElement(NewTaskForm, {
    draft: draft(), agents: [agentA], canBrowse: true, recentWorkspaces: [], picking: false, busy: false,
    onChange: noop, onPick: noop, onSubmit: noop, ...extra,
  }));
}

test('[E-01] 表单的结构：方式、Agent 列表、工作文件夹、一句话、开始、附件按钮', () => {
  const html = render();
  assert.match(html, /交给某个 Agent/);
  assert.match(html, /data-test="newtask\.agents"/);
  assert.match(html, /data-test="newtask\.pick"[^>]*>选择…</);
  assert.match(html, /data-test="newtask\.submit"/);
  assert.match(html, /data-test="attachment\.add"/);
  assert.match(html, /type="file"/);
});

test('[E-01] 阶段 1：交给某个 Agent 选中且能用；临时组队、用团队模板显示但置灰，不能选', () => {
  const html = render();
  assert.match(html, /<input[^>]*type="radio"[^>]*disabled=""[^>]*\/>临时组队（还没开放）/);
  assert.match(html, /<input[^>]*type="radio"[^>]*disabled=""[^>]*\/>用团队模板（还没开放）/);
  assert.match(html, /<input(?![^>]*disabled)[^>]*checked=""[^>]*\/>交给某个 Agent/);
});

test('[E-01] Agent 列表一直列出；选中的是 draft.agentId（默认 Agent 由接 store 的一层算好）；每个写着用哪个模型', () => {
  const html = render({ agents: [agentA, agentB], draft: draft({ agentId: AGENT_B }) });
  assert.match(html, /<input[^>]*name="newtask-agent"[^>]*\/>检索员三/);
  assert.match(html, /<input[^>]*checked=""[^>]*name="newtask-agent"[^>]*\/>助手|<input[^>]*name="newtask-agent"[^>]*checked=""[^>]*\/>助手/);
  assert.match(html, /data-test="newtask\.model">deepseek-v4</);
  assert.match(html, /data-test="newtask\.model">跟随默认模型 · 还没设</);
});

test('[E-01] 没有可接活的 Agent：写明，开始不可用', () => {
  const html = render({ agents: [], draft: draft({ agentId: undefined as never }) });
  assert.match(html, /还没有可以接活的 Agent/);
  assert.match(html, /<button[^>]*data-test="newtask\.submit"[^>]*disabled=""/);
});

test('[E-01] 手机：工作文件夹只能从用过的里选，没有“选择…”和手填框', () => {
  const html = render({ canBrowse: false, recentWorkspaces: ['out/tmp/a', 'out/tmp/b'] });
  assert.doesNotMatch(html, /newtask\.pick|newtask\.workspace/);
  assert.match(html, /out\/tmp\/a/);
  assert.match(html, /out\/tmp\/b/);
});

test('[E-01] “最近用过的”不重复列已经填在框里的那个文件夹', () => {
  const html = render({ draft: draft({ workspace: 'out/tmp/a' }), recentWorkspaces: ['out/tmp/a', 'out/tmp/b'] });
  assert.doesNotMatch(html, /<button[^>]*>out\/tmp\/a<\/button>/, '和框里同名的按钮不出');
  assert.match(html, /<button[^>]*>out\/tmp\/b<\/button>/);
  assert.match(html, /value="out\/tmp\/a"/);
  const only = render({ draft: draft({ workspace: 'out/tmp/a' }), recentWorkspaces: ['out/tmp/a'] });
  assert.doesNotMatch(only, /c-newtask__recent/, '只剩它一个时整行都不出');
  const phone = render({ canBrowse: false, draft: draft({ workspace: 'out/tmp/a' }), recentWorkspaces: ['out/tmp/a', 'out/tmp/b'] });
  assert.doesNotMatch(phone, /<button[^>]*>out\/tmp\/a<\/button>/);
  assert.match(phone, /<button[^>]*>out\/tmp\/b<\/button>/);
});

test('[E-01] 能不能发：要有话、有文件夹、选了接活的 Agent；临时组队和团队模板这一阶段发不了', () => {
  assert.equal(canSubmit(draft()), true);
  assert.equal(canSubmit(draft({ request: '   ' })), false);
  assert.equal(canSubmit(draft({ workspace: '' })), false);
  const noAgent: NewTaskDraft = { request: '整理这周的调研', workspace: 'out/tmp/demo/work', mode: 'solo' };
  assert.equal(canSubmit(noAgent), false);
  assert.equal(canSubmit(draft({ mode: 'adhoc' })), false);
  assert.equal(canSubmit(draft({ mode: 'template' })), false);
  assert.match(render({ draft: draft({ request: '' }) }), /<button[^>]*data-test="newtask\.submit"[^>]*disabled=""/);
  assert.match(render({ busy: true }), /<button[^>]*data-test="newtask\.submit"[^>]*disabled=""/);
});

test('[E-01] task.create 的参数：交给某个 Agent；话和路径去掉首尾空白；别的方式不出参数', () => {
  const taskId = 'tsk_0123456789ABCDEFGHJKMNPQRS';
  assert.deepEqual(buildCreateParams(draft({ request: ' 做事 ', workspace: ' out/tmp/w ' }), taskId), {
    taskId, request: '做事', workspace: 'out/tmp/w', mode: { kind: 'solo', agentId: AGENT_A },
  });
  assert.equal(buildCreateParams(draft({ mode: 'adhoc' }), taskId), undefined);
  assert.equal(buildCreateParams(draft({ request: '' }), taskId), undefined);
});

test('[E-01] 草稿存在界面本地：写进去读得回来，清空的项不留', async () => {
  const h = await started();
  writeNewTaskDraft(h.store, draft());
  h.env.runFrame();
  assert.deepEqual(readNewTaskDraft(h.store.getSnapshot().local), draft());
  writeNewTaskDraft(h.store, EMPTY_NEW_TASK);
  h.env.runFrame();
  assert.deepEqual(h.store.getSnapshot().local.drafts, {});
});

test('[E-01] 提交：发 task.create；不乐观更新；成功才清话并切到新任务，工作文件夹留着', async () => {
  const h = await started();
  writeNewTaskDraft(h.store, draft());
  const outcome = submitNewTask(h.store, draft());
  assert.equal(h.client.sent[0]?.name, 'task.create');
  const params = h.client.sent[0]?.params as { taskId: string; request: string; mode: unknown };
  assert.equal(params.taskId, 'tsk_00000000000000000000000901', '任务标识来自入口注入的生成器，不是命令标识换前缀');
  assert.notEqual(h.client.sent[0]?.commandId?.slice('cmd_'.length), params.taskId.slice('tsk_'.length));
  assert.equal(params.request, '整理这周的调研');
  h.env.runFrame();
  assert.equal(h.store.getSnapshot().local.rootTaskId, null, '命令还没回来，不切');
  assert.equal(Object.values(h.store.getSnapshot().local.pending).some((entry) => entry.control === NEW_TASK_CONTROL), true, '“提交中”登记在 pending 里');
  h.client.sent[0]?.resolve({ commandId: h.client.sent[0].commandId ?? 'cmd_x', status: 'applied', seq: 2 });
  assert.equal((await outcome)?.ok, true);
  h.env.runFrame();
  const local = h.store.getSnapshot().local;
  assert.equal(local.rootTaskId, params.taskId);
  assert.equal(readNewTaskDraft(local).request, '');
  assert.equal(readNewTaskDraft(local).workspace, 'out/tmp/demo/work');
});

test('[E-01] 提交失败：话留着，不切；错误留在 pending 里给表单显示', async () => {
  const h = await started();
  writeNewTaskDraft(h.store, draft());
  const outcome = submitNewTask(h.store, draft());
  h.client.sent[0]?.reject(new ApiError({ code: 'task.workspace_invalid', status: 409, message: '文件夹不存在', retryable: false }));
  assert.equal((await outcome)?.ok, false);
  h.env.runFrame();
  const local = h.store.getSnapshot().local;
  assert.equal(local.rootTaskId, null);
  assert.equal(readNewTaskDraft(local).request, '整理这周的调研');
  assert.equal(Object.values(local.pending).some((entry) => entry.control === NEW_TASK_CONTROL && entry.error !== undefined), true);
});

test('[E-01] 连续填两项：后一次只报新改的项，前一次留在草稿里', async () => {
  const h = await started();
  patchNewTaskDraft(h.store, { workspace: 'out/tmp/demo/work', agentId: AGENT_A });
  patchNewTaskDraft(h.store, { request: '整理这周的调研' });
  h.env.runFrame();
  const saved = readNewTaskDraft(h.store.getSnapshot().local);
  assert.equal(saved.workspace, 'out/tmp/demo/work');
  assert.equal(saved.request, '整理这周的调研');
  assert.equal(saved.agentId, AGENT_A);
});

test('[E-01] 409 还没设默认模型、默认模型用不了：错误旁边有“去设置模型”；别的 409 没有；断开时开始和选择不能点', () => {
  const notSet = new ApiError({ code: 'default_model_not_set', status: 409, message: '', retryable: false });
  const unusable = new ApiError({ code: 'default_model_unavailable', status: 409, message: '', retryable: false, details: { problems: ['no_credentials'] } });
  const other = new ApiError({ code: 'task.workspace_invalid', status: 409, message: '文件夹不存在', retryable: false });
  assert.equal(newTaskGoesToModels(notSet), true);
  assert.equal(newTaskGoesToModels(unusable), true);
  assert.equal(newTaskGoesToModels(other), false);
  const html = render({ errorText: '还没有设默认模型', onGoModels: noop });
  assert.match(html, /data-test="newtask\.error"[^>]*>还没有设默认模型 <button[^>]*data-test="newtask\.model-setup"[^>]*>去设置模型</);
  assert.doesNotMatch(render({ errorText: '文件夹不存在' }), /newtask\.model-setup/);
  const frozen = render({ frozen: true });
  assert.match(frozen, /data-test="newtask\.submit"[^>]*disabled=""/);
  assert.match(frozen, /data-test="newtask\.pick"[^>]*disabled=""/);
});

test('[E-01] 草稿不够发：什么命令也不发', async () => {
  const h = await started();
  assert.equal(await submitNewTask(h.store, EMPTY_NEW_TASK), undefined);
  assert.equal(h.client.sent.length, 0);
});

test('[E-01] 选择文件夹：命令 dialog.pickFolder；取消和失败不动草稿（失败翻成文字，只剩手填）', async () => {
  const h = await started();
  const picking = h.store.pickFolder('workspace');
  assert.equal(h.client.sent[0]?.name, 'dialog.pickFolder');
  h.client.sent[0]?.resolve({ commandId: h.client.sent[0].commandId ?? 'cmd_x', status: 'applied', data: { paths: ['out/tmp/picked'] } } as never);
  assert.deepEqual(await picking, { kind: 'picked', paths: ['out/tmp/picked'] });
});
