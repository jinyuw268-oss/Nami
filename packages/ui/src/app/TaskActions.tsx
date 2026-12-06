// Intervention on sub-mission cards (07 Section 8.4, 6.4): Stop this mission or this one Agent Try again, cancel, reassign.
// Options already available for reassignment Agent, or create a new one in the box (name, post, model, layer). The last re-placed file is from tool.call_finished, do not roll back (04b Section 10.2.
// New Agent Maximum limit by service ceilingForNewAgent No, the interface doesn't count.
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

/** Reassignment dialogue box: list of documents, available Agent Or new.Agent I don't want to take the last one.*/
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

/** Stopping in progress; retrying and cancelling if wrong or stopped; reassignment of responsible persons.*/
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
    // It's not the same: if you can't get the list, you leave it empty. It's just a flaw.
    void store.taskFiles(from, card.taskId).then((next) => { if (live) setFiles(next); });
    return () => { live = false; };
  }, [open, from, store, card.taskId]);
  const stop = (run: () => Promise<unknown>): void => {
    // Different: Expected failure written in pending Lee, it's just a flaw.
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
