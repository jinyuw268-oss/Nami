// Job View (07 Section 6.1 to 6.3): Row-in sub-task card in the root job frame, followed by a connected connection.
// Visualization tokens.css The variable, not here to determine colour and size; the stand-up and scene view is not in this block (phase 3). Locking image not redrawing.
import { useEffect, useState } from 'react';
import { ApiError } from '@product/client';
import type { EpochMs, EventEnvelope, TextField } from '@product/protocol';
import type { MessageState, TaskState, WorldState } from '@product/projection';
import { deriveDisplay } from '@product/projection';
import { useStore, useStoreSelector } from '../store/react.js';
import { isWorldState } from '../store/select/approvals.js';
import { effectiveRoot } from '../store/select/chat.js';
import { rootPhase } from '../store/select/rootTask.js';
import { leadMarks, type LeadMark } from '../store/select/leadMarks.js';
import { planOf, readPlanFacts } from '../store/select/planCard.js';
import { taskArtifacts, type TaskArtifact } from '../store/select/taskArtifacts.js';
import { taskTiming } from '../store/select/taskTiming.js';
import { agentMessages, leadRevisionCount, usageLine } from '../store/select/taskMeta.js';
import { taskBoard, type HandoffEdgeModel, type PartyRef, type PlannedCardModel } from '../store/select/taskBoard.js';
import { formatElapsed } from '../text/format.js';
import { ModelTextView } from '../text/ModelTextView.js';
import { CARD_STATUS, TASK_BOARD_TEXTS as T, TASK_TEXTS, phaseText } from '../text/task.js';
import { TEST_IDS } from '../text/testIds.js';
import { TaskTimeline } from './TaskTimeline.js';
import { CardActions } from './TaskActions.js';
import { controlStatus } from './controlStatus.js';
import { useCommandsFrozen } from './frozen.js';
import { TaskControlsConnected, pauseControl, pauseRoot, resumeControl, resumeRoot } from './TaskControls.js';

function Text({ value }: { readonly value: TextField }) {
  return typeof value === 'string' ? <>{value}</> : <ModelTextView text={value} variant="inline" />;
}

function Party({ party }: { readonly party: PartyRef }) {
  return party.kind === 'user' ? <>{T.you}</> : <Text value={party.name} />;
}

function MessageLine({ message, world }: { readonly message: MessageState; readonly world: WorldState }) {
  if (message.from.kind !== 'agent' || message.to.kind !== 'agent') return null;
  const from = world.agents[message.from.agentId]?.spec.value.name ?? message.from.agentId;
  const to = world.agents[message.to.agentId]?.spec.value.name ?? message.to.agentId;
  const tag = message.kind === 'question' ? T.ask : message.inReplyTo !== undefined ? T.answer : undefined;
  return (
    <li data-test={TEST_IDS.taskMessage}>
      <Text value={from} />{' → '}<Text value={to} />
      {tag === undefined ? null : ` ${tag}`}
      {'：'}<Text value={message.summary} />
    </li>
  );
}

function EdgeLabel({ edge }: { readonly edge: HandoffEdgeModel }) {
  const first = edge.outputNames[0];
  return (
    <>
      <Party party={edge.from} />{' → '}<Party party={edge.to} />
      {first === undefined ? null : <>{' '}<Text value={first} />{edge.artifactIds.length > 1 ? T.moreOutputs(edge.artifactIds.length) : null}</>}
    </>
  );
}

function TimingLine({ taskId, events, now, open }: {
  readonly taskId: string; readonly events: readonly EventEnvelope[]; readonly now: number; readonly open: boolean;
}) {
  const timing = taskTiming(taskId, events, now, open);
  const [detail, setDetail] = useState(false);
  if (!timing.started) return null;
  return (
    <p className="c-task-card__meta" data-test={TEST_IDS.taskTiming}>
      {`用时 ${formatElapsed(timing.totalMs)} `}
      <button type="button" onClick={(event) => { event.stopPropagation(); setDetail(!detail); }}>{detail ? '收起' : '展开'}</button>
      {!detail ? null : <span data-test={TEST_IDS.taskTimingDetail}>{` 等批准 ${formatElapsed(timing.approvalMs)} · 等别人 ${formatElapsed(timing.waitingMs)} · 执行工具 ${formatElapsed(timing.toolMs)}`}</span>}
    </p>
  );
}

function ArtifactLine({ artifact }: { readonly artifact: TaskArtifact }) {
  const store = useStore();
  const [body, setBody] = useState<string | undefined>();
  return (
    <p className="c-task-card__meta">
      <button type="button" data-test={TEST_IDS.taskArtifact} data-artifact={artifact.artifactId} onClick={(event) => {
        event.stopPropagation();
        if (artifact.blob === undefined) { setBody(''); return; }
        // It's not: if you can't read it, you can't leave a copy. It's just a flaw.
        void store.readBlob(artifact.blob.hash).then((text) => { setBody(text ?? ''); });
      }}><Text value={artifact.name} /></button>
      {artifact.blob?.containsSecret === true ? <span data-test={TEST_IDS.taskArtifactSecret}> 含密钥</span> : null}
      {body === undefined ? null : <span data-test={TEST_IDS.taskArtifactBody}>{body === '' ? ' 没有留副本' : ` ${body}`}</span>}
    </p>
  );
}

function badgeText(mark: LeadMark): string {
  if (mark.kind === 'added') return T.leadAdded(mark.revision);
  if (mark.kind === 'removed') return T.leadRemoved(mark.revision);
  return T.leadChanged(mark.revision);
}

function LeadBadge({ mark, open, onToggle }: { readonly mark: LeadMark; readonly open: boolean; readonly onToggle: () => void }) {
  return (
    <p className="c-task-card__meta">
      <button type="button" data-test={TEST_IDS.taskLead} data-kind={mark.kind} data-revision={mark.revision} onClick={(event) => { event.stopPropagation(); onToggle(); }}>{badgeText(mark)}</button>
      {!open ? null : (
        <span data-test={TEST_IDS.taskLeadDetail}>
          {mark.reason === undefined ? null : typeof mark.reason === 'string' ? mark.reason : <ModelTextView text={mark.reason} variant="inline" />}
        </span>
      )}
    </p>
  );
}

function PlannedCard({ card, removed, open, onToggle }: {
  readonly card: PlannedCardModel; readonly removed?: LeadMark; readonly open?: boolean; readonly onToggle?: () => void;
}) {
  return (
    <article className={removed === undefined ? 'c-task-card c-task-card--planned' : 'c-task-card c-task-card--planned c-task-card--removed'} data-test={TEST_IDS.taskCard} data-item={card.kind === 'item' ? card.itemId : 'summary'} data-status="planned">
      <h3 className="c-task-card__title">{card.kind === 'item' ? <Text value={card.title} /> : T.summary}</h3>
      {removed === undefined || onToggle === undefined ? <p className="c-task-card__meta" data-test={TEST_IDS.taskCardStatus}>{T.planned}</p> : <LeadBadge mark={removed} open={open === true} onToggle={onToggle} />}
    </article>
  );
}

function RootFrame({ task, formatTime, leadRevisions, usage }: {
  readonly task: TaskState; readonly formatTime: (at: EpochMs) => string; readonly leadRevisions: number; readonly usage?: string;
}) {
  const store = useStore();
  const local = useStoreSelector((snapshot) => snapshot.local);
  const frozen = useCommandsFrozen();
  const phase = rootPhase(task);
  const pausing = controlStatus(local, pauseControl(task.taskId));
  const resuming = controlStatus(local, resumeControl(task.taskId));
  const held = frozen || pausing.busy || resuming.busy;
  return (
    <header className="c-tasks__root" data-test={TEST_IDS.taskRoot}>
      <strong><Text value={task.title} /></strong>{' · '}
      <span data-test={TEST_IDS.taskRootStatus} data-phase={phase}>{phaseText(phase, formatTime(task.root?.paused.since ?? task.status.since))}</span>
      {leadRevisions === 0 ? null : <span data-test={TEST_IDS.taskRootLead}>{` · ${T.leadCount(leadRevisions)}`}</span>}
      {usage === undefined ? null : <span data-test={TEST_IDS.taskRootUsage}>{` · ${usage}`}</span>}{' '}
      {phase === 'running' ? <button type="button" data-test={TEST_IDS.taskPause} disabled={held} onClick={() => {
        // Different: Expected failure written in pending Lee, it's just a flaw.
        void pauseRoot(store, task.taskId);
      }}>{TASK_TEXTS.pause}</button> : null}
      {phase === 'paused' ? <button type="button" data-test={TEST_IDS.taskResume} disabled={held} onClick={() => {
        // Different: Expected failure written in pending Lee, it's just a flaw.
        void resumeRoot(store, task.taskId);
      }}>{TASK_TEXTS.resume}</button> : null}
      <TaskControlsConnected task={task} place="head" />
    </header>
  );
}

export function TaskView({ formatTime }: { readonly formatTime: (at: EpochMs) => string }) {
  const store = useStore();
  const projected = useStoreSelector((snapshot) => snapshot.world);
  const rootLocal = useStoreSelector((snapshot) => snapshot.local.rootTaskId);
  const selectedAgent = useStoreSelector((snapshot) => snapshot.local.selection.agentId);
  const selectedTask = useStoreSelector((snapshot) => snapshot.local.selection.taskId);
  const [openEdge, setOpenEdge] = useState<string | null>(null);
  const [openLead, setOpenLead] = useState<string | null>(null);
  const [marks, setMarks] = useState<readonly LeadMark[]>([]);
  const [rootLog, setRootLog] = useState<readonly EventEnvelope[]>([]);
  const headSeq = useStoreSelector((snapshot) => snapshot.headSeq);
  const now = useStoreSelector((snapshot) => snapshot.now);
  useEffect(() => {
    const current = store.getSnapshot();
    if (!isWorldState(current.world)) return undefined;
    const root = effectiveRoot(current.world, current.local.rootTaskId);
    const plan = root === undefined ? undefined : planOf(current.world, root);
    if (plan === undefined) return undefined;
    let live = true;
    // The difference is that if you can't read the list, you can't. The thing you throw is a flaw.
    void store.planHistory(plan.planId).then((events) => {
      if (live) setMarks(leadMarks(readPlanFacts(events)));
    }).catch((error: unknown) => {
      if (!(error instanceof ApiError)) throw error;
      if (live) setMarks([]);
    });
    return () => { live = false; };
  }, [store, headSeq, rootLocal]);
  useEffect(() => {
    const current = store.getSnapshot();
    if (!isWorldState(current.world)) return undefined;
    const root = effectiveRoot(current.world, current.local.rootTaskId);
    if (root === undefined) return undefined;
    let live = true;
    // It doesn't matter. History doesn't mean time and output. It just throws out a flaw.
    void store.rootEvents(root).then((events) => {
      if (live) setRootLog(events);
    }).catch((error: unknown) => {
      if (!(error instanceof ApiError)) throw error;
      if (live) setRootLog([]);
    });
    return () => { live = false; };
  }, [store, headSeq, rootLocal]);
  if (!isWorldState(projected)) return <p className="c-tasks__empty" data-test={TEST_IDS.taskBoard}>{T.empty}</p>;
  const rootId = effectiveRoot(projected, rootLocal) ?? null;
  const rootTask = rootId === null ? undefined : projected.tasks[rootId];
  const board = taskBoard(projected, rootId, deriveDisplay(projected, 0).taskClaims);
  if (rootTask === undefined) return <p className="c-tasks__empty" data-test={TEST_IDS.taskBoard}>{T.empty}</p>;
  const removed = marks.filter((mark) => mark.kind === 'removed');
  const width = Math.max(
    board.columns.length,
    board.planned.reduce((max, card) => Math.max(max, card.column + 1), 0),
    removed.reduce((max, mark) => Math.max(max, mark.column + 1), 0),
  );
  const leadRevisions = rootId === null ? 0 : leadRevisionCount(projected, rootId);
  const usage = rootId === null ? undefined : usageLine(projected.usage.byRootTask[rootId]);
  const messages = rootId === null ? [] : agentMessages(projected, rootId);
  return (
    <section className="c-tasks" data-test={TEST_IDS.taskBoard}>
      <RootFrame task={rootTask} formatTime={formatTime} leadRevisions={leadRevisions} {...(usage === undefined ? {} : { usage })} />
      {width === 0 && board.edges.length === 0 ? null : (
        <>
      <div className="c-tasks__columns">
        {Array.from({ length: width }, (_, depth) => (
          <div key={depth} className="c-tasks__column" data-test={TEST_IDS.taskColumn} data-depth={depth}>
            {(board.columns[depth] ?? []).map((card) => {
              const assignee = projected.tasks[card.taskId]?.assigneeAgentId.value ?? undefined;
              const marked = selectedTask === card.taskId || (assignee !== undefined && selectedAgent === assignee);
              return (
              <article key={card.taskId} className={card.status === 'failed' ? 'c-task-card c-task-card--failed' : 'c-task-card'} data-test={TEST_IDS.taskCard} data-task={card.taskId} data-status={card.status}
                {...(marked ? { 'data-selected': '' } : {})}
                onClick={() => { store.local((local) => ({ ...local, selection: { taskId: card.taskId, ...(assignee === undefined ? {} : { agentId: assignee }) } })); }}>
                <h3 className="c-task-card__title"><Text value={card.title} /></h3>
                <p className="c-task-card__meta" data-test={TEST_IDS.taskCardStatus}>{CARD_STATUS[card.status]}</p>
                <TimingLine taskId={card.taskId} events={rootLog} now={now} open={card.status === 'running'} />
                {taskArtifacts(card.taskId, rootLog).map((artifact) => <ArtifactLine key={artifact.artifactId} artifact={artifact} />)}
                {(() => {
                  const itemId = projected.tasks[card.taskId]?.planItemId;
                  const mark = itemId === undefined ? undefined : marks.find((item) => item.itemId === itemId && item.kind !== 'removed');
                  return mark === undefined ? null : <LeadBadge mark={mark} open={openLead === mark.itemId} onToggle={() => { setOpenLead(openLead === mark.itemId ? null : mark.itemId); }} />;
                })()}
                {card.assignee === undefined ? null : (
                  <p className="c-task-card__meta">
                    <Party party={card.assignee} />
                    {card.reassignedFrom === undefined ? null : (
                      <> <span data-test={TEST_IDS.taskReassigned}>{T.reassignedFrom}<Party party={card.reassignedFrom} /></span></>
                    )}
                  </p>
                )}
                {card.requester === undefined && card.reportedTo === undefined ? null : (
                  <p className="c-task-card__meta" data-test={TEST_IDS.taskDispatch}>
                    {card.requester === undefined ? null : <><span>{T.dispatched}</span><Party party={card.requester} /></>}
                    {card.requester !== undefined && card.reportedTo !== undefined ? ' · ' : null}
                    {card.reportedTo === undefined ? null : <><span>{T.reportsTo}</span><Party party={card.reportedTo} /></>}
                  </p>
                )}
                {card.claim === undefined ? null : <p className="c-task-card__claim" data-test={TEST_IDS.taskClaim}>{card.claim}</p>}
                <CardActions card={card} rootTaskId={rootTask.taskId} agents={Object.values(projected.agents).flatMap((agent) => (
                  agent.archived ? [] : [{ id: agent.spec.value.agentId, name: agent.spec.value.name }]
                ))} />
              </article>
              );
            })}
            {board.planned.filter((card) => card.column === depth).map((card) => <PlannedCard key={card.kind === 'item' ? card.itemId : 'summary'} card={card} />)}
            {removed.filter((mark) => mark.column === depth).map((mark) => (
              <PlannedCard key={mark.itemId} removed={mark} open={openLead === mark.itemId} onToggle={() => { setOpenLead(openLead === mark.itemId ? null : mark.itemId); }}
                card={{ kind: 'item', itemId: mark.itemId, title: mark.title, column: mark.column }} />
            ))}
          </div>
        ))}
      </div>
      {board.edges.map((edge) => (
        <div key={edge.handoffId} className="c-task-edge">
          <button type="button" className="c-task-edge__line" data-test={TEST_IDS.taskEdge} data-handoff={edge.handoffId} onClick={() => setOpenEdge(openEdge === edge.handoffId ? null : edge.handoffId)}>
            <EdgeLabel edge={edge} />
          </button>
          {openEdge === edge.handoffId ? <p className="c-task-edge__detail" data-test={TEST_IDS.taskEdgeDetail}>{edge.artifactIds.join('、')}</p> : null}
        </div>
      ))}
        </>
      )}
      <TaskTimeline events={rootLog} now={now} />
      {messages.length === 0 ? null : (
        <ul className="c-task-card__meta" data-test={TEST_IDS.taskMessages}>
          {messages.map((message) => <MessageLine key={message.messageId} message={message} world={projected} />)}
        </ul>
      )}
    </section>
  );
}
