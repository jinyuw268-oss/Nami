import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { EventEnvelope } from '@product/protocol';
import { taskTimeline } from '../src/store/select/timeline.js';

// 07 第 6.4 节：时间线按 Agent 分行。进行中的条延伸到现在；出错单独一种。

const AGENT = 'agt_0123456789ABCDEFGHJKMNPQRS';
const OTHER = 'agt_22222222222222222222222222';

function ev(type: string, ts: number, data: object, scope: object = {}): EventEnvelope {
  return { type, ts, seq: ts, data, scope } as EventEnvelope;
}

test('[P2-13] 时间线：工具条、等批准的空心条、交接点，进行中的模型条延伸到现在', () => {
  const events = [
    ev('model.call_started', 1_000, { callId: 'mdl_0123456789ABCDEFGHJKMNPQRS' }, { agentId: AGENT }),
    ev('tool.call_started', 1_200, { toolCallId: 'tcl_0123456789ABCDEFGHJKMNPQRS' }, { agentId: OTHER }),
    ev('tool.call_finished', 1_800, { toolCallId: 'tcl_0123456789ABCDEFGHJKMNPQRS', ok: true }, { agentId: OTHER }),
    ev('approval.requested', 1_300, { approvalId: 'apr_0123456789ABCDEFGHJKMNPQRS' }, { agentId: AGENT }),
    ev('approval.resolved', 1_600, { approvalId: 'apr_0123456789ABCDEFGHJKMNPQRS' }, { agentId: AGENT }),
    ev('handoff.delivered', 2_000, { fromAgentId: OTHER }),
  ];
  const rows = taskTimeline(events, 2_500);
  assert.deepEqual(rows.map((row) => row.agentId), [AGENT, OTHER]);
  const model = rows[0]?.marks.find((mark) => mark.kind === 'model');
  assert.equal(model?.shape, 'bar');
  assert.equal(model?.end, 2_500);
  const wait = rows[0]?.marks.find((mark) => mark.kind === 'wait');
  assert.equal(wait?.shape, 'hollow');
  assert.equal(wait?.end, 1_600);
  const tool = rows[1]?.marks.find((mark) => mark.kind === 'tool');
  assert.equal(tool?.shape, 'bar');
  assert.equal(tool?.end, 1_800);
  assert.equal(rows[1]?.marks.some((mark) => mark.kind === 'handoff' && mark.shape === 'point'), true);
});
