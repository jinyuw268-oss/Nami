// Details bar (07 Section 4,7): no fixed sentence to be selected; selected Agent Time-writing jobs, models, state and handling tasks. Detailed information is covered when panel is open (9.1). Painting starts at phase 3.
import type { EpochMs, TextField } from '@product/protocol';
import { useStoreSelector } from '../store/react.js';
import { isWorldState } from '../store/select/approvals.js';
import { selectAgentDetail, type AgentDetailModel } from '../store/select/agentDetail.js';
import { effectiveRoot } from '../store/select/chat.js';
import { TEXTS } from '../text/texts.js';
import { TEST_IDS } from '../text/testIds.js';
import { ModelTextView } from '../text/ModelTextView.js';
import { BasisPane } from './BasisPane.js';

function Field({ value, testId }: { readonly value: TextField; readonly testId: string }) {
  return <span data-test={testId}>{typeof value === 'string' ? value : <ModelTextView text={value} variant="inline" />}</span>;
}

function AgentBody({ detail }: { readonly detail: AgentDetailModel }) {
  return (
    <section data-test={TEST_IDS.agentDetail} data-agent={detail.agentId} {...(detail.absent ? {} : { 'data-selected': '' })}>
      <h2 className="c-detail__name">{typeof detail.name === 'string' ? detail.name : <ModelTextView text={detail.name} variant="inline" />}</h2>
      <p className="c-detail__row"><span className="c-detail__label">岗位</span> <Field value={detail.role} testId={TEST_IDS.agentRole} /></p>
      <p className="c-detail__row"><span className="c-detail__label">模型</span> <span data-test={TEST_IDS.agentModel}>{detail.model}</span></p>
      <p className="c-detail__row"><span className="c-detail__label">状态</span> <span data-test={TEST_IDS.agentStatus}>{detail.status}</span></p>
      {detail.elsewhere === undefined ? null : (
        <p className="c-detail__row">在忙另一个任务：<Field value={detail.elsewhere} testId={TEST_IDS.agentElsewhere} /></p>
      )}
      {detail.absent ? <p className="c-detail__absent" data-test={TEST_IDS.agentAbsent}>不在当前任务的团队里</p> : (
        <ul className="c-detail__tasks" data-test={TEST_IDS.agentTasks}>
          {detail.tasks.map((task) => (
            <li key={task.taskId} data-test={TEST_IDS.agentTask} data-task={task.taskId}>
              {typeof task.title === 'string' ? task.title : <ModelTextView text={task.title} variant="inline" />}
              {` · ${task.status}`}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function DetailPane({ formatTime }: { readonly formatTime: (at: EpochMs) => string }) {
  const basisOpen = useStoreSelector((snapshot) => snapshot.local.basis !== null);
  const selection = useStoreSelector((snapshot) => snapshot.local.selection);
  const rootLocal = useStoreSelector((snapshot) => snapshot.local.rootTaskId);
  const projected = useStoreSelector((snapshot) => snapshot.world);
  const now = useStoreSelector((snapshot) => snapshot.now);
  const models = useStoreSelector((snapshot) => snapshot.models);
  const connection = useStoreSelector((snapshot) => snapshot.connection);
  const world = isWorldState(projected) ? projected : undefined;
  const detail = world !== undefined && selection.agentId !== undefined
    ? selectAgentDetail(world, selection.agentId, effectiveRoot(world, rootLocal), now, models, connection)
    : undefined;
  return (
    <aside className="c-detail" data-test={TEST_IDS.detailPane}>
      {basisOpen ? <BasisPane formatTime={formatTime} /> : detail === undefined ? <p className="c-detail__empty">{TEXTS.detailEmpty}</p> : <AgentBody detail={detail} />}
    </aside>
  );
}
