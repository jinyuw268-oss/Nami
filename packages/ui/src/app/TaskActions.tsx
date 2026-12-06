// 子任务卡片上的介入（07 第 8.4、6.4 节）：停止这一个任务或这一个 Agent、重试、取消、改派。
// 改派可选已有 Agent，或在框里新建（名字、岗位、模型、层）。上一任改过的文件来自 tool.call_finished，不回滚（04b 第 10.2 节）。
// 新 Agent 的上限由服务端 ceilingForNewAgent 算，界面不算。
import { useEffect, useState } from 'react';
import type { AgentId, CommandMap, Layer, ModelRef, TaskId, TextField } from '@product/protocol';
import { useStore, useStoreSelector } from '../store/react.js';
import type { ChangedFile } from '../store/select/reassignFiles.js';
import { FILE_OP_TEXT } from '../store/select/reassignFiles.js';
import type { TaskCardModel } from '../store/select/taskBoard.js';
import type { UiStore } from '../store/store.js';
import { TASK_TEXTS as T } from '../text/task.js';
import { TEST_IDS } from '../text/testIds.js';

const ACTIVE: ReadonlySet<TaskCardModel['status']> = new Set(['pending', 'ready', 'running']);
const RETRYABLE: ReadonlySet<TaskCardModel['status']> = new Set(['failed', 'stopped']);
const LAYERS: readonly Layer[] = ['fs', 'browser', 'desktop'];
const LAYER_TEXT: Readonly<Record<Layer, string>> = { fs: T.layerFs, browser: T.layerBrowser, desktop: T.layerDesktop };

export interface ReassignAgent { readonly id: AgentId; readonly name: TextField }
export interface ReassignModel { readonly ref: ModelRef; readonly displayName: string }
type ReassignTo = CommandMap['task.reassign']['params']['to'];

function nameOf(name: TextField, fallback: string): string {
  return typeof name === 'string' ? name : fallback;
}

function modelKey(ref: ModelRef): string {
  return `${ref.providerId}\t${ref.modelId}`;
}

export function stopOneTask(store: UiStore<unknown>, taskId: TaskId): Promise<unknown> {
  return store.send('intervention.stop', { target: { kind: 'task', taskId } }, `task.stop.one.${taskId}`);
}

export function stopOneAgent(store: UiStore<unknown>, agentId: AgentId, rootTaskId: TaskId): Promise<unknown> {
  return store.send('intervention.stop', { target: { kind: 'agent', agentId, rootTaskId } }, `task.stop.agent.${agentId}`);
}

export function retryTask(store: UiStore<unknown>, taskId: TaskId): Promise<unknown> {
  return store.send('task.retry', { taskId }, `task.retry.${taskId}`);
}

export function cancelTask(store: UiStore<unknown>, taskId: TaskId): Promise<unknown> {
  return store.send('task.cancel', { taskId }, `task.cancel.${taskId}`);
}

export function reassignTask(
  store: UiStore<unknown>, taskId: TaskId, fromAgentId: AgentId, to: ReassignTo, carryOver: 'evidence' | 'none',
): Promise<unknown> {
  return store.send('task.reassign', { taskId, fromAgentId, to, carryOver }, `task.reassign.${taskId}`);
}

/** 改派对话框：文件清单、已有 Agent 或新 Agent、带不带上一任的情况。 */
export function ReassignForm({ taskId, agents, files, models, onSubmit, onClose }: {
  readonly taskId: TaskId; readonly agents: readonly ReassignAgent[]; readonly files: readonly ChangedFile[];
  readonly models: readonly ReassignModel[];
  readonly onSubmit: (to: ReassignTo, carryOver: 'evidence' | 'none') => void; readonly onClose: () => void;
}) {
  const [carry, setCarry] = useState<'evidence' | 'none'>('evidence');
  const [mode, setMode] = useState<'existing' | 'new'>('existing');
  const [to, setTo] = useState('');
  const [name, setName] = useState('');
  const [title, setTitle] = useState('');
  const [duties, setDuties] = useState('');
  const [model, setModel] = useState('');
  const [layers, setLayers] = useState<readonly Layer[]>(['fs']);
  const picked = models.find((item) => modelKey(item.ref) === model);
  const newReady = name.trim() !== '' && title.trim() !== '' && duties.trim() !== '' && picked !== undefined && layers.length > 0;
  const ready = mode === 'existing' ? to !== '' : newReady;
  return (
    <form className="c-task-reassign" data-test={TEST_IDS.taskReassignDialog} onClick={(event) => { event.stopPropagation(); }} onSubmit={(event) => {
      event.preventDefault();
      if (mode === 'existing') {
        const target = agents.find((agent) => agent.id === to);
        if (target === undefined) return;
        onSubmit(target.id, carry);
        return;
      }
      if (picked === undefined || !newReady) return;
      onSubmit({ name: name.trim(), role: { title: title.trim(), duties: duties.trim() }, modelRef: picked.ref, layers: [...layers] }, carry);
    }}>
      <p>{T.filesStay}</p>
      <ul data-test={TEST_IDS.taskReassignFiles}>
        {files.map((file) => <li key={file.path} data-test={TEST_IDS.taskReassignFile} data-path={file.path} data-op={file.op}>{FILE_OP_TEXT[file.op]} {file.path}</li>)}
      </ul>
      <label><input type="radio" name={`who-${taskId}`} checked={mode === 'existing'} onChange={() => { setMode('existing'); }} />{T.existingAgent}</label>
      <label><input type="radio" name={`who-${taskId}`} checked={mode === 'new'} data-test={TEST_IDS.taskReassignNew} onChange={() => { setMode('new'); }} />{T.newAgent}</label>
      <label><input type="radio" name={`carry-${taskId}`} checked={carry === 'evidence'} data-test={TEST_IDS.taskReassignCarry} onChange={() => { setCarry('evidence'); }} />{T.carryEvidence}</label>
      <label><input type="radio" name={`carry-${taskId}`} checked={carry === 'none'} data-test={TEST_IDS.taskReassignNone} onChange={() => { setCarry('none'); }} />{T.carryNone}</label>
      <select data-test={TEST_IDS.taskReassignTarget} value={to} onChange={(event) => { setTo(event.target.value); setMode('existing'); }}>
        <option value="">{T.pickAgent}</option>
        {agents.map((agent) => <option key={agent.id} value={agent.id}>{nameOf(agent.name, agent.id)}</option>)}
      </select>
      <label>{T.agentName}<input data-test={TEST_IDS.taskReassignName} value={name} onChange={(event) => { setName(event.target.value); }} /></label>
      <label>{T.roleTitle}<input data-test={TEST_IDS.taskReassignRole} value={title} onChange={(event) => { setTitle(event.target.value); }} /></label>
      <label>{T.roleDuties}<input data-test={TEST_IDS.taskReassignDuties} value={duties} onChange={(event) => { setDuties(event.target.value); }} /></label>
      <select data-test={TEST_IDS.taskReassignModel} value={model} onChange={(event) => { setModel(event.target.value); }}>
        <option value="">{T.pickModel}</option>
        {models.map((item) => <option key={modelKey(item.ref)} value={modelKey(item.ref)}>{item.displayName}</option>)}
      </select>
      {LAYERS.map((layer) => (
        <label key={layer}><input type="checkbox" checked={layers.includes(layer)} onChange={() => { setLayers(layers.includes(layer) ? layers.filter((item) => item !== layer) : [...layers, layer]); }} />{LAYER_TEXT[layer]}</label>
      ))}
      <button type="submit" data-test={TEST_IDS.taskReassignConfirm} disabled={!ready}>{T.reassignConfirm}</button>
      <button type="button" data-test={TEST_IDS.taskReassignClose} onClick={onClose}>{T.reassignClose}</button>
    </form>
  );
}

/** 进行中的能停；出错或已停下的能重试、取消；有负责人的能改派。 */
export function CardActions({ card, rootTaskId, agents }: {
  readonly card: TaskCardModel; readonly rootTaskId: TaskId; readonly agents: readonly ReassignAgent[];
}) {
  const store = useStore();
  const models = useStoreSelector((snapshot) => snapshot.models.map((model) => ({ ref: model.ref, displayName: model.displayName })));
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<readonly ChangedFile[]>([]);
  const from = card.assignee?.kind === 'agent' ? card.assignee.fallback : undefined;
  const others = from === undefined ? [] : agents.filter((agent) => agent.id !== from);
  useEffect(() => {
    if (!open || from === undefined) return undefined;
    let live = true;
    // 不等：清单取不到就留空，抛出来的只会是缺陷。
    void store.taskFiles(from, card.taskId).then((next) => { if (live) setFiles(next); });
    return () => { live = false; };
  }, [open, from, store, card.taskId]);
  const stop = (run: () => Promise<unknown>): void => {
    // 不等：预期失败写在 pending 里，抛出来的只会是缺陷。
    void run();
  };
  return (
    <div className="c-task-actions">
      {ACTIVE.has(card.status) ? <button type="button" data-test={TEST_IDS.taskCardStop} onClick={(event) => { event.stopPropagation(); stop(() => stopOneTask(store, card.taskId)); }}>{T.stopTask}</button> : null}
      {ACTIVE.has(card.status) && from !== undefined ? <button type="button" data-test={TEST_IDS.taskCardStopAgent} onClick={(event) => { event.stopPropagation(); stop(() => stopOneAgent(store, from, rootTaskId)); }}>{T.stopAgent}</button> : null}
      {RETRYABLE.has(card.status) ? <button type="button" data-test={TEST_IDS.taskCardRetry} onClick={(event) => { event.stopPropagation(); stop(() => retryTask(store, card.taskId)); }}>{T.retry}</button> : null}
      {RETRYABLE.has(card.status) ? <button type="button" data-test={TEST_IDS.taskCardCancel} onClick={(event) => { event.stopPropagation(); stop(() => cancelTask(store, card.taskId)); }}>{T.cancelTask}</button> : null}
      {from === undefined || card.status === 'completed' || card.status === 'cancelled' ? null : (
        <button type="button" data-test={TEST_IDS.taskCardReassign} onClick={(event) => { event.stopPropagation(); setFiles([]); setOpen(true); }}>{T.reassign}</button>
      )}
      {!open || from === undefined ? null : (
        <ReassignForm taskId={card.taskId} agents={others} files={files} models={models} onClose={() => { setOpen(false); }}
          onSubmit={(to, carry) => { stop(() => reassignTask(store, card.taskId, from, to, carry)); setOpen(false); }} />
      )}
    </div>
  );
}
