// 对话里的联系人（07 第 5.1、10 节）：点一下选中这个 Agent，并清掉选中的任务。方向键在他们之间移动，Esc 清除。
import type { AgentId } from '@product/protocol';
import { useStore, useStoreSelector } from '../store/react.js';
import { isWorldState } from '../store/select/approvals.js';
import { effectiveRoot } from '../store/select/chat.js';
import { listedAgents } from '../store/select/listedAgents.js';
import { ModelTextView } from '../text/ModelTextView.js';
import { TEST_IDS } from '../text/testIds.js';

export function ChatAgents() {
  const store = useStore();
  const world = useStoreSelector((snapshot) => (isWorldState(snapshot.world) ? snapshot.world : undefined));
  const rootLocal = useStoreSelector((snapshot) => snapshot.local.rootTaskId);
  const selected = useStoreSelector((snapshot) => snapshot.local.selection.agentId);
  if (world === undefined) return null;
  const agents = listedAgents(world, effectiveRoot(world, rootLocal));
  if (agents.length === 0) return null;
  const pick = (agentId: AgentId): void => {
    store.local((local) => (local.selection.agentId === agentId && local.selection.taskId === undefined ? local : { ...local, selection: { agentId } }));
  };
  return (
    <ul className="c-chat__agents" data-test={TEST_IDS.chatAgents} onKeyDown={(event) => {
      if (event.key === 'Escape') { store.local((local) => ({ ...local, selection: {} })); return; }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      const index = agents.findIndex((agent) => agent.agentId === selected);
      const nextIndex = event.key === 'ArrowDown' ? Math.min(agents.length - 1, index < 0 ? 0 : index + 1) : Math.max(0, index <= 0 ? 0 : index - 1);
      const next = agents[nextIndex];
      if (next !== undefined) pick(next.agentId);
    }}>
      {agents.map((agent) => (
        <li key={agent.agentId}>
          <button type="button" className="c-chat__agent" data-test={TEST_IDS.chatAgent} data-agent={agent.agentId}
            {...(selected === agent.agentId ? { 'data-selected': '' } : {})}
            onClick={() => { pick(agent.agentId); }} onFocus={() => { pick(agent.agentId); }}>
            {typeof agent.name === 'string' ? agent.name : <ModelTextView text={agent.name} variant="inline" />}
          </button>
        </li>
      ))}
    </ul>
  );
}
